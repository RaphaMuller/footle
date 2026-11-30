import type { ClubSeedEntry } from "./clubs-catalog.ts";

export type SparqlBinding = Record<string, { value: string }>;

const SPARQL_ENDPOINT = "https://query.wikidata.org/sparql";
const USER_AGENT = "FootleDataSync/1.0 (https://github.com/footle; contact@footle.local)";

async function runSparqlQuery(sparql: string): Promise<SparqlBinding[]> {
  const url = new URL(SPARQL_ENDPOINT);
  url.searchParams.set("query", sparql);
  url.searchParams.set("format", "json");

  const res = await fetch(url, {
    headers: {
      Accept: "application/sparql-results+json",
      "User-Agent": USER_AGENT
    }
  });

  if (!res.ok) {
    throw new Error(`Wikidata SPARQL error: ${res.status} ${res.statusText}`);
  }

  const data = await res.json();
  return data.results.bindings as SparqlBinding[];
}

export async function fetchActiveLeagueBatch(clubsBatch: ClubSeedEntry[]): Promise<SparqlBinding[]> {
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
