"use client";

import React, { useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Crosshair } from "lucide-react";
import {
  ROLE_META,
  formatRelativeTime,
  type TourRole,
} from "@/lib/constants";
import type { ParticipantItem } from "./ParticipantsTab";

interface RadarMapProps {
  participants: ParticipantItem[];
  currentUserId: number | null;
}

const DEFAULT_CENTER: [number, number] = [-6.9175, 107.6191]; // Bandung fallback

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildRiderIcon(participant: ParticipantItem, isMe: boolean): L.DivIcon {
  const roleMeta = ROLE_META[participant.role as TourRole] ?? ROLE_META.Member;
  if (participant.is_sos) {
    return L.divIcon({
      className: "ludo-custom-marker",
      iconSize: [44, 44],
      iconAnchor: [22, 22],
      html: `
        <div style="position:relative;width:44px;height:44px;display:flex;align-items:center;justify-content:center;">
          <span class="ludo-sos-ring" style="position:absolute;inset:2px;border-radius:9999px;background:rgba(239,68,68,0.45);border:2px solid #EF4444;"></span>
          <span style="position:relative;z-index:2;width:32px;height:32px;border-radius:9999px;background:#DC2626;border:2px solid #FFFFFF;color:#FFFFFF;font-size:10px;font-weight:800;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 12px rgba(220,38,38,0.7);">SOS</span>
        </div>
      `,
    });
  }

  const ringColor = isMe ? "#FFFFFF" : "#18181B";
  return L.divIcon({
    className: "ludo-custom-marker",
    iconSize: [36, 36],
    iconAnchor: [18, 18],
    html: `
      <div style="width:36px;height:36px;display:flex;align-items:center;justify-content:center;">
        <span style="width:30px;height:30px;border-radius:9999px;background:${roleMeta.markerColor};border:2.5px solid ${ringColor};color:#09090B;font-size:10px;font-weight:800;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 12px rgba(0,0,0,0.55);">${escapeHtml(
      roleMeta.shortLabel
    )}</span>
      </div>
    `,
  });
}

export default function RadarMap({
  participants,
  currentUserId,
}: RadarMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const hasFittedRef = useRef<boolean>(false);

  const locatedParticipants = useMemo(
    () => participants.filter((p) => p.lat !== null && p.lng !== null),
    [participants]
  );

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: DEFAULT_CENTER,
      zoom: 13,
      zoomControl: true,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(map);

    const layerGroup = L.layerGroup().addTo(map);
    mapRef.current = map;
    markersLayerRef.current = layerGroup;

    return () => {
      map.remove();
      mapRef.current = null;
      markersLayerRef.current = null;
      hasFittedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();

    const bounds: [number, number][] = [];
    for (const p of locatedParticipants) {
      if (p.lat === null || p.lng === null) continue;
      const coords: [number, number] = [p.lat, p.lng];
      bounds.push(coords);

      const isMe = currentUserId === p.user_id;
      const marker = L.marker(coords, {
        icon: buildRiderIcon(p, isMe),
        zIndexOffset: p.is_sos ? 1000 : isMe ? 500 : 100,
      });

      const sosBadge = p.is_sos
        ? `<div style="margin-top:6px;padding:4px 8px;border-radius:6px;background:rgba(239,68,68,0.2);border:1px solid rgba(239,68,68,0.6);color:#FCA5A5;font-weight:700;font-size:11px;">DARURAT: ${escapeHtml(
            p.sos_message || "Butuh Bantuan"
          )}</div>`
        : "";

      const popupHtml = `
        <div style="min-width:190px;font-family:system-ui,sans-serif;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <strong style="font-size:13px;color:#FAFAFA;">${escapeHtml(p.name)}${
        isMe ? " (Anda)" : ""
      }</strong>
            <span style="font-size:10px;padding:2px 6px;border-radius:6px;background:#272732;color:#FDBA74;font-weight:700;">${escapeHtml(
              p.role
            )}</span>
          </div>
          <div style="font-size:11px;color:#A1A1AA;margin-top:3px;">${escapeHtml(
            p.motor_type
          )}</div>
          <div style="font-size:11px;color:#71717A;margin-top:2px;">Update: ${escapeHtml(
            formatRelativeTime(p.updated_at)
          )}</div>
          ${sosBadge}
          <a href="https://www.google.com/maps?q=${p.lat},${
        p.lng
      }" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin-top:8px;font-size:11px;color:#FB923C;font-weight:600;text-decoration:none;">Buka di Google Maps &rarr;</a>
        </div>
      `;

      marker.bindPopup(popupHtml, { className: "ludo-dark-popup" });
      marker.addTo(layer);
    }

    if (!hasFittedRef.current && bounds.length > 0) {
      if (bounds.length === 1) {
        map.setView(bounds[0], 15);
      } else {
        map.fitBounds(bounds, { padding: [48, 48], maxZoom: 15 });
      }
      hasFittedRef.current = true;
    }
  }, [locatedParticipants, currentUserId]);

  const handleFitAll = () => {
    const map = mapRef.current;
    if (!map || locatedParticipants.length === 0) return;
    const bounds: [number, number][] = locatedParticipants
      .filter((p) => p.lat !== null && p.lng !== null)
      .map((p) => [p.lat as number, p.lng as number]);
    if (bounds.length === 1) {
      map.setView(bounds[0], 15);
    } else if (bounds.length > 1) {
      map.fitBounds(bounds, { padding: [48, 48], maxZoom: 15 });
    }
  };

  return (
    <div className="relative overflow-hidden rounded-2xl border border-zinc-800 bg-obsidian-950">
      <div
        ref={containerRef}
        className="h-[360px] w-full sm:h-[440px]"
        aria-label="Peta Live Radar Rombongan"
      />

      {locatedParticipants.length > 0 && (
        <button
          type="button"
          onClick={handleFitAll}
          className="absolute right-3 top-3 z-[400] flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-obsidian-900/95 px-3 py-1.5 text-xs font-semibold text-zinc-100 shadow-lg backdrop-blur transition hover:border-orange-500/60 hover:text-orange-300"
        >
          <Crosshair className="h-3.5 w-3.5 text-orange-400" />
          Fokus Rombongan
        </button>
      )}

      {locatedParticipants.length === 0 && (
        <div className="pointer-events-none absolute inset-0 z-[350] flex items-center justify-center bg-obsidian-950/60 p-4 text-center backdrop-blur-[1px]">
          <div className="max-w-xs rounded-2xl border border-zinc-800 bg-obsidian-900/95 p-4 shadow-xl">
            <p className="text-sm font-semibold text-zinc-200">
              Menunggu Koordinat GPS Rombongan
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              Izinkan akses lokasi pada browser Anda agar posisi tampil di peta
              secara otomatis setiap 5 detik.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
