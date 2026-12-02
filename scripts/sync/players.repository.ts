import type { Player } from "../../src/lib/schemas.ts";
import { supabaseAdmin } from "../../src/lib/supabase/admin.ts";
import { mapPlayerToDbRow, type DbPlayerRow } from "../../src/lib/supabase/client.ts";
import type { ComparablePlayerSnapshot } from "./diff.ts";
import { logWarn } from "./logger.ts";
import {
  ensureClubCatalog,
  ensureCountriesAndLeagues,
  isMissingRelationalSchemaError,
  refreshPlayersPlayable,
  syncPlayersRelationalSlice
} from "./relational.repository.ts";

export interface ExistingPlayerMeta {
  id: number;
  gameModes: string[];
  isIcon: boolean;
  photoUrl?: string;
  storagePath?: string | null;
}

export async function loadExistingPlayersMap(): Promise<{
  existingByQid: Map<string, ExistingPlayerMeta>;
  snapshotsById: Map<number, ComparablePlayerSnapshot>;
  maxId: number;
}> {
  if (!supabaseAdmin) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
  }

  const existingByQid = new Map<string, ExistingPlayerMeta>();
  const snapshotsById = new Map<number, ComparablePlayerSnapshot>();
  let maxId = 0;
  let offset = 0;
  const pageSize = 1000;

  while (true) {
    const { data, error } = await supabaseAdmin
      .from("players")
      .select(
        "id, wikidata_id, external_ids, current_club, league, career_goals, height, popularity_score, difficulty_tier, birth_date, past_clubs, game_modes, is_icon, photo_url, storage_path"
      )
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1);

    if (error) throw new Error(`Failed to fetch existing players: ${error.message}`);
    if (!data || data.length === 0) break;

    for (const row of data) {
      const numericId = Number(row.id);
      if (numericId > maxId) maxId = numericId;

      const gameModes = Array.isArray(row.game_modes) ? row.game_modes : ["big-five", "all"];
      const rawTier = row.difficulty_tier;
      const difficultyTier: 1 | 2 | 3 | 4 =
        rawTier === 1 || rawTier === 2 || rawTier === 3 || rawTier === 4 ? rawTier : 2;

      snapshotsById.set(numericId, {
        currentClub: String(row.current_club || ""),
        league: String(row.league || ""),
        careerGoals: Number(row.career_goals || 0),
        height: Number(row.height || 180),
        popularityScore: Number(row.popularity_score || 0),
        difficultyTier,
        birthDate: typeof row.birth_date === "string" ? row.birth_date : null,
        photoUrl: String(row.photo_url || ""),
        pastClubs: Array.isArray(row.past_clubs) ? row.past_clubs : [],
        gameModes
      });

      const qid =
        (typeof row.wikidata_id === "string" && row.wikidata_id) ||
        row.external_ids?.wikidata ||
        "";

      if (qid) {
        existingByQid.set(qid, {
          id: numericId,
          gameModes,
          isIcon: Boolean(row.is_icon),
          photoUrl: typeof row.photo_url === "string" ? row.photo_url : undefined,
          storagePath: typeof row.storage_path === "string" ? row.storage_path : null
        });
      }
    }

    if (data.length < pageSize) break;
    offset += pageSize;
  }

  return { existingByQid, snapshotsById, maxId };
}

export async function upsertPlayersBatch(players: Player[]): Promise<void> {
  if (!supabaseAdmin) {
    throw new Error("Supabase admin client is not configured.");
  }
  if (players.length === 0) return;

  const rows: DbPlayerRow[] = players.map(mapPlayerToDbRow);
  const batchSize = 100;

  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize);
    const { error } = await supabaseAdmin.from("players").upsert(batch, { onConflict: "id" });
    if (error) {
      throw new Error(`Batch ${Math.floor(i / batchSize) + 1} upsert failed: ${error.message}`);
    }
  }

  try {
    const maps = await ensureCountriesAndLeagues();
    if (!maps) return;
    const clubLookup = await ensureClubCatalog(maps.leagueIdByName);
    await syncPlayersRelationalSlice(players, clubLookup, maps.countryCodeByName);
    await refreshPlayersPlayable();
  } catch (err: unknown) {
    const maybeErr =
      typeof err === "object" && err !== null
        ? {
            code: "code" in err && typeof err.code === "string" ? err.code : undefined,
            message: "message" in err && typeof err.message === "string" ? err.message : undefined
          }
        : null;
    if (isMissingRelationalSchemaError(maybeErr)) {
      logWarn("relational", "Relational schema not fully applied yet; skipped relational sync.");
      return;
    }
    throw err;
  }
}
