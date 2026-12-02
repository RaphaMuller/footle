import { calculateAge } from "./normalizers.ts";

export type RarityTier = 1 | 2 | 3 | 4;

export interface CoreCompetitionMeta {
  league: string;
  mode: "big-five" | "brasileirao" | "saudi-pro";
}

export const CORE_MODE_COMPETITIONS: Record<string, CoreCompetitionMeta> = {
  GB1: { league: "Premier League", mode: "big-five" },
  ES1: { league: "La Liga", mode: "big-five" },
  IT1: { league: "Serie A", mode: "big-five" },
  L1: { league: "Bundesliga", mode: "big-five" },
  FR1: { league: "Ligue 1", mode: "big-five" },
  BRA1: { league: "Brasileirão", mode: "brasileirao" },
  SA1: { league: "Saudi Pro League", mode: "saudi-pro" }
};

export const EXTRA_LEAGUE_LABELS: Record<string, string> = {
  PO1: "Liga Portugal",
  NL1: "Eredivisie",
  TR1: "Süper Lig",
  BE1: "Jupiler Pro League",
  MLS1: "MLS",
  ARG1: "Liga Argentina",
  MEX1: "Liga MX",
  SC1: "Scottish Premiership",
  GR1: "Super League Greece",
  RU1: "Russian Premier League",
  UKR1: "Ukrainian Premier League",
  DK1: "Danish Superliga",
  A1: "Austrian Bundesliga",
  C1: "Swiss Super League",
  PL1: "Ekstraklasa",
  JAP1: "J1 League",
  KR1: "K League 1",
  COL1: "Categoría Primera A"
};

export interface RarityMetricsInput {
  marketValueEur: number;
  peakMarketValueEur: number;
  totalAppearances: number;
  bigFiveAppearances: number;
  sitelinks: number;
}

export interface EntryEvaluationInput extends RarityMetricsInput {
  birthDate: string | null;
  photoUrl: string | null;
  nationality: string;
  domesticCompetitionId: string | null;
  lastSeason: number;
}

export interface EntryEvaluationResult {
  eligible: boolean;
  tier: RarityTier | null;
  rarityScore: number;
  reason: string;
}

export function resolveLeagueNameForCompetition(
  competitionId: string | null,
  lastSeason: number
): string {
  if (competitionId && CORE_MODE_COMPETITIONS[competitionId]) {
    return CORE_MODE_COMPETITIONS[competitionId].league;
  }
  if (competitionId && EXTRA_LEAGUE_LABELS[competitionId]) {
    return EXTRA_LEAGUE_LABELS[competitionId];
  }
  return lastSeason > 0 && lastSeason <= 2023 ? "Ícones" : "Outras Ligas";
}

export function computeRarityScore(input: RarityMetricsInput): number {
  const peakM = Math.max(0, input.peakMarketValueEur) / 1_000_000;
  const currentM = Math.max(0, input.marketValueEur) / 1_000_000;

  const peakPoints = Math.min(450, Math.round(Math.log1p(peakM) * 95));
  const currentPoints = Math.min(150, Math.round(Math.log1p(currentM) * 35));
  const bigFivePoints = Math.min(200, Math.round(input.bigFiveAppearances * 0.8));
  const appsPoints = Math.min(80, Math.round(input.totalAppearances * 0.25));
  const sitelinksPoints = Math.min(120, Math.round(input.sitelinks * 1.5));

  return Math.min(1000, peakPoints + currentPoints + bigFivePoints + appsPoints + sitelinksPoints);
}

export function classifyRarityTier(input: RarityMetricsInput): RarityTier | null {
  const peak = Math.max(input.peakMarketValueEur, input.marketValueEur);

  if (peak >= 35_000_000 || input.sitelinks >= 45 || input.bigFiveAppearances >= 200) {
    return 1;
  }
  if (
    peak >= 10_000_000 ||
    input.bigFiveAppearances >= 60 ||
    input.sitelinks >= 22 ||
    (input.totalAppearances >= 150 && peak >= 5_000_000)
  ) {
    return 2;
  }
  if (
    peak >= 3_000_000 ||
    input.bigFiveAppearances >= 20 ||
    input.totalAppearances >= 50 ||
    input.sitelinks >= 12
  ) {
    return 3;
  }
  if (input.totalAppearances >= 15 || peak >= 1_000_000) {
    return 4;
  }
  return null;
}

export function evaluateNewPlayerEntry(input: EntryEvaluationInput): EntryEvaluationResult {
  const rarityScore = computeRarityScore(input);

  if (!input.birthDate || !input.photoUrl || !input.nationality || input.nationality === "Desconhecido") {
    return { eligible: false, tier: null, rarityScore, reason: "incomplete_profile" };
  }

  const tier = classifyRarityTier(input);
  if (!tier) {
    return { eligible: false, tier: null, rarityScore, reason: "below_layer_4" };
  }

  const isCoreComp = Boolean(input.domesticCompetitionId && CORE_MODE_COMPETITIONS[input.domesticCompetitionId]);
  const isActive = input.lastSeason >= 2024;

  if (isCoreComp && isActive) {
    const age = calculateAge(input.birthDate);
    if (age < 16 || age > 43) {
      return { eligible: false, tier, rarityScore, reason: "out_of_active_age_range" };
    }
    return { eligible: true, tier, rarityScore, reason: "core_active_l1_to_l4" };
  }

  // Option 1 scope: non-core leagues & retired/former Big Five enter only if Layer 1 or Layer 2
  if (tier <= 2) {
    return { eligible: true, tier, rarityScore, reason: "global_star_or_known_l1_l2" };
  }

  return { eligible: false, tier, rarityScore, reason: "non_core_below_l2" };
}

export function resolveModesForNewPlayer(
  competitionId: string | null,
  lastSeason: number,
  tier: RarityTier
): { gameModes: string[]; isIcon: boolean; isRetired: boolean } {
  const isActive = lastSeason >= 2024;
  const coreComp = competitionId ? CORE_MODE_COMPETITIONS[competitionId] : undefined;

  if (coreComp && isActive) {
    return { gameModes: [coreComp.mode, "all"], isIcon: false, isRetired: false };
  }

  const isRetired = lastSeason > 0 && lastSeason <= 2023;
  if (isRetired && tier === 1) {
    return { gameModes: ["icons", "all"], isIcon: true, isRetired: true };
  }

  return { gameModes: ["all"], isIcon: false, isRetired };
}
