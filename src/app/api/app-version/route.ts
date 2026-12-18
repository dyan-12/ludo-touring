import { NextResponse } from "next/server";
import { LATEST_ANDROID_APK } from "@/lib/appVersion";

export const dynamic = "force-dynamic";

export async function GET() {
  const buildId =
    process.env.VERCEL_GIT_COMMIT_SHA ||
    process.env.VERCEL_DEPLOYMENT_ID ||
    "local";

  return NextResponse.json(
    {
      ...LATEST_ANDROID_APK,
      buildId,
    },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}
