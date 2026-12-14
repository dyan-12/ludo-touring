"use client";

import React, { useEffect, useState } from "react";
import { Bike, Check, Crown, MessageCircle, ShieldAlert, UserCheck, UserCog, Users, X } from "lucide-react";
import {
  ARRIVAL_RADIUS_METERS,
  ROLE_META,
  TOUR_ROLES,
  calculateDistanceMeters,
  formatRelativeTime,
  type TourRole,
} from "@/lib/constants";
import { normalizeWhatsAppTarget } from "@/lib/validators";
import { useApp } from "./ToastProvider";

export interface ParticipantItem {
  id: number;
  tour_id: number;
  user_id: number;
  role: string;
  approval_status?: string;
  lat: number | null;
  lng: number | null;
  is_sos: boolean;
  sos_message: string | null;
  updated_at: string;
  name: string;
  motor_type: string;
  plate_number?: string | null;
  phone: string;
  avatar_url?: string | null;
  is_online?: boolean;
  raw_online?: boolean;
  tandem_mode?: string;
  tandem_user_id?: number | null;
  tandem_name?: string | null;
  tandem_partner_avatar?: string | null;
  tandem_partner_online?: boolean;
  tandem_motor?: string | null;
  tandem_via_partner?: boolean;
}

interface DirectoryMember {
  id: number;
  name: string;
  motor_type: string;
  plate_number?: string | null;
}

