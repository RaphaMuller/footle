import { createReadStream, existsSync } from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { Readable } from "node:stream";
import { createGunzip } from "node:zlib";
import { parseCsvLine, TM_COMPETITION_LEAGUE_MAP } from "./providers/transfermarkt.adapter.ts";
import { loadPlayerIdentityIndex, resolvePlayerIdentity } from "./sync/entity-resolver.ts";
import { logStep } from "./sync/logger.ts";

const USER_AGENT = "FootleDataAudit/1.0 (https://github.com/footle)";
const BIG_FIVE_CODES = new Set(Object.keys(TM_COMPETITION_LEAGUE_MAP));

const COMPETITION_LABELS: Record<string, string> = {
  GB1: "Premier League (ENG)",
  ES1: "La Liga (ESP)",
  IT1: "Serie A (ITA)",
  L1: "Bundesliga (GER)",
  FR1: "Ligue 1 (FRA)",
  PO1: "Liga Portugal (POR)",
  NL1: "Eredivisie (NED)",
  TR1: "Süper Lig (TUR)",
  BE1: "Jupiler Pro League (BEL)",
  RU1: "Russian Premier League",
  UKR1: "Ukrainian Premier League",
  GR1: "Super League Greece",
  SC1: "Scottish Premiership",
  DK1: "Danish Superliga"
};

interface AuditPlayer {
  id: string;
  name: string;
  birthDate: string | null;
  nationality: string;
  currentClub: string;
  compId: string;
  lastSeason: number;
  hasValidPhoto: boolean;
  hasBirthDate: boolean;
  hasNationality: boolean;
  marketValueEur: number;
  peakValueEur: number;
  totalApps: number;
  bigFiveApps: number;
  goals: number;
  assists: number;
  inDb: boolean;
}

type RarityLayer = "L1_STAR" | "L2_KNOWN" | "L3_NICHE" | "BLOCKED";

async function openCsvStream(tableName: string, baseUrl?: string, localDir?: string): Promise<Readable> {
  if (localDir) {
    const gz = path.join(localDir, `${tableName}.csv.gz`);
    if (existsSync(gz)) return createReadStream(gz).pipe(createGunzip());
    const raw = path.join(localDir, `${tableName}.csv`);
    if (existsSync(raw)) return createReadStream(raw);
    throw new Error(`Missing ${tableName}.csv(.gz) in ${localDir}`);
  }
  if (!baseUrl || !baseUrl.startsWith("https://")) {
    throw new Error("TRANSFERMARKT_DATA_BASE_URL (https://...) or --dir=<path> is required.");
  }
  const url = `${baseUrl.replace(/\/+$/, "")}/${tableName}.csv.gz`;
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} downloading ${tableName}.csv.gz`);
  return Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]).pipe(createGunzip());
}

async function streamRows(
  tableName: string,
  baseUrl: string | undefined,
  localDir: string | undefined,
  onRow: (row: Record<string, string>, idx: number) => void
): Promise<number> {
  const rl = readline.createInterface({
    input: await openCsvStream(tableName, baseUrl, localDir),
    crlfDelay: Infinity
  });
  let headers: string[] | null = null;
  let count = 0;
  for await (const line of rl) {
    if (!line) continue;
    if (!headers) {
      headers = parseCsvLine(line).map((h) => h.trim().replace(/^\uFEFF/, ""));
      continue;
    }
    const vals = parseCsvLine(line);
    const row: Record<string, string> = {};
    for (let i = 0; i < headers.length; i++) row[headers[i]] = vals[i] ?? "";
    count++;
    onRow(row, count);
  }
  return count;
}

function classifyLayer(p: AuditPlayer): RarityLayer {
  if (!p.hasBirthDate || !p.hasValidPhoto || !p.hasNationality) return "BLOCKED";
  if (p.peakValueEur >= 30_000_000 || p.bigFiveApps >= 150) return "L1_STAR";
  if (p.peakValueEur >= 8_000_000 || p.bigFiveApps >= 50 || p.totalApps >= 100) return "L2_KNOWN";
  if (p.peakValueEur >= 2_000_000 || p.totalApps >= 20) return "L3_NICHE";
  return "BLOCKED";
}

function formatEur(val: number): string {
  if (val >= 1_000_000) return `€${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 1_000) return `€${Math.round(val / 1_000)}k`;
  return "€0";
}

