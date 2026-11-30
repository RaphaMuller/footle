import type { Player } from "../../src/lib/schemas.ts";
import { supabaseAdmin } from "../../src/lib/supabase/admin.ts";
import { mapPlayerToDbRow, type DbPlayerRow } from "../../src/lib/supabase/client.ts";

export interface ExistingPlayerMeta {
  id: number;
  gameModes: string[];
  isIcon: boolean;
  photoUrl?: string;
  storagePath?: string | null;
}

export async function loadExistingPlayersMap(): Promise<{
  existingByQid: Map<string, ExistingPlayerMeta>;
  maxId: number;
}> {
  if (!supabaseAdmin) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
  }

  const existingByQid = new Map<string, ExistingPlayerMeta>();
  let maxId = 0;
  let offset = 0;
  const pageSize = 1000;

  while (true) {
    const { data, error } = await supabaseAdmin
      .from("players")
      .select("id, wikidata_id, external_ids, game_modes, is_icon, photo_url, storage_path")
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1);

    if (error) throw new Error(`Failed to fetch existing players: ${error.message}`);
    if (!data || data.length === 0) break;

    for (const row of data) {
      const numericId = Number(row.id);
      if (numericId > maxId) maxId = numericId;

      const qid =
        (typeof row.wikidata_id === "string" && row.wikidata_id) ||
        row.external_ids?.wikidata ||
        "";

      if (qid) {
        existingByQid.set(qid, {
          id: numericId,
          gameModes: Array.isArray(row.game_modes) ? row.game_modes : ["big-five", "all"],
          isIcon: Boolean(row.is_icon),
          photoUrl: typeof row.photo_url === "string" ? row.photo_url : undefined,
          storagePath: typeof row.storage_path === "string" ? row.storage_path : null
        });
      }
    }

    if (data.length < pageSize) break;
    offset += pageSize;
  }

  return { existingByQid, maxId };
}

export async function upsertPlayersBatch(players: Player[]): Promise<void> {
  if (!supabaseAdmin) {
    throw new Error("Supabase admin client is not configured.");
  }

  const rows: DbPlayerRow[] = players.map(mapPlayerToDbRow);
  const batchSize = 100;

  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize);
    const { error } = await supabaseAdmin.from("players").upsert(batch, { onConflict: "id" });
    if (error) {
      throw new Error(`Batch ${Math.floor(i / batchSize) + 1} upsert failed: ${error.message}`);
    }
  }
}
