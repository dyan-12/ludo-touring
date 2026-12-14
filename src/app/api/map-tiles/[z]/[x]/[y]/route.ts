import { NextResponse } from "next/server";

export const runtime = "edge";

export async function GET(
  _req: Request,
  { params }: { params: { z: string; x: string; y: string } }
) {
  const z = Number.parseInt(params.z, 10);
  const x = Number.parseInt(params.x, 10);
  const y = Number.parseInt(params.y.replace(/\.\w+$/, ""), 10);

  if (
    !Number.isInteger(z) ||
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    z < 0 ||
    z > 20 ||
    x < 0 ||
    y < 0
  ) {
    return new NextResponse("Invalid tile coordinates", { status: 400 });
  }

  const upstreamUrls = [
    `https://a.basemaps.cartocdn.com/rastertiles/voyager/${z}/${x}/${y}.png`,
    `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
  ];

  for (const url of upstreamUrls) {
    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent": "LudoTouringMap/1.0 (+https://ludo-touring.vercel.app)",
        },
      });
      if (!res.ok) continue;

      return new NextResponse(res.body, {
        status: 200,
        headers: {
          "Content-Type": res.headers.get("content-type") || "image/png",
          "Cache-Control": "public, max-age=86400, s-maxage=86400",
        },
      });
    } catch {
      // Try next tile upstream
    }
  }

  return new NextResponse("Tile unavailable", { status: 502 });
}
