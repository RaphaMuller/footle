import { mapPlayerToDbRow, type DbPlayerRow } from "../src/lib/supabase/client.ts";
import { supabaseAdmin } from "../src/lib/supabase/admin.ts";
import type { Player } from "../src/lib/schemas.ts";
import { canOverwriteStats, type ProviderPlayerRecord } from "./providers/provider.types.ts";
import { loadTransfermarktRecords } from "./providers/transfermarkt.adapter.ts";
import { loadPlayerIdentityIndex, resolvePlayerIdentity } from "./sync/entity-resolver.ts";
import { logStep, logWarn } from "./sync/logger.ts";
import {
  calculateAge,
  mapPositionToPt,
  normalizeClubName,
  normalizeCountry
} from "./sync/normalizers.ts";
import {
  classifyRarityTier,
  computeRarityScore,
  evaluateNewPlayerEntry,
  resolveLeagueNameForCompetition,
  resolveModesForNewPlayer,
  type RarityTier
} from "./sync/rarity-model.ts";
import {
  ensureClubCatalog,
  ensureClubsExistByNames,
  ensureCountriesAndLeagues,
  normalizeKey,
  refreshPlayersPlayable,
  resolveClubId,
  resolvePositionCode
} from "./sync/relational.repository.ts";

function parseArgs(): {
  mode: "enrich-only" | "full";
  dryRun: boolean;
  localDir?: string;
} {
  const modeArg = process.argv.find((a) => a.startsWith("--mode="))?.split("=")[1];
  const mode = modeArg === "full" ? "full" : "enrich-only";
  const dryRun = process.argv.includes("--dry-run");
  const localDir = process.argv.find((a) => a.startsWith("--dir="))?.split("=")[1];
  return { mode, dryRun, localDir };
}

function buildNewPlayerFromProvider(
  record: ProviderPlayerRecord,
  newId: number,
  today: string,
  tier: RarityTier,
  rarityScore: number
): { player: Player; isRetired: boolean } | null {
  if (!record.birthDate || !record.photoUrl) return null;

  const lastSeason = record.lastSeason ?? 0;
  const age = Math.max(1, calculateAge(record.birthDate));
  const { nationality, continent } = normalizeCountry(record.nationality);
  const posInput = record.subPosition || record.position;
  const mappedPos = mapPositionToPt(posInput);
  const { gameModes, isIcon, isRetired } = resolveModesForNewPlayer(
    record.domesticCompetitionId,
    lastSeason,
    tier
  );

  const rawClub = record.currentClubName?.trim();
  const currentClub =
    isRetired && (!rawClub || rawClub === "Without Club" || rawClub === "Retired")
      ? "Lenda"
      : normalizeClubName(rawClub || (isRetired ? "Lenda" : "Sem Clube"));

  const league = resolveLeagueNameForCompetition(record.domesticCompetitionId, lastSeason);
  const pastClubs = Array.from(
    new Set([
      ...(currentClub !== "Lenda" ? [currentClub] : []),
      ...record.stints.map((s) => normalizeClubName(s.clubName)).filter(Boolean)
    ])
  );

  const player: Player = {
    id: newId,
    externalIds: {},
    name: record.name,
    knownName: record.knownName,
    nationality,
    continent,
    currentClub,
    league,
    primaryPosition: mappedPos.primary,
    positions: [mappedPos.specific],
    age,
    birthDate: record.birthDate,
    height: record.heightCm ?? 180,
    sitelinks: 0,
    careerGoals: record.careerGoals,
    careerAssists: record.careerAssists,
    pastClubs: pastClubs.length > 0 ? pastClubs : [currentClub],
    photoUrl: record.photoUrl,
    popularityScore: rarityScore,
    rarityScore,
    difficultyTier: tier,
    isDailyEligible: true,
    isIcon,
    gameModes,
    updatedAt: today
  };

  return { player, isRetired };
}

