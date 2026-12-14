import { NextResponse } from "next/server";

export const runtime = "edge";
export const dynamic = "force-dynamic";

const UPSTREAM_APK_URL =
  "https://github.com/dyan-12/ludo-touring/releases/download/android-latest/ludo-touring.apk";

async function proxyApk(method: "GET" | "HEAD") {
  try {
    const upstream = await fetch(UPSTREAM_APK_URL, {
      method,
      redirect: "follow",
      cache: "no-store",
      headers: {
        "User-Agent": "LudoTouring-APK-Proxy/1.0",
      },
    });

    if (!upstream.ok) {
      return NextResponse.json(
        { error: "File APK belum tersedia di server rilis." },
        { status: upstream.status === 404 ? 404 : 502 }
      );
    }

    const headers = new Headers();
    headers.set("Content-Type", "application/vnd.android.package-archive");
    headers.set(
      "Content-Disposition",
      'attachment; filename="ludo-touring.apk"'
    );
    headers.set("Cache-Control", "no-store, max-age=0");
    const contentLength = upstream.headers.get("content-length");
    if (contentLength) {
      headers.set("Content-Length", contentLength);
    }

    return new Response(method === "HEAD" ? null : upstream.body, {
      status: 200,
      headers,
    });
  } catch (error) {
    console.error("APK download proxy error:", error);
    return NextResponse.json(
      { error: "Gagal mengambil file APK dari server rilis." },
      { status: 502 }
    );
  }
}

export async function GET() {
  return proxyApk("GET");
}

export async function HEAD() {
  return proxyApk("HEAD");
}
