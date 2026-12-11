import "dotenv/config";
import bcrypt from "bcryptjs";
import { eq, isNull } from "drizzle-orm";
import { getDb } from "./index";
import { expenses, tourParticipants, tours, users } from "./schema";

async function seed() {
  const db = getDb();

  // Pastikan user yang sudah ada memiliki username & minimal 1 admin aktif
  const rakaExisting = await db
    .select()
    .from(users)
    .where(eq(users.email, "raka@ludotouring.id"))
    .limit(1);

  if (rakaExisting[0]) {
    await db
      .update(users)
      .set({
        username: rakaExisting[0].username ?? "raka",
        role: "admin",
      })
      .where(eq(users.id, rakaExisting[0].id));
  }

  const usersMissingUsername = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(isNull(users.username));

  for (const u of usersMissingUsername) {
    const base = u.email.split("@")[0].replace(/[^a-z0-9_]/gi, "").toLowerCase() || "rider";
    await db
      .update(users)
      .set({ username: `${base}_${u.id}` })
      .where(eq(users.id, u.id));
  }

  const existingTours = await db.select({ id: tours.id }).from(tours).limit(1);
  if (existingTours.length > 0) {
    console.log("Sinkronisasi admin/username selesai. Data touring sudah ada.");
    return;
  }

  const passwordHash = await bcrypt.hash("Ludo1234!", 10);

  const demoUsers = [
    {
      name: "Raka Pratama",
      username: "raka",
      email: "raka@ludotouring.id",
      password_hash: passwordHash,
      motor_type: "Yamaha XMAX 250",
      phone: "081234567801",
      role: "admin",
    },
    {
      name: "Dimas Wijaya",
      username: "dimas",
      email: "dimas@ludotouring.id",
      password_hash: passwordHash,
      motor_type: "Honda ADV 160",
      phone: "081234567802",
      role: "member",
    },
    {
      name: "Bagus Santoso",
      username: "bagus",
      email: "bagus@ludotouring.id",
      password_hash: passwordHash,
      motor_type: "Kawasaki Versys-X 250",
      phone: "081234567803",
      role: "member",
    },
  ];

  const userIds: number[] = [];
  for (const item of demoUsers) {
    const found = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, item.email))
      .limit(1);

    if (found[0]) {
      userIds.push(found[0].id);
    } else {
      const [inserted] = await db.insert(users).values(item).returning({ id: users.id });
      userIds.push(inserted.id);
    }
  }

  const now = new Date();
  const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}`;

  const [tour1] = await db
    .insert(tours)
    .values({
      tour_code: `LT-${ym}-001`,
      title: "Sunmori Lembang - Ciater",
      date: new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000),
      meeting_point: "SPBU Shell Pasteur, Bandung",
      destination: "Ciater Highland Resort, Subang",
      distance_km: 74,
      status: "ongoing",
      created_by: userIds[0],
    })
    .returning();

  await db.insert(tours).values({
    tour_code: `LT-${ym}-002`,
    title: "Touring Malam Pantai Pangandaran",
    date: new Date(now.getTime() + 9 * 24 * 60 * 60 * 1000),
    meeting_point: "Rest Area KM 125 Cipularang",
    destination: "Pantai Barat Pangandaran",
    distance_km: 215,
    status: "upcoming",
    created_by: userIds[0],
  });

  await db.insert(tourParticipants).values([
    {
      tour_id: tour1.id,
      user_id: userIds[0],
      role: "Road Captain",
      lat: -6.89148,
      lng: 107.61066,
      is_sos: false,
    },
    {
      tour_id: tour1.id,
      user_id: userIds[1],
      role: "Voorijder",
      lat: -6.8654,
      lng: 107.6182,
      is_sos: false,
    },
    {
      tour_id: tour1.id,
      user_id: userIds[2],
      role: "Sweeper",
      lat: -6.8812,
      lng: 107.6145,
      is_sos: false,
    },
  ]);

  await db.insert(expenses).values([
    {
      tour_id: tour1.id,
      title: "Kopi & Sarapan Pagi Rombongan",
      amount: 195000,
      paid_by: userIds[0],
    },
    {
      tour_id: tour1.id,
      title: "Tiket Masuk Parkir Ciater",
      amount: 75000,
      paid_by: userIds[1],
    },
  ]);

  console.log("Seed demo Ludo Touring berhasil. Admin demo: raka@ludotouring.id (username: raka) / Ludo1234!");
}

seed().catch((error) => {
  console.error("Seed gagal:", error);
  process.exit(1);
});
