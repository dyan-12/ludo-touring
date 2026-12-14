"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Bike,
  Camera,
  Check,
  Copy,
  Download,
  Radio,
  RefreshCw,
  Save,
  Shield,
  Trash2,
  User,
  Users,
} from "lucide-react";
import { useApp } from "@/components/ToastProvider";
import { invalidateCacheByPrefix } from "@/lib/cache";
import { isCapacitorAndroid } from "@/lib/capacitorRadar";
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
    apkPermissions,
    requestApkBackgroundPermission,
    requestApkBatteryUnrestricted,
  } = useApp();

  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [motorType, setMotorType] = useState("");
  const [plateNumber, setPlateNumber] = useState("");
  const [phone, setPhone] = useState("");
  const [tandemMode, setTandemMode] = useState<"solo" | "member" | "custom">("solo");
  const [tandemUserId, setTandemUserId] = useState("");
  const [tandemCustomName, setTandemCustomName] = useState("");
  const [directoryMembers, setDirectoryMembers] = useState<
    Array<{ id: number; name: string; motor_type: string; plate_number?: string | null }>
  >([]);
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [regeneratingToken, setRegeneratingToken] = useState(false);
  const [copiedType, setCopiedType] = useState<"owntracks" | "traccar" | null>(
    null
  );
  const [isNativeAndroid, setIsNativeAndroid] = useState(false);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    if (!file.type.startsWith("image/")) {
      showToast("Pilih file gambar (JPG/PNG/WebP).", "warning");
      return;
    }

    setUploadingAvatar(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("Gagal membaca file"));
        reader.onload = () => {
          const img = new Image();
          img.onerror = () => reject(new Error("Gambar tidak valid"));
          img.onload = () => {
            const size = 160;
            const canvas = document.createElement("canvas");
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext("2d");
            if (!ctx) {
              reject(new Error("Canvas tidak tersedia"));
              return;
            }
            const minDim = Math.min(img.width, img.height);
            const sx = (img.width - minDim) / 2;
            const sy = (img.height - minDim) / 2;
            ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);
            resolve(canvas.toDataURL("image/jpeg", 0.8));
          };
          img.src = String(reader.result);
        };
        reader.readAsDataURL(file);
      });

      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatar_url: dataUrl }),
      });
      const json = await res.json();
      if (!res.ok) {
        showToast(json?.error ?? "Gagal mengunggah foto profil.", "error");
        return;
      }
      setUser(json.user);
      invalidateCacheByPrefix("tour:");
      showToast("Foto profil berhasil diperbarui & tampil di peta!", "success");
    } catch {
      showToast("Gagal memproses foto profil.", "error");
    } finally {
      setUploadingAvatar(false);
      e.target.value = "";
    }
  };

  const handleRemoveAvatar = async () => {
    if (!user || uploadingAvatar) return;
    setUploadingAvatar(true);
    try {
      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatar_url: null }),
      });
      const json = await res.json();
      if (res.ok) {
        setUser(json.user);
        invalidateCacheByPrefix("tour:");
        showToast("Foto profil dihapus. Peta akan menampilkan inisial nama.", "info");
      }
    } finally {
      setUploadingAvatar(false);
    }
  };

  useEffect(() => {
    if (user) {
      setName(user.name);
      setUsername(user.username ?? "");
      setMotorType(user.motor_type);
      setPlateNumber(user.plate_number ?? "");
      setPhone(user.phone);
      const m = user.default_tandem_mode;
      setTandemMode(m === "member" || m === "custom" ? m : "solo");
      setTandemUserId(
        user.default_tandem_user_id ? String(user.default_tandem_user_id) : ""
      );
      setTandemCustomName(user.default_tandem_name ?? "");
    }
  }, [user]);

  useEffect(() => {
    fetch("/api/members/directory", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.members)) setDirectoryMembers(d.members);
      })
      .catch(() => undefined);
  }, []);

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
          plate_number: plateNumber.trim().toUpperCase(),
          phone: phone.trim(),
          default_tandem_mode: tandemMode,
          default_tandem_user_id:
            tandemMode === "member" && tandemUserId ? Number(tandemUserId) : null,
          default_tandem_name:
            tandemMode === "custom" ? tandemCustomName.trim() : null,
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

  useEffect(() => {
    setIsNativeAndroid(isCapacitorAndroid());
  }, []);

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
            <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-full border-2 border-orange-500/60 bg-obsidian-950">
              {user.avatar_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={user.avatar_url}
                  alt={user.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="flex h-full w-full items-center justify-center text-sm font-extrabold text-orange-400">
                  <Bike className="h-6 w-6" />
                </span>
              )}
            </div>
            <div>
              <h1 className="text-lg font-extrabold text-white">
                Profil Rider &amp; Motor
              </h1>
              <p className="text-xs text-zinc-400">{user.email}</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-zinc-700 bg-obsidian-950 px-2.5 py-1 text-[11px] font-semibold text-zinc-200 hover:border-orange-500/60">
                  <Camera className="h-3 w-3 text-orange-400" />
                  {uploadingAvatar ? "Mengunggah..." : "Ganti Foto"}
                  <input
                    type="file"
                    accept="image/*"
                    disabled={uploadingAvatar}
                    onChange={(e) => void handleAvatarUpload(e)}
                    className="hidden"
                  />
                </label>
                {user.avatar_url && (
                  <button
                    type="button"
                    disabled={uploadingAvatar}
                    onClick={() => void handleRemoveAvatar()}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 bg-red-500/10 px-2 py-1 text-[11px] font-semibold text-red-300"
                  >
                    <Trash2 className="h-3 w-3" />
                    Hapus
                  </button>
                )}
              </div>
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

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-300">
                Jenis / Tipe Motor
              </label>
              <input
                type="text"
                required
                value={motorType}
                onChange={(e) => setMotorType(e.target.value)}
                placeholder="Contoh: NMAX Biru"
                className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white focus:border-orange-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-300">
                Plat Nomor (Opsional)
              </label>
              <input
                type="text"
                value={plateNumber}
                onChange={(e) => setPlateNumber(e.target.value.toUpperCase())}
                placeholder="Contoh: BK 1234 AIW"
                className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3.5 py-2.5 text-sm uppercase text-white focus:border-orange-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-2.5 rounded-2xl border border-zinc-800 bg-obsidian-950/70 p-3.5">
            <label className="flex items-center gap-1.5 text-xs font-bold text-zinc-200">
              <Users className="h-3.5 w-3.5 text-sky-400" />
              Boncengan / Pasangan Default
            </label>
            <p className="text-[11px] text-zinc-400">
              Jika memilih member terdaftar, lingkaran Live Radar otomatis bergabung &amp; tetap aktif selama salah satu pasangan online.
            </p>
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
                  className={`rounded-lg border px-2 py-2 text-[11px] font-bold transition ${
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
              <select
                value={tandemUserId}
                onChange={(e) => setTandemUserId(e.target.value)}
                className="w-full rounded-xl border border-zinc-700 bg-obsidian-900 px-3 py-2 text-xs text-white focus:border-sky-500 focus:outline-none"
              >
                <option value="">-- Pilih Member Terdaftar --</option>
                {directoryMembers
                  .filter((m) => m.id !== user.id)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.motor_type}
                      {m.plate_number ? ` • ${m.plate_number}` : ""})
                    </option>
                  ))}
              </select>
            )}

            {tandemMode === "custom" && (
              <input
                type="text"
                value={tandemCustomName}
                onChange={(e) => setTandemCustomName(e.target.value)}
                placeholder="Nama pasangan (jika tidak terdaftar)"
                className="w-full rounded-xl border border-zinc-700 bg-obsidian-900 px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-sky-500 focus:outline-none"
              />
            )}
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
        </div>
      </div>

      {/* Mode Background 24/7 (Layar Mati & App Ditutup) */}
      <div
        id="background-radar"
        className="rounded-3xl border border-orange-500/30 bg-obsidian-900 p-6 shadow-2xl"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-white">
              GPS Tetap Jalan Saat Layar Mati
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Pilih sesuai HP Anda (Android APK Native atau iPhone OwnTracks/Traccar)
            </p>
          </div>
          {isNativeAndroid && (
            <span className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-300">
              APK Aktif
            </span>
          )}
        </div>

        {/* Android Section (Opsi 1: Capacitor APK) */}
        <div className="mt-4 rounded-2xl border border-zinc-800 bg-obsidian-950 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-extrabold uppercase tracking-wider text-emerald-400">
                1. Pengguna Android (APK Resmi)
              </p>
              <p className="mt-1 text-xs text-zinc-300">
                {isNativeAndroid
                  ? "Anda sedang membuka aplikasi Android Ludo Touring. Background GPS Native siap mengirim posisi meski layar mati."
                  : "Pasang file APK Ludo Touring agar GPS terus mengirim lokasi meski layar dikunci atau aplikasi ditutup."}
              </p>
            </div>
            {!isNativeAndroid && (
              <a
                href="https://github.com/dyan-12/ludo-touring/releases/download/android-latest/ludo-touring.apk"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-emerald-500"
              >
                <Download className="h-3.5 w-3.5" />
                Unduh APK Android
              </a>
            )}
          </div>

          {isNativeAndroid && (
            <div className="mt-3 space-y-2 rounded-xl border border-zinc-800 bg-obsidian-900 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-zinc-300">
                  Izin Lokasi Sepanjang Waktu:{" "}
                  <strong
                    className={
                      apkPermissions?.backgroundLocation
                        ? "text-emerald-400"
                        : "text-red-400"
                    }
                  >
                    {apkPermissions?.backgroundLocation ? "Aktif" : "Belum Aktif"}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => void requestApkBackgroundPermission()}
                  className="rounded-lg bg-orange-600 px-3 py-1.5 text-[11px] font-bold text-white"
                >
                  Izinkan Lokasi Sepanjang Waktu
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-zinc-300">
                  Pembatasan Baterai:{" "}
                  <strong
                    className={
                      apkPermissions?.ignoringBatteryOptimizations
                        ? "text-emerald-400"
                        : "text-red-400"
                    }
                  >
                    {apkPermissions?.ignoringBatteryOptimizations
                      ? "Tanpa Pembatasan"
                      : "Masih Dibatasi"}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => void requestApkBatteryUnrestricted()}
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white"
                >
                  Matikan Pembatasan Baterai
                </button>
              </div>
            </div>
          )}
        </div>

        {/* iPhone Section (Opsi 2: OwnTracks / Traccar Client) */}
        <div className="mt-3 rounded-2xl border border-zinc-800 bg-obsidian-950 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-extrabold uppercase tracking-wider text-orange-400">
                2. Pengguna iPhone (OwnTracks / Traccar)
              </p>
              <p className="mt-1 text-xs text-zinc-300">
                Sambungkan aplikasi gratis OwnTracks / Traccar dari App Store ke
                link pribadi Anda di bawah ini:
              </p>
            </div>
            <button
              type="button"
              disabled={regeneratingToken}
              onClick={async () => {
                if (regeneratingToken) return;
                setRegeneratingToken(true);
                try {
                  const res = await fetch("/api/profile/tracking-token", {
                    method: "POST",
                  });
                  const json = await res.json();
                  if (res.ok && json.tracking_token) {
                    setUser((prev) =>
                      prev
                        ? { ...prev, tracking_token: json.tracking_token }
                        : prev
                    );
                    showToast("Token radar iPhone berhasil diperbarui!", "success");
                  }
                } catch {
                  showToast("Gagal memperbarui token.", "error");
                } finally {
                  setRegeneratingToken(false);
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-obsidian-800 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-200 hover:border-orange-500/50 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3 w-3 ${regeneratingToken ? "animate-spin" : ""}`}
              />
              Ganti Token
            </button>
          </div>

          {user.tracking_token ? (
            <div className="mt-3 space-y-2.5">
              {/* OwnTracks HTTP URL + .otrc download */}
              <div className="rounded-xl border border-zinc-800 bg-obsidian-900 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-zinc-200">
                    Link OwnTracks (Disarankan)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        const url = `${window.location.origin}/api/radar/owntracks/${user.tracking_token}`;
                        await navigator.clipboard.writeText(url);
                        setCopiedType("owntracks");
                        showToast("Link OwnTracks disalin!", "success");
                        setTimeout(() => setCopiedType(null), 2000);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-obsidian-950 px-2.5 py-1 text-[11px] font-semibold text-zinc-200"
                    >
                      {copiedType === "owntracks" ? (
                        <Check className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      Salin URL
                    </button>
                    <a
                      href="/api/radar/owntracks/config"
                      className="inline-flex items-center gap-1 rounded-lg bg-orange-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-orange-500"
                    >
                      <Download className="h-3 w-3" />
                      Unduh .otrc
                    </a>
                  </div>
                </div>
                <p className="mt-1.5 break-all font-mono text-[10px] text-orange-300">
                  https://ludo-touring.vercel.app/api/radar/owntracks/{user.tracking_token}
                </p>
              </div>

              {/* Traccar Client URL */}
              <div className="rounded-xl border border-zinc-800 bg-obsidian-900 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-zinc-200">
                    Alternatif: Server URL Traccar Client
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      const url = `${window.location.origin}/api/radar/traccar/${user.tracking_token}`;
                      await navigator.clipboard.writeText(url);
                      setCopiedType("traccar");
                      showToast("URL Traccar Client disalin!", "success");
                      setTimeout(() => setCopiedType(null), 2000);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-obsidian-950 px-2.5 py-1 text-[11px] font-semibold text-zinc-200"
                  >
                    {copiedType === "traccar" ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    Salin URL
                  </button>
                </div>
                <p className="mt-1.5 break-all font-mono text-[10px] text-zinc-400">
                  https://ludo-touring.vercel.app/api/radar/traccar/{user.tracking_token}
                </p>
              </div>

              <ol className="list-inside list-decimal space-y-1 text-[11px] text-zinc-400">
                <li>Install <strong>OwnTracks</strong> (atau <strong>Traccar Client</strong>) dari App Store di iPhone.</li>
                <li>Tekan <strong>Unduh .otrc</strong> lalu buka file-nya di OwnTracks (atau pilih Mode <strong>HTTP</strong> &amp; tempel URL di atas).</li>
                <li>Di Pengaturan iPhone &rarr; Privasi &rarr; Lokasi &rarr; OwnTracks, pilih <strong>&ldquo;Selalu&rdquo; (Always)</strong>.</li>
              </ol>
            </div>
          ) : (
            <p className="mt-2 text-xs text-zinc-400">
              Muat ulang halaman untuk menampilkan token radar Anda.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
