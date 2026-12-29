import { NextRequest, NextResponse } from "next/server";
import { extractMatchTeams } from "@/lib/sports-event";
import type {
  LiveScoreApiResponse,
  MatchDetails,
  MatchLineupGroup,
  MatchScorecardSection,
  MatchStatRow,
  MatchTimelineEvent,
} from "@/lib/sports-live-types";

const SOCCER_LEAGUES = [
  "eng.1",
  "esp.1",
  "ita.1",
  "ger.1",
  "fra.1",
  "ind.1",
  "ksa.1",
  "uefa.champions",
  "uefa.europa",
  "fifa.world",
];

const ESPN_SPORT_MAP: Record<string, { sportPath: string; league: string }> = {
  basketball: { sportPath: "basketball", league: "nba" },
  nba: { sportPath: "basketball", league: "nba" },
  nfl: { sportPath: "football", league: "nfl" },
  baseball: { sportPath: "baseball", league: "mlb" },
  mlb: { sportPath: "baseball", league: "mlb" },
  hockey: { sportPath: "hockey", league: "nhl" },
  nhl: { sportPath: "hockey", league: "nhl" },
  mma: { sportPath: "mma", league: "ufc" },
  tennis: { sportPath: "tennis", league: "atp" },
};

function formatEspnDateParam(dateStr?: string | null): string | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoMatch) return `${isoMatch[1]}${isoMatch[2]}${isoMatch[3]}`;
  const dmyMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
  if (dmyMatch) return `${dmyMatch[3]}${dmyMatch[2]}${dmyMatch[1]}`;
  return null;
}

function teamNameMatches(candidate: string, target: string): boolean {
  const normA = candidate.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const normB = target.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  if (!normA || !normB) return false;
  if (normA.includes(normB) || normB.includes(normA)) return true;

  const stopWords = new Set(["fc", "cf", "sc", "ac", "afc", "club", "the"]);
  const tokensA = normA.split(" ").filter((t) => t.length > 2 && !stopWords.has(t));
  const tokensB = normB.split(" ").filter((t) => t.length > 2 && !stopWords.has(t));
  return tokensB.some((t) => tokensA.includes(t));
}

interface EspnCompetitor {
  homeAway?: string;
  score?: string | number;
  team?: {
    displayName?: string;
    shortDisplayName?: string;
  };
}

interface EspnCompetition {
  date?: string;
  attendance?: number;
  venue?: { fullName?: string; address?: { city?: string } };
  status?: {
    type?: {
      state?: string;
      shortDetail?: string;
      detail?: string;
    };
  };
  competitors?: EspnCompetitor[];
  details?: Array<{
    clock?: { displayValue?: string };
    type?: { text?: string };
    text?: string;
    team?: { displayName?: string };
    athletesInvolved?: Array<{ displayName?: string }>;
  }>;
  officials?: Array<{ fullName?: string }>;
}

interface EspnSummaryPayload {
  header?: {
    league?: { name?: string };
    competitions?: EspnCompetition[];
  };
  gameInfo?: {
    venue?: { fullName?: string; address?: { city?: string } };
    attendance?: number;
    officials?: Array<{ displayName?: string; fullName?: string }>;
  };
  keyEvents?: Array<{
    clock?: { displayValue?: string };
    type?: { text?: string };
    text?: string;
    shortText?: string;
    team?: { displayName?: string };
  }>;
  boxscore?: {
    teams?: Array<{
      team?: { displayName?: string };
      statistics?: Array<{ name?: string; label?: string; displayValue?: string }>;
    }>;
  };
  rosters?: Array<{
    team?: { displayName?: string };
    roster?: Array<{
      starter?: boolean;
      athlete?: { displayName?: string };
    }>;
  }>;
}

