"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Bike, Lock, Radio, Save, Shield, Smartphone, User } from "lucide-react";
import { useApp } from "@/components/ToastProvider";
import { invalidateCacheByPrefix } from "@/lib/cache";
import { formatRelativeTime } from "@/lib/constants";

export default function ProfilePage() {
  const {
    user,
    authLoading,
    setUser,
    showToast,
    radarAlwaysOn,
    setRadarAlwaysOn,
    radarGpsState,
    lastHeartbeatAt,
    wakeLockActive,
    toggleWakeLock,
  } = useApp();

  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [motorType, setMotorType] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user) {
      setName(user.name);
      setUsername(user.username ?? "");
      setMotorType(user.motor_type);
      setPhone(user.phone);
    }
  }, [user]);

  const handleSave = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!user || saving) return;

    setSaving(true);
    try {
      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          username: username.trim().toLowerCase(),
          motor_type: motorType.trim(),
          phone: phone.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data?.error ?? "Gagal memperbarui profil.", "error");
        return;
      }

      setUser(data.user);
      invalidateCacheByPrefix("tour:");
      invalidateCacheByPrefix("tours:");
      showToast("Profil & data motor berhasil diperbarui!", "success");
    } catch {
      showToast("Koneksi gagal saat menyimpan profil.", "error");
    } finally {
      setSaving(false);
    }
  };

  if (authLoading) {
    return (
      <div className="mx-auto max-w-lg">
        <div className="h-64 animate-pulse rounded-3xl border border-zinc-800 bg-obsidian-900" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto mt-8 max-w-md rounded-3xl border border-zinc-800 bg-obsidian-900 p-6 text-center">
        <User className="mx-auto h-10 w-10 text-zinc-500" />
        <h1 className="mt-3 text-lg font-bold text-white">Belum Masuk Akun</h1>
        <p className="mt-1 text-xs text-zinc-400">
          Masuk untuk melihat dan mengubah profil pengendara Anda.
        </p>
        <Link
          href="/login"
          className="mt-4 inline-block rounded-xl bg-gradient-to-r from-orange-500 to-red-600 px-5 py-2.5 text-sm font-bold text-white"
        >
          Masuk Sekarang
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg space-y-5">
      <div className="rounded-3xl border border-zinc-800 bg-obsidian-900 p-6 shadow-2xl sm:p-7">
        <div className="flex items-center justify-between gap-3 border-b border-zinc-800 pb-4">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-orange-500/40 bg-orange-500/15 text-orange-400">
              <Bike className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-lg font-extrabold text-white">
                Profil Rider & Motor
              </h1>
              <p className="text-xs text-zinc-400">{user.email}</p>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold uppercase ${
              user.role === "admin"
                ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                : "border-zinc-700 bg-obsidian-950 text-zinc-300"
            }`}
          >
            {user.role === "admin" && <Shield className="h-3 w-3" />}
            {user.role === "admin" ? "Admin" : "Member"}
          </span>
        </div>

        <form onSubmit={handleSave} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-300">
                Nama Lengkap
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white focus:border-orange-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-300">
                Username Login
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) =>
                  setUsername(
                    e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, "")
                  )
                }
                placeholder="username.anda"
                className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white focus:border-orange-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-zinc-300">
              Jenis / Tipe Motor
            </label>
            <input
              type="text"
              required
              value={motorType}
              onChange={(e) => setMotorType(e.target.value)}
              placeholder="Contoh: Honda ADV 160"
              className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white focus:border-orange-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-zinc-300">
              Nomor HP / WhatsApp
            </label>
            <input
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white focus:border-orange-500 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-orange-500 to-red-600 px-4 py-3 text-sm font-bold text-white shadow-glow transition hover:brightness-110 disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            {saving ? "Menyimpan..." : "Simpan Perubahan"}
          </button>
        </form>
      </div>

      {/* Pengaturan Radar GPS Global */}
      <div className="rounded-3xl border border-zinc-800 bg-obsidian-900 p-6 shadow-2xl">
        <div className="flex items-center gap-2.5">
          <Radio className="h-5 w-5 text-emerald-400" />
          <h2 className="text-base font-bold text-white">
            Radar Lokasi Selalu Aktif
          </h2>
        </div>

        <p className="mt-2 text-xs leading-relaxed text-zinc-400">
          Selama aplikasi/tab ini terbuka di HP Anda, koordinat GPS otomatis
          dikirim ke semua jadwal touring aktif yang Anda ikuti walaupun Anda
          berpindah ke halaman lain.
        </p>

        <div className="mt-4 space-y-2.5">
          <div className="flex items-center justify-between rounded-2xl border border-zinc-800 bg-obsidian-950 p-3.5">
            <div>
              <p className="text-xs font-bold text-zinc-100">
                Pelacakan GPS Lintas Halaman
              </p>
              <p className="text-[11px] text-zinc-400">
                Status: {radarGpsState}
                {lastHeartbeatAt
                  ? ` • Sync ${formatRelativeTime(lastHeartbeatAt)}`
                  : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setRadarAlwaysOn(!radarAlwaysOn)}
              className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                radarAlwaysOn
                  ? "bg-emerald-600 text-white"
                  : "border border-zinc-700 bg-obsidian-800 text-zinc-300"
              }`}
            >
              {radarAlwaysOn ? "Aktif" : "Mati"}
            </button>
          </div>

          <div className="flex items-center justify-between rounded-2xl border border-zinc-800 bg-obsidian-950 p-3.5">
            <div>
              <p className="flex items-center gap-1.5 text-xs font-bold text-zinc-100">
                <Smartphone className="h-3.5 w-3.5 text-orange-400" />
                Jaga Layar HP Tetap Menyala
              </p>
              <p className="text-[11px] text-zinc-400">
                Mencegah HP tidur saat dipasang di holder motor agar GPS tidak
                diputus sistem operasi.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void toggleWakeLock()}
              className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                wakeLockActive
                  ? "bg-orange-500 text-white"
                  : "border border-zinc-700 bg-obsidian-800 text-zinc-300"
              }`}
            >
              {wakeLockActive ? "Menyala" : "Aktifkan"}
            </button>
          </div>
        </div>

        <div className="mt-4 flex items-start gap-2 rounded-xl border border-zinc-800 bg-obsidian-950/70 p-3 text-[11px] text-zinc-400">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span>
            <strong>Catatan Browser/PWA:</strong> Demi privasi Android & iOS,
            browser web hanya dapat membaca GPS selama aplikasi/tab masih dibuka
            (tidak ditutup paksa). Gunakan tombol <em>Jaga Layar Tetap Menyala</em>{" "}
            saat konvoi di jalan.
          </span>
        </div>
      </div>
    </div>
  );
}
