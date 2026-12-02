import { ASSETS_BUCKET } from "../src/lib/assets.ts";
import { FOTMOB_CLUB_MAP } from "../src/lib/clubs.ts";
import { COUNTRIES_MAP } from "../src/lib/countries.ts";
import { LEAGUES_MAP } from "../src/lib/leagues.ts";
import { supabaseAdmin } from "../src/lib/supabase/admin.ts";
import { logProgress, logStep, logWarn } from "./sync/logger.ts";
import { refreshPlayersPlayable } from "./sync/relational.repository.ts";

const USER_AGENT = "FootleAssetSync/1.0 (https://github.com/footle)";
const CACHE_CONTROL = "31536000";
const FORCE_REUPLOAD = process.argv.includes("--force");

function toSlug(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function resolveExtension(contentType: string, fallback: string): string {
  if (contentType.includes("svg")) return "svg";
  if (contentType.includes("png")) return "png";
  if (contentType.includes("webp")) return "webp";
  if (contentType.includes("jpeg") || contentType.includes("jpg")) return "jpg";
  return fallback;
}

async function uploadFromUrl(
  sourceUrl: string,
  storagePath: string,
  fallbackContentType: string
): Promise<string | null> {
  if (!supabaseAdmin) return null;

  try {
    const res = await fetch(sourceUrl, { headers: { "User-Agent": USER_AGENT } });
    if (!res.ok) return null;

    const contentType = res.headers.get("content-type")?.split(";")[0] || fallbackContentType;
    const buffer = await res.arrayBuffer();

    const { error } = await supabaseAdmin.storage
      .from(ASSETS_BUCKET)
      .upload(storagePath, buffer, {
        contentType,
        cacheControl: CACHE_CONTROL,
        upsert: true
      });

    if (error) {
      console.warn(`[upload] Failed ${storagePath}: ${error.message}`);
      return null;
    }

    const { data } = supabaseAdmin.storage.from(ASSETS_BUCKET).getPublicUrl(storagePath);
    return data.publicUrl;
  } catch (err) {
    console.warn(`[upload] Error fetching ${sourceUrl}:`, err);
    return null;
  }
}

async function syncClubs(): Promise<void> {
  if (!supabaseAdmin) return;
  const existingNames = new Set<string>();
  if (!FORCE_REUPLOAD) {
    const { data } = await supabaseAdmin.from("clubs").select("name, storage_path").not("storage_path", "is", null);
    for (const row of data ?? []) existingNames.add(String(row.name).toLowerCase());
  }

  const seenUrls = new Map<string, { publicUrl: string; storagePath: string }>();
  const rows: Array<{ name: string; logo_url: string; storage_path: string }> = [];

  for (const [rawName, sourceUrl] of Object.entries(FOTMOB_CLUB_MAP)) {
    const formattedName = rawName.split(" ").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
    if (!FORCE_REUPLOAD && existingNames.has(formattedName.toLowerCase())) continue;

    let uploaded = seenUrls.get(sourceUrl);
    if (!uploaded) {
      const storagePath = `clubs/${toSlug(rawName)}.png`;
      const publicUrl = await uploadFromUrl(sourceUrl, storagePath, "image/png");
      if (!publicUrl) continue;
      uploaded = { publicUrl, storagePath };
      seenUrls.set(sourceUrl, uploaded);
    }

    rows.push({ name: formattedName, logo_url: uploaded.publicUrl, storage_path: uploaded.storagePath });
  }

  for (let i = 0; i < rows.length; i += 50) {
    const { error } = await supabaseAdmin.from("clubs").upsert(rows.slice(i, i + 50), { onConflict: "name" });
    if (error) console.error("[clubs] Upsert error:", error.message);
  }
  console.log(`[clubs] Synced ${rows.length} new entries (skipped ${existingNames.size} existing).`);
}

async function syncLeagues(): Promise<void> {
  if (!supabaseAdmin) return;
  const existingSlugs = new Set<string>();
  if (!FORCE_REUPLOAD) {
    const { data } = await supabaseAdmin.from("leagues").select("slug, storage_path").not("storage_path", "is", null);
    for (const row of data ?? []) existingSlugs.add(String(row.slug));
  }

  const seenUrls = new Set<string>();
  const rows: Array<{ slug: string; name: string; logo_url: string; storage_path: string }> = [];

  for (const [rawName, sourceUrl] of Object.entries(LEAGUES_MAP)) {
    if (seenUrls.has(sourceUrl)) continue;
    seenUrls.add(sourceUrl);

    const slug = toSlug(rawName);
    if (!FORCE_REUPLOAD && existingSlugs.has(slug)) continue;

    const storagePath = `leagues/${slug}.png`;
    const publicUrl = await uploadFromUrl(sourceUrl, storagePath, "image/png");
    if (!publicUrl) continue;

    const name = rawName.split(" ").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
    rows.push({ slug, name, logo_url: publicUrl, storage_path: storagePath });
  }

  if (rows.length > 0) {
    const { error } = await supabaseAdmin.from("leagues").upsert(rows, { onConflict: "slug" });
    if (error) console.error("[leagues] Upsert error:", error.message);
  }
  console.log(`[leagues] Synced ${rows.length} new leagues (skipped ${existingSlugs.size} existing).`);
}

async function syncCountries(): Promise<void> {
  if (!supabaseAdmin) return;
  const existingCodes = new Set<string>();
  if (!FORCE_REUPLOAD) {
    const { data } = await supabaseAdmin.from("countries").select("code, storage_path").not("storage_path", "is", null);
    for (const row of data ?? []) existingCodes.add(String(row.code).toLowerCase());
  }

  const seenCodes = new Set<string>();
  const rows: Array<{ code: string; code3: string; name: string; flag_url: string; storage_path: string }> = [];

  for (const info of Object.values(COUNTRIES_MAP)) {
    const code = info.code.toLowerCase();
    if (seenCodes.has(code)) continue;
    seenCodes.add(code);
    if (!FORCE_REUPLOAD && existingCodes.has(code)) continue;

    const storagePath = `flags/${code}.svg`;
    const publicUrl = await uploadFromUrl(`https://flagcdn.com/${code}.svg`, storagePath, "image/svg+xml");
    if (!publicUrl) continue;

    rows.push({ code, code3: info.code3, name: info.name, flag_url: publicUrl, storage_path: storagePath });
  }

  if (rows.length > 0) {
    const { error } = await supabaseAdmin.from("countries").upsert(rows, { onConflict: "code" });
    if (error) console.error("[countries] Upsert error:", error.message);
  }
  console.log(`[countries] Synced ${rows.length} new countries (skipped ${existingCodes.size} existing).`);
}

async function migrateSinglePlayerPhoto(row: {
  id: number;
  photo_url: string;
}): Promise<boolean> {
  if (!supabaseAdmin) return false;
  const rawUrl = String(row.photo_url || "");
  if (!rawUrl.startsWith("https://")) return false;

  const fetchUrl =
    rawUrl.includes("Special:FilePath") && !rawUrl.includes("width=")
      ? `${rawUrl}${rawUrl.includes("?") ? "&" : "?"}width=400`
      : rawUrl;

  const res = await fetch(fetchUrl, { headers: { "User-Agent": USER_AGENT } }).catch(() => null);
  if (!res || !res.ok) return false;

  const contentType = res.headers.get("content-type")?.split(";")[0] || "image/jpeg";
  const ext = resolveExtension(contentType, "jpg");
  const storagePath = `players/${row.id}.${ext}`;
  const buffer = await res.arrayBuffer();

  const { error: upErr } = await supabaseAdmin.storage
    .from(ASSETS_BUCKET)
    .upload(storagePath, buffer, { contentType, cacheControl: CACHE_CONTROL, upsert: true });

  if (upErr) return false;

  const { data: pub } = supabaseAdmin.storage.from(ASSETS_BUCKET).getPublicUrl(storagePath);
  const { error: dbErr } = await supabaseAdmin
    .from("players")
    .update({ photo_url: pub.publicUrl, storage_path: storagePath })
    .eq("id", row.id);

  return !dbErr;
}

async function syncPlayerPhotos(): Promise<void> {
  if (!supabaseAdmin) return;
  const pageSize = 200;
  const concurrency = 5;
  let lastId = 0;
  let processed = 0;
  let migrated = 0;
  let failed = 0;

  let countQuery = supabaseAdmin
    .from("players")
    .select("id", { count: "exact", head: true });
  if (!FORCE_REUPLOAD) countQuery = countQuery.is("storage_path", null);
  const { count: totalPending } = await countQuery;
  const total = totalPending ?? 0;

  if (total === 0) {
    logStep("players-photos", "All player photos are already hosted in Supabase Storage. Skipping.");
    return;
  }

  logStep("players-photos", `Starting migration of ${total} player photos (concurrency=${concurrency})...`);

  while (true) {
    let query = supabaseAdmin
      .from("players")
      .select("id, photo_url, storage_path")
      .gt("id", lastId)
      .order("id", { ascending: true })
      .limit(pageSize);

    if (!FORCE_REUPLOAD) query = query.is("storage_path", null);

    const { data, error } = await query;
    if (error) throw new Error(`[players-photos] Query error: ${error.message}`);
    if (!data || data.length === 0) break;

    lastId = Number(data[data.length - 1].id);

    for (let i = 0; i < data.length; i += concurrency) {
      const chunk = data.slice(i, i + concurrency);
      const results = await Promise.all(
        chunk.map((row) =>
          migrateSinglePlayerPhoto({ id: Number(row.id), photo_url: String(row.photo_url || "") })
        )
      );
      for (const ok of results) {
        processed++;
        if (ok) migrated++;
        else failed++;
      }
      if (processed % 50 === 0 || processed >= total) {
        logProgress("players-photos", processed, total, `ok=${migrated} failed=${failed}`);
      }
    }

    if (data.length < pageSize) break;
  }

  logStep("players-photos", `Completed: migrated=${migrated}, failed=${failed}, total=${total}.`);
}

async function main() {
  if (!supabaseAdmin) {
    logWarn("sync-assets", "NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
    process.exit(1);
  }

  logStep("sync-assets", `Starting asset sync (force=${FORCE_REUPLOAD})...`);
  await syncLeagues();
  await syncCountries();
  await syncClubs();
  await syncPlayerPhotos();
  await refreshPlayersPlayable();
  logStep("sync-assets", "All asset sync steps completed.");
}

main().catch((err) => {
  console.error("Asset sync failed:", err);
  process.exit(1);
});