function formatEspnCompetitionResponse(
  matchId: string,
  competition: EspnCompetition,
  details?: MatchDetails
): LiveScoreApiResponse {
  const statusObj = competition?.status;
  const state = statusObj?.type?.state;
  const isLive = state === "in";
  const shortDetail =
    statusObj?.type?.shortDetail ||
    statusObj?.type?.detail ||
    (isLive ? "LIVE" : state === "post" ? "Final" : "Scheduled");

  const competitors = competition?.competitors || [];
  const homeComp = competitors.find((c) => c.homeAway === "home") || competitors[0];
  const awayComp = competitors.find((c) => c.homeAway === "away") || competitors[1];

  const homeScore = homeComp?.score !== undefined ? String(homeComp.score) : undefined;
  const awayScore = awayComp?.score !== undefined ? String(awayComp.score) : undefined;

  const summaryScore =
    homeScore !== undefined && awayScore !== undefined
      ? `${homeScore} - ${awayScore}`
      : undefined;

  return {
    matchId,
    resolvedMatchId: matchId,
    isLive,
    status: state,
    statusDetail: shortDetail,
    homeTeam: homeComp
      ? { name: homeComp.team?.displayName || "Home", score: homeScore }
      : undefined,
    awayTeam: awayComp
      ? { name: awayComp.team?.displayName || "Away", score: awayScore }
      : undefined,
    summaryScore,
    ...(details ? { details } : {}),
    lastChecked: Date.now(),
  };
}

function extractEspnDetails(summary: EspnSummaryPayload, competition: EspnCompetition): MatchDetails {
  const venueObj = summary.gameInfo?.venue || competition.venue;
  const venueName = venueObj?.fullName;
  const venueCity = venueObj?.address?.city;
  const venue = venueName
    ? venueCity && !venueName.toLowerCase().includes(venueCity.toLowerCase())
      ? `${venueName}, ${venueCity}`
      : venueName
    : venueCity || undefined;

  const attendanceNum = summary.gameInfo?.attendance || competition.attendance;
  const official =
    summary.gameInfo?.officials?.[0]?.displayName ||
    summary.gameInfo?.officials?.[0]?.fullName ||
    competition.officials?.[0]?.fullName;

  const kickoff = competition.date
    ? new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Kolkata",
        weekday: "short",
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(new Date(competition.date)) + " IST"
    : undefined;

  // Timeline from keyEvents or competition.details
  const timeline: MatchTimelineEvent[] = [];
  const rawEvents = summary.keyEvents || [];
  for (const ev of rawEvents.slice(-15)) {
    const text = ev.shortText || ev.text || ev.type?.text || "";
    if (!text) continue;
    timeline.push({
      minute: ev.clock?.displayValue || "",
      text,
      team: ev.team?.displayName,
      type: ev.type?.text,
    });
  }
  if (timeline.length === 0 && Array.isArray(competition.details)) {
    for (const d of competition.details.slice(-15)) {
      const player = d.athletesInvolved?.[0]?.displayName;
      const typeLabel = d.type?.text || "";
      const text = d.text || [typeLabel, player].filter(Boolean).join(" — ");
      if (!text) continue;
      timeline.push({
        minute: d.clock?.displayValue || "",
        text,
        team: d.team?.displayName,
        type: typeLabel,
      });
    }
  }

  // Team Stats
  const stats: MatchStatRow[] = [];
  const teams = summary.boxscore?.teams || [];
  if (teams.length >= 2) {
    const homeStats = teams[0]?.statistics || [];
    const awayStats = teams[1]?.statistics || [];
    const awayByKey = new Map(
      awayStats.map((s) => [(s.name || s.label || "").toLowerCase(), s.displayValue || "-"])
    );
    const preferredLabels = [
      "possessionpct",
      "possession",
      "totalshots",
      "shotsongoal",
      "shotsontarget",
      "woncorners",
      "corners",
      "foulscommitted",
      "fouls",
      "yellowcards",
      "redcards",
      "fieldgoalpct",
      "rebounds",
      "assists",
      "turnovers",
      "totalyards",
      "firstdowns",
    ];
    for (const stat of homeStats) {
      const key = (stat.name || stat.label || "").toLowerCase();
      const awayVal = awayByKey.get(key);
      if (awayVal === undefined) continue;
      if (
        stats.length < 8 &&
        (preferredLabels.some((p) => key.includes(p)) || homeStats.length <= 10)
      ) {
        stats.push({
          label: stat.label || stat.name || "Stat",
          home: stat.displayValue || "-",
          away: awayVal,
        });
      }
    }
  }

  // Optional starting lineups
  const lineups: MatchLineupGroup[] = [];
  for (const r of summary.rosters || []) {
    const players = (r.roster || [])
      .filter((p) => p.starter && p.athlete?.displayName)
      .map((p) => p.athlete!.displayName!)
      .slice(0, 11);
    if (r.team?.displayName && players.length > 0) {
      lineups.push({ team: r.team.displayName, players });
    }
  }

  return {
    league: summary.header?.league?.name || undefined,
    venue,
    kickoff,
    attendance: attendanceNum ? attendanceNum.toLocaleString("en-IN") : undefined,
    referee: official || undefined,
    ...(timeline.length > 0 ? { timeline } : {}),
    ...(stats.length > 0 ? { stats } : {}),
    ...(lineups.length > 0 ? { lineups } : {}),
  };
}

