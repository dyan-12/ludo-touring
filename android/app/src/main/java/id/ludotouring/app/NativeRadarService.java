package id.ludotouring.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import com.google.android.gms.location.FusedLocationProviderClient;
import com.google.android.gms.location.Granularity;
import com.google.android.gms.location.LocationCallback;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationResult;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.Priority;

import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

public class NativeRadarService extends Service {
    public static final String ACTION_START = "id.ludotouring.app.NATIVE_RADAR_START";
    public static final String ACTION_STOP = "id.ludotouring.app.NATIVE_RADAR_STOP";
    public static final String ACTION_ALARM_PING = "id.ludotouring.app.NATIVE_RADAR_ALARM_PING";
    public static final String PREFS_NAME = "ludo_native_radar";

    private static final String CHANNEL_ID = "ludo_native_radar_channel";
    private static final int NOTIFICATION_ID = 7721;
    private static final long MAX_STALE_PREFS_MS = 60_000L;
    private static final long MAX_STALE_LAST_KNOWN_MS = 45_000L;
    private static final long KEEPALIVE_PING_INTERVAL_MS = 12_000L;
    private static final long[] RECONNECT_BACKOFF_MS = new long[]{3000L, 6000L, 15000L, 30000L};
    private static final float MAX_ACCEPTABLE_ACCURACY_M = 150f;
    private static final String DEFAULT_SERVER_URL = "https://ludo-touring.vercel.app";

    public interface NativeLocationListener {
        void onLocationUpdated(double lat, double lng, float accuracy, long fixTimeMs, String provider);
    }

    public static final class NativeFixSnapshot {
        public final double lat;
        public final double lng;
        public final float accuracy;
        public final long updatedAtMs;
        public final String provider;

        public NativeFixSnapshot(double lat, double lng, float accuracy, long updatedAtMs, String provider) {
            this.lat = lat;
            this.lng = lng;
            this.accuracy = accuracy;
            this.updatedAtMs = updatedAtMs;
            this.provider = provider;
        }
    }

    public static volatile boolean isRunning = false;
    private static volatile NativeRadarService activeInstance = null;
    private static volatile NativeLocationListener externalLocationListener = null;

    private LocationManager locationManager;
    private FusedLocationProviderClient fusedLocationClient;
    private LocationCallback fusedLocationCallback;
    private boolean fusedRegistered = false;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;
    private ScheduledExecutorService scheduler;
    private boolean listenerRegistered = false;
    private ConnectivityManager connectivityManager;
    private ConnectivityManager.NetworkCallback networkCallback;
    private boolean networkCallbackRegistered = false;

    private volatile double lastLat = Double.NaN;
    private volatile double lastLng = Double.NaN;
    private volatile float lastAccuracyMeters = Float.MAX_VALUE;
    private volatile float lastSpeedMps = 0f;
    private volatile long lastFixTimeMs = 0L;
    private volatile long lastAcceptedWallMs = 0L;
    private volatile long lastHeartbeatSentWallMs = 0L;
    private volatile long lastKeepAlivePingMs = 0L;
    private volatile String lastProvider = "";
    private volatile String trackingToken = "";
    private volatile String serverUrl = DEFAULT_SERVER_URL;
    private volatile long lastNotifUpdateMs = 0L;
    private volatile boolean isConnectedToServer = true;
    private volatile boolean networkAvailable = true;
    private volatile int reconnectAttempt = 0;
    private volatile long nextReconnectAllowedMs = 0L;
    private final AtomicBoolean heartbeatInFlight = new AtomicBoolean(false);

    public static void setExternalLocationListener(NativeLocationListener listener) {
        externalLocationListener = listener;
    }

