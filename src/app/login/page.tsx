"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, KeyRound, LogIn } from "lucide-react";
import { useApp } from "@/components/ToastProvider";
import { clearAllCache } from "@/lib/cache";

export default function LoginPage() {
  const router = useRouter();
  const { setUser, showToast } = useApp();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: identifier.trim(), password }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data?.error ?? "Akun atau password salah.", "error");
        return;
      }

      clearAllCache();
      setUser(data.user);
      showToast(`Selamat datang kembali, ${data.user.name}!`, "success");
      router.replace(data.user.role === "admin" ? "/admin" : "/");
      router.refresh();
    } catch {
      showToast("Koneksi terputus saat mencoba masuk.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto mt-4 max-w-md sm:mt-10">
      <div className="rounded-3xl border border-zinc-800 bg-obsidian-900 p-6 shadow-2xl sm:p-8">
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/icons/icon-192.png"
            alt="Ludo Touring"
            className="h-11 w-11 shrink-0 rounded-2xl border border-zinc-700/80 object-cover"
          />
          <div>
            <h1 className="text-xl font-extrabold text-white">
              Masuk Ludo Touring
            </h1>
            <p className="text-xs text-zinc-400">
              Gunakan Username, Email, atau No. WhatsApp
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-zinc-300">
              Username / Email / No. WhatsApp
            </label>
            <input
              type="text"
              required
              autoComplete="username"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="raka / raka@ludotouring.id / 0812..."
              className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="block text-xs font-semibold text-zinc-300">
                Password
              </label>
              <Link
                href="/forgot-password"
                className="inline-flex items-center gap-1 text-xs font-semibold text-orange-400 hover:text-orange-300"
              >
                <KeyRound className="h-3 w-3" />
                Lupa Password?
              </Link>
            </div>
            <div className="relative">
              <input
                type={showPass ? "text" : "password"}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimal 6 karakter"
                className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 py-2.5 pl-3.5 pr-10 text-sm text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
              />
              <button
                type="button"
                onClick={() => setShowPass((prev) => !prev)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-200"
                aria-label="Tampilkan password"
              >
                {showPass ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-orange-500 to-red-600 px-4 py-3 text-sm font-bold text-white shadow-glow transition hover:brightness-110 disabled:opacity-60"
          >
            <LogIn className="h-4 w-4" />
            {submitting ? "Memeriksa Akun..." : "Masuk Sekarang"}
          </button>
        </form>

        <p className="mt-5 text-center text-xs text-zinc-400">
          Belum punya akun rider?{" "}
          <Link
            href="/register"
            className="font-bold text-orange-400 hover:text-orange-300"
          >
            Daftar di sini
          </Link>
        </p>
      </div>
    </div>
  );
}
