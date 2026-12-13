"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  Bike,
  Clock,
  ExternalLink,
  Info,
  Mail,
  MapPin,
  Phone,
  Radio,
  RefreshCw,
  Search,
  ShieldAlert,
  Smartphone,
} from "lucide-react";
import type { ParticipantItem } from "@/components/ParticipantsTab";
import { useApp } from "@/components/ToastProvider";
import { formatRelativeTime } from "@/lib/constants";

const RadarMap = dynamic(() => import("@/components/RadarMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[380px] items-center justify-center rounded-2xl border border-zinc-800 bg-obsidian-900 text-sm text-zinc-400 sm:h-[460px]">
      Memuat peta Hub Pencari...
    </div>
  ),
});

interface HubMember {
  id: number;
  name: string;
  username: string | null;
  email: string;
  motor_type: string;
  phone: string;
  avatar_url: string | null;
  lat: number | null;
  lng: number | null;
  is_online: boolean;
  last_seen_at: string | null;
  last_map_at: string | null;
  latest_location_at: string | null;
}

export default function HubPencariPage() {
  const { user, showToast } = useApp();
  const [members, setMembers] = useState<HubMember[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const loadHub = useCallback(
    async (silent = true) => {
      if (!silent) setSyncing(true);
      try {
        const res = await fetch("/api/radar/hub", { cache: "no-store" });
        const data = await res.json();
        if (!res.ok) {
          if (!silent) showToast(data?.error ?? "Gagal memuat Hub Pencari.", "error");
          return;
        }
        setMembers(data.members ?? []);
        setLastSyncedAt(data.synced_at ?? new Date().toISOString());
      } catch {
        if (!silent) showToast("Koneksi terganggu saat memuat Hub Pencari.", "error");
      } finally {
        setLoading(false);
        setSyncing(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    void loadHub(true);
  }, [loadHub]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(() => {
      void loadHub(true);
    }, 2000);
    return () => clearInterval(timer);
  }, [autoRefresh, loadHub]);

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = q
      ? members.filter(
          (m) =>
            m.email.toLowerCase().includes(q) ||
            (m.username ?? "").toLowerCase().includes(q) ||
            m.name.toLowerCase().includes(q) ||
            m.phone.toLowerCase().includes(q)
        )
      : members;

    if (selectedId) {
      return [...list].sort((a, b) =>
        a.id === selectedId ? -1 : b.id === selectedId ? 1 : 0
      );
    }
    return list;
  }, [members, searchQuery, selectedId]);

  const mapParticipants: ParticipantItem[] = useMemo(() => {
    const targetList =
      selectedId !== null
        ? filteredMembers.filter((m) => m.id === selectedId)
        : filteredMembers;

    return targetList.map((m) => ({
      id: m.id,
      tour_id: 0,
      user_id: m.id,
      name: m.name,
      motor_type: m.motor_type,
      phone: m.phone,
      avatar_url: m.avatar_url,
      role: "Member",
      approval_status: "approved",
      lat: m.lat,
      lng: m.lng,
      is_sos: false,
      sos_message: null,
      is_online: m.is_online,
      updated_at: m.latest_location_at ?? new Date().toISOString(),
    }));
  }, [filteredMembers, selectedId]);

  const onlineCount = members.filter((m) => m.is_online).length;
  const locatedCount = members.filter((m) => m.lat !== null && m.lng !== null).length;

  return (
    <div className="space-y-5">
      {/* Header Hub Pencari */}
      <section className="rounded-3xl border border-zinc-800 bg-obsidian-900 p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-300">
              <Radio className="h-3.5 w-3.5 animate-pulse" />
              HUB PENCARI • AUTO SYNC 2 DETIK
            </div>
            <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight text-white">
              Lacak Lokasi Member via Email
            </h1>
            <p className="mt-1 text-sm text-zinc-400">
              Cari email atau username rider untuk memantau posisi GPS langsung atau lokasi terakhir yang tersimpan di server.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAutoRefresh((v) => !v)}
              className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                autoRefresh
                  ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                  : "border-zinc-700 bg-obsidian-950 text-zinc-400"
              }`}
            >
              {autoRefresh ? "Auto 2 Detik: AKTIF" : "Auto 2 Detik: JEDA"}
            </button>
            <button
              type="button"
              disabled={syncing}
              onClick={() => void loadHub(false)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-obsidian-950 px-3.5 py-2 text-xs font-bold text-zinc-200 transition hover:border-orange-500/40"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Statistik & Search Email */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="relative sm:col-span-2">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSelectedId(null);
              }}
              placeholder="Ketik email terdaftar (contoh: nama@gmail.com), nama, atau username..."
              className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 py-2.5 pl-10 pr-4 text-sm text-white placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-obsidian-950 px-4 py-2 text-xs">
            <span className="text-zinc-400">
              Online:{" "}
              <strong className="text-emerald-400">
                {onlineCount}/{members.length}
              </strong>
            </span>
            <span className="text-zinc-400">
              Ada GPS: <strong className="text-orange-400">{locatedCount}</strong>
            </span>
            {lastSyncedAt && (
              <span className="hidden text-zinc-500 lg:inline">
                {formatRelativeTime(lastSyncedAt)}
              </span>
            )}
          </div>
        </div>

        {/* Penjelasan Teknis Transparan tentang Layar Mati vs HP Mati Total */}
        <div className="mt-4 flex flex-col gap-2 rounded-2xl border border-amber-500/25 bg-amber-500/5 p-3.5 text-xs text-zinc-300 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <p className="leading-relaxed">
              <strong>Mode Background:</strong> Saat layar HP dimatikan/dikunci, gunakan{" "}
              <strong>APK Android Ludo Touring</strong> atau <strong>OwnTracks iPhone</strong> agar GPS terus mengirim setiap 2 detik. Jika HP mati total/kehabisan baterai, peta tetap menyimpan dan menampilkan{" "}
              <strong>lokasi terakhir</strong> sebelum perangkat mati.
            </p>
          </div>
          <Link
            href="/profile#background-radar"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-orange-500/40 bg-orange-500/15 px-3 py-1.5 font-bold text-orange-300 hover:bg-orange-500 hover:text-white"
          >
            <Smartphone className="h-3.5 w-3.5" />
            Setup Background GPS
          </Link>
        </div>
      </section>

      {/* Peta Hub Pencari */}
      <RadarMap participants={mapParticipants} currentUserId={user?.id ?? null} />

      {selectedId !== null && (
        <div className="flex items-center justify-between rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          <span>Menampilkan fokus 1 member terpilih di peta.</span>
          <button
            type="button"
            onClick={() => setSelectedId(null)}
            className="rounded-lg bg-emerald-600 px-3 py-1 font-bold text-white"
          >
            Tampilkan Semua Member
          </button>
        </div>
      )}

      {/* Daftar Member Hub Pencari */}
      <section className="rounded-3xl border border-zinc-800 bg-obsidian-900 p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-bold text-white">
            Daftar Akun Terdaftar ({filteredMembers.length})
          </h2>
        </div>

        {loading ? (
          <div className="py-10 text-center text-sm text-zinc-400">
            Memuat data lokasi member...
          </div>
        ) : filteredMembers.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 py-10 text-center text-sm text-zinc-400">
            <ShieldAlert className="mx-auto mb-2 h-6 w-6 text-zinc-500" />
            Tidak ada member yang cocok dengan pencarian email / nama tersebut.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {filteredMembers.map((m) => {
              const hasCoords = m.lat !== null && m.lng !== null;
              const isSelected = selectedId === m.id;
              return (
                <div
                  key={m.id}
                  onClick={() => setSelectedId(isSelected ? null : m.id)}
                  className={`cursor-pointer rounded-2xl border p-4 transition ${
                    isSelected
                      ? "border-emerald-500/70 bg-emerald-500/10"
                      : "border-zinc-800 bg-obsidian-950/90 hover:border-zinc-700"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div
                        className={`flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 bg-obsidian-900 text-xs font-extrabold text-white ${
                          m.is_online ? "border-emerald-500" : "border-red-500"
                        }`}
                      >
                        {m.avatar_url ? (
                          <img
                            src={m.avatar_url}
                            alt={m.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          m.name.slice(0, 2).toUpperCase()
                        )}
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-white">
                            {m.name}
                          </span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                              m.is_online
                                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                                : "border-red-500/40 bg-red-500/15 text-red-300"
                            }`}
                          >
                            {m.is_online ? "Online" : "Offline"}
                          </span>
                        </div>
                        <p className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-400">
                          <Mail className="h-3 w-3 text-orange-400" />
                          <span className="truncate">{m.email}</span>
                        </p>
                      </div>
                    </div>

                    {hasCoords && (
                      <a
                        href={`https://www.google.com/maps?q=${m.lat},${m.lng}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-zinc-700 bg-obsidian-900 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-200 hover:border-orange-500/50 hover:text-orange-300"
                      >
                        <ExternalLink className="h-3 w-3" />
                        Google Maps
                      </a>
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-zinc-800/80 pt-2.5 text-[11px] text-zinc-400">
                    <span className="inline-flex items-center gap-1">
                      <Bike className="h-3 w-3 text-zinc-500" />
                      {m.motor_type}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Phone className="h-3 w-3 text-zinc-500" />
                      {m.phone}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3 text-zinc-500" />
                      {m.latest_location_at
                        ? `Update ${formatRelativeTime(m.latest_location_at)}`
                        : "Belum ada sinyal GPS"}
                    </span>
                    {hasCoords && (
                      <span className="inline-flex items-center gap-1 text-zinc-500">
                        <MapPin className="h-3 w-3" />
                        {m.lat!.toFixed(5)}, {m.lng!.toFixed(5)}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
