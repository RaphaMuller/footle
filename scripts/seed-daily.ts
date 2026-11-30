import { randomInt } from "node:crypto";
import { DailyChallengeSchema, GameModeSchema } from "../src/lib/schemas.ts";
import { supabaseAdmin } from "../src/lib/supabase/admin.ts";

const DAYS_TO_SCHEDULE = 30;
const NO_REPEAT_WINDOW_DAYS = 90;
const PAGE_SIZE = 1000;

// Pesos de sorteio (base 1000): 85% Estrela (Tier 1), 12.5% Titular (Tier 2), 2.5% Nicho (Tier 3)
const TIER_1_THRESHOLD = 850;
const TIER_2_THRESHOLD = 975;

interface EligiblePlayer {
  id: number;
  currentClub: string;
  difficultyTier: 1 | 2 | 3;
}

function formatUtcDateOffset(offsetDays: number): string {
  const base = new Date();
  base.setUTCHours(0, 0, 0, 0);
  base.setUTCDate(base.getUTCDate() + offsetDays);
  return base.toISOString().split("T")[0];
}

async function fetchEligiblePlayers(mode: string): Promise<EligiblePlayer[]> {
  if (!supabaseAdmin) return [];
  const players: EligiblePlayer[] = [];
  let offset = 0;

  while (true) {
    const query = supabaseAdmin
      .from("players")
      .select("id, current_club, difficulty_tier")
      .eq("is_daily_eligible", true)
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (mode !== "all") query.contains("game_modes", [mode]);

    const { data, error } = await query;
    if (error) throw new Error(`Failed loading players for '${mode}': ${error.message}`);
    if (!data || data.length === 0) break;

    for (const row of data) {
      const rawTier = row.difficulty_tier;
      const tier: 1 | 2 | 3 = rawTier === 1 || rawTier === 2 || rawTier === 3 ? rawTier : 2;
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

function rollTargetTier(): 1 | 2 | 3 {
  const roll = randomInt(0, 1000);
  if (roll < TIER_1_THRESHOLD) return 1;
  if (roll < TIER_2_THRESHOLD) return 2;
  return 3;
}

function pickWeightedPlayer(
  allPlayers: EligiblePlayer[],
  recentIds: Set<number>,
  lastClub: string | null
): EligiblePlayer {
  const notRecent = allPlayers.filter((p) => !recentIds.has(p.id));
  const basePool = notRecent.length > 0 ? notRecent : allPlayers;

  const diffClubPool = lastClub
    ? basePool.filter((p) => p.currentClub !== lastClub)
    : basePool;
  const candidatePool = diffClubPool.length > 0 ? diffClubPool : basePool;

  const targetTier = rollTargetTier();
  const tierPool = candidatePool.filter((p) => p.difficultyTier === targetTier);
  const finalPool = tierPool.length > 0 ? tierPool : candidatePool;

  return finalPool[randomInt(0, finalPool.length)];
}

async function seedModeChallenges(mode: string): Promise<number> {
  if (!supabaseAdmin) return 0;

  const eligiblePlayers = await fetchEligiblePlayers(mode);
  if (eligiblePlayers.length === 0) {
    console.log(`Skipping mode '${mode}': 0 eligible players.`);
    return 0;
  }

  const clubById = new Map(eligiblePlayers.map((p) => [p.id, p.currentClub]));
  const pastStart = formatUtcDateOffset(-NO_REPEAT_WINDOW_DAYS);
  const futureDates = Array.from({ length: DAYS_TO_SCHEDULE }, (_, idx) => formatUtcDateOffset(idx));

  const { data: existingRows, error: fetchErr } = await supabaseAdmin
    .from("daily_challenges")
    .select("match_date, player_id")
    .eq("game_mode_slug", mode)
    .gte("match_date", pastStart)
    .order("match_date", { ascending: true });

  if (fetchErr) throw new Error(`Failed reading daily_challenges for '${mode}': ${fetchErr.message}`);

  const scheduledDates = new Set((existingRows ?? []).map((r) => String(r.match_date)));
  const recentWindow = (existingRows ?? []).map((r) => Number(r.player_id));
  let lastClub: string | null =
    recentWindow.length > 0 ? (clubById.get(recentWindow[recentWindow.length - 1]) ?? null) : null;

  const rowsToInsert: Array<{ match_date: string; game_mode_slug: string; player_id: number }> = [];

  for (const dateStr of futureDates) {
    if (scheduledDates.has(dateStr)) continue;

    const recentSet = new Set(recentWindow.slice(-NO_REPEAT_WINDOW_DAYS));
    const chosen = pickWeightedPlayer(eligiblePlayers, recentSet, lastClub);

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
