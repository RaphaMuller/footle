import type { ClubSeedEntry } from "./clubs-catalog.ts";

export type SparqlBinding = Record<string, { value: string }>;

const SPARQL_ENDPOINT = "https://query.wikidata.org/sparql";
const USER_AGENT = "FootleDataSync/1.0 (https://github.com/footle; contact@footle.local)";
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const MAX_RETRIES = 3;
const CLUB_CHUNK_SIZE = 10;

async function runSparqlQuery(sparql: string): Promise<SparqlBinding[]> {
  const url = new URL(SPARQL_ENDPOINT);
  url.searchParams.set("query", sparql);
  url.searchParams.set("format", "json");

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    const res = await fetch(url, {
      headers: {
        Accept: "application/sparql-results+json",
        "User-Agent": USER_AGENT
      }
    });

    if (res.ok) {
      const data = await res.json();
      return data.results.bindings as SparqlBinding[];
    }

    if (RETRYABLE_STATUS.has(res.status) && attempt < MAX_RETRIES) {
      const delayMs = 3000 * attempt;
      console.warn(`[wikidata] ${res.status} ${res.statusText}. Retrying in ${delayMs / 1000}s (${attempt}/${MAX_RETRIES})...`);
      await new Promise((r) => setTimeout(r, delayMs));
      continue;
    }

    throw new Error(`Wikidata SPARQL error: ${res.status} ${res.statusText}`);
  }

  return [];
}

