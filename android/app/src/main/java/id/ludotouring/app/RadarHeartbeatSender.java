package id.ludotouring.app;

import android.Manifest;
import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Build;
import android.os.SystemClock;

import androidx.core.content.ContextCompat;

import com.google.android.gms.location.FusedLocationProviderClient;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.tasks.Tasks;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.TimeUnit;

public final class RadarHeartbeatSender {
    public static final String ACTION_ALARM_PING = "id.ludotouring.app.RADAR_ALARM_PING";
    public static final long ALARM_INTERVAL_MS = 25_000L;
    private static final int ALARM_REQUEST_CODE = 7722;
    private static final int MAX_LOG_ENTRIES = 60;
    private static final int MAX_OFFLINE_QUEUE = 500;
    private static final String KEY_DIAG_LOGS = "radar_diag_logs";
    private static final String KEY_OFFLINE_QUEUE = "radar_offline_queue";
    private static final String KEY_LAST_SUCCESS_MS = "radar_last_success_ms";
    private static final String KEY_LAST_ERROR = "radar_last_error";
    private static final String DEFAULT_SERVER_URL = "https://ludo-touring.vercel.app";

    private RadarHeartbeatSender() {
    }

    public static boolean isNetworkOnline(Context ctx) {
        if (ctx == null) return true;
        try {
            ConnectivityManager cm = (ConnectivityManager) ctx.getApplicationContext()
                    .getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return true;
            Network active = cm.getActiveNetwork();
            if (active == null) return false;
            NetworkCapabilities caps = cm.getNetworkCapabilities(active);
            return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        } catch (Exception ignored) {
            return true;
        }
    }

    public static synchronized void enqueueOfflinePoint(Context ctx, double lat, double lng, long tsMs) {
        if (ctx == null || !isValidLatLng(lat, lng)) return;
        try {
            Context appCtx = ctx.getApplicationContext();
            SharedPreferences prefs = appCtx.getSharedPreferences(NativeRadarService.PREFS_NAME, Context.MODE_PRIVATE);
            JSONArray arr = new JSONArray(prefs.getString(KEY_OFFLINE_QUEUE, "[]"));

            double roundedLat = Math.round(lat * 1_000_000.0) / 1_000_000.0;
            double roundedLng = Math.round(lng * 1_000_000.0) / 1_000_000.0;
            if (arr.length() > 0) {
                JSONObject last = arr.getJSONObject(arr.length() - 1);
                double prevLat = last.optDouble("lat", Double.NaN);
                double prevLng = last.optDouble("lng", Double.NaN);
                long prevTs = last.optLong("ts", 0L);
                if (!Double.isNaN(prevLat) && !Double.isNaN(prevLng)
                        && Math.abs(roundedLat - prevLat) < 0.00004
                        && Math.abs(roundedLng - prevLng) < 0.00004
                        && Math.abs(tsMs - prevTs) < 10_000L) {
                    return;
                }
            }

            JSONObject pt = new JSONObject();
            pt.put("lat", roundedLat);
            pt.put("lng", roundedLng);
            pt.put("ts", tsMs > 0L ? tsMs : System.currentTimeMillis());
            arr.put(pt);

            JSONArray trimmed = new JSONArray();
            int start = Math.max(0, arr.length() - MAX_OFFLINE_QUEUE);
            for (int i = start; i < arr.length(); i++) {
                trimmed.put(arr.getJSONObject(i));
            }
            prefs.edit().putString(KEY_OFFLINE_QUEUE, trimmed.toString()).apply();
        } catch (Exception ignored) {
        }
    }

    public static synchronized int getOfflineQueueCount(Context ctx) {
        if (ctx == null) return 0;
        try {
            SharedPreferences prefs = ctx.getApplicationContext()
                    .getSharedPreferences(NativeRadarService.PREFS_NAME, Context.MODE_PRIVATE);
            JSONArray arr = new JSONArray(prefs.getString(KEY_OFFLINE_QUEUE, "[]"));
            return arr.length();
        } catch (Exception ignored) {
            return 0;
        }
    }

