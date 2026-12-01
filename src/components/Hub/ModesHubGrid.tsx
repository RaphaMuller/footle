"use client";

import React, { useEffect, useState } from "react";
import { HubVideoBackdrop } from "@/components/Hub/HubVideoBackdrop";
import { ModeCard, type ModeDailyStatus } from "@/components/Hub/ModeCard";
import { getGameDateString } from "@/lib/gameDate";
import { SavedGameStateSchema, type GameMode } from "@/lib/schemas";

export interface ModesHubGridProps {
  modes: GameMode[];
}

interface ModeProgress {
  status: ModeDailyStatus;
  attemptsUsed: number;
}

function readModeProgress(slug: string, today: string): ModeProgress {
  if (typeof window === "undefined") {
    return { status: "idle", attemptsUsed: 0 };
  }

  try {
    const raw = localStorage.getItem(`footle_game_v4_${slug}_${today}`);
    if (!raw) return { status: "idle", attemptsUsed: 0 };

    const parsed = SavedGameStateSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return { status: "idle", attemptsUsed: 0 };

    const attemptsUsed = parsed.data.guesses.length;
    if (parsed.data.isWon) return { status: "won", attemptsUsed };
    if (attemptsUsed >= 10) return { status: "lost", attemptsUsed };
    if (attemptsUsed > 0) return { status: "in_progress", attemptsUsed };
    return { status: "idle", attemptsUsed: 0 };
  } catch {
    return { status: "idle", attemptsUsed: 0 };
  }
}

/**
 * @example
 * <ModesHubGrid modes={modes} />
 */
export function ModesHubGrid({ modes }: ModesHubGridProps) {
  const [activeSlug, setActiveSlug] = useState<string | null>(null);
  const [progressMap, setProgressMap] = useState<Record<string, ModeProgress>>({});

  useEffect(() => {
    const today = getGameDateString();
    const next: Record<string, ModeProgress> = {};
    for (const mode of modes) {
      next[mode.slug] = readModeProgress(mode.slug, today);
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setProgressMap(next);
  }, [modes]);

  return (
    <>
      <HubVideoBackdrop activeSlug={activeSlug} />
      <section
        aria-label="Modos de jogo disponíveis"
        className="relative z-10 w-full grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-5 gap-y-4"
      >
        {modes.map((mode) => {
          const progress = progressMap[mode.slug] ?? {
            status: "idle" as const,
            attemptsUsed: 0
          };
          return (
            <ModeCard
              key={mode.slug}
              mode={mode}
              status={progress.status}
              attemptsUsed={progress.attemptsUsed}
              onActivate={setActiveSlug}
              onDeactivate={() => setActiveSlug(null)}
            />
          );
        })}
      </section>
    </>
  );
}
