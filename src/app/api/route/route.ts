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

interface TrafficAlertPayload {
  level: "moderate" | "heavy";
  distanceAheadMeters: number;
  lat: number;
  lng: number;
  extraMinutes: number;
}

interface AlternativeRoutePayload {
  coords: [number, number][];
  distanceKm: number;
  durationMin: number;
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

// Jarak tegak lurus (meter) dari titik P ke segmen garis A-B untuk simplifikasi Ramer-Douglas-Peucker
function pointToSegmentMeters(
  p: [number, number],
  a: [number, number],
  b: [number, number]
): number {
  const refLatRad = (((a[0] + b[0]) * 0.5) * Math.PI) / 180;
  const scaleLng = 111320 * Math.cos(refLatRad);
  const scaleLat = 111320;

  const px = (p[1] - a[1]) * scaleLng;
  const py = (p[0] - a[0]) * scaleLat;
  const bx = (b[1] - a[1]) * scaleLng;
  const by = (b[0] - a[0]) * scaleLat;

  const lenSq = bx * bx + by * by;
  if (lenSq <= 0.0001) return Math.hypot(px, py);

  const t = Math.max(0, Math.min(1, (px * bx + py * by) / lenSq));
  const projX = bx * t;
  const projY = by * t;
  return Math.hypot(px - projX, py - projY);
}

function rdpSimplify(
  pts: [number, number][],
  toleranceMeters: number
): [number, number][] {
  if (pts.length <= 2) return pts;

  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;

  const stack: Array<[number, number]> = [[0, pts.length - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    if (end - start <= 1) continue;

    let maxDist = 0;
    let maxIdx = -1;
    for (let i = start + 1; i < end; i++) {
      const d = pointToSegmentMeters(pts[i], pts[start], pts[end]);
      if (d > maxDist) {
        maxDist = d;
        maxIdx = i;
      }
    }

    if (maxDist > toleranceMeters && maxIdx !== -1) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }

  const result: [number, number][] = [];
  for (let i = 0; i < pts.length; i++) {
    if (keep[i]) result.push(pts[i]);
  }
  return result;
}

function simplifyRouteRoadGeometry(
  pts: [number, number][],
  maxVertices = 1400
): [number, number][] {
  if (pts.length <= 2) return pts;
  let tolerance = 6.5;
  let simplified = rdpSimplify(pts, tolerance);
  while (simplified.length > maxVertices && tolerance < 32) {
    tolerance += 4;
    simplified = rdpSimplify(pts, tolerance);
  }
  return simplified;
}

function latLngToTilePixel(
  lat: number,
  lng: number,
  zoom: number
): { tx: number; ty: number; px: number; py: number } {
  const n = 2 ** zoom;
  const xFloat = ((lng + 180) / 360) * n;
  const latRad = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  const yFloat =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;

  const tx = Math.floor(xFloat);
  const ty = Math.floor(yFloat);
  const px = Math.max(0, Math.min(255, Math.floor((xFloat - tx) * 256)));
  const py = Math.max(0, Math.min(255, Math.floor((yFloat - ty) * 256)));
  return { tx, ty, px, py };
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

interface DecodedTrafficTile {
  plte: Uint8Array;
  trns: Uint8Array | null;
  pixels: Uint8Array;
}

async function fetchDecodedTrafficTile(
  tx: number,
  ty: number,
  zoom: number
): Promise<DecodedTrafficTile | null> {
  try {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 2000);
    const sub = Math.abs(tx + ty) % 4;
    const url = `https://mt${sub}.google.com/vt/lyrs=h@159000000,traffic&style=3&x=${tx}&y=${ty}&z=${zoom}`;
    const res = await fetch(url, {
      signal: ac.signal,
      headers: {
        Accept: "image/png",
        "User-Agent": "LudoTouringTraffic/1.0 (+https://ludo-touring.vercel.app)",
      },
    });
    clearTimeout(timer);
    if (!res.ok) return null;

    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length < 64) return null;

    let pos = 8;
    let width = 0;
    let height = 0;
    let bitDepth = 0;
    let colorType = 0;
    let plte: Uint8Array | null = null;
    let trns: Uint8Array | null = null;
    const idats: Uint8Array[] = [];

    while (pos + 8 <= buf.length) {
      const len =
        ((buf[pos] << 24) |
          (buf[pos + 1] << 16) |
          (buf[pos + 2] << 8) |
          buf[pos + 3]) >>>
        0;
      const type = String.fromCharCode(
        buf[pos + 4],
        buf[pos + 5],
        buf[pos + 6],
        buf[pos + 7]
      );
      if (pos + 8 + len > buf.length) break;
      const data = buf.subarray(pos + 8, pos + 8 + len);

      if (type === "IHDR" && len >= 10) {
        width = ((data[0] << 24) | (data[1] << 16) | (data[2] << 8) | data[3]) >>> 0;
        height = ((data[4] << 24) | (data[5] << 16) | (data[6] << 8) | data[7]) >>> 0;
        bitDepth = data[8];
        colorType = data[9];
      } else if (type === "PLTE") {
        plte = data;
      } else if (type === "tRNS") {
        trns = data;
      } else if (type === "IDAT") {
        idats.push(data);
      } else if (type === "IEND") {
        break;
      }
      pos += 12 + len;
    }

    if (
      width !== 256 ||
      height !== 256 ||
      bitDepth !== 8 ||
      colorType !== 3 ||
      !plte ||
      idats.length === 0
    ) {
      return null;
    }

    const totalLen = idats.reduce((s, a) => s + a.length, 0);
    const merged = new Uint8Array(totalLen);
    let offset = 0;
    for (const chunk of idats) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }

    const ds = new DecompressionStream("deflate");
    const writer = ds.writable.getWriter();
    await writer.write(merged);
    await writer.close();
    const raw = new Uint8Array(await new Response(ds.readable).arrayBuffer());
    if (raw.length < 256 * 257) return null;

    const pixels = new Uint8Array(256 * 256);
    const prevRow = new Uint8Array(256);
    const currRow = new Uint8Array(256);

    for (let y = 0; y < 256; y++) {
      const rowOffset = y * 257;
      const filterType = raw[rowOffset];
      for (let x = 0; x < 256; x++) {
        const val = raw[rowOffset + 1 + x];
        const a = x > 0 ? currRow[x - 1] : 0;
        const b = prevRow[x];
        const c = x > 0 ? prevRow[x - 1] : 0;
        let recon = val;
        if (filterType === 1) recon = (val + a) & 0xff;
        else if (filterType === 2) recon = (val + b) & 0xff;
        else if (filterType === 3) recon = (val + ((a + b) >> 1)) & 0xff;
        else if (filterType === 4) recon = (val + paethPredictor(a, b, c)) & 0xff;
        currRow[x] = recon;
        pixels[y * 256 + x] = recon;
      }
      prevRow.set(currRow);
    }

    return { plte, trns, pixels };
  } catch {
    return null;
  }
}