export async function fetchActiveLeagueBatch(clubsBatch: ClubSeedEntry[]): Promise<SparqlBinding[]> {
  if (clubsBatch.length > CLUB_CHUNK_SIZE) {
    const combined: SparqlBinding[] = [];
    for (let i = 0; i < clubsBatch.length; i += CLUB_CHUNK_SIZE) {
      const chunk = clubsBatch.slice(i, i + CLUB_CHUNK_SIZE);
      const rows = await fetchActiveLeagueBatch(chunk);
      combined.push(...rows);
      if (i + CLUB_CHUNK_SIZE < clubsBatch.length) {
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
    return combined;
  }
  const valuesClause = clubsBatch
    .map((c) => `(wd:${c.qid} "${c.name}" "${c.league}" "${c.mode}")`)
    .join(" ");

  const sparql = `
SELECT
  ?player ?playerLabel ?fullName ?birthDate ?countryLabel
  ?currentClubName ?leagueName ?modeSlug ?image ?height
  (GROUP_CONCAT(DISTINCT ?posLabel; separator="|") AS ?positions)
  (GROUP_CONCAT(DISTINCT ?pastClubLabel; separator="|") AS ?pastClubs)
  (GROUP_CONCAT(DISTINCT ?goalPair; separator="|") AS ?goalPairs)
  ?sitelinks
WHERE {
  VALUES (?currentClub ?currentClubName ?leagueName ?modeSlug) { ${valuesClause} }

  ?player wdt:P31 wd:Q5 ;
          wdt:P106 wd:Q937857 ;
          p:P54 ?activeStmt .
  ?activeStmt ps:P54 ?currentClub ;
              pq:P580 ?activeStart .
  FILTER(YEAR(?activeStart) >= 2008)
  FILTER NOT EXISTS { ?activeStmt pq:P582 ?endDate }

  FILTER NOT EXISTS {
    ?player p:P54 ?newerStmt .
    ?newerStmt ps:P54 ?otherClub ;
               pq:P580 ?newerStart .
    ?otherClub wdt:P31/wdt:P279* wd:Q476028 .
    FILTER NOT EXISTS { ?otherClub wdt:P31/wdt:P279* wd:Q6979593 }
    FILTER(?newerStart > ?activeStart)
  }

  ?player wdt:P569 ?birthDate ;
          wdt:P18 ?image ;
          wikibase:sitelinks ?sitelinks .
  FILTER(?sitelinks >= 10)
  FILTER(YEAR(?birthDate) >= 1983 && YEAR(?birthDate) <= 2009)

  OPTIONAL { ?player wdt:P1532 ?sportCountry }
  OPTIONAL { ?player wdt:P27 ?citCountry }
  BIND(COALESCE(?sportCountry, ?citCountry) AS ?country)
  OPTIONAL { ?player wdt:P1477 ?fullName }
  OPTIONAL { ?player wdt:P2048 ?height }
  OPTIONAL {
    ?player wdt:P413 ?pos .
    ?pos rdfs:label ?posLabel .
    FILTER(LANG(?posLabel) = "en")
  }
  OPTIONAL {
    ?player p:P54 ?histStmt .
    ?histStmt ps:P54 ?pastClub .
    ?pastClub wdt:P31/wdt:P279* wd:Q476028 .
    FILTER NOT EXISTS { ?pastClub wdt:P31/wdt:P279* wd:Q6979593 }
    ?pastClub rdfs:label ?pastClubLabel .
    FILTER(LANG(?pastClubLabel) = "en")
    OPTIONAL {
      ?histStmt pq:P1351 ?goals .
      BIND(CONCAT(STR(?histStmt), "::", STR(?goals)) AS ?goalPair)
    }
  }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,pt,es". }
}
GROUP BY ?player ?playerLabel ?fullName ?birthDate ?countryLabel ?currentClubName ?leagueName ?modeSlug ?image ?height ?sitelinks
ORDER BY DESC(?sitelinks)
LIMIT 500`;

  return runSparqlQuery(sparql);
}

export async function fetchIconsBatch(): Promise<SparqlBinding[]> {
  const sparql = `
SELECT
  ?player ?playerLabel ?fullName ?birthDate ?countryLabel
  ("Lenda" AS ?currentClubName) ("Ícones" AS ?leagueName) ("icons" AS ?modeSlug) ?image
  (GROUP_CONCAT(DISTINCT ?posLabel; separator="|") AS ?positions)
  (GROUP_CONCAT(DISTINCT ?pastClubLabel; separator="|") AS ?pastClubs)
  (GROUP_CONCAT(DISTINCT ?goalPair; separator="|") AS ?goalPairs)
  ?sitelinks
WHERE {
  ?player wdt:P31 wd:Q5 ;
          wdt:P106 wd:Q937857 ;
          wdt:P569 ?birthDate ;
          wdt:P18 ?image ;
          wikibase:sitelinks ?sitelinks .
  FILTER(?sitelinks >= 65)
  FILTER(YEAR(?birthDate) >= 1940 && YEAR(?birthDate) <= 1986)

  OPTIONAL { ?player wdt:P1532 ?sportCountry }
  OPTIONAL { ?player wdt:P27 ?citCountry }
  BIND(COALESCE(?sportCountry, ?citCountry) AS ?country)
  OPTIONAL { ?player wdt:P1477 ?fullName }
  OPTIONAL { ?player wdt:P2048 ?height }
  OPTIONAL {
    ?player wdt:P413 ?pos .
    ?pos rdfs:label ?posLabel .
    FILTER(LANG(?posLabel) = "en")
  }
  OPTIONAL {
    ?player p:P54 ?histStmt .
    ?histStmt ps:P54 ?pastClub .
    ?pastClub wdt:P31/wdt:P279* wd:Q476028 .
    FILTER NOT EXISTS { ?pastClub wdt:P31/wdt:P279* wd:Q6979593 }
    ?pastClub rdfs:label ?pastClubLabel .
    FILTER(LANG(?pastClubLabel) = "en")
    OPTIONAL {
      ?histStmt pq:P1351 ?goals .
      BIND(CONCAT(STR(?histStmt), "::", STR(?goals)) AS ?goalPair)
    }
  }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,pt,es". }
}
GROUP BY ?player ?playerLabel ?fullName ?birthDate ?countryLabel ?image ?sitelinks
ORDER BY DESC(?sitelinks)
LIMIT 250`;

  return runSparqlQuery(sparql);
}
