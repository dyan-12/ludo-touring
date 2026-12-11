import crypto from "crypto";
import { eq, inArray, or } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { passwordResetOtps, users } from "@/db/schema";
import { hashPassword } from "@/lib/auth";
import {
  cleanText,
  getPhoneVariants,
  normalizeWhatsAppTarget,
} from "@/lib/validators";

export const dynamic = "force-dynamic";

function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!domain) return "***";
  const prefix = local.slice(0, 2);
  return `${prefix}***@${domain}`;
}

function maskPhone(phone: string): string {
  const digits = phone.replace(/[^0-9]/g, "");
  if (digits.length < 6) return "***";
  return `${digits.slice(0, 4)}****${digits.slice(-3)}`;
}

async function sendOtpEmail(toEmail: string, name: string, otp: string) {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) return { ok: false as const, reason: "missing_provider" as const };

  const fromEmail =
    process.env.RESEND_FROM_EMAIL?.trim() ||
    "Ludo Touring <onboarding@resend.dev>";
  const replyTo = process.env.BOT_EMAIL?.trim() || "akunadminkita@gmail.com";

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: fromEmail,
      reply_to: replyTo,
      to: [toEmail],
      subject: "Kode OTP Reset Password — Ludo Touring",
      html: `<div style="font-family:sans-serif;max-width:480px;margin:auto;padding:24px;background:#09090b;color:#fafafa;border-radius:16px;">
        <h2 style="color:#f97316;margin-top:0;">Ludo Touring — Reset Password</h2>
        <p>Halo <strong>${name}</strong>,</p>
        <p>Gunakan kode OTP berikut untuk mengatur ulang password akun Anda (berlaku 10 menit):</p>
        <div style="font-size:28px;font-weight:800;letter-spacing:6px;padding:14px 20px;background:#16161c;border:1px solid #272732;border-radius:12px;text-align:center;color:#facc15;">${otp}</div>
        <p style="font-size:12px;color:#a1a1aa;margin-top:16px;">Abaikan pesan ini jika Anda tidak merasa meminta reset password.</p>
      </div>`,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    console.error("Resend OTP error:", res.status, errText);
    return { ok: false as const, reason: "send_failed" as const };
  }

  return { ok: true as const };
}

async function sendOtpWhatsApp(phone: string, name: string, otp: string) {
  const token = process.env.FONNTE_TOKEN?.trim();
  if (!token) return { ok: false as const, reason: "missing_provider" as const };

  const target = normalizeWhatsAppTarget(phone);
  const message = `*LUDO TOURING — OTP RESET PASSWORD*\n\nHalo ${name},\nKode OTP Anda: *${otp}*\nBerlaku selama 10 menit. Jangan bagikan kode ini kepada siapa pun.`;

  const formBody = new URLSearchParams({
    target,
    message,
  });

  const res = await fetch("https://api.fonnte.com/send", {
    method: "POST",
    headers: {
      Authorization: token,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: formBody.toString(),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    console.error("Fonnte OTP error:", res.status, errText);
    return { ok: false as const, reason: "send_failed" as const };
  }

  try {
    const data = (await res.json()) as { status?: boolean; reason?: string };
    if (data && data.status === false) {
      console.error("Fonnte rejected OTP:", data.reason);
      return { ok: false as const, reason: "send_failed" as const };
    }
  } catch {
    // Abaikan jika respons bukan JSON
  }

  return { ok: true as const };
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const identifier = cleanText(body?.identifier, 180);
    const channel = body?.channel === "whatsapp" ? "whatsapp" : "email";

    if (!identifier) {
      return NextResponse.json(
        { error: "Masukkan Email, Username, atau No. WhatsApp akun Anda." },
        { status: 400 }
      );
    }

    // Pastikan provider OTP benar-benar tersedia sebelum membuat OTP
    if (channel === "email" && !process.env.RESEND_API_KEY?.trim()) {
      return NextResponse.json(
        {
          error:
            "Layanan pengirim OTP Email (RESEND_API_KEY) belum diatur di Vercel. Minta Admin mereset password Anda lewat Dashboard Admin atau tambahkan RESEND_API_KEY.",
          missing_provider: "email",
        },
        { status: 503 }
      );
    }
    if (channel === "whatsapp" && !process.env.FONNTE_TOKEN?.trim()) {
      return NextResponse.json(
        {
          error:
            "Layanan pengirim OTP WhatsApp (FONNTE_TOKEN) belum diatur di Vercel. Minta Admin mereset password Anda lewat Dashboard Admin atau tambahkan FONNTE_TOKEN.",
          missing_provider: "whatsapp",
        },
        { status: 503 }
      );
    }

    const normalizedLower = identifier.toLowerCase();
    const phoneVariants = getPhoneVariants(identifier);
    const conditions = [
      eq(users.email, normalizedLower),
      eq(users.username, normalizedLower),
    ];
    if (phoneVariants.length > 0) {
      conditions.push(inArray(users.phone, phoneVariants));
    }

    const db = getDb();
    const [user] = await db
      .select()
      .from(users)
      .where(or(...conditions))
      .limit(1);

    if (!user) {
      return NextResponse.json(
        { error: "Akun dengan Email / Username / No. WA tersebut tidak ditemukan." },
        { status: 404 }
      );
    }

    const otp = String(crypto.randomInt(100000, 999999));
    const otpHash = await hashPassword(otp);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await db.insert(passwordResetOtps).values({
      user_id: user.id,
      channel,
      otp_hash: otpHash,
      expires_at: expiresAt,
    });

    const delivery =
      channel === "whatsapp"
        ? await sendOtpWhatsApp(user.phone, user.name, otp)
        : await sendOtpEmail(user.email, user.name, otp);

    if (!delivery.ok) {
      return NextResponse.json(
        {
          error:
            delivery.reason === "missing_provider"
              ? "Gateway pengiriman OTP belum aktif di server."
              : "Gagal mengirim kode OTP ke tujuan. Periksa konfigurasi gateway.",
        },
        { status: 502 }
      );
    }

    const maskedTarget =
      channel === "whatsapp" ? maskPhone(user.phone) : maskEmail(user.email);

    return NextResponse.json({
      ok: true,
      channel,
      masked_target: maskedTarget,
      message: `Kode OTP 6 digit berhasil dikirim ke ${
        channel === "whatsapp" ? "WhatsApp" : "Email"
      } (${maskedTarget}).`,
    });
  } catch (error) {
    console.error("POST /api/auth/forgot-password error:", error);
    return NextResponse.json(
      { error: "Gagal memproses permintaan OTP reset password." },
      { status: 500 }
    );
  }
}
