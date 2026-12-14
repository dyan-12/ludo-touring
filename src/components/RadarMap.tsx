"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { ArrowLeft, Crosshair, Maximize2 } from "lucide-react";
import {
  ARRIVAL_RADIUS_METERS,
  calculateDistanceMeters,
  formatRelativeTime,
} from "@/lib/constants";
import type { ParticipantItem } from "./ParticipantsTab";

export interface DestinationInfo {
  name: string;
  lat: number | null;
  lng: number | null;
}

export interface RouteMetrics {
  distanceKm: number;
  durationMin: number;
}

interface RadarMapProps {
  participants: ParticipantItem[];
  currentUserId: number | null;
  destination?: DestinationInfo | null;
  isRoadCaptain?: boolean;
  pickDestinationMode?: boolean;
  onPickDestination?: (lat: number, lng: number) => void;
  onRouteInfo?: (info: RouteMetrics | null) => void;
}

const DEFAULT_CENTER: [number, number] = [-6.9175, 107.6191];
const PRIMARY_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const FALLBACK_TILE_URL =
  "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png";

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

  const statusRingColor = isOnline ? "#22C55E" : "#EF4444";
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

function buildDestinationIcon(): L.DivIcon {
  return L.divIcon({
    className: "ludo-destination-marker",
    iconSize: [38, 38],
    iconAnchor: [19, 34],
    html: `
      <div style="display:flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:9999px;background:linear-gradient(135deg,#F97316,#DC2626);border:3px solid #FFFFFF;box-shadow:0 6px 16px rgba(249,115,22,0.75);color:#FFFFFF;font-size:16px;font-weight:900;">
        ★
      </div>
    `,
  });
}

interface LeafletCanvasProps {
  participants: ParticipantItem[];
  currentUserId: number | null;
  destination: DestinationInfo | null;
  isRoadCaptain: boolean;
  pickDestinationMode: boolean;
  isFullScreen: boolean;
  onEnterFullScreen?: () => void;
  onExitFullScreen?: () => void;
  onPickDestination?: (lat: number, lng: number) => void;
  onRouteInfo?: (info: RouteMetrics | null) => void;
}

