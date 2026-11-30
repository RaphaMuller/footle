import { DEFAULT_CLUB_LOGO, isBigFiveClub } from "./clubs";
import { normalizeAssetKey, type AssetMetadataMaps } from "./assets";
import type { CategoryFeedback, GuessEvaluation, Player } from "./schemas";

const MAX_DISPLAY_CLUBS = 5;
const GOALS_PARTIAL_MARGIN = 25;

function resolveClubLogoFromMetadata(clubName: string, metadata?: AssetMetadataMaps): string {
  const key = normalizeAssetKey(clubName);
  return metadata?.clubLogos[key] || DEFAULT_CLUB_LOGO;
}

function resolveLeagueLogoFromMetadata(
  leagueName: string,
  metadata?: AssetMetadataMaps
): string | undefined {
  const key = normalizeAssetKey(leagueName);
  return metadata?.leagueLogos[key];
}

function evaluateNationality(
  guessed: Player,
  target: Player,
  metadata?: AssetMetadataMaps
): CategoryFeedback {
  const key = normalizeAssetKey(guessed.nationality);
  const countryInfo = metadata?.countries[key];
  const base = {
    value: guessed.nationality,
    code: countryInfo?.code3 || guessed.nationality.slice(0, 3).toUpperCase(),
    flagUrl: countryInfo?.flagUrl
  };

  if (guessed.nationality.toLowerCase() === target.nationality.toLowerCase()) {
    return { ...base, status: "CORRECT" };
  }
  if (guessed.continent === target.continent) {
    return { ...base, status: "PARTIAL" };
  }
  return { ...base, status: "INCORRECT" };
}

function evaluateClubs(
  guessed: Player,
  target: Player,
  metadata?: AssetMetadataMaps
): CategoryFeedback {
  const bigFivePastClubs = (guessed.pastClubs || []).filter(
    (club) => isBigFiveClub(club) && club.toLowerCase() !== guessed.currentClub.toLowerCase()
  );

  const displayClubs = Array.from(
    new Set([guessed.currentClub, ...bigFivePastClubs])
  ).slice(0, MAX_DISPLAY_CLUBS);

  const clubIcons = displayClubs.map((club) => resolveClubLogoFromMetadata(club, metadata));
  const allTargetClubs = Array.from(
    new Set([...(target.pastClubs || []), target.currentClub].filter(Boolean))
  );

  const clubItems = displayClubs.map((club) => ({
    name: club,
    url: resolveClubLogoFromMetadata(club, metadata),
    isExact: club.toLowerCase() === target.currentClub.toLowerCase(),
    isMatch: allTargetClubs.some((tClub) => tClub.toLowerCase() === club.toLowerCase())
  }));

  const hasExactCurrentClub = guessed.currentClub.toLowerCase() === target.currentClub.toLowerCase();
  if (hasExactCurrentClub) {
    return { value: displayClubs, icons: clubIcons, clubItems, status: "CORRECT" };
  }

  const hasRelatedClub = clubItems.some((item) => item.isMatch || item.isExact);
  if (hasRelatedClub) {
    return { value: displayClubs, icons: clubIcons, clubItems, status: "PARTIAL" };
  }

  return { value: displayClubs, icons: clubIcons, clubItems, status: "INCORRECT" };
}

function evaluateLeague(
  guessed: Player,
  target: Player,
  metadata?: AssetMetadataMaps
): CategoryFeedback {
  const leagueLogoUrl = resolveLeagueLogoFromMetadata(guessed.league, metadata);
  const isMatch = guessed.league.toLowerCase() === target.league.toLowerCase();
  return {
    value: guessed.league,
    leagueLogoUrl,
    status: isMatch ? "CORRECT" : "INCORRECT"
  };
}

function evaluatePosition(guessed: Player, target: Player): CategoryFeedback {
  const commonSpecific = guessed.positions.filter((pos) => target.positions.includes(pos));

  if (guessed.primaryPosition === target.primaryPosition) {
    return {
      value: guessed.primaryPosition,
      status: "CORRECT",
      hint: commonSpecific.join(", ")
    };
  }

  const isAttackMidfieldOverlap =
    (guessed.primaryPosition === "Atacante" && target.primaryPosition === "Meio-campista") ||
    (guessed.primaryPosition === "Meio-campista" && target.primaryPosition === "Atacante");

  if (isAttackMidfieldOverlap || commonSpecific.length > 0) {
    return { value: guessed.primaryPosition, status: "PARTIAL" };
  }

  return { value: guessed.primaryPosition, status: "INCORRECT" };
}

function evaluateAge(guessed: Player, target: Player): CategoryFeedback {
  if (guessed.age === target.age) {
    return { value: guessed.age, status: "CORRECT" };
  }
  if (guessed.age < target.age) {
    return { value: guessed.age, status: "HIGHER", hint: "O jogador secreto é mais velho" };
  }
  return { value: guessed.age, status: "LOWER", hint: "O jogador secreto é mais novo" };
}

function evaluateCareerGoals(guessed: Player, target: Player): CategoryFeedback {
  const diffGoals = Math.abs(guessed.careerGoals - target.careerGoals);
  if (diffGoals === 0) {
    return { value: guessed.careerGoals, status: "CORRECT" };
  }
  if (diffGoals <= GOALS_PARTIAL_MARGIN) {
    return { value: guessed.careerGoals, status: "PARTIAL" };
  }
  if (guessed.careerGoals < target.careerGoals) {
    return { value: guessed.careerGoals, status: "HIGHER", hint: "O jogador secreto tem mais gols" };
  }
  return { value: guessed.careerGoals, status: "LOWER", hint: "O jogador secreto tem menos gols" };
}

export function evaluateGuess(
  guessed: Player,
  target: Player,
  guessNumber: number,
  metadata?: AssetMetadataMaps
): GuessEvaluation {
  return {
    id: `${guessed.id}-${guessNumber}-${Date.now()}`,
    guessNumber,
    guessedPlayer: {
      id: guessed.id,
      name: guessed.name,
      knownName: guessed.knownName,
      photoUrl: guessed.photoUrl
    },
    isVictory: guessed.id === target.id,
    categories: {
      nationality: evaluateNationality(guessed, target, metadata),
      currentClub: evaluateClubs(guessed, target, metadata),
      league: evaluateLeague(guessed, target, metadata),
      position: evaluatePosition(guessed, target),
      age: evaluateAge(guessed, target),
      careerGoals: evaluateCareerGoals(guessed, target)
    }
  };
}