interface ParticipantsTabProps {
  tourId: number;
  isCreator: boolean;
  currentUserId: number | null;
  participants: ParticipantItem[];
  pendingParticipants?: ParticipantItem[];
  destLat?: number | null;
  destLng?: number | null;
  onRoleUpdated: (participantId: number, newRole: TourRole) => void;
  onVerificationHandled?: (
    participantId: number,
    decision: "approved" | "rejected"
  ) => void;
  onParticipantsUpdated?: (participants: ParticipantItem[]) => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "RD";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function ParticipantsTab({
  tourId,
  isCreator,
  currentUserId,
  participants,
  pendingParticipants = [],
  destLat = null,
  destLng = null,
  onRoleUpdated,
  onVerificationHandled,
  onParticipantsUpdated,
}: ParticipantsTabProps) {
  const { showToast } = useApp();
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [verifyingId, setVerifyingId] = useState<number | null>(null);

  // Modal Boncengan
  const [tandemTarget, setTandemTarget] = useState<ParticipantItem | null>(null);
  const [tandemMode, setTandemMode] = useState<"solo" | "member" | "custom">("solo");
  const [tandemPartnerId, setTandemPartnerId] = useState<string>("");
  const [tandemCustomName, setTandemCustomName] = useState<string>("");
  const [tandemMotor, setTandemMotor] = useState<string>("");
  const [savingTandem, setSavingTandem] = useState<boolean>(false);
  const [directoryMembers, setDirectoryMembers] = useState<DirectoryMember[]>([]);

  useEffect(() => {
    if (!tandemTarget) return;
    fetch("/api/members/directory", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.members)) {
          setDirectoryMembers(d.members);
        }
      })
      .catch(() => undefined);
  }, [tandemTarget]);

  const openTandemModal = (p: ParticipantItem) => {
    const mode =
      p.tandem_mode === "member" || p.tandem_mode === "custom"
        ? p.tandem_mode
        : "solo";
    setTandemTarget(p);
    setTandemMode(mode);
    setTandemPartnerId(p.tandem_user_id ? String(p.tandem_user_id) : "");
    setTandemCustomName(mode === "custom" ? p.tandem_name ?? "" : "");
    const defaultMotor = p.plate_number
      ? `${p.motor_type} Plat ${p.plate_number}`
      : p.motor_type;
    setTandemMotor(p.tandem_motor || defaultMotor);
  };

  const handleSaveTandem = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!tandemTarget || savingTandem) return;

    if (tandemMode === "member" && !tandemPartnerId) {
      showToast("Pilih member pasangan boncengan terlebih dahulu.", "warning");
      return;
    }
    if (tandemMode === "custom" && !tandemCustomName.trim()) {
      showToast("Ketik nama pasangan boncengan terlebih dahulu.", "warning");
      return;
    }

    setSavingTandem(true);
    try {
      const res = await fetch(
        `/api/tours/${tourId}/participants/${tandemTarget.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tandem_mode: tandemMode,
            tandem_user_id:
              tandemMode === "member" ? Number(tandemPartnerId) : null,
            tandem_name:
              tandemMode === "custom" ? tandemCustomName.trim() : null,
            tandem_motor: tandemMotor.trim() || null,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        showToast(data?.error ?? "Gagal menyimpan pengaturan boncengan.", "error");
        return;
      }
      if (Array.isArray(data?.participants)) {
        onParticipantsUpdated?.(data.participants);
      }
      setTandemTarget(null);
      showToast("Pengaturan boncengan berhasil disimpan!", "success");
    } catch {
      showToast("Koneksi gagal saat menyimpan boncengan.", "error");
    } finally {
      setSavingTandem(false);
    }
  };

  const handleRoleChange = async (participantId: number, newRole: TourRole) => {
    if (!isCreator || updatingId !== null) return;
    const prevItem = participants.find((p) => p.id === participantId);
    if (!prevItem || prevItem.role === newRole) return;

    const previousRole = prevItem.role as TourRole;
    onRoleUpdated(participantId, newRole);
    setUpdatingId(participantId);

    try {
      const res = await fetch(
        `/api/tours/${tourId}/participants/${participantId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ role: newRole }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        onRoleUpdated(participantId, previousRole);
        showToast(data?.error ?? "Gagal mengubah peran peserta.", "error");
        return;
      }
      showToast(
        `Peran ${prevItem.name} diubah menjadi ${newRole}.`,
        "success"
      );
    } catch {
      onRoleUpdated(participantId, previousRole);
      showToast("Koneksi gagal saat memperbarui peran.", "error");
    } finally {
      setUpdatingId(null);
    }
  };

  const handleVerify = async (
    participant: ParticipantItem,
    decision: "approved" | "rejected"
  ) => {
    if (!isCreator || verifyingId !== null) return;
    setVerifyingId(participant.id);
    onVerificationHandled?.(participant.id, decision);

    try {
      const res = await fetch(
        `/api/tours/${tourId}/participants/${participant.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ approval_status: decision }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        showToast(data?.error ?? "Gagal memverifikasi peserta.", "error");
        return;
      }
      showToast(
        decision === "approved"
          ? `${participant.name} disetujui masuk rombongan!`
          : `Permintaan gabung ${participant.name} ditolak.`,
        decision === "approved" ? "success" : "info"
      );
    } catch {
      showToast("Koneksi gagal saat memverifikasi peserta.", "error");
    } finally {
      setVerifyingId(null);
    }
  };

  const selectableMembers = directoryMembers.filter(
    (m) => tandemTarget && m.id !== tandemTarget.user_id
  );

  return (
    <div className="space-y-4">
      {isCreator && pendingParticipants.length > 0 && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-amber-300">
            <UserCheck className="h-4 w-4" />
            <span>
              Permintaan Gabung Menunggu Verifikasi ({pendingParticipants.length})
            </span>
          </div>
          <div className="mt-3 space-y-2.5">
            {pendingParticipants.map((req) => (
              <div
                key={req.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-obsidian-950/80 p-3"
              >
                <div>
                  <p className="text-sm font-bold text-white">{req.name}</p>
                  <p className="text-xs text-zinc-400">
                    {req.motor_type} •{" "}
                    <a
                      href={
                        normalizeWhatsAppTarget(req.phone)
                          ? `https://wa.me/${normalizeWhatsAppTarget(req.phone)}`
                          : `tel:${req.phone}`
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-emerald-400 hover:underline"
                    >
                      {req.phone}
                    </a>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={verifyingId === req.id}
                    onClick={() => void handleVerify(req, "approved")}
                    className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    <Check className="h-3.5 w-3.5" />
                    ACC / Setujui
                  </button>
                  <button
                    type="button"
                    disabled={verifyingId === req.id}
                    onClick={() => void handleVerify(req, "rejected")}
                    className="inline-flex items-center gap-1 rounded-xl border border-red-500/40 bg-red-500/15 px-3 py-1.5 text-xs font-bold text-red-300 hover:bg-red-600 hover:text-white disabled:opacity-50"
                  >
                    <X className="h-3.5 w-3.5" />
                    Tolak
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-800/80 bg-obsidian-900/70 px-4 py-3 text-xs text-zinc-400">
        <div className="flex items-center gap-2">
          <UserCog className="h-4 w-4 text-orange-400" />
          <span>
            {isCreator
              ? "Anda dapat memverifikasi peserta baru, mengatur peran, dan boncengan."
              : "Daftar susunan rombongan terverifikasi."}
          </span>
        </div>
        <span className="font-semibold text-zinc-200">
          Total: {participants.length} rider
        </span>
      </div>

      {participants.length === 0 ? (
        <div className="rounded-2xl border border-zinc-800 bg-obsidian-900 p-8 text-center">
          <p className="text-sm text-zinc-400">
            Belum ada peserta terverifikasi dalam rombongan ini.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {participants.map((p) => {
            const roleMeta = ROLE_META[p.role as TourRole] ?? ROLE_META.Member;
            const isMe = currentUserId === p.user_id;
            const isRoadCaptain = p.role === "Road Captain";
            const hasArrived =
              destLat !== null &&
              destLng !== null &&
              p.lat !== null &&
              p.lng !== null &&
              calculateDistanceMeters(p.lat, p.lng, destLat, destLng) <=
                ARRIVAL_RADIUS_METERS;
            const isTandem =
              (p.tandem_mode === "member" || p.tandem_mode === "custom") &&
              Boolean(p.tandem_name);
            const soloMotorLabel =
              p.tandem_motor ||
              (p.plate_number
                ? `${p.motor_type} Plat ${p.plate_number}`
                : p.motor_type);
            const waTarget = normalizeWhatsAppTarget(p.phone);
            const waHref = waTarget
              ? `https://wa.me/${waTarget}`
              : `tel:${p.phone}`;
            const canEditTandem = isMe || isCreator;

            return (
              <div
                key={p.id}
                className={`rounded-2xl border p-4 transition ${
                  p.is_sos
                    ? "border-red-500/60 bg-red-950/20 shadow-sos"
                    : isMe
                    ? "border-orange-500/40 bg-obsidian-900"
                    : "border-zinc-800/90 bg-obsidian-900"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <div
                      className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${
                        isRoadCaptain
                          ? "ring-2 ring-blue-500 ring-offset-2 ring-offset-obsidian-900"
                          : ""
                      }`}
                    >
                      <div
                        className={`flex h-full w-full items-center justify-center overflow-hidden rounded-full border-2 bg-obsidian-950 text-xs font-extrabold text-white ${
                          p.is_online ? "border-emerald-500" : "border-red-500"
                        }`}
                      >
                        {p.avatar_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={p.avatar_url}
                            alt={p.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span>{getInitials(p.name)}</span>
                        )}
                      </div>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h4 className="text-sm font-bold text-white sm:text-base">
                          {p.name}
                        </h4>
                        {isMe && (
                          <span className="rounded-md bg-orange-500/20 px-1.5 py-0.5 text-[10px] font-bold text-orange-300">
                            ANDA
                          </span>
                        )}
                        {isRoadCaptain && (
                          <Crown className="h-3.5 w-3.5 text-blue-400" />
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-zinc-400">
                        {p.motor_type}
                        {p.plate_number ? ` (${p.plate_number})` : ""} •{" "}
                        <span
                          className={
                            p.is_online
                              ? "font-semibold text-emerald-400"
                              : "font-semibold text-red-400"
                          }
                        >
                          {p.is_online
                            ? p.tandem_via_partner
                              ? `Online (Radar ${p.tandem_name?.split(" ")[0]})`
                              : "Online"
                            : "Offline"}
                        </span>
                        {hasArrived && (
                          <span className="ml-1.5 inline-flex items-center gap-0.5 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                            ✓ Sudah Sampai
                          </span>
                        )}
                      </p>
                    </div>
                  </div>

                  <span
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${roleMeta.badgeClass}`}
                  >
                    {p.role}
                  </span>
                </div>

                {isTandem ? (
                  <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-xs text-sky-200">
                    <Users className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                    <span className="truncate">
                      <strong>{p.name}</strong> boncengan dengan{" "}
                      <strong>{p.tandem_name}</strong>
                      {p.tandem_motor ? ` • Motor ${p.tandem_motor}` : ""}
                    </span>
                  </div>
                ) : (
                  <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-zinc-800 bg-obsidian-950/75 px-3 py-1.5 text-xs text-zinc-300">
                    <Bike className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                    <span className="truncate">
                      <strong>{p.name}</strong> <strong>Sendiri</strong>
                      {soloMotorLabel ? ` • Motor ${soloMotorLabel}` : ""}
                    </span>
                  </div>
                )}

                {p.is_sos && (
                  <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-200">
                    <ShieldAlert className="h-4 w-4 shrink-0 text-red-400" />
                    <span>SOS AKTIF: {p.sos_message || "Butuh bantuan"}</span>
                  </div>
                )}

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 pt-3 text-xs">
                  <div className="flex items-center gap-3 text-zinc-400">
                    <a
                      href={waHref}
                      target={waTarget ? "_blank" : undefined}
                      rel={waTarget ? "noopener noreferrer" : undefined}
                      title="Hubungi via WhatsApp"
                      className="inline-flex items-center gap-1.5 font-medium text-emerald-400 transition hover:text-emerald-300 hover:underline"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      {p.phone}
                    </a>
                    <span>•</span>
                    <span>
                      GPS:{" "}
                      {p.lat !== null && p.lng !== null
                        ? formatRelativeTime(p.updated_at)
                        : "Belum aktif"}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {canEditTandem && (
                      <button
                        type="button"
                        onClick={() => openTandemModal(p)}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                          isTandem
                            ? "border-sky-500/50 bg-sky-500/15 text-sky-300 hover:bg-sky-500/25"
                            : "border-zinc-700 bg-obsidian-950 text-zinc-200 hover:border-orange-500/50 hover:text-orange-300"
                        }`}
                      >
                        <Bike className="h-3.5 w-3.5" />
                        {isTandem ? "Boncengan" : "Sendiri"}
                      </button>
                    )}

                    {isCreator && (
                      <div className="flex items-center gap-1.5">
                        <label
                          htmlFor={`role-${p.id}`}
                          className="text-[11px] font-medium text-zinc-400"
                        >
                          Peran:
                        </label>
                        <select
                          id={`role-${p.id}`}
                          disabled={updatingId === p.id}
                          value={p.role}
                          onChange={(e) =>
                            handleRoleChange(p.id, e.target.value as TourRole)
                          }
                          className="rounded-lg border border-zinc-700 bg-obsidian-950 px-2.5 py-1 text-xs font-semibold text-zinc-100 focus:border-orange-500 focus:outline-none disabled:opacity-50"
                        >
                          {TOUR_ROLES.map((roleOption) => (
                            <option key={roleOption} value={roleOption}>
                              {roleOption}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Atur Boncengan */}
      {tandemTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[105] flex items-end justify-center bg-black/80 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={() => setTandemTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-t-3xl border border-zinc-800 bg-obsidian-900 p-5 shadow-2xl sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <div className="flex items-center gap-2">
                <Users className="h-5 w-5 text-sky-400" />
                <div>
                  <h3 className="text-base font-extrabold text-white">
                    Atur Boncengan — {tandemTarget.name}
                  </h3>
                  <p className="text-xs text-zinc-400">
                    Pilih berkendara sendiri atau berpasangan di satu motor
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTandemTarget(null)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveTandem} className="mt-4 space-y-3.5">
              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  onClick={() => setTandemMode("solo")}
                  className={`rounded-xl border px-3.5 py-2.5 text-left text-xs font-bold transition ${
                    tandemMode === "solo"
                      ? "border-orange-500 bg-orange-500/15 text-orange-200"
                      : "border-zinc-700 bg-obsidian-950 text-zinc-300"
                  }`}
                >
                  Sendiri (Solo Rider)
                </button>
                <button
                  type="button"
                  onClick={() => setTandemMode("member")}
                  className={`rounded-xl border px-3.5 py-2.5 text-left text-xs font-bold transition ${
                    tandemMode === "member"
                      ? "border-sky-500 bg-sky-500/15 text-sky-200"
                      : "border-zinc-700 bg-obsidian-950 text-zinc-300"
                  }`}
                >
                  Boncengan dengan Member Terdaftar (Gabung Lingkaran Live Radar)
                </button>
                <button
                  type="button"
                  onClick={() => setTandemMode("custom")}
                  className={`rounded-xl border px-3.5 py-2.5 text-left text-xs font-bold transition ${
                    tandemMode === "custom"
                      ? "border-emerald-500 bg-emerald-500/15 text-emerald-200"
                      : "border-zinc-700 bg-obsidian-950 text-zinc-300"
                  }`}
                >
                  Ketik Sendiri (Jika Pasangan Tidak Terdaftar di Akun)
                </button>
              </div>

              {tandemMode === "member" && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-zinc-300">
                    Pilih Pasangan Boncengan (Member Terdaftar)
                  </label>
                  <select
                    required
                    value={tandemPartnerId}
                    onChange={(e) => setTandemPartnerId(e.target.value)}
                    className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3 py-2.5 text-sm text-white focus:border-sky-500 focus:outline-none"
                  >
                    <option value="">-- Pilih Member --</option>
                    {selectableMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.motor_type}
                        {m.plate_number ? ` • ${m.plate_number}` : ""})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {tandemMode === "custom" && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-zinc-300">
                    Nama Pasangan Boncengan
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={tandemCustomName}
                    onChange={(e) => setTandemCustomName(e.target.value)}
                    placeholder="Contoh: Budi / Istri / Teman"
                    className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              )}

              {tandemMode !== "solo" && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-zinc-300">
                    Keterangan Motor &amp; Plat Nomor
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={tandemMotor}
                    onChange={(e) => setTandemMotor(e.target.value)}
                    placeholder="Contoh: NMAX Biru Plat BK 1234 AIW"
                    className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none"
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setTandemTarget(null)}
                  className="rounded-xl border border-zinc-700 bg-obsidian-800 px-4 py-2 text-xs font-semibold text-zinc-300"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingTandem}
                  className="rounded-xl bg-gradient-to-r from-orange-500 to-red-600 px-5 py-2 text-xs font-extrabold text-white shadow-glow disabled:opacity-50"
                >
                  {savingTandem ? "Menyimpan..." : "Simpan Boncengan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
