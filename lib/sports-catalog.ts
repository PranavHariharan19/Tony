export type SportsEntityKind = "team" | "player" | "league";

export interface SportsSearchResult {
  id: string;
  name: string;
  sport: string;
  kind: SportsEntityKind;
  subtitle: string;
  provider: "espn" | "thesportsdb" | "ergast" | "cricbuzz" | "ics";
  external_id: string;
  badge?: string;
}

/**
 * Curated free, unauthenticated calendar feeds and popular leagues
 * that work immediately with zero API keys.
 */
export const CURATED_SPORTS_CATALOG: SportsSearchResult[] = [
  // Football leagues via ESPN
  {
    id: "cat_epl",
    name: "Premier League",
    sport: "football",
    kind: "league",
    subtitle: "English Premier League · ESPN live fixtures",
    provider: "espn",
    external_id: "soccer/eng.1/league",
    badge: "League",
  },
  {
    id: "cat_laliga",
    name: "LaLiga",
    sport: "football",
    kind: "league",
    subtitle: "Spanish LaLiga · ESPN live fixtures",
    provider: "espn",
    external_id: "soccer/esp.1/league",
    badge: "League",
  },
  {
    id: "cat_ucl",
    name: "UEFA Champions League",
    sport: "football",
    kind: "league",
    subtitle: "European Champions League · ESPN fixtures",
    provider: "espn",
    external_id: "soccer/uefa.champions/league",
    badge: "League",
  },
  {
    id: "cat_isl",
    name: "Indian Super League",
    sport: "football",
    kind: "league",
    subtitle: "ISL Football · ESPN fixtures",
    provider: "espn",
    external_id: "soccer/ind.1/league",
    badge: "League",
  },
  // Basketball / American Football / Baseball / Hockey via ESPN
  {
    id: "cat_nba",
    name: "NBA",
    sport: "basketball",
    kind: "league",
    subtitle: "National Basketball Association · ESPN fixtures",
    provider: "espn",
    external_id: "basketball/nba/league",
    badge: "League",
  },
  {
    id: "cat_nfl",
    name: "NFL",
    sport: "nfl",
    kind: "league",
    subtitle: "National Football League · ESPN fixtures",
    provider: "espn",
    external_id: "football/nfl/league",
    badge: "League",
  },
  {
    id: "cat_mlb",
    name: "MLB",
    sport: "baseball",
    kind: "league",
    subtitle: "Major League Baseball · ESPN fixtures",
    provider: "espn",
    external_id: "baseball/mlb/league",
    badge: "League",
  },
  {
    id: "cat_nhl",
    name: "NHL",
    sport: "hockey",
    kind: "league",
    subtitle: "National Hockey League · ESPN fixtures",
    provider: "espn",
    external_id: "hockey/nhl/league",
    badge: "League",
  },
  {
    id: "cat_ufc",
    name: "UFC",
    sport: "mma",
    kind: "league",
    subtitle: "Ultimate Fighting Championship · ESPN fight cards",
    provider: "espn",
    external_id: "mma/ufc/league",
    badge: "League",
  },
  // Tennis via ESPN
  {
    id: "cat_atp",
    name: "ATP Tour",
    sport: "tennis",
    kind: "league",
    subtitle: "Men's Tennis Tour · ESPN tournaments",
    provider: "espn",
    external_id: "tennis/atp/league",
    badge: "League",
  },
  {
    id: "cat_wta",
    name: "WTA Tour",
    sport: "tennis",
    kind: "league",
    subtitle: "Women's Tennis Tour · ESPN tournaments",
    provider: "espn",
    external_id: "tennis/wta/league",
    badge: "League",
  },
  // F1 via Jolpica/Ergast
  {
    id: "cat_f1",
    name: "Formula 1",
    sport: "f1",
    kind: "league",
    subtitle: "Full F1 Race Calendar · Jolpica/Ergast",
    provider: "ergast",
    external_id: "f1-current",
    badge: "League",
  },
];

export const SAMPLE_ICS_FEEDS: { label: string; sport: string; url: string }[] = [
  {
    label: "Premier League (FixtureDownload)",
    sport: "football",
    url: "https://fixturedownload.com/feed/ics/epl-2025",
  },
  {
    label: "Formula 1 Calendar (FixtureDownload)",
    sport: "f1",
    url: "https://fixturedownload.com/feed/ics/f1-2026",
  },
  {
    label: "LaLiga (FixtureDownload)",
    sport: "football",
    url: "https://fixturedownload.com/feed/ics/la-liga-2025",
  },
  {
    label: "NBA (FixtureDownload)",
    sport: "basketball",
    url: "https://fixturedownload.com/feed/ics/nba-2025",
  },
];

export function normalizeSportKey(raw?: string | null): string {
  const s = (raw || "").toLowerCase().trim();
  if (s === "soccer" || s === "football" || s === "association football") return "football";
  if (s === "basketball" || s === "nba" || s === "wnba") return "basketball";
  if (s === "american football" || s === "nfl" || s === "football (nfl)") return "nfl";
  if (s === "cricket") return "cricket";
  if (s === "tennis" || s === "atp" || s === "wta") return "tennis";
  if (s === "motorsport" || s === "formula 1" || s === "f1" || s === "racing") return "f1";
  if (s === "kabaddi" || s === "pkl") return "kabaddi";
  if (s === "baseball" || s === "mlb") return "baseball";
  if (s === "ice hockey" || s === "hockey" || s === "nhl") return "hockey";
  if (s === "fighting" || s === "mma" || s === "ufc") return "mma";
  return s || "other";
}
