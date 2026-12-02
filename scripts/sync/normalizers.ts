const CLUB_NAME_PT: Record<string, string> = {
  "FC Internazionale Milano": "Inter de Milão",
  "Inter Milan": "Inter de Milão",
  "AC Milan": "Milan",
  "Juventus FC": "Juventus",
  "SSC Napoli": "Napoli",
  "AS Roma": "Roma",
  "Atalanta BC": "Atalanta",
  "SS Lazio": "Lazio",
  "ACF Fiorentina": "Fiorentina",
  "FC Bayern Munich": "Bayern de Munique",
  "Bayern München": "Bayern de Munique",
  "Bayern Munich": "Bayern de Munique",
  "Bayer 04 Leverkusen": "Bayer Leverkusen",
  "BV Borussia 09 Dortmund": "Borussia Dortmund",
  "RasenBallsport Leipzig": "RB Leipzig",
  "Real Madrid CF": "Real Madrid",
  "FC Barcelona": "Barcelona",
  "Club Atlético de Madrid": "Atlético de Madrid",
  "Atlético Madrid": "Atlético de Madrid",
  "Athletic Club": "Athletic Bilbao",
  "Real Sociedad de Fútbol": "Real Sociedad",
  "Manchester City F.C.": "Manchester City",
  "Arsenal F.C.": "Arsenal",
  "Liverpool F.C.": "Liverpool",
  "Chelsea F.C.": "Chelsea",
  "Manchester United F.C.": "Manchester United",
  "Tottenham Hotspur F.C.": "Tottenham Hotspur",
  "Paris Saint-Germain F.C.": "Paris Saint-Germain",
  "Clube de Regatas do Flamengo": "Flamengo",
  "Sociedade Esportiva Palmeiras": "Palmeiras",
  "Santos FC": "Santos",
  "Santos Futebol Clube": "Santos",
  "Fluminense FC": "Fluminense",
  "São Paulo FC": "São Paulo",
  "Sport Club Corinthians Paulista": "Corinthians",
  "Grêmio Foot-Ball Porto Alegrense": "Grêmio",
  "Sport Club Internacional": "Internacional",
  "Al-Nassr Football Club": "Al-Nassr",
  "Al-Hilal Saudi FC": "Al-Hilal",
  "Al-Ittihad Club": "Al-Ittihad",
  "Al-Ahli Saudi FC": "Al-Ahli",
  "Al-Ettifaq Football Club": "Al-Ettifaq",
  "Cruzeiro Esporte Clube": "Cruzeiro",
  "Clube Atlético Paranaense": "Athletico Paranaense",
  "TSG 1899 Hoffenheim": "Hoffenheim",
  "1. Fußballclub Heidenheim 1846": "Heidenheim",
  "Udinese Calcio": "Udinese",
  "RCD Mallorca": "Mallorca",
  "RCD Espanyol Barcelona": "Espanyol",
  "FC Toulouse": "Toulouse",
  "Cagliari Calcio": "Cagliari"
};

const CONTINENT_MAP: Record<string, string> = {
  Brasil: "América do Sul", Argentina: "América do Sul", Uruguai: "América do Sul",
  Colômbia: "América do Sul", Equador: "América do Sul", Chile: "América do Sul",
  Paraguai: "América do Sul", Peru: "América do Sul", Venezuela: "América do Sul",
  "Estados Unidos": "América do Norte", Canadá: "América do Norte", México: "América do Norte",
  Egito: "África", Marrocos: "África", Senegal: "África", Nigéria: "África",
  Camarões: "África", "Costa do Marfim": "África", Gana: "África", Argélia: "África",
  Mali: "África", Guiné: "África", Tunísia: "África", Gabão: "África", Angola: "África",
  Japão: "Ásia", "Coreia do Sul": "Ásia", Irã: "Ásia", "Arábia Saudita": "Ásia",
  Austrália: "Oceania", "Nova Zelândia": "Oceania"
};

