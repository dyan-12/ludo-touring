"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Bike, Save, User } from "lucide-react";
import { useApp } from "@/components/ToastProvider";
import { invalidateCacheByPrefix } from "@/lib/cache";

export default function ProfilePage() {
  const { user, authLoading, setUser, showToast } = useApp();
  const [name, setName] = useState("");
  const [motorType, setMotorType] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user) {
      setName(user.name);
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
    <div className="mx-auto max-w-lg">
      <div className="rounded-3xl border border-zinc-800 bg-obsidian-900 p-6 shadow-2xl sm:p-7">
        <div className="flex items-center gap-3 border-b border-zinc-800 pb-4">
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

        <form onSubmit={handleSave} className="mt-5 space-y-4">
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
    </div>
  );
}
