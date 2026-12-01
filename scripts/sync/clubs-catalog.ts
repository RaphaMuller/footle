export interface ClubSeedEntry {
  qid: string;
  name: string;
  league: string;
  mode: "big-five" | "brasileirao" | "saudi-pro";
}

export const BIG_FIVE_CLUBS: ClubSeedEntry[] = [
  // Premier League
  { qid: "Q50602", name: "Manchester City", league: "Premier League", mode: "big-five" },
  { qid: "Q9617", name: "Arsenal", league: "Premier League", mode: "big-five" },
  { qid: "Q1130849", name: "Liverpool", league: "Premier League", mode: "big-five" },
  { qid: "Q9616", name: "Chelsea", league: "Premier League", mode: "big-five" },
  { qid: "Q18656", name: "Manchester United", league: "Premier League", mode: "big-five" },
  { qid: "Q18741", name: "Tottenham Hotspur", league: "Premier League", mode: "big-five" },
  { qid: "Q18716", name: "Newcastle United", league: "Premier League", mode: "big-five" },
  { qid: "Q18711", name: "Aston Villa", league: "Premier League", mode: "big-five" },
  { qid: "Q18747", name: "West Ham United", league: "Premier League", mode: "big-five" },
  { qid: "Q19453", name: "Brighton & Hove Albion", league: "Premier League", mode: "big-five" },
  { qid: "Q5794", name: "Everton", league: "Premier League", mode: "big-five" },
  { qid: "Q18708", name: "Fulham", league: "Premier League", mode: "big-five" },
  { qid: "Q19568", name: "Bournemouth", league: "Premier League", mode: "big-five" },
  { qid: "Q19467", name: "Crystal Palace", league: "Premier League", mode: "big-five" },
  { qid: "Q19571", name: "Brentford", league: "Premier League", mode: "big-five" },
  { qid: "Q19500", name: "Wolverhampton", league: "Premier League", mode: "big-five" },
  { qid: "Q19490", name: "Nottingham Forest", league: "Premier League", mode: "big-five" },
  { qid: "Q19481", name: "Leicester City", league: "Premier League", mode: "big-five" },
  { qid: "Q9653", name: "Ipswich Town", league: "Premier League", mode: "big-five" },
  { qid: "Q18732", name: "Southampton", league: "Premier League", mode: "big-five" },

  // La Liga
  { qid: "Q8682", name: "Real Madrid", league: "La Liga", mode: "big-five" },
  { qid: "Q7156", name: "Barcelona", league: "La Liga", mode: "big-five" },
  { qid: "Q8701", name: "Atlético de Madrid", league: "La Liga", mode: "big-five" },
  { qid: "Q8687", name: "Athletic Bilbao", league: "La Liga", mode: "big-five" },
  { qid: "Q10315", name: "Real Sociedad", league: "La Liga", mode: "big-five" },
  { qid: "Q12297", name: "Villarreal", league: "La Liga", mode: "big-five" },
  { qid: "Q8723", name: "Real Betis", league: "La Liga", mode: "big-five" },
  { qid: "Q10329", name: "Sevilla", league: "La Liga", mode: "big-five" },
  { qid: "Q10333", name: "Valencia", league: "La Liga", mode: "big-five" },
  { qid: "Q11945", name: "Girona", league: "La Liga", mode: "big-five" },
  { qid: "Q8749", name: "Celta de Vigo", league: "La Liga", mode: "big-five" },
  { qid: "Q10286", name: "Osasuna", league: "La Liga", mode: "big-five" },
  { qid: "Q8806", name: "Getafe", league: "La Liga", mode: "big-five" },
  { qid: "Q10300", name: "Rayo Vallecano", league: "La Liga", mode: "big-five" },
  { qid: "Q8835", name: "Mallorca", league: "La Liga", mode: "big-five" },
  { qid: "Q11979", name: "Las Palmas", league: "La Liga", mode: "big-five" },
  { qid: "Q223620", name: "Deportivo Alavés", league: "La Liga", mode: "big-five" },
  { qid: "Q8780", name: "Espanyol", league: "La Liga", mode: "big-five" },
  { qid: "Q856119", name: "Leganés", league: "La Liga", mode: "big-five" },
  { qid: "Q10319", name: "Real Valladolid", league: "La Liga", mode: "big-five" },

  // Serie A
  { qid: "Q631", name: "Inter de Milão", league: "Serie A", mode: "big-five" },
  { qid: "Q1543", name: "Milan", league: "Serie A", mode: "big-five" },
  { qid: "Q1422", name: "Juventus", league: "Serie A", mode: "big-five" },
  { qid: "Q2641", name: "Napoli", league: "Serie A", mode: "big-five" },
  { qid: "Q2739", name: "Roma", league: "Serie A", mode: "big-five" },
  { qid: "Q1886", name: "Atalanta", league: "Serie A", mode: "big-five" },
  { qid: "Q2609", name: "Lazio", league: "Serie A", mode: "big-five" },
  { qid: "Q2052", name: "Fiorentina", league: "Serie A", mode: "big-five" },
  { qid: "Q1893", name: "Bologna", league: "Serie A", mode: "big-five" },
  { qid: "Q2768", name: "Torino", league: "Serie A", mode: "big-five" },
  { qid: "Q289482", name: "Monza", league: "Serie A", mode: "big-five" },
  { qid: "Q2074", name: "Genoa", league: "Serie A", mode: "big-five" },
  { qid: "Q2798", name: "Udinese", league: "Serie A", mode: "big-five" },
  { qid: "Q1900", name: "Cagliari", league: "Serie A", mode: "big-five" },
  { qid: "Q8639", name: "Hellas Verona", league: "Serie A", mode: "big-five" },
  { qid: "Q13391", name: "Lecce", league: "Serie A", mode: "big-five" },
  { qid: "Q6703", name: "Empoli", league: "Serie A", mode: "big-five" },
  { qid: "Q2693", name: "Parma", league: "Serie A", mode: "big-five" },
  { qid: "Q1120838", name: "Como", league: "Serie A", mode: "big-five" },
  { qid: "Q501245", name: "Venezia", league: "Serie A", mode: "big-five" },

  // Bundesliga
  { qid: "Q15789", name: "Bayern de Munique", league: "Bundesliga", mode: "big-five" },
  { qid: "Q104761", name: "Bayer Leverkusen", league: "Bundesliga", mode: "big-five" },
  { qid: "Q41420", name: "Borussia Dortmund", league: "Bundesliga", mode: "big-five" },
  { qid: "Q702455", name: "RB Leipzig", league: "Bundesliga", mode: "big-five" },
  { qid: "Q4512", name: "VfB Stuttgart", league: "Bundesliga", mode: "big-five" },
  { qid: "Q38245", name: "Eintracht Frankfurt", league: "Bundesliga", mode: "big-five" },
  { qid: "Q101859", name: "VfL Wolfsburg", league: "Bundesliga", mode: "big-five" },
  { qid: "Q101959", name: "Borussia Mönchengladbach", league: "Bundesliga", mode: "big-five" },
  { qid: "Q106394", name: "SC Freiburg", league: "Bundesliga", mode: "big-five" },
  { qid: "Q22707", name: "Hoffenheim", league: "Bundesliga", mode: "big-five" },
  { qid: "Q162251", name: "Heidenheim", league: "Bundesliga", mode: "big-five" },
  { qid: "Q51976", name: "Werder Bremen", league: "Bundesliga", mode: "big-five" },
  { qid: "Q15755", name: "Augsburg", league: "Bundesliga", mode: "big-five" },
  { qid: "Q141971", name: "Union Berlin", league: "Bundesliga", mode: "big-five" },
  { qid: "Q105861", name: "VfL Bochum", league: "Bundesliga", mode: "big-five" },
  { qid: "Q105254", name: "Mainz 05", league: "Bundesliga", mode: "big-five" },
  { qid: "Q6463", name: "FC St. Pauli", league: "Bundesliga", mode: "big-five" },
  { qid: "Q157828", name: "Holstein Kiel", league: "Bundesliga", mode: "big-five" },

  // Ligue 1
  { qid: "Q483020", name: "Paris Saint-Germain", league: "Ligue 1", mode: "big-five" },
  { qid: "Q180305", name: "Monaco", league: "Ligue 1", mode: "big-five" },
  { qid: "Q132885", name: "Olympique de Marseille", league: "Ligue 1", mode: "big-five" },
  { qid: "Q704", name: "Olympique Lyonnais", league: "Ligue 1", mode: "big-five" },
  { qid: "Q19516", name: "Lille", league: "Ligue 1", mode: "big-five" },
  { qid: "Q185163", name: "Nice", league: "Ligue 1", mode: "big-five" },
  { qid: "Q19509", name: "Stade Rennais", league: "Ligue 1", mode: "big-five" },
  { qid: "Q191843", name: "RC Lens", league: "Ligue 1", mode: "big-five" },
  { qid: "Q218372", name: "Brest", league: "Ligue 1", mode: "big-five" },
  { qid: "Q208228", name: "Stade de Reims", league: "Ligue 1", mode: "big-five" },
  { qid: "Q19518", name: "Toulouse", league: "Ligue 1", mode: "big-five" },
  { qid: "Q19513", name: "Montpellier", league: "Ligue 1", mode: "big-five" },
  { qid: "Q126334", name: "Strasbourg", league: "Ligue 1", mode: "big-five" },
  { qid: "Q192071", name: "Nantes", league: "Ligue 1", mode: "big-five" },
  { qid: "Q328658", name: "Le Havre", league: "Ligue 1", mode: "big-five" },
  { qid: "Q182876", name: "Auxerre", league: "Ligue 1", mode: "big-five" },
  { qid: "Q845137", name: "Angers", league: "Ligue 1", mode: "big-five" },
  { qid: "Q19521", name: "Saint-Étienne", league: "Ligue 1", mode: "big-five" }
];

