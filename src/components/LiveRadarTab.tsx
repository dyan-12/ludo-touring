"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Flag,
  LocateFixed,
  MessageCircle,
  Navigation,
  Pause,
  Play,
  Radio,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  X,
} from "lucide-react";
import { SOS_PRESETS, formatRelativeTime } from "@/lib/constants";
import { buildSosWhatsAppText } from "@/lib/settlements";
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

interface LiveRadarTabProps {
  tourId: number;
  tourTitle: string;
  tourCode: string;
  destinationName: string;
  destLat: number | null;
  destLng: number | null;
  isJoined: boolean;
  currentUserId: number | null;
  participants: ParticipantItem[];
  onParticipantsSynced: (participants: ParticipantItem[]) => void;
  onDestinationUpdated?: (next: {
    destination: string;
    dest_lat: number;
    dest_lng: number;
  }) => void;
}

export function LiveRadarTab({
  tourId,
  tourTitle,
  tourCode,
  destinationName,
  destLat,
  destLng,
  isJoined,
  currentUserId,
  participants,
  onParticipantsSynced,
  onDestinationUpdated,
}: LiveRadarTabProps) {
  const { showToast, confirmAction, wakeLockActive, toggleWakeLock } = useApp();
  const [radarActive, setRadarActive] = useState<boolean>(true);
  const [gpsStatus, setGpsStatus] = useState<string>("Menunggu izin GPS...");
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [syncing, setSyncing] = useState<boolean>(false);

  const [pickDestMode, setPickDestMode] = useState<boolean>(false);
  const [savingDest, setSavingDest] = useState<boolean>(false);
  const [routeInfo, setRouteInfo] = useState<RouteMetrics | null>(null);

  const [sosModalOpen, setSosModalOpen] = useState<boolean>(false);
  const [selectedPreset, setSelectedPreset] = useState<string>(SOS_PRESETS[0]);
  const [customIssue, setCustomIssue] = useState<string>("");
  const [customNote, setCustomNote] = useState<string>("");
  const [sendingSos, setSendingSos] = useState<boolean>(false);

  const coordsRef = useRef<{ lat: number; lng: number } | null>(null);

  const myParticipant = useMemo(
    () => participants.find((p) => p.user_id === currentUserId) ?? null,
    [participants, currentUserId]
  );
  const destinationProp = useMemo(
    () => ({
      name: destinationName,
      lat: destLat,
      lng: destLng,
    }),
    [destinationName, destLat, destLng]
  );
  const isRoadCaptain = myParticipant?.role === "Road Captain";

  const handleSaveDestination = useCallback(
    async (lat: number, lng: number) => {
      if (!isRoadCaptain || savingDest) return;
      setSavingDest(true);
      try {
        const res = await fetch(`/api/tours/${tourId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ dest_lat: lat, dest_lng: lng }),
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(
            data?.error ?? "Gagal menyimpan titik lokasi tujuan.",
            "error"
          );
          return;
        }
        onDestinationUpdated?.({
          destination: data.tour?.destination ?? destinationName,
          dest_lat: lat,
          dest_lng: lng,
        });
        setPickDestMode(false);
        showToast(
          "Titik lokasi tujuan & rute terbaik berhasil diperbarui!",
          "success"
        );
      } catch {
        showToast("Koneksi gagal saat menyimpan titik tujuan.", "error");
      } finally {
        setSavingDest(false);
      }
    },
    [
      isRoadCaptain,
      savingDest,
      tourId,
      showToast,
      onDestinationUpdated,
      destinationName,
    ]
  );

  const sosList = useMemo(
    () => participants.filter((p) => p.is_sos),
    [participants]
  );

  const fetchRadarParticipants = useCallback(async () => {
    try {
      const res = await fetch(`/api/tours/${tourId}/radar`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data?.participants)) {
        onParticipantsSynced(data.participants);
        setLastSyncAt(new Date().toISOString());
      }
    } catch {
      // Abaikan error sementara saat polling
    }
  }, [tourId, onParticipantsSynced]);

  const getBrowserCoords = useCallback((): Promise<{
    lat: number;
    lng: number;
  } | null> => {
    return new Promise((resolve) => {
      if (typeof window === "undefined" || !("geolocation" in navigator)) {
        setGpsStatus("Browser tidak mendukung Geolocation.");
        resolve(null);
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const next = {
            lat: Number(pos.coords.latitude.toFixed(6)),
            lng: Number(pos.coords.longitude.toFixed(6)),
          };
          coordsRef.current = next;
          setGpsStatus(`Terkunci (${next.lat}, ${next.lng})`);
          resolve(next);
        },
        (err) => {
          if (err.code === err.PERMISSION_DENIED) {
            setGpsStatus("Izin lokasi ditolak browser.");
          } else {
            setGpsStatus("Sinyal GPS sedang lemah.");
          }
          resolve(coordsRef.current);
        },
        { enableHighAccuracy: true, timeout: 4500, maximumAge: 3000 }
      );
    });
  }, []);

  const pushMyLocation = useCallback(async () => {
    if (!isJoined) return;
    setSyncing(true);
    try {
      const coords = await getBrowserCoords();
      if (coords) {
        const res = await fetch(`/api/tours/${tourId}/radar`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lat: coords.lat, lng: coords.lng }),
        });
        if (res.ok) {
          await fetchRadarParticipants();
        }
      } else {
        await fetchRadarParticipants();
      }
    } finally {
      setSyncing(false);
    }
  }, [isJoined, getBrowserCoords, tourId, fetchRadarParticipants]);

  // Sinkronisasi otomatis setiap 2 detik saat layar Live Radar dibuka
  useEffect(() => {
    if (isJoined) {
      fetch("/api/presence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ map_open: true }),
      }).catch(() => undefined);
    }

    if (!radarActive) return;

    if (isJoined) {
      void pushMyLocation();
    } else {
      void fetchRadarParticipants();
    }

    const interval = setInterval(() => {
      if (isJoined) {
        void pushMyLocation();
      } else {
        void fetchRadarParticipants();
      }
    }, 2000);

    return () => clearInterval(interval);
  }, [radarActive, isJoined, pushMyLocation, fetchRadarParticipants]);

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
                  ? "Live Radar Aktif (Auto 2 Detik)"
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
              onClick={() => setRadarActive((prev) => !prev)}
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
              onClick={() => void (isJoined ? pushMyLocation() : fetchRadarParticipants())}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-obsidian-800 px-3 py-2 text-xs font-semibold text-zinc-200 transition hover:border-orange-500/40 hover:text-orange-300 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
              Perbarui
            </button>
            <button
              type="button"
              onClick={() => void toggleWakeLock()}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                wakeLockActive
                  ? "border-orange-500/60 bg-orange-500/15 text-orange-300"
                  : "border-zinc-700 bg-obsidian-800 text-zinc-200 hover:bg-zinc-700"
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
              {wakeLockActive ? "Layar Terjaga" : "Jaga Layar Nyala"}
            </button>
          </div>
        </div>

        {/* Tombol SOS / Darurat */}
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

      {/* Bar Tujuan & Rute Terbaik (Khusus Road Captain tentukan titik tujuan) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-obsidian-900 p-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Flag className="h-4 w-4 text-orange-400" />
            <span className="text-xs font-bold text-white sm:text-sm">
              Tujuan Akhir: {destinationName}
            </span>
            {routeInfo && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 text-[11px] font-bold text-sky-300">
                <Navigation className="h-3 w-3" />
                {routeInfo.distanceKm} km &bull; ~{routeInfo.durationMin} mnt
              </span>
            )}
          </div>
          <p className="text-[11px] text-zinc-400">
            {destLat !== null && destLng !== null
              ? `Koordinat tujuan: ${destLat.toFixed(5)}, ${destLng.toFixed(5)} (garis biru menunjukkan rute jalan terbaik)`
              : isRoadCaptain
              ? "Titik lokasi tujuan belum dikunci. Tekan tombol di kanan untuk menandai di peta."
              : "Menunggu Road Captain menandai titik lokasi tujuan di peta."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {destLat !== null && destLng !== null && (
            <a
              href={`https://www.google.com/maps/dir/?api=1&destination=${destLat},${destLng}&travelmode=driving`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 py-2 text-xs font-bold text-sky-300 transition hover:bg-sky-500 hover:text-white"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Rute Google Maps
            </a>
          )}

          {isRoadCaptain && (
            <button
              type="button"
              disabled={savingDest}
              onClick={() => setPickDestMode((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
                pickDestMode
                  ? "bg-orange-600 text-white shadow-glow"
                  : "border border-orange-500/40 bg-orange-500/15 text-orange-300 hover:bg-orange-500 hover:text-white"
              }`}
            >
              <Flag className="h-3.5 w-3.5" />
              {savingDest
                ? "Menyimpan..."
                : pickDestMode
                ? "Batal Pilih Titik"
                : destLat !== null
                ? "Geser Titik Tujuan"
                : "Tentukan Titik di Peta"}
            </button>
          )}
        </div>
      </div>

      {/* Peta Leaflet */}
      <RadarMap
        participants={participants}
        currentUserId={currentUserId}
        destination={destinationProp}
        isRoadCaptain={isRoadCaptain}
        pickDestinationMode={pickDestMode}
        onPickDestination={(lat, lng) => void handleSaveDestination(lat, lng)}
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
