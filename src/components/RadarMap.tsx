"use client";

import React, { useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Crosshair } from "lucide-react";
import { formatRelativeTime } from "@/lib/constants";
import type { ParticipantItem } from "./ParticipantsTab";

interface RadarMapProps {
  participants: ParticipantItem[];
  currentUserId: number | null;
}

const DEFAULT_CENTER: [number, number] = [-6.9175, 107.6191];

function escapeHtml(raw: string | null | undefined): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getInitials(name: string | null | undefined): string {
  const parts = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "RD";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function buildRiderIcon(participant: ParticipantItem): L.DivIcon {
  const isRoadCaptain = participant.role === "Road Captain";
  const isOnline = Boolean(participant.is_online);

  // Ring status: Hijau saat Online, Merah saat Offline
  const statusRingColor = isOnline ? "#22C55E" : "#EF4444";
  // Ring lapisan luar biru khusus Road Captain
  const outerBlueRing = isRoadCaptain
    ? "border:3px solid #3B82F6;box-shadow:0 0 14px rgba(59,130,246,0.75);"
    : "";

  const initials = escapeHtml(getInitials(participant.name));
  const innerAvatar = participant.avatar_url
    ? `<img src="${escapeHtml(
        participant.avatar_url
      )}" alt="${initials}" style="width:100%;height:100%;object-fit:cover;border-radius:9999px;display:block;" />`
    : `<span style="font-size:11px;font-weight:800;color:#FAFAFA;letter-spacing:0.03em;">${initials}</span>`;

  const sosOverlay = participant.is_sos
    ? `<span class="ludo-sos-ring" style="position:absolute;inset:-4px;border-radius:9999px;background:rgba(239,68,68,0.4);border:2px solid #EF4444;pointer-events:none;"></span>
       <span style="position:absolute;bottom:-7px;left:50%;transform:translateX(-50%);z-index:4;background:#DC2626;color:#FFF;font-size:8px;font-weight:900;padding:1px 5px;border-radius:9999px;border:1px solid #FFF;line-height:1.1;">SOS</span>`
    : "";

  const size = isRoadCaptain ? 48 : 42;
  const anchor = size / 2;

  return L.divIcon({
    className: "ludo-custom-marker",
    iconSize: [size, size],
    iconAnchor: [anchor, anchor],
    html: `
      <div style="position:relative;width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;">
        ${sosOverlay}
        <div style="position:relative;z-index:2;width:${size - 4}px;height:${
      size - 4
    }px;border-radius:9999px;padding:2px;background:#09090B;display:flex;align-items:center;justify-content:center;${outerBlueRing}">
          <div style="width:100%;height:100%;border-radius:9999px;border:3px solid ${statusRingColor};background:#18181B;overflow:hidden;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 10px rgba(0,0,0,0.6);">
            ${innerAvatar}
          </div>
        </div>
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
        icon: buildRiderIcon(p),
        zIndexOffset: p.is_sos
          ? 1000
          : p.role === "Road Captain"
          ? 700
          : isMe
          ? 500
          : 100,
      });

      const statusText = p.is_online
        ? `<span style="color:#4ADE80;font-weight:700;">● Online</span>`
        : `<span style="color:#F87171;font-weight:700;">● Offline</span>`;

      const sosBadge = p.is_sos
        ? `<div style="margin-top:6px;padding:4px 8px;border-radius:6px;background:rgba(239,68,68,0.2);border:1px solid rgba(239,68,68,0.6);color:#FCA5A5;font-weight:700;font-size:11px;">DARURAT: ${escapeHtml(
            p.sos_message || "Butuh Bantuan"
          )}</div>`
        : "";

      const popupHtml = `
        <div style="min-width:195px;font-family:system-ui,sans-serif;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <strong style="font-size:13px;color:#FAFAFA;">${escapeHtml(p.name)}${
        isMe ? " (Anda)" : ""
      }</strong>
            <span style="font-size:10px;padding:2px 6px;border-radius:6px;background:#272732;color:${
              p.role === "Road Captain" ? "#60A5FA" : "#FDBA74"
            };font-weight:700;">${escapeHtml(p.role)}</span>
          </div>
          <div style="font-size:11px;color:#A1A1AA;margin-top:3px;">${escapeHtml(
            p.motor_type
          )} • ${statusText}</div>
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
