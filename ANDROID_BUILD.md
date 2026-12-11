# Panduan Build File APK Android (Ludo Touring)

Proyek Android native (`android/` dengan Capacitor + `@capacitor-community/background-geolocation`) sudah siap di repositori ini.

## Opsi A: Build APK Otomatis Gratis di Cloud (GitHub Actions — Tanpa Android Studio)
1. Buka repositori GitHub Anda: **https://github.com/dyan-12/ludo-touring**
2. Klik tab **Actions** → klik **set up a workflow yourself** (atau buat file baru bernama `.github/workflows/build-android-apk.yml`).
3. Tempel isi konfigurasi berikut lalu klik **Commit changes**:

```yaml
name: Build Ludo Touring Android APK

on:
  push:
    branches:
      - main
  workflow_dispatch:

permissions:
  contents: write

jobs:
  build-android:
    runs-on: ubuntu-latest

    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm

      - name: Setup Java 17
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: 17

      - name: Setup Android SDK
        uses: android-actions/setup-android@v3

      - name: Install dependencies
        run: npm ci

      - name: Sync Capacitor Android
        run: npx cap sync android

      - name: Build Debug APK
        working-directory: android
        run: |
          chmod +x gradlew
          ./gradlew assembleDebug

      - name: Rename APK
        run: cp android/app/build/outputs/apk/debug/app-debug.apk ludo-touring.apk

      - name: Upload APK Artifact
        uses: actions/upload-artifact@v4
        with:
          name: ludo-touring-android-apk
          path: ludo-touring.apk

      - name: Publish Rolling Release
        uses: softprops/action-gh-release@v2
        with:
          tag_name: android-latest
          name: Ludo Touring Android APK (Terbaru)
          files: ludo-touring.apk
          make_latest: true
```

4. Setelah workflow selesai (~2–3 menit), unduh `ludo-touring.apk` dari **Releases** (`https://github.com/dyan-12/ludo-touring/releases/latest`) atau dari **Actions → Artifacts**.

## Opsi B: Build APK di Laptop (Dengan Android Studio)
1. Pastikan Android Studio & Java JDK 17 sudah terpasang.
2. Jalankan:
   ```powershell
   npx cap sync android
   npx cap open android
   ```
3. Di Android Studio pilih menu **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
