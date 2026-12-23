export interface SportsEventInfo {
  isSports: boolean;
  sport: string;
  matchId?: string;
}

const SPORTS_TAG_REGEX = /\[Sports:\s*([^\]]+)\]/i;

/**
 * Builds the metadata tag stored in event `additional_info` when adding matches from the Sports page.
 */
export function buildSportsTag(sport?: string | null, matchId?: string | number | null): string {
  const safeSport = (sport || "football").trim().toLowerCase();
  const safeId = matchId !== undefined && matchId !== null ? String(matchId).trim() : "";
  return safeId ? `[Sports: ${safeSport}|${safeId}]` : `[Sports: ${safeSport}]`;
}

/**
 * Parses an embedded `[Sports: sport|matchId]` tag from `additional_info`.
 */
export function parseSportsTag(rawInfo?: string | null): { sport: string; matchId?: string } | null {
  if (!rawInfo) return null;
  const match = rawInfo.match(SPORTS_TAG_REGEX);
  if (!match) return null;

  const [rawSport, rawId] = match[1].split("|").map((part) => part.trim());
  return {
    sport: (rawSport || "football").toLowerCase(),
    matchId: rawId || undefined,
  };
}

/**
 * Strips internal calendar metadata tags (`[Repeats: ...]`, `[Status: ...]`, `[Sports: ...]`, `[Vault: ...]`)
 * so only user-facing notes/venue text remain.
 */
export function stripEventMetadataTags(rawInfo?: string | null): string {
  if (!rawInfo) return "";
  return rawInfo
    .replace(/\[Repeats:\s*[^\]]+\]/gi, "")
    .replace(/\[Status:\s*[^\]]+\]/gi, "")
    .replace(/\[Sports:\s*[^\]]+\]/gi, "")
    .replace(/\[Vault:\s*[^\]]+\]/gi, "")
    .trim();
}

const CRICKET_KEYWORDS =
  /\b(cricket|ipl|t20is?|wt20is?|t20s?|odis?|test\s+match|\d+(?:st|nd|rd|th)\s+test|tour\s+of|wtc|ranji|duleep|vijay\s+hazare|syed\s+mushtaq|icc|bcci|cwc|asia\s+cup|champions\s+trophy|super\s+kings|knight\s+riders|royal\s+challengers|mumbai\s+indians|sunrisers|capitals|royals|titans|super\s+giants|border-gavaskar|ashes|big\s+bash|cpl|psl|sa20|wpl)\b/i;

const F1_KEYWORDS = /\b(grand\s+prix|formula\s*1|\bf1\b|qualifying|sprint\s+race)\b/i;

const KABADDI_KEYWORDS = /\b(kabaddi|pkl|pro\s+kabaddi)\b/i;

const FOOTBALL_KEYWORDS =
  /\b(football|soccer|\bfc\b|premier\s+league|la\s*liga|laliga|champions\s+league|europa\s+league|conference\s+league|serie\s+a|bundesliga|ligue\s+1|indian\s+super\s+league|\bisl\b|world\s+cup|fifa|uefa|copa\s+america|copa\s+del\s+rey|fa\s+cup|carabao\s+cup|saudi\s+pro|real\s+madrid|barcelona|al\s*nassr|chennaiyin|kerala\s+blasters|mohun\s+bagan|mumbai\s+city|bengaluru|manchester|arsenal|liverpool|chelsea|bayern|juventus|atletico|psg)\b/i;

const BASKETBALL_KEYWORDS = /\b(nba|wnba|basketball|lakers|celtics|warriors|bucks|nuggets|knicks|heats?|bulls|spurs)\b/i;
const TENNIS_KEYWORDS = /\b(tennis|atp|wta|wimbledon|roland\s+garros|us\s+open|australian\s+open|davis\s+cup|masters\s+1000)\b/i;
const NFL_KEYWORDS = /\b(nfl|super\s+bowl|touchdown|chiefs|49ers|eagles|cowboys|bills|ravens)\b/i;
const BASEBALL_KEYWORDS = /\b(mlb|baseball|world\s+series|yankees|dodgers|red\s+sox)\b/i;
const HOCKEY_KEYWORDS = /\b(nhl|stanley\s+cup|ice\s+hockey)\b/i;
const MMA_KEYWORDS = /\b(ufc|mma|fight\s+night)\b/i;