    public static NativeFixSnapshot getLatestFixSnapshot(Context ctx) {
        NativeRadarService instance = activeInstance;
        if (instance != null && !Double.isNaN(instance.lastLat) && !Double.isNaN(instance.lastLng)) {
            if ((System.currentTimeMillis() - instance.lastAcceptedWallMs) <= 60_000L) {
                return new NativeFixSnapshot(
                        instance.lastLat,
                        instance.lastLng,
                        instance.lastAccuracyMeters,
                        instance.lastAcceptedWallMs,
                        instance.lastProvider
                );
            }
        }
        if (ctx != null) {
            SharedPreferences prefs = ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            String sLat = prefs.getString("last_lat", null);
            String sLng = prefs.getString("last_lng", null);
            float sAcc = prefs.getFloat("last_acc", Float.MAX_VALUE);
            long sTime = prefs.getLong("last_fix_ms", 0L);
            String sProv = prefs.getString("last_provider", "saved");
            if (sLat != null && sLng != null
                    && (System.currentTimeMillis() - sTime) <= MAX_STALE_PREFS_MS
                    && sAcc <= 80f) {
                try {
                    double pLat = Double.parseDouble(sLat);
                    double pLng = Double.parseDouble(sLng);
                    if (isValidLatLng(pLat, pLng)) {
                        return new NativeFixSnapshot(pLat, pLng, sAcc, sTime, sProv);
                    }
                } catch (Exception ignored) {
                }
            }
        }
        return null;
    }

    private static boolean isValidLatLng(double lat, double lng) {
        if (Double.isNaN(lat) || Double.isNaN(lng)) return false;
        if (lat < -90.0 || lat > 90.0 || lng < -180.0 || lng > 180.0) return false;
        return !(Math.abs(lat) < 0.00001 && Math.abs(lng) < 0.00001);
    }

