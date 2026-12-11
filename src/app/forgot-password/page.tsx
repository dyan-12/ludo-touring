"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Mail,
  MessageCircle,
  Send,
} from "lucide-react";
import { useApp } from "@/components/ToastProvider";

export default function ForgotPasswordPage() {
  const router = useRouter();
  const { showToast } = useApp();

  const [step, setStep] = useState<"request" | "verify">("request");
  const [identifier, setIdentifier] = useState("");
  const [channel, setChannel] = useState<"email" | "whatsapp">("email");
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [infoBanner, setInfoBanner] = useState<string | null>(null);
  const [providerWarning, setProviderWarning] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleRequestOtp = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;

    setSubmitting(true);
    setProviderWarning(null);
    setInfoBanner(null);

    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: identifier.trim(),
          channel,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        if (res.status === 503) {
          setProviderWarning(data?.error ?? "Gateway OTP belum aktif.");
        }
        showToast(data?.error ?? "Gagal mengirim OTP.", "error");
        return;
      }

      setInfoBanner(data.message);
      setStep("verify");
      showToast("Kode OTP terkirim! Cek kotak masuk Anda.", "success");
    } catch {
      showToast("Koneksi gagal saat meminta kode OTP.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: identifier.trim(),
          otp: otp.trim(),
          new_password: newPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data?.error ?? "Verifikasi OTP gagal.", "error");
        return;
      }

      showToast(data.message, "success");
      router.push("/login");
    } catch {
      showToast("Koneksi gagal saat mengatur ulang password.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto mt-4 max-w-md sm:mt-10">
      <div className="rounded-3xl border border-zinc-800 bg-obsidian-900 p-6 shadow-2xl sm:p-8">
        <Link
          href="/login"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-400 transition hover:text-orange-400"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Kembali ke Login
        </Link>

        <div className="mt-4 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-orange-500/40 bg-orange-500/15 text-orange-400">
            <KeyRound className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-xl font-extrabold text-white">
              Lupa Password (OTP)
            </h1>
            <p className="text-xs text-zinc-400">
              Verifikasi kode OTP 6 digit ke Email atau WhatsApp
            </p>
          </div>
        </div>

        {providerWarning && (
          <div className="mt-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs leading-relaxed text-amber-200">
            <p className="font-bold text-amber-300">Info Gateway OTP</p>
            <p className="mt-1">{providerWarning}</p>
          </div>
        )}

        {infoBanner && (
          <div className="mt-4 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 text-xs text-emerald-200">
            {infoBanner}
          </div>
        )}

        {step === "request" ? (
          <form onSubmit={handleRequestOtp} className="mt-6 space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-zinc-300">
                Email / Username / No. WhatsApp Akun
              </label>
              <input
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="raka@ludotouring.id atau 0812..."
                className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none"
              />
            </div>

            <div>
              <p className="mb-1.5 text-xs font-semibold text-zinc-300">
                Kirim Kode OTP Via:
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setChannel("email")}
                  className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                    channel === "email"
                      ? "border-orange-500 bg-orange-500/15 text-orange-300"
                      : "border-zinc-700 bg-obsidian-950 text-zinc-300"
                  }`}
                >
                  <Mail className="h-4 w-4" />
                  Email
                </button>
                <button
                  type="button"
                  onClick={() => setChannel("whatsapp")}
                  className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                    channel === "whatsapp"
                      ? "border-emerald-500 bg-emerald-500/15 text-emerald-300"
                      : "border-zinc-700 bg-obsidian-950 text-zinc-300"
                  }`}
                >
                  <MessageCircle className="h-4 w-4" />
                  WhatsApp
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-orange-500 to-red-600 px-4 py-3 text-sm font-bold text-white shadow-glow transition hover:brightness-110 disabled:opacity-60"
            >
              <Send className="h-4 w-4" />
              {submitting ? "Mengirim OTP..." : "Kirim Kode OTP"}
            </button>

            <button
              type="button"
              onClick={() => setStep("verify")}
              className="w-full text-center text-xs font-semibold text-zinc-400 hover:text-zinc-200"
            >
              Sudah punya kode OTP? Masukkan di sini
            </button>
          </form>
        ) : (
          <form onSubmit={handleResetPassword} className="mt-6 space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-zinc-300">
                Kode OTP (6 Digit)
              </label>
              <input
                type="text"
                required
                maxLength={6}
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/[^0-9]/g, ""))}
                placeholder="123456"
                className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3.5 py-2.5 text-center font-mono text-lg font-bold tracking-[0.4em] text-amber-300 placeholder-zinc-600 focus:border-orange-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-zinc-300">
                Password Baru (Minimal 6 Karakter)
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Masukkan password baru"
                className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-emerald-500 disabled:opacity-60"
            >
              <CheckCircle2 className="h-4 w-4" />
              {submitting ? "Memverifikasi..." : "Simpan Password Baru"}
            </button>

            <button
              type="button"
              onClick={() => setStep("request")}
              className="w-full text-center text-xs font-semibold text-zinc-400 hover:text-zinc-200"
            >
              Minta Ulang Kode OTP
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