async function main() {
  const localDir = process.argv.find((a) => a.startsWith("--dir="))?.split("=")[1];
  const baseUrl = process.env.TRANSFERMARKT_DATA_BASE_URL?.trim();

  logStep("audit", "Loading current Supabase player index (read-only)...");
  const index = await loadPlayerIdentityIndex();

  logStep("audit", `Current DB has ${index.byId.size} players.`);

  const clubCompById = new Map<string, string>();
  await streamRows("clubs", baseUrl, localDir, (row) => {
    const id = row.club_id?.trim();
    const comp = row.domestic_competition_id?.trim() || "";
    if (id) clubCompById.set(id, comp);
  });

  const playersById = new Map<string, AuditPlayer>();
  const totalPlayers = await streamRows("players", baseUrl, localDir, (row) => {
    const id = row.player_id?.trim();
    const name = row.name?.trim();
    if (!id || !name) return;

    const rawDob = row.date_of_birth?.trim().slice(0, 10) || "";
    const birthDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDob) ? rawDob : null;
    const nationality = row.country_of_citizenship?.trim() || row.country_of_birth?.trim() || "";
    const photo = row.image_url?.trim() || "";
    const marketVal = Math.max(0, Math.round(Number(row.market_value_in_eur || 0)));
    const peakVal = Math.max(marketVal, Math.round(Number(row.highest_market_value_in_eur || 0)));
    const compId =
      row.current_club_domestic_competition_id?.trim() ||
      clubCompById.get(row.current_club_id?.trim() || "") ||
      "";
    const inDb =
      resolvePlayerIdentity(
        {
          provider: "transfermarkt",
          externalId: id,
          name,
          knownName: name,
          birthDate,
          nationality
        },
        index
      ).playerId !== null;

    playersById.set(id, {
      id,
      name,
      birthDate,
      nationality,
      currentClub: row.current_club_name?.trim() || "Unknown",
      compId,
      lastSeason: Number(row.last_season || 0),
      hasValidPhoto: photo.startsWith("https://"),
      hasBirthDate: Boolean(birthDate),
      hasNationality: Boolean(nationality),
      marketValueEur: marketVal,
      peakValueEur: peakVal,
      totalApps: 0,
      bigFiveApps: 0,
      goals: 0,
      assists: 0,
      inDb
    });
  });

  logStep("audit", `Loaded ${totalPlayers} players. Streaming appearances.csv.gz...`);
  const totalAppsRows = await streamRows("appearances", baseUrl, localDir, (row, idx) => {
    if (idx % 500000 === 0) logStep("audit", `Scanned ${idx.toLocaleString("en-US")} appearances...`);
    const pid = row.player_id?.trim();
    if (!pid) return;
    const p = playersById.get(pid);
    if (!p) return;

    const goals = Math.max(0, Math.round(Number(row.goals || 0)));
    const assists = Math.max(0, Math.round(Number(row.assists || 0)));
    const compId = row.competition_id?.trim() || clubCompById.get(row.player_club_id?.trim() || "") || "";

    p.totalApps += 1;
    p.goals += goals;
    p.assists += assists;
    if (BIG_FIVE_CODES.has(compId)) p.bigFiveApps += 1;
  });

  logStep("audit", `Finished scanning ${totalAppsRows.toLocaleString("en-US")} appearance rows.`);

  const countsAll: Record<RarityLayer, number> = { L1_STAR: 0, L2_KNOWN: 0, L3_NICHE: 0, BLOCKED: 0 };
  const countsNew: Record<RarityLayer, number> = { L1_STAR: 0, L2_KNOWN: 0, L3_NICHE: 0, BLOCKED: 0 };
  const newByComp = new Map<string, number>();
  const newSamples: Record<Exclude<RarityLayer, "BLOCKED">, AuditPlayer[]> = {
    L1_STAR: [],
    L2_KNOWN: [],
    L3_NICHE: []
  };

  let inDbTotal = 0;
  let newActiveBigFive = 0;
  let newActiveOtherLeagues = 0;
  let newFormerBigFive = 0;
  let newRetiredOrOlder = 0;
  let missingMeta = 0;

  for (const p of playersById.values()) {
    const layer = classifyLayer(p);
    countsAll[layer]++;
    if (p.inDb) {
      inDbTotal++;
      continue;
    }
    if (!p.hasBirthDate || !p.hasValidPhoto || !p.hasNationality) missingMeta++;
    countsNew[layer]++;

    if (layer !== "BLOCKED") {
      newSamples[layer].push(p);
      const compKey = p.compId || "OTHER";
      newByComp.set(compKey, (newByComp.get(compKey) ?? 0) + 1);

      const isActive = p.lastSeason >= 2024;
      if (isActive && BIG_FIVE_CODES.has(p.compId)) newActiveBigFive++;
      else if (isActive) newActiveOtherLeagues++;
      else if (p.bigFiveApps >= 20) newFormerBigFive++;
      else newRetiredOrOlder++;
    }
  }

  console.log("\n=== TRANSFERMARKT POOL AUDIT (READ-ONLY) ===");
  console.log(`Total in dataset: ${playersById.size} | Already in Supabase DB: ${inDbTotal}`);
  console.log(`Missing photo/birthDate/nationality among new: ${missingMeta}`);
  console.log("\n--- DISTRIBUTION BY RARITY LAYER ---");
  console.log(`L1_STAR  (>=€30M or >=150 Big5 apps): total=${countsAll.L1_STAR} | NEW=${countsNew.L1_STAR}`);
  console.log(`L2_KNOWN (>=€8M or >=50 Big5 or >=100 apps): total=${countsAll.L2_KNOWN} | NEW=${countsNew.L2_KNOWN}`);
  console.log(`L3_NICHE (>=€2M or >=20 apps): total=${countsAll.L3_NICHE} | NEW=${countsNew.L3_NICHE}`);
  console.log(`BLOCKED  (incomplete or low-activity): total=${countsAll.BLOCKED} | NEW=${countsNew.BLOCKED}`);
  console.log(
    `USABLE NEW TOTAL (L1+L2+L3): ${countsNew.L1_STAR + countsNew.L2_KNOWN + countsNew.L3_NICHE}`
  );

  console.log("\n--- USABLE NEW PLAYERS BY STATUS ---");
  console.log(`Active Big Five (last_season>=2024): ${newActiveBigFive}`);
  console.log(`Active Other Covered Leagues (last_season>=2024): ${newActiveOtherLeagues}`);
  console.log(`Former Big Five / Transferred / Retired (>=20 Big5 apps): ${newFormerBigFive}`);
  console.log(`Other Retired / Older (last_season<2024): ${newRetiredOrOlder}`);

  console.log("\n--- USABLE NEW PLAYERS BY LAST COMPETITION ---");
  const sortedComps = Array.from(newByComp.entries()).sort((a, b) => b[1] - a[1]);
  for (const [code, cnt] of sortedComps) {
    console.log(`  ${code.padEnd(6)} (${(COMPETITION_LABELS[code] ?? "Other").padEnd(26)}): ${cnt}`);
  }

  for (const layer of ["L1_STAR", "L2_KNOWN", "L3_NICHE"] as const) {
    const list = newSamples[layer]
      .sort((a, b) => b.peakValueEur - a.peakValueEur || b.totalApps - a.totalApps)
      .slice(0, 10);
    console.log(`\n--- SAMPLE TOP 10 NEW [${layer}] ---`);
    for (const p of list) {
      console.log(
        `  ${p.name} | ${p.birthDate} | ${p.nationality} | ${p.currentClub} (${p.compId}, ${p.lastSeason}) | apps=${p.totalApps} G=${p.goals} A=${p.assists} | peak=${formatEur(p.peakValueEur)}`
      );
    }
  }
}

main().catch((err: unknown) => {
  console.error("[audit] Fatal error:", err);
  process.exit(1);
});
