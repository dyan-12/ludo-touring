# PRD: Ludo Touring — Manajemen Perjalanan Touring Komunitas Motor

---

## ZONA ATAS: SPESIFIKASI KEBUTUHAN PRODUK (BLUEPRINT AWAL)

### 1. Nama Projek & Problem Statement
- **Nama Aplikasi:** **Ludo Touring**
- **Domain Produksi:** `https://ludo-touring.vercel.app`
- **Problem Statement:**
  Saat touring motor berkelompok, rombongan sering terpecah di jalan, kehilangan koordinasi posisi real-time (terutama antara *Voorijder*, rombongan tengah, dan *Sweeper*), lambat merespons anggota yang mengalami kendala darurat (ban bocor, mogok, habis bensin, atau medis), serta kerepotan mencatat dan membagi biaya patungan (bensin, makan, penginapan, tol/tiket) secara transparan di akhir perjalanan.
  **Ludo Touring** hadir sebagai aplikasi web **PWA / Mobile-First** yang ringan, cepat diakses dari HP di perjalanan, terhubung langsung ke database cloud **Neon PostgreSQL**, dan di-host di **Vercel**.

### 2. Peran Pengguna (User Roles)
1. **Pembuat Acara (Event Creator / Admin Rombongan):**
   - Membuat jadwal touring baru, mengubah status perjalanan (`upcoming`, `ongoing`, `completed`), dan mengatur peran setiap anggota yang bergabung (`Road Captain`, `Voorijder`, `Sweeper`, `Safety Officer`, `Member`).
2. **Anggota Rombongan (Tour Participant):**
   - Mendaftar/masuk akun, melihat daftar touring, bergabung ke rombongan, membagikan posisi GPS berkala pada **Live Radar**, mengirim dan mematikan **SOS Darurat** miliknya sendiri, mencatat pengeluaran patungan, serta membagikan rekap patungan dan titik SOS ke grup **WhatsApp**.

### 3. Arsitektur & Lingkungan Kerja
- **Pola Arsitektur:** **Modular Full-Stack Next.js (App Router)** — Frontend UI (React Client/Server Components) dan Backend API Route Handlers berada dalam satu repositori terstruktur agar ringkas di-deploy ke Vercel namun tetap terpisah rapi per domain (`auth`, `tours`, `participants`, `radar`, `expenses`).
- **Frontend & PWA:** Next.js (App Router) + TypeScript, Tailwind CSS (Dark Mode sporty aksen oranye `#F97316` & merah `#EF4444`), Lucide Icons (SVG konsisten), Web App Manifest (`/manifest.webmanifest` + ikon PWA) agar dapat di-install ke layar utama HP.
- **Peta Interaktif:** Leaflet.js + OpenStreetMap tiles dimuat dengan `next/dynamic(..., { ssr: false })` agar bebas error `window is not defined` saat build SSR di Vercel.
- **Backend & Database:** Next.js Route Handlers (`/api/*`) + **Neon Serverless PostgreSQL** (`@neondatabase/serverless`) + **Drizzle ORM** (`drizzle-orm` & `drizzle-kit`).
- **Autentikasi:** Sistem sesi ringan berbasis **NextAuth.js (Auth.js v4 / Credentials Provider)** atau JWT cookie terenkripsi HTTP-only (`NEXTAUTH_SECRET` + `bcryptjs`) menggunakan Email & Password, lengkap dengan form Daftar Akun (Nama, Email, Password, Jenis Motor, No. HP). Siap jalan di Vercel cukup dengan `DATABASE_URL`, `NEXTAUTH_URL`, dan `NEXTAUTH_SECRET`.

### 4. Alur Kerja Aplikasi (User Flow)
1. **Akses & Masuk (`/login` & `/register`):**
   - Pengguna baru mendaftar dengan mengisi Nama, Email, Password, Jenis Motor (mis. NMAX 155, ADV 160, CBR250RR), dan No. HP.
   - Pengguna lama login dengan Email + Password; sesi disimpan aman di cookie HTTP-only.
2. **Beranda & Jadwal Touring (`/`):**
   - Menampilkan ringkasan metrik rombongan dalam grid 2–3 kolom, filter status (`Semua`, `Mendatang`, `Berjalan`, `Selesai`), pencarian backend (*search + pagination*), serta daftar kartu jadwal touring (judul, kode touring, tanggal, titik kumpul, tujuan, jarak km, jumlah peserta).
   - Tombol **"Buat Jadwal"** membuka modal/halaman form pembuatan touring baru (pembuat otomatis bergabung sebagai `Road Captain`).
   - Tombol **"Gabung Rombongan"** mendaftarkan pengguna aktif ke tabel `tour_participants` dengan peran awal `Member`.
3. **Detail Touring & Manajemen Rombongan (`/tours/[id]` — Tab Rombongan):**
   - Menampilkan info rute, status perjalanan (bisa diubah Pembuat Acara), dan daftar lengkap peserta beserta *badge* peran (`Road Captain`, `Voorijder`, `Sweeper`, `Safety Officer`, `Member`) dan jenis motor.
   - Pembuat Acara memiliki dropdown untuk mengubah peran peserta secara instan dengan *Optimistic UI* + sinkronisasi database.
