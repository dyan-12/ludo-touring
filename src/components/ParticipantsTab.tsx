"use client";

import React, { useState } from "react";
import { Check, Crown, Phone, ShieldAlert, UserCheck, UserCog, X } from "lucide-react";
import {
  ARRIVAL_RADIUS_METERS,
  ROLE_META,
  TOUR_ROLES,
  calculateDistanceMeters,
  formatRelativeTime,
  type TourRole,
} from "@/lib/constants";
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
  phone: string;
  avatar_url?: string | null;
  is_online?: boolean;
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
}: ParticipantsTabProps) {
  const { showToast } = useApp();
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [verifyingId, setVerifyingId] = useState<number | null>(null);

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
          ? `${participant.name} resmi disetujui masuk rombongan!`
          : `Permintaan ${participant.name} ditolak.`,
        decision === "approved" ? "success" : "info"
      );
    } catch {
      showToast("Koneksi gagal saat memverifikasi.", "error");
    } finally {
      setVerifyingId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Panel Verifikasi Gabung Rombongan (Khusus Admin / Pembuat Acara) */}
      {isCreator && pendingParticipants.length > 0 && (
        <div className="rounded-2xl border border-amber-500/50 bg-amber-500/10 p-4">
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
                    {req.motor_type} • {req.phone}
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
              ? "Anda dapat memverifikasi peserta baru dan mengatur peran tiap rider di jalan."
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
                    {/* Avatar dengan ring Road Captain biru + ring Online hijau / Offline merah */}
                    <div
                      className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${
                        isRoadCaptain ? "ring-2 ring-blue-500 ring-offset-2 ring-offset-obsidian-900" : ""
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
                        {p.motor_type} •{" "}
                        <span
                          className={
                            p.is_online
                              ? "font-semibold text-emerald-400"
                              : "font-semibold text-red-400"
                          }
                        >
                          {p.is_online ? "Online" : "Offline"}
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

                {p.is_sos && (
                  <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-200">
                    <ShieldAlert className="h-4 w-4 shrink-0 text-red-400" />
                    <span>SOS AKTIF: {p.sos_message || "Butuh bantuan"}</span>
                  </div>
                )}

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 pt-3 text-xs">
                  <div className="flex items-center gap-3 text-zinc-400">
                    <a
                      href={`tel:${p.phone}`}
                      className="inline-flex items-center gap-1 text-zinc-300 transition hover:text-orange-400"
                    >
                      <Phone className="h-3.5 w-3.5" />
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

                  {isCreator && (
                    <div className="flex items-center gap-2">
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
            );
          })}
        </div>
      )}
    </div>
  );
}