const COUNTRY_NAME_PT: Record<string, string> = {
  "Reino Unido": "Inglaterra", "United Kingdom": "Inglaterra", England: "Inglaterra",
  Scotland: "Escócia", Wales: "País de Gales", "Northern Ireland": "Irlanda do Norte",
  "Republic of Ireland": "Irlanda", Ireland: "Irlanda", Spain: "Espanha",
  France: "França", Germany: "Alemanha", Italy: "Itália", Netherlands: "Países Baixos",
  "Kingdom of the Netherlands": "Países Baixos", Belgium: "Bélgica", Croatia: "Croácia",
  Switzerland: "Suíça", Sweden: "Suécia", Norway: "Noruega", Denmark: "Dinamarca",
  Poland: "Polônia", Austria: "Áustria", Serbia: "Sérvia", Ukraine: "Ucrânia",
  Turkey: "Turquia", Hungary: "Hungria", Georgia: "Geórgia", Slovenia: "Eslovênia",
  Slovakia: "Eslováquia", "Czech Republic": "República Tcheca", Greece: "Grécia",
  Brazil: "Brasil", Uruguay: "Uruguai", Colombia: "Colômbia", Ecuador: "Equador",
  "United States": "Estados Unidos", "United States of America": "Estados Unidos",
  Canada: "Canadá", Mexico: "México", Egypt: "Egito", Morocco: "Marrocos",
  Nigeria: "Nigéria", Cameroon: "Camarões", "Ivory Coast": "Costa do Marfim",
  "Côte d'Ivoire": "Costa do Marfim", Ghana: "Gana", Algeria: "Argélia",
  Japan: "Japão", "South Korea": "Coreia do Sul", "Saudi Arabia": "Arábia Saudita"
};

export function normalizeClubName(raw: string): string {
  const mappedDirect = CLUB_NAME_PT[raw.trim()];
  if (mappedDirect) return mappedDirect;
  const clean = raw
    .replace(/\s+(Football\s+Club|Esporte\s+Clube|Futebol\s+Clube|F\.?C\.?|C\.?F\.?|A\.?F\.?C\.?|S\.?C\.?|B\.?C\.?|A\.?C\.?|F\.?K\.?)$/i, "")
    .trim();
  return CLUB_NAME_PT[clean] || clean;
}

export function normalizeCountry(raw: string): { nationality: string; continent: string } {
  const nationality = COUNTRY_NAME_PT[raw] || raw || "Desconhecido";
  const continent = CONTINENT_MAP[nationality] || "Europa";
  return { nationality, continent };
}

export function mapPositionToPt(rawPos: string): {
  primary: "Goleiro" | "Defensor" | "Meio-campista" | "Atacante";
  specific: string;
} {
  const lower = rawPos.toLowerCase();
  if (lower.includes("goalkeeper") || lower.includes("goleiro") || lower.includes("guarda-redes")) {
    return { primary: "Goleiro", specific: "Goleiro" };
  }
  if (/(defender|back|zagueiro|defesa|lateral|sweeper)/.test(lower)) {
    if (lower.includes("left") || lower.includes("esquerd")) return { primary: "Defensor", specific: "Lateral-esquerdo" };
    if (lower.includes("right") || lower.includes("direit")) return { primary: "Defensor", specific: "Lateral-direito" };
    return { primary: "Defensor", specific: "Zagueiro" };
  }
  if (/(midfielder|meio|médio|volante|meia|playmaker)/.test(lower)) {
    if (lower.includes("defensive") || lower.includes("defensivo") || lower.includes("volante")) {
      return { primary: "Meio-campista", specific: "Volante" };
    }
    if (lower.includes("attacking") || lower.includes("ofensivo")) {
      return { primary: "Meio-campista", specific: "Meia Ofensivo" };
    }
    return { primary: "Meio-campista", specific: "Meia Central" };
  }
  if (/(winger|ponta|extremo)/.test(lower)) {
    if (lower.includes("left") || lower.includes("esquerd")) return { primary: "Atacante", specific: "Ponta-esquerda" };
    if (lower.includes("right") || lower.includes("direit")) return { primary: "Atacante", specific: "Ponta-direita" };
    return { primary: "Atacante", specific: "Ponta" };
  }
  if (lower.includes("second") || lower.includes("segundo")) {
    return { primary: "Atacante", specific: "Segundo Atacante" };
  }
  return { primary: "Atacante", specific: "Centroavante" };
}

export function calculateAge(birthDateIso: string): number {
  const birth = new Date(birthDateIso);
  const now = new Date();
  let age = now.getUTCFullYear() - birth.getUTCFullYear();
  const m = now.getUTCMonth() - birth.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < birth.getUTCDate())) age--;
  return age;
}

export function sumGoalPairs(rawGoalPairs: string): number {
  if (!rawGoalPairs) return 0;
  let sum = 0;
  const seenStmts = new Set<string>();
  for (const pair of rawGoalPairs.split("|")) {
    const [stmtId, goalsStr] = pair.split("::");
    if (!stmtId || !goalsStr || seenStmts.has(stmtId)) continue;
    const g = Number(goalsStr);
    if (!Number.isNaN(g) && g > 0) {
      seenStmts.add(stmtId);
      sum += g;
    }
  }
  return Math.round(sum);
}
