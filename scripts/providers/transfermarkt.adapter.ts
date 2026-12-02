import { createReadStream, existsSync } from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { Readable } from "node:stream";
import { createGunzip } from "node:zlib";
import {
  resolvePlayerIdentity,
  type PlayerIdentityIndex
} from "../sync/entity-resolver.ts";
import { logStep, logWarn } from "../sync/logger.ts";
import { CORE_MODE_COMPETITIONS, evaluateNewPlayerEntry } from "../sync/rarity-model.ts";
import {
  ProviderClubRecordSchema,
  ProviderPlayerRecordSchema,
  type ProviderClubRecord,
  type ProviderPlayerRecord
} from "./provider.types.ts";

const USER_AGENT = "FootleDataSync/2.0 (https://github.com/footle)";

export const TM_COMPETITION_LEAGUE_MAP: Record<string, { league: string; mode: string }> = {
  GB1: { league: "Premier League", mode: "big-five" },
  ES1: { league: "La Liga", mode: "big-five" },
  IT1: { league: "Serie A", mode: "big-five" },
  L1: { league: "Bundesliga", mode: "big-five" },
  FR1: { league: "Ligue 1", mode: "big-five" }
};

const BIG_FIVE_COMP_IDS = new Set(Object.keys(TM_COMPETITION_LEAGUE_MAP));

export interface TransfermarktLoadOptions {
  baseUrl?: string;
  localDir?: string;
  mode: "enrich-only" | "full";
  identityIndex: PlayerIdentityIndex;
}

interface RawSelectedPlayer {
  externalId: string;
  isExistingMatch: boolean;
  trackAllStints: boolean;
  name: string;
  knownName: string;
  birthDate: string | null;
  nationality: string;
  heightCm: number | null;
  position: string;
  subPosition: string | null;
  currentClubExternalId: string | null;
  currentClubName: string | null;
  domesticCompetitionId: string | null;
  photoUrl: string | null;
  marketValueEur: number | null;
  peakMarketValueEur: number | null;
  lastSeason: number | null;
  careerGoals: number;
  careerAssists: number;
  careerAppearances: number;
  bigFiveAppearances: number;
  stintsByClubId: Map<
    string,
    { goals: number; assists: number; appearances: number; firstDate: string | null; lastDate: string | null }
  >;
}

export interface TransfermarktLoadResult {
  players: ProviderPlayerRecord[];
  clubsById: Map<string, ProviderClubRecord>;
  scannedPlayers: number;
  scannedAppearances: number;
  invalidRecords: number;
  filteredOutByRarity: number;
}

export function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      fields.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

async function openCsvStream(
  tableName: string,
  options: Pick<TransfermarktLoadOptions, "baseUrl" | "localDir">
): Promise<Readable> {
  if (options.localDir) {
    const gzPath = path.join(options.localDir, `${tableName}.csv.gz`);
    if (existsSync(gzPath)) {
      return createReadStream(gzPath).pipe(createGunzip());
    }
    const rawPath = path.join(options.localDir, `${tableName}.csv`);
    if (existsSync(rawPath)) {
      return createReadStream(rawPath);
    }
    throw new Error(`File not found in --dir=${options.localDir}: ${tableName}.csv(.gz)`);
  }

  if (!options.baseUrl || !options.baseUrl.startsWith("https://")) {
    throw new Error(
      "TRANSFERMARKT_DATA_BASE_URL (https://...) or --dir=<local-folder> is required."
    );
  }

  const normalizedBase = options.baseUrl.replace(/\/+$/, "");
  const url = `${normalizedBase}/${tableName}.csv.gz`;
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });

  if (!res.ok || !res.body) {
    throw new Error(`Failed downloading ${tableName}.csv.gz: HTTP ${res.status} ${res.statusText}`);
  }

  const nodeStream = Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]);
  return nodeStream.pipe(createGunzip());
}

async function streamCsvRows(
  tableName: string,
  options: Pick<TransfermarktLoadOptions, "baseUrl" | "localDir">,
  onRow: (row: Record<string, string>, rowIndex: number) => void
): Promise<number> {
  const stream = await openCsvStream(tableName, options);
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

  let headers: string[] | null = null;
  let count = 0;

  for await (const line of rl) {
    if (!line) continue;
    if (!headers) {
      headers = parseCsvLine(line).map((h) => h.trim().replace(/^\uFEFF/, ""));
      continue;
    }
    const values = parseCsvLine(line);
    const record: Record<string, string> = {};
    for (let i = 0; i < headers.length; i++) {
      record[headers[i]] = values[i] ?? "";
    }
    count++;
    onRow(record, count);
  }

  return count;
}

