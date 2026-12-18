"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  CornerDownLeft,
  ExternalLink,
  Flag,
  FlagOff,
  Home,
  LocateFixed,
  MessageCircle,
  Navigation,
  Pause,
  Play,
  Radio,
  RefreshCw,
  ShieldAlert,
  Sun,
  X,
} from "lucide-react";
import {
  computeGpsBearingDeg,
  computeGpsSpeedMps,
  getAdaptiveRadarIntervalMs,
  getNativeRadarPlugin,
  isCapacitorAndroid,
  isValidGpsPoint,
  shouldAcceptGpsFix,
  type GpsFixSample,
} from "@/lib/capacitorRadar";
import { SOS_PRESETS, formatRelativeTime } from "@/lib/constants";
import { buildSosWhatsAppText } from "@/lib/settlements";
import { LiveRadarBackgroundCard } from "./LiveRadarBackgroundCard";
import type { ParticipantItem } from "./ParticipantsTab";
import type { RouteMetrics } from "./RadarMap";
import { useApp } from "./ToastProvider";

const RadarMap = dynamic(() => import("./RadarMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[360px] w-full items-center justify-center rounded-2xl border border-zinc-800 bg-obsidian-900 sm:h-[440px]">
      <div className="text-center">
        <Radio className="mx-auto h-7 w-7 animate-pulse text-orange-400" />
        <p className="mt-2 text-xs text-zinc-400">Memuat peta OpenStreetMap...</p>
      </div>
    </div>
  ),
});

export interface TourTargetPatch {
  status?: string;
  destination?: string;
  dest_lat?: number | null;
  dest_lng?: number | null;
  meeting_point?: string;
  meeting_lat?: number | null;
  meeting_lng?: number | null;
  return_mode?: boolean;
}

interface LiveRadarTabProps {
  tourId: number;
  tourTitle: string;
  tourCode: string;
  tourStatus: string;
  destinationName: string;
  destLat: number | null;
  destLng: number | null;
  meetingPointName: string;
  meetingLat: number | null;
  meetingLng: number | null;
  returnMode: boolean;
  isJoined: boolean;
  currentUserId: number | null;
  participants: ParticipantItem[];
  onParticipantsSynced: (participants: ParticipantItem[]) => void;
  onTourTargetUpdated?: (next: TourTargetPatch) => void;
  onTripFinished?: () => void;
}

