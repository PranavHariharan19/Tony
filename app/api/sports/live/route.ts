import { NextRequest, NextResponse } from "next/server";
import { extractMatchTeams } from "@/lib/sports-event";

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

function formatEspnDateParam(dateStr?: string | null): string | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  // YYYY-MM-DD
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoMatch) {
    return `${isoMatch[1]}${isoMatch[2]}${isoMatch[3]}`;
  }
  // DD/MM/YYYY
  const dmyMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
  if (dmyMatch) {
    return `${dmyMatch[3]}${dmyMatch[2]}${dmyMatch[1]}`;
  }
  return null;
}

function teamNameMatches(candidate: string, target: string): boolean {
  const normA = candidate.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const normB = target.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  if (!normA || !normB) return false;
  if (normA.includes(normB) || normB.includes(normA)) return true;

  // Fallback on significant tokens (>2 chars, skipping common prefixes like FC/CF)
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
  status?: {
    type?: {
      state?: string;
      shortDetail?: string;
      detail?: string;
    };
  };
  competitors?: EspnCompetitor[];
}

interface CricbuzzMatchWrapper {
  matchInfo?: {
    matchId?: string | number;
    state?: string;
    status?: string;
    team1?: { teamName?: string };
    team2?: { teamName?: string };
  };
  matchScore?: {
    team1Score?: { inngs1?: { runs?: number; wickets?: number; overs?: string | number } };
    team2Score?: { inngs1?: { runs?: number; wickets?: number; overs?: string | number } };
  };
}

function formatEspnCompetitionResponse(matchId: string, competition: EspnCompetition) {
  const statusObj = competition?.status;
  const state = statusObj?.type?.state; // "pre" | "in" | "post"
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

  let summaryScore: string | undefined = undefined;
  if (homeScore !== undefined && awayScore !== undefined) {
    summaryScore = `${homeScore} - ${awayScore}`;
  }

  return {
    matchId,
    resolvedMatchId: matchId,
    isLive,
    status: state,
    statusDetail: shortDetail,
    homeTeam: homeComp ? { name: homeComp.team?.displayName || "Home", score: homeScore } : undefined,
    awayTeam: awayComp ? { name: awayComp.team?.displayName || "Away", score: awayScore } : undefined,
    summaryScore,
    lastChecked: Date.now(),
  };
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const matchId = searchParams.get("matchId");
  const title = searchParams.get("title");
  const dateParam = searchParams.get("date");
  const sport = (searchParams.get("sport") || "football").toLowerCase();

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
          const data = await espnRes.json();
          const competition = data.header?.competitions?.[0];
          if (competition) {
            return NextResponse.json(formatEspnCompetitionResponse(matchId, competition), {
              headers: {
                "Cache-Control": "public, max-age=30, s-maxage=30, stale-while-revalidate=60",
              },
            });
          }
        }
      }

      // Fallback: find the match by team names & date across ESPN scoreboards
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
            const comp = ev.competitions?.[0];
            const competitors: EspnCompetitor[] = comp?.competitors || [];
            if (competitors.length < 2) continue;
            const names = competitors.map((c) => c.team?.displayName || c.team?.shortDisplayName || "");
            const matchesPair =
              (teamNameMatches(names[0], teamA) && teamNameMatches(names[1], teamB)) ||
              (teamNameMatches(names[0], teamB) && teamNameMatches(names[1], teamA));
            if (matchesPair) {
              return NextResponse.json(formatEspnCompetitionResponse(String(ev.id), comp), {
                headers: {
                  "Cache-Control": "public, max-age=30, s-maxage=30, stale-while-revalidate=60",
                },
              });
            }
          }
        }
      }
    }

    // 2. Cricket Live Updates (via Cricbuzz RapidAPI if available)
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

              const team1Score = score?.team1Score?.inngs1
                ? `${score.team1Score.inngs1.runs}/${score.team1Score.inngs1.wickets || 0} (${score.team1Score.inngs1.overs} ov)`
                : undefined;
              const team2Score = score?.team2Score?.inngs1
                ? `${score.team2Score.inngs1.runs}/${score.team2Score.inngs1.wickets || 0} (${score.team2Score.inngs1.overs} ov)`
                : undefined;

              const summaryScore = [team1Score, team2Score].filter(Boolean).join(" vs ") || info.status;

              return NextResponse.json({
                matchId: String(info.matchId),
                resolvedMatchId: String(info.matchId),
                isLive,
                status: info.state,
                statusDetail: info.status || (isLive ? "LIVE" : "Upcoming"),
                homeTeam: { name: team1, score: team1Score },
                awayTeam: { name: team2, score: team2Score },
                summaryScore,
                lastChecked: Date.now(),
              });
            }
          }
        } catch (cErr) {
          console.error("Error fetching live cricket match:", cErr);
        }
      }
    }

    // Default response if match isn't currently ongoing or detailed API is not available
    return NextResponse.json({
      matchId,
      isLive: false,
      status: "scheduled",
      statusDetail: "Scheduled",
      lastChecked: Date.now(),
    });
  } catch (error: unknown) {
    console.error("Error checking live score:", error);
    const message = error instanceof Error ? error.message : "Failed to fetch live score";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