interface CricbuzzInnings {
  runs?: number;
  wickets?: number;
  overs?: string | number;
}

interface CricbuzzMatchWrapper {
  matchInfo?: {
    matchId?: string | number;
    seriesName?: string;
    state?: string;
    status?: string;
    venueInfo?: { ground?: string; city?: string };
    team1?: { teamName?: string };
    team2?: { teamName?: string };
  };
  matchScore?: {
    team1Score?: { inngs1?: CricbuzzInnings; inngs2?: CricbuzzInnings };
    team2Score?: { inngs1?: CricbuzzInnings; inngs2?: CricbuzzInnings };
  };
}

function formatInnings(inngs?: CricbuzzInnings): string | undefined {
  if (!inngs || inngs.runs === undefined) return undefined;
  return `${inngs.runs}/${inngs.wickets ?? 0}${inngs.overs !== undefined ? ` (${inngs.overs} ov)` : ""}`;
}

async function fetchCricbuzzScorecardDetails(
  matchId: string,
  rapidApiKey: string,
  base: MatchDetails
): Promise<MatchDetails> {
  try {
    const res = await fetch(
      `https://cricbuzz-cricket.p.rapidapi.com/mcenter/v1/${encodeURIComponent(matchId)}/hscard`,
      {
        headers: {
          "x-rapidapi-host": "cricbuzz-cricket.p.rapidapi.com",
          "x-rapidapi-key": rapidApiKey,
        },
        next: { revalidate: 60 },
      }
    );
    if (!res.ok) return base;
    const data = await res.json();
    const header = data?.matchHeader;
    const toss = header?.tossResults?.tossWinnerName
      ? `${header.tossResults.tossWinnerName} opted to ${header.tossResults.decision || "play"}`
      : undefined;

    const scorecard: MatchScorecardSection[] = [];
    const scoreCards = Array.isArray(data?.scoreCard) ? data.scoreCard : [];
    for (const sc of scoreCards.slice(-2)) {
      const teamLabel = sc?.batTeamDetails?.batTeamShortName || sc?.batTeamDetails?.batTeamName || "Innings";
      const batsmenObj = sc?.batTeamDetails?.batsmenData || {};
      const rows = Object.values(batsmenObj)
        .filter((b): b is { batName?: string; runs?: number; balls?: number; outDesc?: string } =>
          Boolean(b && typeof b === "object" && (b as { batName?: string }).batName && ((b as { balls?: number }).balls ?? 0) > 0)
        )
        .slice(0, 6)
        .map((b) => ({
          name: b.batName || "Batter",
          primary: `${b.runs ?? 0} (${b.balls ?? 0})`,
          secondary: b.outDesc || "not out",
        }));

      if (rows.length > 0) {
        scorecard.push({
          title: `${teamLabel} Batting`,
          rows,
        });
      }
    }

    const latestSc = scoreCards[scoreCards.length - 1];
    const runRate = latestSc?.scoreDetails?.runRate
      ? String(latestSc.scoreDetails.runRate)
      : undefined;
    const requiredRate = header?.requiredRunRate
      ? String(header.requiredRunRate)
      : undefined;

    return {
      ...base,
      toss,
      runRate,
      requiredRate,
      ...(scorecard.length > 0 ? { scorecard } : {}),
    };
  } catch {
    return base;
  }
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const matchId = searchParams.get("matchId");
  const title = searchParams.get("title");
  const dateParam = searchParams.get("date");
  const sport = (searchParams.get("sport") || "football").toLowerCase();
  const wantDetails = searchParams.get("details") === "1";

  if (!matchId && !title) {
    return NextResponse.json({ error: "Missing matchId or title" }, { status: 400 });
  }

  try {
    // 1. Football / Soccer Live Updates (via ESPN)
    if (sport === "football" || sport === "soccer") {
      if (matchId && /^\d+$/.test(matchId)) {
        const espnRes = await fetch(
          `https://site.api.espn.com/apis/site/v2/sports/soccer/all/summary?event=${matchId}`,
          {
            headers: { "Content-Type": "application/json" },
            next: { revalidate: 30 },
          }
        );

        if (espnRes.ok) {
          const data = (await espnRes.json()) as EspnSummaryPayload;
          const competition = data.header?.competitions?.[0];
          if (competition) {
            const details = wantDetails ? extractEspnDetails(data, competition) : undefined;
            return NextResponse.json(formatEspnCompetitionResponse(matchId, competition, details), {
              headers: {
                "Cache-Control": "public, max-age=30, s-maxage=30, stale-while-revalidate=60",
              },
            });
          }
        }
      }

      const teams = title ? extractMatchTeams(title) : null;
      if (teams) {
        const [teamA, teamB] = teams;
        const formattedDate = formatEspnDateParam(dateParam);
        const dateQuery = formattedDate ? `?dates=${formattedDate}` : "";

        const scoreboardResults = await Promise.all(
          SOCCER_LEAGUES.map((league) =>
            fetch(
              `https://site.api.espn.com/apis/site/v2/sports/soccer/${league}/scoreboard${dateQuery}`,
              { next: { revalidate: 30 } }
            )
              .then((r) => (r.ok ? r.json() : null))
              .catch(() => null)
          )
        );

        for (const board of scoreboardResults) {
          const events = board?.events || [];
          for (const ev of events) {
            const comp = ev.competitions?.[0] as EspnCompetition | undefined;
            const competitors = comp?.competitors || [];
            if (competitors.length < 2) continue;
            const names = competitors.map(
              (c) => c.team?.displayName || c.team?.shortDisplayName || ""
            );
            const matchesPair =
              (teamNameMatches(names[0], teamA) && teamNameMatches(names[1], teamB)) ||
              (teamNameMatches(names[0], teamB) && teamNameMatches(names[1], teamA));
            if (matchesPair && comp) {
              let details: MatchDetails | undefined;
              if (wantDetails && ev.id) {
                const sumRes = await fetch(
                  `https://site.api.espn.com/apis/site/v2/sports/soccer/all/summary?event=${ev.id}`,
                  { next: { revalidate: 30 } }
                ).catch(() => null);
                if (sumRes?.ok) {
                  const sumData = (await sumRes.json()) as EspnSummaryPayload;
                  details = extractEspnDetails(sumData, sumData.header?.competitions?.[0] || comp);
                }
              }
              return NextResponse.json(formatEspnCompetitionResponse(String(ev.id), comp, details), {
                headers: {
                  "Cache-Control": "public, max-age=30, s-maxage=30, stale-while-revalidate=60",
                },
              });
            }
          }
        }
      }
    }

    // 2. Other ESPN Sports (NBA, NFL, MLB, NHL, MMA, Tennis)
    const espnCfg = ESPN_SPORT_MAP[sport];
    if (espnCfg && matchId && /^\d+$/.test(matchId)) {
      const espnRes = await fetch(
        `https://site.api.espn.com/apis/site/v2/sports/${espnCfg.sportPath}/${espnCfg.league}/summary?event=${matchId}`,
        { next: { revalidate: 30 } }
      ).catch(() => null);

      if (espnRes?.ok) {
        const data = (await espnRes.json()) as EspnSummaryPayload;
        const competition = data.header?.competitions?.[0];
        if (competition) {
          const details = wantDetails ? extractEspnDetails(data, competition) : undefined;
          return NextResponse.json(formatEspnCompetitionResponse(matchId, competition, details), {
            headers: {
              "Cache-Control": "public, max-age=30, s-maxage=30, stale-while-revalidate=60",
            },
          });
        }
      }
    }

    // 3. Cricket Live Updates (via Cricbuzz RapidAPI — BOTH innings + on-demand scorecard!)
    if (sport === "cricket") {
      const rapidApiKey = process.env.RAPIDAPI_KEY;
      if (rapidApiKey) {
        try {
          const cricRes = await fetch("https://cricbuzz-cricket.p.rapidapi.com/matches/v1/live", {
            headers: {
              "x-rapidapi-host": "cricbuzz-cricket.p.rapidapi.com",
              "x-rapidapi-key": rapidApiKey,
            },
            next: { revalidate: 45 },
          });

          if (cricRes.ok) {
            const cricData = await cricRes.json();
            const typeMatches = cricData.typeMatches || [];
            const teams = title ? extractMatchTeams(title) : null;
            let matchedGame: CricbuzzMatchWrapper | null = null;

            for (const t of typeMatches) {
              const seriesMatches = t.seriesMatches || [];
              for (const s of seriesMatches) {
                const wrappers = s.seriesAdWrapper?.matches || [];
                for (const m of wrappers) {
                  const info = m.matchInfo;
                  if (!info) continue;
                  const idMatch = matchId && String(info.matchId) === String(matchId);
                  const teamMatch =
                    teams &&
                    ((teamNameMatches(info.team1?.teamName || "", teams[0]) &&
                      teamNameMatches(info.team2?.teamName || "", teams[1])) ||
                      (teamNameMatches(info.team1?.teamName || "", teams[1]) &&
                        teamNameMatches(info.team2?.teamName || "", teams[0])));

                  if (idMatch || teamMatch) {
                    matchedGame = m;
                    break;
                  }
                }
                if (matchedGame) break;
              }
              if (matchedGame) break;
            }

            if (matchedGame?.matchInfo) {
              const info = matchedGame.matchInfo;
              const score = matchedGame.matchScore;
              const isLive = info.state === "In Progress";
              const team1 = info.team1?.teamName || "Team 1";
              const team2 = info.team2?.teamName || "Team 2";

              const t1i1 = formatInnings(score?.team1Score?.inngs1);
              const t1i2 = formatInnings(score?.team1Score?.inngs2);
              const t2i1 = formatInnings(score?.team2Score?.inngs1);
              const t2i2 = formatInnings(score?.team2Score?.inngs2);

              const team1Score = [t1i1, t1i2].filter(Boolean).join(" & ") || undefined;
              const team2Score = [t2i1, t2i2].filter(Boolean).join(" & ") || undefined;

              const innings: Array<{ label: string; score: string }> = [];
              if (t1i1) innings.push({ label: `${team1} 1st`, score: t1i1 });
              if (t2i1) innings.push({ label: `${team2} 1st`, score: t2i1 });
              if (t1i2) innings.push({ label: `${team1} 2nd`, score: t1i2 });
              if (t2i2) innings.push({ label: `${team2} 2nd`, score: t2i2 });

              const summaryScore =
                [team1Score, team2Score].filter(Boolean).join(" vs ") || info.status;

              const resolvedId = String(info.matchId);
              let details: MatchDetails | undefined;
              if (wantDetails) {
                const venueStr = [info.venueInfo?.ground, info.venueInfo?.city]
                  .filter(Boolean)
                  .join(", ");
                const baseDetails: MatchDetails = {
                  league: info.seriesName || undefined,
                  venue: venueStr || undefined,
                  ...(innings.length > 0 ? { innings } : {}),
                };
                details = await fetchCricbuzzScorecardDetails(resolvedId, rapidApiKey, baseDetails);
              }

              return NextResponse.json({
                matchId: resolvedId,
                resolvedMatchId: resolvedId,
                isLive,
                status: info.state,
                statusDetail: info.status || (isLive ? "LIVE" : "Upcoming"),
                homeTeam: { name: team1, score: team1Score },
                awayTeam: { name: team2, score: team2Score },
                summaryScore,
                ...(details ? { details } : {}),
                lastChecked: Date.now(),
              } satisfies LiveScoreApiResponse);
            }
          }
        } catch (cErr) {
          console.error("Error fetching live cricket match:", cErr);
        }
      }
    }

    return NextResponse.json({
      matchId: matchId || "",
      isLive: false,
      status: "scheduled",
      statusDetail: "Scheduled",
      lastChecked: Date.now(),
    } satisfies LiveScoreApiResponse);
  } catch (error: unknown) {
    console.error("Error checking live score:", error);
    const message = error instanceof Error ? error.message : "Failed to fetch live score";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
