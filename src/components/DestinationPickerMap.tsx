"use client";

import React, { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { MapPin, Search } from "lucide-react";

interface DestinationPickerMapProps {
  lat: number | null;
  lng: number | null;
  onSelect: (lat: number, lng: number, suggestedLabel?: string) => void;
}

interface NominatimHit {
  display_name: string;
  lat: string;
  lon: string;
}

const DEFAULT_CENTER: [number, number] = [-6.9175, 107.6191];

export default function DestinationPickerMap({
  lat,
  lng,
  onSelect,
}: DestinationPickerMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);

  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [hits, setHits] = useState<NominatimHit[]>([]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialCenter: [number, number] =
      lat !== null && lng !== null ? [lat, lng] : DEFAULT_CENTER;

    const map = L.map(containerRef.current, {
      center: initialCenter,
      zoom: lat !== null && lng !== null ? 14 : 11,
      zoomControl: true,
      attributionControl: false,
    });

    let switchedToFallback = false;
    let errorCount = 0;

    const tileLayer = L.tileLayer(
      "https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}",
      {
        subdomains: ["0", "1", "2", "3"],
        maxZoom: 20,
      }
    ).addTo(map);

    tileLayer.on("tileerror", () => {
      if (switchedToFallback) return;
      errorCount += 1;
      if (errorCount >= 3) {
        switchedToFallback = true;
        tileLayer.setUrl("/api/map-tiles/{z}/{x}/{y}");
      }
    });

    map.on("click", (ev: L.LeafletMouseEvent) => {
      const pickedLat = Number(ev.latlng.lat.toFixed(6));
      const pickedLng = Number(ev.latlng.lng.toFixed(6));
      onSelect(pickedLat, pickedLng);
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (lat === null || lng === null) {
      if (markerRef.current) {
        markerRef.current.remove();
        markerRef.current = null;
      }
      return;
    }

    const icon = L.divIcon({
      className: "ludo-dest-pin",
      iconSize: [34, 34],
      iconAnchor: [17, 30],
      html: `<div style="display:flex;align-items:center;justify-content:center;width:34px;height:34px;border-radius:9999px;background:linear-gradient(135deg,#F97316,#DC2626);border:3px solid #FFFFFF;box-shadow:0 4px 12px rgba(0,0,0,0.65);color:#FFF;font-size:13px;font-weight:900;">★</div>`,
    });

    if (!markerRef.current) {
      markerRef.current = L.marker([lat, lng], { icon }).addTo(map);
    } else {
      markerRef.current.setLatLng([lat, lng]);
    }
    map.setView([lat, lng], Math.max(map.getZoom(), 14));
  }, [lat, lng]);

  const handleSearch = async () => {
    const q = query.trim();
    if (!q || searching) return;
    setSearching(true);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&countrycodes=id&limit=5&q=${encodeURIComponent(
          q
        )}`
      );
      if (res.ok) {
        const data = (await res.json()) as NominatimHit[];
        setHits(data);
      }
    } catch {
      setHits([]);
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="space-y-2 rounded-2xl border border-zinc-800 bg-obsidian-950 p-3">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void handleSearch();
              }
            }}
            placeholder="Cari lokasi tujuan di peta (misal: Ciater, Puncak)..."
            className="w-full rounded-xl border border-zinc-700 bg-obsidian-900 py-1.5 pl-8 pr-3 text-xs text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none"
          />
        </div>
        <button
          type="button"
          onClick={() => void handleSearch()}
          disabled={searching}
          className="rounded-xl bg-orange-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-orange-500 disabled:opacity-50"
        >
          {searching ? "..." : "Cari"}
        </button>
      </div>

      {hits.length > 0 && (
        <div className="max-h-28 space-y-1 overflow-y-auto rounded-xl border border-zinc-800 bg-obsidian-900 p-1.5">
          {hits.map((h, idx) => (
            <button
              key={`${h.lat}-${h.lon}-${idx}`}
              type="button"
              onClick={() => {
                const pickedLat = Number(Number(h.lat).toFixed(6));
                const pickedLng = Number(Number(h.lon).toFixed(6));
                const shortName = h.display_name.split(",").slice(0, 2).join(", ");
                onSelect(pickedLat, pickedLng, shortName);
                setHits([]);
              }}
              className="flex w-full items-start gap-1.5 rounded-lg px-2 py-1 text-left text-[11px] text-zinc-200 hover:bg-obsidian-800"
            >
              <MapPin className="mt-0.5 h-3 w-3 shrink-0 text-orange-400" />
              <span className="line-clamp-2">{h.display_name}</span>
            </button>
          ))}
        </div>
      )}

      <div
        ref={containerRef}
        className="h-[200px] w-full overflow-hidden rounded-xl border border-zinc-800"
      />

      <p className="text-[11px] text-zinc-400">
        {lat !== null && lng !== null ? (
          <span className="text-emerald-300">
            Titik tujuan dikunci: <strong>{lat.toFixed(5)}, {lng.toFixed(5)}</strong> (ketuk peta untuk geser)
          </span>
        ) : (
          <span>Ketuk langsung pada peta atau cari nama tempat untuk menandai titik lokasi tujuan.</span>
        )}
      </p>
    </div>
  );
}
