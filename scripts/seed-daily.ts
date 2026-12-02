import { randomInt } from "node:crypto";
import { getGameDateString, shiftDateString } from "../src/lib/gameDate.ts";
import { DailyChallengeSchema, GameModeSchema } from "../src/lib/schemas.ts";
import { supabaseAdmin } from "../src/lib/supabase/admin.ts";

const DAYS_TO_SCHEDULE = 30;
const NO_REPEAT_WINDOW_DAYS = 90;
const PAGE_SIZE = 1000;

// Draw weights (base 1000): 35% Superstar (L1), 45% Known (L2), 15% Specialist (L3), 5% Catalog (L4)
const TIER_1_THRESHOLD = 350;
const TIER_2_THRESHOLD = 800;
const TIER_3_THRESHOLD = 950;
// After a hard day (L3 or L4), lock next day to L1 (35/80 = 43.8%) or L2 (45/80 = 56.2%)
const RECOVERY_TIER_1_THRESHOLD = 438;

type RarityTier = 1 | 2 | 3 | 4;

interface EligiblePlayer {
  id: number;
  currentClub: string;
  difficultyTier: RarityTier;
}

function formatBrtDateOffset(offsetDays: number): string {
  return shiftDateString(getGameDateString(), offsetDays);
}

function isMissingMvError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === "PGRST205" ||
    error.code === "42P01" ||
    Boolean(error.message?.includes("mv_players_playable"))
  );
}

