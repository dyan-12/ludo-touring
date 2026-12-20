import { NextResponse } from "next/server";

export const runtime = "edge";

export interface GeocodeHit {
  title: string;
  displayName: string;
  lat: number;
  lng: number;
  distanceKm: number | null;
  source: "arcgis" | "photon" | "nominatim";
}

function parseCoord(raw: string | null, min: number, max: number): number | null {
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

function approxKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = (lat2 - lat1) * 111.32;
  const dLng = (lng2 - lng1) * 111.32 * Math.cos(((lat1 + lat2) * Math.PI) / 360);
  return Number(Math.hypot(dLat, dLng).toFixed(1));
}

function relaxIndonesianAddress(raw: string): string {
  return raw
    .replace(/\b(no\.?|nomor)\s*\d+[a-zA-Z0-9\-\/]*\b/gi, " ")
    .replace(/\b(rt|rw)\s*\.?\s*\d{1,3}(\s*\/\s*\d{1,3})?\b/gi, " ")
    .replace(/\b(blok|kav\.?|kavling|lantai|lt\.?)\s*[a-zA-Z0-9\-\/]+\b/gi, " ")
    .replace(/\b(kec\.?|kecamatan)\s+/gi, " ")
    .replace(/\b(kel\.?|kelurahan|desa)\s+/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/\s*,\s*,+/g, ",")
    .trim();
}