    private static synchronized List<JSONObject> peekOfflineBatch(Context ctx, int maxCount) {
        List<JSONObject> batch = new ArrayList<>();
        if (ctx == null) return batch;
        try {
            SharedPreferences prefs = ctx.getApplicationContext()
                    .getSharedPreferences(NativeRadarService.PREFS_NAME, Context.MODE_PRIVATE);
            JSONArray arr = new JSONArray(prefs.getString(KEY_OFFLINE_QUEUE, "[]"));
            int limit = Math.min(maxCount, arr.length());
            for (int i = 0; i < limit; i++) {
                batch.add(arr.getJSONObject(i));
            }
        } catch (Exception ignored) {
        }
        return batch;
    }

    private static synchronized void removeOfflineHead(Context ctx, int count) {
        if (ctx == null || count <= 0) return;
        try {
            SharedPreferences prefs = ctx.getApplicationContext()
                    .getSharedPreferences(NativeRadarService.PREFS_NAME, Context.MODE_PRIVATE);
            JSONArray arr = new JSONArray(prefs.getString(KEY_OFFLINE_QUEUE, "[]"));
            JSONArray remaining = new JSONArray();
            for (int i = count; i < arr.length(); i++) {
                remaining.put(arr.getJSONObject(i));
            }
            prefs.edit().putString(KEY_OFFLINE_QUEUE, remaining.toString()).apply();
        } catch (Exception ignored) {
        }
    }

    public static boolean flushOfflineQueue(Context ctx, String serverUrl, String token) {
        if (ctx == null || token == null || token.trim().isEmpty()) return false;
        if (!isNetworkOnline(ctx)) return false;

        String baseUrl = (serverUrl == null || serverUrl.trim().isEmpty())
                ? DEFAULT_SERVER_URL
                : serverUrl.trim().replaceAll("/+$", "");

        int totalFlushed = 0;
        while (true) {
            List<JSONObject> batch = peekOfflineBatch(ctx, 50);
            if (batch.isEmpty()) {
                if (totalFlushed > 0) {
                    appendLog(ctx, "OK", "Antrean offline terkirim berurutan (" + totalFlushed + " titik)");
                }
                return true;
            }

            HttpURLConnection conn = null;
            try {
                URL url = new URL(baseUrl + "/api/radar/heartbeat");
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(8000);
                conn.setReadTimeout(8000);
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                conn.setRequestProperty("Accept", "application/json");
                conn.setRequestProperty("x-tracking-token", token.trim());

                JSONArray pts = new JSONArray();
                for (JSONObject item : batch) {
                    pts.put(item);
                }
                JSONObject payload = new JSONObject();
                payload.put("points", pts);
                payload.put("tracking_token", token.trim());
                payload.put("map_open", true);

                byte[] bytes = payload.toString().getBytes(StandardCharsets.UTF_8);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(bytes);
                    os.flush();
                }

                int code = conn.getResponseCode();
                if (code >= 200 && code < 300) {
                    removeOfflineHead(ctx, batch.size());
                    totalFlushed += batch.size();
                    ctx.getApplicationContext()
                            .getSharedPreferences(NativeRadarService.PREFS_NAME, Context.MODE_PRIVATE)
                            .edit()
                            .putLong(KEY_LAST_SUCCESS_MS, System.currentTimeMillis())
                            .apply();
                } else {
                    appendLog(ctx, "WARN", "Gagal kirim antrean offline (HTTP " + code + ")");
                    return false;
                }
            } catch (Exception e) {
                appendLog(ctx, "WARN", "Gagal flush antrean offline: " + e.getClass().getSimpleName());
                return false;
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        }
    }

    public static synchronized void appendLog(Context ctx, String level, String message) {
        if (ctx == null || message == null) return;
        try {
            Context appCtx = ctx.getApplicationContext();
            SharedPreferences prefs = appCtx.getSharedPreferences(NativeRadarService.PREFS_NAME, Context.MODE_PRIVATE);
            String raw = prefs.getString(KEY_DIAG_LOGS, "[]");
            JSONArray arr = new JSONArray(raw);
            String ts = new SimpleDateFormat("MM-dd HH:mm:ss", Locale.US).format(new Date());
            String line = ts + " [" + level + "] " + message;
            arr.put(line);

            JSONArray trimmed = new JSONArray();
            int start = Math.max(0, arr.length() - MAX_LOG_ENTRIES);
            for (int i = start; i < arr.length(); i++) {
                trimmed.put(arr.getString(i));
            }

            SharedPreferences.Editor ed = prefs.edit().putString(KEY_DIAG_LOGS, trimmed.toString());
            if ("ERR".equals(level)) {
                ed.putString(KEY_LAST_ERROR, line);
            } else if ("OK".equals(level)) {
                ed.putLong(KEY_LAST_SUCCESS_MS, System.currentTimeMillis());
            }
            ed.apply();
        } catch (Exception ignored) {
        }
    }

