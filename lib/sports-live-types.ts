export interface MatchTimelineEvent {
  minute: string;
  text: string;
  team?: string;
  type?: string;
}

export interface MatchStatRow {
  label: string;
  home: string;
  away: string;
}

export interface MatchLineupGroup {
  team: string;
  players: string[];
}

export interface MatchScorecardSection {
  title: string;
  rows: Array<{
    name: string;
    primary: string;
    secondary?: string;
  }>;
}

export interface MatchDetails {
  league?: string;
  venue?: string;
  kickoff?: string;
  attendance?: string;
  referee?: string;
  toss?: string;
  target?: string;
  runRate?: string;
  requiredRate?: string;
  innings?: Array<{ label: string; score: string }>;
  timeline?: MatchTimelineEvent[];
  stats?: MatchStatRow[];
  lineups?: MatchLineupGroup[];
  scorecard?: MatchScorecardSection[];
}

export interface LiveScoreApiResponse {
  matchId: string;
  resolvedMatchId?: string;
  isLive: boolean;
  status?: string;
  statusDetail?: string;
  homeTeam?: { name: string; score?: string | number };
  awayTeam?: { name: string; score?: string | number };
  summaryScore?: string;
  details?: MatchDetails;
  lastChecked: number;
}
