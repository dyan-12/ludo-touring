"use client";

import React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Clock,
  Flag,
  Gauge,
  Lock,
  MapPin,
  Users,
} from "lucide-react";
import {
  ROLE_META,
  STATUS_META,
  formatDateTimeID,
  type TourRole,
  type TourStatus,
} from "@/lib/constants";
import { prefetchCachedJson } from "@/lib/cache";

export interface TourListItem {
  id: number;
  tour_code: string;
  title: string;
  date: string;
  meeting_point: string;
  destination: string;
  distance_km: number;
  status: string;
  created_by: number;
  creator_name: string;
  participant_count: number;
  pending_count?: number;
  sos_count: number;
  is_joined: boolean;
  my_role: string | null;
  my_approval_status?: string | null;
}

interface TourCardProps {
  tour: TourListItem;
  isAdmin?: boolean;
  joiningId: number | null;
  onJoin: (tourId: number) => void;
}

export function TourCard({
  tour,
  isAdmin = false,
  joiningId,
  onJoin,
}: TourCardProps) {
  const statusMeta =
    STATUS_META[tour.status as TourStatus] ?? STATUS_META.upcoming;
  const roleMeta = tour.my_role
    ? ROLE_META[tour.my_role as TourRole] ?? ROLE_META.Member
    : null;
  const isJoining = joiningId === tour.id;
  const isPending = tour.my_approval_status === "pending";
  const isRejected = tour.my_approval_status === "rejected";
  const canOpenDetail = tour.is_joined || isAdmin;
  const handleWarmTour = () => {
    if (canOpenDetail) {
      prefetchCachedJson(`tour:${tour.id}`, `/api/tours/${tour.id}`);
    }
  };

  return (
    <article
      onMouseEnter={handleWarmTour}
      onTouchStart={handleWarmTour}
      className="group flex flex-col justify-between rounded-2xl border border-zinc-800/90 bg-obsidian-900 p-4 transition-colors duration-150 hover:border-orange-500/40 hover:bg-obsidian-850 sm:p-5"
    >
      <div>
        {/* Header Badges */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-lg border border-zinc-700/80 bg-obsidian-950 px-2 py-0.5 font-mono text-[11px] font-semibold text-zinc-300">
              {tour.tour_code}
            </span>
            <span
              className={`rounded-lg border px-2 py-0.5 text-[11px] font-semibold ${statusMeta.badgeClass}`}
            >
              {statusMeta.label}
            </span>
            {tour.sos_count > 0 && canOpenDetail && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-red-500/50 bg-red-500/15 px-2 py-0.5 text-[11px] font-bold text-red-300">
                <AlertTriangle className="h-3 w-3" />
                {tour.sos_count} SOS
              </span>
            )}
          </div>

          {roleMeta && tour.my_role ? (
            <span
              className={`rounded-lg border px-2 py-0.5 text-[11px] font-semibold ${roleMeta.badgeClass}`}
            >
              {tour.my_role}
            </span>
          ) : isPending ? (
            <span className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
              <Clock className="h-3 w-3" />
              Menunggu ACC Admin
            </span>
          ) : null}
        </div>

        {/* Title */}
        <Link href={`/tours/${tour.id}`} prefetch={true} className="mt-3 block">
          <h3 className="text-base font-bold leading-snug text-zinc-100 transition group-hover:text-orange-400 sm:text-lg">
            {tour.title}
          </h3>
        </Link>

        {/* Info Rows */}
        <div className="mt-3 space-y-2 text-xs text-zinc-300 sm:text-sm">
          <div className="flex items-start gap-2">
            <Calendar className="mt-0.5 h-4 w-4 shrink-0 text-orange-400" />
            <span>{formatDateTimeID(tour.date)}</span>
          </div>
          <div className="flex items-start gap-2">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <span>
              <strong className="font-medium text-zinc-400">Tikum:</strong>{" "}
              {tour.meeting_point}
            </span>
          </div>
          <div className="flex items-start gap-2">
            <Flag className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <span>
              <strong className="font-medium text-zinc-400">Tujuan:</strong>{" "}
              {tour.destination}
            </span>
          </div>
        </div>
      </div>

      {/* Footer Meta & Actions */}
      <div className="mt-4 border-t border-zinc-800/80 pt-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1 font-medium text-zinc-200">
              <Gauge className="h-3.5 w-3.5 text-orange-400" />
              {tour.distance_km} km
            </span>
            <span className="inline-flex items-center gap-1 font-medium text-zinc-200">
              <Users className="h-3.5 w-3.5 text-sky-400" />
              {tour.participant_count} rider
            </span>
          </div>
          <span className="text-[11px] text-zinc-500">
            Kapten: {tour.creator_name}
          </span>
        </div>

        <div className="mt-3 flex items-center gap-2">
          {!tour.is_joined && !isPending && (
            <button
              type="button"
              disabled={isJoining}
              onClick={() => onJoin(tour.id)}
              className="flex-1 rounded-xl border border-orange-500/40 bg-orange-500/15 px-3 py-2 text-xs font-bold text-orange-300 transition hover:bg-orange-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm"
            >
              {isJoining
                ? "Mengirim..."
                : isRejected
                ? "Ajukan Gabung Lagi"
                : "Gabung Rombongan"}
            </button>
          )}

          {isPending && (
            <span className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-300">
              <Clock className="h-3.5 w-3.5" />
              Verifikasi Admin...
            </span>
          )}

          {canOpenDetail ? (
            <Link
              href={`/tours/${tour.id}`}
              prefetch={true}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-obsidian-800 px-3 py-2 text-xs font-semibold text-zinc-100 transition hover:bg-zinc-700 sm:text-sm"
            >
              <span>
                {tour.status === "completed" ? "Detail Perjalanan" : "Buka Radar & Detail"}
              </span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          ) : (
            <Link
              href={`/tours/${tour.id}`}
              prefetch={true}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-obsidian-950 px-3 py-2 text-xs font-medium text-zinc-400 transition hover:text-zinc-200"
            >
              <Lock className="h-3.5 w-3.5" />
              <span>Terkunci</span>
            </Link>
          )}
        </div>
      </div>
    </article>
  );
}