4. **Live Radar & Tombol Darurat SOS (`/tours/[id]` — Tab Live Radar):**
   - Peta Leaflet menampilkan marker seluruh peserta yang memiliki koordinat GPS. Marker berstatus **SOS** berdenyut merah mencolok lengkap dengan popup jenis kendala, jenis motor, waktu update terakhir, dan tombol **"Bagikan Lokasi SOS ke WhatsApp"**.
   - Saat layar peta dibuka, *browser geolocation* aktif mengirim koordinat pengguna ke server setiap **5 detik** (dilengkapi indikator status GPS & tombol jeda/refresh manual).
   - Tombol **"SOS / Darurat"** membuka modal pilihan cepat kendala (**Ban Bocor**, **Mogok**, **Habis Bensin**, **Medis** + catatan opsional), langsung mengambil koordinat GPS terkini, menyimpan `is_sos = true` ke Neon, memicu banner peringatan SOS bagi seluruh peserta, dan menyediakan tombol kirim darurat ke grup WhatsApp. Pelapor dapat menekan **"Kendala Selesai / Matikan SOS"** untuk mengembalikan status normal.
5. **Patungan & Log Biaya (`/tours/[id]` — Tab Patungan):**
   - Setiap anggota rombongan dapat mencatat pengeluaran (`title`, `amount`, `paid_by` otomatis atau pilih pembayar).
   - Sistem menghitung otomatis: **Total Pengeluaran**, **Rata-rata Patungan per Peserta** (`Total / Jumlah Peserta`), saldo masing-masing peserta (lebih bayar / kurang bayar), dan daftar rekomendasi transfer (*settlement* siapa bayar berapa ke siapa).
   - Tombol **"Kirim Rekap ke WhatsApp"** menyusun pesan teks rapi berisi daftar pengeluaran, total biaya, patungan per orang, dan rincian transfer, lalu membuka `https://wa.me/?text=...` (atau salin clipboard).

### 5. Desain Basis Data (PostgreSQL / Neon — Drizzle ORM)

| Tabel | Kolom | Tipe Data | Keterangan & Contoh Isi |
| :--- | :--- | :--- | :--- |
| **`users`** | `id` | `serial` PK | `1` |
| | `name` | `text` NOT NULL | `"Raka Pratama"` |
| | `email` | `text` UNIQUE NOT NULL | `"raka@ludotouring.id"` |
| | `password_hash` | `text` NOT NULL | Hash bcrypt password user |
| | `motor_type` | `text` NOT NULL | `"Yamaha XMAX 250"` |
| | `phone` | `text` NOT NULL | `"081234567890"` |
| | `created_at` | `timestamp` DEFAULT NOW | `2026-12-11T05:00:00Z` |
| **`tours`** | `id` | `serial` PK | `1` |
| | `tour_code` | `text` UNIQUE NOT NULL | `"LT-202612-001"` (Auto-generated backend MAX+1) |
| | `title` | `text` NOT NULL | `"Sunmori Lembang - Ciater"` |
| | `date` | `timestamp` NOT NULL | `2026-12-15T06:00:00Z` |
| | `meeting_point` | `text` NOT NULL | `"SPBU Shell Pasteur"` |
| | `destination` | `text` NOT NULL | `"Pemandian Air Panas Ciater"` |
| | `distance_km` | `integer` NOT NULL | `68` |
| | `status` | `text` NOT NULL | `"upcoming"` / `"ongoing"` / `"completed"` |
| | `created_by` | `integer` FK -> `users.id` | `1` |
| | `created_at` | `timestamp` DEFAULT NOW | `2026-12-11T05:10:00Z` |
| **`tour_participants`** | `id` | `serial` PK | `1` |
| | `tour_id` | `integer` FK -> `tours.id` | `1` |
| | `user_id` | `integer` FK -> `users.id` | `1` |
| | `role` | `text` NOT NULL | `"Road Captain"`, `"Voorijder"`, `"Sweeper"`, `"Safety Officer"`, `"Member"` |
| | `lat` | `doublePrecision` NULL | `-6.89148` |
| | `lng` | `doublePrecision` NULL | `107.61066` |
| | `is_sos` | `boolean` DEFAULT false | `false` / `true` |
| | `sos_message` | `text` NULL | `"Ban Bocor - Butuh tambal tubeless"` |
| | `updated_at` | `timestamp` DEFAULT NOW | `2026-12-11T06:15:00Z` |
| **`expenses`** | `id` | `serial` PK | `1` |
| | `tour_id` | `integer` FK -> `tours.id` | `1` |
| | `title` | `text` NOT NULL | `"Kopi & Sarapan Rombongan"` |
| | `amount` | `integer` NOT NULL | `240000` (IDR bulat) |
| | `paid_by` | `integer` FK -> `users.id` | `1` |
| | `created_at` | `timestamp` DEFAULT NOW | `2026-12-11T08:30:00Z` |

*(Catatan: Unique index pada `(tour_id, user_id)` di `tour_participants` mencegah 1 user bergabung ganda ke touring yang sama.)*

### 6. Aturan Validasi & Logika Khusus
- **Penomoran Sekuensial Otomatis:** `tour_code` dibuat otomatis di backend dengan format `LT-YYYYMM-XXX` menggunakan query `MAX` periode bulan berjalan dalam transaksi database agar anti-duplikasi.
- **Pencarian & Pagination Backend:** Daftar touring pada `GET /api/tours` menjalankan filter `status`, pencarian kata kunci (`title`, `meeting_point`, `destination`, `tour_code`), serta `limit` & `offset` murni di PostgreSQL.
- **Otorisasi Aksi:**
  - Ubah peran peserta & ubah status touring (`PATCH /api/tours/[id]` dan `PATCH /api/tours/[id]/participants/[participantId]`): hanya diizinkan jika `session.user.id === tour.created_by`.
  - Update lokasi GPS (`PATCH /api/tours/[id]/radar`) & SOS: hanya peserta yang tergabung di `tour_id` tersebut; mematikan status SOS hanya oleh pemilik baris `user_id` terkait.
  - Tambah/hapus pengeluaran (`POST/DELETE /api/tours/[id]/expenses`): setiap peserta yang sudah bergabung di `tour_id` dapat mencatat pengeluaran; penghapusan diizinkan untuk pencatat/pembayar atau pembuat acara.
