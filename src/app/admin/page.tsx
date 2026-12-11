"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarPlus,
  KeyRound,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { CreateTourModal } from "@/components/CreateTourModal";
import { useApp } from "@/components/ToastProvider";
import type { TourListItem } from "@/components/TourCard";
import { invalidateCacheByPrefix } from "@/lib/cache";
import {
  STATUS_META,
  TOUR_STATUSES,
  formatDateTimeID,
  formatRupiah,
  type TourStatus,
} from "@/lib/constants";

interface AdminMemberItem {
  id: number;
  name: string;
  username: string | null;
  email: string;
  motor_type: string;
  phone: string;
  role: string;
  created_at: string;
}

interface AdminTourItem {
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
  sos_count: number;
}

interface AdminOverviewData {
  metrics: {
    total_members: number;
    total_admins: number;
    total_tours: number;
    active_tours: number;
    active_sos: number;
    total_expenses: number;
  };
  members: AdminMemberItem[];
  tours: AdminTourItem[];
}

export default function AdminDashboardPage() {
  const { user, authLoading, showToast, confirmAction } = useApp();
  const [tab, setTab] = useState<"members" | "tours">("members");
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [memberSearch, setMemberSearch] = useState("");
  const [createTourOpen, setCreateTourOpen] = useState(false);

  // Form daftarkan member baru oleh Admin
  const [mName, setMName] = useState("");
  const [mUsername, setMUsername] = useState("");
  const [mEmail, setMEmail] = useState("");
  const [mPhone, setMPhone] = useState("");
  const [mMotor, setMMotor] = useState("");
  const [mPassword, setMPassword] = useState("");
  const [mRole, setMRole] = useState<"member" | "admin">("member");
  const [addingMember, setAddingMember] = useState(false);

  // Modal reset password member oleh Admin
  const [resetTarget, setResetTarget] = useState<AdminMemberItem | null>(null);
  const [resetPassValue, setResetPassValue] = useState("");
  const [resettingPass, setResettingPass] = useState(false);

  const loadOverview = useCallback(async (q = "") => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      const res = await fetch(`/api/admin/overview?${params.toString()}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) {
        showToast(json?.error ?? "Gagal memuat dashboard admin.", "error");
        return;
      }
      setData(json as AdminOverviewData);
    } catch {
      showToast("Koneksi gagal saat memuat data admin.", "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    if (user?.role === "admin") {
      void loadOverview();
    } else if (!authLoading) {
      setLoading(false);
    }
  }, [user, authLoading, loadOverview]);

  const handleRegisterMember = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (addingMember) return;

    setAddingMember(true);
    try {
      const res = await fetch("/api/admin/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: mName.trim(),
          username: mUsername.trim().toLowerCase(),
          email: mEmail.trim(),
          phone: mPhone.trim(),
          motor_type: mMotor.trim(),
          password: mPassword,
          role: mRole,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        showToast(json?.error ?? "Gagal mendaftarkan member.", "error");
        return;
      }

      showToast(`Member ${json.member.name} berhasil didaftarkan!`, "success");
      setMName("");
      setMUsername("");
      setMEmail("");
      setMPhone("");
      setMMotor("");
      setMPassword("");
      setMRole("member");
      await loadOverview(memberSearch);
    } catch {
      showToast("Koneksi gagal saat mendaftarkan member.", "error");
    } finally {
      setAddingMember(false);
    }
  };

  const handleToggleRole = async (member: AdminMemberItem) => {
    const nextRole = member.role === "admin" ? "member" : "admin";
    try {
      const res = await fetch(`/api/admin/members/${member.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: nextRole }),
      });
      const json = await res.json();
      if (!res.ok) {
        showToast(json?.error ?? "Gagal mengubah role member.", "error");
        return;
      }
      showToast(`${member.name} sekarang berstatus ${nextRole}.`, "success");
      await loadOverview(memberSearch);
    } catch {
      showToast("Koneksi gagal saat mengubah role.", "error");
    }
  };

  const handleResetMemberPassword = async (
    e: React.FormEvent<HTMLFormElement>
  ) => {
    e.preventDefault();
    if (!resetTarget || resettingPass) return;

    setResettingPass(true);
    try {
      const res = await fetch(`/api/admin/members/${resetTarget.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ new_password: resetPassValue }),
      });
      const json = await res.json();
      if (!res.ok) {
        showToast(json?.error ?? "Gagal mereset password.", "error");
        return;
      }
      showToast(`Password untuk ${resetTarget.name} berhasil direset!`, "success");
      setResetTarget(null);
      setResetPassValue("");
    } catch {
      showToast("Koneksi gagal saat mereset password.", "error");
    } finally {
      setResettingPass(false);
    }
  };

  const handleDeleteMember = async (member: AdminMemberItem) => {
    const ok = await confirmAction({
      title: `Hapus Akun ${member.name}?`,
      description:
        "Seluruh riwayat partisipasi dan pengeluaran member ini akan ikut terhapus.",
      confirmLabel: "Hapus Member",
      danger: true,
    });
    if (!ok) return;

    try {
      const res = await fetch(`/api/admin/members/${member.id}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) {
        showToast(json?.error ?? "Gagal menghapus member.", "error");
        return;
      }
      showToast(`Member ${member.name} telah dihapus.`, "info");
      await loadOverview(memberSearch);
    } catch {
      showToast("Koneksi gagal saat menghapus member.", "error");
    }
  };

  const handleUpdateTourStatus = async (tourId: number, status: TourStatus) => {
    try {
      const res = await fetch(`/api/tours/${tourId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const json = await res.json();
        showToast(json?.error ?? "Gagal ubah status touring.", "error");
        return;
      }
      invalidateCacheByPrefix("tours:");
      invalidateCacheByPrefix(`tour:${tourId}`);
      showToast("Status touring diperbarui.", "success");
      await loadOverview(memberSearch);
    } catch {
      showToast("Koneksi gagal saat memperbarui status.", "error");
    }
  };

  const handleDeleteTour = async (tour: AdminTourItem) => {
    const ok = await confirmAction({
      title: `Hapus Jadwal ${tour.tour_code}?`,
      description: `Hapus "${tour.title}" tujuan ${tour.destination}?`,
      confirmLabel: "Hapus Jadwal",
      danger: true,
    });
    if (!ok) return;

    try {
      const res = await fetch(`/api/tours/${tour.id}`, { method: "DELETE" });
      if (!res.ok) {
        showToast("Gagal menghapus jadwal touring.", "error");
        return;
      }
      invalidateCacheByPrefix("tours:");
      invalidateCacheByPrefix(`tour:${tour.id}`);
      showToast("Jadwal touring dihapus.", "info");
      await loadOverview(memberSearch);
    } catch {
      showToast("Koneksi gagal saat menghapus jadwal.", "error");
    }
  };

  const handleTourCreated = (_created: TourListItem) => {
    invalidateCacheByPrefix("tours:");
    void loadOverview(memberSearch);
  };

  if (authLoading || (loading && !data)) {
    return (
      <div className="space-y-4">
        <div className="h-32 animate-pulse rounded-3xl border border-zinc-800 bg-obsidian-900" />
        <div className="h-64 animate-pulse rounded-3xl border border-zinc-800 bg-obsidian-900" />
      </div>
    );
  }

  if (!user || user.role !== "admin") {
    return (
      <div className="mx-auto mt-8 max-w-md rounded-3xl border border-red-500/40 bg-obsidian-900 p-6 text-center">
        <Shield className="mx-auto h-10 w-10 text-red-400" />
        <h1 className="mt-3 text-lg font-extrabold text-white">
          Akses Khusus Akun Admin
        </h1>
        <p className="mt-1 text-xs text-zinc-400">
          Silakan masuk menggunakan akun Admin komunitas untuk mengelola member
          dan seluruh jadwal touring.
        </p>
        <Link
          href="/login"
          className="mt-4 inline-block rounded-xl bg-gradient-to-r from-orange-500 to-red-600 px-5 py-2.5 text-sm font-bold text-white"
        >
          Masuk Akun Admin
        </Link>
      </div>
    );
  }

  const metrics = data?.metrics ?? {
    total_members: 0,
    total_admins: 0,
    total_tours: 0,
    active_tours: 0,
    active_sos: 0,
    total_expenses: 0,
  };

  return (
    <div className="space-y-6">
      {/* Header Admin */}
      <section className="flex flex-col justify-between gap-4 rounded-3xl border border-amber-500/30 bg-gradient-to-br from-obsidian-900 via-obsidian-900 to-obsidian-950 p-5 sm:flex-row sm:items-center sm:p-6">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-amber-300">
            <Shield className="h-3.5 w-3.5" />
            Panel Kendali Admin Ludo Touring
          </span>
          <h1 className="mt-2 text-2xl font-extrabold text-white">
            Dashboard Administrasi Komunitas
          </h1>
          <p className="mt-1 text-xs text-zinc-400 sm:text-sm">
            Daftarkan member baru, reset password, atur peran, dan kelola semua
            jadwal & tujuan touring dari satu layar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadOverview(memberSearch)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-obsidian-800 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-700"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setCreateTourOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-red-600 px-4 py-2 text-xs font-bold text-white shadow-glow"
          >
            <CalendarPlus className="h-4 w-4" />
            Buat Jadwal Touring
          </button>
        </div>
      </section>

      {/* Grid Metrik 4 Kartu (2x2 di HP, 4 kolom di Desktop) */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-zinc-800 bg-obsidian-900 p-4">
          <p className="text-xs text-zinc-400">Total Member</p>
          <p className="mt-1 text-xl font-extrabold text-white">
            {metrics.total_members}{" "}
            <span className="text-xs font-medium text-amber-300">
              ({metrics.total_admins} admin)
            </span>
          </p>
        </div>
        <div className="rounded-2xl border border-orange-500/30 bg-obsidian-900 p-4">
          <p className="text-xs text-orange-300">Jadwal Aktif / Total</p>
          <p className="mt-1 text-xl font-extrabold text-orange-400">
            {metrics.active_tours}{" "}
            <span className="text-xs font-medium text-zinc-400">
              / {metrics.total_tours}
            </span>
          </p>
        </div>
        <div className="rounded-2xl border border-zinc-800 bg-obsidian-900 p-4">
          <p className="text-xs text-zinc-400">SOS Sedang Aktif</p>
          <p
            className={`mt-1 text-xl font-extrabold ${
              metrics.active_sos > 0 ? "text-red-400" : "text-emerald-400"
            }`}
          >
            {metrics.active_sos} rider
          </p>
        </div>
        <div className="rounded-2xl border border-zinc-800 bg-obsidian-900 p-4">
          <p className="text-xs text-zinc-400">Akumulasi Patungan</p>
          <p className="mt-1 text-lg font-extrabold text-white sm:text-xl">
            {formatRupiah(metrics.total_expenses)}
          </p>
        </div>
      </section>

      {/* Tab Switcher */}
      <div className="grid grid-cols-2 gap-2 rounded-2xl border border-zinc-800 bg-obsidian-900 p-1.5">
        <button
          type="button"
          onClick={() => setTab("members")}
          className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold transition sm:text-sm ${
            tab === "members"
              ? "bg-orange-500 text-white shadow-glow"
              : "text-zinc-400 hover:bg-obsidian-800 hover:text-white"
          }`}
        >
          <Users className="h-4 w-4" />
          Pendaftaran & Data Member
        </button>
        <button
          type="button"
          onClick={() => setTab("tours")}
          className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold transition sm:text-sm ${
            tab === "tours"
              ? "bg-orange-500 text-white shadow-glow"
              : "text-zinc-400 hover:bg-obsidian-800 hover:text-white"
          }`}
        >
          <CalendarPlus className="h-4 w-4" />
          Jadwal & Tujuan Touring
        </button>
      </div>

      {tab === "members" && (
        <div className="space-y-5">
          {/* Form Daftarkan Member Baru */}
          <form
            onSubmit={handleRegisterMember}
            className="rounded-2xl border border-zinc-800 bg-obsidian-900 p-4 sm:p-5"
          >
            <h2 className="flex items-center gap-2 text-sm font-bold text-white sm:text-base">
              <UserPlus className="h-4 w-4 text-orange-400" />
              Daftarkan Member Baru
            </h2>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <input
                type="text"
                required
                value={mName}
                onChange={(e) => setMName(e.target.value)}
                placeholder="Nama Lengkap"
                className="rounded-xl border border-zinc-700 bg-obsidian-950 px-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none"
              />
              <input
                type="text"
                required
                value={mUsername}
                onChange={(e) =>
                  setMUsername(
                    e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, "")
                  )
                }
                placeholder="Username (contoh: andi.biker)"
                className="rounded-xl border border-zinc-700 bg-obsidian-950 px-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none"
              />
              <input
                type="email"
                required
                value={mEmail}
                onChange={(e) => setMEmail(e.target.value)}
                placeholder="Email"
                className="rounded-xl border border-zinc-700 bg-obsidian-950 px-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none"
              />
              <input
                type="tel"
                required
                value={mPhone}
                onChange={(e) => setMPhone(e.target.value)}
                placeholder="No. WhatsApp (0812...)"
                className="rounded-xl border border-zinc-700 bg-obsidian-950 px-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none"
              />
              <input
                type="text"
                required
                value={mMotor}
                onChange={(e) => setMMotor(e.target.value)}
                placeholder="Jenis Motor (NMAX 155)"
                className="rounded-xl border border-zinc-700 bg-obsidian-950 px-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none"
              />
              <input
                type="password"
                required
                minLength={6}
                value={mPassword}
                onChange={(e) => setMPassword(e.target.value)}
                placeholder="Password Awal (min 6)"
                className="rounded-xl border border-zinc-700 bg-obsidian-950 px-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none"
              />
              <select
                value={mRole}
                onChange={(e) =>
                  setMRole(e.target.value === "admin" ? "admin" : "member")
                }
                className="rounded-xl border border-zinc-700 bg-obsidian-950 px-3 py-2 text-sm text-white focus:border-orange-500 focus:outline-none"
              >
                <option value="member">Role: Member</option>
                <option value="admin">Role: Admin</option>
              </select>
              <button
                type="submit"
                disabled={addingMember}
                className="rounded-xl bg-gradient-to-r from-orange-500 to-red-600 px-4 py-2 text-sm font-bold text-white transition hover:brightness-110 disabled:opacity-50"
              >
                {addingMember ? "Mendaftarkan..." : "Tambah Member"}
              </button>
            </div>
          </form>

          {/* Pencarian & Daftar Member */}
          <div className="rounded-2xl border border-zinc-800 bg-obsidian-900 p-4 sm:p-5">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <h3 className="text-sm font-bold text-white">
                Daftar Akun Member ({data?.members.length ?? 0})
              </h3>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void loadOverview(memberSearch);
                }}
                className="flex items-center gap-2"
              >
                <div className="relative flex-1 sm:w-64">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="text"
                    value={memberSearch}
                    onChange={(e) => setMemberSearch(e.target.value)}
                    placeholder="Cari nama, username, motor..."
                    className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 py-1.5 pl-9 pr-3 text-xs text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="rounded-xl border border-zinc-700 bg-obsidian-800 px-3 py-1.5 text-xs font-semibold text-zinc-200"
                >
                  Cari
                </button>
              </form>
            </div>

            <div className="mt-4 overflow-x-auto rounded-xl border border-zinc-800">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-zinc-800 bg-obsidian-950 text-[10px] font-semibold uppercase text-zinc-400 sm:text-xs">
                    <th className="px-3 py-2.5">Rider & Username</th>
                    <th className="px-3 py-2.5">Kontak & Motor</th>
                    <th className="px-3 py-2.5">Role</th>
                    <th className="px-3 py-2.5 text-right">Aksi Admin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70 text-[11px] sm:text-xs">
                  {(data?.members ?? []).map((m) => (
                    <tr key={m.id} className="hover:bg-obsidian-850/60">
                      <td className="px-3 py-2.5 align-top">
                        <div className="font-bold text-white">{m.name}</div>
                        <div className="font-mono text-orange-300">
                          @{m.username || "-"}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 align-top text-zinc-300">
                        <div>{m.motor_type}</div>
                        <div className="text-zinc-400">
                          {m.phone} • {m.email}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <button
                          type="button"
                          onClick={() => void handleToggleRole(m)}
                          className={`rounded-lg border px-2 py-0.5 font-bold uppercase ${
                            m.role === "admin"
                              ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                              : "border-zinc-700 bg-obsidian-950 text-zinc-300"
                          }`}
                        >
                          {m.role}
                        </button>
                      </td>
                      <td className="px-3 py-2.5 text-right align-top">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(m);
                              setResetPassValue("");
                            }}
                            title="Reset Password Member"
                            className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-obsidian-800 px-2 py-1 text-[11px] font-semibold text-zinc-200 hover:border-orange-500/50"
                          >
                            <KeyRound className="h-3 w-3 text-orange-400" />
                            Reset
                          </button>
                          {m.id !== user.id && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteMember(m)}
                              title="Hapus Member"
                              className="rounded-lg p-1.5 text-zinc-400 hover:bg-red-500/15 hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === "tours" && (
        <div className="space-y-3">
          {(data?.tours ?? []).map((t) => {
            const st = STATUS_META[t.status as TourStatus] ?? STATUS_META.upcoming;
            return (
              <div
                key={t.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-zinc-800 bg-obsidian-900 p-4 sm:flex-row sm:items-center"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-obsidian-950 px-2 py-0.5 font-mono text-[11px] font-bold text-zinc-300">
                      {t.tour_code}
                    </span>
                    <span
                      className={`rounded border px-2 py-0.5 text-[11px] font-bold ${st.badgeClass}`}
                    >
                      {st.label}
                    </span>
                    <span className="text-xs text-zinc-400">
                      {t.participant_count} rider • {t.distance_km} km
                    </span>
                  </div>
                  <h3 className="text-sm font-bold text-white sm:text-base">
                    {t.title}
                  </h3>
                  <p className="text-xs text-zinc-400">
                    Tikum: {t.meeting_point} &rarr; Tujuan: {t.destination} (
                    {formatDateTimeID(t.date)})
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={t.status}
                    onChange={(e) =>
                      void handleUpdateTourStatus(t.id, e.target.value as TourStatus)
                    }
                    className="rounded-xl border border-zinc-700 bg-obsidian-950 px-2.5 py-1.5 text-xs font-semibold text-zinc-100"
                  >
                    {TOUR_STATUSES.map((opt) => (
                      <option key={opt} value={opt}>
                        {STATUS_META[opt].label}
                      </option>
                    ))}
                  </select>

                  <Link
                    href={`/tours/${t.id}`}
                    className="inline-flex items-center gap-1 rounded-xl bg-obsidian-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-zinc-700"
                  >
                    Detail
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>

                  <button
                    type="button"
                    onClick={() => void handleDeleteTour(t)}
                    className="rounded-xl border border-red-500/40 bg-red-500/10 p-1.5 text-red-300 hover:bg-red-600 hover:text-white"
                    aria-label="Hapus jadwal"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Reset Password Member */}
      {resetTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[105] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setResetTarget(null)}
        >
          <form
            onSubmit={handleResetMemberPassword}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-obsidian-900 p-5 shadow-2xl"
          >
            <h3 className="text-base font-bold text-white">
              Reset Password: {resetTarget.name}
            </h3>
            <p className="mt-1 text-xs text-zinc-400">
              Masukkan password baru minimal 6 karakter untuk member ini.
            </p>
            <input
              type="password"
              required
              minLength={6}
              value={resetPassValue}
              onChange={(e) => setResetPassValue(e.target.value)}
              placeholder="Password baru"
              className="mt-4 w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white focus:border-orange-500 focus:outline-none"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="rounded-xl border border-zinc-700 bg-obsidian-800 px-3.5 py-2 text-xs font-semibold text-zinc-300"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={resettingPass}
                className="rounded-xl bg-orange-600 px-4 py-2 text-xs font-bold text-white hover:bg-orange-500 disabled:opacity-50"
              >
                {resettingPass ? "Menyimpan..." : "Simpan Password"}
              </button>
            </div>
          </form>
        </div>
      )}

      <CreateTourModal
        open={createTourOpen}
        onClose={() => setCreateTourOpen(false)}
        onCreated={handleTourCreated}
      />
    </div>
  );
}
