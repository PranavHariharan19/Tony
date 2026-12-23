/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextRequest, NextResponse } from "next/server";
import {
  CURATED_SPORTS_CATALOG,
  SportsSearchResult,
  normalizeSportKey,
} from "@/lib/sports-catalog";

const SEARCH_TIMEOUT_MS = 4500;

async function fetchJsonWithTimeout(
  url: string,
  init?: RequestInit & { next?: { revalidate?: number } }
): Promise<any | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SEARCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function mapEspnSportPath(rawSport?: string): { path: string; normalized: string } {
  const s = (rawSport || "").toLowerCase();
  if (s.includes("soccer") || s.includes("football") && !s.includes("american")) {
    return { path: "soccer", normalized: "football" };
  }
  if (s.includes("basketball")) return { path: "basketball", normalized: "basketball" };
  if (s.includes("football")) return { path: "football", normalized: "nfl" };
  if (s.includes("baseball")) return { path: "baseball", normalized: "baseball" };
  if (s.includes("hockey")) return { path: "hockey", normalized: "hockey" };
  if (s.includes("tennis")) return { path: "tennis", normalized: "tennis" };
  if (s.includes("mma") || s.includes("ufc")) return { path: "mma", normalized: "mma" };
  if (s.includes("cricket")) return { path: "cricket", normalized: "cricket" };
  if (s.includes("racing") || s.includes("f1")) return { path: "racing", normalized: "f1" };
  return { path: s || "soccer", normalized: normalizeSportKey(s) };
}

async function searchEspn(query: string): Promise<SportsSearchResult[]> {
  const data = await fetchJsonWithTimeout(
    `https://site.api.espn.com/apis/common/v3/search?query=${encodeURIComponent(query)}&limit=12`,
    { next: { revalidate: 3600 } }
  );
  if (!data) return [];

  const results: SportsSearchResult[] = [];
  const items = Array.isArray(data.items) ? data.items : [];

  for (const item of items) {
    const type = String(item.type || "").toLowerCase();
    const { path: sportPath, normalized } = mapEspnSportPath(item.sport);
    const leagueSlug = item.league || (sportPath === "soccer" ? "all" : "");
    const displayName = item.displayName || item.name;
    if (!displayName || !item.id) continue;

    if (type === "team") {
      if (normalized === "cricket") continue; // Prefer Cricbuzz for cricket schedules when available
      const extId = `${sportPath}/${leagueSlug || "all"}/team/${item.id}`;
      results.push({
        id: `espn_team_${sportPath}_${item.id}`,
        name: displayName,
        sport: normalized,
        kind: "team",
        subtitle: item.subtitle || item.league?.toUpperCase() || `${normalized} team · ESPN`,
        provider: "espn",
        external_id: extId,
        badge: "Team",
      });
    } else if (type === "player" || type === "athlete") {
      if (normalized === "f1") {
        results.push({
          id: `ergast_espn_${item.id}`,
          name: displayName,
          sport: "f1",
          kind: "player",
          subtitle: item.subtitle || "Formula 1 Driver · Race Calendar",
          provider: "ergast",
          external_id: `driver:${String(displayName).toLowerCase().replace(/\s+/g, "-")}`,
          badge: "Player",
        });
        continue;
      }
      if (normalized === "tennis") {
        const tour = (item.subtitle || "").toLowerCase().includes("wta") ? "wta" : "atp";
        results.push({
          id: `espn_player_${normalized}_${item.id}`,
          name: displayName,
          sport: "tennis",
          kind: "player",
          subtitle: `${item.subtitle || "Tennis"} · ${tour.toUpperCase()} Tour schedule`,
          provider: "espn",
          external_id: `tennis/${tour}/player/${item.id}`,
          badge: "Player",
        });
        continue;
      }
      const teamId = item.team?.id || item.teamId;
      if (teamId) {
        results.push({
          id: `espn_player_${sportPath}_${item.id}`,
          name: displayName,
          sport: normalized,
          kind: "player",
          subtitle: item.team?.displayName
            ? `Player · Follows ${item.team.displayName} fixtures`
            : item.subtitle || "Player · ESPN",
          provider: "espn",
          external_id: `${sportPath}/${leagueSlug || "all"}/team/${teamId}`,
          badge: "Player",
        });
      }
    } else if (type === "league" && leagueSlug) {
      results.push({
        id: `espn_league_${sportPath}_${leagueSlug}`,
        name: displayName,
        sport: normalized,
        kind: "league",
        subtitle: item.subtitle || `${normalized} league · ESPN`,
        provider: "espn",
        external_id: `${sportPath}/${leagueSlug}/league`,
        badge: "League",
      });
    }
  }

  return results;
}

