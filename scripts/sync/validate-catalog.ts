import type { ClubSeedEntry } from "./clubs-catalog.ts";
import { logStep } from "./logger.ts";

const USER_AGENT = "FootleCatalogValidator/1.0 (https://github.com/footle)";
const STOPWORDS = new Set(["de", "do", "da", "fc", "cf", "sc", "ac", "al", "rc", "rb", "vfl", "vfb", "red", "bull", "st"]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

export async function validateClubsCatalog(clubs: ClubSeedEntry[]): Promise<void> {
  if (clubs.length === 0) return;

  const mismatches: string[] = [];
  const chunkSize = 50;

  for (let i = 0; i < clubs.length; i += chunkSize) {
    const chunk = clubs.slice(i, i + chunkSize);
    const ids = chunk.map((c) => c.qid).join("|");
    const url = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${ids}&props=labels|aliases|descriptions&languages=pt|en&format=json`;
    const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });

    if (!res.ok) {
      throw new Error(`[catalog-guard] Wikidata validation API failed: ${res.status}`);
    }

    const data = await res.json();
    for (const club of chunk) {
      const entity = data.entities?.[club.qid];
      if (!entity || entity.missing !== undefined) {
        mismatches.push(`${club.name} (${club.qid}): QID not found on Wikidata`);
        continue;
      }

      const ptLabel = entity.labels?.pt?.value || "";
      const enLabel = entity.labels?.en?.value || "";
      const aliases = [
        ...(entity.aliases?.pt ?? []).map((a: { value: string }) => a.value),
        ...(entity.aliases?.en ?? []).map((a: { value: string }) => a.value)
      ];
      const haystack = tokenize([ptLabel, enLabel, ...aliases].join(" "));
      const expectedTokens = tokenize(club.name);

      const hasMatch = expectedTokens.some((tok) =>
        haystack.some((h) => h.includes(tok) || tok.includes(h))
      );

      if (!hasMatch) {
        mismatches.push(`${club.name} (${club.qid}) != Wikidata "${ptLabel || enLabel}"`);
      }
    }
  }

  if (mismatches.length > 0) {
    throw new Error(
      `[catalog-guard] Sync aborted! ${mismatches.length} invalid club QID(s):\n- ${mismatches.join("\n- ")}`
    );
  }

  logStep("catalog-guard", `Verified ${clubs.length}/${clubs.length} club QIDs against Wikidata (100%).`);
}