- **Anti-Bug UI & Caching:**
  - Seluruh form memakai `e.preventDefault()`, tombol disable saat loading dengan pemulihan otomatis di blok `try/catch/finally` (anti-deadlock), konfirmasi memakai modal kustom (tanpa `alert`/`confirm` bawaan browser), dan cache memori sisi klien di-invalidate otomatis setiap kali terjadi mutasi data.
- **Kesiapan Build & Deploy Vercel:**
  - Komponen peta menggunakan `dynamic(() => import(...), { ssr: false })`.
  - Disediakan `.env.example`, konfigurasi bersih `next.config.mjs`, script `db:push` & `db:generate` pada `package.json`, dan panduan lengkap Neon + GitHub + Vercel di `README.md`.

### 7. Rencana Antarmuka (Halaman & Komponen)
1. **Header & Navigasi Pintar Mobile-First:**
   - Top header ringkas dengan logo vektor **Ludo Touring**, badge status koneksi, tombol profil/logout, dan menu navigasi bawah (*bottom tab bar*) di layar HP + menu overflow ("Lainnya") jika diperlukan.
2. **Halaman Auth (`/login`, `/register`):**
   - Form bersih Dark Mode dengan validasi input, toggle tampilkan password, dan feedback toast/inline error.
3. **Halaman Beranda (`/`)**:
   - Grid 3 kolom metrik ringkas (`Total Touring`, `Touring Aktif/Mendatang`, `Rombongan Diikuti`).
   - Filter status, kotak pencarian backend, tombol **"Buat Jadwal"**, tombol **"Refresh Data"**, dan daftar kartu touring responsif.
4. **Halaman Detail Touring (`/tours/[id]`)**:
   - Ringkasan rute (Kode, Tanggal, Titik Kumpul, Tujuan, Jarak km, Status, Tombol Gabung / Keluar).
   - **3 Tab Utama:**
     - **Tab 1 — Rombongan:** Daftar peserta, badge role berwarna sporty, dropdown ubah peran (khusus Pembuat Acara).
     - **Tab 2 — Live Radar & SOS:** Banner peringatan SOS aktif (jika ada anggota darurat), peta Leaflet full-bleed responsif, panel kontrol GPS (status auto-update 5 detik, jeda/lanjut, refresh), tombol merah besar **"SOS / DARURAT"** + modal pilihan kendala + tombol kirim ke WhatsApp.
     - **Tab 3 — Patungan & Biaya:** Grid metrik biaya (Total, Rata-rata/Orang, Jumlah Item), form tambah pengeluaran cepat, tabel fluid rincian biaya, panel ringkasan saldo & *settlement* ("Siapa bayar siapa"), serta tombol **"Bagikan Rekap ke WhatsApp"**.

### 8. Kriteria Pengujian (User Acceptance Checklist)
- [ ] Daftar akun baru (Nama, Email, Password, Jenis Motor, No. HP) dan login berhasil lalu sesi bertahan saat refresh halaman.
- [ ] Membuat jadwal touring baru menghasilkan kode `LT-YYYYMM-XXX` otomatis dan pembuat otomatis menjadi `Road Captain`.
- [ ] Akun kedua dapat bergabung ke rombongan sebagai `Member`, lalu Pembuat Acara dapat mengubah perannya menjadi `Voorijder` atau `Sweeper`.
- [ ] Tab Live Radar merender peta OpenStreetMap tanpa error SSR, mengirim koordinat GPS otomatis setiap 5 detik saat izin lokasi diberikan, dan menampilkan posisi anggota di peta.
- [ ] Menekan tombol **SOS / Darurat** (mis. `Ban Bocor`) menandai marker berdenyut merah, memunculkan banner alert, menyiapkan link WhatsApp dengan koordinat Google Maps, dan dapat dimatikan kembali oleh pelapor.
- [ ] Menambah biaya patungan di tab Patungan langsung menghitung ulang total biaya, pembagian rata per peserta, rekomendasi transfer, serta menghasilkan pesan WhatsApp yang rapi.
- [ ] `npm run lint`, `npx tsc --noEmit`, dan `npm run build` berjalan sukses tanpa error untuk kesiapan deploy Vercel.

---

## ZONA BAWAH: MASTER CONTEXT & LOGIKA SISTEM TERKINI (LIVING CONTEXT)

### Status Arsitektur & Lingkungan Aktif
- **Status Projek:** Implementasi penuh selesai (Next.js 14 App Router + TypeScript + Tailwind Dark Mode + Drizzle ORM + Neon Serverless + Leaflet `ssr: false` + PWA).
- **Stack Terpilih:** Next.js App Router (TypeScript), Tailwind CSS + Lucide React, Leaflet + OpenStreetMap (`ssr: false`), Drizzle ORM + `@neondatabase/serverless`, Autentikasi Email + Password berbasis JWT cookie HTTP-only (`jose` + `bcryptjs` dengan `NEXTAUTH_SECRET`).
- **Target Produksi:** `https://ludo-touring.vercel.app` (PWA / Mobile-First Dark Mode oranye-merah).

### Skema Kolom Database Terkini
- `users`: `id`, `name`, `username` (UNIQUE), `email` (UNIQUE), `password_hash`, `motor_type`, `phone`, `role` (`admin` / `member`), `last_seen_at`, `last_map_at`, `tracking_token` (UNIQUE), `avatar_url`, `created_at`
- `tours`: `id`, `tour_code`, `title`, `date`, `meeting_point`, `meeting_lat`, `meeting_lng`, `destination`, `dest_lat`, `dest_lng`, `return_mode`, `distance_km`, `status`, `created_by`, `created_at`
- `tour_participants`: `id`, `tour_id`, `user_id`, `role`, `approval_status` (`pending` / `approved` / `rejected`), `lat`, `lng`, `is_sos`, `sos_message`, `updated_at`
- `expenses`: `id`, `tour_id`, `title`, `amount`, `paid_by`, `created_at`
- `participation_payments`: `id`, `tour_id`, `from_user_id`, `to_user_id`, `amount`, `note`, `created_at`
- `password_reset_otps`: `id`, `user_id`, `channel` (`email` / `whatsapp`), `otp_hash`, `expires_at`, `used_at`, `created_at`

