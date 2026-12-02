import { DEFAULT_CLUB_LOGO, getClubLogo } from "../src/lib/clubs.ts";
import { supabaseAdmin } from "../src/lib/supabase/admin.ts";
import { logStep } from "./sync/logger.ts";
import {
  ensureClubCatalog,
  ensureCountriesAndLeagues,
  normalizeKey,
  refreshPlayersPlayable,
  resolveClubId
} from "./sync/relational.repository.ts";

const PAGE_SIZE = 1000;

async function repairPollutedClubLogos(): Promise<number> {
  if (!supabaseAdmin) return 0;
  const polluted: Array<{ id: number; name: string }> = [];
  let offset = 0;

  while (true) {
    const { data, error } = await supabaseAdmin
      .from("clubs")
      .select("id, name, logo_url, storage_path")
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) throw new Error(`Failed scanning clubs: ${error.message}`);
    if (!data || data.length === 0) break;

    for (const row of data) {
      const name = String(row.name);
      const currentLogo = String(row.logo_url || "");
      const storagePath = row.storage_path;
      // Only fix non-Storage external FotMob URLs wrongly assigned by old loose substring match
      if (!storagePath && currentLogo.includes("images.fotmob.com")) {
        const strictLogo = getClubLogo(name);
        if (strictLogo === DEFAULT_CLUB_LOGO) {
          polluted.push({ id: Number(row.id), name });
        }
      }
    }

    if (data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  for (let i = 0; i < polluted.length; i += 20) {
    const chunk = polluted.slice(i, i + 20);
    await Promise.all(
      chunk.map((item) =>
        supabaseAdmin!.from("clubs").update({ logo_url: DEFAULT_CLUB_LOGO }).eq("id", item.id)
      )
    );
  }

  return polluted.length;
}

async function repairPlayerCurrentClubIds(): Promise<{
  fixedPlayers: number;
  duplicateNameGroups: Array<{
    name: string;
    rows: Array<{ id: number; knownName: string; birthDate: string | null; club: string; wikidataId: string | null }>;
  }>;
}> {
  if (!supabaseAdmin) return { fixedPlayers: 0, duplicateNameGroups: [] };

  const maps = await ensureCountriesAndLeagues();
  if (!maps) throw new Error("Relational schema not detected.");
  const clubLookup = await ensureClubCatalog(maps.leagueIdByName);

  const updates: Array<{ id: number; current_club_id: number }> = [];
  const byNormName = new Map<
    string,
    Array<{ id: number; knownName: string; birthDate: string | null; club: string; wikidataId: string | null }>
  >();

  let offset = 0;
  while (true) {
    const { data, error } = await supabaseAdmin
      .from("players")
      .select("id, known_name, birth_date, current_club, current_club_id, wikidata_id")
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) throw new Error(`Failed scanning players: ${error.message}`);
    if (!data || data.length === 0) break;

    for (const row of data) {
      const id = Number(row.id);
      const knownName = String(row.known_name || "");
      const currentClub = String(row.current_club || "");
      const existingClubId = typeof row.current_club_id === "number" ? row.current_club_id : null;
      const expectedClubId = resolveClubId(currentClub, clubLookup) ?? null;

      if (expectedClubId !== null && expectedClubId !== existingClubId) {
        updates.push({ id, current_club_id: expectedClubId });
      }

      const norm = normalizeKey(knownName);
      if (norm) {
        const entry = {
          id,
          knownName,
          birthDate: typeof row.birth_date === "string" ? row.birth_date.slice(0, 10) : null,
          club: currentClub,
          wikidataId: typeof row.wikidata_id === "string" ? row.wikidata_id : null
        };
        const list = byNormName.get(norm);
        if (list) list.push(entry);
        else byNormName.set(norm, [entry]);
      }
    }

    if (data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  for (let i = 0; i < updates.length; i += 20) {
    const chunk = updates.slice(i, i + 20);
    const results = await Promise.all(
      chunk.map((item) =>
        supabaseAdmin!
          .from("players")
          .update({ current_club_id: item.current_club_id })
          .eq("id", item.id)
      )
    );
    const failed = results.find((r) => r.error);
    if (failed?.error) throw new Error(`Failed repairing player current_club_id: ${failed.error.message}`);
  }

  const duplicateNameGroups = Array.from(byNormName.entries())
    .filter(([, rows]) => rows.length > 1)
    .map(([name, rows]) => ({ name, rows }))
    .sort((a, b) => b.rows.length - a.rows.length);

  return { fixedPlayers: updates.length, duplicateNameGroups };
}

async function main() {
  if (!supabaseAdmin) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
  }

  logStep("repair", "Cleaning polluted non-canonical club logos...");
  const cleanedLogos = await repairPollutedClubLogos();
  logStep("repair", `Reset ${cleanedLogos} polluted non-canonical club logos.`);

  // Clear club fotmob external IDs so ensureClubCatalog re-registers only canonical owners
  await supabaseAdmin
    .from("entity_external_ids")
    .delete()
    .eq("entity_type", "club")
    .eq("provider", "fotmob");

  logStep("repair", "Rebuilding canonical club lookup and repairing player current_club_id...");
  const { fixedPlayers, duplicateNameGroups } = await repairPlayerCurrentClubIds();
  logStep("repair", `Repaired current_club_id for ${fixedPlayers} players.`);

  await refreshPlayersPlayable();

  // Diagnostic for Bug #3 (exact-name duplicate players)
  const sameDobDuplicates = duplicateNameGroups.filter((group) => {
    const dobs = group.rows.map((r) => r.birthDate).filter(Boolean);
    return new Set(dobs).size < dobs.length || group.rows.some((r) => !r.birthDate);
  });
  const diffDobHomonyms = duplicateNameGroups.length - sameDobDuplicates.length;

  console.log("\n=== DUPLICATE PLAYER DIAGNOSTIC (READ-ONLY) ===");
  console.log(`Total exact-name groups (>1 row): ${duplicateNameGroups.length}`);
  console.log(`  Likely TRUE duplicates (same DOB or missing DOB): ${sameDobDuplicates.length}`);
  console.log(`  True homonyms (different birth_date): ${diffDobHomonyms}`);
  console.log("\nSample likely duplicates (top 15):");
  for (const g of sameDobDuplicates.slice(0, 15)) {
    const summary = g.rows
      .map((r) => `id=${r.id} dob=${r.birthDate ?? "null"} club="${r.club}" qid=${r.wikidataId ?? "none"}`)
      .join(" | ");
    console.log(`  ${g.rows[0].knownName}: ${summary}`);
  }
}

main().catch((err: unknown) => {
  console.error("[repair] Fatal error:", err);
  process.exit(1);
});
