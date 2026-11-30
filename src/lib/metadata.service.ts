import { cacheLife, cacheTag } from "next/cache";
import {
  normalizeAssetKey,
  type AssetMetadataMaps,
  type CountryMetadata
} from "./assets";
import { supabaseAdmin } from "./supabase/admin";
import { supabase } from "./supabase/client";

export async function getCachedAssetMetadata(): Promise<AssetMetadataMaps> {
  "use cache";
  cacheLife("hours");
  cacheTag("metadata");

  const dbClient = supabaseAdmin ?? supabase;
  if (!dbClient) {
    return { clubLogos: {}, leagueLogos: {}, countries: {} };
  }

  const [clubsRes, leaguesRes, countriesRes] = await Promise.all([
    dbClient.from("clubs").select("name, logo_url"),
    dbClient.from("leagues").select("name, slug, logo_url"),
    dbClient.from("countries").select("code, code3, name, flag_url")
  ]);

  const clubLogos: Record<string, string> = {};
  for (const row of clubsRes.data ?? []) {
    if (row.name && row.logo_url) {
      clubLogos[normalizeAssetKey(row.name)] = row.logo_url;
    }
  }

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
