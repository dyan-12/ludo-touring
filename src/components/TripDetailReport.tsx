"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  Calendar,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  Flag,
  Gauge,
  MapPin,
  Receipt,
  UserCheck,
  Users,
  Wallet,
  X,
} from "lucide-react";
import {
  ARRIVAL_RADIUS_METERS,
  ROLE_META,
  calculateDistanceMeters,
  formatDateTimeID,
  formatRelativeTime,
  formatRupiah,
  type TourRole,
} from "@/lib/constants";
import type {
  ParticipationPaymentItem,
  PersonalExpenseItem,
  SettlementExpense,
  SettlementSummary,
} from "@/lib/settlements";
import type { ParticipantItem } from "./ParticipantsTab";

export interface CompletedTourInfo {
  id: number;
  tour_code: string;
  title: string;
  date: string;
  meeting_point: string;
  meeting_lat?: number | null;
  meeting_lng?: number | null;
  destination: string;
  dest_lat?: number | null;
  dest_lng?: number | null;
  distance_km: number;
  status: string;
}

interface TripDetailReportProps {
  tour: CompletedTourInfo;
  participants: ParticipantItem[];
  expenses: SettlementExpense[];
  contributions: ParticipationPaymentItem[];
  personalExpenses: PersonalExpenseItem[];
  settlement: SettlementSummary;
  onClose?: () => void;
  isModal?: boolean;
}