    public static synchronized List<String> getDiagnosticLogs(Context ctx) {
        List<String> list = new ArrayList<>();
        if (ctx == null) return list;
        try {
            SharedPreferences prefs = ctx.getApplicationContext()
                    .getSharedPreferences(NativeRadarService.PREFS_NAME, Context.MODE_PRIVATE);
            JSONArray arr = new JSONArray(prefs.getString(KEY_DIAG_LOGS, "[]"));
            for (int i = arr.length() - 1; i >= 0; i--) {
                list.add(arr.getString(i));
            }
        } catch (Exception ignored) {
        }
        return list;
    }

    public static long getLastSuccessMs(Context ctx) {
        if (ctx == null) return 0L;
        return ctx.getApplicationContext()
                .getSharedPreferences(NativeRadarService.PREFS_NAME, Context.MODE_PRIVATE)
                .getLong(KEY_LAST_SUCCESS_MS, 0L);
    }

    public static String getLastError(Context ctx) {
        if (ctx == null) return "";
        return ctx.getApplicationContext()
                .getSharedPreferences(NativeRadarService.PREFS_NAME, Context.MODE_PRIVATE)
                .getString(KEY_LAST_ERROR, "");
    }

    public static synchronized void clearDiagnosticLogs(Context ctx) {
        if (ctx == null) return;
        ctx.getApplicationContext()
                .getSharedPreferences(NativeRadarService.PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .remove(KEY_DIAG_LOGS)
                .remove(KEY_LAST_ERROR)
                .apply();
    }

    public static boolean isTrackingEnabled(Context ctx) {
        if (ctx == null) return false;
        SharedPreferences prefs = ctx.getApplicationContext()
                .getSharedPreferences(NativeRadarService.PREFS_NAME, Context.MODE_PRIVATE);
        if (!prefs.getBoolean("enabled", false) || prefs.getBoolean("stopped_manually", false)) {
            return false;
        }
        String token = prefs.getString("tracking_token", "");
        return token != null && !token.trim().isEmpty();
    }

    public static void scheduleDozeWakeAlarm(Context ctx) {
        scheduleDozeWakeAlarmIn(ctx, ALARM_INTERVAL_MS);
    }

    public static void scheduleDozeWakeAlarmIn(Context ctx, long delayMs) {
        if (ctx == null) return;
        Context appCtx = ctx.getApplicationContext();
        try {
            AlarmManager am = (AlarmManager) appCtx.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            PendingIntent pi = buildAlarmPendingIntent(appCtx);
            long triggerAt = SystemClock.elapsedRealtime() + Math.max(1000L, delayMs);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                if (am.canScheduleExactAlarms()) {
                    try {
                        am.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
                        return;
                    } catch (SecurityException ignored) {
                    }
                }
                am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                try {
                    am.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
                } catch (SecurityException ignored) {
                    am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
                }
            } else {
                am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
            }
        } catch (Exception ignored) {
        }
    }

    public static void cancelDozeWakeAlarm(Context ctx) {
        if (ctx == null) return;
        Context appCtx = ctx.getApplicationContext();
        try {
            AlarmManager am = (AlarmManager) appCtx.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            am.cancel(buildAlarmPendingIntent(appCtx));
        } catch (Exception ignored) {
        }
    }

    private static PendingIntent buildAlarmPendingIntent(Context appCtx) {
        Intent alarmIntent = new Intent(appCtx, RadarAlarmReceiver.class);
        alarmIntent.setAction(ACTION_ALARM_PING);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getBroadcast(appCtx, ALARM_REQUEST_CODE, alarmIntent, flags);
    }