function LeafletMapCanvas({
  participants,
  currentUserId,
  destination,
  isRoadCaptain,
  pickDestinationMode,
  isFullScreen,
  onEnterFullScreen,
  onExitFullScreen,
  onPickDestination,
  onRouteInfo,
}: LeafletCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const destMarkerRef = useRef<L.Marker | null>(null);
  const riderMarkersRef = useRef<
    Map<number, { marker: L.Marker; iconSig: string }>
  >(new Map());
  const hasFittedRef = useRef<boolean>(false);
  const lastRouteKeyRef = useRef<string>("");

  const pickModeRef = useRef<boolean>(false);
  const onPickRef = useRef<((lat: number, lng: number) => void) | undefined>(
    onPickDestination
  );
  const onRouteInfoRef = useRef<((info: RouteMetrics | null) => void) | undefined>(
    onRouteInfo
  );

  pickModeRef.current = Boolean(isRoadCaptain && pickDestinationMode);
  onPickRef.current = onPickDestination;
  onRouteInfoRef.current = onRouteInfo;

  const locatedParticipants = useMemo(
    () => participants.filter((p) => p.lat !== null && p.lng !== null),
    [participants]
  );

  const hasDestinationCoords = Boolean(
    destination && destination.lat !== null && destination.lng !== null
  );

  const originCoords = useMemo(() => {
    const me = locatedParticipants.find((p) => p.user_id === currentUserId);
    if (me && me.lat !== null && me.lng !== null) {
      return { lat: me.lat, lng: me.lng };
    }
    const rc = locatedParticipants.find((p) => p.role === "Road Captain");
    if (rc && rc.lat !== null && rc.lng !== null) {
      return { lat: rc.lat, lng: rc.lng };
    }
    const first = locatedParticipants[0];
    if (first && first.lat !== null && first.lng !== null) {
      return { lat: first.lat, lng: first.lng };
    }
    return null;
  }, [locatedParticipants, currentUserId]);

  // Inisialisasi peta sekali saja — tile peta tetap stabil di layar tanpa di-redraw setiap 2 detik
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: DEFAULT_CENTER,
      zoom: 13,
      zoomControl: true,
      attributionControl: false,
      fadeAnimation: false,
    });

    let switchedToFallback = false;
    let errorCount = 0;

    const tileLayer = L.tileLayer(PRIMARY_TILE_URL, {
      maxZoom: 19,
      keepBuffer: 4,
      updateWhenIdle: false,
    }).addTo(map);

    tileLayer.on("tileerror", () => {
      if (switchedToFallback) return;
      errorCount += 1;
      if (errorCount >= 3) {
        switchedToFallback = true;
        tileLayer.setUrl(FALLBACK_TILE_URL);
      }
    });

    const routeGroup = L.layerGroup().addTo(map);
    mapRef.current = map;
    routeLayerRef.current = routeGroup;

    const raf = requestAnimationFrame(() => map.invalidateSize({ animate: false }));
    const t1 = setTimeout(() => map.invalidateSize({ animate: false }), 180);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => {
        map.invalidateSize({ animate: false });
      });
      resizeObserver.observe(containerRef.current);
    }

    map.on("click", (ev: L.LeafletMouseEvent) => {
      if (!pickModeRef.current || !onPickRef.current) return;
      const lat = Number(ev.latlng.lat.toFixed(6));
      const lng = Number(ev.latlng.lng.toFixed(6));
      onPickRef.current(lat, lng);
    });

    const markersSnapshot = riderMarkersRef.current;

    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t1);
      resizeObserver?.disconnect();
      markersSnapshot.clear();
      destMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
      routeLayerRef.current = null;
      hasFittedRef.current = false;
    };
  }, []);

  // Update posisi marker member setiap 2 detik secara mulus (setLatLng) tanpa menyentuh/menghapus tile peta
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const bounds: [number, number][] = [];

    if (hasDestinationCoords && destination?.lat != null && destination?.lng != null) {
      const destCoords: [number, number] = [destination.lat, destination.lng];
      bounds.push(destCoords);
      const destPopup = `<div style="min-width:180px;font-family:system-ui,sans-serif;">
        <div style="font-size:11px;font-weight:800;color:#FB923C;text-transform:uppercase;">Titik Tujuan Touring</div>
        <div style="font-size:13px;font-weight:700;color:#FAFAFA;margin-top:2px;">${escapeHtml(
          destination.name
        )}</div>
        <a href="https://www.google.com/maps/dir/?api=1&destination=${destination.lat},${destination.lng}&travelmode=driving" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin-top:8px;font-size:11px;color:#60A5FA;font-weight:700;text-decoration:none;">Buka Rute Google Maps &rarr;</a>
      </div>`;

      if (!destMarkerRef.current) {
        destMarkerRef.current = L.marker(destCoords, {
          icon: buildDestinationIcon(),
          zIndexOffset: 900,
        })
          .bindPopup(destPopup, { className: "ludo-dark-popup" })
          .addTo(map);
      } else {
        destMarkerRef.current.setLatLng(destCoords);
        destMarkerRef.current.setPopupContent(destPopup);
      }
    } else if (destMarkerRef.current) {
      destMarkerRef.current.remove();
      destMarkerRef.current = null;
    }

    const activeUserIds = new Set<number>();

    for (const p of locatedParticipants) {
      if (p.lat === null || p.lng === null) continue;
      activeUserIds.add(p.user_id);

      const coords: [number, number] = [p.lat, p.lng];
      bounds.push(coords);

      const isMe = currentUserId === p.user_id;
      const hasArrived =
        hasDestinationCoords &&
        destination?.lat != null &&
        destination?.lng != null &&
        calculateDistanceMeters(p.lat, p.lng, destination.lat, destination.lng) <=
          ARRIVAL_RADIUS_METERS;

      const statusText = p.is_online
        ? `<span style="color:#4ADE80;font-weight:700;">● Online</span>`
        : `<span style="color:#F87171;font-weight:700;">● Offline</span>`;

      const arrivedBadge = hasArrived
        ? `<span style="margin-left:6px;padding:1px 6px;border-radius:6px;background:rgba(16,185,129,0.2);border:1px solid rgba(16,185,129,0.5);color:#6EE7B7;font-weight:700;font-size:10px;">✓ Sudah Sampai</span>`
        : "";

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
          )} • ${statusText}${arrivedBadge}</div>
          <div style="font-size:11px;color:#71717A;margin-top:2px;">Update: ${escapeHtml(
            formatRelativeTime(p.updated_at)
          )}</div>
          ${sosBadge}
          <a href="https://www.google.com/maps?q=${p.lat},${
        p.lng
      }" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin-top:8px;font-size:11px;color:#FB923C;font-weight:600;text-decoration:none;">Buka di Google Maps &rarr;</a>
        </div>
      `;

      const iconSig = `${p.role}|${Boolean(p.is_online)}|${Boolean(p.is_sos)}|${
        p.avatar_url ?? ""
      }|${p.name}`;
      const zOffset = p.is_sos
        ? 1000
        : p.role === "Road Captain"
        ? 700
        : isMe
        ? 500
        : 100;

      const existing = riderMarkersRef.current.get(p.user_id);
      if (!existing) {
        const marker = L.marker(coords, {
          icon: buildRiderIcon(p),
          zIndexOffset: zOffset,
        })
          .bindPopup(popupHtml, { className: "ludo-dark-popup" })
          .addTo(map);
        riderMarkersRef.current.set(p.user_id, { marker, iconSig });
      } else {
        existing.marker.setLatLng(coords);
        existing.marker.setZIndexOffset(zOffset);
        if (existing.iconSig !== iconSig) {
          existing.marker.setIcon(buildRiderIcon(p));
          existing.iconSig = iconSig;
        }
        existing.marker.setPopupContent(popupHtml);
      }
    }

    for (const [uid, entry] of Array.from(riderMarkersRef.current.entries())) {
      if (!activeUserIds.has(uid)) {
        entry.marker.remove();
        riderMarkersRef.current.delete(uid);
      }
    }

    if (!hasFittedRef.current && bounds.length > 0) {
      if (bounds.length === 1) {
        map.setView(bounds[0], 15);
      } else {
        map.fitBounds(bounds, { padding: [48, 48], maxZoom: 15 });
      }
      hasFittedRef.current = true;
    }
  }, [locatedParticipants, currentUserId, hasDestinationCoords, destination]);

  // Fetch & render rute jalan terbaik (OSRM) dari posisi rider ke titik tujuan
  useEffect(() => {
    const routeLayer = routeLayerRef.current;
    if (!routeLayer) return;

    if (
      !originCoords ||
      !hasDestinationCoords ||
      destination?.lat == null ||
      destination?.lng == null
    ) {
      routeLayer.clearLayers();
      lastRouteKeyRef.current = "";
      onRouteInfoRef.current?.(null);
      return;
    }

    const oLat = Number(originCoords.lat.toFixed(4));
    const oLng = Number(originCoords.lng.toFixed(4));
    const dLat = Number(destination.lat.toFixed(6));
    const dLng = Number(destination.lng.toFixed(6));
    const key = `${oLat},${oLng}->${dLat},${dLng}`;

    if (lastRouteKeyRef.current === key) return;
    lastRouteKeyRef.current = key;

    let cancelled = false;
    const drawBestRoute = async () => {
      try {
        const url = `https://router.project-osrm.org/route/v1/driving/${originCoords.lng},${originCoords.lat};${destination.lng},${destination.lat}?overview=full&geometries=geojson`;
        const res = await fetch(url);
        if (!res.ok) throw new Error("OSRM failed");
        const json = await res.json();
        const route = json?.routes?.[0];
        const coords: [number, number][] | undefined =
          route?.geometry?.coordinates?.map((pt: [number, number]) => [
            pt[1],
            pt[0],
          ]);

        if (cancelled) return;
        routeLayer.clearLayers();

        if (coords && coords.length > 1) {
          L.polyline(coords, {
            color: "#1D4ED8",
            weight: 8,
            opacity: 0.45,
          }).addTo(routeLayer);
          L.polyline(coords, {
            color: "#38BDF8",
            weight: 4.5,
            opacity: 0.95,
          }).addTo(routeLayer);

          onRouteInfoRef.current?.({
            distanceKm: Number((Number(route.distance ?? 0) / 1000).toFixed(1)),
            durationMin: Math.max(1, Math.round(Number(route.duration ?? 0) / 60)),
          });
          return;
        }
        throw new Error("No coordinates");
      } catch {
        if (cancelled) return;
        routeLayer.clearLayers();
        L.polyline(
          [
            [originCoords.lat, originCoords.lng],
            [destination.lat as number, destination.lng as number],
          ],
          {
            color: "#FB923C",
            weight: 3.5,
            dashArray: "8, 8",
            opacity: 0.85,
          }
        ).addTo(routeLayer);
        const meters = calculateDistanceMeters(
          originCoords.lat,
          originCoords.lng,
          destination.lat as number,
          destination.lng as number
        );
        onRouteInfoRef.current?.({
          distanceKm: Number((meters / 1000).toFixed(1)),
          durationMin: Math.max(1, Math.round((meters / 1000 / 45) * 60)),
        });
      }
    };

    void drawBestRoute();
    return () => {
      cancelled = true;
    };
  }, [originCoords, hasDestinationCoords, destination]);

  const handleFitAll = () => {
    const map = mapRef.current;
    if (!map) return;
    const bounds: [number, number][] = locatedParticipants
      .filter((p) => p.lat !== null && p.lng !== null)
      .map((p) => [p.lat as number, p.lng as number]);
    if (destination?.lat != null && destination?.lng != null) {
      bounds.push([destination.lat, destination.lng]);
    }
    if (bounds.length === 1) {
      map.setView(bounds[0], 15);
    } else if (bounds.length > 1) {
      map.fitBounds(bounds, { padding: [48, 48], maxZoom: 15 });
    }
  };

  return (
    <div
      style={
        isFullScreen
          ? {
              position: "fixed",
              top: 0,
              left: 0,
              width: "100vw",
              height: "100dvh",
              zIndex: 99999,
              backgroundColor: "#1b1d24",
            }
          : undefined
      }
      className={
        isFullScreen
          ? "bg-obsidian-950"
          : `relative overflow-hidden rounded-2xl border bg-obsidian-950 ${
              isRoadCaptain && pickDestinationMode
                ? "border-orange-500 ring-2 ring-orange-500/40"
                : "border-zinc-800"
            }`
      }
    >
      <div
        ref={containerRef}
        style={
          isFullScreen
            ? { width: "100vw", height: "100dvh", backgroundColor: "#e5e7eb" }
            : { backgroundColor: "#e5e7eb" }
        }
        className={`${
          isFullScreen ? "h-full w-full" : "h-[360px] w-full sm:h-[440px]"
        } ${isRoadCaptain && pickDestinationMode ? "cursor-crosshair" : ""}`}
        aria-label="Peta Live Radar Rombongan"
      />

      {isFullScreen && onExitFullScreen && (
        <button
          type="button"
          onClick={onExitFullScreen}
          className="absolute left-3 top-4 z-[1100] inline-flex items-center gap-1.5 rounded-xl border border-orange-500/60 bg-obsidian-900/95 px-3.5 py-2 text-xs font-bold text-white shadow-xl backdrop-blur transition hover:bg-orange-600"
        >
          <ArrowLeft className="h-4 w-4 text-orange-400" />
          Kembali
        </button>
      )}

      {isRoadCaptain && pickDestinationMode && (
        <div
          className={`pointer-events-none absolute z-[1100] rounded-xl border border-orange-500/60 bg-orange-600/95 px-3 py-1.5 text-xs font-bold text-white shadow-lg ${
            isFullScreen ? "left-3 top-16" : "left-3 top-3"
          }`}
        >
          Ketuk titik lokasi tujuan akhir di peta
        </div>
      )}

      <div
        className={`absolute right-3 z-[1100] flex items-center gap-1.5 ${
          isFullScreen ? "top-4" : "top-3"
        }`}
      >
        {(locatedParticipants.length > 0 || hasDestinationCoords) && (
          <button
            type="button"
            onClick={handleFitAll}
            className="flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-obsidian-900/95 px-3 py-1.5 text-xs font-semibold text-zinc-100 shadow-lg backdrop-blur transition hover:border-orange-500/60 hover:text-orange-300"
          >
            <Crosshair className="h-3.5 w-3.5 text-orange-400" />
            Fokus Rombongan
          </button>
        )}

        {!isFullScreen && onEnterFullScreen && (
          <button
            type="button"
            onClick={onEnterFullScreen}
            className="flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-obsidian-900/95 px-3 py-1.5 text-xs font-semibold text-zinc-100 shadow-lg backdrop-blur transition hover:border-sky-500/60 hover:text-sky-300"
          >
            <Maximize2 className="h-3.5 w-3.5 text-sky-400" />
            Fokus Map
          </button>
        )}
      </div>

      {locatedParticipants.length === 0 && !hasDestinationCoords && (
        <div className="pointer-events-none absolute inset-0 z-[350] flex items-center justify-center bg-obsidian-950/60 p-4 text-center backdrop-blur-[1px]">
          <div className="max-w-xs rounded-2xl border border-zinc-800 bg-obsidian-900/95 p-4 shadow-xl">
            <p className="text-sm font-semibold text-zinc-200">
              Menunggu Koordinat GPS Rombongan
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              Izinkan akses lokasi pada aplikasi Anda agar posisi tampil di peta secara otomatis setiap 2 detik.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

export default function RadarMap({
  participants,
  currentUserId,
  destination = null,
  isRoadCaptain = false,
  pickDestinationMode = false,
  onPickDestination,
  onRouteInfo,
}: RadarMapProps) {
  const [isFullScreen, setIsFullScreen] = useState(false);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.body.style.overflow = isFullScreen ? "hidden" : "";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isFullScreen) {
        setIsFullScreen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = "";
    };
  }, [isFullScreen]);

  if (isFullScreen && typeof document !== "undefined") {
    return createPortal(
      <LeafletMapCanvas
        key="fullscreen-map"
        participants={participants}
        currentUserId={currentUserId}
        destination={destination}
        isRoadCaptain={isRoadCaptain}
        pickDestinationMode={pickDestinationMode}
        isFullScreen={true}
        onExitFullScreen={() => setIsFullScreen(false)}
        onPickDestination={onPickDestination}
        onRouteInfo={onRouteInfo}
      />,
      document.body
    );
  }

  return (
    <LeafletMapCanvas
      key="inline-map"
      participants={participants}
      currentUserId={currentUserId}
      destination={destination}
      isRoadCaptain={isRoadCaptain}
      pickDestinationMode={pickDestinationMode}
      isFullScreen={false}
      onEnterFullScreen={() => setIsFullScreen(true)}
      onPickDestination={onPickDestination}
      onRouteInfo={onRouteInfo}
    />
  );
}