const VS_MATCH_PATTERN = /\b[\w.'&-]+\s+(?:vs\.?|v)\s+[\w.'&-]+/i;

/**
 * Determines whether a calendar event represents a sports fixture/race and infers its sport type.
 */
export function detectSportsEvent(event: {
  title: string;
  location?: string;
  additionalInformation?: string;
}): SportsEventInfo {
  const combined = `${event.title || ""} ${event.location || ""} ${stripEventMetadataTags(event.additionalInformation)}`.trim();
  const tagged = parseSportsTag(event.additionalInformation);

  if (tagged) {
    // Override a stale default "football" tag when the event text clearly indicates another sport
    if (tagged.sport === "football") {
      if (CRICKET_KEYWORDS.test(combined)) {
        return { isSports: true, sport: "cricket", matchId: tagged.matchId };
      }
      if (F1_KEYWORDS.test(combined)) {
        return { isSports: true, sport: "f1", matchId: tagged.matchId };
      }
      if (KABADDI_KEYWORDS.test(combined)) {
        return { isSports: true, sport: "kabaddi", matchId: tagged.matchId };
      }
      if (BASKETBALL_KEYWORDS.test(combined)) {
        return { isSports: true, sport: "basketball", matchId: tagged.matchId };
      }
      if (TENNIS_KEYWORDS.test(combined)) {
        return { isSports: true, sport: "tennis", matchId: tagged.matchId };
      }
      if (MMA_KEYWORDS.test(combined)) {
        return { isSports: true, sport: "mma", matchId: tagged.matchId };
      }
    }
    return {
      isSports: true,
      sport: tagged.sport,
      matchId: tagged.matchId,
    };
  }

  if (CRICKET_KEYWORDS.test(combined)) {
    return { isSports: true, sport: "cricket" };
  }
  if (F1_KEYWORDS.test(combined)) {
    return { isSports: true, sport: "f1" };
  }
  if (KABADDI_KEYWORDS.test(combined)) {
    return { isSports: true, sport: "kabaddi" };
  }
  if (BASKETBALL_KEYWORDS.test(combined)) {
    return { isSports: true, sport: "basketball" };
  }
  if (TENNIS_KEYWORDS.test(combined)) {
    return { isSports: true, sport: "tennis" };
  }
  if (NFL_KEYWORDS.test(combined)) {
    return { isSports: true, sport: "nfl" };
  }
  if (BASEBALL_KEYWORDS.test(combined)) {
    return { isSports: true, sport: "baseball" };
  }
  if (HOCKEY_KEYWORDS.test(combined)) {
    return { isSports: true, sport: "hockey" };
  }
  if (MMA_KEYWORDS.test(combined)) {
    return { isSports: true, sport: "mma" };
  }
  if (FOOTBALL_KEYWORDS.test(combined) || VS_MATCH_PATTERN.test(event.title || "")) {
    return { isSports: true, sport: "football" };
  }

  return { isSports: false, sport: "football" };
}

/**
 * Extracts normalized home/away team names from a match title like
 * "Real Madrid vs Barcelona (Spanish LaLiga)" or "India vs Australia, 1st Test - Series".
 */
export function extractMatchTeams(title: string): [string, string] | null {
  if (!title) return null;
  // Strip trailing league/tournament parentheticals or comma-separated match descriptors
  const primary = title.split(",")[0].replace(/\([^)]*\)\s*$/, "").trim();
  const parts = primary.split(/\s+(?:vs\.?|v)\s+/i);
  if (parts.length < 2) return null;
  const teamA = parts[0].trim();
  const teamB = parts[1].split(" - ")[0].trim();
  if (!teamA || !teamB) return null;
  return [teamA, teamB];
}