async function main() {
  if (!supabaseAdmin) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
  }

  const { mode, dryRun, localDir } = parseArgs();
  const baseUrl = process.env.TRANSFERMARKT_DATA_BASE_URL?.trim();
  const today = new Date().toISOString().split("T")[0];

  logStep(
    "import-tm",
    `Starting Transfermarkt import (mode=${mode}, dryRun=${dryRun}, source=${localDir ?? baseUrl ?? "unset"})...`
  );

  const maps = await ensureCountriesAndLeagues();
  if (!maps) {
    throw new Error("Relational schema (005_relational_core.sql) is required before importing.");
  }
  const clubLookup = await ensureClubCatalog(maps.leagueIdByName);
  const identityIndex = await loadPlayerIdentityIndex();
  const knownTmPlayerIds = identityIndex.knownExternalIdsByProvider.get("transfermarkt") ?? new Set<string>();

  logStep(
    "import-tm",
    `Loaded ${identityIndex.byId.size} players (${knownTmPlayerIds.size} already linked to transfermarkt).`
  );

  const dataset = await loadTransfermarktRecords({
    baseUrl,
    localDir,
    mode,
    identityIndex
  });

  const allClubNames: string[] = [];
  for (const record of dataset.players) {
    if (record.currentClubName) allClubNames.push(record.currentClubName);
    for (const stint of record.stints) allClubNames.push(stint.clubName);
  }
  if (!dryRun) {
    await ensureClubsExistByNames(allClubNames, clubLookup);
  }

  let matchedByExternalId = 0;
  let matchedByNameDob = 0;
  let matchedByTokenDob = 0;
  let createdCount = 0;
  let statsUpdatedCount = 0;
  let heightsFilledCount = 0;
  let skippedCount = 0;
  let nextId = identityIndex.maxId + 1;

  const tierCounts: Record<RarityTier, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  const newTierCounts: Record<RarityTier, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  const tokenDobSamples: string[] = [];

  const nowIso = new Date().toISOString();
  const newPlayerRows: DbPlayerRow[] = [];
  const extLinksByEntityId = new Map<
    string,
    { entity_type: "player"; entity_id: number; provider: "transfermarkt"; external_id: string }
  >();
  const statsByPlayerId = new Map<
    number,
    {
      player_id: number;
      career_goals: number;
      career_assists: number;
      career_appearances: number;
      big_five_appearances: number;
      market_value_eur: number;
      peak_market_value_eur: number;
      sitelinks: number;
      popularity_score: number;
      rarity_score: number;
      difficulty_tier: RarityTier;
      stats_source: "transfermarkt";
      updated_at: string;
    }
  >();
  const stintsByKey = new Map<
    string,
    {
      player_id: number;
      club_id: number;
      period_key: string;
      started_on: string | null;
      ended_on: string | null;
      is_current: boolean;
      goals: number;
      assists: number;
      appearances: number;
      source: "transfermarkt";
      updated_at: string;
    }
  >();
  const posByKey = new Map<string, { player_id: number; position_code: string; is_primary: boolean }>();
  const heightUpdates: Array<{ id: number; height: number }> = [];
  const clubSyncUpdates: Array<{
    id: number;
    current_club: string;
    current_club_id: number;
    league: string;
  }> = [];
  const clubSyncSamples: string[] = [];
  const newPlayerFkUpdates: Array<{
    id: number;
    nationality_country_code: string | null;
    current_club_id: number | null;
    is_retired: boolean;
  }> = [];

  for (const record of dataset.players) {
    const resolved = resolvePlayerIdentity(record, identityIndex);

    if (resolved.playerId !== null) {
      if (resolved.matchMethod === "external_id") matchedByExternalId++;
      else if (resolved.matchMethod === "name_dob") matchedByNameDob++;
      else {
        matchedByTokenDob++;
        const ex = identityIndex.byId.get(resolved.playerId);
        if (ex && tokenDobSamples.length < 10) {
          tokenDobSamples.push(`"${record.name}" <-> "${ex.knownName}" (${record.birthDate})`);
        }
      }

      const existing = identityIndex.byId.get(resolved.playerId);
      const prevStats = identityIndex.statsByPlayerId.get(resolved.playerId);

      const prevExt = extLinksByEntityId.get(String(resolved.playerId));
      if (!prevExt || record.careerAppearances > (statsByPlayerId.get(resolved.playerId)?.career_appearances ?? -1)) {
        extLinksByEntityId.set(String(resolved.playerId), {
          entity_type: "player",
          entity_id: resolved.playerId,
          provider: "transfermarkt",
          external_id: record.externalId
        });
      }

      if (canOverwriteStats(prevStats?.statsSource, "transfermarkt")) {
        const sitelinks = prevStats?.sitelinks ?? 10;
        const marketVal = record.marketValueEur ?? 0;
        const peakVal = record.peakMarketValueEur ?? marketVal;
        const mergedGoals = Math.max(prevStats?.careerGoals ?? 0, record.careerGoals);
        const mergedAssists = Math.max(prevStats?.careerAssists ?? 0, record.careerAssists);
        const mergedApps = Math.max(prevStats?.careerAppearances ?? 0, record.careerAppearances);

        const rarityInput = {
          marketValueEur: marketVal,
          peakMarketValueEur: peakVal,
          totalAppearances: mergedApps,
          bigFiveAppearances: record.bigFiveAppearances,
          sitelinks
        };
        const rarityScore = computeRarityScore(rarityInput);
        const tier: RarityTier = classifyRarityTier(rarityInput) ?? 4;
        tierCounts[tier]++;

        statsByPlayerId.set(resolved.playerId, {
          player_id: resolved.playerId,
          career_goals: mergedGoals,
          career_assists: mergedAssists,
          career_appearances: mergedApps,
          big_five_appearances: record.bigFiveAppearances,
          market_value_eur: marketVal,
          peak_market_value_eur: peakVal,
          sitelinks,
          popularity_score: prevStats?.popularityScore ?? sitelinks,
          rarity_score: rarityScore,
          difficulty_tier: tier,
          stats_source: "transfermarkt",
          updated_at: nowIso
        });
        statsUpdatedCount++;
      }

      if (record.heightCm && existing && (existing.height === null || existing.height === 180)) {
        heightUpdates.push({ id: resolved.playerId, height: record.heightCm });
        heightsFilledCount++;
      }

      // Sync active player's current_club / current_club_id / league when Transfermarkt has fresher 2024+ club data
      const rawTmClub = record.currentClubName?.trim();
      const tmLastSeason = record.lastSeason ?? 0;
      if (
        existing &&
        !existing.isIcon &&
        tmLastSeason >= 2024 &&
        rawTmClub &&
        rawTmClub !== "Without Club" &&
        rawTmClub !== "Retired" &&
        rawTmClub !== "Unknown"
      ) {
        const normalizedTmClub = normalizeClubName(rawTmClub);
        const tmClubId = resolveClubId(normalizedTmClub, clubLookup);
        if (tmClubId && tmClubId !== existing.currentClubId) {
          const tmLeague = resolveLeagueNameForCompetition(
            record.domesticCompetitionId,
            tmLastSeason
          );
          clubSyncUpdates.push({
            id: resolved.playerId,
            current_club: normalizedTmClub,
            current_club_id: tmClubId,
            league: tmLeague
          });
          if (clubSyncSamples.length < 12) {
            clubSyncSamples.push(
              `${existing.knownName}: clubId ${existing.currentClubId ?? "null"} -> ${normalizedTmClub} (${tmLeague})`
            );
          }
        }
      }

      const syncedClubId =
        clubSyncUpdates.length > 0 && clubSyncUpdates[clubSyncUpdates.length - 1].id === resolved.playerId
          ? clubSyncUpdates[clubSyncUpdates.length - 1].current_club_id
          : existing?.currentClubId ?? null;

      for (const stint of record.stints) {
        const clubId = resolveClubId(stint.clubName, clubLookup);
        if (!clubId) continue;
        const isCurrent = Boolean(syncedClubId && syncedClubId === clubId);
        stintsByKey.set(`${resolved.playerId}:${clubId}:career`, {
          player_id: resolved.playerId,
          club_id: clubId,
          period_key: "career",
          started_on: stint.firstDate,
          ended_on: isCurrent ? null : stint.lastDate,
          is_current: isCurrent,
          goals: stint.goals,
          assists: stint.assists,
          appearances: stint.appearances,
          source: "transfermarkt",
          updated_at: nowIso
        });
      }
      continue;
    }

    if (mode !== "full") {
      skippedCount++;
      continue;
    }

    const entry = evaluateNewPlayerEntry({
      birthDate: record.birthDate,
      photoUrl: record.photoUrl,
      nationality: record.nationality,
      domesticCompetitionId: record.domesticCompetitionId,
      lastSeason: record.lastSeason ?? 0,
      marketValueEur: record.marketValueEur ?? 0,
      peakMarketValueEur: record.peakMarketValueEur ?? 0,
      totalAppearances: record.careerAppearances,
      bigFiveAppearances: record.bigFiveAppearances,
      sitelinks: 0
    });

    if (!entry.eligible || !entry.tier) {
      skippedCount++;
      continue;
    }

    const built = buildNewPlayerFromProvider(
      record,
      nextId,
      today,
      entry.tier,
      entry.rarityScore
    );
    if (!built) {
      skippedCount++;
      continue;
    }

    nextId++;
    createdCount++;
    tierCounts[entry.tier]++;
    newTierCounts[entry.tier]++;

    const { player: candidate, isRetired } = built;
    newPlayerRows.push(mapPlayerToDbRow(candidate));
    extLinksByEntityId.set(String(candidate.id), {
      entity_type: "player",
      entity_id: candidate.id,
      provider: "transfermarkt",
      external_id: record.externalId
    });
    statsByPlayerId.set(candidate.id, {
      player_id: candidate.id,
      career_goals: candidate.careerGoals,
      career_assists: candidate.careerAssists ?? 0,
      career_appearances: record.careerAppearances,
      big_five_appearances: record.bigFiveAppearances,
      market_value_eur: record.marketValueEur ?? 0,
      peak_market_value_eur: record.peakMarketValueEur ?? 0,
      sitelinks: 0,
      popularity_score: entry.rarityScore,
      rarity_score: entry.rarityScore,
      difficulty_tier: entry.tier,
      stats_source: "transfermarkt",
      updated_at: nowIso
    });
    statsUpdatedCount++;

    const currentClubId = resolveClubId(candidate.currentClub, clubLookup) ?? null;
    const nationalityCode = maps.countryCodeByName.get(normalizeKey(candidate.nationality)) ?? null;
    newPlayerFkUpdates.push({
      id: candidate.id,
      nationality_country_code: nationalityCode,
      current_club_id: currentClubId,
      is_retired: isRetired
    });

    const primaryCode = resolvePositionCode(candidate.primaryPosition, candidate.primaryPosition);
    for (const label of candidate.positions) {
      const code = resolvePositionCode(label, candidate.primaryPosition);
      posByKey.set(`${candidate.id}:${code}`, {
        player_id: candidate.id,
        position_code: code,
        is_primary: code === primaryCode
      });
    }

    for (const stint of record.stints) {
      const clubId = resolveClubId(stint.clubName, clubLookup);
      if (!clubId) continue;
      const isCurrent = Boolean(currentClubId && clubId === currentClubId);
      stintsByKey.set(`${candidate.id}:${clubId}:career`, {
        player_id: candidate.id,
        club_id: clubId,
        period_key: "career",
        started_on: stint.firstDate,
        ended_on: isCurrent ? null : stint.lastDate,
        is_current: isCurrent,
        goals: stint.goals,
        assists: stint.assists,
        appearances: stint.appearances,
        source: "transfermarkt",
        updated_at: nowIso
      });
    }
  }

  logStep(
    "import-tm",
    `Summary -> matchedExtId=${matchedByExternalId}, matchedNameDob=${matchedByNameDob}, matchedTokenDob=${matchedByTokenDob}, created=${createdCount}, statsUpdated=${statsUpdatedCount}, clubSyncs=${clubSyncUpdates.length}, heightsFilled=${heightsFilledCount}, stints=${stintsByKey.size}, filteredOut=${dataset.filteredOutByRarity + skippedCount}`
  );
  if (clubSyncSamples.length > 0) {
    logStep("import-tm", `Sample active club syncs: ${clubSyncSamples.join(" | ")}`);
  }
  logStep(
    "import-tm",
    `Tiers processed (total) -> L1=${tierCounts[1]}, L2=${tierCounts[2]}, L3=${tierCounts[3]}, L4=${tierCounts[4]}`
  );
  if (createdCount > 0) {
    logStep(
      "import-tm",
      `New players by layer -> L1=${newTierCounts[1]}, L2=${newTierCounts[2]}, L3=${newTierCounts[3]}, L4=${newTierCounts[4]}`
    );
  }
  if (tokenDobSamples.length > 0) {
    logStep("import-tm", `Sample token_dob matches: ${tokenDobSamples.join(" | ")}`);
  }

  if (dryRun) {
    logStep("import-tm", "Dry-run enabled. No database writes were performed.");
    return;
  }

  for (let i = 0; i < newPlayerRows.length; i += 100) {
    const { error } = await supabaseAdmin
      .from("players")
      .upsert(newPlayerRows.slice(i, i + 100), { onConflict: "id" });
    if (error) throw new Error(`Failed inserting new players: ${error.message}`);
  }

  for (let i = 0; i < newPlayerFkUpdates.length; i += 20) {
    const chunk = newPlayerFkUpdates.slice(i, i + 20);
    const results = await Promise.all(
      chunk.map((item) =>
        supabaseAdmin!
          .from("players")
          .update({
            nationality_country_code: item.nationality_country_code,
            current_club_id: item.current_club_id,
            is_retired: item.is_retired
          })
          .eq("id", item.id)
      )
    );
    const failed = results.find((r) => r.error);
    if (failed?.error) throw new Error(`Failed setting new player FKs: ${failed.error.message}`);
  }

  for (let i = 0; i < heightUpdates.length; i += 20) {
    const chunk = heightUpdates.slice(i, i + 20);
    const results = await Promise.all(
      chunk.map((item) =>
        supabaseAdmin!.from("players").update({ height: item.height }).eq("id", item.id)
      )
    );
    const failed = results.find((r) => r.error);
    if (failed?.error) logWarn("import-tm", `Height update warning: ${failed.error.message}`);
  }

  if (clubSyncUpdates.length > 0) {
    const syncPlayerIds = clubSyncUpdates.map((item) => item.id);
    for (let i = 0; i < syncPlayerIds.length; i += 200) {
      await supabaseAdmin
        .from("player_club_stints")
        .update({ is_current: false })
        .in("player_id", syncPlayerIds.slice(i, i + 200))
        .eq("is_current", true);
    }

    for (let i = 0; i < clubSyncUpdates.length; i += 20) {
      const chunk = clubSyncUpdates.slice(i, i + 20);
      const results = await Promise.all(
        chunk.map((item) =>
          supabaseAdmin!
            .from("players")
            .update({
              current_club: item.current_club,
              current_club_id: item.current_club_id,
              league: item.league
            })
            .eq("id", item.id)
        )
      );
      const failed = results.find((r) => r.error);
      if (failed?.error) logWarn("import-tm", `Club sync update warning: ${failed.error.message}`);
    }
  }

  const extLinks = Array.from(extLinksByEntityId.values());
  for (let i = 0; i < extLinks.length; i += 200) {
    const { error } = await supabaseAdmin
      .from("entity_external_ids")
      .upsert(extLinks.slice(i, i + 200), { onConflict: "entity_type,provider,external_id" });
    if (error) logWarn("import-tm", `External ID link warning: ${error.message}`);
  }

  const statsList = Array.from(statsByPlayerId.values());
  for (let i = 0; i < statsList.length; i += 200) {
    const { error } = await supabaseAdmin
      .from("player_stats")
      .upsert(statsList.slice(i, i + 200), { onConflict: "player_id" });
    if (error) throw new Error(`Failed upserting player_stats: ${error.message}`);
  }

  const stintsList = Array.from(stintsByKey.values());
  for (let i = 0; i < stintsList.length; i += 200) {
    const { error } = await supabaseAdmin
      .from("player_club_stints")
      .upsert(stintsList.slice(i, i + 200), { onConflict: "player_id,club_id,period_key" });
    if (error) throw new Error(`Failed upserting player_club_stints: ${error.message}`);
  }

  const posList = Array.from(posByKey.values());
  for (let i = 0; i < posList.length; i += 200) {
    const { error } = await supabaseAdmin
      .from("player_positions")
      .upsert(posList.slice(i, i + 200), { onConflict: "player_id,position_code" });
    if (error) throw new Error(`Failed upserting player_positions: ${error.message}`);
  }

  await refreshPlayersPlayable();
  logStep("import-tm", "Transfermarkt import completed successfully.");
}

main().catch((err: unknown) => {
  console.error("[import-tm] Fatal error:", err);
  process.exit(1);
});
