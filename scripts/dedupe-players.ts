import { supabaseAdmin } from "../src/lib/supabase/admin.ts";
import { logStep, logWarn } from "./sync/logger.ts";
import { normalizeCountry } from "./sync/normalizers.ts";
import { normalizeKey, refreshPlayersPlayable } from "./sync/relational.repository.ts";

const PAGE_SIZE = 1000;

interface PlayerRowLight {
  id: number;
  name: string;
  known_name: string;
  nationality: string;
  nationality_country_code: string | null;
  birth_date: string | null;
  height: number | null;
  current_club: string;
  current_club_id: number | null;
  league: string;
  photo_url: string;
  storage_path: string | null;
  wikidata_id: string | null;
  game_modes: string[] | null;
  is_icon: boolean | null;
}

interface MergePlanItem {
  keep: PlayerRowLight;
  drop: PlayerRowLight;
  reason: string;
}

async function loadAllPlayers(): Promise<PlayerRowLight[]> {
  if (!supabaseAdmin) return [];
  const rows: PlayerRowLight[] = [];
  let offset = 0;

  while (true) {
    const { data, error } = await supabaseAdmin
      .from("players")
      .select(
        "id, name, known_name, nationality, nationality_country_code, birth_date, height, current_club, current_club_id, league, photo_url, storage_path, wikidata_id, game_modes, is_icon"
      )
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) throw new Error(`Failed loading players: ${error.message}`);
    if (!data || data.length === 0) break;

    for (const r of data) {
      rows.push({
        id: Number(r.id),
        name: String(r.name || ""),
        known_name: String(r.known_name || ""),
        nationality: String(r.nationality || ""),
        nationality_country_code: typeof r.nationality_country_code === "string" ? r.nationality_country_code : null,
        birth_date: typeof r.birth_date === "string" ? r.birth_date.slice(0, 10) : null,
        height: typeof r.height === "number" ? r.height : null,
        current_club: String(r.current_club || ""),
        current_club_id: typeof r.current_club_id === "number" ? r.current_club_id : null,
        league: String(r.league || ""),
        photo_url: String(r.photo_url || ""),
        storage_path: typeof r.storage_path === "string" ? r.storage_path : null,
        wikidata_id: typeof r.wikidata_id === "string" ? r.wikidata_id : null,
        game_modes: Array.isArray(r.game_modes) ? r.game_modes : null,
        is_icon: typeof r.is_icon === "boolean" ? r.is_icon : null
      });
    }
    if (data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }
  return rows;
}

async function loadTransfermarktIdByPlayer(): Promise<Map<number, string>> {
  if (!supabaseAdmin) return new Map();
  const map = new Map<number, string>();
  let offset = 0;

  while (true) {
    const { data, error } = await supabaseAdmin
      .from("entity_external_ids")
      .select("entity_id, external_id")
      .eq("entity_type", "player")
      .eq("provider", "transfermarkt")
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) throw new Error(`Failed loading external IDs: ${error.message}`);
    if (!data || data.length === 0) break;
    for (const row of data) map.set(Number(row.entity_id), String(row.external_id));
    if (data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }
  return map;
}

async function loadClubIdsByPlayer(): Promise<Map<number, Set<number>>> {
  if (!supabaseAdmin) return new Map();
  const map = new Map<number, Set<number>>();
  let offset = 0;

  while (true) {
    const { data, error } = await supabaseAdmin
      .from("player_club_stints")
      .select("player_id, club_id")
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) throw new Error(`Failed loading stints: ${error.message}`);
    if (!data || data.length === 0) break;
    for (const row of data) {
      const pid = Number(row.player_id);
      const cid = Number(row.club_id);
      const set = map.get(pid);
      if (set) set.add(cid);
      else map.set(pid, new Set([cid]));
    }
    if (data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }
  return map;
}

function sameNationality(a: string, b: string): boolean {
  if (!a || !b || a === "Desconhecido" || b === "Desconhecido") return true;
  const na = normalizeKey(normalizeCountry(a).nationality);
  const nb = normalizeKey(normalizeCountry(b).nationality);
  return na === nb;
}

