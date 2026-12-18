"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, UserPlus, Users } from "lucide-react";
import { CustomSelect } from "@/components/CustomSelect";
import { useApp } from "@/components/ToastProvider";
import { clearAllCache } from "@/lib/cache";

export default function RegisterPage() {
  const router = useRouter();
  const { setUser, showToast } = useApp();

  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [motorType, setMotorType] = useState("");
  const [plateNumber, setPlateNumber] = useState("");
  const [phone, setPhone] = useState("");
  const [tandemMode, setTandemMode] = useState<"solo" | "member" | "custom">("solo");
  const [tandemUserId, setTandemUserId] = useState("");
  const [tandemName, setTandemName] = useState("");
  const [members, setMembers] = useState<
    Array<{ id: number; name: string; motor_type: string; plate_number?: string | null }>
  >([]);
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    fetch("/api/members/directory", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.members)) setMembers(d.members);
      })
      .catch(() => undefined);
  }, []);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          username: username.trim().toLowerCase(),
          email: email.trim(),
          password,
          motor_type: motorType.trim(),
          plate_number: plateNumber.trim().toUpperCase(),
          phone: phone.trim(),
          default_tandem_mode: tandemMode,
          default_tandem_user_id:
            tandemMode === "member" && tandemUserId ? Number(tandemUserId) : null,
          default_tandem_name: tandemMode === "custom" ? tandemName.trim() : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data?.error ?? "Gagal mendaftar akun.", "error");
        return;
      }

      clearAllCache();
      setUser(data.user);
      showToast("Pendaftaran berhasil! Selamat bergabung di Ludo Touring.", "success");
      router.replace("/");
      router.refresh();
    } catch {
      showToast("Koneksi gagal saat mendaftar.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto mt-3 max-w-md sm:mt-8">
      <div className="rounded-3xl border border-zinc-800 bg-obsidian-900 p-6 shadow-2xl sm:p-8">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-orange-500/40 bg-orange-500/15 text-orange-400">
            <UserPlus className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-xl font-extrabold text-white">
              Daftar Rider Baru
            </h1>
            <p className="text-xs text-zinc-400">
              Lengkapi identitas, username & motor untuk masuk rombongan
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-3.5">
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
                placeholder="Raka Pratama"
                className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-300">
                Username
              </label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) =>
                  setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, ""))
                }
                placeholder="raka.rider"
                className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-zinc-300">
              Email Aktif
            </label>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="raka@email.com"
              className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-300">
                Jenis Motor
              </label>
              <input
                type="text"
                required
                value={motorType}
                onChange={(e) => setMotorType(e.target.value)}
                placeholder="Yamaha XMAX 250"
                className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-300">
                No. HP / WhatsApp
              </label>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="081234567890"
                className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-zinc-300">
              Plat Nomor Motor (Opsional)
            </label>
            <input
              type="text"
              value={plateNumber}
              onChange={(e) => setPlateNumber(e.target.value.toUpperCase())}
              placeholder="Contoh: BK 1234 AIW"
              className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3.5 py-2.5 text-sm uppercase text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none"
            />
          </div>

          <div className="rounded-2xl border border-zinc-800 bg-obsidian-950/70 p-3.5 space-y-2.5">
            <label className="flex items-center gap-1.5 text-xs font-bold text-zinc-200">
              <Users className="h-3.5 w-3.5 text-sky-400" />
              Boncengan / Pasangan (Opsional)
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { key: "solo", label: "Sendiri" },
                { key: "member", label: "Pilih Member" },
                { key: "custom", label: "Ketik Nama" },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() =>
                    setTandemMode(opt.key as "solo" | "member" | "custom")
                  }
                  className={`rounded-lg border px-2 py-1.5 text-[11px] font-bold transition ${
                    tandemMode === opt.key
                      ? "border-sky-500 bg-sky-500/20 text-sky-200"
                      : "border-zinc-700 bg-obsidian-900 text-zinc-400"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {tandemMode === "member" && (
              <CustomSelect
                value={tandemUserId}
                onChange={setTandemUserId}
                placeholder="-- Pilih Member Terdaftar --"
                options={[
                  { value: "", label: "-- Pilih Member Terdaftar --" },
                  ...members.map((m) => ({
                    value: String(m.id),
                    label: `${m.name} (${m.motor_type})`,
                  })),
                ]}
                className="w-full rounded-xl border border-zinc-700 bg-obsidian-900 px-3 py-2 text-xs text-white"
              />
            )}

            {tandemMode === "custom" && (
              <input
                type="text"
                value={tandemName}
                onChange={(e) => setTandemName(e.target.value)}
                placeholder="Nama pasangan (jika belum punya akun)"
                className="w-full rounded-xl border border-zinc-700 bg-obsidian-900 px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-sky-500 focus:outline-none"
              />
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-zinc-300">
              Password (minimal 6 karakter)
            </label>
            <div className="relative">
              <input
                type={showPass ? "text" : "password"}
                required
                minLength={6}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Buat password akun"
                className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 py-2.5 pl-3.5 pr-10 text-sm text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none"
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
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-orange-500 to-red-600 px-4 py-3 text-sm font-bold text-white shadow-glow transition hover:brightness-110 disabled:opacity-60"
          >
            <UserPlus className="h-4 w-4" />
            {submitting ? "Mendaftarkan..." : "Daftar & Masuk"}
          </button>
        </form>

        <p className="mt-5 text-center text-xs text-zinc-400">
          Sudah punya akun?{" "}
          <Link
            href="/login"
            className="font-bold text-orange-400 hover:text-orange-300"
          >
            Masuk di sini
          </Link>
        </p>
      </div>
    </div>
  );
}