function classifyTilePatch(
  tile: DecodedTrafficTile,
  px: number,
  py: number
): CongestionLevel {
  let heavyHits = 0;
  let moderateHits = 0;

  const minX = Math.max(0, px - 3);
  const maxX = Math.min(255, px + 3);
  const minY = Math.max(0, py - 3);
  const maxY = Math.min(255, py + 3);

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const idx = tile.pixels[y * 256 + x];
      const alpha = tile.trns && idx < tile.trns.length ? tile.trns[idx] : 255;
      if (alpha < 120) continue;

      const pOff = idx * 3;
      if (pOff + 2 >= tile.plte.length) continue;
      const r = tile.plte[pOff];
      const g = tile.plte[pOff + 1];
      const b = tile.plte[pOff + 2];

      // Palet Merah / Merah Gelap Google Traffic (mis. #A92727, #EA4335, #F23C32)
      if (r >= 135 && r >= g * 1.75 && r >= b * 1.75) {
        heavyHits += 1;
      } else if (
        // Palet Oranye / Kuning Google Traffic (mis. #FFCF43, #DCB23A, #FF8E1F)
        r >= 190 &&
        g >= 115 &&
        g <= 235 &&
        b <= 115 &&
        r - b >= 85 &&
        g - b >= 55
      ) {
        moderateHits += 1;
      }
    }
  }

  if (heavyHits >= 2) return "heavy";
  if (moderateHits >= 2) return "moderate";
  return "normal";
}