### Logik Bisnis & Formula Hitung Terkini
- **Autentikasi & Lupa Password:** Login mendukung `username`, `email`, atau nomor WhatsApp (normalisasi `08`/`628`/`+628`) + password. Lupa password mengirim OTP 6 digit ber-TTL 10 menit melalui `RESEND_API_KEY` (Email) atau `FONNTE_TOKEN` (WhatsApp), dengan opsi cadangan Admin Reset Password di `/admin`.
- **Dashboard Admin (`/admin`):** Khusus `users.role === "admin"`, mengelola pendaftaran member baru, ubah role, reset password, serta CRUD jadwal & tujuan touring.
- **Jam Real-Time & Radar Lintas Halaman:** Jam header (`DeviceClock`) mendeteksi zona waktu lokal perangkat secara otomatis (`WIB`/`WITA`/`WIT`/IANA). Pelacak GPS global (`POST /api/radar/heartbeat`) terus memperbarui koordinat user ke seluruh touring aktif selama aplikasi terbuka, dilengkapi *Screen Wake Lock* agar layar tidak tidur di jalan.
- **Pembagian Patungan:** `patunganPerOrang = Math.ceil(totalPengeluaran / jumlahPeserta)` (dengan rincian saldo `selisih = totalDibayarUser - patunganPerOrang` dan algoritma *greedy settlement* untuk meminimalkan jumlah transaksi transfer).
- **Hak Akses:** Pembuat Acara (`tours.created_by`) dan Admin (`users.role === "admin"`) dapat mengubah `role` peserta dan `status` touring. Setiap peserta rombongan dapat menambah pengeluaran dan menonaktifkan `is_sos` miliknya sendiri.

