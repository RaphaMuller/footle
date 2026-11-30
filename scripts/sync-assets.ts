import { FOTMOB_CLUB_MAP } from "../src/lib/clubs.ts";
import { COUNTRIES_MAP } from "../src/lib/countries.ts";
import { LEAGUES_MAP } from "../src/lib/leagues.ts";
import { ASSETS_BUCKET } from "../src/lib/assets.ts";
import { supabaseAdmin } from "../src/lib/supabase/admin.ts";

const USER_AGENT = "FootleAssetSync/1.0 (https://github.com/footle)";
const CACHE_CONTROL = "31536000";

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
  const seenUrls = new Map<string, { publicUrl: string; storagePath: string }>();
  const rows: Array<{ name: string; logo_url: string; storage_path: string }> = [];

  for (const [rawName, sourceUrl] of Object.entries(FOTMOB_CLUB_MAP)) {
    let uploaded = seenUrls.get(sourceUrl);
    if (!uploaded) {
      const storagePath = `clubs/${toSlug(rawName)}.png`;
      const publicUrl = await uploadFromUrl(sourceUrl, storagePath, "image/png");
      if (!publicUrl) continue;
      uploaded = { publicUrl, storagePath };
      seenUrls.set(sourceUrl, uploaded);
    }

    const formattedName = rawName
      .split(" ")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");

    rows.push({
      name: formattedName,
      logo_url: uploaded.publicUrl,
      storage_path: uploaded.storagePath
    });
  }

  for (let i = 0; i < rows.length; i += 50) {
    const { error } = await supabaseAdmin
      .from("clubs")
      .upsert(rows.slice(i, i + 50), { onConflict: "name" });
    if (error) console.error("[clubs] Upsert error:", error.message);
  }
  console.log(`[clubs] Synced ${rows.length} entries (${seenUrls.size} unique files).`);
}

async function syncLeagues(): Promise<void> {
  if (!supabaseAdmin) return;
  const seenUrls = new Set<string>();
  const rows: Array<{ slug: string; name: string; logo_url: string; storage_path: string }> = [];

  for (const [rawName, sourceUrl] of Object.entries(LEAGUES_MAP)) {
    if (seenUrls.has(sourceUrl)) continue;
    seenUrls.add(sourceUrl);

    const slug = toSlug(rawName);
    const storagePath = `leagues/${slug}.png`;
    const publicUrl = await uploadFromUrl(sourceUrl, storagePath, "image/png");
    if (!publicUrl) continue;

    const name = rawName
      .split(" ")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");

    rows.push({ slug, name, logo_url: publicUrl, storage_path: storagePath });
  }

  const { error } = await supabaseAdmin
    .from("leagues")
    .upsert(rows, { onConflict: "slug" });
  if (error) console.error("[leagues] Upsert error:", error.message);
  console.log(`[leagues] Synced ${rows.length} leagues.`);
}

async function syncCountries(): Promise<void> {
  if (!supabaseAdmin) return;
  const seenCodes = new Set<string>();
  const rows: Array<{
    code: string;
    code3: string;
    name: string;
    flag_url: string;
    storage_path: string;
  }> = [];

  for (const info of Object.values(COUNTRIES_MAP)) {
    const code = info.code.toLowerCase();
    if (seenCodes.has(code)) continue;
    seenCodes.add(code);

    const storagePath = `flags/${code}.svg`;
    const publicUrl = await uploadFromUrl(
      `https://flagcdn.com/${code}.svg`,
      storagePath,
      "image/svg+xml"
    );
    if (!publicUrl) continue;

    rows.push({
      code,
      code3: info.code3,
      name: info.name,
      flag_url: publicUrl,
      storage_path: storagePath
    });
  }

  const { error } = await supabaseAdmin
    .from("countries")
    .upsert(rows, { onConflict: "code" });
  if (error) console.error("[countries] Upsert error:", error.message);
  console.log(`[countries] Synced ${rows.length} countries.`);
}

async function syncPlayerPhotos(): Promise<void> {
  if (!supabaseAdmin) return;
  const pageSize = 200;
  let offset = 0;
  let migrated = 0;

  while (true) {
    const { data, error } = await supabaseAdmin
      .from("players")
      .select("id, photo_url, storage_path")
      .is("storage_path", null)
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1);

    if (error) throw new Error(`[players] Query error: ${error.message}`);
    if (!data || data.length === 0) break;

    for (const row of data) {
      const rawUrl = String(row.photo_url || "");
      if (!rawUrl.startsWith("https://")) continue;

      const fetchUrl =
        rawUrl.includes("Special:FilePath") && !rawUrl.includes("width=")
          ? `${rawUrl}${rawUrl.includes("?") ? "&" : "?"}width=400`
          : rawUrl;

      const res = await fetch(fetchUrl, { headers: { "User-Agent": USER_AGENT } }).catch(() => null);
      if (!res || !res.ok) continue;

      const contentType = res.headers.get("content-type")?.split(";")[0] || "image/jpeg";
      const ext = resolveExtension(contentType, "jpg");
      const storagePath = `players/${row.id}.${ext}`;
      const buffer = await res.arrayBuffer();

      const { error: upErr } = await supabaseAdmin.storage
        .from(ASSETS_BUCKET)
        .upload(storagePath, buffer, { contentType, cacheControl: CACHE_CONTROL, upsert: true });

      if (upErr) continue;

      const { data: pub } = supabaseAdmin.storage.from(ASSETS_BUCKET).getPublicUrl(storagePath);
      await supabaseAdmin
        .from("players")
        .update({ photo_url: pub.publicUrl, storage_path: storagePath })
        .eq("id", row.id);

      migrated++;
    }

    if (data.length < pageSize) break;
    offset += pageSize;
  }

  console.log(`[players] Migrated ${migrated} player photos to Supabase Storage.`);
}

async function main() {
  if (!supabaseAdmin) {
    console.error("Error: NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
    process.exit(1);
  }

  await syncLeagues();
  await syncCountries();
  await syncClubs();
  await syncPlayerPhotos();
  console.log("Asset sync completed.");
}

main().catch((err) => {
  console.error("Asset sync failed:", err);
  process.exit(1);
});
