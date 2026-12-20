"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  AlertTriangle,
  ArrowLeft,
  Compass,
  CornerDownLeft,
  Crosshair,
  ExternalLink,
  Flag,
  Layers,
  LocateFixed,
  MapPin,
  Maximize2,
  Navigation,
  Route,
  Search,
  X,
} from "lucide-react";
import {
  ARRIVAL_RADIUS_METERS,
  calculateDistanceMeters,
  formatRelativeTime,
} from "@/lib/constants";
import { normalizeWhatsAppTarget } from "@/lib/validators";
import type { ParticipantItem } from "./ParticipantsTab";

export interface DestinationInfo {
  name: string;
  lat: number | null;
  lng: number | null;
  isReturnMode?: boolean;
}

export interface TrafficAlertData {
  level: "moderate" | "heavy";
  distanceAheadMeters: number;
  lat: number;
  lng: number;
  extraMinutes: number;
}

export interface AlternativeRouteData {
  coords: [number, number][];
  distanceKm: number;
  durationMin: number;
}

export interface RouteMetrics {
  distanceKm: number;
  durationMin: number;
  heavyCount?: number;
  moderateCount?: number;
  roadworksCount?: number;
  trafficAlert?: TrafficAlertData | null;
  hasAlternative?: boolean;
}

type CongestionLevel = "normal" | "moderate" | "heavy";

interface RouteSegmentData {
  level: CongestionLevel;
  coords: [number, number][];
}

interface RoadworkPoint {
  lat: number;
  lng: number;
  label: string;
}

interface GeocodeHit {
  title: string;
  displayName: string;
  lat: number;
  lng: number;
  distanceKm: number | null;
  source?: string;
}

interface ProjectedRoutePoint {
  distanceMeters: number;
  segIndex: number;
  projLat: number;
  projLng: number;
  traveledRatio: number;
}

function projectPointOnPolyline(
  lat: number,
  lng: number,
  coords: [number, number][]
): ProjectedRoutePoint | null {
  if (coords.length < 2) return null;

  let bestDist = Infinity;
  let bestSeg = 0;
  let bestProjLat = coords[0][0];
  let bestProjLng = coords[0][1];
  let bestAlongMeters = 0;
  let totalMeters = 0;

  for (let i = 0; i < coords.length - 1; i++) {
    const aLat = coords[i][0];
    const aLng = coords[i][1];
    const bLat = coords[i + 1][0];
    const bLng = coords[i + 1][1];

    const refLatRad = (((aLat + bLat) * 0.5) * Math.PI) / 180;
    const scaleLng = 111320 * Math.cos(refLatRad);
    const scaleLat = 111320;

    const px = (lng - aLng) * scaleLng;
    const py = (lat - aLat) * scaleLat;
    const bx = (bLng - aLng) * scaleLng;
    const by = (bLat - aLat) * scaleLat;

    const segLenSq = bx * bx + by * by;
    const segLen = Math.sqrt(segLenSq);
    const t =
      segLenSq > 0.0001
        ? Math.max(0, Math.min(1, (px * bx + py * by) / segLenSq))
        : 0;
    const projX = bx * t;
    const projY = by * t;
    const dist = Math.hypot(px - projX, py - projY);

    if (dist < bestDist) {
      bestDist = dist;
      bestSeg = i;
      bestProjLat = aLat + (bLat - aLat) * t;
      bestProjLng = aLng + (bLng - aLng) * t;
      bestAlongMeters = totalMeters + segLen * t;
    }

    totalMeters += segLen;
  }

  return {
    distanceMeters: bestDist,
    segIndex: bestSeg,
    projLat: bestProjLat,
    projLng: bestProjLng,
    traveledRatio: totalMeters > 1 ? Math.min(0.99, bestAlongMeters / totalMeters) : 0,
  };
}

function sliceCoordsAhead(
  coords: [number, number][],
  fromLat: number,
  fromLng: number,
  proj: ProjectedRoutePoint
): [number, number][] {
  const ahead: [number, number][] = [[fromLat, fromLng]];
  if (calculateDistanceMeters(fromLat, fromLng, proj.projLat, proj.projLng) > 4) {
    ahead.push([proj.projLat, proj.projLng]);
  }
  const tail = coords.slice(proj.segIndex + 1);
  if (tail.length === 0) {
    ahead.push(coords[coords.length - 1]);
  } else {
    ahead.push(...tail);
  }
  return ahead;
}

function formatDistanceAheadLabel(meters: number): string {
  if (meters < 150) return "tepat di depan";
  if (meters < 1000) return `~${Math.round(meters / 50) * 50} m di depan`;
  return `~${(meters / 1000).toFixed(1)} km di depan`;
}

interface RadarMapProps {
  participants: ParticipantItem[];
  currentUserId: number | null;
  meHeadingDeg?: number | null;
  meAccuracyMeters?: number | null;
  destination?: DestinationInfo | null;
  isRoadCaptain?: boolean;
  isCompleted?: boolean;
  hasSavedDest?: boolean;
  isReturnModeActive?: boolean;
  savingDest?: boolean;
  returningHome?: boolean;
  pickDestinationMode?: boolean;
  pickModePrompt?: string;
  renderPaused?: boolean;
  onTogglePickMode?: () => void;
  onContinueHome?: () => void;
  onPickDestination?: (lat: number, lng: number) => void;
  onRouteInfo?: (info: RouteMetrics | null) => void;
}

interface RenderNode {
  key: string;
  primary: ParticipantItem;
  partner: ParticipantItem | null;
  customPartnerName: string | null;
  lat: number;
  lng: number;
  isOnline: boolean;
  isSos: boolean;
  sosMessage: string | null;
  isRoadCaptain: boolean;
  isMe: boolean;
  updatedAt: string;
  motorLabel: string;
}

const DEFAULT_CENTER: [number, number] = [-6.9175, 107.6191];
const GOOGLE_TILE_MODES = {
  standard: {
    label: "Peta",
    url: "https://mt{s}.google.com/vt/lyrs=m,traffic&x={x}&y={y}&z={z}",
    maxNativeZoom: 19,
  },
  satellite: {
    label: "Satelit",
    url: "https://mt{s}.google.com/vt/lyrs=y,traffic&x={x}&y={y}&z={z}",
    maxNativeZoom: 19,
  },
  terrain: {
    label: "Medan",
    url: "https://mt{s}.google.com/vt/lyrs=p,traffic&x={x}&y={y}&z={z}",
    maxNativeZoom: 15,
  },
} as const;
type MapStyleKey = keyof typeof GOOGLE_TILE_MODES;
const GOOGLE_TRAFFIC_OVERLAY_URL =
  "https://mt{s}.google.com/vt/lyrs=h@159000000,traffic&style=3&x={x}&y={y}&z={z}";
const FALLBACK_TILE_URL = "/api/map-tiles/{z}/{x}/{y}";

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

function buildAvatarSpan(
  name: string,
  avatarUrl: string | null | undefined,
  sizePx: number
): string {
  const initials = escapeHtml(getInitials(name));
  if (avatarUrl) {
    return `<img src="${escapeHtml(
      avatarUrl
    )}" alt="${initials}" style="width:${sizePx}px;height:${sizePx}px;object-fit:cover;border-radius:9999px;display:block;flex-shrink:0;" />`;
  }
  return `<span style="width:${sizePx}px;height:${sizePx}px;border-radius:9999px;background:#18181B;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:800;color:#FAFAFA;flex-shrink:0;">${initials}</span>`;
}