async function mergeSinglePair(item: MergePlanItem, tmIdByPlayer: Map<number, string>): Promise<void> {
  if (!supabaseAdmin) return;
  const { keep, drop } = item;

  // 1. Merge core columns into keep
  const mergedModes = Array.from(
    new Set([...(keep.game_modes ?? []), ...(drop.game_modes ?? []), "all"])
  );
  const nextHeight =
    keep.height && keep.height !== 180 ? keep.height : (drop.height ?? keep.height ?? 180);

  const playerPatch: Record<string, unknown> = {
    birth_date: keep.birth_date ?? drop.birth_date,
    height: nextHeight,
    nationality_country_code: keep.nationality_country_code ?? drop.nationality_country_code,
    current_club: drop.current_club || keep.current_club,
    current_club_id: drop.current_club_id ?? keep.current_club_id,
    league: drop.league || keep.league,
    game_modes: mergedModes
  };
  if (!keep.storage_path && drop.storage_path) {
    playerPatch.photo_url = drop.photo_url;
    playerPatch.storage_path = drop.storage_path;
  }

  const { error: patchErr } = await supabaseAdmin
    .from("players")
    .update(playerPatch)
    .eq("id", keep.id);
  if (patchErr) throw new Error(`Failed updating keep player ${keep.id}: ${patchErr.message}`);

  // 2. Merge player_stats
  const { data: statsRows } = await supabaseAdmin
    .from("player_stats")
    .select("*")
    .in("player_id", [keep.id, drop.id]);

  const keepStats = statsRows?.find((s) => Number(s.player_id) === keep.id);
  const dropStats = statsRows?.find((s) => Number(s.player_id) === drop.id);

  if (dropStats) {
    const mergedStats = {
      player_id: keep.id,
      career_goals: Math.max(Number(keepStats?.career_goals ?? 0), Number(dropStats.career_goals ?? 0)),
      career_assists: Math.max(Number(keepStats?.career_assists ?? 0), Number(dropStats.career_assists ?? 0)),
      career_appearances: Math.max(
        Number(keepStats?.career_appearances ?? 0),
        Number(dropStats.career_appearances ?? 0)
      ),
      big_five_appearances: Math.max(
        Number(keepStats?.big_five_appearances ?? 0),
        Number(dropStats.big_five_appearances ?? 0)
      ),
      market_value_eur: Math.max(
        Number(keepStats?.market_value_eur ?? 0),
        Number(dropStats.market_value_eur ?? 0)
      ),
      peak_market_value_eur: Math.max(
        Number(keepStats?.peak_market_value_eur ?? 0),
        Number(dropStats.peak_market_value_eur ?? 0)
      ),
      sitelinks: Math.max(Number(keepStats?.sitelinks ?? 0), Number(dropStats.sitelinks ?? 0)),
      popularity_score: Math.max(
        Number(keepStats?.popularity_score ?? 0),
        Number(dropStats.popularity_score ?? 0)
      ),
      rarity_score: Math.max(Number(keepStats?.rarity_score ?? 0), Number(dropStats.rarity_score ?? 0)),
      difficulty_tier: Math.min(
        Number(keepStats?.difficulty_tier ?? 4),
        Number(dropStats.difficulty_tier ?? 4)
      ),
      stats_source: "transfermarkt",
      updated_at: new Date().toISOString()
    };
    const { error: statsErr } = await supabaseAdmin
      .from("player_stats")
      .upsert(mergedStats, { onConflict: "player_id" });
    if (statsErr) throw new Error(`Failed merging player_stats for ${keep.id}: ${statsErr.message}`);
  }

  // 3. Copy stints from drop -> keep
  const { data: dropStints } = await supabaseAdmin
    .from("player_club_stints")
    .select("club_id, period_key, started_on, ended_on, is_current, is_loan, goals, assists, appearances, source")
    .eq("player_id", drop.id);

  if (dropStints && dropStints.length > 0) {
    const copied = dropStints.map((s) => ({ ...s, player_id: keep.id, updated_at: new Date().toISOString() }));
    const { error: stintErr } = await supabaseAdmin
      .from("player_club_stints")
      .upsert(copied, { onConflict: "player_id,club_id,period_key" });
    if (stintErr) logWarn("dedupe", `Stint merge warning for ${keep.id}: ${stintErr.message}`);
  }

  // 4. Copy positions from drop -> keep
  const { data: dropPos } = await supabaseAdmin
    .from("player_positions")
    .select("position_code, is_primary")
    .eq("player_id", drop.id);

  if (dropPos && dropPos.length > 0) {
    const copied = dropPos.map((p) => ({ player_id: keep.id, position_code: p.position_code, is_primary: p.is_primary }));
    await supabaseAdmin.from("player_positions").upsert(copied, { onConflict: "player_id,position_code" });
  }

  // 5. Move transfermarkt external_id from drop -> keep
  const dropTmId = tmIdByPlayer.get(drop.id);
  await supabaseAdmin
    .from("entity_external_ids")
    .delete()
    .eq("entity_type", "player")
    .eq("entity_id", drop.id);

  if (dropTmId && !tmIdByPlayer.has(keep.id)) {
    const { error: extErr } = await supabaseAdmin
      .from("entity_external_ids")
      .upsert(
        {
          entity_type: "player",
          entity_id: keep.id,
          provider: "transfermarkt",
          external_id: dropTmId
        },
        { onConflict: "entity_type,provider,external_id" }
      );
    if (extErr) logWarn("dedupe", `External ID move warning for ${keep.id}: ${extErr.message}`);
  }

  // 6. Repoint daily_challenges if drop was ever scheduled
  const { error: dcErr } = await supabaseAdmin
    .from("daily_challenges")
    .update({ player_id: keep.id })
    .eq("player_id", drop.id);
  if (dcErr) throw new Error(`Failed repointing daily_challenges for ${drop.id}: ${dcErr.message}`);

  // 7. Delete duplicate row (cascades drop's stats/stints/positions)
  const { error: delErr } = await supabaseAdmin.from("players").delete().eq("id", drop.id);
  if (delErr) throw new Error(`Failed deleting duplicate player ${drop.id}: ${delErr.message}`);
}

