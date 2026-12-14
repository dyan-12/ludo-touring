import { NextResponse } from "next/server";
import { LATEST_ANDROID_APK } from "@/lib/appVersion";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(LATEST_ANDROID_APK, {
    headers: {
      "Cache-Control": "no-store, max-age=0",
    },
  });
}