function buildNodeIcon(node: RenderNode, headingDeg: number | null = null): L.DivIcon {
  const { primary, partner, customPartnerName, isOnline, isSos, isRoadCaptain, isMe } =
    node;
  const statusRingColor = isOnline ? "#22C55E" : "#EF4444";
  const outerBlueRing = isRoadCaptain
    ? "border:3px solid #3B82F6;"
    : isMe
    ? "border:2px solid #38BDF8;"
    : "";
  const meHeadingCone =
    isMe && headingDeg !== null
      ? `<span style="position:absolute;inset:-14px;transform:rotate(${headingDeg}deg);pointer-events:none;display:flex;align-items:flex-start;justify-content:center;">
          <span style="width:0;height:0;border-left:7px solid transparent;border-right:7px solid transparent;border-bottom:13px solid #38BDF8;"></span>
        </span>`
      : "";
  const meHalo = isMe
    ? `<span style="position:absolute;inset:-7px;border-radius:9999px;background:rgba(56,189,248,0.18);border:1.5px solid rgba(56,189,248,0.45);pointer-events:none;"></span>${meHeadingCone}`
    : "";

  const sosOverlay = isSos
    ? `<span class="ludo-sos-ring" style="position:absolute;inset:-4px;border-radius:9999px;background:rgba(239,68,68,0.4);border:2px solid #EF4444;pointer-events:none;"></span>
       <span style="position:absolute;top:-8px;left:50%;transform:translateX(-50%);z-index:5;background:#DC2626;color:#FFF;font-size:8px;font-weight:900;padding:1px 5px;border-radius:9999px;border:1px solid #FFF;line-height:1.1;">SOS</span>`
    : "";

  if (partner || customPartnerName) {
    const avatarA = buildAvatarSpan(primary.name, primary.avatar_url, 30);
    const avatarB = partner
      ? buildAvatarSpan(partner.name, partner.avatar_url, 30)
      : buildAvatarSpan(customPartnerName!, null, 30);

    return L.divIcon({
      className: "ludo-tandem-marker",
      iconSize: [70, 42],
      iconAnchor: [35, 21],
      html: `
        <div style="position:relative;display:inline-flex;align-items:center;justify-content:center;border-radius:9999px;padding:2px;background:#09090B;${outerBlueRing}">
          ${meHalo}
          ${sosOverlay}
          <div style="display:flex;align-items:center;gap:2px;border-radius:9999px;border:3px solid ${statusRingColor};background:#18181B;padding:2px;">
            ${avatarA}
            <span style="margin-left:-8px;border-radius:9999px;border:1.5px solid #09090B;display:inline-flex;">${avatarB}</span>
          </div>
        </div>
      `,
    });
  }

  const size = isRoadCaptain ? 48 : 42;
  const anchor = size / 2;
  const innerAvatar = buildAvatarSpan(primary.name, primary.avatar_url, size - 14);

  return L.divIcon({
    className: "ludo-custom-marker",
    iconSize: [size, size],
    iconAnchor: [anchor, anchor],
    html: `
      <div style="position:relative;width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;">
        ${meHalo}
        ${sosOverlay}
        <div style="position:relative;z-index:2;width:${size - 4}px;height:${
      size - 4
    }px;border-radius:9999px;padding:2px;background:#09090B;display:flex;align-items:center;justify-content:center;${outerBlueRing}">
          <div style="width:100%;height:100%;border-radius:9999px;border:3px solid ${statusRingColor};background:#18181B;overflow:hidden;display:flex;align-items:center;justify-content:center;">
            ${innerAvatar}
          </div>
        </div>
      </div>
    `,
  });
}

function buildDestinationIcon(isReturnMode = false): L.DivIcon {
  const bg = isReturnMode
    ? "linear-gradient(135deg,#10B981,#0284C7)"
    : "linear-gradient(135deg,#F97316,#DC2626)";
  const symbol = isReturnMode ? "⌂" : "★";

  return L.divIcon({
    className: "ludo-destination-marker",
    iconSize: [38, 38],
    iconAnchor: [19, 34],
    html: `
      <div style="display:flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:9999px;background:${bg};border:3px solid #FFFFFF;color:#FFFFFF;font-size:${
        isReturnMode ? "18px" : "16px"
      };font-weight:900;">
        ${symbol}
      </div>
    `,
  });
}

function buildRoadworkIcon(): L.DivIcon {
  return L.divIcon({
    className: "ludo-roadwork-marker",
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    html: `<div style="display:flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:8px;background:#F59E0B;border:2px solid #09090B;color:#09090B;font-size:14px;font-weight:900;">🚧</div>`,
  });
}

