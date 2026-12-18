import { NextResponse } from "next/server";

export const runtime = "edge";

type CongestionLevel = "normal" | "moderate" | "heavy";

interface RouteSegmentPayload {
  level: CongestionLevel;
  coords: [number, number][];
}

interface RoadworkPoint {
  lat: number;
  lng: number;
  label: string;
}

function parseNum(raw: string | null, min: number, max: number): number | null {
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

function approxMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = (lat2 - lat1) * 111320;
  const dLng = (lng2 - lng1) * 111320 * Math.cos(((lat1 + lat2) * Math.PI) / 360);
  return Math.hypot(dLat, dLng);
}

function downsampleCoords(pts: [number, number][], maxPoints: number): [number, number][] {
  if (pts.length <= maxPoints) return pts;
  const step = Math.max(1, (pts.length - 1) / (maxPoints - 1));
  const out: [number, number][] = [];
  for (let i = 0; i < maxPoints - 1; i++) {
    out.push(pts[Math.round(i * step)]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function buildTrafficSegments(
  coords: [number, number][],
  speeds?: number[],
  distances?: number[]
): RouteSegmentPayload[] {
  if (coords.length < 2) return [];
  if (!Array.isArray(speeds) || speeds.length < coords.length - 1) {
    return [{ level: "normal", coords: downsampleCoords(coords, 180) }];
  }

  // Klasifikasi kecepatan per edge OSRM: < 12 km/j = macet parah (merah), 12-25 km/j = sedang (kuning)
  const rawRuns: Array<{ level: CongestionLevel; coords: [number, number][]; meters: number }> = [];
  for (let i = 0; i < coords.length - 1; i++) {
    const speedMps = Number(speeds[i] ?? -1);
    const speedKmh = Number.isFinite(speedMps) && speedMps >= 0 ? speedMps * 3.6 : 40;
    const edgeDist =
      Array.isArray(distances) && Number.isFinite(Number(distances[i]))
        ? Number(distances[i])
        : approxMeters(coords[i][0], coords[i][1], coords[i + 1][0], coords[i + 1][1]);

    const level: CongestionLevel =
      speedKmh < 12 ? "heavy" : speedKmh < 26 ? "moderate" : "normal";

    const last = rawRuns[rawRuns.length - 1];
    if (last && last.level === level) {
      last.coords.push(coords[i + 1]);
      last.meters += edgeDist;
    } else {
      rawRuns.push({
        level,
        coords: [coords[i], coords[i + 1]],
        meters: edgeDist,
      });
    }
  }

  // Hindari penandaan false-positive di tikungan pendek (< 45m)
  const normalizedRuns: Array<{ level: CongestionLevel; coords: [number, number][] }> = [];
  for (const run of rawRuns) {
    const effectiveLevel: CongestionLevel =
      run.level === "heavy" && run.meters < 45
        ? "normal"
        : run.level === "moderate" && run.meters < 60
        ? "normal"
        : run.level;
    const prev = normalizedRuns[normalizedRuns.length - 1];
    if (prev && prev.level === effectiveLevel) {
      prev.coords.push(...run.coords.slice(1));
    } else {
      normalizedRuns.push({ level: effectiveLevel, coords: [...run.coords] });
    }
  }

  const budgetPerSeg = Math.max(8, Math.floor(200 / Math.max(1, normalizedRuns.length)));
  return normalizedRuns.map((seg) => ({
    level: seg.level,
    coords: downsampleCoords(seg.coords, Math.max(budgetPerSeg, seg.level === "normal" ? 24 : 36)),
  }));
}

async function fetchRoadworksNearRoute(
  sampledRoute: [number, number][],
  oLat: number,
  oLng: number,
  dLat: number,
  dLng: number
): Promise<RoadworkPoint[]> {
  if (sampledRoute.length === 0) return [];
  const minLat = Math.min(oLat, dLat) - 0.015;
  const maxLat = Math.max(oLat, dLat) + 0.015;
  const minLng = Math.min(oLng, dLng) - 0.015;
  const maxLng = Math.max(oLng, dLng) + 0.015;

  // Batasi query hanya untuk rute dengan rentang geografis wajar (< 1.2 derajat)
  if (maxLat - minLat > 1.2 || maxLng - minLng > 1.2) return [];

  const bbox = `${minLat.toFixed(4)},${minLng.toFixed(4)},${maxLat.toFixed(4)},${maxLng.toFixed(4)}`;
  const query = `[out:json][timeout:2];(way["highway"="construction"](${bbox});node["highway"="construction"](${bbox});node["barrier"="work"](${bbox}););out center 25;`;

  try {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 2200);
    const res = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      signal: ac.signal,
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
        "User-Agent": "LudoTouringRoute/1.0 (+https://ludo-touring.vercel.app)",
      },
      body: `data=${encodeURIComponent(query)}`,
    });
    clearTimeout(timer);
    if (!res.ok) return [];

    const json = await res.json();
    const elements = Array.isArray(json?.elements) ? json.elements : [];
    const results: RoadworkPoint[] = [];

    for (const el of elements) {
      const pLat = Number(el?.lat ?? el?.center?.lat);
      const pLng = Number(el?.lon ?? el?.center?.lon);
      if (!Number.isFinite(pLat) || !Number.isFinite(pLng)) continue;

      const nearRoute = sampledRoute.some(
        (pt) => approxMeters(pt[0], pt[1], pLat, pLng) <= 180
      );
      if (!nearRoute) continue;

      const tooCloseExisting = results.some(
        (r) => approxMeters(r.lat, r.lng, pLat, pLng) <= 200
      );
      if (tooCloseExisting) continue;

      const name =
        typeof el?.tags?.name === "string" && el.tags.name.trim()
          ? el.tags.name.trim()
          : typeof el?.tags?.note === "string" && el.tags.note.trim()
          ? el.tags.note.trim()
          : "Perbaikan / Pekerjaan Jalan";
      results.push({ lat: Number(pLat.toFixed(6)), lng: Number(pLng.toFixed(6)), label: name });
      if (results.length >= 12) break;
    }
    return results;
  } catch {
    return [];
  }
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const oLat = parseNum(searchParams.get("oLat"), -90, 90);
  const oLng = parseNum(searchParams.get("oLng"), -180, 180);
  const dLat = parseNum(searchParams.get("dLat"), -90, 90);
  const dLng = parseNum(searchParams.get("dLng"), -180, 180);

  if (oLat === null || oLng === null || dLat === null || dLng === null) {
    return NextResponse.json(
      { error: "Koordinat rute tidak valid." },
      { status: 400 }
    );
  }

  const upstreamUrls = [
    `https://router.project-osrm.org/route/v1/driving/${oLng},${oLat};${dLng},${dLat}?overview=full&geometries=geojson&annotations=speed,distance`,
    `https://routing.openstreetmap.de/routed-car/route/v1/driving/${oLng},${oLat};${dLng},${dLat}?overview=full&geometries=geojson&annotations=speed,distance`,
  ];

  const roadworksPromise = (async () => [] as RoadworkPoint[])();
  void roadworksPromise;

  let routeResult: {
    coords: [number, number][];
    segments: RouteSegmentPayload[];
    distanceKm: number;
    durationMin: number;
  } | null = null;

  for (const url of upstreamUrls) {
    try {
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), 7000);
      const res = await fetch(url, {
        signal: ac.signal,
        headers: {
          "User-Agent": "LudoTouringRoute/1.0 (+https://ludo-touring.vercel.app)",
        },
      });
      clearTimeout(timer);
      if (!res.ok) continue;

      const json = await res.json();
      const route = json?.routes?.[0];
      const rawCoords = route?.geometry?.coordinates as
        | [number, number][]
        | undefined;
      if (!Array.isArray(rawCoords) || rawCoords.length < 2) continue;

      const fullCoords: [number, number][] = rawCoords.map((pt) => [pt[1], pt[0]]);
      const speeds = route?.legs?.[0]?.annotation?.speed as number[] | undefined;
      const distances = route?.legs?.[0]?.annotation?.distance as number[] | undefined;
      const segments = buildTrafficSegments(fullCoords, speeds, distances);
      const simplifiedCoords = downsampleCoords(fullCoords, 180);
      const distanceKm = Number((Number(route.distance ?? 0) / 1000).toFixed(1));
      const durationMin = Math.max(
        1,
        Math.round(Number(route.duration ?? 0) / 60)
      );

      routeResult = {
        coords: simplifiedCoords,
        segments,
        distanceKm,
        durationMin,
      };
      break;
    } catch {
      // Coba server routing berikutnya
    }
  }

  if (routeResult) {
    const roadworks = await fetchRoadworksNearRoute(
      routeResult.coords,
      oLat,
      oLng,
      dLat,
      dLng
    );

    return NextResponse.json(
      {
        coords: routeResult.coords,
        segments: routeResult.segments,
        roadworks,
        distanceKm: routeResult.distanceKm,
        durationMin: routeResult.durationMin,
      },
      {
        headers: {
          "Cache-Control": "public, max-age=60, s-maxage=60",
        },
      }
    );
  }

  return NextResponse.json(
    { error: "Rute jalan sementara tidak tersedia." },
    { status: 502 }
  );
}