    public static void sendHeartbeatSync(Context ctx) {
        if (ctx == null) return;
        Context appCtx = ctx.getApplicationContext();
        SharedPreferences prefs = appCtx.getSharedPreferences(NativeRadarService.PREFS_NAME, Context.MODE_PRIVATE);
        if (!prefs.getBoolean("enabled", false) || prefs.getBoolean("stopped_manually", false)) {
            return;
        }
        String token = prefs.getString("tracking_token", "");
        if (token == null || token.trim().isEmpty()) {
            return;
        }
        token = token.trim();

        String serverUrl = prefs.getString("server_url", DEFAULT_SERVER_URL);
        if (serverUrl == null || serverUrl.trim().isEmpty()) {
            serverUrl = DEFAULT_SERVER_URL;
        }
        serverUrl = serverUrl.trim().replaceAll("/+$", "");

        double lat = Double.NaN;
        double lng = Double.NaN;
        long fixMs = prefs.getLong("last_fix_ms", 0L);
        float acc = prefs.getFloat("last_acc", Float.MAX_VALUE);

        try {
            String sLat = prefs.getString("last_lat", null);
            String sLng = prefs.getString("last_lng", null);
            if (sLat != null && sLng != null) {
                lat = Double.parseDouble(sLat);
                lng = Double.parseDouble(sLng);
            }
        } catch (Exception ignored) {
        }

        // Jika koordinat tersimpan sudah lebih dari 90 detik, coba ambil fix terbaru dari Fused/GPS
        if (Double.isNaN(lat) || Double.isNaN(lng) || (System.currentTimeMillis() - fixMs) > 90_000L) {
            Location fresh = tryGrabFreshLastLocation(appCtx);
            if (fresh != null) {
                double fLat = Math.round(fresh.getLatitude() * 1_000_000.0) / 1_000_000.0;
                double fLng = Math.round(fresh.getLongitude() * 1_000_000.0) / 1_000_000.0;
                float fAcc = fresh.hasAccuracy() ? fresh.getAccuracy() : 999f;
                if (isValidLatLng(fLat, fLng) && fAcc <= 150f && (Double.isNaN(lat) || fAcc <= acc + 25f || (System.currentTimeMillis() - fixMs) > 90_000L)) {
                    lat = fLat;
                    lng = fLng;
                    fixMs = System.currentTimeMillis();
                    prefs.edit()
                            .putString("last_lat", String.valueOf(lat))
                            .putString("last_lng", String.valueOf(lng))
                            .putFloat("last_acc", fAcc)
                            .putLong("last_fix_ms", fixMs)
                            .apply();
                }
            }
        }

        boolean hasFreshCoords = isValidLatLng(lat, lng)
                && fixMs > 0L
                && (System.currentTimeMillis() - fixMs) <= 180_000L;

        postHeartbeatWithStatus(appCtx, serverUrl, token, hasFreshCoords ? lat : Double.NaN, hasFreshCoords ? lng : Double.NaN, true);
    }

    public static void postHeartbeat(String serverUrl, String token, double lat, double lng) {
        postHeartbeatWithStatus(null, serverUrl, token, lat, lng, false);
    }

    public static boolean postHeartbeatWithStatus(
            Context ctx,
            String serverUrl,
            String token,
            double lat,
            double lng,
            boolean queueOnFail
    ) {
        if (token == null || token.trim().isEmpty()) return false;
        String baseUrl = (serverUrl == null || serverUrl.trim().isEmpty())
                ? DEFAULT_SERVER_URL
                : serverUrl.trim().replaceAll("/+$", "");
        boolean hasCoords = isValidLatLng(lat, lng);

        if (ctx != null && !isNetworkOnline(ctx)) {
            if (queueOnFail && hasCoords) {
                enqueueOfflinePoint(ctx, lat, lng, System.currentTimeMillis());
            }
            return false;
        }

        if (ctx != null && getOfflineQueueCount(ctx) > 0) {
            if (!flushOfflineQueue(ctx, baseUrl, token)) {
                if (queueOnFail && hasCoords) {
                    enqueueOfflinePoint(ctx, lat, lng, System.currentTimeMillis());
                }
                return false;
            }
        }

        long[] retryDelaysMs = new long[]{1500L, 3000L};
        String lastFailure = null;

        for (int attempt = 0; attempt < 3; attempt++) {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(baseUrl + "/api/radar/heartbeat");
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(8000);
                conn.setReadTimeout(8000);
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                conn.setRequestProperty("Accept", "application/json");
                conn.setRequestProperty("x-tracking-token", token.trim());

                JSONObject payload = new JSONObject();
                if (hasCoords) {
                    payload.put("lat", lat);
                    payload.put("lng", lng);
                } else {
                    payload.put("keep_alive", true);
                }
                payload.put("tracking_token", token.trim());
                payload.put("map_open", true);

                byte[] bytes = payload.toString().getBytes(StandardCharsets.UTF_8);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(bytes);
                    os.flush();
                }

                int code = conn.getResponseCode();
                if (code >= 200 && code < 300) {
                    if (ctx != null) {
                        if (lastFailure != null) {
                            appendLog(ctx, "OK", "Reconnect berhasil (" + (hasCoords ? "GPS" : "keep_alive") + ") setelah retry");
                        } else {
                            ctx.getApplicationContext()
                                    .getSharedPreferences(NativeRadarService.PREFS_NAME, Context.MODE_PRIVATE)
                                    .edit()
                                    .putLong(KEY_LAST_SUCCESS_MS, System.currentTimeMillis())
                                    .apply();
                        }
                    }
                    return true;
                }
                lastFailure = "HTTP " + code;
                if (code >= 400 && code < 500) {
                    break;
                }
            } catch (Exception e) {
                lastFailure = e.getClass().getSimpleName() + ": " + (e.getMessage() != null ? e.getMessage() : "network error");
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }

            if (attempt < retryDelaysMs.length) {
                try {
                    Thread.sleep(retryDelaysMs[attempt]);
                } catch (InterruptedException ie) {
                    Thread.currentThread().interrupt();
                    break;
                }
            }
        }

        if (ctx != null) {
            if (queueOnFail && hasCoords) {
                enqueueOfflinePoint(ctx, lat, lng, System.currentTimeMillis());
            }
            if (lastFailure != null) {
                appendLog(ctx, "ERR", "Heartbeat gagal setelah 3x percobaan: " + lastFailure);
            }
        }
        return false;
    }

    public static void postOfflineStatusAsync(Context ctx, String serverUrl, String token) {
        if (ctx == null || token == null || token.trim().isEmpty()) return;
        final Context appCtx = ctx.getApplicationContext();
        final String cleanToken = token.trim();
        final String baseUrl = (serverUrl == null || serverUrl.trim().isEmpty())
                ? DEFAULT_SERVER_URL
                : serverUrl.trim().replaceAll("/+$", "");

        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(baseUrl + "/api/radar/heartbeat");
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(6000);
                conn.setReadTimeout(6000);
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                conn.setRequestProperty("Accept", "application/json");
                conn.setRequestProperty("x-tracking-token", cleanToken);

                JSONObject payload = new JSONObject();
                payload.put("tracking_token", cleanToken);
                payload.put("offline", true);

                byte[] bytes = payload.toString().getBytes(StandardCharsets.UTF_8);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(bytes);
                    os.flush();
                }
                conn.getResponseCode();
            } catch (Exception ignored) {
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        }).start();
    }

    private static Location tryGrabFreshLastLocation(Context appCtx) {
        boolean hasFine = ContextCompat.checkSelfPermission(appCtx, Manifest.permission.ACCESS_FINE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
        boolean hasCoarse = ContextCompat.checkSelfPermission(appCtx, Manifest.permission.ACCESS_COARSE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
        if (!hasFine && !hasCoarse) return null;

        try {
            FusedLocationProviderClient fused = LocationServices.getFusedLocationProviderClient(appCtx);
            Location loc = Tasks.await(fused.getLastLocation(), 2, TimeUnit.SECONDS);
            if (loc != null && isRecentLocation(loc, 90_000L)) {
                return loc;
            }
        } catch (Throwable ignored) {
        }

        try {
            LocationManager lm = (LocationManager) appCtx.getSystemService(Context.LOCATION_SERVICE);
            if (lm != null && hasFine && lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                Location gps = lm.getLastKnownLocation(LocationManager.GPS_PROVIDER);
                if (gps != null && isRecentLocation(gps, 90_000L)) {
                    return gps;
                }
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private static boolean isRecentLocation(Location loc, long maxAgeMs) {
        if (loc == null) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN_MR1) {
            long elapsedNanos = loc.getElapsedRealtimeNanos();
            if (elapsedNanos > 0L) {
                return (SystemClock.elapsedRealtimeNanos() - elapsedNanos) / 1_000_000L <= maxAgeMs;
            }
        }
        return loc.getTime() > 0L && (System.currentTimeMillis() - loc.getTime()) <= maxAgeMs;
    }

    private static boolean isValidLatLng(double lat, double lng) {
        if (Double.isNaN(lat) || Double.isNaN(lng)) return false;
        if (lat < -90.0 || lat > 90.0 || lng < -180.0 || lng > 180.0) return false;
        return !(Math.abs(lat) < 0.00001 && Math.abs(lng) < 0.00001);
    }
}
