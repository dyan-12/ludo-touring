"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Compass,
  LogIn,
  LogOut,
  Menu,
  Navigation,
  ShieldAlert,
  User,
  UserPlus,
  X,
} from "lucide-react";
import { useApp } from "./ToastProvider";

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout, confirmAction } = useApp();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const handleLogout = async () => {
    setDrawerOpen(false);
    const ok = await confirmAction({
      title: "Keluar dari Akun?",
      description:
        "Sesi Anda akan diakhiri di perangkat ini. Anda bisa masuk kembali kapan saja.",
      confirmLabel: "Keluar",
      danger: true,
    });
    if (!ok) return;
    await logout();
    router.push("/login");
  };

  const isHome = pathname === "/";
  const isProfile = pathname === "/profile";
  const isTourDetail = pathname.startsWith("/tours/");

  return (
    <>
      {/* Top Navbar (Desktop & Mobile) */}
      <header className="sticky top-0 z-40 border-b border-zinc-800/80 bg-obsidian-950/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link
            href="/"
            className="flex items-center gap-2.5 transition hover:opacity-90"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-orange-500/40 bg-gradient-to-br from-orange-500/20 to-red-600/20 text-orange-400 shadow-glow">
              <Navigation className="h-4.5 w-4.5" />
            </span>
            <div className="leading-tight">
              <span className="block text-sm font-extrabold tracking-tight text-white sm:text-base">
                LUDO <span className="text-orange-500">TOURING</span>
              </span>
              <span className="hidden text-[10px] font-medium tracking-wider text-zinc-400 sm:block">
                RIDE TOGETHER • LIVE RADAR
              </span>
            </div>
          </Link>

          {/* Desktop Navigation */}
          <nav className="hidden items-center gap-2 md:flex">
            <Link
              href="/"
              className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-medium transition ${
                isHome
                  ? "bg-orange-500/15 text-orange-400"
                  : "text-zinc-300 hover:bg-obsidian-800 hover:text-white"
              }`}
            >
              <Compass className="h-4 w-4" />
              Jadwal Touring
            </Link>

            {user ? (
              <>
                <Link
                  href="/profile"
                  className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-medium transition ${
                    isProfile
                      ? "bg-orange-500/15 text-orange-400"
                      : "text-zinc-300 hover:bg-obsidian-800 hover:text-white"
                  }`}
                >
                  <User className="h-4 w-4" />
                  <span>{user.name.split(" ")[0]}</span>
                  <span className="rounded-md bg-zinc-800 px-1.5 py-0.5 text-[11px] text-zinc-400">
                    {user.motor_type}
                  </span>
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-obsidian-900 px-3 py-2 text-sm font-medium text-zinc-300 transition hover:border-red-500/40 hover:text-red-400"
                >
                  <LogOut className="h-4 w-4" />
                  Keluar
                </button>
              </>
            ) : (
              <>
                <Link
                  href="/login"
                  className="flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-medium text-zinc-300 transition hover:bg-obsidian-800 hover:text-white"
                >
                  <LogIn className="h-4 w-4" />
                  Masuk
                </Link>
                <Link
                  href="/register"
                  className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-red-600 px-4 py-2 text-sm font-semibold text-white shadow-glow transition hover:brightness-110"
                >
                  <UserPlus className="h-4 w-4" />
                  Daftar Rider
                </Link>
              </>
            )}
          </nav>

          {/* Mobile Right Overflow Button */}
          <div className="flex items-center gap-2 md:hidden">
            {user && (
              <span className="max-w-[130px] truncate rounded-lg border border-zinc-800 bg-obsidian-900 px-2.5 py-1 text-xs font-medium text-zinc-300">
                {user.name.split(" ")[0]}
              </span>
            )}
            <button
              type="button"
              onClick={() => setDrawerOpen((prev) => !prev)}
              aria-label="Menu lainnya"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-800 bg-obsidian-900 text-zinc-200 transition hover:border-orange-500/50 hover:text-orange-400"
            >
              {drawerOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Overflow Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm md:hidden"
          onClick={() => setDrawerOpen(false)}
        >
          <div
            className="ml-auto flex h-full w-72 flex-col border-l border-zinc-800 bg-obsidian-900 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-4">
              <div>
                <p className="text-sm font-bold text-white">Menu Ludo Touring</p>
                <p className="text-xs text-zinc-400">
                  {user ? `${user.name} • ${user.motor_type}` : "Mode Tamu"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 flex flex-col gap-1.5">
              <Link
                href="/"
                onClick={() => setDrawerOpen(false)}
                className={`flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium ${
                  isHome
                    ? "bg-orange-500/15 text-orange-400"
                    : "text-zinc-200 hover:bg-obsidian-800"
                }`}
              >
                <Compass className="h-4 w-4" />
                Beranda & Jadwal Touring
              </Link>

              {user ? (
                <>
                  <Link
                    href="/profile"
                    onClick={() => setDrawerOpen(false)}
                    className={`flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium ${
                      isProfile
                        ? "bg-orange-500/15 text-orange-400"
                        : "text-zinc-200 hover:bg-obsidian-800"
                    }`}
                  >
                    <User className="h-4 w-4" />
                    Profil & Garasi Motor
                  </Link>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="mt-2 flex items-center gap-2.5 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-left text-sm font-medium text-red-300"
                  >
                    <LogOut className="h-4 w-4" />
                    Keluar Akun
                  </button>
                </>
              ) : (
                <>
                  <Link
                    href="/login"
                    onClick={() => setDrawerOpen(false)}
                    className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium text-zinc-200 hover:bg-obsidian-800"
                  >
                    <LogIn className="h-4 w-4" />
                    Masuk Akun
                  </Link>
                  <Link
                    href="/register"
                    onClick={() => setDrawerOpen(false)}
                    className="mt-1 flex items-center gap-2.5 rounded-xl bg-gradient-to-r from-orange-500 to-red-600 px-3.5 py-2.5 text-sm font-semibold text-white"
                  >
                    <UserPlus className="h-4 w-4" />
                    Daftar Rider Baru
                  </Link>
                </>
              )}
            </div>

            <div className="mt-auto rounded-xl border border-zinc-800 bg-obsidian-950 p-3 text-xs text-zinc-400">
              <div className="flex items-center gap-1.5 font-semibold text-orange-400">
                <ShieldAlert className="h-3.5 w-3.5" />
                Tips Keselamatan
              </div>
              <p className="mt-1 leading-relaxed">
                Aktifkan izin GPS pada halaman Live Radar agar posisi terpantau Road
                Captain & Sweeper.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Navigasi Utama Mobile"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-zinc-800/90 bg-obsidian-950/95 backdrop-blur-md md:hidden"
      >
        <div className="grid grid-cols-3">
          <Link
            href="/"
            className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium transition ${
              isHome ? "text-orange-400" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Compass className="h-4.5 w-4.5" />
            <span>Jadwal</span>
          </Link>

          <Link
            href={user ? "/profile" : "/login"}
            className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium transition ${
              isProfile || pathname === "/login"
                ? "text-orange-400"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            {user ? <User className="h-4.5 w-4.5" /> : <LogIn className="h-4.5 w-4.5" />}
            <span>{user ? "Profil" : "Masuk"}</span>
          </Link>

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium transition ${
              isTourDetail || drawerOpen
                ? "text-orange-400"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Menu className="h-4.5 w-4.5" />
            <span>Lainnya</span>
          </button>
        </div>
      </nav>
    </>
  );
}
