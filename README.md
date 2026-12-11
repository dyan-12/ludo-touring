# Ludo Touring — Aplikasi Manajemen Touring Komunitas Motor (PWA)

Aplikasi web full-stack responsif (**PWA / Mobile-First**) untuk manajemen perjalanan touring komunitas motor **Ludo Touring** (`https://ludo-touring.vercel.app`).

## Fitur Utama

1. **Beranda & Jadwal Touring (`/`):**
   - Daftar event touring (*Mendatang*, *Berjalan*, *Selesai*) lengkap dengan kode unik sekuensial (`LT-YYYYMM-XXX`), titik kumpul, tujuan, estimasi jarak, dan jumlah peserta.
   - Pencarian & filter langsung di backend PostgreSQL, form pembuatan jadwal baru, dan tombol bergabung ke rombongan.
2. **Detail Touring & Manajemen Rombongan (`/tours/[id]` — Tab Rombongan):**
   - Daftar peserta lengkap dengan jenis motor, nomor kontak, dan peran di jalan (`Road Captain`, `Voorijder`, `Sweeper`, `Safety Officer`, `Member`).
   - Pembuat acara dapat mengubah peran peserta dan status perjalanan secara langsung.
3. **Live Radar & Tombol Darurat SOS (`/tours/[id]` — Tab Live Radar):**
   - Peta interaktif **Leaflet + OpenStreetMap** (`ssr: false`) dengan marker berbeda warna per peran.
   - Sinkronisasi posisi GPS browser otomatis setiap **5 detik** ke Neon PostgreSQL.
   - Tombol **SOS / Darurat** (*Ban Bocor*, *Mogok*, *Habis Bensin*, *Medis*) yang langsung menandai marker berdenyut merah, menampilkan banner peringatan, dan menyiapkan pesan koordinat Google Maps siap kirim ke **WhatsApp**.
4. **Patungan & Log Biaya Touring (`/tours/[id]` — Tab Patungan):**
   - Mencatat pengeluaran selama perjalanan dan menghitung otomatis **patungan rata per peserta**, posisi saldo, serta rekomendasi pelunasan (*siapa bayar berapa ke siapa*).
   - Tombol **Kirim ke WhatsApp** dan **Salin Rekap** untuk membagikan laporan patungan ke grup komunitas.

---

## Tech Stack

- **Framework:** Next.js 14 (App Router) + TypeScript
- **UI & Styling:** Tailwind CSS (Dark Mode sporty aksen oranye/merah) + Lucide Icons + PWA Manifest
- **Database:** Neon (Serverless PostgreSQL) + Drizzle ORM
- **Peta:** Leaflet.js + OpenStreetMap (`next/dynamic` dengan `ssr: false`)
- **Autentikasi:** Sesi JWT HTTP-only cookie (`jose` + `bcryptjs`) menggunakan `NEXTAUTH_SECRET`

---

## Cara Menghubungkan ke Neon, Push Skema, & Deploy ke Vercel

### 1. Siapkan Database Neon (PostgreSQL)
1. Masuk ke [Neon Console](https://console.neon.tech) dan buat project baru (misal: `ludo-touring`, region Singapore `ap-southeast-1`).
2. Salin **Connection String** PostgreSQL (format `postgresql://...@...neon.tech/neondb?sslmode=require`).

### 2. Setup Lokal & Push Skema Database
1. Salin file `.env.example` menjadi `.env`:
   ```bash
   cp .env.example .env
   ```
   *(Di PowerShell Windows: `Copy-Item .env.example .env`)*
2. Isi variabel di dalam `.env`:
   ```env
   DATABASE_URL="postgresql://username:password@ep-xxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require"
   NEXTAUTH_URL="http://localhost:3000"
   NEXTAUTH_SECRET="ganti-dengan-string-acak-minimal-32-karakter"
   ```
3. Install dependencies & push skema Drizzle ke Neon:
   ```bash
   npm install
   npx drizzle-kit push
   ```
   *(Atau gunakan `npm run db:push`.)*
4. *(Opsional)* Isi data contoh untuk uji coba awal:
   ```bash
   npm run db:seed
   ```
   Akun demo hasil seed: `raka@ludotouring.id` / `Ludo1234!`.
5. Jalankan server lokal:
   ```bash
   npm run dev
   ```

### 3. Push ke GitHub
```bash
git init
git add .
git commit -m "feat: initial Ludo Touring PWA with Neon and Leaflet Radar"
git branch -M main
git remote add origin https://github.com/<username-github>/ludo-touring.git
git push -u origin main
```

### 4. Deploy ke Vercel (`https://ludo-touring.vercel.app`)
1. Buka [Vercel Dashboard](https://vercel.com/new) dan **Import** repositori GitHub `ludo-touring`.
2. Pada bagian **Environment Variables**, tambahkan 3 variabel berikut:
   - `DATABASE_URL` = Connection string Neon PostgreSQL Anda
   - `NEXTAUTH_URL` = `https://ludo-touring.vercel.app`
   - `NEXTAUTH_SECRET` = String acak minimal 32 karakter (contoh: hasil `openssl rand -base64 32`)
3. Klik **Deploy**. Vercel akan menjalankan `npm run build` dan mengonlinekan aplikasi ke domain produksi.

---

## Skrip NPM Penting

- `npm run dev` — Menjalankan mode development lokal
- `npm run typecheck` — Memeriksa tipe TypeScript (`tsc --noEmit`)
- `npm run lint` — Memeriksa aturan ESLint (`next lint`)
- `npm run build` — Build produksi untuk verifikasi kesiapan Vercel
- `npm run db:push` — Push skema `src/db/schema.ts` ke database Neon
- `npm run db:generate` — Membuat file migrasi SQL Drizzle
- `npm run db:seed` — Mengisi data demo awal (aman dijalankan, otomatis skip jika data sudah ada)