async function sampleGoogleTrafficAlongRoute(
  roadCoords: [number, number][]
): Promise<{
  segments: RouteSegmentPayload[];
  trafficAlert: TrafficAlertPayload | null;
}> {
  if (roadCoords.length < 2) {
    return { segments: [], trafficAlert: null };
  }

  // Hitung panjang kumulatif tiap vertex rute untuk memfokuskan deteksi pada 35 km di depan
  const cumMeters = new Float64Array(roadCoords.length);
  for (let i = 1; i < roadCoords.length; i++) {
    cumMeters[i] =
      cumMeters[i - 1] +
      approxMeters(
        roadCoords[i - 1][0],
        roadCoords[i - 1][1],
        roadCoords[i][0],
        roadCoords[i][1]
      );
  }
  const totalMeters = cumMeters[roadCoords.length - 1];
  const scanLimitMeters = Math.min(totalMeters, 35000);
  const zoom = scanLimitMeters <= 9000 ? 15 : 14;

  // Pilih titik sampel setiap ~280m pada bagian depan rute (maks 36 titik sampel)
  const sampleStepMeters = Math.max(220, scanLimitMeters / 36);
  const sampleIndices: number[] = [0];
  let nextMark = sampleStepMeters;
  for (let i = 1; i < roadCoords.length && cumMeters[i] <= scanLimitMeters; i++) {
    if (cumMeters[i] >= nextMark) {
      sampleIndices.push(i);
      nextMark = cumMeters[i] + sampleStepMeters;
    }
  }

  const tileCoordsMap = new Map<string, { tx: number; ty: number }>();
  const samplePixels = sampleIndices.map((idx) => {
    const pt = roadCoords[idx];
    const tp = latLngToTilePixel(pt[0], pt[1], zoom);
    const key = `${tp.tx},${tp.ty}`;
    if (!tileCoordsMap.has(key) && tileCoordsMap.size < 6) {
      tileCoordsMap.set(key, { tx: tp.tx, ty: tp.ty });
    }
    return { idx, key, px: tp.px, py: tp.py, distMeters: cumMeters[idx] };
  });

  const tileEntries = Array.from(tileCoordsMap.entries());
  const decodedPairs = await Promise.all(
    tileEntries.map(async ([k, t]) => [
      k,
      await fetchDecodedTrafficTile(t.tx, t.ty, zoom),
    ] as const)
  );
  const tileMap = new Map<string, DecodedTrafficTile>();
  for (const [k, tile] of decodedPairs) {
    if (tile) tileMap.set(k, tile);
  }

  if (tileMap.size === 0) {
    return { segments: [], trafficAlert: null };
  }

  const sampleLevels: Array<{
    idx: number;
    level: CongestionLevel;
    distMeters: number;
  }> = samplePixels.map((sp) => {
    const tile = tileMap.get(sp.key);
    const level = tile ? classifyTilePatch(tile, sp.px, sp.py) : "normal";
    return { idx: sp.idx, level, distMeters: sp.distMeters };
  });

  // Bangun segmen macet langsung memakai koordinat `roadCoords` agar menempel 100% di lintasan jalan biru
  const segments: RouteSegmentPayload[] = [];
  let firstHeavyAlert: TrafficAlertPayload | null = null;
  let firstModerateAlert: TrafficAlertPayload | null = null;

  for (let s = 0; s < sampleLevels.length - 1; s++) {
    const curr = sampleLevels[s];
    const next = sampleLevels[s + 1];
    // Ambil level terberat jika dua titik berdekatan sama-sama macet, atau level saat ini
    const segLevel: CongestionLevel =
      curr.level === "heavy" || next.level === "heavy"
        ? "heavy"
        : curr.level === "moderate"
        ? "moderate"
        : "normal";

    if (segLevel === "normal") continue;

    const spanCoords = roadCoords.slice(curr.idx, next.idx + 1);
    if (spanCoords.length < 2) continue;

    const lastSeg = segments[segments.length - 1];
    if (
      lastSeg &&
      lastSeg.level === segLevel &&
      approxMeters(
        lastSeg.coords[lastSeg.coords.length - 1][0],
        lastSeg.coords[lastSeg.coords.length - 1][1],
        spanCoords[0][0],
        spanCoords[0][1]
      ) <= 30
    ) {
      lastSeg.coords.push(...spanCoords.slice(1));
    } else {
      segments.push({ level: segLevel, coords: [...spanCoords] });
    }

    const alertPt = spanCoords[0];
    if (segLevel === "heavy" && !firstHeavyAlert) {
      firstHeavyAlert = {
        level: "heavy",
        distanceAheadMeters: Math.round(curr.distMeters),
        lat: alertPt[0],
        lng: alertPt[1],
        extraMinutes: 5,
      };
    } else if (segLevel === "moderate" && !firstModerateAlert) {
      firstModerateAlert = {
        level: "moderate",
        distanceAheadMeters: Math.round(curr.distMeters),
        lat: alertPt[0],
        lng: alertPt[1],
        extraMinutes: 2,
      };
    }
  }

  const chosenAlert = firstHeavyAlert ?? firstModerateAlert;
  if (chosenAlert) {
    const heavySegs = segments.filter((s) => s.level === "heavy").length;
    const modSegs = segments.filter((s) => s.level === "moderate").length;
    chosenAlert.extraMinutes = Math.max(2, heavySegs * 4 + modSegs * 2);
  }

  return {
    segments,
    trafficAlert: chosenAlert,
  };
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
      results.push({
        lat: Number(pLat.toFixed(6)),
        lng: Number(pLng.toFixed(6)),
        label: name,
      });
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
  const bearing = parseNum(searchParams.get("bearing"), 0, 360);

  if (oLat === null || oLng === null || dLat === null || dLng === null) {
    return NextResponse.json(
      { error: "Koordinat rute tidak valid." },
      { status: 400 }
    );
  }

  const bearingSuffix =
    bearing !== null ? `&bearings=${Math.round(bearing) % 360},65;` : "";

  const upstreamUrls = [
    ...(bearingSuffix
      ? [
          `https://router.project-osrm.org/route/v1/driving/${oLng},${oLat};${dLng},${dLat}?overview=full&geometries=geojson&alternatives=true${bearingSuffix}`,
        ]
      : []),
    `https://router.project-osrm.org/route/v1/driving/${oLng},${oLat};${dLng},${dLat}?overview=full&geometries=geojson&alternatives=true`,
    `https://routing.openstreetmap.de/routed-car/route/v1/driving/${oLng},${oLat};${dLng},${dLat}?overview=full&geometries=geojson`,
  ];

  let routeResult: {
    coords: [number, number][];
    alternativeRoute: AlternativeRoutePayload | null;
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
      const routes = Array.isArray(json?.routes) ? json.routes : [];
      const primary = routes[0];
      const rawCoords = primary?.geometry?.coordinates as
        | [number, number][]
        | undefined;
      if (!Array.isArray(rawCoords) || rawCoords.length < 2) continue;

      const fullCoords: [number, number][] = rawCoords.map((pt) => [pt[1], pt[0]]);
      const roadCoords = simplifyRouteRoadGeometry(fullCoords, 1400);
      const distanceKm = Number((Number(primary.distance ?? 0) / 1000).toFixed(1));
      const durationMin = Math.max(
        1,
        Math.round(Number(primary.duration ?? 0) / 60)
      );

      let alternativeRoute: AlternativeRoutePayload | null = null;
      const alt = routes[1];
      const altRaw = alt?.geometry?.coordinates as [number, number][] | undefined;
      if (Array.isArray(altRaw) && altRaw.length >= 2) {
        const altFull: [number, number][] = altRaw.map((pt) => [pt[1], pt[0]]);
        alternativeRoute = {
          coords: simplifyRouteRoadGeometry(altFull, 1000),
          distanceKm: Number((Number(alt.distance ?? 0) / 1000).toFixed(1)),
          durationMin: Math.max(1, Math.round(Number(alt.duration ?? 0) / 60)),
        };
      }

      routeResult = {
        coords: roadCoords,
        alternativeRoute,
        distanceKm,
        durationMin,
      };
      break;
    } catch {
      // Coba server routing berikutnya
    }
  }

  if (routeResult) {
    const [trafficData, roadworks] = await Promise.all([
      sampleGoogleTrafficAlongRoute(routeResult.coords),
      fetchRoadworksNearRoute(routeResult.coords, oLat, oLng, dLat, dLng),
    ]);

    return NextResponse.json(
      {
        coords: routeResult.coords,
        segments: trafficData.segments,
        trafficAlert: trafficData.trafficAlert,
        alternativeRoute: routeResult.alternativeRoute,
        roadworks,
        distanceKm: routeResult.distanceKm,
        durationMin: routeResult.durationMin,
      },
      {
        headers: {
          "Cache-Control": "public, max-age=25, s-maxage=25",
        },
      }
    );
  }

  return NextResponse.json(
    { error: "Rute jalan sementara tidak tersedia." },
    { status: 502 }
  );
}