async function fetchEligiblePlayersFromTable(
  table: "mv_players_playable" | "players",
  mode: string
): Promise<EligiblePlayer[]> {
  if (!supabaseAdmin) return [];
  const players: EligiblePlayer[] = [];
  let offset = 0;

  while (true) {
    let query = supabaseAdmin
      .from(table)
      .select("id, current_club, difficulty_tier")
      .eq("is_daily_eligible", true)
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (mode !== "all") query = query.contains("game_modes", [mode]);

    const { data, error } = await query;
    if (error) {
      if (table === "mv_players_playable" && isMissingMvError(error)) {
        return fetchEligiblePlayersFromTable("players", mode);
      }
      throw new Error(`Failed loading players for '${mode}': ${error.message}`);
    }
    if (!data || data.length === 0) break;

    for (const row of data) {
      const rawTier = Number(row.difficulty_tier);
      const tier: RarityTier =
        rawTier === 1 || rawTier === 2 || rawTier === 3 || rawTier === 4 ? rawTier : 2;
      players.push({
        id: Number(row.id),
        currentClub: String(row.current_club || "").toLowerCase(),
        difficultyTier: tier
      });
    }
    if (data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  return players;
}

async function fetchEligiblePlayers(mode: string): Promise<EligiblePlayer[]> {
  return fetchEligiblePlayersFromTable("mv_players_playable", mode);
}

function rollTargetTier(previousTier: RarityTier | null): RarityTier {
  const roll = randomInt(0, 1000);
  if (previousTier !== null && previousTier >= 3) {
    return roll < RECOVERY_TIER_1_THRESHOLD ? 1 : 2;
  }
  if (roll < TIER_1_THRESHOLD) return 1;
  if (roll < TIER_2_THRESHOLD) return 2;
  if (roll < TIER_3_THRESHOLD) return 3;
  return 4;
}

function pickWeightedPlayer(
  allPlayers: EligiblePlayer[],
  recentIds: Set<number>,
  lastClub: string | null,
  lastTier: RarityTier | null
): EligiblePlayer {
  const notRecent = allPlayers.filter((p) => !recentIds.has(p.id));
  const basePool = notRecent.length > 0 ? notRecent : allPlayers;

  const diffClubPool = lastClub
    ? basePool.filter((p) => p.currentClub !== lastClub)
    : basePool;
  const candidatePool = diffClubPool.length > 0 ? diffClubPool : basePool;

  const targetTier = rollTargetTier(lastTier);
  const tierPool = candidatePool.filter((p) => p.difficultyTier === targetTier);
  if (tierPool.length > 0) {
    return tierPool[randomInt(0, tierPool.length)];
  }

  if (lastTier !== null && lastTier >= 3) {
    const safePool = candidatePool.filter((p) => p.difficultyTier <= 2);
    if (safePool.length > 0) {
      return safePool[randomInt(0, safePool.length)];
    }
  }

  return candidatePool[randomInt(0, candidatePool.length)];
}

async function seedModeChallenges(mode: string): Promise<number> {
  if (!supabaseAdmin) return 0;

  const eligiblePlayers = await fetchEligiblePlayers(mode);
  if (eligiblePlayers.length === 0) {
    console.log(`Skipping mode '${mode}': 0 eligible players.`);
    return 0;
  }

  const clubById = new Map(eligiblePlayers.map((p) => [p.id, p.currentClub]));
  const tierById = new Map(eligiblePlayers.map((p) => [p.id, p.difficultyTier]));
  const pastStart = formatBrtDateOffset(-NO_REPEAT_WINDOW_DAYS);
  const futureDates = Array.from({ length: DAYS_TO_SCHEDULE }, (_, idx) => formatBrtDateOffset(idx));

  const { data: existingRows, error: fetchErr } = await supabaseAdmin
    .from("daily_challenges")
    .select("match_date, player_id")
    .eq("game_mode_slug", mode)
    .gte("match_date", pastStart)
    .order("match_date", { ascending: true });

  if (fetchErr) throw new Error(`Failed reading daily_challenges for '${mode}': ${fetchErr.message}`);

  const scheduledDates = new Set((existingRows ?? []).map((r) => String(r.match_date)));
  const recentWindow = (existingRows ?? []).map((r) => Number(r.player_id));
  const lastScheduledId = recentWindow.length > 0 ? recentWindow[recentWindow.length - 1] : null;
  let lastClub: string | null = lastScheduledId !== null ? (clubById.get(lastScheduledId) ?? null) : null;
  let lastTier: RarityTier | null = lastScheduledId !== null ? (tierById.get(lastScheduledId) ?? null) : null;

  const rowsToInsert: Array<{ match_date: string; game_mode_slug: string; player_id: number }> = [];

  for (const dateStr of futureDates) {
    if (scheduledDates.has(dateStr)) continue;

    const recentSet = new Set(recentWindow.slice(-NO_REPEAT_WINDOW_DAYS));
    const chosen = pickWeightedPlayer(eligiblePlayers, recentSet, lastClub, lastTier);

    const validated = DailyChallengeSchema.parse({
      matchDate: dateStr,
      gameModeSlug: mode,
      playerId: chosen.id
    });

    rowsToInsert.push({
      match_date: validated.matchDate,
      game_mode_slug: validated.gameModeSlug,
      player_id: validated.playerId
    });
    recentWindow.push(chosen.id);
    lastClub = chosen.currentClub;
    lastTier = chosen.difficultyTier;
  }

  if (rowsToInsert.length === 0) {
    console.log(`Mode '${mode}': all ${DAYS_TO_SCHEDULE} upcoming days already scheduled.`);
    return 0;
  }

  const { error: insertErr } = await supabaseAdmin
    .from("daily_challenges")
    .upsert(rowsToInsert, { onConflict: "match_date,game_mode_slug", ignoreDuplicates: true });

  if (insertErr) throw new Error(`Failed inserting daily_challenges for '${mode}': ${insertErr.message}`);

  console.log(`Mode '${mode}': scheduled ${rowsToInsert.length} new daily challenges.`);
  return rowsToInsert.length;
}

async function main() {
  if (!supabaseAdmin) {
    console.error("Error: NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
    process.exit(1);
  }

  const { data: modesData, error } = await supabaseAdmin
    .from("game_modes")
    .select("slug, name, description, icon, is_active")
    .eq("is_active", true);

  if (error) throw new Error(`Failed loading game_modes: ${error.message}`);

  let totalInserted = 0;
  for (const raw of modesData ?? []) {
    const mode = GameModeSchema.parse({ ...raw, isActive: Boolean(raw.is_active) });
    totalInserted += await seedModeChallenges(mode.slug);
  }

  console.log(`Daily challenge seeding finished. Total new entries: ${totalInserted}.`);
}

main().catch((err: unknown) => {
  console.error("Seed failure:", err);
  process.exit(1);
});
