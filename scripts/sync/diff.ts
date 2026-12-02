import type { Player } from "../../src/lib/schemas.ts";

export interface ComparablePlayerSnapshot {
  currentClub: string;
  league: string;
  careerGoals: number;
  height: number;
  popularityScore: number;
  difficultyTier: 1 | 2 | 3 | 4;
  birthDate: string | null;
  photoUrl: string;
  pastClubs: string[];
  gameModes: string[];
}

export interface DiffResult {
  toUpsert: Player[];
  created: number;
  updated: number;
  unchanged: number;
}

function normalizeList(items: string[]): string {
  return Array.from(new Set(items)).sort().join("|");
}

function computeFingerprint(snap: ComparablePlayerSnapshot): string {
  return [
    snap.currentClub,
    snap.league,
    snap.careerGoals,
    snap.height,
    snap.popularityScore,
    snap.difficultyTier,
    snap.birthDate ?? "",
    snap.photoUrl,
    normalizeList(snap.pastClubs),
    normalizeList(snap.gameModes)
  ].join("::");
}

export function diffPlayers(
  candidates: Player[],
  existingSnapshots: Map<number, ComparablePlayerSnapshot>
): DiffResult {
  const toUpsert: Player[] = [];
  let created = 0;
  let updated = 0;
  let unchanged = 0;

  for (const candidate of candidates) {
    const prev = existingSnapshots.get(candidate.id);
    if (!prev) {
      toUpsert.push(candidate);
      created++;
      continue;
    }

    const nextSnap: ComparablePlayerSnapshot = {
      currentClub: candidate.currentClub,
      league: candidate.league,
      careerGoals: candidate.careerGoals,
      height: candidate.height ?? 180,
      popularityScore: candidate.popularityScore ?? 0,
      difficultyTier: candidate.difficultyTier ?? 2,
      birthDate: candidate.birthDate ?? null,
      photoUrl: candidate.photoUrl,
      pastClubs: candidate.pastClubs,
      gameModes: candidate.gameModes ?? ["big-five", "all"]
    };

    if (computeFingerprint(prev) === computeFingerprint(nextSnap)) {
      unchanged++;
      continue;
    }

    toUpsert.push(candidate);
    updated++;
  }

  return { toUpsert, created, updated, unchanged };
}
