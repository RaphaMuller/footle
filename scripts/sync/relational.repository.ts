import { DEFAULT_CLUB_LOGO, FOTMOB_CLUB_MAP, getClubLogo } from "../../src/lib/clubs.ts";
import { COUNTRIES_MAP } from "../../src/lib/countries.ts";
import { LEAGUES_MAP } from "../../src/lib/leagues.ts";
import type { Player } from "../../src/lib/schemas.ts";
import { supabaseAdmin } from "../../src/lib/supabase/admin.ts";
import { canOverwriteStats, type ProviderName } from "../providers/provider.types.ts";
import { ALL_ACTIVE_CLUBS } from "./clubs-catalog.ts";
import { logStep, logWarn } from "./logger.ts";
import { normalizeClubName, normalizeCountry } from "./normalizers.ts";

interface LeagueSeedSpec {
  slug: string;
  name: string;
  countryCode: string;
  isBigFive: boolean;
  modeSlug: string;
  logoUrl: string;
}

const CANONICAL_LEAGUES: LeagueSeedSpec[] = [
  {
    slug: "premier-league",
    name: "Premier League",
    countryCode: "gb-eng",
    isBigFive: true,
    modeSlug: "big-five",
    logoUrl: LEAGUES_MAP["premier league"]
  },
  {
    slug: "la-liga",
    name: "La Liga",
    countryCode: "es",
    isBigFive: true,
    modeSlug: "big-five",
    logoUrl: LEAGUES_MAP["la liga"]
  },
  {
    slug: "serie-a",
    name: "Serie A",
    countryCode: "it",
    isBigFive: true,
    modeSlug: "big-five",
    logoUrl: LEAGUES_MAP["serie a"]
  },
  {
    slug: "bundesliga",
    name: "Bundesliga",
    countryCode: "de",
    isBigFive: true,
    modeSlug: "big-five",
    logoUrl: LEAGUES_MAP["bundesliga"]
  },
  {
    slug: "ligue-1",
    name: "Ligue 1",
    countryCode: "fr",
    isBigFive: true,
    modeSlug: "big-five",
    logoUrl: LEAGUES_MAP["ligue 1"]
  },
  {
    slug: "brasileirao",
    name: "Brasileirão",
    countryCode: "br",
    isBigFive: false,
    modeSlug: "brasileirao",
    logoUrl: LEAGUES_MAP["brasileirão"]
  },
  {
    slug: "saudi-pro-league",
    name: "Saudi Pro League",
    countryCode: "sa",
    isBigFive: false,
    modeSlug: "saudi-pro",
    logoUrl: LEAGUES_MAP["saudi pro league"]
  }
];

const POSITION_LABEL_TO_CODE: Record<string, string> = {
  Goleiro: "GK",
  Defensor: "DEF",
  Zagueiro: "CB",
  "Lateral-esquerdo": "LB",
  "Lateral-direito": "RB",
  "Meio-campista": "MID",
  Volante: "CDM",
  "Meia Central": "CM",
  "Meia Ofensivo": "CAM",
  Atacante: "FWD",
  "Ponta-esquerda": "LW",
  "Ponta-direita": "RW",
  Ponta: "W",
  "Segundo Atacante": "SS",
  Centroavante: "ST"
};

const PRIMARY_POSITION_FALLBACK_CODE: Record<Player["primaryPosition"], string> = {
  Goleiro: "GK",
  Defensor: "DEF",
  "Meio-campista": "MID",
  Atacante: "FWD"
};