async function searchTheSportsDb(query: string): Promise<SportsSearchResult[]> {
  const [teamsData, playersData] = await Promise.all([
    fetchJsonWithTimeout(
      `https://www.thesportsdb.com/api/v1/json/3/searchteams.php?t=${encodeURIComponent(query)}`,
      { next: { revalidate: 3600 } }
    ),
    fetchJsonWithTimeout(
      `https://www.thesportsdb.com/api/v1/json/3/searchplayers.php?p=${encodeURIComponent(query)}`,
      { next: { revalidate: 3600 } }
    ),
  ]);

  const results: SportsSearchResult[] = [];

  for (const team of (teamsData?.teams || []).slice(0, 6)) {
    if (!team?.idTeam || !team?.strTeam) continue;
    const sport = normalizeSportKey(team.strSport);
    if (sport === "cricket") continue; // Handled better by Cricbuzz
    results.push({
      id: `tsdb_team_${team.idTeam}`,
      name: team.strTeam,
      sport,
      kind: "team",
      subtitle: [team.strLeague, team.strCountry].filter(Boolean).join(" · ") || "TheSportsDB",
      provider: "thesportsdb",
      external_id: `team:${team.idTeam}`,
      badge: "Team",
    });
  }

  for (const player of (playersData?.player || []).slice(0, 6)) {
    if (!player?.idPlayer || !player?.strPlayer) continue;
    const sport = normalizeSportKey(player.strSport);
    if (sport === "cricket") continue;
    const teamId = player.idTeam;
    if (!teamId || teamId === "0") continue;
    results.push({
      id: `tsdb_player_${player.idPlayer}`,
      name: player.strPlayer,
      sport,
      kind: "player",
      subtitle: player.strTeam
        ? `Player · Follows ${player.strTeam} fixtures`
        : "Player · TheSportsDB",
      provider: "thesportsdb",
      external_id: `team:${teamId}`,
      badge: "Player",
    });
  }

  return results;
}

async function searchF1(query: string): Promise<SportsSearchResult[]> {
  const q = query.toLowerCase();
  const [driversData, constructorsData] = await Promise.all([
    fetchJsonWithTimeout("https://api.jolpi.ca/ergast/f1/current/drivers.json", {
      next: { revalidate: 86400 },
    }),
    fetchJsonWithTimeout("https://api.jolpi.ca/ergast/f1/current/constructors.json", {
      next: { revalidate: 86400 },
    }),
  ]);

  const results: SportsSearchResult[] = [];
  const drivers = driversData?.MRData?.DriverTable?.Drivers || [];
  for (const d of drivers) {
    const fullName = `${d.givenName || ""} ${d.familyName || ""}`.trim();
    if (!fullName.toLowerCase().includes(q) && !(d.code || "").toLowerCase().includes(q)) {
      continue;
    }
    results.push({
      id: `f1_driver_${d.driverId}`,
      name: fullName,
      sport: "f1",
      kind: "player",
      subtitle: `F1 Driver${d.nationality ? ` · ${d.nationality}` : ""} · Race Calendar`,
      provider: "ergast",
      external_id: `driver:${d.driverId}`,
      badge: "Driver",
    });
  }

  const constructors = constructorsData?.MRData?.ConstructorTable?.Constructors || [];
  for (const c of constructors) {
    if (!(c.name || "").toLowerCase().includes(q)) continue;
    results.push({
      id: `f1_constructor_${c.constructorId}`,
      name: c.name,
      sport: "f1",
      kind: "team",
      subtitle: `F1 Constructor${c.nationality ? ` · ${c.nationality}` : ""} · Race Calendar`,
      provider: "ergast",
      external_id: `constructor:${c.constructorId}`,
      badge: "Team",
    });
  }

  return results.slice(0, 6);
}