function getInitials(name: string): string {
  const parts = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "RD";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function TripDetailReport({
  tour,
  participants,
  expenses,
  contributions,
  personalExpenses,
  settlement,
  onClose,
  isModal = false,
}: TripDetailReportProps) {
  const [section, setSection] = useState<"members" | "expenses">("members");

  const participantByUserId = useMemo(() => {
    const map = new Map<number, ParticipantItem>();
    for (const p of participants) map.set(p.user_id, p);
    return map;
  }, [participants]);

  const totalPersonalAmount = useMemo(
    () => personalExpenses.reduce((sum, item) => sum + item.amount, 0),
    [personalExpenses]
  );

  const arrivedCount = useMemo(() => {
    if (tour.dest_lat == null || tour.dest_lng == null) return 0;
    return participants.filter(
      (p) =>
        p.lat !== null &&
        p.lng !== null &&
        calculateDistanceMeters(p.lat, p.lng, tour.dest_lat!, tour.dest_lng!) <=
          ARRIVAL_RADIUS_METERS
    ).length;
  }, [participants, tour.dest_lat, tour.dest_lng]);

  const content = (
    <div
      className={
        isModal
          ? "max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-t-3xl border border-zinc-800 bg-obsidian-900 p-5 shadow-2xl sm:rounded-3xl"
          : "rounded-3xl border border-emerald-500/35 bg-obsidian-900 p-4 sm:p-5"
      }
      onClick={(e) => e.stopPropagation()}
    >
      {/* Header Ringkasan Perjalanan */}
      <div className="flex items-start justify-between gap-3 border-b border-zinc-800 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Detail Perjalanan Selesai
            </span>
            <span className="rounded-lg border border-zinc-700 bg-obsidian-950 px-2 py-0.5 font-mono text-[11px] font-bold text-zinc-300">
              {tour.tour_code}
            </span>
          </div>
          <h2 className="text-lg font-extrabold text-white sm:text-xl">
            {tour.title}
          </h2>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-400">
            <span className="inline-flex items-center gap-1">
              <Calendar className="h-3.5 w-3.5 text-orange-400" />
              {formatDateTimeID(tour.date)}
            </span>
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5 text-amber-400" />
              {tour.meeting_point}
            </span>
            <span className="inline-flex items-center gap-1">
              <Flag className="h-3.5 w-3.5 text-emerald-400" />
              {tour.destination}
            </span>
            <span className="inline-flex items-center gap-1">
              <Gauge className="h-3.5 w-3.5 text-sky-400" />
              {tour.distance_km} km • {participants.length} rider
            </span>
          </div>
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup detail perjalanan"
            className="shrink-0 rounded-xl border border-zinc-700 bg-obsidian-800 p-2 text-zinc-300 transition hover:bg-zinc-700 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Kartu Statistik Singkat */}
      <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-2xl border border-zinc-800 bg-obsidian-950 p-3">
          <div className="text-[11px] font-semibold text-zinc-400">Total Rider</div>
          <div className="mt-0.5 text-base font-extrabold text-white">
            {participants.length} Member
          </div>
          {tour.dest_lat != null && tour.dest_lng != null && (
            <div className="text-[10px] text-emerald-400">
              {arrivedCount} sampai tujuan
            </div>
          )}
        </div>
        <div className="rounded-2xl border border-zinc-800 bg-obsidian-950 p-3">
          <div className="text-[11px] font-semibold text-zinc-400">Total Patungan</div>
          <div className="mt-0.5 text-base font-extrabold text-orange-300">
            {formatRupiah(settlement.total_amount)}
          </div>
          <div className="text-[10px] text-zinc-500">
            {expenses.length} catatan pengeluaran
          </div>
        </div>
        <div className="rounded-2xl border border-zinc-800 bg-obsidian-950 p-3">
          <div className="text-[11px] font-semibold text-zinc-400">Patungan / Orang</div>
          <div className="mt-0.5 text-base font-extrabold text-sky-300">
            {formatRupiah(settlement.per_person_share)}
          </div>
          <div className="text-[10px] text-zinc-500">
            Partisipasi: {formatRupiah(settlement.total_contributions)}
          </div>
        </div>
        <div className="rounded-2xl border border-zinc-800 bg-obsidian-950 p-3">
          <div className="text-[11px] font-semibold text-zinc-400">Pengeluaran Pribadi</div>
          <div className="mt-0.5 text-base font-extrabold text-violet-300">
            {formatRupiah(totalPersonalAmount)}
          </div>
          <div className="text-[10px] text-zinc-500">
            {personalExpenses.length} item pribadi
          </div>
        </div>
      </div>

      {/* Navigasi Bagian Detail */}
      <div className="mt-4 grid grid-cols-2 gap-2 rounded-2xl border border-zinc-800 bg-obsidian-950 p-1.5">
        <button
          type="button"
          onClick={() => setSection("members")}
          className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
            section === "members"
              ? "bg-orange-500 text-white shadow-glow"
              : "text-zinc-400 hover:bg-obsidian-800 hover:text-white"
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          Histori Perjalanan Member ({participants.length})
        </button>
        <button
          type="button"
          onClick={() => setSection("expenses")}
          className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
            section === "expenses"
              ? "bg-emerald-600 text-white shadow-glow"
              : "text-zinc-400 hover:bg-obsidian-800 hover:text-white"
          }`}
        >
          <Wallet className="h-3.5 w-3.5" />
          Histori Patungan ({expenses.length + contributions.length + personalExpenses.length})
        </button>
      </div>

      {/* Konten Tab 1: Histori Perjalanan Masing-Masing Member */}
      {section === "members" && (
        <div className="mt-4 space-y-2.5">
          {participants.length === 0 ? (
            <p className="rounded-2xl border border-zinc-800 bg-obsidian-950 p-4 text-center text-xs text-zinc-400">
              Belum ada histori peserta pada perjalanan ini.
            </p>
          ) : (
            participants.map((p) => {
              const roleMeta = ROLE_META[(p.role as TourRole) ?? "Member"] ?? ROLE_META.Member;
              const tandemPartner =
                p.tandem_mode === "member" && p.tandem_user_id
                  ? participantByUserId.get(p.tandem_user_id)
                  : null;
              const tandemLabel = tandemPartner
                ? `Boncengan dengan ${tandemPartner.name}`
                : p.tandem_name
                ? `Boncengan dengan ${p.tandem_name}`
                : "Sendiri (Solo Rider)";

              const distToDestM =
                p.lat !== null &&
                p.lng !== null &&
                tour.dest_lat != null &&
                tour.dest_lng != null
                  ? calculateDistanceMeters(p.lat, p.lng, tour.dest_lat, tour.dest_lng)
                  : null;
              const arrived =
                distToDestM !== null && distToDestM <= ARRIVAL_RADIUS_METERS;

              return (
                <div
                  key={p.id}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-zinc-800 bg-obsidian-950 p-3.5 sm:flex-row sm:items-center"
                >
                  <div className="flex items-start gap-3">
                    {p.avatar_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={p.avatar_url}
                        alt={p.name}
                        className="h-10 w-10 shrink-0 rounded-full border border-zinc-700 object-cover"
                      />
                    ) : (
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-zinc-700 bg-obsidian-800 text-xs font-extrabold text-white">
                        {getInitials(p.name)}
                      </div>
                    )}

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-bold text-white">{p.name}</span>
                        <span
                          className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${roleMeta.badgeClass}`}
                        >
                          {p.role}
                        </span>
                        {arrived && (
                          <span className="rounded-md border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                            ✓ Sampai Tujuan
                          </span>
                        )}
                        {p.is_sos && (
                          <span className="inline-flex items-center gap-1 rounded-md border border-red-500/50 bg-red-500/15 px-1.5 py-0.5 text-[10px] font-bold text-red-300">
                            <AlertTriangle className="h-2.5 w-2.5" />
                            SOS: {p.sos_message || "Kendala"}
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-zinc-400">
                        {p.tandem_motor || p.motor_type}
                        {p.plate_number ? ` • ${p.plate_number}` : ""} •{" "}
                        <span className="text-sky-300">{tandemLabel}</span>
                      </p>

                      <p className="text-[11px] text-zinc-500">
                        Update GPS terakhir: {formatDateTimeID(p.updated_at)} (
                        {formatRelativeTime(p.updated_at)})
                        {distToDestM !== null && !arrived
                          ? ` • Jarak ke tujuan ~${(distToDestM / 1000).toFixed(1)} km`
                          : ""}
                      </p>
                    </div>
                  </div>

                  {p.lat !== null && p.lng !== null ? (
                    <a
                      href={`https://www.google.com/maps?q=${p.lat},${p.lng}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-obsidian-900 px-3 py-2 text-xs font-semibold text-sky-300 transition hover:border-sky-500/50 hover:bg-sky-500/10"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Titik Terakhir
                    </a>
                  ) : (
                    <span className="shrink-0 text-[11px] text-zinc-500">
                      GPS belum tercatat
                    </span>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Konten Tab 2: Histori Pengeluaran & Patungan */}
      {section === "expenses" && (
        <div className="mt-4 space-y-4">
          {/* 1. Catatan Pengeluaran Rombongan */}
          <div className="space-y-2">
            <h3 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-orange-300">
              <Receipt className="h-3.5 w-3.5" />
              Histori Pengeluaran Patungan ({expenses.length})
            </h3>
            {expenses.length === 0 ? (
              <p className="rounded-xl border border-zinc-800 bg-obsidian-950 p-3 text-xs text-zinc-400">
                Tidak ada pengeluaran patungan tercatat.
              </p>
            ) : (
              <div className="space-y-1.5">
                {expenses.map((exp) => (
                  <div
                    key={exp.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-obsidian-950 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-white">{exp.title}</p>
                      <p className="text-[11px] text-zinc-400">
                        Ditalangi: <strong className="text-zinc-200">{exp.payer_name}</strong> •{" "}
                        {formatDateTimeID(exp.created_at)}
                      </p>
                    </div>
                    <span className="shrink-0 font-extrabold text-orange-300">
                      {formatRupiah(exp.amount)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 2. Histori Bayar Partisipasi */}
          {contributions.length > 0 && (
            <div className="space-y-2">
              <h3 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-300">
                <UserCheck className="h-3.5 w-3.5" />
                Histori Setor Partisipasi ({contributions.length})
              </h3>
              <div className="space-y-1.5">
                {contributions.map((pay) => (
                  <div
                    key={pay.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-obsidian-950 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-white">
                        {pay.from_name} &rarr; {pay.to_name}
                      </p>
                      <p className="text-[11px] text-zinc-400">
                        {pay.note ? `${pay.note} • ` : ""}
                        {formatDateTimeID(pay.created_at)}
                      </p>
                    </div>
                    <span className="shrink-0 font-extrabold text-emerald-300">
                      {formatRupiah(pay.amount)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 3. Histori Pengeluaran Pribadi */}
          {personalExpenses.length > 0 && (
            <div className="space-y-2">
              <h3 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-violet-300">
                <ClipboardList className="h-3.5 w-3.5" />
                Histori Pengeluaran Pribadi ({personalExpenses.length})
              </h3>
              <div className="space-y-1.5">
                {personalExpenses.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-obsidian-950 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-white">
                        {item.title}{" "}
                        <span className="font-normal text-zinc-400">
                          ({item.member_name})
                        </span>
                      </p>
                      <p className="text-[11px] text-zinc-400">
                        Dicatat: {item.created_by_name} • {formatDateTimeID(item.created_at)}
                      </p>
                    </div>
                    <span className="shrink-0 font-extrabold text-violet-300">
                      {formatRupiah(item.amount)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 4. Rekap Saldo & Transfer Penyelesaian Akhir */}
          <div className="space-y-2 rounded-2xl border border-zinc-800 bg-obsidian-950 p-3.5">
            <h3 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-sky-300">
              <ArrowRightLeft className="h-3.5 w-3.5" />
              Rekap Saldo &amp; Penyelesaian Patungan
            </h3>
            <div className="space-y-1.5">
              {settlement.balances.map((b) => (
                <div
                  key={b.user_id}
                  className="flex items-center justify-between text-xs"
                >
                  <span className="text-zinc-300">
                    {b.name}{" "}
                    <span className="text-[11px] text-zinc-500">
                      (talangi {formatRupiah(b.paid)})
                    </span>
                  </span>
                  <span
                    className={`font-bold ${
                      b.net > 0
                        ? "text-emerald-400"
                        : b.net < 0
                        ? "text-red-400"
                        : "text-zinc-400"
                    }`}
                  >
                    {b.net > 0
                      ? `+${formatRupiah(b.net)}`
                      : b.net < 0
                      ? `-${formatRupiah(Math.abs(b.net))}`
                      : "Lunas"}
                  </span>
                </div>
              ))}
            </div>
            {settlement.transfers.length > 0 && (
              <div className="mt-2 border-t border-zinc-800 pt-2 text-xs">
                <p className="mb-1 text-[11px] font-bold text-zinc-400">
                  Rincian Transfer Penyelesaian:
                </p>
                {settlement.transfers.map((tr, idx) => (
                  <p key={`${tr.from_user_id}-${tr.to_user_id}-${idx}`} className="text-zinc-200">
                    &bull; <strong>{tr.from_name}</strong> bayar ke{" "}
                    <strong>{tr.to_name}</strong>:{" "}
                    <span className="font-bold text-amber-300">
                      {formatRupiah(tr.amount)}
                    </span>
                  </p>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );

  if (!isModal) return content;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[100000] flex items-end justify-center bg-black/80 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      {content}
    </div>
  );
}