export const BRASILEIRAO_CLUBS: ClubSeedEntry[] = [
  { qid: "Q17479", name: "Flamengo", league: "Brasileirão", mode: "brasileirao" },
  { qid: "Q80964", name: "Palmeiras", league: "Brasileirão", mode: "brasileirao" },
  { qid: "Q80958", name: "Botafogo", league: "Brasileirão", mode: "brasileirao" },
  { qid: "Q38568", name: "São Paulo", league: "Brasileirão", mode: "brasileirao" },
  { qid: "Q35933", name: "Corinthians", league: "Brasileirão", mode: "brasileirao" },
  { qid: "Q80987", name: "Fluminense", league: "Brasileirão", mode: "brasileirao" },
  { qid: "Q5014111", name: "Vasco da Gama", league: "Brasileirão", mode: "brasileirao" },
  { qid: "Q80845", name: "Internacional", league: "Brasileirão", mode: "brasileirao" },
  { qid: "Q221695", name: "Grêmio", league: "Brasileirão", mode: "brasileirao" },
  { qid: "Q270995", name: "Atlético Mineiro", league: "Brasileirão", mode: "brasileirao" },
  { qid: "Q188277", name: "Cruzeiro", league: "Brasileirão", mode: "brasileirao" },
  { qid: "Q80955", name: "Santos", league: "Brasileirão", mode: "brasileirao" },
  { qid: "Q198032", name: "Bahia", league: "Brasileirão", mode: "brasileirao" },
  { qid: "Q188841", name: "Fortaleza", league: "Brasileirão", mode: "brasileirao" },
  { qid: "Q506832", name: "Athletico Paranaense", league: "Brasileirão", mode: "brasileirao" },
  { qid: "Q541744", name: "Red Bull Bragantino", league: "Brasileirão", mode: "brasileirao" },
  { qid: "Q274465", name: "Vitória", league: "Brasileirão", mode: "brasileirao" },
  { qid: "Q910453", name: "Juventude", league: "Brasileirão", mode: "brasileirao" },
  { qid: "Q1052219", name: "Ceará", league: "Brasileirão", mode: "brasileirao" },
  { qid: "Q219098", name: "Sport Recife", league: "Brasileirão", mode: "brasileirao" }
];

