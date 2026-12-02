import { cacheLife, cacheTag } from "next/cache";
import { supabaseAdmin } from "./supabase/admin";
import { mapDbRowToPlayer, supabase, type DbPlayerRow } from "./supabase/client";
import { mapPlayableRowToPlayer, type DbPlayablePlayerRow } from "./supabase/playablePlayer.mapper";
import type { Player } from "./schemas";

const PAGE_SIZE = 1000;
const DEFAULT_SEARCH_LIMIT = 8;

export interface CatalogPlayerItem {
  id: number;
  name: string;
  knownName: string;
  currentClub: string;
  primaryPosition: Player["primaryPosition"];
  nationality: string;
  photoUrl: string;
  gameModes: string[];
}

export function normalizeSearchTerm(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function getDbClient() {
  const dbClient = supabaseAdmin ?? supabase;
  if (!dbClient) throw new Error("Supabase client is not configured on the server.");
  return dbClient;
}

function isMissingRelationError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === "PGRST205" || error.code === "42P01" || error.code === "42703" ||
    Boolean(error.message?.includes("mv_players_playable"))
  );
}

async function queryModePlayers<T>(
  table: "mv_players_playable" | "players",
  mode: string,
  mapper: (row: T) => Player
): Promise<Player[]> {
  const dbClient = getDbClient();
  const players: Player[] = [];
  let offset = 0;

  while (true) {
    let query = dbClient.from(table).select<"*", T>("*");
    query = table === "mv_players_playable"
      ? query.order("rarity_score", { ascending: false }).order("id", { ascending: true })
      : query.order("id", { ascending: true });
    query = query.range(offset, offset + PAGE_SIZE - 1);

    if (mode && mode !== "all") query = query.contains("game_modes", [mode]);

    const { data, error } = await query;
    if (error) {
      if (table === "mv_players_playable" && isMissingRelationError(error)) {
        return queryModePlayers<DbPlayerRow>("players", mode, mapDbRowToPlayer);
      }
      throw new Error(error.message);
    }
    if (!data || data.length === 0) break;

    for (const row of data) players.push(mapper(row));
    if (data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  return players;
}

export async function getModePlayers(mode: string = "big-five"): Promise<Player[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("players", `mode-${mode}`);
  return queryModePlayers<DbPlayablePlayerRow>("mv_players_playable", mode, mapPlayableRowToPlayer);
}

export async function getCachedAllPlayers(): Promise<Player[]> {
  return getModePlayers("all");
}

export async function getPlayerById(id: number): Promise<Player | undefined> {
  "use cache";
  cacheLife("hours");
  cacheTag("players", `player-${id}`);

  const dbClient = getDbClient();
  const { data, error } = await dbClient
    .from("mv_players_playable")
    .select("*")
    .eq("id", id)
    .maybeSingle<DbPlayablePlayerRow>();

  if (error) {
    if (!isMissingRelationError(error)) throw new Error(error.message);
    const legacy = await dbClient.from("players").select("*").eq("id", id).maybeSingle<DbPlayerRow>();
    if (legacy.error) throw new Error(legacy.error.message);
    return legacy.data ? mapDbRowToPlayer(legacy.data) : undefined;
  }

  return data ? mapPlayableRowToPlayer(data) : undefined;
}

export async function getPublicCatalog(mode: string = "big-five"): Promise<CatalogPlayerItem[]> {
  const modePlayers = await getModePlayers(mode);
  return modePlayers.map((player) => ({
    id: player.id,
    name: player.name,
    knownName: player.knownName,
    currentClub: player.currentClub,
    primaryPosition: player.primaryPosition,
    nationality: player.nationality,
    photoUrl: player.photoUrl,
    gameModes: player.gameModes
  }));
}

export async function searchPlayers(
  query: string,
  limit: number = DEFAULT_SEARCH_LIMIT,
  mode: string = "big-five"
) {
  const normalizedQuery = normalizeSearchTerm(query);
  if (normalizedQuery.length < 2) return [];

  const catalog = await getPublicCatalog(mode);
  const matches: Omit<CatalogPlayerItem, "gameModes">[] = [];

  for (const item of catalog) {
    const haystack = normalizeSearchTerm(`${item.knownName} ${item.name} ${item.currentClub}`);
    if (!haystack.includes(normalizedQuery)) continue;
    matches.push({
      id: item.id,
      name: item.name,
      knownName: item.knownName,
      currentClub: item.currentClub,
      primaryPosition: item.primaryPosition,
      nationality: item.nationality,
      photoUrl: item.photoUrl
    });
    if (matches.length >= limit) break;
  }

  return matches;
}