### Log Pembaruan Resmi
- `2026-12-11`: Inisialisasi `ZettBOT.md` dan penyusunan blueprint awal `prd.md` setelah sesi wawancara produk selesai.
- `2026-12-11`: Pembangunan penuh aplikasi **Ludo Touring** (skema Drizzle Neon, API auth/tours/radar/expenses, UI Dark Mode PWA, Leaflet Live Radar 5 detik, SOS Darurat + WhatsApp, dan Patungan + Settlement).
- `2026-12-11`: Penambahan indikator diagnostik `db_configured` & `auth_secret_configured` pada `/api/health` dan pesan error eksplisit jika `DATABASE_URL` belum terpasang di environment produksi.
- `2026-12-11`: Penambahan Dashboard Admin (`/admin`), jam real-time sesuai lokasi perangkat (`DeviceClock`), login multi-identitas (`username`/`email`/`WA`) + alur Lupa Password OTP (`/forgot-password` + `password_reset_otps`), serta Global Continuous Radar (`/api/radar/heartbeat`) + Screen Wake Lock.
- `2026-12-11`: Penambahan tombol Edit Member (modal edit lengkap) & indikator status `ONLINE` (saat membuka app / ikut touring / membuka map) di `/admin`, endpoint `/api/presence`, serta konfigurasi pengirim bot WA (`082171528874`) & reply-to Email (`akunadminkita@gmail.com`).
- `2026-12-11`: Penambahan dukungan Background GPS 24/7 untuk Android (**Capacitor APK** + `@capacitor-community/background-geolocation` + GitHub Actions builder) dan iPhone (**OwnTracks HTTP / `.otrc`** & **Traccar Client** webhook dengan `users.tracking_token`).
- `2026-12-13`: Penambahan middleware auth wajib mulai dari `/login`, marker peta foto profil/inisial + ring hijau/merah + ring luar biru Road Captain, tombol Bayar Partisipasi & rincian pengeluaran + share WA per member, pembatasan akses detail/radar khusus member terverifikasi, alur verifikasi Admin saat gabung rombongan, dan optimasi tap responsif tanpa delay.
- `2026-12-14`: Penambahan fitur **Pengeluaran Pribadi Per Member** (`personal_expenses` table, role `Bendahara`, API CRUD `/api/tours/[id]/personal-expenses` khusus Admin & Bendahara + tombol Share WA per member), sinkronisasi **Live Radar Auto 2 Detik**, halaman **Hub Pencari (`/hub`)** berbasis email terdaftar + penyimpanan koordinat `users.lat`/`users.lng`, serta input **Jenis Kendala SOS Ketik Sendiri** di modal SOS.
- `2026-12-14`: Optimasi Background GPS APK (`distanceFilter: 0` + heartbeat cadangan 2 detik + `visibilitychange` instant sync) dan penyesuaian jendela status Online (`ONLINE_WINDOW_MS = 180 detik`) agar status tidak mudah berubah Offline saat berhenti atau layar terkunci.
- `2026-12-14`: Penggantian ikon launcher APK (`mipmap-*`) & PWA (`public/icons/icon-192.png`, `icon-512.png`) memakai logo resmi **LudoTour**; pembuatan service native Android `NativeRadarService` + `NativeRadarPlugin` (`WakeLock` + `LocationManager` + `HttpURLConnection` langsung ke `/api/radar/heartbeat` tanpa tergantung WebView JS); prompt izin *"Izinkan Lokasi Sepanjang Waktu"* & *"Matikan Pembatasan Baterai"*; serta penambahan `error.tsx`/`global-error.tsx` dan perbaikan `sw.js` v3 agar tidak terjadi error client-side di HP.
- `2026-12-14`: Penghapusan menu/teks *Hub Pencari* dari navigasi & Live Radar; penambahan pemilihan titik lokasi tujuan akhir di peta (`tours.dest_lat`, `tours.dest_lng`) khusus **Road Captain** + rute jalan terbaik via OSRM & Google Maps di Live Radar; tombol aksi & dialog **"Akhiri Radar Touring"** pada notifikasi Android; badge otomatis **"Sudah Sampai"** di samping *Online* saat rider berada dalam radius `150m` dari tujuan; tombol **Edit & Hapus** pada kartu Rincian Pengeluaran per member + `PATCH /api/tours/[id]/expenses/[expenseId]`; serta penataan 3 tombol form Patungan agar sejajar rapi di layar HP.
- `2026-12-14`: Status Online/Offline instan saat login (`/api/auth/login`) dan logout (`/api/auth/logout`); penggantian logo header [Navbar.tsx](src/components/Navbar.tsx) & [login/page.tsx](src/app/login/page.tsx) memakai logo **LudoTour**; penghapusan blok catatan/instruksi pada [profile/page.tsx](src/app/profile/page.tsx); serta tombol **Fokus Map** layar penuh lengkap dengan tombol panah **Kembali** pada [RadarMap.tsx](src/components/RadarMap.tsx).
- `2026-12-14`: Menyembunyikan kartu *Rincian Pengeluaran & Share Per Member* di [ExpensesTab.tsx](src/components/ExpensesTab.tsx) sebelum ada catatan pengeluaran/partisipasi; perbaikan mode **Fokus Map** layar penuh (`100vw x 100dvh`, `ResizeObserver`, `tileLayer.redraw()`, `z-[1100]`) agar peta tidak blank hitam; serta menonaktifkan attribution bar Leaflet (`attributionControl: false`).
- `2026-12-14`: Penyempurnaan [RadarMap.tsx](src/components/RadarMap.tsx) agar gambar peta tetap tampil stabil tanpa `redraw()` setiap 2 detik, pergerakan marker member tetap live tiap 2 detik secara mulus via `setLatLng`, portal fullscreen `document.body` untuk **Fokus Map** dengan tombol panah **Kembali**, serta fallback otomatis tile server ke CartoDB Voyager saat `tileerror`.
- `2026-12-14`: Penguatan background tracking layar mati pada APK (`v1.0.4`) melalui penambahan `WifiManager.WifiLock`, `AlarmManager.setAndAllowWhileIdle` wakeup tiap 45 detik agar tetap mengirim heartbeat saat Doze Mode, `android:stopWithTask="false"`, dan auto-start tracking di `ToastProvider.tsx` saat user kembali dari pengaturan izin HP.
- `2026-12-14`: Penghapusan teks `RIDE TOGETHER • LIVE RADAR` dan penambahan sapaan *"hallo, selamat datang (nama member)"* di samping `LUDO TOURING` pada [Navbar.tsx](src/components/Navbar.tsx); serta penambahan mekanisme **Force APK Update** sebelum membuka aplikasi (`/api/app-version` + `NativeRadarPlugin` `versionCode`/`versionName` + layar wajib update di `ToastProvider.tsx` untuk APK `v1.0.5` `versionCode 6`).
- `2026-12-14`: Perbaikan rute OSRM di `RadarMap.tsx` agar garis rute tidak hilang sebelum sampai tujuan; serta implementasi fitur **Boncengan / Pasangan** (skema `v8` kolom `plate_number`, `default_tandem_*`, `tandem_*`, endpoint `/api/members/directory`, penggabungan dua avatar dalam satu lingkaran radar dengan label `"A boncengan dengan B, Motor ..."` & failover radar saat salah satu offline di `tourAccess.ts` + `RadarMap.tsx`, tombol & modal `Boncengan` di `ParticipantsTab.tsx`, serta input plat nomor & boncengan default di `/register` & `/profile`).
- `2026-12-14`: Mengubah tautan nomor HP member di [ParticipantsTab.tsx](src/components/ParticipantsTab.tsx) & popup [RadarMap.tsx](src/components/RadarMap.tsx) agar langsung terhubung ke WhatsApp (`https://wa.me/62...`) via `normalizeWhatsAppTarget`, serta menampilkan label **Sendiri** pada kartu rombongan, tombol aksi, dan popup peta jika rider tidak berboncengan.
- `2026-12-14`: Menghapus label teks di bawah lingkaran marker tandem pada [RadarMap.tsx](src/components/RadarMap.tsx); menerapkan tema & latar belakang resmi logo **LudoTour** (`/icons/icon-512.png`) di [globals.css](src/app/globals.css) dan [layout.tsx](src/app/layout.tsx); serta menambahkan tombol **Lanjutkan Pulang** (mengarahkan rute peta kembali ke Titik Kumpul Pertama) dan **Selesaikan Perjalanan** khusus **Road Captain** pada [LiveRadarTab.tsx](src/components/LiveRadarTab.tsx) + skema `v9` (`meeting_lat`, `meeting_lng`, `return_mode`).
- `2026-12-14`: Optimasi navigasi antar halaman instan tanpa delay (*stale-while-revalidate* `sessionStorage` + `memoryCache` di [cache.ts](src/lib/cache.ts), hidrasi sesi instan + prefetch rute di [ToastProvider.tsx](src/components/ToastProvider.tsx), prefetch kartu touring di [TourCard.tsx](src/components/TourCard.tsx), penghapusan GPU blur lag di [globals.css](src/app/globals.css) & [Navbar.tsx](src/components/Navbar.tsx)); serta penghapusan tombol *Jaga Layar Nyala* di [LiveRadarTab.tsx](src/components/LiveRadarTab.tsx) dan teks keterangan berlebih di [profile/page.tsx](src/app/profile/page.tsx).
- `2026-12-14`: Penambahan endpoint streaming proxy `/api/download-apk` ([api/download-apk/route.ts](src/app/api/download-apk/route.ts)) pada Edge Runtime dan pembaruan URL unduh APK di [appVersion.ts](src/lib/appVersion.ts) & [profile/page.tsx](src/app/profile/page.tsx) agar unduhan APK berjalan langsung lewat domain `ludo-touring.vercel.app` tanpa terhalang blokir/timeout `release-assets.githubusercontent.com`.
- `2026-12-14`: Perbaikan anti-blank putih pada Android APK (`v1.0.6`, `versionCode 7`) dengan tema gelap `#09090B` di [styles.xml](android/app/src/main/res/values/styles.xml) & [activity_main.xml](android/app/src/main/res/layout/activity_main.xml), overlay loading & watchdog anti-blank serta pembersihan cache WebView otomatis saat upgrade di [MainActivity.java](android/app/src/main/java/id/ludotouring/app/MainActivity.java), dan background inline `#09090B` di [layout.tsx](src/app/layout.tsx); serta penambahan self-updater native in-app `installApkUpdate` (`REQUEST_INSTALL_PACKAGES` + `FileProvider` + progress bar langsung di aplikasi) di [NativeRadarPlugin.java](android/app/src/main/java/id/ludotouring/app/NativeRadarPlugin.java) & [ToastProvider.tsx](src/components/ToastProvider.tsx).
- `2026-12-14`: Perbaikan peta Live Radar putih blank akibat timeout `tile.openstreetmap.org` & `basemaps.cartocdn.com` dengan tile utama Google Maps (`mt{s}.google.com`) serta proxy fallback Vercel Edge `/api/map-tiles/[z]/[x]/[y]` ([api/map-tiles/route.ts](src/app/api/map-tiles/[z]/[x]/[y]/route.ts)) pada [RadarMap.tsx](src/components/RadarMap.tsx) & [DestinationPickerMap.tsx](src/components/DestinationPickerMap.tsx), dan proteksi CSS Leaflet tile di [globals.css](src/app/globals.css).
- `2026-12-14`: Penggantian splash screen & loading overlay APK (`v1.0.7`, `versionCode 8`) menggunakan logo resmi **LudoTour** (`ludo_logo.png` & `ludo_splash.xml`) di [MainActivity.java](android/app/src/main/java/id/ludotouring/app/MainActivity.java) & [styles.xml](android/app/src/main/res/values/styles.xml); serta penambahan Edge proxy rute `/api/route` ([api/route/route.ts](src/app/api/route/route.ts)) dan panah arah perjalanan langsung di dalam peta [RadarMap.tsx](src/components/RadarMap.tsx).
- `2026-12-16`: Perbaikan Live Radar layar mati (`v1.0.8`, `versionCode 9`) & akurasi posisi GPS (`v1.0.9`, `versionCode 10`): pencegahan reset `stopped_manually` saat cold-start `authLoading` di [ToastProvider.tsx](src/components/ToastProvider.tsx) & [NativeRadarPlugin.java](android/app/src/main/java/id/ludotouring/app/NativeRadarPlugin.java); penambahan Google `FusedLocationProviderClient`, `PASSIVE_PROVIDER`, filter `isBetterLocation` anti-loncat BTS, bridge `syncCoordinates` WebView-to-Native, mode `keep_alive` pada `/api/radar/heartbeat` ([heartbeat/route.ts](src/app/api/radar/heartbeat/route.ts) & [radarSync.ts](src/lib/radarSync.ts)), dan fallback `dataSync` foreground service di [NativeRadarService.java](android/app/src/main/java/id/ludotouring/app/NativeRadarService.java); transisi ke `watchPosition` + filter akurasi `shouldAcceptGpsFix` di [LiveRadarTab.tsx](src/components/LiveRadarTab.tsx) & [capacitorRadar.ts](src/lib/capacitorRadar.ts); sinkronisasi koordinat `users` pada `PATCH /api/tours/[id]/radar`; serta perluasan `ONLINE_WINDOW_MS` ke `300 detik` di [tourAccess.ts](src/lib/tourAccess.ts).
- `2026-12-16`: Pembaruan presisi GPS HP sesuai keberadaan asli (`v1.0.10`, `versionCode 11`): penghapusan pemulihan koordinat usang >60s & `getLastKnownLocation` usang di [NativeRadarService.java](android/app/src/main/java/id/ludotouring/app/NativeRadarService.java); pemisahan age berbasis wall-clock agar perpindahan GPS/Fused tidak macet; penambahan `getCurrentLocation`, `requestEnableLocation` (`SettingsClient` dialog nyalakan GPS), status `locationEnabled`, & event `nativeLocationUpdate` di [NativeRadarPlugin.java](android/app/src/main/java/id/ludotouring/app/NativeRadarPlugin.java); perintah otomatis "Selalu Izinkan & Aktifkan GPS" saat membuka aplikasi (APK & Web/PWA) di [ToastProvider.tsx](src/components/ToastProvider.tsx) & [profile/page.tsx](src/app/profile/page.tsx); penggunaan `maximumAge: 0` + sumber native-first + pencegahan penimpaan oleh fix BTS/Null-Island `(0, 0)` di [capacitorRadar.ts](src/lib/capacitorRadar.ts), [LiveRadarTab.tsx](src/components/LiveRadarTab.tsx), [validators.ts](src/lib/validators.ts), [heartbeat/route.ts](src/app/api/radar/heartbeat/route.ts), dan [tours/[id]/radar/route.ts](src/app/api/tours/[id]/radar/route.ts); serta tombol **Lokasi Saya** pada [RadarMap.tsx](src/components/RadarMap.tsx).
- `2026-12-16`: Perbaikan ketahanan status **Online** saat layar mati >3 menit (`v1.0.10`, `versionCode 11`): penyeragaman `ONLINE_WINDOW_MS` ke 15 menit pada [tourAccess.ts](src/lib/tourAccess.ts) & [admin/overview/route.ts](src/app/api/admin/overview/route.ts) (dengan offline instan saat logout di [logout/route.ts](src/app/api/auth/logout/route.ts)); penambahan izin **Alarm Anti-Doze** (`SCHEDULE_EXACT_ALARM` / `canScheduleExactAlarms` / `requestExactAlarmPermission`) di [NativeRadarPlugin.java](android/app/src/main/java/id/ludotouring/app/NativeRadarPlugin.java), [ToastProvider.tsx](src/components/ToastProvider.tsx), & [profile/page.tsx](src/app/profile/page.tsx); serta arsitektur anti-kill Doze berlapis melalui [RadarAlarmReceiver.java](android/app/src/main/java/id/ludotouring/app/RadarAlarmReceiver.java) (`goAsync` HTTP ping + safe FGS revive), [RadarWatchdogWorker.java](android/app/src/main/java/id/ludotouring/app/RadarWatchdogWorker.java) (`WorkManager` 15 menit), [RadarBootReceiver.java](android/app/src/main/java/id/ludotouring/app/RadarBootReceiver.java) (`BOOT_COMPLETED`/`MY_PACKAGE_REPLACED`), dan [RadarHeartbeatSender.java](android/app/src/main/java/id/ludotouring/app/RadarHeartbeatSender.java).
- `2026-12-18`: Peningkatan peta bergaya **Google Maps Navigation** & ketahanan layar mati: mode **Ikuti Saya** (auto-pan mengikuti rider + halo biru + jeda saat drag manual), pengalih layer Google Maps (**Peta / Satelit / Medan**), dan bilah ETA/rute mengambang + tombol **Navigasi** di [RadarMap.tsx](src/components/RadarMap.tsx); auto-start background APK & auto-WakeLock browser di [LiveRadarTab.tsx](src/components/LiveRadarTab.tsx); serta upgrade [NativeRadarService.java](android/app/src/main/java/id/ludotouring/app/NativeRadarService.java) menjadi Navigation Foreground Service (`CATEGORY_NAVIGATION`, `FOREGROUND_SERVICE_IMMEDIATE`, `Granularity.GRANULARITY_FINE`, update notifikasi GPS aktif, dan `AtomicBoolean heartbeatInFlight` anti-antrean).
- `2026-12-18`: Implementasi penuh **Live Radar Background** sesuai spesifikasi native & adaptif: `android:foregroundServiceType="location"` di [AndroidManifest.xml](android/app/src/main/AndroidManifest.xml), konfigurasi iOS [Info.plist](ios/App/App/Info.plist) (`NSLocationAlwaysAndWhenInUseUsageDescription`, `NSLocationWhenInUseUsageDescription`, `UIBackgroundModes: location`), notifikasi persisten `"Live Radar Touring Aktif - Melacak posisi rombongan"` & interval kirim adaptif berbasis kecepatan (`> 15 km/jam`: 2 detik, `< 3 km/jam`: 3 detik) di [NativeRadarService.java](android/app/src/main/java/id/ludotouring/app/NativeRadarService.java), [capacitorRadar.ts](src/lib/capacitorRadar.ts), [ToastProvider.tsx](src/components/ToastProvider.tsx), & [LiveRadarTab.tsx](src/components/LiveRadarTab.tsx), pemisahan pelacakan background dengan pause rendering marker peta (`renderPaused`) saat app tidak visible/resumed di [RadarMap.tsx](src/components/RadarMap.tsx), serta tombol toggle **"Mulai / Hentikan Live Radar"** dengan alur izin bertahap (*When In Use* -> *Allow all the time*) di [page.tsx](src/app/page.tsx) & [NativeRadarPlugin.java](android/app/src/main/java/id/ludotouring/app/NativeRadarPlugin.java).
- `2026-12-18`: Penguatan anti-putus 5 menit layar mati: penghapusan `RadarBootReceiver` (`BOOT_COMPLETED`) yang bentrok dengan FGS location Android 14+ di [AndroidManifest.xml](android/app/src/main/AndroidManifest.xml); penambahan prompt pengecualian **Battery Optimization** di alur `"Mulai Live Radar"` ([ToastProvider.tsx](src/components/ToastProvider.tsx)); jaminan `PARTIAL_WAKE_LOCK` & interval HTTP POST background 5 detik saat layar mati di [NativeRadarService.java](android/app/src/main/java/id/ludotouring/app/NativeRadarService.java); auto-retry HTTP 3x dengan backoff + penyimpanan **Log Diagnostik Lokal** di [RadarHeartbeatSender.java](android/app/src/main/java/id/ludotouring/app/RadarHeartbeatSender.java), [NativeRadarPlugin.java](android/app/src/main/java/id/ludotouring/app/NativeRadarPlugin.java), [capacitorRadar.ts](src/lib/capacitorRadar.ts), & viewer di [profile/page.tsx](src/app/profile/page.tsx).
- `2026-12-18`: Ketahanan jaringan area minim sinyal (**Auto-Reconnect Exponential Backoff & Offline Buffering**): deteksi putus/pulih jaringan via `ConnectivityManager.NetworkCallback` & `online`/`offline` events dengan backoff `3d -> 6d -> 15d -> 30d` di [NativeRadarService.java](android/app/src/main/java/id/ludotouring/app/NativeRadarService.java) & [ToastProvider.tsx](src/components/ToastProvider.tsx); notifikasi permanen dinamis (`"Radar Aktif • Terhubung dengan rombongan"` vs `"Radar Aktif • Mencari sinyal (Menyimpan titik lokasi...)"`); antrean lokasi offline kronologis di [RadarHeartbeatSender.java](android/app/src/main/java/id/ludotouring/app/RadarHeartbeatSender.java) & [capacitorRadar.ts](src/lib/capacitorRadar.ts) + dukungan batch `points` di [/api/radar/heartbeat](src/app/api/radar/heartbeat/route.ts); serta ping keep-alive ringan tiap 12 detik.
- `2026-12-18`: Perbaikan layar loading awal Android (`v1.0.11`, `versionCode 12`): penghapusan `android:background="@drawable/ludo_splash"` pada `AppTheme.NoActionBarLaunch` di [styles.xml](android/app/src/main/res/values/styles.xml) dan penerapan `setTheme(R.style.AppTheme_NoActionBar)` + background transparan eksplisit pada container loading di [MainActivity.java](android/app/src/main/java/id/ludotouring/app/MainActivity.java) agar hanya 1 logo LudoTour yang tampil rapi saat aplikasi dibuka; serta penyelarasan label & interval default Live Radar menjadi `"Live Radar Aktif (Adaptif 3 Detik)"` di [LiveRadarTab.tsx](src/components/LiveRadarTab.tsx) & [capacitorRadar.ts](src/lib/capacitorRadar.ts).
- `2026-12-18`: Penghematan kuota paket data (>90% lebih hemat): penghapusan pengiriman berulang Base64 `avatar_url` pada polling `GET /api/tours/[id]/radar` ([tourAccess.ts](src/lib/tourAccess.ts) & [radar/route.ts](src/app/api/tours/[id]/radar/route.ts)) dengan mempertahankan cache avatar di [tours/[id]/page.tsx](src/app/tours/[id]/page.tsx) & [LiveRadarTab.tsx](src/components/LiveRadarTab.tsx); eliminasi heartbeat ganda & pengiriman ulang saat posisi diam <5m di [LiveRadarTab.tsx](src/components/LiveRadarTab.tsx), [ToastProvider.tsx](src/components/ToastProvider.tsx), & [NativeRadarService.java](android/app/src/main/java/id/ludotouring/app/NativeRadarService.java); serta optimasi tile peta (`keepBuffer: 2`, `updateWhenIdle: true`) di [RadarMap.tsx](src/components/RadarMap.tsx).
- `2026-12-18`: Pembaruan aplikasi **otomatis tanpa popup & tanpa instal ulang APK**: penghapusan layar modal `"Update Aplikasi Tersedia"` / unduh APK ulang di [ToastProvider.tsx](src/components/ToastProvider.tsx) & [appVersion.ts](src/lib/appVersion.ts), serta penambahan sinkronisasi `buildId` senyap (`checkSilentWebUpdate` via [/api/app-version](src/app/api/app-version/route.ts)) agar perubahan server langsung diterapkan otomatis di dalam aplikasi.
- `2026-12-18`: Optimasi pendinginan HP & efisiensi baterai (**Anti-Panas**): pengurangan sumber GPS ganda menjadi tunggal `FusedLocationProviderClient` (`3000ms`, jarak min `2m`), penghapusan `WifiLock` *high-perf/low-latency*, serta penggantian `PARTIAL_WAKE_LOCK` non-stop menjadi *timed wake lock* hanya saat request HTTP di [NativeRadarService.java](android/app/src/main/java/id/ludotouring/app/NativeRadarService.java); penghapusan `watchPosition` ganda di APK, throttle `setGpsStatus`, & pelonggaran loop ke `2500ms` di [LiveRadarTab.tsx](src/components/LiveRadarTab.tsx); pelonggaran `pingPresence` ke `60 detik` (hanya saat visible) di [ToastProvider.tsx](src/components/ToastProvider.tsx); serta penghapusan `backdrop-blur` berat di atas peta [RadarMap.tsx](src/components/RadarMap.tsx).
- `2026-12-18`: Pembaruan pergerakan lingkaran radar **responsif real-time bergaya Google Maps**: injeksi koordinat GPS lokal instan (`liveMeFix` + arah laju `computeGpsBearingDeg` + `watchPosition` otomatis aktif hanya saat tab peta visible) di [LiveRadarTab.tsx](src/components/LiveRadarTab.tsx) & [capacitorRadar.ts](src/lib/capacitorRadar.ts) agar lingkaran bergerak mulus tanpa menunggu roundtrip server; animasi luncur marker 60fps (`requestAnimationFrame`), lingkaran akurasi GPS, panah arah perjalanan, & `popupSig` cache di [RadarMap.tsx](src/components/RadarMap.tsx); serta penghapusan *batching delay* (`setMaxUpdateDelayMillis(0L)`) di [NativeRadarService.java](android/app/src/main/java/id/ludotouring/app/NativeRadarService.java).
- `2026-12-18`: Perbaikan garis rute biru hilang saat bergerak & peta hitam saat **Lanjutkan Pulang / Geser Titik Tujuan**: penggunaan renderer `L.canvas({ padding: 1.5 })`, throttle `panTo` (`550ms`), dan kunci rute setiap `>= 250m` di [RadarMap.tsx](src/components/RadarMap.tsx) agar petunjuk rute biru tetap utuh selama perjalanan; penonaktifan `updateWhenIdle` + penetapan `maxNativeZoom` per layer Google (`standard`/`satellite`/`terrain`) & pencegahan *camera jump* saat mode pilih pin aktif agar peta tidak pernah hitam; serta timeout 2.5 detik pada lookup Nominatim di [LiveRadarTab.tsx](src/components/LiveRadarTab.tsx).
