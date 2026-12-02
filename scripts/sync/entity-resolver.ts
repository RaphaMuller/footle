import { supabaseAdmin } from "../../src/lib/supabase/admin.ts";
import {
  ProviderNameSchema,
  type ProviderName
} from "../providers/provider.types.ts";
import { normalizeCountry } from "./normalizers.ts";
import { normalizeKey } from "./relational.repository.ts";

const PAGE_SIZE = 1000;
const NAME_STOPWORDS = new Set([
  "da",
  "de",
  "do",
  "dos",
  "das",
  "van",
  "von",
  "del",
  "der",
  "den",
  "el",
  "al",
  "ben",
  "bin",
  "san",
  "jr",
  "junior",
  "filho",
  "neto",
  "jose",
  "luis",
  "carlos",
  "juan",
  "david",
  "daniel",
  "silva",
  "santos"
]);

export interface ExistingPlayerRecord {
  id: number;
  name: string;
  knownName: string;
  nationality: string;
  birthDate: string | null;
  height: number | null;
  photoUrl: string;
  storagePath: string | null;
  currentClubId: number | null;
  isIcon: boolean;
  gameModes: string[];
  nameTokens: string[];
}

export interface ExistingStatsRecord {
  playerId: number;
  statsSource: string;
  careerGoals: number;
  careerAssists: number;
  careerAppearances: number;
  sitelinks: number;
  popularityScore: number;
  difficultyTier: 1 | 2 | 3 | 4;
}

export interface PlayerIdentityIndex {
  byExternalId: Map<string, number>;
  byId: Map<number, ExistingPlayerRecord>;
  byNameDob: Map<string, Set<number>>;
  byBirthDate: Map<string, ExistingPlayerRecord[]>;
  statsByPlayerId: Map<number, ExistingStatsRecord>;
  knownExternalIdsByProvider: Map<ProviderName, Set<string>>;
  maxId: number;
}

export interface IdentityCandidate {
  provider: ProviderName;
  externalId: string;
  name: string;
  knownName: string;
  birthDate: string | null;
  nationality?: string;
}

export interface IdentityResolution {
  playerId: number | null;
  matchMethod: "external_id" | "name_dob" | "token_dob" | "new";
}

export function extractSignificantTokens(text: string): string[] {
  return Array.from(
    new Set(
      normalizeKey(text)
        .replace(/[^a-z0-9\s]+/g, " ")
        .split(/\s+/)
        .filter((tok) => tok.length >= 3 && !NAME_STOPWORDS.has(tok))
    )
  );
}

