import { cacheLife, cacheTag } from "next/cache";
import { GameModeSchema, type GameMode } from "./schemas";
import { supabaseAdmin } from "./supabase/admin";
import { supabase } from "./supabase/client";

const FALLBACK_MODES: GameMode[] = [
  {
    slug: "big-five",
    name: "5 Grandes Ligas",
    description: "Premier League, La Liga, Serie A, Bundesliga e Ligue 1",
    icon: "🏆",
    isActive: true
  },
  {
    slug: "brasileirao",
    name: "Brasileirão",
    description: "Jogadores em atividade na Série A do futebol brasileiro",
    icon: "🇧🇷",
    isActive: true
  },
  {
    slug: "saudi-pro",
    name: "Liga Saudita",
    description: "Astros em atividade na Saudi Pro League",
    icon: "🇸🇦",
    isActive: true
  },
  {
    slug: "icons",
    name: "Ícones & Lendas",
    description: "Lendas históricas que marcaram o futebol mundial",
    icon: "⭐",
    isActive: true
  },
  {
    slug: "all",
    name: "Todas as Ligas",
    description: "Modo global reunindo todas as competições e lendas",
    icon: "🌍",
    isActive: true
  }
];

export async function getActiveGameModes(): Promise<GameMode[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("game-modes");

  const dbClient = supabaseAdmin ?? supabase;
  if (!dbClient) return FALLBACK_MODES;

  const { data, error } = await dbClient
    .from("game_modes")
    .select("slug, name, description, icon, is_active")
    .eq("is_active", true)
    .order("created_at", { ascending: true });

  if (error || !data || data.length === 0) {
    return FALLBACK_MODES;
  }

  return data.map((row) =>
    GameModeSchema.parse({
      slug: row.slug,
      name: row.name,
      description: row.description,
      icon: row.icon,
      isActive: Boolean(row.is_active)
    })
  );
}
