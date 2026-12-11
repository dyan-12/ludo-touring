"use client";

import React, { useState } from "react";
import { Crown, Phone, ShieldAlert, UserCog } from "lucide-react";
import {
  ROLE_META,
  TOUR_ROLES,
  formatRelativeTime,
  type TourRole,
} from "@/lib/constants";
import { useApp } from "./ToastProvider";

export interface ParticipantItem {
  id: number;
  tour_id: number;
  user_id: number;
  role: string;
  lat: number | null;
  lng: number | null;
  is_sos: boolean;
  sos_message: string | null;
  updated_at: string;
  name: string;
  motor_type: string;
  phone: string;
}

interface ParticipantsTabProps {
  tourId: number;
  isCreator: boolean;
  currentUserId: number | null;
  participants: ParticipantItem[];
  onRoleUpdated: (participantId: number, newRole: TourRole) => void;
}

export function ParticipantsTab({
  tourId,
  isCreator,
  currentUserId,
  participants,
  onRoleUpdated,
}: ParticipantsTabProps) {
  const { showToast } = useApp();
  const [updatingId, setUpdatingId] = useState<number | null>(null);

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

  if (participants.length === 0) {
    return (
      <div className="rounded-2xl border border-zinc-800 bg-obsidian-900 p-8 text-center">
        <p className="text-sm text-zinc-400">
          Belum ada peserta yang bergabung dalam rombongan ini.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-800/80 bg-obsidian-900/70 px-4 py-3 text-xs text-zinc-400">
        <div className="flex items-center gap-2">
          <UserCog className="h-4 w-4 text-orange-400" />
          <span>
            {isCreator
              ? "Anda adalah Pembuat Acara. Anda dapat mengatur peran setiap rider di jalan."
              : "Daftar susunan rombongan. Hanya Pembuat Acara yang dapat mengubah peran."}
          </span>
        </div>
        <span className="font-semibold text-zinc-200">
          Total: {participants.length} rider
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {participants.map((p) => {
          const roleMeta = ROLE_META[p.role as TourRole] ?? ROLE_META.Member;
          const isMe = currentUserId === p.user_id;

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
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-sm font-bold text-white sm:text-base">
                      {p.name}
                    </h4>
                    {isMe && (
                      <span className="rounded-md bg-orange-500/20 px-1.5 py-0.5 text-[10px] font-bold text-orange-300">
                        ANDA
                      </span>
                    )}
                    {p.role === "Road Captain" && (
                      <Crown className="h-3.5 w-3.5 text-orange-400" />
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-zinc-400">{p.motor_type}</p>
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
    </div>
  );
}