    private static boolean isLocationTooOld(Location location, long maxAgeMs) {
        if (location == null) return true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN_MR1) {
            long elapsedNanos = location.getElapsedRealtimeNanos();
            if (elapsedNanos > 0L) {
                long ageMs = (SystemClock.elapsedRealtimeNanos() - elapsedNanos) / 1_000_000L;
                return ageMs > maxAgeMs;
            }
        }
        long t = location.getTime();
        return t <= 0L || (System.currentTimeMillis() - t) > maxAgeMs;
    }

    private static boolean isHighAccuracyProvider(String provider) {
        return "gps".equalsIgnoreCase(provider) || "fused".equalsIgnoreCase(provider);
    }

    private final LocationListener locationListener = new LocationListener() {
        @Override
        public void onLocationChanged(Location location) {
            if (location != null) {
                acceptLocationIfBetter(location);
            }
        }

        @Override
        public void onStatusChanged(String provider, int status, Bundle extras) {
        }

        @Override
        public void onProviderEnabled(String provider) {
        }

        @Override
        public void onProviderDisabled(String provider) {
        }
    };

    private synchronized boolean isBetterLocation(double lat, double lng, float accuracy, long fixTimeMs, String provider) {
        if (!isValidLatLng(lat, lng)) return false;
        float safeAcc = (accuracy > 0f && !Float.isNaN(accuracy)) ? accuracy : 999f;

        // Tolak koordinat kasar BTS/jaringan (> 150m) agar posisi di radar selalu akurat sesuai keberadaan asli
        if (safeAcc > MAX_ACCEPTABLE_ACCURACY_M) {
            return false;
        }

        if (Double.isNaN(lastLat) || Double.isNaN(lastLng) || lastAcceptedWallMs <= 0L) {
            // Untuk fix awal, jangan biarkan network/webview kasar mengunci sebelum GPS/Fused sempat lock
            if (!isHighAccuracyProvider(provider) && safeAcc > 65f) {
                return false;
            }
            return true;
        }

        long nowMs = System.currentTimeMillis();
        long wallAgeMs = Math.max(0L, nowMs - lastAcceptedWallMs);
        boolean currentIsFreshAndSharp = wallAgeMs <= 90_000L && lastAccuracyMeters <= 45f;

        // Jangan pernah menimpa fix tajam dan baru dengan fix kurang akurat (> 80m)
        if (currentIsFreshAndSharp && safeAcc > 80f) {
            return false;
        }

        // Jika fix GPS/Fused masih segar (<= 20s), tolak sumber sekunder (network/passive/webview) kecuali jauh lebih tajam
        if (!isHighAccuracyProvider(provider) && isHighAccuracyProvider(lastProvider) && wallAgeMs <= 20_000L) {
            return safeAcc <= 35f && safeAcc + 8f < lastAccuracyMeters;
        }

        // Untuk GPS/Fused yang segar & akurat (<= 80m), selalu terima tiap >= 900ms agar pergerakan live tidak macet
        if (isHighAccuracyProvider(provider) && safeAcc <= 80f && wallAgeMs >= 900L) {
            return true;
        }

        if (safeAcc <= lastAccuracyMeters + 12f) {
            return true;
        }

        return wallAgeMs > 20_000L && safeAcc <= 100f;
    }

    private boolean isScreenInteractive() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            return pm == null || pm.isInteractive();
        } catch (Exception ignored) {
            return true;
        }
    }

    private long getAdaptiveIntervalMs() {
        float speedKmh = lastSpeedMps * 3.6f;
        if (!isScreenInteractive()) {
            return speedKmh < 3f ? 15000L : 5000L;
        }
        if (speedKmh > 15f) {
            return 2000L;
        }
        if (speedKmh < 3f) {
            return 3000L;
        }
        return 2500L;
    }

    private static float computeSpeedMps(
            double prevLat,
            double prevLng,
            long prevWallMs,
            double nextLat,
            double nextLng,
            long nextWallMs
    ) {
        if (Double.isNaN(prevLat) || Double.isNaN(prevLng) || prevWallMs <= 0L) return 0f;
        long dtMs = nextWallMs - prevWallMs;
        if (dtMs <= 400L || dtMs > 120_000L) return 0f;
        float[] results = new float[1];
        Location.distanceBetween(prevLat, prevLng, nextLat, nextLng, results);
        float meters = results[0];
        if (!Float.isFinite(meters) || meters < 1.5f) return 0f;
        return meters / (dtMs / 1000f);
    }

    private synchronized void acceptLocationIfBetter(Location location) {
        if (location == null) return;
        double lat = location.getLatitude();
        double lng = location.getLongitude();
        float acc = location.hasAccuracy() ? location.getAccuracy() : 999f;
        long timeMs = location.getTime() > 0L ? location.getTime() : System.currentTimeMillis();
        String provider = location.getProvider() != null ? location.getProvider() : "unknown";
        float speedMps = location.hasSpeed() ? Math.max(0f, location.getSpeed()) : -1f;

        if (!isBetterLocation(lat, lng, acc, timeMs, provider)) return;
        updateCoordinates(lat, lng, acc, timeMs, provider, speedMps);
    }

    private synchronized void updateCoordinates(double lat, double lng, float accuracy, long fixTimeMs, String provider) {
        updateCoordinates(lat, lng, accuracy, fixTimeMs, provider, -1f);
    }

    private synchronized void updateCoordinates(double lat, double lng, float accuracy, long fixTimeMs, String provider, float speedMps) {
        if (!isValidLatLng(lat, lng)) return;
        double prevLat = lastLat;
        double prevLng = lastLng;
        long prevWallMs = lastAcceptedWallMs;
        long nowMs = System.currentTimeMillis();

        lastLat = Math.round(lat * 1_000_000.0) / 1_000_000.0;
        lastLng = Math.round(lng * 1_000_000.0) / 1_000_000.0;
        lastAccuracyMeters = (accuracy > 0f && !Float.isNaN(accuracy)) ? accuracy : 999f;
        lastFixTimeMs = fixTimeMs > 0L ? fixTimeMs : nowMs;
        lastAcceptedWallMs = nowMs;
        lastProvider = provider != null ? provider : "";
        if (speedMps >= 0f && !Float.isNaN(speedMps)) {
            lastSpeedMps = speedMps;
        } else {
            lastSpeedMps = computeSpeedMps(prevLat, prevLng, prevWallMs, lastLat, lastLng, nowMs);
        }
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        prefs.edit()
                .putString("last_lat", String.valueOf(lastLat))
                .putString("last_lng", String.valueOf(lastLng))
                .putFloat("last_acc", lastAccuracyMeters)
                .putLong("last_fix_ms", lastAcceptedWallMs)
                .putString("last_provider", lastProvider)
                .apply();

        NativeLocationListener listener = externalLocationListener;
        if (listener != null) {
            listener.onLocationUpdated(lastLat, lastLng, lastAccuracyMeters, lastAcceptedWallMs, lastProvider);
        }

        // Jika sedang offline, langsung antrekan koordinat ke penyimpanan lokal agar rute tidak terputus
        if (!networkAvailable || !isConnectedToServer) {
            RadarHeartbeatSender.enqueueOfflinePoint(this, lastLat, lastLng, nowMs);
        }

        // Jika koordinat baru berbeda signifikan (>= ~5m) atau baru pertama kali terkunci, segera kirim heartbeat
        boolean movedEnough = Double.isNaN(prevLat) || Double.isNaN(prevLng)
                || Math.abs(lastLat - prevLat) >= 0.00005
                || Math.abs(lastLng - prevLng) >= 0.00005;
        if (movedEnough && isRunning && scheduler != null && !scheduler.isShutdown()) {
            scheduler.execute(() -> sendNativeHeartbeat(true));
        }

        if (isRunning && (nowMs - lastNotifUpdateMs) >= 15_000L) {
            lastNotifUpdateMs = nowMs;
            updateNotificationStatus();
        }
    }

    public static void syncExternalCoordinates(Context ctx, double lat, double lng, float accuracy) {
        if (ctx == null || !isValidLatLng(lat, lng)) return;
        float safeAcc = (accuracy > 0f && !Float.isNaN(accuracy)) ? accuracy : 150f;
        if (safeAcc > 80f) return;
        long nowMs = System.currentTimeMillis();

        NativeRadarService instance = activeInstance;
        if (instance != null) {
            if (instance.isBetterLocation(lat, lng, safeAcc, nowMs, "webview")) {
                instance.updateCoordinates(lat, lng, safeAcc, nowMs, "webview");
            }
            return;
        }

        double roundedLat = Math.round(lat * 1_000_000.0) / 1_000_000.0;
        double roundedLng = Math.round(lng * 1_000_000.0) / 1_000_000.0;
        SharedPreferences prefs = ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        float savedAcc = prefs.getFloat("last_acc", Float.MAX_VALUE);
        long savedTime = prefs.getLong("last_fix_ms", 0L);
        boolean savedIsFreshAndSharp = (nowMs - savedTime) <= 90_000L && savedAcc <= 45f;
        if (savedIsFreshAndSharp && safeAcc > 65f) {
            return;
        }
        prefs.edit()
                .putString("last_lat", String.valueOf(roundedLat))
                .putString("last_lng", String.valueOf(roundedLng))
                .putFloat("last_acc", safeAcc)
                .putLong("last_fix_ms", nowMs)
                .putString("last_provider", "webview")
                .apply();
    }

    @Override
    public void onCreate() {
        super.onCreate();
        activeInstance = this;
        createNotificationChannel();
        locationManager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        connectivityManager = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        networkAvailable = RadarHeartbeatSender.isNetworkOnline(this);
        isConnectedToServer = networkAvailable;
        try {
            fusedLocationClient = LocationServices.getFusedLocationProviderClient(this);
        } catch (Throwable ignored) {
            fusedLocationClient = null;
        }
        registerNetworkMonitor();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            boolean manual = intent.getBooleanExtra("manual", true);
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            prefs.edit()
                    .putBoolean("enabled", false)
                    .putBoolean("stopped_manually", manual)
                    .apply();
            cancelDozeWakeAlarm();
            RadarWatchdogWorker.cancel(this);
            stopSelfCleanly();
            return START_NOT_STICKY;
        }

        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        boolean isAlarmPing = intent != null && ACTION_ALARM_PING.equals(intent.getAction());

        if (intent != null && !isAlarmPing) {
            String extraToken = intent.getStringExtra("tracking_token");
            String extraUrl = intent.getStringExtra("server_url");
            if (extraToken != null && !extraToken.trim().isEmpty()) {
                trackingToken = extraToken.trim();
                prefs.edit().putString("tracking_token", trackingToken).apply();
            }
            if (extraUrl != null && !extraUrl.trim().isEmpty()) {
                serverUrl = extraUrl.trim().replaceAll("/+$", "");
                prefs.edit().putString("server_url", serverUrl).apply();
            }
            prefs.edit()
                    .putBoolean("enabled", true)
                    .putBoolean("stopped_manually", false)
                    .apply();
        } else {
            if (!prefs.getBoolean("enabled", false) || prefs.getBoolean("stopped_manually", false)) {
                cancelDozeWakeAlarm();
                stopSelfCleanly();
                return START_NOT_STICKY;
            }
            if (trackingToken == null || trackingToken.isEmpty()) {
                trackingToken = prefs.getString("tracking_token", "");
            }
            if (serverUrl == null || serverUrl.isEmpty()) {
                serverUrl = prefs.getString("server_url", DEFAULT_SERVER_URL);
            }
        }

        if (Double.isNaN(lastLat) || Double.isNaN(lastLng)) {
            try {
                String savedLat = prefs.getString("last_lat", null);
                String savedLng = prefs.getString("last_lng", null);
                float savedAcc = prefs.getFloat("last_acc", Float.MAX_VALUE);
                long savedTime = prefs.getLong("last_fix_ms", 0L);
                if (savedLat != null
                        && savedLng != null
                        && (System.currentTimeMillis() - savedTime) <= MAX_STALE_PREFS_MS
                        && savedAcc <= 80f) {
                    double pLat = Double.parseDouble(savedLat);
                    double pLng = Double.parseDouble(savedLng);
                    if (isValidLatLng(pLat, pLng)) {
                        lastLat = pLat;
                        lastLng = pLng;
                        lastAccuracyMeters = savedAcc;
                        lastFixTimeMs = savedTime;
                        lastAcceptedWallMs = savedTime;
                        lastProvider = prefs.getString("last_provider", "saved");
                    }
                }
            } catch (Exception ignored) {
            }
        }

        if (!isRunning && !promoteForeground()) {
            RadarHeartbeatSender.appendLog(this, "ERR", "startForeground(location) ditolak OS saat memulai service");
            cancelDozeWakeAlarm();
            stopSelfCleanly();
            return START_NOT_STICKY;
        }

        if (!isRunning) {
            RadarHeartbeatSender.appendLog(this, "INFO", "Background ForegroundService aktif (mode location)");
        }
        isRunning = true;
        acquireLocks();
        registerLocationUpdates();
        startHeartbeatLoop();
        scheduleDozeWakeAlarm();
        RadarWatchdogWorker.schedule(this);

        if (isAlarmPing && scheduler != null && !scheduler.isShutdown()) {
            scheduler.execute(new Runnable() {
                @Override
                public void run() {
                    acquireLocks();
                    seedLastKnownLocation();
                    sendNativeHeartbeat(true);
                }
            });
        }

        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        if (prefs.getBoolean("enabled", false) && !prefs.getBoolean("stopped_manually", false)) {
            RadarHeartbeatSender.scheduleDozeWakeAlarmIn(this, 3_000L);
            RadarWatchdogWorker.schedule(this);
        }
        super.onTaskRemoved(rootIntent);
    }

    private boolean promoteForeground() {
        Notification notification = buildNotification();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                startForeground(
                        NOTIFICATION_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
                );
                return true;
            } catch (Exception e) {
                RadarHeartbeatSender.appendLog(this, "ERR", "startForeground gagal: " + e.getClass().getSimpleName());
                return false;
            }
        }
        try {
            startForeground(NOTIFICATION_ID, notification);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null) return;
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "Ludo Touring Live Radar",
                    NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Menjaga pengiriman lokasi GPS tetap aktif meski layar HP dimatikan.");
            channel.setShowBadge(false);
            manager.createNotificationChannel(channel);
        }
    }

    private Notification buildNotification() {
        Intent launchIntent = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent pendingIntent = null;
        if (launchIntent != null) {
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            launchIntent.putExtra("from_radar_notification", true);
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
            pendingIntent = PendingIntent.getActivity(this, 0, launchIntent, piFlags);
        }

        Intent stopIntent = new Intent(this, NativeRadarService.class);
        stopIntent.setAction(ACTION_STOP);
        PendingIntent stopPendingIntent = PendingIntent.getService(
                this,
                101,
                stopIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        String statusText = (networkAvailable && isConnectedToServer)
                ? "Radar Aktif • Terhubung dengan rombongan"
                : "Radar Aktif • Mencari sinyal (Menyimpan titik lokasi...)";

        int queued = RadarHeartbeatSender.getOfflineQueueCount(this);
        String subInfo = null;
        if (queued > 0) {
            subInfo = "Antrean offline: " + queued + " titik";
        } else if (!Double.isNaN(lastLat) && !Double.isNaN(lastLng)) {
            subInfo = "GPS ~" + Math.round(lastAccuracyMeters) + "m • " + Math.round(lastSpeedMps * 3.6f) + " km/j";
        }

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setContentTitle("Ludo Touring")
                .setContentText(statusText)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setCategory(NotificationCompat.CATEGORY_NAVIGATION)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .addAction(
                        android.R.drawable.ic_menu_close_clear_cancel,
                        "Akhiri Radar Touring",
                        stopPendingIntent
                );

        if (subInfo != null) {
            builder.setSubText(subInfo);
        }

        if (pendingIntent != null) {
            builder.setContentIntent(pendingIntent);
        }
        return builder.build();
    }

    private void updateNotificationStatus() {
        try {
            NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                manager.notify(NOTIFICATION_ID, buildNotification());
            }
        } catch (Exception ignored) {
        }
    }

    private void acquireLocks() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(
                            PowerManager.PARTIAL_WAKE_LOCK,
                            "LudoTouring::NativeRadarWakeLock"
                    );
                    wakeLock.setReferenceCounted(false);
                }
            }
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire();
            }
        } catch (Exception ignored) {
        }

        try {
            if (wifiLock == null) {
                WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                if (wm != null) {
                    int mode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                            ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                            : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                    wifiLock = wm.createWifiLock(mode, "LudoTouring::NativeRadarWifiLock");
                    wifiLock.setReferenceCounted(false);
                }
            }
            if (wifiLock != null && !wifiLock.isHeld()) {
                wifiLock.acquire();
            }
        } catch (Exception ignored) {
        }
    }

    private void releaseLocks() {
        if (wakeLock != null && wakeLock.isHeld()) {
            try {
                wakeLock.release();
            } catch (Exception ignored) {
            }
        }
        if (wifiLock != null && wifiLock.isHeld()) {
            try {
                wifiLock.release();
            } catch (Exception ignored) {
            }
        }
    }

    private void registerNetworkMonitor() {
        if (networkCallbackRegistered || connectivityManager == null) return;
        try {
            networkCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    boolean wasDisconnected = !networkAvailable || !isConnectedToServer;
                    networkAvailable = true;
                    reconnectAttempt = 0;
                    nextReconnectAllowedMs = 0L;
                    if (wasDisconnected) {
                        RadarHeartbeatSender.appendLog(NativeRadarService.this, "OK", "Sinyal internet kembali pulih, menyambung ulang...");
                    }
                    if (isRunning && scheduler != null && !scheduler.isShutdown()) {
                        scheduler.execute(() -> sendNativeHeartbeat(true));
                    }
                }

                @Override
                public void onLost(Network network) {
                    networkAvailable = RadarHeartbeatSender.isNetworkOnline(NativeRadarService.this);
                    if (!networkAvailable) {
                        isConnectedToServer = false;
                        RadarHeartbeatSender.appendLog(NativeRadarService.this, "WARN", "Sinyal internet hilang, masuk mode antrean offline");
                        if (isRunning) {
                            updateNotificationStatus();
                        }
                    }
                }
            };
            connectivityManager.registerDefaultNetworkCallback(networkCallback);
            networkCallbackRegistered = true;
        } catch (Throwable ignored) {
        }
    }

    private void unregisterNetworkMonitor() {
        if (connectivityManager != null && networkCallback != null && networkCallbackRegistered) {
            try {
                connectivityManager.unregisterNetworkCallback(networkCallback);
            } catch (Exception ignored) {
            }
            networkCallbackRegistered = false;
        }
    }

    private void scheduleDozeWakeAlarm() {
        RadarHeartbeatSender.scheduleDozeWakeAlarm(this);
    }

    private void cancelDozeWakeAlarm() {
        RadarHeartbeatSender.cancelDozeWakeAlarm(this);
    }

    private void registerLocationUpdates() {
        boolean hasFine = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
        boolean hasCoarse = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
        if (!hasFine && !hasCoarse) return;

        if (!fusedRegistered && fusedLocationClient != null) {
            try {
                fusedLocationClient.getLastLocation().addOnSuccessListener(location -> {
                    if (location != null && !isLocationTooOld(location, MAX_STALE_LAST_KNOWN_MS)) {
                        acceptLocationIfBetter(location);
                    }
                });
                LocationRequest req = new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 1500L)
                        .setGranularity(Granularity.GRANULARITY_FINE)
                        .setWaitForAccurateLocation(false)
                        .setMinUpdateIntervalMillis(1000L)
                        .setMinUpdateDistanceMeters(0f)
                        .setMaxUpdateDelayMillis(2000L)
                        .build();
                fusedLocationCallback = new LocationCallback() {
                    @Override
                    public void onLocationResult(LocationResult result) {
                        if (result == null) return;
                        Location best = null;
                        for (Location loc : result.getLocations()) {
                            if (loc == null) continue;
                            if (best == null || (loc.hasAccuracy() && (!best.hasAccuracy() || loc.getAccuracy() < best.getAccuracy()))) {
                                best = loc;
                            }
                        }
                        if (best == null) {
                            best = result.getLastLocation();
                        }
                        if (best != null) {
                            acceptLocationIfBetter(best);
                        }
                    }
                };
                fusedLocationClient.requestLocationUpdates(req, fusedLocationCallback, Looper.getMainLooper());
                fusedRegistered = true;
            } catch (Throwable ignored) {
                fusedRegistered = false;
            }
        }

        if (listenerRegistered || locationManager == null) return;

        try {
            if (locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                Location lastGps = locationManager.getLastKnownLocation(LocationManager.GPS_PROVIDER);
                if (lastGps != null && !isLocationTooOld(lastGps, MAX_STALE_LAST_KNOWN_MS)) {
                    acceptLocationIfBetter(lastGps);
                }
                locationManager.requestLocationUpdates(
                        LocationManager.GPS_PROVIDER,
                        1500L,
                        0f,
                        locationListener,
                        Looper.getMainLooper()
                );
            }
        } catch (Exception ignored) {
        }

        try {
            if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                Location lastNet = locationManager.getLastKnownLocation(LocationManager.NETWORK_PROVIDER);
                if (lastNet != null && !isLocationTooOld(lastNet, 20_000L) && lastNet.hasAccuracy() && lastNet.getAccuracy() <= 60f) {
                    acceptLocationIfBetter(lastNet);
                }
                locationManager.requestLocationUpdates(
                        LocationManager.NETWORK_PROVIDER,
                        5000L,
                        0f,
                        locationListener,
                        Looper.getMainLooper()
                );
            }
        } catch (Exception ignored) {
        }

        try {
            if (locationManager.isProviderEnabled(LocationManager.PASSIVE_PROVIDER)) {
                Location lastPassive = locationManager.getLastKnownLocation(LocationManager.PASSIVE_PROVIDER);
                if (lastPassive != null && !isLocationTooOld(lastPassive, 20_000L) && lastPassive.hasAccuracy() && lastPassive.getAccuracy() <= 60f) {
                    acceptLocationIfBetter(lastPassive);
                }
                locationManager.requestLocationUpdates(
                        LocationManager.PASSIVE_PROVIDER,
                        2000L,
                        0f,
                        locationListener,
                        Looper.getMainLooper()
                );
            }
        } catch (Exception ignored) {
        }

        listenerRegistered = true;
    }

    private void startHeartbeatLoop() {
        if (scheduler != null && !scheduler.isShutdown()) return;
        scheduler = Executors.newSingleThreadScheduledExecutor();
        scheduler.scheduleWithFixedDelay(new Runnable() {
            @Override
            public void run() {
                sendNativeHeartbeat(false);
            }
        }, 1, 1, TimeUnit.SECONDS);
    }

    private void sendNativeHeartbeat(boolean force) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            return;
        }
        long nowMs = System.currentTimeMillis();
        boolean needsKeepAlivePing = isConnectedToServer && (nowMs - lastKeepAlivePingMs) >= KEEPALIVE_PING_INTERVAL_MS;

        // Jika koneksi sedang terputus, patuhi jeda exponential backoff (3s -> 6s -> 15s -> 30s)
        if (!isConnectedToServer) {
            if (!networkAvailable) {
                networkAvailable = RadarHeartbeatSender.isNetworkOnline(this);
            }
            if (!force && nowMs < nextReconnectAllowedMs) {
                return;
            }
        } else if (!force && !needsKeepAlivePing && (nowMs - lastHeartbeatSentWallMs) < getAdaptiveIntervalMs()) {
            return;
        }

        if (!heartbeatInFlight.compareAndSet(false, true)) return;
        try {
            if (wakeLock == null || !wakeLock.isHeld()) {
                acquireLocks();
            }
            lastHeartbeatSentWallMs = System.currentTimeMillis();
            if (trackingToken == null || trackingToken.isEmpty()) {
                SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
                trackingToken = prefs.getString("tracking_token", "");
            }
            if (trackingToken == null || trackingToken.isEmpty()) return;

            if (serverUrl == null || serverUrl.isEmpty()) {
                SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
                serverUrl = prefs.getString("server_url", DEFAULT_SERVER_URL);
            }

            if (Double.isNaN(lastLat) || Double.isNaN(lastLng)) {
                seedLastKnownLocation();
            }
            boolean hasFreshCoords = !Double.isNaN(lastLat) && !Double.isNaN(lastLng)
                    && (lastAcceptedWallMs <= 0L || (System.currentTimeMillis() - lastAcceptedWallMs) <= 180_000L);

            boolean wasConnected = isConnectedToServer;
            boolean ok = RadarHeartbeatSender.postHeartbeatWithStatus(
                    this,
                    serverUrl,
                    trackingToken,
                    hasFreshCoords ? lastLat : Double.NaN,
                    hasFreshCoords ? lastLng : Double.NaN,
                    true
            );

            if (ok) {
                isConnectedToServer = true;
                networkAvailable = true;
                reconnectAttempt = 0;
                nextReconnectAllowedMs = 0L;
                lastKeepAlivePingMs = System.currentTimeMillis();
                if (!wasConnected) {
                    updateNotificationStatus();
                }
            } else {
                isConnectedToServer = false;
                networkAvailable = RadarHeartbeatSender.isNetworkOnline(this);
                int idx = Math.min(reconnectAttempt, RECONNECT_BACKOFF_MS.length - 1);
                long delayMs = RECONNECT_BACKOFF_MS[idx];
                nextReconnectAllowedMs = System.currentTimeMillis() + delayMs;
                if (reconnectAttempt < RECONNECT_BACKOFF_MS.length - 1) {
                    reconnectAttempt++;
                }
                if (wasConnected || RadarHeartbeatSender.getOfflineQueueCount(this) > 0) {
                    updateNotificationStatus();
                }
            }
        } finally {
            heartbeatInFlight.set(false);
        }
    }

    private void seedLastKnownLocation() {
        if (locationManager == null) return;
        boolean hasFine = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
        boolean hasCoarse = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
        if (!hasFine && !hasCoarse) return;

        try {
            Location gps = locationManager.getLastKnownLocation(LocationManager.GPS_PROVIDER);
            if (gps != null && !isLocationTooOld(gps, MAX_STALE_LAST_KNOWN_MS)) {
                acceptLocationIfBetter(gps);
            }
            Location net = locationManager.getLastKnownLocation(LocationManager.NETWORK_PROVIDER);
            if (net != null && !isLocationTooOld(net, 20_000L) && net.hasAccuracy() && net.getAccuracy() <= 60f) {
                acceptLocationIfBetter(net);
            }
            Location passive = locationManager.getLastKnownLocation(LocationManager.PASSIVE_PROVIDER);
            if (passive != null && !isLocationTooOld(passive, 20_000L) && passive.hasAccuracy() && passive.getAccuracy() <= 60f) {
                acceptLocationIfBetter(passive);
            }
        } catch (Exception ignored) {
        }
    }

    private void unregisterLocationUpdates() {
        if (fusedLocationClient != null && fusedLocationCallback != null && fusedRegistered) {
            try {
                fusedLocationClient.removeLocationUpdates(fusedLocationCallback);
            } catch (Throwable ignored) {
            }
            fusedRegistered = false;
        }
        if (locationManager != null && listenerRegistered) {
            try {
                locationManager.removeUpdates(locationListener);
            } catch (Exception ignored) {
            }
            listenerRegistered = false;
        }
    }

    private void stopSelfCleanly() {
        isRunning = false;
        if (scheduler != null) {
            scheduler.shutdownNow();
            scheduler = null;
        }
        unregisterLocationUpdates();
        releaseLocks();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
        stopSelf();
    }

    @Override
    public void onDestroy() {
        RadarHeartbeatSender.appendLog(this, "WARN", "NativeRadarService onDestroy dipanggil OS");
        if (activeInstance == this) {
            activeInstance = null;
        }
        isRunning = false;
        if (scheduler != null) {
            scheduler.shutdownNow();
            scheduler = null;
        }
        unregisterNetworkMonitor();
        unregisterLocationUpdates();
        releaseLocks();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