async function main() {
  if (!supabaseAdmin) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
  }

  const apply = process.argv.includes("--apply");
  logStep("dedupe", `Starting duplicate analysis (apply=${apply})...`);

  const [players, tmIdByPlayer, clubIdsByPlayer] = await Promise.all([
    loadAllPlayers(),
    loadTransfermarktIdByPlayer(),
    loadClubIdsByPlayer()
  ]);

  const byNormName = new Map<string, PlayerRowLight[]>();
  for (const p of players) {
    const key = normalizeKey(p.known_name);
    if (!key) continue;
    const list = byNormName.get(key);
    if (list) list.push(p);
    else byNormName.set(key, [p]);
  }

  const plan: MergePlanItem[] = [];
  let ambiguousSkipped = 0;

  for (const group of byNormName.values()) {
    if (group.length < 2) continue;

    // Case 1: exact same name + exact same non-null birth_date
    const byDob = new Map<string, PlayerRowLight[]>();
    for (const p of group) {
      if (!p.birth_date) continue;
      const list = byDob.get(p.birth_date);
      if (list) list.push(p);
      else byDob.set(p.birth_date, [p]);
    }

    const handledIds = new Set<number>();
    for (const sameDob of byDob.values()) {
      if (sameDob.length === 2) {
        const sorted = [...sameDob].sort((a, b) => a.id - b.id);
        plan.push({ keep: sorted[0], drop: sorted[1], reason: "same_name_and_dob" });
        handledIds.add(sorted[0].id);
        handledIds.add(sorted[1].id);
      }
    }

    // Case 2: legacy row (dob=null) + Transfermarkt row (dob!=null) with same name & nationality
    const remaining = group.filter((p) => !handledIds.has(p.id));
    const nullDobRows = remaining.filter((p) => p.birth_date === null);
    const withDobRows = remaining.filter((p) => p.birth_date !== null);

    if (nullDobRows.length === 1 && withDobRows.length >= 1) {
      const legacy = nullDobRows[0];
      const natMatches = withDobRows.filter((c) => sameNationality(legacy.nationality, c.nationality));

      if (natMatches.length === 1) {
        plan.push({ keep: legacy, drop: natMatches[0], reason: "legacy_null_dob_unique_nat" });
      } else if (natMatches.length > 1 && legacy.current_club_id) {
        const clubMatches = natMatches.filter(
          (c) =>
            c.current_club_id === legacy.current_club_id ||
            clubIdsByPlayer.get(c.id)?.has(legacy.current_club_id!)
        );
        if (clubMatches.length === 1) {
          plan.push({ keep: legacy, drop: clubMatches[0], reason: "legacy_null_dob_club_disambiguated" });
        } else {
          ambiguousSkipped++;
        }
      } else if (natMatches.length > 1) {
        ambiguousSkipped++;
      }
    }
  }

  logStep(
    "dedupe",
    `Found ${plan.length} safe merges to execute (ambiguous skipped=${ambiguousSkipped}).`
  );
  console.log("\nSample planned merges (top 15):");
  for (const item of plan.slice(0, 15)) {
    console.log(
      `  [${item.reason}] keep id=${item.keep.id} ("${item.keep.known_name}", dob=${item.keep.birth_date ?? "null"}, club="${item.keep.current_club}") <- merge/drop id=${item.drop.id} (dob=${item.drop.birth_date ?? "null"}, club="${item.drop.current_club}")`
    );
  }

  if (!apply) {
    logStep("dedupe", "Dry-run mode. Pass --apply to merge and delete confirmed duplicate rows.");
    return;
  }

  let merged = 0;
  for (const item of plan) {
    await mergeSinglePair(item, tmIdByPlayer);
    merged++;
    if (merged % 25 === 0 || merged === plan.length) {
      logStep("dedupe", `Merged ${merged}/${plan.length} duplicates...`);
    }
  }

  await refreshPlayersPlayable();
  logStep("dedupe", `Completed merging ${merged} duplicate players and refreshed MV.`);
}

main().catch((err: unknown) => {
  console.error("[dedupe] Fatal error:", err);
  process.exit(1);
});