async function queryArcGis(
  query: string,
  biasLat: number | null,
  biasLng: number | null
): Promise<GeocodeHit[]> {
  try {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 3200);
    const params = new URLSearchParams({
      SingleLine: query,
      f: "json",
      maxLocations: "6",
      countryCode: "IDN",
      outFields: "PlaceName,Place_addr,Type",
    });
    if (biasLat !== null && biasLng !== null) {
      params.set("location", `${biasLng},${biasLat}`);
    }
    const res = await fetch(
      `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?${params.toString()}`,
      { signal: ac.signal, headers: { Accept: "application/json" } }
    );
    clearTimeout(timer);
    if (!res.ok) return [];
    const json = await res.json();
    const candidates = Array.isArray(json?.candidates) ? json.candidates : [];
    const out: GeocodeHit[] = [];
    for (const c of candidates) {
      const lat = Number(c?.location?.y);
      const lng = Number(c?.location?.x);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const addr = typeof c?.address === "string" ? c.address.trim() : "";
      const placeName =
        typeof c?.attributes?.PlaceName === "string" && c.attributes.PlaceName.trim()
          ? c.attributes.PlaceName.trim()
          : addr.split(",")[0]?.trim() || query;
      const fullAddr =
        typeof c?.attributes?.Place_addr === "string" && c.attributes.Place_addr.trim()
          ? `${placeName}, ${c.attributes.Place_addr.trim()}`
          : addr || placeName;
      out.push({
        title: placeName,
        displayName: fullAddr,
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        distanceKm:
          biasLat !== null && biasLng !== null ? approxKm(biasLat, biasLng, lat, lng) : null,
        source: "arcgis",
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function queryPhoton(
  query: string,
  biasLat: number | null,
  biasLng: number | null
): Promise<GeocodeHit[]> {
  try {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 3000);
    const params = new URLSearchParams({
      q: query,
      limit: "6",
    });
    if (biasLat !== null && biasLng !== null) {
      params.set("lat", String(biasLat));
      params.set("lon", String(biasLng));
    }
    const res = await fetch(`https://photon.komoot.io/api/?${params.toString()}`, {
      signal: ac.signal,
      headers: {
        Accept: "application/json",
        "User-Agent": "LudoTouringSearch/1.0 (+https://ludo-touring.vercel.app)",
      },
    });
    clearTimeout(timer);
    if (!res.ok) return [];
    const json = await res.json();
    const features = Array.isArray(json?.features) ? json.features : [];
    const out: GeocodeHit[] = [];
    for (const f of features) {
      const coords = f?.geometry?.coordinates;
      const lng = Number(coords?.[0]);
      const lat = Number(coords?.[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      // Fokus area Indonesia (+ batas sekitar Nusantara)
      if (lat < -11.5 || lat > 6.5 || lng < 94.5 || lng > 141.5) continue;

      const p = f?.properties ?? {};
      const parts = [
        p.name,
        p.street && p.housenumber ? `${p.street} No. ${p.housenumber}` : p.street,
        p.district || p.suburb,
        p.city || p.county,
        p.state,
      ]
        .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
        .filter((val, idx, arr) => arr.indexOf(val) === idx);

      const title =
        (typeof p.name === "string" && p.name.trim()) ||
        (typeof p.street === "string" && p.street.trim()) ||
        parts[0] ||
        query;
      const displayName = parts.length > 0 ? parts.join(", ") : title;

      out.push({
        title,
        displayName,
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        distanceKm:
          biasLat !== null && biasLng !== null ? approxKm(biasLat, biasLng, lat, lng) : null,
        source: "photon",
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function queryNominatim(
  query: string,
  biasLat: number | null,
  biasLng: number | null
): Promise<GeocodeHit[]> {
  try {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 3200);
    const params = new URLSearchParams({
      format: "jsonv2",
      countrycodes: "id",
      addressdetails: "1",
      limit: "5",
      q: query,
    });
    if (biasLat !== null && biasLng !== null) {
      params.set(
        "viewbox",
        `${(biasLng - 0.55).toFixed(4)},${(biasLat + 0.55).toFixed(4)},${(
          biasLng + 0.55
        ).toFixed(4)},${(biasLat - 0.55).toFixed(4)}`
      );
    }
    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?${params.toString()}`,
      {
        signal: ac.signal,
        headers: {
          Accept: "application/json",
          "User-Agent": "LudoTouringSearch/1.0 (+https://ludo-touring.vercel.app)",
        },
      }
    );
    clearTimeout(timer);
    if (!res.ok) return [];
    const list = await res.json();
    if (!Array.isArray(list)) return [];
    const out: GeocodeHit[] = [];
    for (const item of list) {
      const lat = Number(item?.lat);
      const lng = Number(item?.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const displayName =
        typeof item?.display_name === "string" && item.display_name.trim()
          ? item.display_name.trim()
          : query;
      const title =
        (typeof item?.name === "string" && item.name.trim()) ||
        displayName.split(",")[0]?.trim() ||
        query;
      out.push({
        title,
        displayName,
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        distanceKm:
          biasLat !== null && biasLng !== null ? approxKm(biasLat, biasLng, lat, lng) : null,
        source: "nominatim",
      });
    }
    return out;
  } catch {
    return [];
  }
}

function mergeAndDedupe(hits: GeocodeHit[], biasLat: number | null, biasLng: number | null): GeocodeHit[] {
  const unique: GeocodeHit[] = [];
  for (const h of hits) {
    const duplicate = unique.some(
      (u) => approxKm(u.lat, u.lng, h.lat, h.lng) <= 0.06
    );
    if (!duplicate) {
      unique.push(h);
    }
  }
  if (biasLat !== null && biasLng !== null) {
    unique.sort((a, b) => {
      const da = a.distanceKm ?? 9999;
      const db = b.distanceKm ?? 9999;
      // Prioritaskan hasil dekat dalam radius 80 km lebih dulu
      const nearA = da <= 80 ? 0 : 1;
      const nearB = db <= 80 ? 0 : 1;
      if (nearA !== nearB) return nearA - nearB;
      return da - db;
    });
  }
  return unique.slice(0, 7);
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const rawQuery = (searchParams.get("q") ?? "").trim();
  const biasLat = parseCoord(searchParams.get("lat"), -90, 90);
  const biasLng = parseCoord(searchParams.get("lng"), -180, 180);

  if (rawQuery.length < 2) {
    return NextResponse.json({ hits: [] });
  }

  const [arcRes, photonRes, nomRes] = await Promise.all([
    queryArcGis(rawQuery, biasLat, biasLng),
    queryPhoton(rawQuery, biasLat, biasLng),
    queryNominatim(rawQuery, biasLat, biasLng),
  ]);

  let combined = mergeAndDedupe([...arcRes, ...photonRes, ...nomRes], biasLat, biasLng);

  // Fallback relaksasi alamat detail Indonesia (jika nomor rumah / RT / RW / blok terlalu spesifik)
  if (combined.length === 0) {
    const relaxed = relaxIndonesianAddress(rawQuery);
    if (relaxed.length >= 2 && relaxed.toLowerCase() !== rawQuery.toLowerCase()) {
      const [arcRelax, photonRelax, nomRelax] = await Promise.all([
        queryArcGis(relaxed, biasLat, biasLng),
        queryPhoton(relaxed, biasLat, biasLng),
        queryNominatim(relaxed, biasLat, biasLng),
      ]);
      combined = mergeAndDedupe([...arcRelax, ...photonRelax, ...nomRelax], biasLat, biasLng);
    }
  }

  return NextResponse.json(
    { hits: combined },
    {
      headers: {
        "Cache-Control": "public, max-age=120, s-maxage=120",
      },
    }
  );
}
