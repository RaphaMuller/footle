import type { Player } from "../src/lib/schemas.ts";
import { supabaseAdmin } from "../src/lib/supabase/admin.ts";
import { mapDbRowToPlayer, type DbPlayerRow } from "../src/lib/supabase/client.ts";
import { logProgress, logStep } from "./sync/logger.ts";
import {
  ensureClubCatalog,
  ensureCountriesAndLeagues,
  refreshPlayersPlayable,
  syncPlayersRelationalSlice
} from "./sync/relational.repository.ts";

const PAGE_SIZE = 1000;
const SYNC_BATCH_SIZE = 250;

async function loadAllLegacyPlayers(): Promise<Player[]> {
  if (!supabaseAdmin) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
  }

  const players: Player[] = [];
  let offset = 0;

  while (true) {
    const { data, error } = await supabaseAdmin
      .from("players")
      .select<"*", DbPlayerRow>("*")
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) throw new Error(`Failed reading public.players: ${error.message}`);
    if (!data || data.length === 0) break;

    for (const row of data) {
      const player = mapDbRowToPlayer(row);
      if (!player.externalIds?.wikidata && row.wikidata_id) {
        player.externalIds = { ...(player.externalIds ?? {}), wikidata: row.wikidata_id };
      }
      players.push(player);
    }

    if (data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  return players;
}

async function main() {
  if (!supabaseAdmin) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
  }

  logStep("backfill", "Starting relational backfill (T0-T3 + mv_players_playable)...");

  const countryAndLeagueMaps = await ensureCountriesAndLeagues();
  if (!countryAndLeagueMaps) {
    throw new Error(
      "Relational tables/columns not detected. Execute supabase/migrations/005_relational_core.sql first."
    );
  }

  const clubLookup = await ensureClubCatalog(countryAndLeagueMaps.leagueIdByName);
  const players = await loadAllLegacyPlayers();
  logStep("backfill", `Loaded ${players.length} existing players from public.players.`);

  let processed = 0;
  for (let i = 0; i < players.length; i += SYNC_BATCH_SIZE) {
    const batch = players.slice(i, i + SYNC_BATCH_SIZE);
    await syncPlayersRelationalSlice(batch, clubLookup, countryAndLeagueMaps.countryCodeByName);
    processed += batch.length;
    logProgress("backfill", processed, players.length);
  }

  const refreshed = await refreshPlayersPlayable();
  if (!refreshed) {
    logStep("backfill", "Skipped MV refresh (run supabase/migrations/006_mv_players_playable.sql if pending).");
  }

  logStep("backfill", `Completed relational backfill for ${players.length} players.`);
}

main().catch((err: unknown) => {
  console.error("[backfill] Fatal error:", err);
  process.exit(1);
});
