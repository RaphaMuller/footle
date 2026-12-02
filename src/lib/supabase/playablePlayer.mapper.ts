import { computeAgeFromBirthDate } from "./client";
import type { Player } from "../schemas";

export interface DbPlayablePlayerRow {
  id: number;
  external_ids?: {
    wikidata?: string;
    footballData?: number;
    theSportsDb?: string;
  } | null;
  name: string;
  known_name: string;
  nationality: string;
  nationality_code?: string | null;
  continent: string;
  current_club_id?: number | null;
  current_club: string;
  current_league_id?: number | null;
  league: string;
  primary_position: "Goleiro" | "Defensor" | "Meio-campista" | "Atacante";
  positions: string[] | null;
  birth_date?: string | null;
  age?: number | null;
  height?: number | null;
  sitelinks?: number | null;
  career_goals: number | null;
  career_assists?: number | null;
  past_clubs: string[] | null;
  club_history_ids?: number[] | null;
  big_five_club_ids?: number[] | null;
  photo_url: string;
  popularity_score?: number | null;
  rarity_score?: number | null;
  difficulty_tier?: 1 | 2 | 3 | 4 | null;
  is_daily_eligible?: boolean | null;
  is_icon?: boolean | null;
  game_modes?: string[] | null;
  updated_at?: string | null;
}

function normalizePositiveIds(values?: number[] | null): number[] {
  if (!Array.isArray(values)) return [];
  return values.map(Number).filter((id) => Number.isInteger(id) && id > 0);
}

function normalizeDateOnly(value?: string | null): string | undefined {
  if (!value) return undefined;
  const datePart = value.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(datePart) ? datePart : undefined;
}

export function mapPlayableRowToPlayer(row: DbPlayablePlayerRow): Player {
  const dynamicAge = computeAgeFromBirthDate(row.birth_date);
  const rawTier = row.difficulty_tier;
  const difficultyTier: 1 | 2 | 3 | 4 =
    rawTier === 1 || rawTier === 2 || rawTier === 3 || rawTier === 4 ? rawTier : 2;
  const positions = Array.isArray(row.positions) && row.positions.length > 0
    ? row.positions
    : [row.primary_position];
  const pastClubs = Array.isArray(row.past_clubs) && row.past_clubs.length > 0
    ? row.past_clubs
    : [row.current_club];

  return {
    id: Number(row.id),
    externalIds: row.external_ids ?? undefined,
    name: row.name,
    knownName: row.known_name,
    nationality: row.nationality,
    nationalityCode: row.nationality_code ?? null,
    continent: row.continent,
    currentClubId: row.current_club_id ? Number(row.current_club_id) : null,
    currentClub: row.current_club,
    currentLeagueId: row.current_league_id ? Number(row.current_league_id) : null,
    league: row.league,
    primaryPosition: row.primary_position,
    positions,
    age: dynamicAge ?? Number(row.age || 25),
    birthDate: row.birth_date ?? null,
    height: Number(row.height || 180),
    sitelinks: Number(row.sitelinks || 10),
    careerGoals: Number(row.career_goals || 0),
    careerAssists: Number(row.career_assists || 0),
    pastClubs,
    clubHistoryIds: normalizePositiveIds(row.club_history_ids),
    bigFiveClubIds: normalizePositiveIds(row.big_five_club_ids),
    photoUrl: row.photo_url,
    popularityScore: Number(row.popularity_score ?? 0),
    rarityScore: Number(row.rarity_score ?? row.popularity_score ?? 0),
    difficultyTier,
    isDailyEligible: row.is_daily_eligible ?? true,
    isIcon: Boolean(row.is_icon),
    gameModes: Array.isArray(row.game_modes) && row.game_modes.length > 0
      ? row.game_modes
      : ["big-five", "all"],
    updatedAt: normalizeDateOnly(row.updated_at)
  };
}
