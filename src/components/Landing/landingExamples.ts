import { Player, GuessEvaluation } from "@/lib/schemas";
import { evaluateGuess } from "@/lib/evaluateGuess";
import { getStoragePublicUrl, type AssetMetadataMaps } from "@/lib/assets";

export interface HeroModeItem {
  slug: string;
  name: string;
  slogan: string;
  logoUrl?: string;
  iconKey?: "trophy" | "flame" | "globe";
}

export const HERO_MODES: HeroModeItem[] = [
  {
    slug: "big-five",
    name: "Big Five",
    slogan: "Elite Europeia",
    iconKey: "trophy"
  },
  {
    slug: "brasileirao",
    name: "Brasileirão",
    slogan: "Série A",
    logoUrl: getStoragePublicUrl("leagues/brasileirao.png")
  },
  {
    slug: "saudi-pro",
    name: "Saudi Pro",
    slogan: "Liga Saudita",
    logoUrl: getStoragePublicUrl("leagues/saudi-pro-league.png")
  },
  {
    slug: "icons",
    name: "Icons",
    slogan: "Lendas do Futebol",
    iconKey: "flame"
  },
  {
    slug: "all",
    name: "Global",
    slogan: "Todas as Ligas",
    iconKey: "globe"
  }
];

export interface LeagueBadgeItem {
  name: string;
  shortName: string;
  logoUrl: string;
}

const DEMO_METADATA: AssetMetadataMaps = {
  clubLogos: {
    "manchester city": getStoragePublicUrl("clubs/manchester-city.png"),
    chelsea: getStoragePublicUrl("clubs/chelsea.png"),
    "borussia dortmund": getStoragePublicUrl("clubs/borussia-dortmund.png")
  },
  leagueLogos: {
    "premier league": getStoragePublicUrl("leagues/premier-league.png")
  },
  countries: {
    noruega: {
      code: "no",
      code3: "NOR",
      name: "Noruega",
      flagUrl: getStoragePublicUrl("flags/no.svg")
    },
    inglaterra: {
      code: "gb-eng",
      code3: "ENG",
      name: "Inglaterra",
      flagUrl: getStoragePublicUrl("flags/gb-eng.svg")
    }
  }
};

export const BIG_FIVE_LEAGUES: LeagueBadgeItem[] = [
  {
    name: "Premier League",
    shortName: "Premier",
    logoUrl: getStoragePublicUrl("leagues/premier-league.png")
  },
  {
    name: "La Liga",
    shortName: "La Liga",
    logoUrl: getStoragePublicUrl("leagues/la-liga.png")
  },
  {
    name: "Serie A",
    shortName: "Serie A",
    logoUrl: getStoragePublicUrl("leagues/serie-a.png")
  },
  {
    name: "Bundesliga",
    shortName: "Bundesliga",
    logoUrl: getStoragePublicUrl("leagues/bundesliga.png")
  },
  {
    name: "Ligue 1",
    shortName: "Ligue 1",
    logoUrl: getStoragePublicUrl("leagues/ligue-1.png")
  }
];

export const ERLING_HAALAND_PLAYER: Player = {
  id: 1,
  externalIds: { wikidata: "Q28967995" },
  name: "Erling Braut Håland",
  knownName: "Erling Haaland",
  nationality: "Noruega",
  continent: "Europa",
  currentClub: "Manchester City",
  league: "Premier League",
  primaryPosition: "Atacante",
  positions: ["Centroavante"],
  age: 26,
  height: 195,
  sitelinks: 95,
  careerGoals: 211,
  pastClubs: [
    "Borussia Dortmund",
    "Manchester City",
    "Bryne",
    "Molde",
    "Red Bull Salzburg"
  ],
  photoUrl: getStoragePublicUrl("players/1.jpg"),
  popularityScore: 100,
  difficultyTier: 1,
  isDailyEligible: true,
  isIcon: false,
  gameModes: ["big-five", "all"],
  updatedAt: "2026-10-25"
};

export const COLE_PALMER_PLAYER: Player = {
  id: 11,
  externalIds: { wikidata: "Q99760796" },
  name: "Cole Jermaine Palmer",
  knownName: "Cole Palmer",
  nationality: "Inglaterra",
  continent: "Europa",
  currentClub: "Chelsea",
  league: "Premier League",
  primaryPosition: "Meio-campista",
  positions: ["Meia Ofensivo", "Ponta"],
  age: 24,
  height: 189,
  sitelinks: 48,
  careerGoals: 49,
  pastClubs: ["Manchester City", "Chelsea"],
  photoUrl: getStoragePublicUrl("players/11.jpg"),
  popularityScore: 65,
  difficultyTier: 1,
  isDailyEligible: true,
  isIcon: false,
  gameModes: ["big-five", "all"],
  updatedAt: "2026-10-25"
};

export const PALMER_DEMO_GUESS: GuessEvaluation = {
  ...evaluateGuess(COLE_PALMER_PLAYER, ERLING_HAALAND_PLAYER, 2, DEMO_METADATA),
  id: "demo-palmer-02"
};

export const HAALAND_DEMO_GUESS: GuessEvaluation = {
  ...evaluateGuess(ERLING_HAALAND_PLAYER, ERLING_HAALAND_PLAYER, 3, DEMO_METADATA),
  id: "demo-haaland-03"
};