export const SAUDI_PRO_CLUBS: ClubSeedEntry[] = [
  { qid: "Q73965", name: "Al-Hilal", league: "Saudi Pro League", mode: "saudi-pro" },
  { qid: "Q482764", name: "Al-Nassr", league: "Saudi Pro League", mode: "saudi-pro" },
  { qid: "Q309480", name: "Al-Ittihad", league: "Saudi Pro League", mode: "saudi-pro" },
  { qid: "Q44441", name: "Al-Ahli", league: "Saudi Pro League", mode: "saudi-pro" },
  { qid: "Q2636005", name: "Al-Shabab", league: "Saudi Pro League", mode: "saudi-pro" },
  { qid: "Q72844", name: "Al-Ettifaq", league: "Saudi Pro League", mode: "saudi-pro" },
  { qid: "Q2613971", name: "Al-Taawoun", league: "Saudi Pro League", mode: "saudi-pro" },
  { qid: "Q2701659", name: "Al-Fateh", league: "Saudi Pro League", mode: "saudi-pro" },
  { qid: "Q20081435", name: "Al-Fayha", league: "Saudi Pro League", mode: "saudi-pro" },
  { qid: "Q286191", name: "Al-Qadsiah", league: "Saudi Pro League", mode: "saudi-pro" },
  { qid: "Q12247594", name: "Damac", league: "Saudi Pro League", mode: "saudi-pro" },
  { qid: "Q2986998", name: "Al-Raed", league: "Saudi Pro League", mode: "saudi-pro" }
];

export const ALL_ACTIVE_CLUBS: ClubSeedEntry[] = [
  ...BIG_FIVE_CLUBS,
  ...BRASILEIRAO_CLUBS,
  ...SAUDI_PRO_CLUBS
];