export function buildSortedNameTokens(name: string): string {
  return normalizeKey(name)
    .replace(/[^a-z0-9\s]+/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .sort()
    .join(" ");
}

export function buildNameDobKeys(name: string, birthDate: string | null): string[] {
  if (!birthDate) return [];
  const norm = normalizeKey(name);
  const sorted = buildSortedNameTokens(name);
  const keys = new Set<string>();
  if (norm) keys.add(`${norm}::${birthDate}`);
  if (sorted) keys.add(`${sorted}::${birthDate}`);
  return Array.from(keys);
}

function addNameDobEntry(map: Map<string, Set<number>>, key: string, playerId: number): void {
  const existing = map.get(key);
  if (existing) {
    existing.add(playerId);
    return;
  }
  map.set(key, new Set([playerId]));
}

function hasStrongTokenMatch(
  rawCandidateName: string,
  candidateTokens: string[],
  existing: ExistingPlayerRecord,
  sameNationality: boolean
): boolean {
  if (!sameNationality || candidateTokens.length === 0 || existing.nameTokens.length === 0) {
    return false;
  }

  const existingSet = new Set(existing.nameTokens);
  const rawParts = normalizeKey(rawCandidateName)
    .replace(/[^a-z0-9\s]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);

  // Mononym (e.g. "Diego", "Xavi", "Fernando", "Rodri"): allow exact/prefix match on first token
  if (rawParts.length === 1) {
    const mono = rawParts[0];
    if (mono.length < 4) return false;
    return existing.nameTokens.some(
      (exTok) => exTok === mono || (exTok.length >= 4 && (exTok.startsWith(mono) || mono.startsWith(exTok)))
    );
  }

  // Multi-word name: require surname + compatible first name (prevents merging twin brothers)
  const firstName = rawParts[0];
  const surname = rawParts[rawParts.length - 1];
  const existingParts = normalizeKey(existing.knownName)
    .replace(/[^a-z0-9\s]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const existingFullParts = normalizeKey(existing.name)
    .replace(/[^a-z0-9\s]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const existingFirstCandidates = [existingParts[0], existingFullParts[0]].filter(Boolean);

  const hasCompatibleFirst =
    firstName.length >= 2 &&
    existingFirstCandidates.some(
      (exFirst) =>
        exFirst.length >= 2 && (exFirst.startsWith(firstName) || firstName.startsWith(exFirst))
    );

  if (surname.length >= 4 && existingSet.has(surname) && hasCompatibleFirst) {
    return true;
  }

  let sharedCount = 0;
  for (const tok of candidateTokens) {
    if (tok.length >= 4 && existingSet.has(tok)) sharedCount++;
  }
  return sharedCount >= 2;
}

export async function loadPlayerIdentityIndex(): Promise<PlayerIdentityIndex> {
  if (!supabaseAdmin) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
  }

  const byExternalId = new Map<string, number>();
  const byId = new Map<number, ExistingPlayerRecord>();
  const byNameDob = new Map<string, Set<number>>();
  const byBirthDate = new Map<string, ExistingPlayerRecord[]>();
  const statsByPlayerId = new Map<number, ExistingStatsRecord>();
  const knownExternalIdsByProvider = new Map<ProviderName, Set<string>>();
  let maxId = 0;

  let offset = 0;
  while (true) {
    const { data, error } = await supabaseAdmin
      .from("players")
      .select(
        "id, name, known_name, nationality, birth_date, height, photo_url, storage_path, current_club_id, is_icon, game_modes"
      )
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) throw new Error(`Failed loading players for resolver: ${error.message}`);
    if (!data || data.length === 0) break;

    for (const row of data) {
      const id = Number(row.id);
      if (id > maxId) maxId = id;
      const birthDate = typeof row.birth_date === "string" ? row.birth_date.slice(0, 10) : null;
      const name = String(row.name || "");
      const knownName = String(row.known_name || "");
      const nationality = normalizeKey(String(row.nationality || ""));
      const nameTokens = extractSignificantTokens(`${knownName} ${name}`);

      const record: ExistingPlayerRecord = {
        id,
        name,
        knownName,
        nationality,
        birthDate,
        height: typeof row.height === "number" ? row.height : null,
        photoUrl: String(row.photo_url || ""),
        storagePath: typeof row.storage_path === "string" ? row.storage_path : null,
        currentClubId: typeof row.current_club_id === "number" ? row.current_club_id : null,
        isIcon: Boolean(row.is_icon),
        gameModes: Array.isArray(row.game_modes) ? row.game_modes : ["big-five", "all"],
        nameTokens
      };

      byId.set(id, record);

      if (birthDate) {
        const list = byBirthDate.get(birthDate);
        if (list) list.push(record);
        else byBirthDate.set(birthDate, [record]);
      }

      for (const key of buildNameDobKeys(knownName, birthDate)) {
        addNameDobEntry(byNameDob, key, id);
      }
      for (const key of buildNameDobKeys(name, birthDate)) {
        addNameDobEntry(byNameDob, key, id);
      }
    }

    if (data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  offset = 0;
  while (true) {
    const { data, error } = await supabaseAdmin
      .from("entity_external_ids")
      .select("entity_id, provider, external_id")
      .eq("entity_type", "player")
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) throw new Error(`Failed loading entity_external_ids: ${error.message}`);
    if (!data || data.length === 0) break;

    for (const row of data) {
      const parsedProvider = ProviderNameSchema.safeParse(row.provider);
      if (!parsedProvider.success) continue;
      const provider = parsedProvider.data;
      const extId = String(row.external_id);
      const entityId = Number(row.entity_id);
      byExternalId.set(`${provider}:${extId}`, entityId);

      const providerSet = knownExternalIdsByProvider.get(provider);
      if (providerSet) providerSet.add(extId);
      else knownExternalIdsByProvider.set(provider, new Set([extId]));
    }

    if (data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  offset = 0;
  while (true) {
    const { data, error } = await supabaseAdmin
      .from("player_stats")
      .select(
        "player_id, stats_source, career_goals, career_assists, career_appearances, sitelinks, popularity_score, difficulty_tier"
      )
      .order("player_id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) throw new Error(`Failed loading player_stats: ${error.message}`);
    if (!data || data.length === 0) break;

    for (const row of data) {
      const rawTier = Number(row.difficulty_tier);
      const tier: 1 | 2 | 3 | 4 =
        rawTier === 1 || rawTier === 2 || rawTier === 3 || rawTier === 4 ? rawTier : 2;
      const playerId = Number(row.player_id);
      statsByPlayerId.set(playerId, {
        playerId,
        statsSource: String(row.stats_source || "wikidata"),
        careerGoals: Number(row.career_goals || 0),
        careerAssists: Number(row.career_assists || 0),
        careerAppearances: Number(row.career_appearances || 0),
        sitelinks: Number(row.sitelinks || 10),
        popularityScore: Number(row.popularity_score || 0),
        difficultyTier: tier
      });
    }

    if (data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  return {
    byExternalId,
    byId,
    byNameDob,
    byBirthDate,
    statsByPlayerId,
    knownExternalIdsByProvider,
    maxId
  };
}

export function resolvePlayerIdentity(
  candidate: IdentityCandidate,
  index: PlayerIdentityIndex
): IdentityResolution {
  const extMatch = index.byExternalId.get(`${candidate.provider}:${candidate.externalId}`);
  if (extMatch) {
    return { playerId: extMatch, matchMethod: "external_id" };
  }

  if (!candidate.birthDate) {
    return { playerId: null, matchMethod: "new" };
  }

  const exactKeys = [
    ...buildNameDobKeys(candidate.knownName, candidate.birthDate),
    ...buildNameDobKeys(candidate.name, candidate.birthDate)
  ];

  for (const key of exactKeys) {
    const matchedIds = index.byNameDob.get(key);
    if (matchedIds && matchedIds.size === 1) {
      const [onlyId] = Array.from(matchedIds);
      return { playerId: onlyId, matchMethod: "name_dob" };
    }
  }

  const sameDobPlayers = index.byBirthDate.get(candidate.birthDate);
  if (!sameDobPlayers || sameDobPlayers.length === 0) {
    return { playerId: null, matchMethod: "new" };
  }

  const candidateTokens = extractSignificantTokens(`${candidate.knownName} ${candidate.name}`);
  const normalizedCandNat = candidate.nationality
    ? normalizeKey(normalizeCountry(candidate.nationality).nationality)
    : "";

  const tokenMatches = sameDobPlayers.filter((existing) => {
    const sameNat = Boolean(normalizedCandNat && existing.nationality === normalizedCandNat);
    return hasStrongTokenMatch(candidate.knownName, candidateTokens, existing, sameNat);
  });

  if (tokenMatches.length === 1) {
    return { playerId: tokenMatches[0].id, matchMethod: "token_dob" };
  }

  return { playerId: null, matchMethod: "new" };
}
