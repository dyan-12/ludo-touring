import { NextResponse } from "next/server";

export const runtime = "edge";

function parseNum(raw: string | null, min: number, max: number): number | null {
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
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
    `https://router.project-osrm.org/route/v1/driving/${oLng},${oLat};${dLng},${dLat}?overview=full&geometries=geojson`,
    `https://routing.openstreetmap.de/routed-car/route/v1/driving/${oLng},${oLat};${dLng},${dLat}?overview=full&geometries=geojson`,
  ];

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

      const coords: [number, number][] = rawCoords.map((pt) => [pt[1], pt[0]]);
      const distanceKm = Number((Number(route.distance ?? 0) / 1000).toFixed(1));
      const durationMin = Math.max(
        1,
        Math.round(Number(route.duration ?? 0) / 60)
      );

      return NextResponse.json(
        { coords, distanceKm, durationMin },
        {
          headers: {
            "Cache-Control": "public, max-age=60, s-maxage=60",
          },
        }
      );
    } catch {
      // Coba server routing berikutnya
    }
  }

  return NextResponse.json(
    { error: "Rute jalan sementara tidak tersedia." },
    { status: 502 }
  );
}