function parseDateOnly(raw?: string): string | null {
  if (!raw) return null;
  const part = raw.trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(part) ? part : null;
}

function parseValidHeight(raw?: string): number | null {
  if (!raw) return null;
  const num = Math.round(Number(raw));
  return Number.isFinite(num) && num >= 150 && num <= 220 ? num : null;
}

function parseNonNegativeInt(raw?: string): number {
  if (!raw) return 0;
  const num = Math.round(Number(raw));
  return Number.isFinite(num) && num > 0 ? num : 0;
}

function parseHttpsUrl(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return trimmed.startsWith("https://") ? trimmed : null;
}

export async function loadTransfermarktRecords(
  options: TransfermarktLoadOptions
): Promise<TransfermarktLoadResult> {
  logStep("transfermarkt", "Streaming clubs.csv.gz...");
  const clubsById = new Map<string, ProviderClubRecord>();

  await streamCsvRows("clubs", options, (row) => {
    const parsed = ProviderClubRecordSchema.safeParse({
      externalId: row.club_id?.trim(),
      name: row.name?.trim(),
      competitionId: row.domestic_competition_id?.trim() || null
    });
    if (parsed.success) {
      clubsById.set(parsed.data.externalId, parsed.data);
    }
  });
  logStep("transfermarkt", `Loaded ${clubsById.size} clubs from dataset.`);

  logStep("transfermarkt", `Streaming players.csv.gz (mode=${options.mode})...`);
  const selectedPlayers = new Map<string, RawSelectedPlayer>();

  const scannedPlayers = await streamCsvRows("players", options, (row) => {
    const externalId = row.player_id?.trim();
    const name = row.name?.trim();
    if (!externalId || !name) return;

    const birthDate = parseDateOnly(row.date_of_birth);
    const currentClubId = row.current_club_id?.trim() || null;
    const clubRecord = currentClubId ? clubsById.get(currentClubId) : undefined;
    const domesticComp =
      row.current_club_domestic_competition_id?.trim() || clubRecord?.competitionId || null;
    const lastSeason = parseNonNegativeInt(row.last_season);
    const rawNationality =
      row.country_of_citizenship?.trim() || row.country_of_birth?.trim() || "Desconhecido";
    const photoUrl = parseHttpsUrl(row.image_url);
    const marketValueRaw = parseNonNegativeInt(row.market_value_in_eur);
    const peakValueRaw = Math.max(
      marketValueRaw,
      parseNonNegativeInt(row.highest_market_value_in_eur)
    );

    const resolution = resolvePlayerIdentity(
      {
        provider: "transfermarkt",
        externalId,
        name,
        knownName: name,
        birthDate,
        nationality: rawNationality
      },
      options.identityIndex
    );

    const isExistingMatch = resolution.playerId !== null;
    const isFullCandidate =
      options.mode === "full" &&
      Boolean(birthDate && photoUrl && rawNationality && rawNationality !== "Desconhecido");

    if (!isExistingMatch && !isFullCandidate) return;

    const isCoreActive = Boolean(domesticComp && CORE_MODE_COMPETITIONS[domesticComp]) && lastSeason >= 2024;
    const trackAllStints = isExistingMatch || isCoreActive || peakValueRaw >= 5_000_000;

    selectedPlayers.set(externalId, {
      externalId,
      isExistingMatch,
      trackAllStints,
      name,
      knownName: name,
      birthDate,
      nationality: rawNationality,
      heightCm: parseValidHeight(row.height_in_cm),
      position: row.position?.trim() || "Attack",
      subPosition: row.sub_position?.trim() || null,
      currentClubExternalId: currentClubId,
      currentClubName: row.current_club_name?.trim() || clubRecord?.name || null,
      domesticCompetitionId: domesticComp,
      photoUrl,
      marketValueEur: marketValueRaw || null,
      peakMarketValueEur: peakValueRaw || null,
      lastSeason: lastSeason || null,
      careerGoals: 0,
      careerAssists: 0,
      careerAppearances: 0,
      bigFiveAppearances: 0,
      stintsByClubId: new Map()
    });
  });

  logStep(
    "transfermarkt",
    `Scanned ${scannedPlayers} players -> tracking ${selectedPlayers.size} candidates.`
  );

  logStep("transfermarkt", "Streaming appearances.csv.gz for career goals, assists, and stints...");
  const scannedAppearances = await streamCsvRows("appearances", options, (row, idx) => {
    if (idx % 500000 === 0) {
      logStep("transfermarkt", `Processed ${idx.toLocaleString("en-US")} appearance rows...`);
    }
    const playerId = row.player_id?.trim();
    if (!playerId) return;
    const target = selectedPlayers.get(playerId);
    if (!target) return;

    const goals = parseNonNegativeInt(row.goals);
    const assists = parseNonNegativeInt(row.assists);
    const date = parseDateOnly(row.date);
    const clubId = row.player_club_id?.trim();
    const compId =
      row.competition_id?.trim() || (clubId ? clubsById.get(clubId)?.competitionId : null) || "";
    const isBigFiveRow = BIG_FIVE_COMP_IDS.has(compId);

    target.careerGoals += goals;
    target.careerAssists += assists;
    target.careerAppearances += 1;
    if (isBigFiveRow) target.bigFiveAppearances += 1;

    if (!clubId || (!target.trackAllStints && !isBigFiveRow)) return;

    const stint = target.stintsByClubId.get(clubId);
    if (!stint) {
      target.stintsByClubId.set(clubId, {
        goals,
        assists,
        appearances: 1,
        firstDate: date,
        lastDate: date
      });
      return;
    }

    stint.goals += goals;
    stint.assists += assists;
    stint.appearances += 1;
    if (date && (!stint.firstDate || date < stint.firstDate)) stint.firstDate = date;
    if (date && (!stint.lastDate || date > stint.lastDate)) stint.lastDate = date;
  });

  logStep("transfermarkt", `Scanned ${scannedAppearances} appearance rows.`);

  const validated: ProviderPlayerRecord[] = [];
  let invalidRecords = 0;
  let filteredOutByRarity = 0;

  for (const item of selectedPlayers.values()) {
    if (!item.isExistingMatch) {
      const entry = evaluateNewPlayerEntry({
        birthDate: item.birthDate,
        photoUrl: item.photoUrl,
        nationality: item.nationality,
        domesticCompetitionId: item.domesticCompetitionId,
        lastSeason: item.lastSeason ?? 0,
        marketValueEur: item.marketValueEur ?? 0,
        peakMarketValueEur: item.peakMarketValueEur ?? 0,
        totalAppearances: item.careerAppearances,
        bigFiveAppearances: item.bigFiveAppearances,
        sitelinks: 0
      });
      if (!entry.eligible) {
        filteredOutByRarity++;
        continue;
      }
    }

    const stints = Array.from(item.stintsByClubId.entries()).map(([clubExternalId, metrics]) => ({
      clubExternalId,
      clubName: clubsById.get(clubExternalId)?.name || clubExternalId,
      isCurrent: Boolean(item.currentClubExternalId && clubExternalId === item.currentClubExternalId),
      goals: metrics.goals,
      assists: metrics.assists,
      appearances: metrics.appearances,
      firstDate: metrics.firstDate,
      lastDate: metrics.lastDate
    }));

    const parsed = ProviderPlayerRecordSchema.safeParse({
      provider: "transfermarkt",
      externalId: item.externalId,
      name: item.name,
      knownName: item.knownName,
      birthDate: item.birthDate,
      nationality: item.nationality,
      heightCm: item.heightCm,
      position: item.position,
      subPosition: item.subPosition,
      currentClubExternalId: item.currentClubExternalId,
      currentClubName: item.currentClubName,
      domesticCompetitionId: item.domesticCompetitionId,
      photoUrl: item.photoUrl,
      marketValueEur: item.marketValueEur,
      peakMarketValueEur: item.peakMarketValueEur,
      lastSeason: item.lastSeason,
      careerGoals: item.careerGoals,
      careerAssists: item.careerAssists,
      careerAppearances: item.careerAppearances,
      bigFiveAppearances: item.bigFiveAppearances,
      stints
    });

    if (parsed.success) {
      validated.push(parsed.data);
    } else {
      invalidRecords++;
    }
  }

  if (invalidRecords > 0) {
    logWarn("transfermarkt", `Skipped ${invalidRecords} records failing Zod validation.`);
  }

  return {
    players: validated,
    clubsById,
    scannedPlayers,
    scannedAppearances,
    invalidRecords,
    filteredOutByRarity
  };
}
