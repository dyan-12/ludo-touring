import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || !user.tracking_token) {
    return NextResponse.json(
      { error: "Silakan login terlebih dahulu." },
      { status: 401 }
    );
  }

  const origin =
    process.env.NEXTAUTH_URL?.replace(/\/$/, "") ||
    new URL(req.url).origin;

  const tid =
    (user.username || user.name || "LT")
      .replace(/[^a-zA-Z0-9]/g, "")
      .slice(0, 2)
      .toUpperCase() || "LT";

  const config = {
    _type: "configuration",
    mode: 3, // HTTP Mode
    url: `${origin}/api/radar/owntracks/${user.tracking_token}`,
    tid,
    deviceId: user.username || `rider-${user.id}`,
    monitoring: 2, // Significant / Move mode
    locatorInterval: 15,
    locatorDisplacement: 20,
    ignoreInaccurateLocations: 150,
  };

  return new NextResponse(JSON.stringify(config, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="ludo-touring-${tid.toLowerCase()}.otrc"`,
    },
  });
}