export function normalizeKey(value: string): string {
  return value
    .replace(/[łŁ]/g, "l")
    .replace(/[øØ]/g, "o")
    .replace(/[đĐ]/g, "d")
    .replace(/ß/g, "ss")
    .replace(/[æÆ]/g, "ae")
    .replace(/[œŒ]/g, "oe")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

export function toSlug(value: string): string {
  return normalizeKey(value)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function extractFotmobIdFromUrl(url?: string | null): string | null {
  if (!url) return null;
  const match = url.match(/\/(\d+)(?:_large)?\.(?:png|jpg|jpeg|webp|svg)(?:\?.*)?$/i);
  return match ? match[1] : null;
}

export function resolvePositionCode(
  labelPt: string,
  primaryFallback: Player["primaryPosition"]
): string {
  return POSITION_LABEL_TO_CODE[labelPt] ?? PRIMARY_POSITION_FALLBACK_CODE[primaryFallback];
}

export function isMissingRelationalSchemaError(
  error: { code?: string; message?: string } | null
): boolean {
  if (!error) return false;
  return (
    error.code === "PGRST205" ||
    error.code === "PGRST204" ||
    error.code === "PGRST202" ||
    error.code === "42P01" ||
    error.code === "42703" ||
    error.code === "42883"
  );
}

export async function ensureCountriesAndLeagues(): Promise<{
  countryCodeByName: Map<string, string>;
  leagueIdByName: Map<string, number>;
} | null> {
  if (!supabaseAdmin) return null;

  const { data: existingCountries, error: countryReadErr } = await supabaseAdmin
    .from("countries")
    .select("code, code3, name, flag_url, continent");

  if (countryReadErr) {
    if (isMissingRelationalSchemaError(countryReadErr)) {
      logWarn("relational", "Relational columns not found on countries. Apply migration 005 first.");
      return null;
    }
    throw new Error(`Failed reading countries: ${countryReadErr.message}`);
  }

  const existingByCode = new Map<string, { name: string; continent: string | null }>();
  const countryCodeByName = new Map<string, string>();

  for (const row of existingCountries ?? []) {
    const code = String(row.code).toLowerCase();
    const name = String(row.name);
    const continent = typeof row.continent === "string" ? row.continent : null;
    existingByCode.set(code, { name, continent });
    countryCodeByName.set(normalizeKey(name), code);
    countryCodeByName.set(code, code);
  }

  const countryUpserts: Array<{
    code: string;
    code3: string;
    name: string;
    flag_url: string;
    continent: string;
  }> = [];
  const seenCodes = new Set<string>();

  for (const [alias, info] of Object.entries(COUNTRIES_MAP)) {
    const code = info.code.toLowerCase();
    const current = existingByCode.get(code);
    if (!seenCodes.has(code) && (!current || !current.continent)) {
      seenCodes.add(code);
      const { continent } = normalizeCountry(info.name);
      countryUpserts.push({
        code,
        code3: info.code3,
        name: current?.name ?? info.name,
        flag_url: `https://flagcdn.com/${code}.svg`,
        continent
      });
    }
    countryCodeByName.set(normalizeKey(alias), code);
    countryCodeByName.set(normalizeKey(info.name), code);
  }

  if (countryUpserts.length > 0) {
    const { error } = await supabaseAdmin
      .from("countries")
      .upsert(countryUpserts, { onConflict: "code" });
    if (error) {
      logWarn("relational", `Countries upsert partial warning: ${error.message}`);
    } else {
      for (const item of countryUpserts) existingByCode.set(item.code, { name: item.name, continent: item.continent });
    }
  }

  const leagueRows = CANONICAL_LEAGUES.map((spec) => ({
    slug: spec.slug,
    name: spec.name,
    logo_url: spec.logoUrl,
    country_code: existingByCode.has(spec.countryCode) ? spec.countryCode : null,
    is_big_five: spec.isBigFive,
    tier: 1
  }));

  const { error: leagueUpsertErr } = await supabaseAdmin
    .from("leagues")
    .upsert(leagueRows, { onConflict: "slug" });
  if (leagueUpsertErr) {
    throw new Error(`Failed upserting leagues: ${leagueUpsertErr.message}`);
  }

  const { data: allLeagues, error: leagueReadErr } = await supabaseAdmin
    .from("leagues")
    .select("id, slug, name, logo_url");
  if (leagueReadErr) throw new Error(`Failed reading leagues: ${leagueReadErr.message}`);

  const leagueIdByName = new Map<string, number>();
  const leagueIdBySlug = new Map<string, number>();
  const leagueExtRows: Array<{
    entity_type: "league";
    entity_id: number;
    provider: string;
    external_id: string;
  }> = [];

  for (const row of allLeagues ?? []) {
    const id = Number(row.id);
    const slug = String(row.slug);
    const name = String(row.name);
    leagueIdBySlug.set(slug, id);
    leagueIdByName.set(normalizeKey(name), id);
    leagueIdByName.set(normalizeKey(slug), id);

    const fotmobId = extractFotmobIdFromUrl(typeof row.logo_url === "string" ? row.logo_url : null);
    if (fotmobId) {
      leagueExtRows.push({
        entity_type: "league",
        entity_id: id,
        provider: "fotmob",
        external_id: fotmobId
      });
    }
  }

  const modeLinks = CANONICAL_LEAGUES
    .map((spec) => {
      const leagueId = leagueIdBySlug.get(spec.slug);
      return leagueId ? { league_id: leagueId, game_mode_slug: spec.modeSlug } : null;
    })
    .filter((item): item is { league_id: number; game_mode_slug: string } => item !== null);

  if (modeLinks.length > 0) {
    const { error } = await supabaseAdmin
      .from("league_game_modes")
      .upsert(modeLinks, { onConflict: "league_id,game_mode_slug" });
    if (error) throw new Error(`Failed upserting league_game_modes: ${error.message}`);
  }

  if (leagueExtRows.length > 0) {
    const { error } = await supabaseAdmin
      .from("entity_external_ids")
      .upsert(leagueExtRows, { onConflict: "entity_type,provider,external_id" });
    if (error) logWarn("relational", `League external_ids warning: ${error.message}`);
  }

  logStep("relational", `Synced ${leagueRows.length} leagues and ${countryCodeByName.size} country aliases.`);
  return { countryCodeByName, leagueIdByName };
}

export interface ClubLookup {
  byName: Map<string, number>;
  bySlug: Map<string, number>;
}

export function resolveClubId(rawName: string, lookup: ClubLookup): number | undefined {
  const clean = rawName.trim();
  if (!clean || clean === "Lenda") return undefined;
  return (
    lookup.byName.get(normalizeKey(clean)) ??
    lookup.byName.get(normalizeKey(normalizeClubName(clean))) ??
    lookup.bySlug.get(toSlug(clean))
  );
}

async function loadAllClubsRows(): Promise<
  Array<{ id: number; name: string; slug: string | null; logo_url: string | null }>
> {
  if (!supabaseAdmin) return [];
  const all: Array<{ id: number; name: string; slug: string | null; logo_url: string | null }> = [];
  let offset = 0;
  const pageSize = 1000;

  while (true) {
    const { data, error } = await supabaseAdmin
      .from("clubs")
      .select("id, name, slug, logo_url")
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1);

    if (error) throw new Error(`Failed reading clubs: ${error.message}`);
    if (!data || data.length === 0) break;

    for (const row of data) {
      all.push({
        id: Number(row.id),
        name: String(row.name),
        slug: typeof row.slug === "string" ? row.slug : null,
        logo_url: typeof row.logo_url === "string" ? row.logo_url : null
      });
    }
    if (data.length < pageSize) break;
    offset += pageSize;
  }

  return all;
}

export async function ensureClubCatalog(
  leagueIdByName: Map<string, number>
): Promise<ClubLookup> {
  if (!supabaseAdmin) return { byName: new Map(), bySlug: new Map() };

  const existingClubs = await loadAllClubsRows();

  const clubIdByName = new Map<string, number>();
  const clubIdBySlug = new Map<string, number>();

  for (const row of existingClubs ?? []) {
    const id = Number(row.id);
    const name = String(row.name);
    const slug = typeof row.slug === "string" && row.slug ? row.slug : toSlug(name);
    clubIdByName.set(normalizeKey(name), id);
    clubIdBySlug.set(slug, id);
  }

  const newClubRows: Array<{
    name: string;
    slug: string;
    current_league_id: number | null;
    logo_url: string;
  }> = [];
  const existingClubUpdates: Array<{ id: number; current_league_id: number | null }> = [];
  const seenSlugs = new Set<string>(clubIdBySlug.keys());

  for (const club of ALL_ACTIVE_CLUBS) {
    const slug = toSlug(club.name);
    const leagueId = leagueIdByName.get(normalizeKey(club.league)) ?? null;
    const existingId = clubIdByName.get(normalizeKey(club.name)) ?? clubIdBySlug.get(slug);
    if (existingId) {
      if (leagueId !== null) existingClubUpdates.push({ id: existingId, current_league_id: leagueId });
      continue;
    }
    if (seenSlugs.has(slug)) continue;
    seenSlugs.add(slug);
    newClubRows.push({
      name: club.name,
      slug,
      current_league_id: leagueId,
      logo_url: getClubLogo(club.name)
    });
  }

  for (let i = 0; i < newClubRows.length; i += 50) {
    const { error } = await supabaseAdmin
      .from("clubs")
      .upsert(newClubRows.slice(i, i + 50), { onConflict: "name", ignoreDuplicates: true });
    if (error) logWarn("relational", `Club catalog upsert warning: ${error.message}`);
  }

  for (let i = 0; i < existingClubUpdates.length; i += 20) {
    const chunk = existingClubUpdates.slice(i, i + 20);
    await Promise.all(
      chunk.map((item) =>
        supabaseAdmin!
          .from("clubs")
          .update({ current_league_id: item.current_league_id })
          .eq("id", item.id)
      )
    );
  }

  const refreshedClubs = await loadAllClubsRows();

  const canonicalClubNames = new Set(ALL_ACTIVE_CLUBS.map((c) => normalizeKey(c.name)));
  const canonicalClubSlugs = new Set(ALL_ACTIVE_CLUBS.map((c) => toSlug(c.name)));
  const clubIdByFotmobId = new Map<string, number>();
  const extRowsByKey = new Map<
    string,
    { entity_type: "club"; entity_id: number; provider: string; external_id: string }
  >();

  // First pass: map canonical active clubs first so homonyms never steal their FotMob ID
  const orderedClubs = [...refreshedClubs].sort((a, b) => {
    const aCanon = canonicalClubNames.has(normalizeKey(a.name)) || canonicalClubSlugs.has(toSlug(a.name)) ? 0 : 1;
    const bCanon = canonicalClubNames.has(normalizeKey(b.name)) || canonicalClubSlugs.has(toSlug(b.name)) ? 0 : 1;
    if (aCanon !== bCanon) return aCanon - bCanon;
    return a.id - b.id;
  });

  for (const row of orderedClubs) {
    const id = Number(row.id);
    const name = String(row.name);
    const slug = typeof row.slug === "string" && row.slug ? row.slug : toSlug(name);
    const normName = normalizeKey(name);
    const ptNorm = normalizeKey(normalizeClubName(name));
    if (!clubIdByName.has(normName)) clubIdByName.set(normName, id);
    if (!clubIdByName.has(ptNorm)) clubIdByName.set(ptNorm, id);
    if (!clubIdBySlug.has(slug)) clubIdBySlug.set(slug, id);

    const exactLogoUrl = getClubLogo(name);
    const fotmobId =
      extractFotmobIdFromUrl(exactLogoUrl !== DEFAULT_CLUB_LOGO ? exactLogoUrl : null) ??
      (canonicalClubNames.has(normName) ? extractFotmobIdFromUrl(row.logo_url) : null);

    if (fotmobId && !clubIdByFotmobId.has(fotmobId)) {
      clubIdByFotmobId.set(fotmobId, id);
      extRowsByKey.set(`fotmob:${fotmobId}`, {
        entity_type: "club",
        entity_id: id,
        provider: "fotmob",
        external_id: fotmobId
      });
    }
  }

  for (const club of ALL_ACTIVE_CLUBS) {
    const id = clubIdByName.get(normalizeKey(club.name)) ?? clubIdBySlug.get(toSlug(club.name));
    if (!id) continue;
    extRowsByKey.set(`wikidata:${club.qid}`, {
      entity_type: "club",
      entity_id: id,
      provider: "wikidata",
      external_id: club.qid
    });
  }

  for (const [alias, url] of Object.entries(FOTMOB_CLUB_MAP)) {
    const fotmobId = extractFotmobIdFromUrl(url);
    const matchedId =
      (fotmobId ? clubIdByFotmobId.get(fotmobId) : undefined) ??
      clubIdByName.get(normalizeKey(alias)) ??
      clubIdBySlug.get(toSlug(alias));
    if (matchedId) {
      clubIdByName.set(normalizeKey(alias), matchedId);
    }
  }

  const extRows = Array.from(extRowsByKey.values());
  for (let i = 0; i < extRows.length; i += 100) {
    const { error } = await supabaseAdmin
      .from("entity_external_ids")
      .upsert(extRows.slice(i, i + 100), { onConflict: "entity_type,provider,external_id" });
    if (error) logWarn("relational", `Club external_ids warning: ${error.message}`);
  }

  logStep("relational", `Catalog ready with ${clubIdByName.size} club name mappings.`);
  return { byName: clubIdByName, bySlug: clubIdBySlug };
}

export async function ensureClubsExistByNames(
  clubNames: string[],
  clubLookup: ClubLookup
): Promise<void> {
  if (!supabaseAdmin) return;

  const missingBySlug = new Map<string, { name: string; slug: string; logo_url: string }>();
  for (const rawName of clubNames) {
    const clean = rawName.trim();
    if (!clean || clean === "Lenda") continue;
    if (resolveClubId(clean, clubLookup)) continue;
    const slug = toSlug(clean);
    if (!slug || missingBySlug.has(slug)) continue;

    const resolvedLogo = getClubLogo(clean);
    missingBySlug.set(slug, {
      name: clean,
      slug,
      logo_url: resolvedLogo || DEFAULT_CLUB_LOGO
    });
  }

  const missingList = Array.from(missingBySlug.values());
  if (missingList.length === 0) return;

  for (let i = 0; i < missingList.length; i += 50) {
    const batch = missingList.slice(i, i + 50);
    const { error } = await supabaseAdmin
      .from("clubs")
      .upsert(batch, { onConflict: "name", ignoreDuplicates: true });
    if (error) logWarn("relational", `Missing club upsert warning: ${error.message}`);
  }

  const reloaded = await loadAllClubsRows();

  for (const row of reloaded) {
    const id = row.id;
    const name = row.name;
    const slug = row.slug && row.slug.length > 0 ? row.slug : toSlug(name);
    clubLookup.byName.set(normalizeKey(name), id);
    clubLookup.byName.set(normalizeKey(normalizeClubName(name)), id);
    clubLookup.bySlug.set(slug, id);
  }
}

async function ensureMissingHistoricalClubs(
  players: Player[],
  clubLookup: ClubLookup
): Promise<void> {
  const clubNames: string[] = [];
  for (const player of players) {
    clubNames.push(player.currentClub, ...(player.pastClubs ?? []));
  }
  await ensureClubsExistByNames(clubNames, clubLookup);
}

export async function syncPlayersRelationalSlice(
  players: Player[],
  clubLookup: ClubLookup,
  countryCodeByName: Map<string, string>,
  source: ProviderName = "wikidata"
): Promise<void> {
  if (!supabaseAdmin || players.length === 0) return;

  await ensureMissingHistoricalClubs(players, clubLookup);

  const nowIso = new Date().toISOString();
  const statsRows: Array<{
    player_id: number;
    career_goals: number;
    sitelinks: number;
    popularity_score: number;
    difficulty_tier: number;
    stats_source: string;
    updated_at: string;
  }> = [];

  const stintMap = new Map<
    string,
    {
      player_id: number;
      club_id: number;
      period_key: string;
      is_current: boolean;
      source: string;
      updated_at: string;
    }
  >();

  const posMap = new Map<string, { player_id: number; position_code: string; is_primary: boolean }>();
  const extPlayerMap = new Map<
    string,
    { entity_type: "player"; entity_id: number; provider: string; external_id: string }
  >();
  const fkUpdates: Array<{
    id: number;
    nationality_country_code: string | null;
    current_club_id: number | null;
    is_retired: boolean;
  }> = [];

  for (const player of players) {
    const currentClubId = resolveClubId(player.currentClub, clubLookup) ?? null;

    const nationalityCode =
      countryCodeByName.get(normalizeKey(player.nationality)) ?? null;

    statsRows.push({
      player_id: player.id,
      career_goals: player.careerGoals,
      sitelinks: player.sitelinks ?? 10,
      popularity_score: player.popularityScore ?? 0,
      difficulty_tier: player.difficultyTier ?? 2,
      stats_source: "wikidata",
      updated_at: nowIso
    });

    const clubHistoryNames = new Set<string>([
      ...(player.pastClubs ?? []),
      ...(player.currentClub && player.currentClub !== "Lenda" ? [player.currentClub] : [])
    ]);

    for (const clubName of clubHistoryNames) {
      const clubId = resolveClubId(clubName, clubLookup);
      if (!clubId) continue;
      const key = `${player.id}:${clubId}:career`;
      const isCurrent = Boolean(currentClubId && clubId === currentClubId);
      const prev = stintMap.get(key);
      stintMap.set(key, {
        player_id: player.id,
        club_id: clubId,
        period_key: "career",
        is_current: Boolean(prev?.is_current || isCurrent),
        source: "wikidata",
        updated_at: nowIso
      });
    }

    const primaryCode = resolvePositionCode(player.primaryPosition, player.primaryPosition);
    const positionList = player.positions.length > 0 ? player.positions : [player.primaryPosition];
    for (const label of positionList) {
      const code = resolvePositionCode(label, player.primaryPosition);
      const key = `${player.id}:${code}`;
      const prev = posMap.get(key);
      posMap.set(key, {
        player_id: player.id,
        position_code: code,
        is_primary: Boolean(prev?.is_primary || code === primaryCode)
      });
    }

    const qid = player.externalIds?.wikidata;
    if (qid) {
      extPlayerMap.set(qid, {
        entity_type: "player",
        entity_id: player.id,
        provider: "wikidata",
        external_id: qid
      });
    }

    fkUpdates.push({
      id: player.id,
      nationality_country_code: nationalityCode,
      current_club_id: currentClubId,
      is_retired: Boolean(player.isIcon)
    });
  }

  const existingSourceByPlayerId = new Map<number, string>();
  const allBatchIds = players.map((p) => p.id);
  for (let i = 0; i < allBatchIds.length; i += 200) {
    const { data: existingStats } = await supabaseAdmin
      .from("player_stats")
      .select("player_id, stats_source")
      .in("player_id", allBatchIds.slice(i, i + 200));
    for (const row of existingStats ?? []) {
      existingSourceByPlayerId.set(Number(row.player_id), String(row.stats_source || "wikidata"));
    }
  }

  const filteredStatsRows = statsRows
    .filter((row) => canOverwriteStats(existingSourceByPlayerId.get(row.player_id), source))
    .map((row) => ({ ...row, stats_source: source }));

  for (let i = 0; i < filteredStatsRows.length; i += 200) {
    const { error } = await supabaseAdmin
      .from("player_stats")
      .upsert(filteredStatsRows.slice(i, i + 200), { onConflict: "player_id" });
    if (error) throw new Error(`Failed upserting player_stats: ${error.message}`);
  }

  const playerIds = players.map((p) => p.id);
  for (let i = 0; i < playerIds.length; i += 200) {
    const { error } = await supabaseAdmin
      .from("player_club_stints")
      .update({ is_current: false })
      .in("player_id", playerIds.slice(i, i + 200))
      .eq("is_current", true);
    if (error) throw new Error(`Failed clearing previous current stints: ${error.message}`);
  }

  const stints = Array.from(stintMap.values());
  for (let i = 0; i < stints.length; i += 200) {
    const { error } = await supabaseAdmin
      .from("player_club_stints")
      .upsert(stints.slice(i, i + 200), { onConflict: "player_id,club_id,period_key" });
    if (error) throw new Error(`Failed upserting player_club_stints: ${error.message}`);
  }

  const positions = Array.from(posMap.values());
  for (let i = 0; i < positions.length; i += 200) {
    const { error } = await supabaseAdmin
      .from("player_positions")
      .upsert(positions.slice(i, i + 200), { onConflict: "player_id,position_code" });
    if (error) throw new Error(`Failed upserting player_positions: ${error.message}`);
  }

  const extPlayers = Array.from(extPlayerMap.values());
  for (let i = 0; i < extPlayers.length; i += 200) {
    const { error } = await supabaseAdmin
      .from("entity_external_ids")
      .upsert(extPlayers.slice(i, i + 200), { onConflict: "entity_type,provider,external_id" });
    if (error) logWarn("relational", `Player external_ids warning: ${error.message}`);
  }

  const concurrency = 20;
  for (let i = 0; i < fkUpdates.length; i += concurrency) {
    const chunk = fkUpdates.slice(i, i + concurrency);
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
    const failed = results.find((res) => res.error);
    if (failed?.error) {
      throw new Error(`Failed updating player FKs: ${failed.error.message}`);
    }
  }
}

export async function refreshPlayersPlayable(): Promise<boolean> {
  if (!supabaseAdmin) return false;
  const { error } = await supabaseAdmin.rpc("refresh_players_playable");
  if (error) {
    if (isMissingRelationalSchemaError(error)) {
      logWarn("relational", "RPC refresh_players_playable() not found yet. Apply migration 006.");
      return false;
    }
    throw new Error(`Failed refreshing mv_players_playable: ${error.message}`);
  }
  logStep("relational", "Refreshed materialized view mv_players_playable.");
  return true;
}