export function LiveRadarTab({
  tourId,
  tourTitle,
  tourCode,
  tourStatus,
  destinationName,
  destLat,
  destLng,
  meetingPointName,
  meetingLat,
  meetingLng,
  returnMode,
  isJoined,
  currentUserId,
  participants,
  onParticipantsSynced,
  onTourTargetUpdated,
  onTripFinished,
}: LiveRadarTabProps) {
  const {
    user,
    radarAlwaysOn,
    setRadarAlwaysOn,
    showToast,
    confirmAction,
    wakeLockActive,
    toggleWakeLock,
  } = useApp();
  const [isNativeApk, setIsNativeApk] = useState<boolean>(false);

  useEffect(() => {
    setIsNativeApk(isCapacitorAndroid());
  }, []);
  const [radarActive, setRadarActive] = useState<boolean>(true);
  const [gpsStatus, setGpsStatus] = useState<string>("Menunggu izin GPS...");
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [syncing, setSyncing] = useState<boolean>(false);

  const [pickMode, setPickMode] = useState<"none" | "dest" | "meeting">("none");
  const [savingDest, setSavingDest] = useState<boolean>(false);
  const [returningHome, setReturningHome] = useState<boolean>(false);
  const [finishingTrip, setFinishingTrip] = useState<boolean>(false);
  const [routeInfo, setRouteInfo] = useState<RouteMetrics | null>(null);

  const [sosModalOpen, setSosModalOpen] = useState<boolean>(false);
  const [selectedPreset, setSelectedPreset] = useState<string>(SOS_PRESETS[0]);
  const [customIssue, setCustomIssue] = useState<string>("");
  const [customNote, setCustomNote] = useState<string>("");
  const [sendingSos, setSendingSos] = useState<boolean>(false);

  const coordsRef = useRef<GpsFixSample | null>(null);
  const [liveMeFix, setLiveMeFix] = useState<GpsFixSample | null>(null);
  const watchStartedAtRef = useRef<number>(Date.now());
  const lastPushAtRef = useRef<number>(0);
  const lastSentCoordsRef = useRef<{ lat: number; lng: number } | null>(null);
  const lastPatchAtRef = useRef<number>(0);
  const lastStatusUiAtRef = useRef<number>(0);
  const lastMapUiFixAtRef = useRef<number>(0);
  const knownParticipantIdsRef = useRef<Set<number>>(new Set());
  const [isAppVisible, setIsAppVisible] = useState<boolean>(
    typeof document === "undefined" ? true : document.visibilityState === "visible"
  );

  const myParticipant = useMemo(
    () => participants.find((p) => p.user_id === currentUserId) ?? null,
    [participants, currentUserId]
  );
  const activeTargetName = returnMode
    ? `Titik Kumpul: ${meetingPointName}`
    : destinationName;
  const activeTargetLat = returnMode ? meetingLat : destLat;
  const activeTargetLng = returnMode ? meetingLng : destLng;

  const destinationProp = useMemo(
    () => ({
      name: activeTargetName,
      lat: activeTargetLat,
      lng: activeTargetLng,
      isReturnMode: returnMode,
    }),
    [activeTargetName, activeTargetLat, activeTargetLng, returnMode]
  );
  const isRoadCaptain = myParticipant?.role === "Road Captain";
  const isCompleted = tourStatus === "completed";

  const handleSaveMapPin = useCallback(
    async (lat: number, lng: number) => {
      if (!isRoadCaptain || savingDest) return;
      const pickingMeeting =
        pickMode === "meeting" || (pickMode === "none" && returnMode);
      const prevPatch: TourTargetPatch = pickingMeeting
        ? {
            meeting_lat: meetingLat,
            meeting_lng: meetingLng,
            return_mode: returnMode,
          }
        : {
            dest_lat: destLat,
            dest_lng: destLng,
          };

      // Update pin & rute secara optimistik langsung saat peta diketuk agar terasa instan & responsif
      setPickMode("none");
      if (pickingMeeting) {
        onTourTargetUpdated?.({
          meeting_point: meetingPointName,
          meeting_lat: lat,
          meeting_lng: lng,
          return_mode: true,
        });
      } else {
        onTourTargetUpdated?.({
          destination: destinationName,
          dest_lat: lat,
          dest_lng: lng,
        });
      }

      setSavingDest(true);
      try {
        const payload = pickingMeeting
          ? { meeting_lat: lat, meeting_lng: lng, return_mode: true }
          : { dest_lat: lat, dest_lng: lng };

        const res = await fetch(`/api/tours/${tourId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) {
          onTourTargetUpdated?.(prevPatch);
          showToast(
            data?.error ?? "Gagal menyimpan titik koordinat peta.",
            "error"
          );
          return;
        }

        if (pickingMeeting) {
          onTourTargetUpdated?.({
            meeting_point: data.tour?.meeting_point ?? meetingPointName,
            meeting_lat: lat,
            meeting_lng: lng,
            return_mode: true,
          });
          showToast(
            "Titik Kumpul Pertama dikunci! Arah peta & rute menuju perjalanan pulang.",
            "success"
          );
        } else {
          onTourTargetUpdated?.({
            destination: data.tour?.destination ?? destinationName,
            dest_lat: lat,
            dest_lng: lng,
          });
          showToast(
            "Titik lokasi tujuan & rute terbaik berhasil diperbarui!",
            "success"
          );
        }
      } catch {
        onTourTargetUpdated?.(prevPatch);
        showToast("Koneksi gagal saat menyimpan titik lokasi.", "error");
      } finally {
        setSavingDest(false);
      }
    },
    [
      isRoadCaptain,
      savingDest,
      pickMode,
      returnMode,
      meetingLat,
      meetingLng,
      destLat,
      destLng,
      tourId,
      showToast,
      onTourTargetUpdated,
      meetingPointName,
      destinationName,
    ]
  );

  const handleContinueHome = useCallback(async () => {
    if (!isRoadCaptain || returningHome || savingDest || finishingTrip) return;

    // Jika mode pulang sudah aktif, Road Captain dapat beralih kembali ke tujuan awal bila diperlukan
    if (returnMode) {
      setReturningHome(true);
      try {
        const res = await fetch(`/api/tours/${tourId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ return_mode: false }),
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(data?.error ?? "Gagal mengubah arah rute peta.", "error");
          return;
        }
        onTourTargetUpdated?.({ return_mode: false });
        setPickMode("none");
        showToast("Arah peta dikembalikan menuju tujuan touring.", "info");
      } catch {
        showToast("Koneksi gagal saat mengubah arah rute.", "error");
      } finally {
        setReturningHome(false);
      }
      return;
    }

    setReturningHome(true);
    try {
      let targetMeetingLat = meetingLat;
      let targetMeetingLng = meetingLng;

      if (targetMeetingLat === null || targetMeetingLng === null) {
        // Coba cari koordinat Titik Kumpul Pertama otomatis via Nominatim (timeout 2.5 detik agar tidak macet)
        try {
          const ac = new AbortController();
          const timer = setTimeout(() => ac.abort(), 2500);
          const geoRes = await fetch(
            `https://nominatim.openstreetmap.org/search?format=json&countrycodes=id&limit=1&q=${encodeURIComponent(
              meetingPointName
            )}`,
            { signal: ac.signal }
          );
          clearTimeout(timer);
          if (geoRes.ok) {
            const hits = (await geoRes.json()) as Array<{ lat: string; lon: string }>;
            if (Array.isArray(hits) && hits[0]) {
              const parsedLat = Number(Number(hits[0].lat).toFixed(6));
              const parsedLng = Number(Number(hits[0].lon).toFixed(6));
              if (Number.isFinite(parsedLat) && Number.isFinite(parsedLng)) {
                targetMeetingLat = parsedLat;
                targetMeetingLng = parsedLng;
              }
            }
          }
        } catch {
          // Abaikan error/timeout geocoding; fallback ke pilih titik di peta
        }
      }

      if (targetMeetingLat === null || targetMeetingLng === null) {
        setPickMode("meeting");
        showToast(
          `Ketuk lokasi Titik Kumpul Pertama (${meetingPointName}) di peta untuk mengarahkan rute pulang.`,
          "info"
        );
        return;
      }

      const res = await fetch(`/api/tours/${tourId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          meeting_lat: targetMeetingLat,
          meeting_lng: targetMeetingLng,
          return_mode: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data?.error ?? "Gagal mengaktifkan rute pulang.", "error");
        return;
      }
      onTourTargetUpdated?.({
        meeting_lat: targetMeetingLat,
        meeting_lng: targetMeetingLng,
        return_mode: true,
      });
      setPickMode("none");
      showToast(
        `Lanjutkan pulang! Arah peta diarahkan kembali ke Titik Kumpul (${meetingPointName}).`,
        "success"
      );
    } catch {
      showToast("Koneksi gagal saat mengaktifkan rute pulang.", "error");
    } finally {
      setReturningHome(false);
    }
  }, [
    isRoadCaptain,
    returningHome,
    savingDest,
    finishingTrip,
    returnMode,
    tourId,
    meetingLat,
    meetingLng,
    meetingPointName,
    showToast,
    onTourTargetUpdated,
  ]);

  const handleFinishTrip = useCallback(async () => {
    if (!isRoadCaptain || finishingTrip || isCompleted) return;
    const ok = await confirmAction({
      title: "Selesaikan Perjalanan Touring?",
      description:
        "Status perjalanan akan diubah menjadi Selesai untuk seluruh anggota rombongan.",
      confirmLabel: "Ya, Selesaikan Perjalanan",
    });
    if (!ok) return;

    setFinishingTrip(true);
    try {
      const res = await fetch(`/api/tours/${tourId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "completed", return_mode: false }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data?.error ?? "Gagal menyelesaikan perjalanan.", "error");
        return;
      }
      onTourTargetUpdated?.({ status: "completed", return_mode: false });
      setPickMode("none");
      setRouteInfo(null);
      showToast("Perjalanan touring resmi diselesaikan!", "success");
      onTripFinished?.();
    } catch {
      showToast("Koneksi gagal saat menyelesaikan perjalanan.", "error");
    } finally {
      setFinishingTrip(false);
    }
  }, [
    isRoadCaptain,
    finishingTrip,
    isCompleted,
    confirmAction,
    tourId,
    showToast,
    onTourTargetUpdated,
    onTripFinished,
  ]);

  const sosList = useMemo(
    () => participants.filter((p) => p.is_sos),
    [participants]
  );

  // Gabungkan koordinat GPS lokal & status aktif/nonaktif real-time ke marker milik sendiri agar lingkaran hijau/merah langsung berubah responsif tanpa menunggu delay server
  const liveParticipants = useMemo(() => {
    if (!isJoined || !currentUserId) return participants;
    const myOnlineNow = Boolean(radarAlwaysOn && radarActive && !isCompleted);
    let changed = false;
    const mapped = participants.map((p) => {
      if (p.user_id !== currentUserId) return p;
      changed = true;
      if (myOnlineNow && liveMeFix) {
        return {
          ...p,
          lat: liveMeFix.lat,
          lng: liveMeFix.lng,
          is_online: true,
          raw_online: true,
          updated_at: new Date(liveMeFix.updatedAt).toISOString(),
        };
      }
      return {
        ...p,
        is_online: myOnlineNow,
        raw_online: myOnlineNow,
      };
    });
    return changed ? mapped : participants;
  }, [participants, isJoined, currentUserId, liveMeFix, radarAlwaysOn, radarActive, isCompleted]);

  useEffect(() => {
    for (const p of participants) {
      knownParticipantIdsRef.current.add(p.user_id);
    }
  }, [participants]);

  const fetchRadarParticipants = useCallback(async (withAvatars = false) => {
    try {
      const url = withAvatars
        ? `/api/tours/${tourId}/radar?avatars=1`
        : `/api/tours/${tourId}/radar`;
      const res = await fetch(url, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data?.participants)) {
        const incoming = data.participants as ParticipantItem[];
        const hasNewUnknownMember =
          !withAvatars &&
          data?.avatars_omitted &&
          incoming.some((p) => !knownParticipantIdsRef.current.has(p.user_id));

        for (const p of incoming) {
          knownParticipantIdsRef.current.add(p.user_id);
        }
        onParticipantsSynced(incoming);
        setLastSyncAt(new Date().toISOString());

        if (hasNewUnknownMember) {
          void fetch(`/api/tours/${tourId}/radar?avatars=1`, { cache: "no-store" })
            .then((r) => (r.ok ? r.json() : null))
            .then((fullData) => {
              if (Array.isArray(fullData?.participants)) {
                onParticipantsSynced(fullData.participants as ParticipantItem[]);
              }
            })
            .catch(() => undefined);
        }
      }
      if (data?.tour_target) {
        onTourTargetUpdated?.(data.tour_target as TourTargetPatch);
      }
    } catch {
      // Abaikan error sementara saat polling
    }
  }, [tourId, onParticipantsSynced, onTourTargetUpdated]);

  const applySampleFix = useCallback(
    (
      rawLat: number,
      rawLng: number,
      rawAccuracy: number | undefined,
      source: "native" | "browser",
      reportedSpeedMps?: number | null,
      reportedHeading?: number | null
    ): GpsFixSample | null => {
      if (!isValidGpsPoint(rawLat, rawLng)) {
        return coordsRef.current;
      }
      const acc =
        typeof rawAccuracy === "number" && Number.isFinite(rawAccuracy) && rawAccuracy > 0
          ? rawAccuracy
          : 999;
      const isApk = isCapacitorAndroid();
      if (
        !shouldAcceptGpsFix(coordsRef.current, acc, Date.now(), {
          source,
          isNativeApk: isApk,
          watchElapsedMs: Date.now() - watchStartedAtRef.current,
        })
      ) {
        return coordsRef.current;
      }
      const prevSample = coordsRef.current;
      const lat = Number(rawLat.toFixed(6));
      const lng = Number(rawLng.toFixed(6));
      const nowMs = Date.now();
      const speedMps = computeGpsSpeedMps(
        prevSample,
        lat,
        lng,
        nowMs,
        reportedSpeedMps
      );
      const heading = computeGpsBearingDeg(
        prevSample,
        lat,
        lng,
        reportedHeading
      );
      const next: GpsFixSample = {
        lat,
        lng,
        accuracy: acc,
        updatedAt: nowMs,
        source,
        speedMps,
        heading,
      };
      coordsRef.current = next;
      const movedOnUi =
        !prevSample ||
        Math.abs(lat - prevSample.lat) >= 0.00001 ||
        Math.abs(lng - prevSample.lng) >= 0.00001;
      if (movedOnUi && nowMs - lastMapUiFixAtRef.current >= 650) {
        lastMapUiFixAtRef.current = nowMs;
        setLiveMeFix(next);
      } else if (!prevSample) {
        lastMapUiFixAtRef.current = nowMs;
        setLiveMeFix(next);
      }
      if (nowMs - lastStatusUiAtRef.current >= 2500) {
        lastStatusUiAtRef.current = nowMs;
        const speedKmh = Math.round(speedMps * 3.6);
        setGpsStatus(
          `Terkunci (${next.lat}, ${next.lng} • ~${Math.round(acc)}m • ${speedKmh} km/j${
            source === "native" ? " GPS" : ""
          })`
        );
      }
      if (source === "browser" && acc <= 65) {
        void getNativeRadarPlugin()?.syncCoordinates?.({
          lat: next.lat,
          lng: next.lng,
          accuracy: acc,
        });
      }
      return next;
    },
    []
  );

  const applyGeoPosition = useCallback(
    (pos: GeolocationPosition): GpsFixSample | null =>
      applySampleFix(
        pos.coords.latitude,
        pos.coords.longitude,
        pos.coords.accuracy,
        "browser",
        pos.coords.speed,
        pos.coords.heading
      ),
    [applySampleFix]
  );

  const getBrowserCoords = useCallback(async (): Promise<GpsFixSample | null> => {
    const nativeRadar = getNativeRadarPlugin();
    if (nativeRadar?.getCurrentLocation) {
      try {
        const nativeFix = await nativeRadar.getCurrentLocation();
        if (
          nativeFix?.available &&
          typeof nativeFix.lat === "number" &&
          typeof nativeFix.lng === "number"
        ) {
          const accepted = applySampleFix(
            nativeFix.lat,
            nativeFix.lng,
            nativeFix.accuracy,
            "native"
          );
          if (accepted) return accepted;
        }
      } catch {
        // Fallback ke browser geolocation
      }
    }

    if (coordsRef.current && Date.now() - coordsRef.current.updatedAt <= 4000) {
      return coordsRef.current;
    }

    return new Promise((resolve) => {
      if (typeof window === "undefined" || !("geolocation" in navigator)) {
        if (!coordsRef.current) {
          setGpsStatus("Browser tidak mendukung Geolocation.");
        }
        resolve(coordsRef.current);
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          resolve(applyGeoPosition(pos));
        },
        (err) => {
          if (err.code === err.PERMISSION_DENIED) {
            if (!coordsRef.current) {
              setGpsStatus("Izin lokasi ditolak browser.");
            }
          } else if (!coordsRef.current) {
            setGpsStatus("Mencari sinyal GPS presisi...");
          }
          resolve(coordsRef.current);
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
      );
    });
  }, [applyGeoPosition, applySampleFix]);

  const pushMyLocation = useCallback(async (force = false) => {
    if (!isJoined) return;
    if (typeof document !== "undefined" && document.visibilityState !== "visible" && !force) {
      return;
    }
    const nowMs = Date.now();
    const adaptiveMs = getAdaptiveRadarIntervalMs(coordsRef.current?.speedMps);
    if (!force && nowMs - lastPushAtRef.current < adaptiveMs) {
      return;
    }
    lastPushAtRef.current = nowMs;
    setSyncing(true);
    try {
      const coords = await getBrowserCoords();
      const prevSent = lastSentCoordsRef.current;
      const movedEnough =
        !prevSent ||
        !coords ||
        Math.abs(coords.lat - prevSent.lat) >= 0.000045 ||
        Math.abs(coords.lng - prevSent.lng) >= 0.000045;
      const keepAliveDue = nowMs - lastPatchAtRef.current >= 15_000;

      if (coords && (force || movedEnough || keepAliveDue)) {
        const res = await fetch(`/api/tours/${tourId}/radar`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lat: coords.lat, lng: coords.lng }),
        });
        if (res.ok) {
          lastSentCoordsRef.current = { lat: coords.lat, lng: coords.lng };
          lastPatchAtRef.current = Date.now();
          if (typeof window !== "undefined") {
            (window as Window & { __ludoRadarTabLastPushAt?: number }).__ludoRadarTabLastPushAt =
              Date.now();
          }
          await fetchRadarParticipants();
        }
      } else {
        if (typeof window !== "undefined" && coords) {
          (window as Window & { __ludoRadarTabLastPushAt?: number }).__ludoRadarTabLastPushAt =
            Date.now();
        }
        await fetchRadarParticipants();
      }
    } finally {
      setSyncing(false);
    }
  }, [isJoined, getBrowserCoords, tourId, fetchRadarParticipants]);

  // Pisahkan rendering UI peta (pause saat app tidak resumed/visible) dari pelacakan background
  useEffect(() => {
    if (typeof document === "undefined") return;
    const handleVisibility = () => {
      const visible = document.visibilityState === "visible";
      setIsAppVisible(visible);
      if (visible) {
        if (isJoined) {
          void pushMyLocation(true);
        } else {
          void fetchRadarParticipants();
        }
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [isJoined, pushMyLocation, fetchRadarParticipants]);

  // Saat status Live Radar berubah (mulai / akhiri) di luar tab, langsung segarkan peserta peta agar merah/hijau responsif
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onRadarStatusChanged = () => {
      void fetchRadarParticipants();
    };
    window.addEventListener("ludo:radar-status-changed", onRadarStatusChanged);
    return () => {
      window.removeEventListener("ludo:radar-status-changed", onRadarStatusChanged);
    };
  }, [fetchRadarParticipants]);

  // Pantau GPS berkelanjutan (Native APK Fused+GPS sebagai sumber utama, atau Web Geolocation)
  useEffect(() => {
    if (isJoined && radarAlwaysOn && radarActive && !isCompleted) {
      fetch("/api/presence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ map_open: true, radar_active: true }),
      }).catch(() => undefined);
    }

    // Jika radar dijeda/dihentikan atau belum aktif, tetap poll posisi & status online/offline anggota lain tiap 3 detik
    if (!radarActive || !radarAlwaysOn || isCompleted) {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        void fetchRadarParticipants();
      }
      const passivePoll = setInterval(() => {
        if (typeof document === "undefined" || document.visibilityState === "visible") {
          void fetchRadarParticipants();
        }
      }, 3000);
      return () => clearInterval(passivePoll);
    }

    watchStartedAtRef.current = Date.now();
    let disposed = false;
    let watchId: number | null = null;
    let nativeLocHandle: { remove: () => Promise<void> | void } | null = null;

    // Pastikan background GPS Native APK aktif saat tab Live Radar dibuka (kecuali dihentikan manual atau touring selesai)
    const nativeRadar = getNativeRadarPlugin();
    if (!isCompleted && isJoined && nativeRadar && user?.tracking_token) {
      void nativeRadar.getPermissionStatus().then((st) => {
        if (st.stoppedManually) {
          if (radarAlwaysOn) {
            setRadarAlwaysOn(false);
          }
          return;
        }
        if (radarAlwaysOn && !st.serviceRunning && st.fineLocation) {
          void nativeRadar.startTracking({
            trackingToken: user.tracking_token!,
            serverUrl: window.location.origin,
            lat: coordsRef.current?.lat,
            lng: coordsRef.current?.lng,
            accuracy: coordsRef.current?.accuracy,
          });
        }
      }).catch(() => undefined);
    }

    // Untuk browser HP non-APK: aktifkan Wake Lock otomatis saat Live Radar aktif agar GPS tidak putus
    let localWakeLock: { released: boolean; release: () => Promise<void> } | null = null;
    const tryAcquireWebWakeLock = () => {
      if (
        nativeRadar ||
        typeof navigator === "undefined" ||
        !("wakeLock" in navigator) ||
        document.visibilityState !== "visible"
      ) {
        return;
      }
      const navWithWakeLock = navigator as Navigator & {
        wakeLock: {
          request: (type: "screen") => Promise<{
            released: boolean;
            release: () => Promise<void>;
          }>;
        };
      };
      void navWithWakeLock.wakeLock
        .request("screen")
        .then((sentinel) => {
          if (disposed) {
            void sentinel.release();
          } else {
            localWakeLock = sentinel;
          }
        })
        .catch(() => undefined);
    };
    const onWebVisibleWake = () => {
      if (document.visibilityState === "visible" && (!localWakeLock || localWakeLock.released)) {
        tryAcquireWebWakeLock();
      }
    };
    if (!nativeRadar && typeof document !== "undefined") {
      tryAcquireWebWakeLock();
      document.addEventListener("visibilitychange", onWebVisibleWake);
    }

    const onSharedGpsFix = (event: Event) => {
      const detail = (event as CustomEvent<GpsFixSample>).detail;
      if (detail && typeof detail.lat === "number" && typeof detail.lng === "number") {
        applySampleFix(detail.lat, detail.lng, detail.accuracy, detail.source ?? "browser");
      }
    };

    if (typeof window !== "undefined") {
      window.addEventListener("ludo:gps-fix", onSharedGpsFix);
    }

    if (isJoined && nativeRadar?.addListener) {
      try {
        const maybeHandle = nativeRadar.addListener("nativeLocationUpdate", (ev) => {
          if (typeof ev?.lat === "number" && typeof ev?.lng === "number") {
            applySampleFix(ev.lat, ev.lng, ev.accuracy, "native");
          }
        });
        void Promise.resolve(maybeHandle)
          .then((h) => {
            if (disposed) {
              void h?.remove?.();
            } else {
              nativeLocHandle = h ?? null;
            }
          })
          .catch(() => undefined);
      } catch {
        // Abaikan
      }
    }

    // Aktifkan watchPosition hanya saat layar peta aktif & terbuka agar lingkaran radar bergerak responsif seperti Google Maps dan otomatis mati saat layar dimatikan
    if (isJoined && isAppVisible && typeof window !== "undefined" && "geolocation" in navigator) {
      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          applyGeoPosition(pos);
        },
        (err) => {
          if (err.code === err.PERMISSION_DENIED && !coordsRef.current) {
            setGpsStatus("Izin lokasi ditolak browser.");
          }
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
      );
    }

    if (isJoined) {
      void pushMyLocation(true);
    } else if (typeof document === "undefined" || document.visibilityState === "visible") {
      void fetchRadarParticipants();
    }

    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        return;
      }
      if (isJoined) {
        void pushMyLocation(false);
      } else {
        void fetchRadarParticipants();
      }
    }, 2000);

    return () => {
      disposed = true;
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onWebVisibleWake);
      }
      if (localWakeLock && !localWakeLock.released) {
        void localWakeLock.release().catch(() => undefined);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("ludo:gps-fix", onSharedGpsFix);
      }
      try {
        void nativeLocHandle?.remove?.();
      } catch {
        // Abaikan
      }
      if (watchId !== null && typeof window !== "undefined" && "geolocation" in navigator) {
        navigator.geolocation.clearWatch(watchId);
      }
      clearInterval(interval);
    };
  }, [
    radarActive,
    isJoined,
    isCompleted,
    isAppVisible,
    user?.tracking_token,
    radarAlwaysOn,
    setRadarAlwaysOn,
    applyGeoPosition,
    applySampleFix,
    pushMyLocation,
    fetchRadarParticipants,
  ]);

  const handleSendSos = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!isJoined || sendingSos) return;

    const issueLabel =
      selectedPreset === "__CUSTOM__" ? customIssue.trim() : selectedPreset;
    if (!issueLabel) {
      showToast("Tulis jenis kendala Anda terlebih dahulu.", "error");
      return;
    }

    setSendingSos(true);
    try {
      const coords = await getBrowserCoords();
      const message = customNote.trim()
        ? `${issueLabel} - ${customNote.trim()}`
        : issueLabel;

      const payload: {
        is_sos: boolean;
        sos_message: string;
        lat?: number;
        lng?: number;
      } = {
        is_sos: true,
        sos_message: message,
      };
      if (coords) {
        payload.lat = coords.lat;
        payload.lng = coords.lng;
      }

      const res = await fetch(`/api/tours/${tourId}/radar`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data?.error ?? "Gagal mengirim sinyal SOS.", "error");
        return;
      }

      await fetchRadarParticipants();
      setSosModalOpen(false);
      setCustomNote("");
      showToast(
        "Sinyal SOS Darurat terkirim ke seluruh anggota rombongan!",
        "warning"
      );
    } catch {
      showToast("Gagal mengirim SOS. Periksa koneksi internet Anda.", "error");
    } finally {
      setSendingSos(false);
    }
  };

  const handleClearSos = async () => {
    if (!isJoined || sendingSos) return;
    const ok = await confirmAction({
      title: "Matikan Status SOS?",
      description:
        "Pastikan kendala di jalan sudah aman ditangani. Tanda darurat Anda di peta rombongan akan dihilangkan.",
      confirmLabel: "Ya, Kondisi Aman",
    });
    if (!ok) return;

    setSendingSos(true);
    try {
      const res = await fetch(`/api/tours/${tourId}/radar`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_sos: false }),
      });
      if (!res.ok) {
        showToast("Gagal mematikan status SOS.", "error");
        return;
      }
      await fetchRadarParticipants();
      showToast("Status SOS berhasil dimatikan. Tetap hati-hati di jalan!", "success");
    } catch {
      showToast("Koneksi gagal saat mematikan SOS.", "error");
    } finally {
      setSendingSos(false);
    }
  };

  const openWhatsAppSos = (sosRider: ParticipantItem) => {
    const text = buildSosWhatsAppText({
      tourTitle,
      tourCode,
      riderName: sosRider.name,
      motorType: sosRider.motor_type,
      phone: sosRider.phone,
      sosMessage: sosRider.sos_message || "Butuh Bantuan",
      lat: sosRider.lat,
      lng: sosRider.lng,
    });
    window.open(
      `https://wa.me/?text=${encodeURIComponent(text)}`,
      "_blank",
      "noopener,noreferrer"
    );
  };

  return (
    <div className="space-y-4">
      {/* Banner Peringatan SOS Aktif */}
      {sosList.length > 0 && (
        <div className="rounded-2xl border border-red-500/70 bg-gradient-to-r from-red-950/90 to-obsidian-900 p-4 shadow-sos">
          <div className="flex items-center gap-2 text-sm font-extrabold text-red-300">
            <AlertTriangle className="h-5 w-5 animate-pulse text-red-400" />
            <span>PERINGATAN DARURAT ({sosList.length} RIDER)</span>
          </div>
          <div className="mt-3 space-y-2.5">
            {sosList.map((sosRider) => (
              <div
                key={sosRider.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/40 bg-obsidian-950/70 p-3 text-xs"
              >
                <div>
                  <p className="font-bold text-white">
                    {sosRider.name}{" "}
                    <span className="font-normal text-zinc-400">
                      ({sosRider.motor_type} • {sosRider.role})
                    </span>
                  </p>
                  <p className="mt-0.5 font-semibold text-red-300">
                    Kendala: {sosRider.sos_message || "Darurat"}
                  </p>
                  <p className="mt-0.5 text-zinc-400">
                    Update: {formatRelativeTime(sosRider.updated_at)}
                    {sosRider.lat !== null && sosRider.lng !== null
                      ? ` • (${sosRider.lat}, ${sosRider.lng})`
                      : ""}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {sosRider.lat !== null && sosRider.lng !== null && (
                    <a
                      href={`https://www.google.com/maps?q=${sosRider.lat},${sosRider.lng}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-lg border border-zinc-700 bg-obsidian-800 px-3 py-1.5 font-semibold text-zinc-100 transition hover:border-orange-500/50"
                    >
                      Buka Maps
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => openWhatsAppSos(sosRider)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white transition hover:bg-emerald-500"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    Bagikan ke WA
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Panel Kontrol Radar & Tombol SOS */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-obsidian-900 p-4 lg:col-span-2">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  radarActive
                    ? "animate-pulse bg-emerald-400"
                    : "bg-zinc-500"
                }`}
              />
              <span className="text-sm font-bold text-white">
                {radarActive
                  ? "Live Radar Aktif (Adaptif 3 Detik)"
                  : "Live Radar Dijeda"}
              </span>
            </div>
            <p className="flex items-center gap-1.5 text-xs text-zinc-400">
              <LocateFixed className="h-3.5 w-3.5 text-orange-400" />
              <span>{isJoined ? gpsStatus : "Gabung rombongan untuk kirim lokasi Anda."}</span>
            </p>
            {lastSyncAt && (
              <p className="text-[11px] text-zinc-500">
                Sinkronisasi radar: {formatRelativeTime(lastSyncAt)}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const nextActive = !radarActive;
                setRadarActive(nextActive);
                if (!nextActive) {
                  fetch("/api/radar/heartbeat", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    keepalive: true,
                    body: JSON.stringify({
                      offline: true,
                      tracking_token: user?.tracking_token ?? undefined,
                    }),
                  }).catch(() => undefined);
                  setGpsStatus("Live Radar Dijeda (Offline)");
                } else {
                  if (!radarAlwaysOn) {
                    setRadarAlwaysOn(true);
                  }
                  void pushMyLocation(true);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-obsidian-800 px-3 py-2 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-700"
            >
              {radarActive ? (
                <>
                  <Pause className="h-3.5 w-3.5 text-amber-400" />
                  Jeda Radar
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 text-emerald-400" />
                  Aktifkan Radar
                </>
              )}
            </button>
            <button
              type="button"
              disabled={syncing}
              onClick={() => void (isJoined ? pushMyLocation(true) : fetchRadarParticipants())}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-obsidian-800 px-3 py-2 text-xs font-semibold text-zinc-200 transition hover:border-orange-500/40 hover:text-orange-300 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
              Perbarui
            </button>
            {!isNativeApk && (
              <button
                type="button"
                onClick={() => void toggleWakeLock()}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  wakeLockActive
                    ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                    : "border-zinc-700 bg-obsidian-800 text-zinc-200 hover:border-orange-500/40 hover:text-orange-300"
                }`}
              >
                <Sun className="h-3.5 w-3.5" />
                {wakeLockActive ? "Layar Dijaga Nyala" : "Jaga Layar Nyala"}
              </button>
            )}
          </div>
        </div>

        {/* Kolom Kanan: Kontrol Live Radar Background + Tombol SOS / Darurat */}
        <div className="flex flex-col justify-center gap-3">
          <LiveRadarBackgroundCard
            disabled={isCompleted}
            onStarted={() => {
              setRadarActive(true);
              void pushMyLocation(true);
            }}
            onStopped={() => {
              setGpsStatus("Live Radar Background Dihentikan (Offline)");
            }}
          />

          <div className="flex flex-col justify-center rounded-2xl border border-zinc-800 bg-obsidian-900 p-4">
          {myParticipant?.is_sos ? (
            <button
              type="button"
              disabled={sendingSos}
              onClick={handleClearSos}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-emerald-500 disabled:opacity-50"
            >
              <CheckCircle2 className="h-5 w-5" />
              {sendingSos ? "Memproses..." : "Kendala Selesai / Matikan SOS"}
            </button>
          ) : (
            <button
              type="button"
              disabled={!isJoined}
              onClick={() => setSosModalOpen(true)}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-red-600 to-orange-600 px-4 py-3 text-sm font-extrabold tracking-wide text-white shadow-sos transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ShieldAlert className="h-5 w-5" />
              SOS / DARURAT
            </button>
          )}
          <p className="mt-1.5 text-center text-[11px] text-zinc-400">
            {isJoined
              ? "Kirim titik koordinat & kendala ke semua rider."
              : "Gabung rombongan untuk mengaktifkan tombol SOS."}
          </p>
          </div>
        </div>
      </div>

      {/* Bar Tujuan, Rute Terbaik, Lanjutkan Pulang & Selesaikan Perjalanan */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-obsidian-900 p-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            {returnMode ? (
              <Home className="h-4 w-4 text-emerald-400" />
            ) : (
              <Flag className="h-4 w-4 text-orange-400" />
            )}
            <span className="text-xs font-bold text-white sm:text-sm">
              {returnMode
                ? `Arah Pulang (Tikum): ${meetingPointName}`
                : `Tujuan Akhir: ${destinationName}`}
            </span>
            {returnMode && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                Mode Pulang
              </span>
            )}
            {isCompleted && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-zinc-600/60 bg-zinc-700/40 px-2 py-0.5 text-[11px] font-bold text-zinc-200">
                Perjalanan Selesai
              </span>
            )}
            {!isCompleted && routeInfo && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 text-[11px] font-bold text-sky-300">
                <Navigation className="h-3 w-3" />
                {routeInfo.distanceKm} km &bull; ~{routeInfo.durationMin} mnt
              </span>
            )}
          </div>
          <p className="text-[11px] text-zinc-400">
            {isCompleted
              ? "Perjalanan selesai. Petunjuk rute jalan dan penanda tujuan telah dihilangkan."
              : activeTargetLat !== null && activeTargetLng !== null
              ? `Koordinat ${returnMode ? "titik kumpul" : "tujuan"}: ${activeTargetLat.toFixed(
                  5
                )}, ${activeTargetLng.toFixed(5)} (garis biru menunjukkan rute jalan terbaik)`
              : isRoadCaptain
              ? "Titik lokasi tujuan belum dikunci. Tekan tombol di kanan untuk menandai di peta."
              : "Menunggu Road Captain menandai titik lokasi tujuan di peta."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isCompleted && activeTargetLat !== null && activeTargetLng !== null && (
            <a
              href={`https://www.google.com/maps/dir/?api=1&destination=${activeTargetLat},${activeTargetLng}&travelmode=driving`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 py-2 text-xs font-bold text-sky-300 transition hover:bg-sky-500 hover:text-white"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Rute Google Maps
            </a>
          )}

          {isRoadCaptain && (
            <>
              {!isCompleted && (
                <>
                  <button
                    type="button"
                    disabled={savingDest}
                    onClick={() =>
                      setPickMode((prev) =>
                        prev !== "none" ? "none" : returnMode ? "meeting" : "dest"
                      )
                    }
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
                      pickMode !== "none"
                        ? "bg-orange-600 text-white shadow-glow"
                        : "border border-orange-500/40 bg-orange-500/15 text-orange-300 hover:bg-orange-500 hover:text-white"
                    }`}
                  >
                    <Flag className="h-3.5 w-3.5" />
                    {savingDest
                      ? "Menyimpan..."
                      : pickMode !== "none"
                      ? "Batal Pilih Titik"
                      : returnMode
                      ? "Geser Titik Kumpul"
                      : destLat !== null
                      ? "Geser Titik Tujuan"
                      : "Tentukan Titik di Peta"}
                  </button>

                  <button
                    type="button"
                    disabled={returningHome || savingDest || finishingTrip}
                    onClick={() => void handleContinueHome()}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition disabled:opacity-50 ${
                      returnMode
                        ? "border border-amber-500/50 bg-amber-500/20 text-amber-200 hover:bg-amber-500 hover:text-obsidian-950"
                        : "border border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-600 hover:text-white"
                    }`}
                  >
                    <CornerDownLeft className="h-3.5 w-3.5" />
                    {returningHome
                      ? "Memproses..."
                      : returnMode
                      ? "Kembali ke Tujuan Awal"
                      : "Lanjutkan Pulang"}
                  </button>
                </>
              )}

              <button
                type="button"
                disabled={finishingTrip || isCompleted}
                onClick={() => void handleFinishTrip()}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                  isCompleted
                    ? "border border-zinc-700 bg-zinc-800 text-zinc-400"
                    : "border border-red-500/50 bg-gradient-to-r from-orange-600 to-red-600 text-white shadow-glow hover:brightness-110"
                }`}
              >
                <FlagOff className="h-3.5 w-3.5" />
                {finishingTrip
                  ? "Menyelesaikan..."
                  : isCompleted
                  ? "Perjalanan Selesai"
                  : "Selesaikan Perjalanan"}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Peta Leaflet */}
      <RadarMap
        participants={liveParticipants}
        currentUserId={currentUserId}
        meHeadingDeg={liveMeFix?.heading ?? null}
        meAccuracyMeters={liveMeFix?.accuracy ?? null}
        destination={isCompleted ? null : destinationProp}
        isRoadCaptain={isRoadCaptain}
        isCompleted={isCompleted}
        hasSavedDest={destLat !== null}
        isReturnModeActive={returnMode}
        savingDest={savingDest}
        returningHome={returningHome}
        pickDestinationMode={pickMode !== "none"}
        pickModePrompt={
          pickMode === "meeting"
            ? "Ketuk lokasi Titik Kumpul Pertama di peta"
            : "Ketuk titik lokasi tujuan akhir di peta"
        }
        renderPaused={!isAppVisible}
        onTogglePickMode={() =>
          setPickMode((prev) =>
            prev !== "none" ? "none" : returnMode ? "meeting" : "dest"
          )
        }
        onContinueHome={() => void handleContinueHome()}
        onPickDestination={(lat, lng) => void handleSaveMapPin(lat, lng)}
        onRouteInfo={setRouteInfo}
      />

      {/* Legenda Ring Peta */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-zinc-800/80 bg-obsidian-900/70 px-4 py-3 text-xs text-zinc-300">
        <span className="font-semibold text-zinc-400">Legenda Marker:</span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3.5 w-3.5 rounded-full border-2 border-emerald-500 bg-obsidian-950" /> Ring Hijau (Online)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3.5 w-3.5 rounded-full border-2 border-red-500 bg-obsidian-950" /> Ring Merah (Offline)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3.5 w-3.5 rounded-full border-2 border-blue-500 bg-obsidian-950" /> Ring Luar Biru (Road Captain)
        </span>
        <span className="inline-flex items-center gap-1.5 text-orange-300">
          ★ Titik Tujuan
        </span>
        <span className="inline-flex items-center gap-1.5 text-emerald-300">
          ⌂ Titik Kumpul (Pulang)
        </span>
        <span className="inline-flex items-center gap-1.5 text-red-300">
          <span className="h-3 w-3 rounded-full bg-red-600" /> SOS Darurat
        </span>
      </div>

      {/* Info Mode Background Layar Mati */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-orange-500/30 bg-obsidian-900/90 px-4 py-3 text-xs">
        <span className="text-zinc-300">
          Mau GPS tetap aktif saat layar HP dimatikan atau aplikasi ditutup? Gunakan{" "}
          <strong>APK Android</strong> atau <strong>OwnTracks iPhone</strong>.
        </span>
        <Link
          href="/profile#background-radar"
          className="rounded-xl bg-orange-500/15 px-3 py-1.5 font-bold text-orange-300 transition hover:bg-orange-500 hover:text-white"
        >
          Atur Background GPS &rarr;
        </Link>
      </div>

      {/* Modal Pilih Kendala SOS */}
      {sosModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[105] flex items-end justify-center bg-black/80 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={() => setSosModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-t-2xl border border-red-500/40 bg-obsidian-900 p-5 shadow-2xl sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <div className="flex items-center gap-2 text-red-400">
                <ShieldAlert className="h-5 w-5" />
                <h3 className="text-base font-extrabold text-white">
                  Kirim Sinyal Darurat (SOS)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSosModalOpen(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSendSos} className="mt-4 space-y-4">
              <div>
                <p className="mb-2 text-xs font-semibold text-zinc-300">
                  Pilih Jenis Kendala:
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {SOS_PRESETS.map((preset) => {
                    const active = selectedPreset === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setSelectedPreset(preset)}
                        className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                          active
                            ? "border-red-500 bg-red-500/20 text-red-200"
                            : "border-zinc-700 bg-obsidian-950 text-zinc-300 hover:border-zinc-600"
                        }`}
                      >
                        {preset}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setSelectedPreset("__CUSTOM__")}
                    className={`col-span-2 rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                      selectedPreset === "__CUSTOM__"
                        ? "border-red-500 bg-red-500/20 text-red-200"
                        : "border-zinc-700 bg-obsidian-950 text-zinc-300 hover:border-zinc-600"
                    }`}
                  >
                    + Ketik Jenis Kendala Sendiri
                  </button>
                </div>

                {selectedPreset === "__CUSTOM__" && (
                  <div className="mt-2.5">
                    <input
                      type="text"
                      required
                      maxLength={80}
                      value={customIssue}
                      onChange={(e) => setCustomIssue(e.target.value)}
                      placeholder="Tulis kendala Anda (contoh: Rantai Putus / Kampas Rem Habis)"
                      className="w-full rounded-xl border border-red-500/60 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-red-500 focus:outline-none"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-zinc-300">
                  Catatan Tambahan (Opsional)
                </label>
                <input
                  type="text"
                  maxLength={100}
                  value={customNote}
                  onChange={(e) => setCustomNote(e.target.value)}
                  placeholder="Contoh: Dekat Indomaret Lembang, butuh pompa/tambal"
                  className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-red-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setSosModalOpen(false)}
                  className="rounded-xl border border-zinc-700 bg-obsidian-800 px-4 py-2.5 text-sm font-medium text-zinc-300"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={sendingSos}
                  className="rounded-xl bg-red-600 px-5 py-2.5 text-sm font-extrabold text-white shadow-sos transition hover:bg-red-500 disabled:opacity-60"
                >
                  {sendingSos ? "Mengirim SOS..." : "KIRIM SOS SEKARANG"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