function computeBearingDeg(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dLambda = toRad(lng2 - lng1);
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

function buildRouteArrowIcon(angleDeg: number, color: string): L.DivIcon {
  return L.divIcon({
    className: "ludo-route-arrow",
    iconSize: [20, 20],
    iconAnchor: [10, 10],
    html: `<div style="width:20px;height:20px;display:flex;align-items:center;justify-content:center;transform:rotate(${angleDeg.toFixed(
      1
    )}deg);">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="${color}" stroke="#09090B" stroke-width="2">
        <polygon points="12,2 21,20 12,15 3,20" />
      </svg>
    </div>`,
  });
}

interface LeafletCanvasProps {
  participants: ParticipantItem[];
  currentUserId: number | null;
  meHeadingDeg: number | null;
  meAccuracyMeters: number | null;
  destination: DestinationInfo | null;
  isRoadCaptain: boolean;
  isCompleted: boolean;
  hasSavedDest: boolean;
  isReturnModeActive: boolean;
  savingDest: boolean;
  returningHome: boolean;
  pickDestinationMode: boolean;
  pickModePrompt?: string;
  renderPaused: boolean;
  isFullScreen: boolean;
  onEnterFullScreen?: () => void;
  onExitFullScreen?: () => void;
  onTogglePickMode?: () => void;
  onContinueHome?: () => void;
  onPickDestination?: (lat: number, lng: number) => void;
  onRouteInfo?: (info: RouteMetrics | null) => void;
}

function LeafletMapCanvas({
  participants,
  currentUserId,
  meHeadingDeg,
  meAccuracyMeters,
  destination,
  isRoadCaptain,
  isCompleted,
  hasSavedDest,
  isReturnModeActive,
  savingDest,
  returningHome,
  pickDestinationMode,
  pickModePrompt,
  renderPaused,
  isFullScreen,
  onEnterFullScreen,
  onExitFullScreen,
  onTogglePickMode,
  onContinueHome,
  onPickDestination,
  onRouteInfo,
}: LeafletCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const trafficLayerRef = useRef<L.TileLayer | null>(null);
  const fallbackTileRef = useRef<boolean>(false);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const routeRendererRef = useRef<L.Canvas | null>(null);
  const destMarkerRef = useRef<L.Marker | null>(null);
  const searchMarkerRef = useRef<L.Marker | null>(null);
  const meAccuracyCircleRef = useRef<L.Circle | null>(null);
  const riderMarkersRef = useRef<
    Map<
      string,
      {
        marker: L.Marker;
        iconSig: string;
        popupSig: string;
        animRaf: number | null;
        targetLat: number;
        targetLng: number;
      }
    >
  >(new Map());
  const hasFittedRef = useRef<boolean>(false);
  const hasCenteredOnMeRef = useRef<boolean>(false);
  const lastPanAtRef = useRef<number>(0);
  const [mapStyle, setMapStyle] = useState<MapStyleKey>("standard");
  const [followMe, setFollowMe] = useState<boolean>(true);
  const [localRouteInfo, setLocalRouteInfo] = useState<RouteMetrics | null>(null);
  const [activeTrafficAlert, setActiveTrafficAlert] = useState<TrafficAlertData | null>(null);
  const [activeRoadworks, setActiveRoadworks] = useState<RoadworkPoint[]>([]);
  const [alternativeRoute, setAlternativeRoute] = useState<AlternativeRouteData | null>(null);
  const [useAlternativeRoute, setUseAlternativeRoute] = useState<boolean>(false);
  const [dismissedAlertKey, setDismissedAlertKey] = useState<string>("");
  const [trafficRefreshTick, setTrafficRefreshTick] = useState<number>(0);
  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [searchingPlace, setSearchingPlace] = useState<boolean>(false);
  const [searchHits, setSearchHits] = useState<GeocodeHit[]>([]);
  const [searchNoResult, setSearchNoResult] = useState<boolean>(false);
  const followMeRef = useRef<boolean>(true);
  followMeRef.current = followMe;
  const meHeadingRef = useRef<number | null>(meHeadingDeg);
  meHeadingRef.current = meHeadingDeg;

  // State rute aktif untuk mengikuti jalan terbaik & rerouting cepat saat keluar jalur biru
  const drawnRouteKeyRef = useRef<string>("");
  const drawnRouteOriginRef = useRef<{ lat: number; lng: number } | null>(null);
  const fetchingRouteKeyRef = useRef<string>("");
  const lastRerouteAttemptAtRef = useRef<number>(0);
  const lastRouteTargetRef = useRef<string>("");
  const activeRouteRef = useRef<{
    target: string;
    coords: [number, number][];
    segments: RouteSegmentData[];
    roadworks: RoadworkPoint[];
    trafficAlert: TrafficAlertData | null;
    alternativeRoute: AlternativeRouteData | null;
    distanceKm: number;
    durationMin: number;
    fetchedAt: number;
  } | null>(null);
  const routeCacheRef = useRef<
    Map<
      string,
      {
        coords: [number, number][];
        segments: RouteSegmentData[];
        roadworks: RoadworkPoint[];
        trafficAlert: TrafficAlertData | null;
        alternativeRoute: AlternativeRouteData | null;
        distanceKm: number;
        durationMin: number;
        fetchedAt: number;
      }
    >
  >(new Map());
  const lastValidOriginRef = useRef<{ lat: number; lng: number } | null>(null);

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

  // Gabungkan pasangan boncengan member terdaftar menjadi 1 node gabungan di peta
  const renderNodes: RenderNode[] = useMemo(() => {
    const byUserId = new Map<number, ParticipantItem>();
    for (const p of participants) {
      byUserId.set(p.user_id, p);
    }

    const consumedUserIds = new Set<number>();
    const nodes: RenderNode[] = [];

    for (const p of participants) {
      if (consumedUserIds.has(p.user_id)) continue;

      if (p.tandem_mode === "member" && p.tandem_user_id) {
        const partner = byUserId.get(p.tandem_user_id) ?? null;
        if (partner && partner.user_id !== p.user_id) {
          consumedUserIds.add(p.user_id);
          consumedUserIds.add(partner.user_id);

          const lat = p.lat ?? partner.lat;
          const lng = p.lng ?? partner.lng;
          if (lat === null || lng === null) continue;

          const minId = Math.min(p.user_id, partner.user_id);
          const maxId = Math.max(p.user_id, partner.user_id);
          const motorLabel =
            p.tandem_motor ||
            partner.tandem_motor ||
            (p.plate_number
              ? `${p.motor_type} Plat ${p.plate_number}`
              : p.motor_type);

          nodes.push({
            key: `tandem-${minId}-${maxId}`,
            primary: p,
            partner,
            customPartnerName: null,
            lat,
            lng,
            isOnline: Boolean(p.is_online || partner.is_online),
            isSos: Boolean(p.is_sos || partner.is_sos),
            sosMessage: p.is_sos ? p.sos_message : partner.sos_message,
            isRoadCaptain:
              p.role === "Road Captain" || partner.role === "Road Captain",
            isMe:
              currentUserId === p.user_id || currentUserId === partner.user_id,
            updatedAt: p.is_online ? p.updated_at : partner.updated_at,
            motorLabel,
          });
          continue;
        }
      }

      if (p.lat === null || p.lng === null) continue;
      consumedUserIds.add(p.user_id);
      const motorLabel =
        p.tandem_motor ||
        (p.plate_number ? `${p.motor_type} Plat ${p.plate_number}` : p.motor_type);

      nodes.push({
        key: `user-${p.user_id}`,
        primary: p,
        partner: null,
        customPartnerName:
          p.tandem_mode === "member" || p.tandem_mode === "custom"
            ? p.tandem_name ?? null
            : null,
        lat: p.lat,
        lng: p.lng,
        isOnline: Boolean(p.is_online),
        isSos: Boolean(p.is_sos),
        sosMessage: p.sos_message,
        isRoadCaptain: p.role === "Road Captain",
        isMe: currentUserId === p.user_id,
        updatedAt: p.updated_at,
        motorLabel,
      });
    }

    return nodes;
  }, [participants, currentUserId]);

  const hasDestinationCoords = Boolean(
    destination && destination.lat !== null && destination.lng !== null
  );

  const rawOrigin = useMemo(() => {
    const meNode = renderNodes.find((n) => n.isMe);
    if (meNode) return { lat: meNode.lat, lng: meNode.lng };
    const rcNode = renderNodes.find((n) => n.isRoadCaptain);
    if (rcNode) return { lat: rcNode.lat, lng: rcNode.lng };
    const first = renderNodes[0];
    if (first) return { lat: first.lat, lng: first.lng };
    return null;
  }, [renderNodes]);

  if (rawOrigin) {
    lastValidOriginRef.current = rawOrigin;
  }
  const effectiveOrigin = rawOrigin ?? lastValidOriginRef.current;
  const originLat = effectiveOrigin?.lat ?? null;
  const originLng = effectiveOrigin?.lng ?? null;
  const destLat = destination?.lat ?? null;
  const destLng = destination?.lng ?? null;
  const isReturnMode = Boolean(destination?.isReturnMode);
  const prevReturnModeRef = useRef<boolean>(isReturnMode);
  if (prevReturnModeRef.current !== isReturnMode) {
    hasFittedRef.current = false;
    prevReturnModeRef.current = isReturnMode;
  }

  useEffect(() => {
    if (isRoadCaptain && pickDestinationMode) {
      setFollowMe(false);
    }
  }, [isRoadCaptain, pickDestinationMode]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: DEFAULT_CENTER,
      zoom: 13,
      zoomControl: true,
      attributionControl: false,
      fadeAnimation: false,
      zoomAnimation: true,
      zoomAnimationThreshold: 4,
      markerZoomAnimation: true,
      zoomSnap: 0.5,
      zoomDelta: 0.5,
      wheelDebounceTime: 40,
      wheelPxPerZoomLevel: 60,
    });

    let switchedToFallback = false;
    let errorCount = 0;

    // Pastikan updateWhenIdle false & updateWhenZooming false agar zoom in/out responsif tanpa patah-patah
    const tileLayer = L.tileLayer(GOOGLE_TILE_MODES.standard.url, {
      subdomains: ["0", "1", "2", "3"],
      maxZoom: 20,
      maxNativeZoom: GOOGLE_TILE_MODES.standard.maxNativeZoom,
      keepBuffer: 2,
      updateWhenIdle: false,
      updateWhenZooming: false,
    }).addTo(map);
    tileLayerRef.current = tileLayer;

    // Pane terpisah untuk Google Traffic real-time agar bisa refresh berkala tanpa memflash peta dasar
    const trafficPane = map.createPane("trafficPane");
    trafficPane.style.zIndex = "250";
    trafficPane.style.pointerEvents = "none";
    const trafficLayer = L.tileLayer(GOOGLE_TRAFFIC_OVERLAY_URL, {
      pane: "trafficPane",
      subdomains: ["0", "1", "2", "3"],
      maxZoom: 20,
      maxNativeZoom: 18,
      opacity: 0.92,
      keepBuffer: 1,
      updateWhenIdle: false,
      updateWhenZooming: false,
    }).addTo(map);
    trafficLayerRef.current = trafficLayer;

    tileLayer.on("tileerror", () => {
      if (switchedToFallback) return;
      errorCount += 1;
      if (errorCount >= 3) {
        switchedToFallback = true;
        fallbackTileRef.current = true;
        tileLayer.options.maxNativeZoom = 18;
        tileLayer.setUrl(FALLBACK_TILE_URL);
        tileLayer.redraw();
      }
    });

    map.on("dragstart", () => {
      if (followMeRef.current) {
        setFollowMe(false);
      }
    });

    // Renderer Canvas khusus rute dengan padding ekstra besar (1.5x viewport) agar garis biru tidak terpotong/hilang saat peta mengikuti perjalanan
    const routeRenderer = L.canvas({ padding: 1.5 });
    const routeGroup = L.layerGroup().addTo(map);
    mapRef.current = map;
    routeLayerRef.current = routeGroup;
    routeRendererRef.current = routeRenderer;

    let lastW = containerRef.current.clientWidth;
    let lastH = containerRef.current.clientHeight;
    const raf = requestAnimationFrame(() => map.invalidateSize({ animate: false }));
    const t1 = setTimeout(() => map.invalidateSize({ animate: false }), 180);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect;
        const w = Math.round(rect?.width ?? containerRef.current?.clientWidth ?? 0);
        const h = Math.round(rect?.height ?? containerRef.current?.clientHeight ?? 0);
        if (w > 0 && h > 0 && (w !== lastW || h !== lastH)) {
          lastW = w;
          lastH = h;
          map.invalidateSize({ animate: false });
          tileLayerRef.current?.redraw();
        }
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
      markersSnapshot.forEach((entry) => {
        if (entry.animRaf !== null) {
          cancelAnimationFrame(entry.animRaf);
        }
      });
      markersSnapshot.clear();
      if (meAccuracyCircleRef.current) {
        meAccuracyCircleRef.current.remove();
        meAccuracyCircleRef.current = null;
      }
      if (searchMarkerRef.current) {
        searchMarkerRef.current.remove();
        searchMarkerRef.current = null;
      }
      destMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      trafficLayerRef.current = null;
      routeLayerRef.current = null;
      routeRendererRef.current = null;
      hasFittedRef.current = false;
      hasCenteredOnMeRef.current = false;
    };
  }, []);

  // Segarkan data macet Google Maps & rute secara berkala tiap 60 detik saat peta aktif
  useEffect(() => {
    if (renderPaused || !hasDestinationCoords) return;
    const timer = window.setInterval(() => {
      setTrafficRefreshTick((t) => t + 1);
      const tLayer = trafficLayerRef.current;
      if (tLayer && !fallbackTileRef.current) {
        const epoch = Math.floor(Date.now() / 60000);
        tLayer.setUrl(`${GOOGLE_TRAFFIC_OVERLAY_URL}&_t=${epoch}`);
      }
    }, 60000);
    return () => window.clearInterval(timer);
  }, [renderPaused, hasDestinationCoords]);

  useEffect(() => {
    const layer = tileLayerRef.current;
    if (!layer || fallbackTileRef.current) return;
    layer.options.maxNativeZoom = GOOGLE_TILE_MODES[mapStyle].maxNativeZoom;
    layer.setUrl(GOOGLE_TILE_MODES[mapStyle].url);
    layer.redraw();
  }, [mapStyle]);

  // Update marker member/boncengan secara mulus, dan pause rendering saat app tidak resumed/visible
  useEffect(() => {
    const map = mapRef.current;
    if (!map || renderPaused) return;

    const bounds: [number, number][] = [];

    if (hasDestinationCoords && destLat !== null && destLng !== null) {
      const destCoords: [number, number] = [destLat, destLng];
      bounds.push(destCoords);
      const destHeading = isReturnMode
        ? "Titik Kumpul Pertama (Arah Pulang)"
        : "Titik Tujuan Touring";
      const destHeadingColor = isReturnMode ? "#34D399" : "#FB923C";
      const destPopup = `<div style="min-width:180px;font-family:system-ui,sans-serif;">
        <div style="font-size:11px;font-weight:800;color:${destHeadingColor};text-transform:uppercase;">${destHeading}</div>
        <div style="font-size:13px;font-weight:700;color:#FAFAFA;margin-top:2px;">${escapeHtml(
          destination?.name
        )}</div>
        <a href="https://www.google.com/maps/dir/?api=1&destination=${destLat},${destLng}&travelmode=driving" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin-top:8px;font-size:11px;color:#60A5FA;font-weight:700;text-decoration:none;">Buka Rute Google Maps &rarr;</a>
      </div>`;

      if (!destMarkerRef.current) {
        destMarkerRef.current = L.marker(destCoords, {
          icon: buildDestinationIcon(isReturnMode),
          zIndexOffset: 900,
        })
          .bindPopup(destPopup, { className: "ludo-dark-popup" })
          .addTo(map);
      } else {
        destMarkerRef.current.setLatLng(destCoords);
        destMarkerRef.current.setIcon(buildDestinationIcon(isReturnMode));
        destMarkerRef.current.setPopupContent(destPopup);
      }
    } else if (destMarkerRef.current) {
      destMarkerRef.current.remove();
      destMarkerRef.current = null;
    }

    const activeKeys = new Set<string>();

    for (const node of renderNodes) {
      activeKeys.add(node.key);
      const coords: [number, number] = [node.lat, node.lng];
      bounds.push(coords);

      const hasArrived =
        hasDestinationCoords &&
        destLat !== null &&
        destLng !== null &&
        calculateDistanceMeters(node.lat, node.lng, destLat, destLng) <=
          ARRIVAL_RADIUS_METERS;

      const statusText = node.isOnline
        ? `<span style="color:#4ADE80;font-weight:700;">● Online</span>`
        : `<span style="color:#F87171;font-weight:700;">● Offline</span>`;

      const arrivedBadge = hasArrived
        ? `<span style="margin-left:6px;padding:1px 6px;border-radius:6px;background:rgba(16,185,129,0.2);border:1px solid rgba(16,185,129,0.5);color:#6EE7B7;font-weight:700;font-size:10px;">✓ Sudah Sampai</span>`
        : "";

      const sosBadge = node.isSos
        ? `<div style="margin-top:6px;padding:4px 8px;border-radius:6px;background:rgba(239,68,68,0.2);border:1px solid rgba(239,68,68,0.6);color:#FCA5A5;font-weight:700;font-size:11px;">DARURAT: ${escapeHtml(
            node.sosMessage || "Butuh Bantuan"
          )}</div>`
        : "";

      const titleHtml = node.partner
        ? `${escapeHtml(node.primary.name)} &amp; ${escapeHtml(node.partner.name)}`
        : `${escapeHtml(node.primary.name)}${node.isMe ? " (Anda)" : ""}`;

      const tandemBanner =
        node.partner || node.customPartnerName
          ? `<div style="margin-top:4px;padding:4px 7px;border-radius:6px;background:rgba(56,189,248,0.14);border:1px solid rgba(56,189,248,0.35);color:#BAE6FD;font-size:11px;font-weight:600;">
              ${escapeHtml(node.primary.name)} boncengan dengan ${escapeHtml(
              node.partner ? node.partner.name : node.customPartnerName
            )}
            </div>`
          : `<div style="margin-top:4px;padding:4px 7px;border-radius:6px;background:rgba(39,39,42,0.85);border:1px solid rgba(82,82,91,0.6);color:#D4D4D8;font-size:11px;font-weight:600;">
              Sendiri
            </div>`;

      const waTarget = normalizeWhatsAppTarget(node.primary.phone ?? "");
      const waLinkHtml = waTarget
        ? `<a href="https://wa.me/${waTarget}" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin-top:8px;margin-right:10px;font-size:11px;color:#4ADE80;font-weight:600;text-decoration:none;">Chat WA (${escapeHtml(
            node.primary.phone
          )})</a>`
        : "";

      const popupHtml = `
        <div style="min-width:205px;font-family:system-ui,sans-serif;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <strong style="font-size:13px;color:#FAFAFA;">${titleHtml}</strong>
            <span style="font-size:10px;padding:2px 6px;border-radius:6px;background:#272732;color:${
              node.isRoadCaptain ? "#60A5FA" : "#FDBA74"
            };font-weight:700;">${escapeHtml(
        node.isRoadCaptain ? "Road Captain" : node.primary.role
      )}</span>
          </div>
          ${tandemBanner}
          <div style="font-size:11px;color:#A1A1AA;margin-top:4px;">Motor ${escapeHtml(
            node.motorLabel
          )} • ${statusText}${arrivedBadge}</div>
          <div style="font-size:11px;color:#71717A;margin-top:2px;">Update: ${escapeHtml(
            formatRelativeTime(node.updatedAt)
          )}</div>
          ${sosBadge}
          <div style="display:flex;flex-wrap:wrap;align-items:center;">
            ${waLinkHtml}
            <a href="https://www.google.com/maps?q=${node.lat},${
        node.lng
      }" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin-top:8px;font-size:11px;color:#FB923C;font-weight:600;text-decoration:none;">Buka di Google Maps &rarr;</a>
          </div>
        </div>
      `;

      const quantizedHeading =
        node.isMe && typeof meHeadingDeg === "number" && Number.isFinite(meHeadingDeg)
          ? Math.round(meHeadingDeg / 12) * 12
          : null;
      const partnerPart = node.partner
        ? `|${node.partner.name}|${node.partner.avatar_url ?? ""}`
        : `|${node.customPartnerName ?? ""}`;
      const iconSig = `${node.isRoadCaptain}|${node.isMe}|${node.isOnline}|${node.isSos}|${
        quantizedHeading ?? ""
      }|${node.primary.avatar_url ?? ""}|${node.primary.name}${partnerPart}|${node.motorLabel}`;
      const zOffset = node.isSos
        ? 1000
        : node.isRoadCaptain
        ? 700
        : node.isMe
        ? 500
        : 100;

      const existing = riderMarkersRef.current.get(node.key);
      if (!existing) {
        const marker = L.marker(coords, {
          icon: buildNodeIcon(node, quantizedHeading),
          zIndexOffset: zOffset,
        })
          .bindPopup(popupHtml, { className: "ludo-dark-popup" })
          .addTo(map);
        riderMarkersRef.current.set(node.key, {
          marker,
          iconSig,
          popupSig: popupHtml,
          animRaf: null,
          targetLat: coords[0],
          targetLng: coords[1],
        });
      } else {
        if (existing.targetLat !== coords[0] || existing.targetLng !== coords[1]) {
          existing.targetLat = coords[0];
          existing.targetLng = coords[1];
          const from = existing.marker.getLatLng();
          const distM = calculateDistanceMeters(from.lat, from.lng, coords[0], coords[1]);
          if (existing.animRaf !== null) {
            cancelAnimationFrame(existing.animRaf);
            existing.animRaf = null;
          }
          if (distM >= 0.5 && distM <= 600) {
            const startLat = from.lat;
            const startLng = from.lng;
            const startTs = performance.now();
            const durationMs = 450;
            const step = (now: number) => {
              const t = Math.min(1, (now - startTs) / durationMs);
              const ease = 1 - (1 - t) * (1 - t);
              const curLat = startLat + (coords[0] - startLat) * ease;
              const curLng = startLng + (coords[1] - startLng) * ease;
              existing.marker.setLatLng([curLat, curLng]);
              if (node.isMe && meAccuracyCircleRef.current) {
                meAccuracyCircleRef.current.setLatLng([curLat, curLng]);
              }
              if (t < 1) {
                existing.animRaf = requestAnimationFrame(step);
              } else {
                existing.animRaf = null;
              }
            };
            existing.animRaf = requestAnimationFrame(step);
          } else {
            existing.marker.setLatLng(coords);
          }
        }
        existing.marker.setZIndexOffset(zOffset);
        if (existing.iconSig !== iconSig) {
          existing.marker.setIcon(buildNodeIcon(node, quantizedHeading));
          existing.iconSig = iconSig;
        }
        if (existing.popupSig !== popupHtml) {
          existing.marker.setPopupContent(popupHtml);
          existing.popupSig = popupHtml;
        }
      }
    }

    for (const [key, entry] of Array.from(riderMarkersRef.current.entries())) {
      if (!activeKeys.has(key)) {
        if (entry.animRaf !== null) {
          cancelAnimationFrame(entry.animRaf);
        }
        entry.marker.remove();
        riderMarkersRef.current.delete(key);
      }
    }

    const meNodeCurrent = renderNodes.find((n) => n.isMe);
    if (
      meNodeCurrent &&
      typeof meAccuracyMeters === "number" &&
      Number.isFinite(meAccuracyMeters) &&
      meAccuracyMeters > 0 &&
      meAccuracyMeters <= 120
    ) {
      const clampedRadius = Math.max(8, meAccuracyMeters);
      if (!meAccuracyCircleRef.current) {
        meAccuracyCircleRef.current = L.circle([meNodeCurrent.lat, meNodeCurrent.lng], {
          radius: clampedRadius,
          color: "#38BDF8",
          weight: 1,
          opacity: 0.45,
          fillColor: "#38BDF8",
          fillOpacity: 0.1,
          interactive: false,
        }).addTo(map);
      } else {
        meAccuracyCircleRef.current.setLatLng([meNodeCurrent.lat, meNodeCurrent.lng]);
        meAccuracyCircleRef.current.setRadius(clampedRadius);
      }
    } else if (meAccuracyCircleRef.current) {
      meAccuracyCircleRef.current.remove();
      meAccuracyCircleRef.current = null;
    }

    if (!hasFittedRef.current && bounds.length > 0) {
      if (meNodeCurrent) {
        map.setView([meNodeCurrent.lat, meNodeCurrent.lng], 16);
        hasCenteredOnMeRef.current = true;
      } else if (bounds.length === 1) {
        map.setView(bounds[0], 15);
      } else {
        map.fitBounds(bounds, { padding: [48, 48], maxZoom: 15 });
      }
      hasFittedRef.current = true;
    } else if (!hasCenteredOnMeRef.current && meNodeCurrent) {
      map.setView([meNodeCurrent.lat, meNodeCurrent.lng], Math.max(map.getZoom(), 16));
      hasCenteredOnMeRef.current = true;
    } else if (followMeRef.current && meNodeCurrent && !pickModeRef.current) {
      const nowMs = Date.now();
      const center = map.getCenter();
      const driftMeters = calculateDistanceMeters(
        center.lat,
        center.lng,
        meNodeCurrent.lat,
        meNodeCurrent.lng
      );
      // Throttle panTo agar animasi pan selesai tuntas dan event moveend/renderer tetap menggambar garis rute biru dengan mulus
      if (driftMeters >= 3 && nowMs - lastPanAtRef.current >= 550) {
        lastPanAtRef.current = nowMs;
        map.panTo([meNodeCurrent.lat, meNodeCurrent.lng], {
          animate: true,
          duration: 0.35,
        });
      }
    }
  }, [renderNodes, meHeadingDeg, meAccuracyMeters, hasDestinationCoords, destLat, destLng, destination?.name, isReturnMode, renderPaused]);

  // Rute jalan terbaik (via proxy /api/route) yang selalu menempel di jalan, auto-reroute saat menyimpang, & tampilkan macet real-time
  useEffect(() => {
    const routeLayer = routeLayerRef.current;
    if (!routeLayer || renderPaused) return;

    const currentTarget = `${isReturnMode ? "R" : "D"}:${destLat ?? ""},${
      destLng ?? ""
    }`;
    if (lastRouteTargetRef.current && lastRouteTargetRef.current !== currentTarget) {
      drawnRouteKeyRef.current = "";
      drawnRouteOriginRef.current = null;
      fetchingRouteKeyRef.current = "";
      activeRouteRef.current = null;
      setUseAlternativeRoute(false);
      setAlternativeRoute(null);
      setActiveTrafficAlert(null);
      setActiveRoadworks([]);
      setDismissedAlertKey("");
    }
    lastRouteTargetRef.current = currentTarget;

    if (
      originLat === null ||
      originLng === null ||
      !hasDestinationCoords ||
      destLat === null ||
      destLng === null
    ) {
      routeLayer.clearLayers();
      drawnRouteKeyRef.current = "";
      drawnRouteOriginRef.current = null;
      fetchingRouteKeyRef.current = "";
      activeRouteRef.current = null;
      setLocalRouteInfo(null);
      setActiveTrafficAlert(null);
      setActiveRoadworks([]);
      setAlternativeRoute(null);
      onRouteInfoRef.current?.(null);
      return;
    }

    const drawDirectionalArrows = (
      layer: L.LayerGroup,
      coords: [number, number][],
      arrowColor: string
    ) => {
      if (coords.length < 2) return;
      if (coords.length === 2) {
        const midLat = (coords[0][0] + coords[1][0]) / 2;
        const midLng = (coords[0][1] + coords[1][1]) / 2;
        const angle = computeBearingDeg(
          coords[0][0],
          coords[0][1],
          coords[1][0],
          coords[1][1]
        );
        L.marker([midLat, midLng], {
          icon: buildRouteArrowIcon(angle, arrowColor),
          interactive: false,
          zIndexOffset: 650,
        }).addTo(layer);
        return;
      }

      const maxArrows = 5;
      const step = Math.max(1, Math.floor(coords.length / (maxArrows + 1)));
      for (let i = step; i < coords.length - 1; i += step) {
        const ptA = coords[i];
        const ptB = Math.min(i + 1, coords.length - 1);
        const angle = computeBearingDeg(
          ptA[0],
          ptA[1],
          coords[ptB][0],
          coords[ptB][1]
        );
        L.marker(ptA, {
          icon: buildRouteArrowIcon(angle, arrowColor),
          interactive: false,
          zIndexOffset: 650,
        }).addTo(layer);
      }
    };

    const drawPolylineCoords = (
      coords: [number, number][],
      distanceKm: number,
      durationMin: number,
      dashed = false,
      segments: RouteSegmentData[] = [],
      roadworks: RoadworkPoint[] = [],
      trafficAlert: TrafficAlertData | null = null,
      altRoute: AlternativeRouteData | null = null
    ) => {
      const layer = routeLayerRef.current;
      if (!layer) return;
      layer.clearLayers();
      const routeRenderer = routeRendererRef.current ?? undefined;
      const arrowColor = isReturnMode
        ? "#34D399"
        : dashed
        ? "#FB923C"
        : "#38BDF8";

      let heavyCount = 0;
      let moderateCount = 0;

      if (dashed) {
        L.polyline(coords, {
          renderer: routeRenderer,
          color: isReturnMode ? "#34D399" : "#FB923C",
          weight: 4,
          dashArray: "8, 8",
          opacity: 0.9,
          smoothFactor: 0.35,
          interactive: false,
        }).addTo(layer);
      } else {
        // Garis jalan biru dengan smoothFactor rendah agar lengkungan/belokan jalan mengikuti jalan asli 100%
        L.polyline(coords, {
          renderer: routeRenderer,
          color: isReturnMode ? "#065F46" : "#1D4ED8",
          weight: 6.5,
          opacity: 0.42,
          smoothFactor: 0.35,
          interactive: false,
        }).addTo(layer);
        L.polyline(coords, {
          renderer: routeRenderer,
          color: isReturnMode ? "#10B981" : "#38BDF8",
          weight: 3.8,
          opacity: 0.92,
          smoothFactor: 0.35,
          interactive: false,
        }).addTo(layer);

        for (const seg of segments) {
          if (seg.coords.length < 2) continue;
          if (seg.level === "moderate") {
            moderateCount += 1;
            L.polyline(seg.coords, {
              renderer: routeRenderer,
              color: "#FACC15",
              weight: 5,
              opacity: 0.96,
              smoothFactor: 0.35,
              interactive: false,
            }).addTo(layer);
          } else if (seg.level === "heavy") {
            heavyCount += 1;
            L.polyline(seg.coords, {
              renderer: routeRenderer,
              color: "#EF4444",
              weight: 5.5,
              opacity: 0.98,
              smoothFactor: 0.35,
              interactive: false,
            }).addTo(layer);
          }
        }
      }

      for (const rw of roadworks) {
        L.marker([rw.lat, rw.lng], {
          icon: buildRoadworkIcon(),
          zIndexOffset: 750,
        })
          .bindPopup(
            `<div style="font-size:12px;font-weight:700;color:#FBBF24;">🚧 Perbaikan Jalan</div><div style="font-size:11px;color:#E4E4E7;margin-top:2px;">${escapeHtml(
              rw.label
            )}</div>`,
            { className: "ludo-dark-popup" }
          )
          .addTo(layer);
      }

      drawDirectionalArrows(layer, coords, arrowColor);

      setActiveTrafficAlert(trafficAlert);
      setActiveRoadworks(roadworks);
      setAlternativeRoute(altRoute);

      const metrics: RouteMetrics = {
        distanceKm,
        durationMin,
        heavyCount,
        moderateCount,
        roadworksCount: roadworks.length,
        trafficAlert,
        hasAlternative: Boolean(altRoute),
      };
      setLocalRouteInfo(metrics);
      onRouteInfoRef.current?.(metrics);
    };

    const renderWithRiderTrim = (
      routeObj: NonNullable<typeof activeRouteRef.current>
    ) => {
      const baseCoords =
        useAlternativeRoute && routeObj.alternativeRoute
          ? routeObj.alternativeRoute.coords
          : routeObj.coords;
      const baseDist =
        useAlternativeRoute && routeObj.alternativeRoute
          ? routeObj.alternativeRoute.distanceKm
          : routeObj.distanceKm;
      const baseDur =
        useAlternativeRoute && routeObj.alternativeRoute
          ? routeObj.alternativeRoute.durationMin
          : routeObj.durationMin;
      const activeSegments = useAlternativeRoute ? [] : routeObj.segments;
      const activeAlert = useAlternativeRoute ? null : routeObj.trafficAlert;

      const proj = projectPointOnPolyline(originLat, originLng, baseCoords);
      if (proj && proj.distanceMeters <= 38) {
        const sliced = sliceCoordsAhead(baseCoords, originLat, originLng, proj);
        const remRatio = Math.max(0.02, 1 - proj.traveledRatio);
        const remDist = Number((baseDist * remRatio).toFixed(1));
        const remDur = Math.max(1, Math.round(baseDur * remRatio));
        const adjustedAlert = activeAlert
          ? {
              ...activeAlert,
              distanceAheadMeters: Math.max(
                0,
                Math.round(
                  calculateDistanceMeters(
                    originLat,
                    originLng,
                    activeAlert.lat,
                    activeAlert.lng
                  )
                )
              ),
            }
          : null;
        drawPolylineCoords(
          sliced,
          remDist,
          remDur,
          false,
          activeSegments,
          routeObj.roadworks,
          adjustedAlert,
          routeObj.alternativeRoute
        );
      } else {
        drawPolylineCoords(
          baseCoords,
          baseDist,
          baseDur,
          false,
          activeSegments,
          routeObj.roadworks,
          activeAlert,
          routeObj.alternativeRoute
        );
      }
    };

    const nowMs = Date.now();
    const currentActive = activeRouteRef.current;
    const prevDrawnOrigin = drawnRouteOriginRef.current;
    const movedSinceLastRoute =
      prevDrawnOrigin !== null
        ? calculateDistanceMeters(
            prevDrawnOrigin.lat,
            prevDrawnOrigin.lng,
            originLat,
            originLng
          )
        : Infinity;

    const projToActive =
      currentActive && currentActive.target === currentTarget
        ? projectPointOnPolyline(
            originLat,
            originLng,
            useAlternativeRoute && currentActive.alternativeRoute
              ? currentActive.alternativeRoute.coords
              : currentActive.coords
          )
        : null;

    const isOffRoute =
      projToActive !== null && projToActive.distanceMeters > 38;
    const routeAgeMs = currentActive ? nowMs - currentActive.fetchedAt : Infinity;

    // Jika rute sudah aktif & rider masih di dalam lintasan biru (<= 38m), cukup potong lintasan yang sudah lewat tanpa spam fetch
    if (
      currentActive &&
      currentActive.target === currentTarget &&
      !isOffRoute &&
      movedSinceLastRoute < 160 &&
      routeAgeMs < 55000
    ) {
      renderWithRiderTrim(currentActive);
      return;
    }

    // Anti-spam cooldown saat rerouting cepat ketika keluar jalur biru
    if (isOffRoute && nowMs - lastRerouteAttemptAtRef.current < 3200) {
      if (currentActive) {
        renderWithRiderTrim(currentActive);
      }
      return;
    }

    const oLat = Number(originLat.toFixed(4));
    const oLng = Number(originLng.toFixed(4));
    const dLat = Number(destLat.toFixed(6));
    const dLng = Number(destLng.toFixed(6));
    const key = `${isReturnMode ? "R" : "D"}:${oLat},${oLng}->${dLat},${dLng}@${trafficRefreshTick}`;

    if (fetchingRouteKeyRef.current === key) {
      return;
    }

    const cached = !isOffRoute ? routeCacheRef.current.get(key) : undefined;
    if (cached) {
      const nextRouteObj = { target: currentTarget, ...cached };
      activeRouteRef.current = nextRouteObj;
      drawnRouteKeyRef.current = key;
      drawnRouteOriginRef.current = { lat: originLat, lng: originLng };
      renderWithRiderTrim(nextRouteObj);
      return;
    }

    fetchingRouteKeyRef.current = key;
    lastRerouteAttemptAtRef.current = nowMs;

    const loadBestRoute = async () => {
      try {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), 8500);
        const hDeg = meHeadingRef.current;
        const bearingParam =
          typeof hDeg === "number" && Number.isFinite(hDeg)
            ? `&bearing=${Math.round(hDeg)}`
            : "";
        const url = `/api/route?oLat=${originLat}&oLng=${originLng}&dLat=${destLat}&dLng=${destLng}${bearingParam}`;
        const res = await fetch(url, { signal: ac.signal });
        clearTimeout(timer);
        if (!res.ok) throw new Error("Route proxy failed");
        const json = await res.json();
        const coords = json?.coords as [number, number][] | undefined;
        const segments = Array.isArray(json?.segments)
          ? (json.segments as RouteSegmentData[])
          : [];
        const roadworks = Array.isArray(json?.roadworks)
          ? (json.roadworks as RoadworkPoint[])
          : [];
        const trafficAlert = (json?.trafficAlert ?? null) as TrafficAlertData | null;
        const altRoute = (json?.alternativeRoute ?? null) as AlternativeRouteData | null;

        if (Array.isArray(coords) && coords.length > 1) {
          const distanceKm = Number(json.distanceKm ?? 0);
          const durationMin = Math.max(1, Number(json.durationMin ?? 1));
          const routePayload = {
            coords,
            segments,
            roadworks,
            trafficAlert,
            alternativeRoute: altRoute,
            distanceKm,
            durationMin,
            fetchedAt: Date.now(),
          };
          routeCacheRef.current.set(key, routePayload);
          const nextActive = { target: currentTarget, ...routePayload };
          activeRouteRef.current = nextActive;
          drawnRouteKeyRef.current = key;
          drawnRouteOriginRef.current = { lat: originLat, lng: originLng };
          renderWithRiderTrim(nextActive);
          return;
        }
        throw new Error("Empty route geometry");
      } catch {
        // Hanya gambar garis lurus cadangan bila belum ada rute yang tampil sama sekali
        if (!activeRouteRef.current) {
          const meters = calculateDistanceMeters(
            originLat,
            originLng,
            destLat,
            destLng
          );
          drawPolylineCoords(
            [
              [originLat, originLng],
              [destLat, destLng],
            ],
            Number((meters / 1000).toFixed(1)),
            Math.max(1, Math.round((meters / 1000 / 45) * 60)),
            true
          );
        }
      } finally {
        if (fetchingRouteKeyRef.current === key) {
          fetchingRouteKeyRef.current = "";
        }
      }
    };

    void loadBestRoute();
  }, [
    originLat,
    originLng,
    hasDestinationCoords,
    destLat,
    destLng,
    isReturnMode,
    renderPaused,
    useAlternativeRoute,
    trafficRefreshTick,
  ]);

  const meNode = useMemo(
    () => renderNodes.find((n) => n.isMe) ?? null,
    [renderNodes]
  );

  const handleFocusMe = () => {
    const map = mapRef.current;
    if (!map || !meNode) return;
    setFollowMe(true);
    map.setView([meNode.lat, meNode.lng], Math.max(map.getZoom(), 17), {
      animate: true,
    });
  };

  const handleFitAll = () => {
    const map = mapRef.current;
    if (!map) return;
    setFollowMe(false);
    const bounds: [number, number][] = renderNodes.map((n) => [n.lat, n.lng]);
    if (destLat !== null && destLng !== null) {
      bounds.push([destLat, destLng]);
    }
    if (bounds.length === 1) {
      map.setView(bounds[0], 15);
    } else if (bounds.length > 1) {
      map.fitBounds(bounds, { padding: [48, 48], maxZoom: 15 });
    }
  };

  const handleCycleMapStyle = () => {
    const order: MapStyleKey[] = ["standard", "satellite", "terrain"];
    const nextIdx = (order.indexOf(mapStyle) + 1) % order.length;
    setMapStyle(order[nextIdx]);
  };

  const runGeocodeLookup = async (rawQuery: string, signal?: AbortSignal) => {
    const q = rawQuery.trim();
    if (q.length < 2) {
      setSearchHits([]);
      setSearchNoResult(false);
      return;
    }
    setSearchingPlace(true);
    setSearchNoResult(false);
    try {
      const params = new URLSearchParams({ q });
      if (originLat !== null && originLng !== null) {
        params.set("lat", String(originLat));
        params.set("lng", String(originLng));
      }
      const res = await fetch(`/api/geocode?${params.toString()}`, { signal });
      if (res.ok) {
        const json = await res.json();
        const list = Array.isArray(json?.hits) ? (json.hits as GeocodeHit[]) : [];
        setSearchHits(list);
        setSearchNoResult(list.length === 0);
      } else {
        setSearchHits([]);
        setSearchNoResult(true);
      }
    } catch (err) {
      if ((err as { name?: string })?.name !== "AbortError") {
        setSearchHits([]);
        setSearchNoResult(true);
      }
    } finally {
      setSearchingPlace(false);
    }
  };

  // Autocomplete pencarian alamat detail bergaya Google Maps (debounce 320ms)
  useEffect(() => {
    if (!searchOpen) return;
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setSearchHits([]);
      setSearchNoResult(false);
      return;
    }
    const ac = new AbortController();
    const timer = window.setTimeout(() => {
      void runGeocodeLookup(trimmed, ac.signal);
    }, 320);
    return () => {
      window.clearTimeout(timer);
      ac.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchOpen, searchQuery]);

  const handleSearchLocation = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = searchQuery.trim();
    if (!q || searchingPlace) return;
    await runGeocodeLookup(q);
  };

  const handleFocusSearchHit = (hit: GeocodeHit) => {
    const lat = Number(Number(hit.lat).toFixed(6));
    const lng = Number(Number(hit.lng).toFixed(6));
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const map = mapRef.current;
    if (!map) return;

    setFollowMe(false);
    map.setView([lat, lng], Math.max(map.getZoom(), 17), { animate: true });

    const pinIcon = L.divIcon({
      className: "ludo-search-pin",
      iconSize: [28, 28],
      iconAnchor: [14, 26],
      html: `<div style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;background:#0284C7;border:2.5px solid #FFF;color:#FFF;font-size:12px;font-weight:900;">●</div>`,
    });

    const popupHtml = `<div style="min-width:160px;font-family:system-ui,sans-serif;"><div style="font-size:12px;font-weight:800;color:#38BDF8;">${escapeHtml(
      hit.title
    )}</div><div style="font-size:11px;color:#E4E4E7;margin-top:2px;">${escapeHtml(
      hit.displayName
    )}</div></div>`;

    if (!searchMarkerRef.current) {
      searchMarkerRef.current = L.marker([lat, lng], {
        icon: pinIcon,
        zIndexOffset: 850,
      })
        .bindPopup(popupHtml, {
          className: "ludo-dark-popup",
        })
        .addTo(map);
    } else {
      searchMarkerRef.current.setLatLng([lat, lng]);
      searchMarkerRef.current.setPopupContent(popupHtml);
    }
    searchMarkerRef.current.openPopup();
    setSearchHits([]);
    setSearchNoResult(false);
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
              backgroundColor: "#18181b",
            }
          : undefined
      }
      className={
        isFullScreen
          ? "bg-obsidian-950"
          : "relative overflow-hidden rounded-2xl border border-zinc-800 bg-obsidian-950"
      }
    >
      <div
        ref={containerRef}
        style={
          isFullScreen
            ? { width: "100vw", height: "100dvh", backgroundColor: "#18181b" }
            : { backgroundColor: "#18181b" }
        }
        className={isFullScreen ? "h-full w-full" : "h-[360px] w-full sm:h-[440px]"}
        aria-label="Peta Live Radar Rombongan"
      />

      {isFullScreen && onExitFullScreen && (
        <button
          type="button"
          onClick={onExitFullScreen}
          className="absolute left-2.5 top-3 z-[1100] inline-flex items-center gap-1 rounded-lg border border-orange-500/60 bg-obsidian-900/95 px-2 py-1 text-[11px] font-bold text-white shadow-lg transition hover:bg-orange-600"
        >
          <ArrowLeft className="h-3 w-3 text-orange-400" />
          Kembali
        </button>
      )}

      <div
        className={`pointer-events-none absolute z-[1100] flex flex-col items-end gap-1.5 ${
          isFullScreen
            ? "right-2.5 top-3 max-w-[calc(100%-5.75rem)]"
            : "right-3 top-3 max-w-[calc(100%-1.5rem)]"
        }`}
      >
        <div
          className={`pointer-events-auto flex flex-wrap items-center justify-end ${
            isFullScreen ? "gap-1" : "gap-1.5"
          }`}
        >
          <button
            type="button"
            onClick={() => setSearchOpen((prev) => !prev)}
            title="Cari lokasi di peta"
            className={`flex items-center rounded-xl border font-semibold shadow-lg transition ${
              isFullScreen ? "gap-1 px-2 py-1 text-[11px]" : "gap-1.5 px-2.5 py-1.5 text-xs"
            } ${
              searchOpen
                ? "border-orange-500 bg-orange-600 text-white"
                : "border-zinc-700 bg-obsidian-900/95 text-zinc-100 hover:border-orange-500/60 hover:text-orange-300"
            }`}
          >
            <Search className={isFullScreen ? "h-3 w-3" : "h-3.5 w-3.5"} />
            Cari
          </button>

          <button
            type="button"
            onClick={handleCycleMapStyle}
            title="Ganti tampilan Google Maps"
            className={`flex items-center rounded-xl border border-zinc-700 bg-obsidian-900/95 font-semibold text-zinc-100 shadow-lg transition hover:border-sky-500/60 hover:text-sky-300 ${
              isFullScreen ? "gap-1 px-2 py-1 text-[11px]" : "gap-1.5 px-2.5 py-1.5 text-xs"
            }`}
          >
            <Layers className={`${isFullScreen ? "h-3 w-3" : "h-3.5 w-3.5"} text-sky-400`} />
            {GOOGLE_TILE_MODES[mapStyle].label}
          </button>

          {meNode && (
            <button
              type="button"
              onClick={handleFocusMe}
              className={`flex items-center rounded-xl border font-semibold shadow-lg transition ${
                isFullScreen ? "gap-1 px-2 py-1 text-[11px]" : "gap-1.5 px-3 py-1.5 text-xs"
              } ${
                followMe
                  ? "border-sky-400 bg-sky-600/90 text-white"
                  : "border-emerald-500/50 bg-obsidian-900/95 text-emerald-300 hover:border-emerald-400 hover:text-white"
              }`}
            >
              {followMe ? (
                <Compass className={`${isFullScreen ? "h-3 w-3" : "h-3.5 w-3.5"} text-white`} />
              ) : (
                <LocateFixed className={`${isFullScreen ? "h-3 w-3" : "h-3.5 w-3.5"} text-emerald-400`} />
              )}
              {followMe ? "Ikuti Saya" : "Lokasi Saya"}
            </button>
          )}

          {(renderNodes.length > 0 || hasDestinationCoords) && (
            <button
              type="button"
              onClick={handleFitAll}
              className={`flex items-center rounded-xl border border-zinc-700 bg-obsidian-900/95 font-semibold text-zinc-100 shadow-lg transition hover:border-orange-500/60 hover:text-orange-300 ${
                isFullScreen ? "gap-1 px-2 py-1 text-[11px]" : "gap-1.5 px-3 py-1.5 text-xs"
              }`}
            >
              <Crosshair className={`${isFullScreen ? "h-3 w-3" : "h-3.5 w-3.5"} text-orange-400`} />
              Fokus Rombongan
            </button>
          )}

          {!isFullScreen && onEnterFullScreen && (
            <button
              type="button"
              onClick={onEnterFullScreen}
              className="flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-obsidian-900/95 px-3 py-1.5 text-xs font-semibold text-zinc-100 shadow-lg transition hover:border-sky-500/60 hover:text-sky-300"
            >
              <Maximize2 className="h-3.5 w-3.5 text-sky-400" />
              Fokus Map
            </button>
          )}
        </div>

        {/* Saat mode Fokus Map, tampilkan Geser Titik Tujuan & Lanjutkan Pulang langsung di dalam peta */}
        {isFullScreen && isRoadCaptain && !isCompleted && (
          <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-1">
            {onTogglePickMode && (
              <button
                type="button"
                disabled={savingDest}
                onClick={onTogglePickMode}
                className={`flex items-center gap-1 rounded-xl border px-2 py-1 text-[11px] font-bold shadow-lg transition disabled:opacity-50 ${
                  pickDestinationMode
                    ? "border-orange-400 bg-orange-600 text-white"
                    : "border-orange-500/50 bg-obsidian-900/95 text-orange-300 hover:bg-orange-600 hover:text-white"
                }`}
              >
                <Flag className="h-3 w-3" />
                {savingDest
                  ? "Menyimpan..."
                  : pickDestinationMode
                  ? "Batal Pilih Titik"
                  : isReturnModeActive
                  ? "Geser Titik Kumpul"
                  : hasSavedDest
                  ? "Geser Titik Tujuan"
                  : "Tentukan Titik di Peta"}
              </button>
            )}

            {onContinueHome && (
              <button
                type="button"
                disabled={returningHome || savingDest}
                onClick={onContinueHome}
                className={`flex items-center gap-1 rounded-xl border px-2 py-1 text-[11px] font-bold shadow-lg transition disabled:opacity-50 ${
                  isReturnModeActive
                    ? "border-amber-500/60 bg-amber-500/25 text-amber-200 hover:bg-amber-500 hover:text-obsidian-950"
                    : "border-emerald-500/50 bg-obsidian-900/95 text-emerald-300 hover:bg-emerald-600 hover:text-white"
                }`}
              >
                <CornerDownLeft className="h-3 w-3" />
                {returningHome
                  ? "Memproses..."
                  : isReturnModeActive
                  ? "Kembali ke Tujuan Awal"
                  : "Lanjutkan Pulang"}
              </button>
            )}
          </div>
        )}

        {/* Kotak Pencarian Lokasi di Peta */}
        {searchOpen && (
          <div className="pointer-events-auto w-72 max-w-[85vw] rounded-2xl border border-zinc-700 bg-obsidian-950/95 p-2.5 shadow-2xl sm:w-80">
            <form onSubmit={(e) => void handleSearchLocation(e)} className="flex items-center gap-1.5">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Ketik alamat detail, jalan, atau tempat..."
                  className="w-full rounded-xl border border-zinc-700 bg-obsidian-900 py-1.5 pl-8 pr-2.5 text-xs text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={searchingPlace}
                className="shrink-0 rounded-xl bg-orange-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-orange-500 disabled:opacity-50"
              >
                {searchingPlace ? "..." : "Cari"}
              </button>
              <button
                type="button"
                aria-label="Tutup pencarian"
                onClick={() => {
                  setSearchOpen(false);
                  setSearchHits([]);
                  setSearchNoResult(false);
                }}
                className="shrink-0 rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </form>

            {searchNoResult && (
              <p className="mt-2 px-1 text-[11px] text-zinc-400">
                Alamat tidak ditemukan. Coba sertakan nama kota atau kecamatan.
              </p>
            )}

            {searchHits.length > 0 && (
              <div className="mt-2 max-h-52 space-y-1 overflow-y-auto rounded-xl border border-zinc-800 bg-obsidian-900 p-1">
                {searchHits.map((hit, idx) => {
                  const hitLat = Number(Number(hit.lat).toFixed(6));
                  const hitLng = Number(Number(hit.lng).toFixed(6));
                  return (
                    <div
                      key={`${hit.lat}-${hit.lng}-${idx}`}
                      className="flex items-center justify-between gap-1.5 rounded-lg p-1.5 hover:bg-obsidian-800"
                    >
                      <button
                        type="button"
                        onClick={() => handleFocusSearchHit(hit)}
                        className="flex min-w-0 flex-1 items-start gap-1.5 text-left"
                      >
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[11px] font-bold text-zinc-100">
                            {hit.title}
                            {hit.distanceKm !== null && (
                              <span className="ml-1.5 font-semibold text-sky-400">
                                ({hit.distanceKm} km)
                              </span>
                            )}
                          </span>
                          <span className="line-clamp-2 block text-[10px] text-zinc-400">
                            {hit.displayName}
                          </span>
                        </span>
                      </button>
                      {isRoadCaptain && !isCompleted && onPickDestination && Number.isFinite(hitLat) && Number.isFinite(hitLng) && (
                        <button
                          type="button"
                          onClick={() => {
                            handleFocusSearchHit(hit);
                            searchMarkerRef.current?.remove();
                            searchMarkerRef.current = null;
                            onPickDestination(hitLat, hitLng);
                            setSearchOpen(false);
                          }}
                          className="shrink-0 rounded-lg bg-orange-600/90 px-2 py-1 text-[10px] font-bold text-white hover:bg-orange-500"
                        >
                          {isReturnModeActive ? "Set Tikum" : "Set Tujuan"}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {isRoadCaptain && pickDestinationMode && (
          <div className="pointer-events-none rounded-xl border border-orange-500/60 bg-orange-600/95 px-3 py-1.5 text-right text-xs font-bold text-white shadow-lg">
            {pickModePrompt || "Ketuk titik lokasi tujuan akhir di peta"}
          </div>
        )}
      </div>

      {/* Pemberitahuan Macet & Perbaikan Jalan Responsif ala Google Maps */}
      {hasDestinationCoords &&
        destLat !== null &&
        destLng !== null &&
        (activeTrafficAlert || activeRoadworks.length > 0) &&
        (() => {
          const alertKey = activeTrafficAlert
            ? `${activeTrafficAlert.level}:${activeTrafficAlert.lat.toFixed(3)},${activeTrafficAlert.lng.toFixed(3)}`
            : `rw:${activeRoadworks[0]?.lat.toFixed(3)},${activeRoadworks[0]?.lng.toFixed(3)}`;
          if (dismissedAlertKey === alertKey) return null;

          const isHeavy = activeTrafficAlert?.level === "heavy";
          const isMod = activeTrafficAlert?.level === "moderate";
          const focusLat = activeTrafficAlert?.lat ?? activeRoadworks[0]?.lat;
          const focusLng = activeTrafficAlert?.lng ?? activeRoadworks[0]?.lng;
          const distLabel = activeTrafficAlert
            ? formatDistanceAheadLabel(activeTrafficAlert.distanceAheadMeters)
            : `${activeRoadworks.length} titik di jalur rute`;

          return (
            <div
              className={`absolute left-3 right-3 z-[1100] flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3 py-2 shadow-2xl ${
                isFullScreen ? "bottom-[5.25rem]" : "bottom-[4.75rem]"
              } ${
                isHeavy
                  ? "border-red-500/70 bg-red-950/95 text-red-100"
                  : isMod
                  ? "border-amber-500/70 bg-amber-950/95 text-amber-100"
                  : "border-orange-500/70 bg-orange-950/95 text-orange-100"
              }`}
            >
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <AlertTriangle
                  className={`h-4 w-4 shrink-0 ${
                    isHeavy
                      ? "text-red-400"
                      : isMod
                      ? "text-amber-400"
                      : "text-orange-400"
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[11px] font-extrabold">
                    {isHeavy
                      ? `Macet Parah ${distLabel}`
                      : isMod
                      ? `Lalu Lintas Padat ${distLabel}`
                      : `Perbaikan Jalan (${distLabel})`}
                  </p>
                  <p className="truncate text-[10px] opacity-85">
                    {activeTrafficAlert
                      ? `Perkiraan perlambatan +${activeTrafficAlert.extraMinutes} mnt • sesuai Google Traffic`
                      : activeRoadworks[0]?.label || "Hati-hati penyempitan jalan di depan"}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {typeof focusLat === "number" && typeof focusLng === "number" && (
                  <button
                    type="button"
                    onClick={() => {
                      setFollowMe(false);
                      mapRef.current?.setView([focusLat, focusLng], 16, {
                        animate: true,
                      });
                    }}
                    className="rounded-lg bg-white/15 px-2 py-1 text-[10px] font-bold text-white hover:bg-white/25"
                  >
                    Lihat
                  </button>
                )}
                {alternativeRoute && (
                  <button
                    type="button"
                    onClick={() => setUseAlternativeRoute((prev) => !prev)}
                    className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-sky-500"
                  >
                    <Route className="h-3 w-3" />
                    {useAlternativeRoute ? "Rute Utama" : "Alternatif"}
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Tutup info macet"
                  onClick={() => setDismissedAlertKey(alertKey)}
                  className="rounded-lg p-1 text-white/75 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        })()}

      {hasDestinationCoords && destLat !== null && destLng !== null && (
        <div
          className={`absolute left-3 right-3 z-[1100] flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-700/80 bg-obsidian-950/95 px-3.5 py-2.5 shadow-2xl ${
            isFullScreen ? "bottom-4" : "bottom-3"
          }`}
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-sky-300">
              <Navigation className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{destination?.name}</span>
              {useAlternativeRoute && (
                <span className="shrink-0 rounded bg-sky-500/20 px-1.5 py-0.5 text-[9px] text-sky-300">
                  Alternatif
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs font-extrabold text-white">
              {localRouteInfo
                ? `${localRouteInfo.distanceKm} km • ~${localRouteInfo.durationMin} mnt`
                : "Menghitung rute perjalanan..."}
            </p>
            {localRouteInfo &&
              ((localRouteInfo.heavyCount ?? 0) > 0 ||
                (localRouteInfo.moderateCount ?? 0) > 0 ||
                (localRouteInfo.roadworksCount ?? 0) > 0) && (
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                  {(localRouteInfo.heavyCount ?? 0) > 0 && (
                    <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-red-300">
                      ● Macet Parah
                    </span>
                  )}
                  {(localRouteInfo.moderateCount ?? 0) > 0 && (
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-300">
                      ● Macet Sedang
                    </span>
                  )}
                  {(localRouteInfo.roadworksCount ?? 0) > 0 && (
                    <span className="rounded bg-orange-500/20 px-1.5 py-0.5 text-orange-300">
                      🚧 {localRouteInfo.roadworksCount} Perbaikan Jalan
                    </span>
                  )}
                </div>
              )}
          </div>
          <a
            href={`https://www.google.com/maps/dir/?api=1&destination=${destLat},${destLng}&travelmode=driving`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-sky-600 px-3 py-2 text-xs font-extrabold text-white shadow transition hover:bg-sky-500"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Navigasi
          </a>
        </div>
      )}

      {renderNodes.length === 0 && !hasDestinationCoords && (
        <div className="pointer-events-none absolute inset-0 z-[350] flex items-center justify-center bg-obsidian-950/65 p-4 text-center">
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
  meHeadingDeg = null,
  meAccuracyMeters = null,
  destination = null,
  isRoadCaptain = false,
  isCompleted = false,
  hasSavedDest = false,
  isReturnModeActive = false,
  savingDest = false,
  returningHome = false,
  pickDestinationMode = false,
  pickModePrompt,
  renderPaused = false,
  onTogglePickMode,
  onContinueHome,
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
        meHeadingDeg={meHeadingDeg}
        meAccuracyMeters={meAccuracyMeters}
        destination={destination}
        isRoadCaptain={isRoadCaptain}
        isCompleted={isCompleted}
        hasSavedDest={hasSavedDest}
        isReturnModeActive={isReturnModeActive}
        savingDest={savingDest}
        returningHome={returningHome}
        pickDestinationMode={pickDestinationMode}
        pickModePrompt={pickModePrompt}
        renderPaused={renderPaused}
        isFullScreen={true}
        onExitFullScreen={() => setIsFullScreen(false)}
        onTogglePickMode={onTogglePickMode}
        onContinueHome={onContinueHome}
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
      meHeadingDeg={meHeadingDeg}
      meAccuracyMeters={meAccuracyMeters}
      destination={destination}
      isRoadCaptain={isRoadCaptain}
      isCompleted={isCompleted}
      hasSavedDest={hasSavedDest}
      isReturnModeActive={isReturnModeActive}
      savingDest={savingDest}
      returningHome={returningHome}
      pickDestinationMode={pickDestinationMode}
      pickModePrompt={pickModePrompt}
      renderPaused={renderPaused}
      isFullScreen={false}
      onEnterFullScreen={() => setIsFullScreen(true)}
      onTogglePickMode={onTogglePickMode}
      onContinueHome={onContinueHome}
      onPickDestination={onPickDestination}
      onRouteInfo={onRouteInfo}
    />
  );
}
