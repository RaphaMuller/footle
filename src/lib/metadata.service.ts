import { cacheLife, cacheTag } from "next/cache";
import {
  normalizeAssetKey,
  type AssetMetadataMaps,
  type CountryMetadata
} from "./assets";
import { supabaseAdmin } from "./supabase/admin";
import { supabase } from "./supabase/client";

const PAGE_SIZE = 1000;

async function fetchAllClubLogos(
  dbClient: NonNullable<typeof supabaseAdmin>
): Promise<Record<string, string>> {
  const clubLogos: Record<string, string> = {};
  let offset = 0;

  while (true) {
    const { data, error } = await dbClient
      .from("clubs")
      .select("name, logo_url")
      .not("logo_url", "like", "data:image/svg%")
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error || !data || data.length === 0) break;

    for (const row of data) {
      if (row.name && row.logo_url) {
        clubLogos[normalizeAssetKey(row.name)] = row.logo_url;
      }
    }

    if (data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  return clubLogos;
}

export async function getCachedAssetMetadata(): Promise<AssetMetadataMaps> {
  "use cache";
  cacheLife("hours");
  cacheTag("metadata");

  const dbClient = supabaseAdmin ?? supabase;
  if (!dbClient) {
    return { clubLogos: {}, leagueLogos: {}, countries: {} };
  }

  const [clubLogos, leaguesRes, countriesRes] = await Promise.all([
    fetchAllClubLogos(dbClient),
    dbClient.from("leagues").select("name, slug, logo_url"),
    dbClient.from("countries").select("code, code3, name, flag_url")
  ]);

  const leagueLogos: Record<string, string> = {};
  for (const row of leaguesRes.data ?? []) {
    if (row.name && row.logo_url) {
      leagueLogos[normalizeAssetKey(row.name)] = row.logo_url;
    }
    if (row.slug && row.logo_url) {
      leagueLogos[normalizeAssetKey(row.slug)] = row.logo_url;
    }
  }

  const countries: Record<string, CountryMetadata> = {};
  for (const row of countriesRes.data ?? []) {
    if (!row.name || !row.flag_url) continue;
    const entry: CountryMetadata = {
      code: row.code,
      code3: row.code3,
      name: row.name,
      flagUrl: row.flag_url
    };
    countries[normalizeAssetKey(row.name)] = entry;
    countries[normalizeAssetKey(row.code)] = entry;
  }

  return { clubLogos, leagueLogos, countries };
}
