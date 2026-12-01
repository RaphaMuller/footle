import { PlayersDatabaseSchema, type Player } from "../src/lib/schemas.ts";
import { ALL_ACTIVE_CLUBS } from "./sync/clubs-catalog.ts";
import { diffPlayers } from "./sync/diff.ts";
import {
  calculateAge,
  mapPositionToPt,
  normalizeClubName,
  normalizeCountry,
  sumGoalPairs
} from "./sync/normalizers.ts";
import {
  loadExistingPlayersMap,
  upsertPlayersBatch,
  type ExistingPlayerMeta
} from "./sync/players.repository.ts";
import {
  fetchActiveLeagueBatch,
  fetchIconsBatch,
  type SparqlBinding
} from "./sync/wikidata.client.ts";
import { validateClubsCatalog } from "./sync/validate-catalog.ts";

const EXCLUDED_CLUB_REGEX =
  /\b(national|seleção|team|olympic|U\d\d|U-\d\d|under-\d\d|youth|B|II|Castilla|Júnior|Sub-\d\d)\b/i;

function parseTargetMode(): string {
  const arg = process.argv.find((a) => a.startsWith("--mode="));
  return arg ? arg.split("=")[1] : "all";
}

function normalizeHeightCm(raw?: string): number {
  const val = Number(raw);
  if (Number.isNaN(val) || val <= 0) return 180;
  const cm = val < 3 ? Math.round(val * 100) : Math.round(val);
  return cm >= 150 && cm <= 220 ? cm : 180;
}

function buildPlayerCandidate(
  row: SparqlBinding,
  existing: ExistingPlayerMeta | undefined,
  nextId: number,
  today: string
): Player | null {
  const qid = row.player?.value.split("/").pop() || "";
  const knownName = row.playerLabel?.value?.trim();
  const birthDate = row.birthDate?.value;
  const rawPhotoUrl = row.image?.value?.replace(/^http:/, "https:") || "";
  if (!qid || !knownName || /^Q\d+$/.test(knownName) || !birthDate || !rawPhotoUrl) return null;

  const modeSlug = row.modeSlug?.value || "big-five";
  const isIcon = modeSlug === "icons" || Boolean(existing?.isIcon);
  const age = calculateAge(birthDate);
  if (!isIcon && (age < 16 || age > 43)) return null;

  const { nationality, continent } = normalizeCountry(row.countryLabel?.value?.trim() || "");
  const currentClub = row.currentClubName?.value || "Lenda";
  const league = row.leagueName?.value || "Ícones";

  const rawPositions = (row.positions?.value || "Forward").split("|").map((s) => s.trim()).filter(Boolean);
  const mappedPositions = rawPositions.map(mapPositionToPt);
  const primaryPosition = mappedPositions[0]?.primary || "Atacante";
  const specificPositions = Array.from(new Set(mappedPositions.map((m) => m.specific)));

  const pastClubsSet = new Set<string>(
    (row.pastClubs?.value || "")
      .split("|")
      .map((c) => c.trim())
      .filter((c) => Boolean(c) && !EXCLUDED_CLUB_REGEX.test(c))
      .map(normalizeClubName)
  );
  if (currentClub !== "Lenda") pastClubsSet.add(currentClub);

  const popularityScore = Math.max(0, Math.round(Number(row.sitelinks?.value || 0)));
  const difficultyTier: 1 | 2 | 3 = popularityScore >= 40 ? 1 : popularityScore >= 20 ? 2 : 3;
  const birthDateOnly = birthDate.split("T")[0];

  return {
    id: existing ? existing.id : nextId,
    externalIds: { wikidata: qid },
    name: row.fullName?.value?.trim() || knownName,
    knownName,
    nationality,
    continent,
    currentClub,
    league,
    primaryPosition,
    positions: specificPositions.length > 0 ? specificPositions : [primaryPosition],
    age: Math.max(1, age),
    birthDate: /^\d{4}-\d{2}-\d{2}$/.test(birthDateOnly) ? birthDateOnly : null,
    height: normalizeHeightCm(row.height?.value),
    sitelinks: popularityScore,
    careerGoals: sumGoalPairs(row.goalPairs?.value || ""),
    pastClubs: pastClubsSet.size > 0 ? Array.from(pastClubsSet) : [currentClub],
    photoUrl: existing?.storagePath && existing.photoUrl ? existing.photoUrl : rawPhotoUrl,
    popularityScore,
    difficultyTier,
    isDailyEligible: true,
    isIcon,
    gameModes: Array.from(new Set([...(existing?.gameModes ?? []), modeSlug, "all"])),
    updatedAt: today
  };
}

async function main() {
  const targetMode = parseTargetMode();
  const today = new Date().toISOString().split("T")[0];
  console.log(`[sync] Starting build-players (mode=${targetMode})...`);

  const { existingByQid, snapshotsById, maxId } = await loadExistingPlayersMap();
  console.log(`[sync] Loaded ${existingByQid.size} existing players (maxId=${maxId}).`);

  const rawBindings: SparqlBinding[] = [];
  const activeClubs =
    targetMode === "all"
      ? ALL_ACTIVE_CLUBS
      : ALL_ACTIVE_CLUBS.filter((c) => c.mode === targetMode);

  await validateClubsCatalog(activeClubs);

  const leagues = Array.from(new Set(activeClubs.map((c) => c.league)));
  for (const league of leagues) {
    const batch = activeClubs.filter((c) => c.league === league);
    console.log(`[sync] Fetching ${league} (${batch.length} clubs)...`);
    const rows = await fetchActiveLeagueBatch(batch);
    console.log(`  -> ${rows.length} rows`);
    rawBindings.push(...rows);
    await new Promise((r) => setTimeout(r, 1500));
  }

  if (targetMode === "all" || targetMode === "icons") {
    console.log("[sync] Fetching Icons (Legends)...");
    const iconRows = await fetchIconsBatch();
    console.log(`  -> ${iconRows.length} rows`);
    rawBindings.push(...iconRows);
  }

  const deduplicated = new Map<string, Player>();
  let nextId = maxId + 1;

  for (const row of rawBindings) {
    const qid = row.player?.value.split("/").pop() || "";
    if (!qid || deduplicated.has(qid)) continue;

    const existing = existingByQid.get(qid);
    const candidate = buildPlayerCandidate(row, existing, nextId, today);
    if (!candidate) continue;

    if (!existing) nextId++;
    deduplicated.set(qid, candidate);
  }

  const validated = PlayersDatabaseSchema.parse(Array.from(deduplicated.values()));
  const { toUpsert, created, updated, unchanged } = diffPlayers(validated, snapshotsById);

  console.log(
    `[sync] Diff result -> created: ${created}, updated: ${updated}, unchanged (skipped): ${unchanged}`
  );

  if (toUpsert.length === 0) {
    console.log("[sync] Nothing changed. Skipping database writes.");
    return;
  }

  console.log(`[sync] Upserting ${toUpsert.length} changed players...`);
  await upsertPlayersBatch(toUpsert);
  console.log(`[sync] Done! ${toUpsert.length} players synced.`);
}

main().catch((err) => {
  console.error("[sync] Fatal error:", err);
  process.exit(1);
});
