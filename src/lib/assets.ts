export const ASSETS_BUCKET = "footle-assets";

export interface CountryMetadata {
  code: string;
  code3: string;
  name: string;
  flagUrl: string;
}

export interface AssetMetadataMaps {
  clubLogos: Record<string, string>;
  leagueLogos: Record<string, string>;
  countries: Record<string, CountryMetadata>;
}

export function normalizeAssetKey(value: string): string {
  if (!value) return "";
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

export function getStoragePublicUrl(storagePath: string): string {
  const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!baseUrl) return "";
  return `${baseUrl}/storage/v1/object/public/${ASSETS_BUCKET}/${storagePath}`;
}