const POPULAR_CRICKET_TEAMS = [
  "India", "India Women", "Australia", "Australia Women", "England", "England Women",
  "South Africa", "New Zealand", "Pakistan", "Sri Lanka", "West Indies", "Bangladesh",
  "Afghanistan", "Ireland", "Zimbabwe", "ICC",
  "Chennai Super Kings", "Mumbai Indians", "Royal Challengers Bengaluru",
  "Kolkata Knight Riders", "Sunrisers Hyderabad", "Rajasthan Royals",
  "Delhi Capitals", "Punjab Kings", "Gujarat Titans", "Lucknow Super Giants",
];

function searchCricketTeams(query: string): SportsSearchResult[] {
  const q = query.toLowerCase();
  const hasRapidKey = Boolean(process.env.RAPIDAPI_KEY);
  if (!hasRapidKey) return [];

  return POPULAR_CRICKET_TEAMS.filter((name) => name.toLowerCase().includes(q))
    .slice(0, 6)
    .map((name) => ({
      id: `cricbuzz_${name.toLowerCase().replace(/\s+/g, "_")}`,
      name,
      sport: "cricket",
      kind: name === "ICC" ? "league" : "team",
      subtitle: "Cricket · Cricbuzz series & fixtures",
      provider: "cricbuzz",
      external_id: name.toLowerCase().replace(/\s+/g, "-"),
      badge: name === "ICC" ? "League" : "Team",
    }));
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const query = (searchParams.get("q") || "").trim();
  const sportFilter = (searchParams.get("sport") || "all").toLowerCase().trim();

  if (query.length < 2) {
    const starter =
      sportFilter === "all"
        ? CURATED_SPORTS_CATALOG
        : CURATED_SPORTS_CATALOG.filter((item) => item.sport === sportFilter);
    return NextResponse.json({ results: starter });
  }

  const qLower = query.toLowerCase();

  // Always check curated catalog synchronously for instant matches
  const catalogMatches = CURATED_SPORTS_CATALOG.filter((item) => {
    const matchesQuery =
      item.name.toLowerCase().includes(qLower) ||
      item.subtitle.toLowerCase().includes(qLower) ||
      item.sport.toLowerCase().includes(qLower);
    const matchesSport = sportFilter === "all" || item.sport === sportFilter;
    return matchesQuery && matchesSport;
  });

  const cricketMatches =
    sportFilter === "all" || sportFilter === "cricket" ? searchCricketTeams(query) : [];

  const [espnResults, tsdbResults, f1Results] = await Promise.all([
    searchEspn(query),
    searchTheSportsDb(query),
    sportFilter === "all" || sportFilter === "f1" ? searchF1(query) : Promise.resolve([]),
  ]);

  // Combine, filter by sportFilter if set, and deduplicate by (name + sport + kind)
  const combined = [
    ...catalogMatches,
    ...cricketMatches,
    ...f1Results,
    ...espnResults,
    ...tsdbResults,
  ];

  const seen = new Set<string>();
  const results: SportsSearchResult[] = [];

  for (const item of combined) {
    if (sportFilter !== "all" && item.sport !== sportFilter) continue;
    const dedupeKey = `${item.name.toLowerCase()}|${item.sport}|${item.kind}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    results.push(item);
    if (results.length >= 20) break;
  }

  return NextResponse.json(
    { results },
    {
      headers: {
        "Cache-Control": "public, max-age=120, s-maxage=300",
      },
    }
  );
}
