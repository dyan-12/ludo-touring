package id.ludotouring.app;

import android.Manifest;
import android.app.AlarmManager;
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
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

public class NativeRadarService extends Service {
    public static final String ACTION_START = "id.ludotouring.app.NATIVE_RADAR_START";
    public static final String ACTION_STOP = "id.ludotouring.app.NATIVE_RADAR_STOP";
    public static final String ACTION_ALARM_PING = "id.ludotouring.app.NATIVE_RADAR_ALARM_PING";
    public static final String PREFS_NAME = "ludo_native_radar";

    private static final String CHANNEL_ID = "ludo_native_radar_channel";
    private static final int NOTIFICATION_ID = 7721;
    private static final int ALARM_REQUEST_CODE = 7722;
    private static final long ALARM_INTERVAL_MS = 45_000L;
    private static final String DEFAULT_SERVER_URL = "https://ludo-touring.vercel.app";

    public static volatile boolean isRunning = false;

    private LocationManager locationManager;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;
    private ScheduledExecutorService scheduler;
    private boolean listenerRegistered = false;

    private volatile double lastLat = Double.NaN;
    private volatile double lastLng = Double.NaN;
    private volatile String trackingToken = "";
    private volatile String serverUrl = DEFAULT_SERVER_URL;

    private final LocationListener locationListener = new LocationListener() {
        @Override
        public void onLocationChanged(Location location) {
            if (location != null) {
                updateCoordinates(location.getLatitude(), location.getLongitude());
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

    private void updateCoordinates(double lat, double lng) {
        if (Double.isNaN(lat) || Double.isNaN(lng)) return;
        lastLat = Math.round(lat * 1_000_000.0) / 1_000_000.0;
        lastLng = Math.round(lng * 1_000_000.0) / 1_000_000.0;
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        prefs.edit()
                .putString("last_lat", String.valueOf(lastLat))
                .putString("last_lng", String.valueOf(lastLng))
                .apply();
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        locationManager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            prefs.edit()
                    .putBoolean("enabled", false)
                    .putBoolean("stopped_manually", true)
                    .apply();
            cancelDozeWakeAlarm();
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
                if (savedLat != null && savedLng != null) {
                    lastLat = Double.parseDouble(savedLat);
                    lastLng = Double.parseDouble(savedLng);
                }
            } catch (Exception ignored) {
            }
        }

        if (!promoteForeground()) {
            cancelDozeWakeAlarm();
            stopSelfCleanly();
            return START_NOT_STICKY;
        }

        isRunning = true;
        acquireLocks();
        registerLocationUpdates();
        startHeartbeatLoop();
        scheduleDozeWakeAlarm();

        if (isAlarmPing && scheduler != null && !scheduler.isShutdown()) {
            scheduler.execute(new Runnable() {
                @Override
                public void run() {
                    seedLastKnownLocation();
                    sendNativeHeartbeat();
                }
            });
        }

        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        if (prefs.getBoolean("enabled", false) && !prefs.getBoolean("stopped_manually", false)) {
            scheduleDozeWakeAlarm();
        }
        super.onTaskRemoved(rootIntent);
    }

    private boolean promoteForeground() {
        Notification notification = buildNotification();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                        NOTIFICATION_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
                );
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
            return true;
        } catch (SecurityException se) {
            return false;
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

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setContentTitle("Ludo Touring Radar Aktif")
                .setContentText("Ketuk untuk opsi Akhiri Radar Touring.")
                .setSmallIcon(R.mipmap.ic_launcher)
                .setOngoing(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .addAction(
                        android.R.drawable.ic_menu_close_clear_cancel,
                        "Akhiri Radar Touring",
                        stopPendingIntent
                );

        if (pendingIntent != null) {
            builder.setContentIntent(pendingIntent);
        }
        return builder.build();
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

    private PendingIntent buildAlarmPendingIntent() {
        Intent alarmIntent = new Intent(this, NativeRadarService.class);
        alarmIntent.setAction(ACTION_ALARM_PING);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return PendingIntent.getForegroundService(this, ALARM_REQUEST_CODE, alarmIntent, flags);
        }
        return PendingIntent.getService(this, ALARM_REQUEST_CODE, alarmIntent, flags);
    }

    private void scheduleDozeWakeAlarm() {
        try {
            AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            PendingIntent pi = buildAlarmPendingIntent();
            long triggerAt = SystemClock.elapsedRealtime() + ALARM_INTERVAL_MS;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
            } else {
                am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
            }
        } catch (Exception ignored) {
        }
    }

    private void cancelDozeWakeAlarm() {
        try {
            AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            am.cancel(buildAlarmPendingIntent());
        } catch (Exception ignored) {
        }
    }

    private void registerLocationUpdates() {
        if (listenerRegistered || locationManager == null) return;
        boolean hasFine = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
        boolean hasCoarse = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
        if (!hasFine && !hasCoarse) return;

        try {
            if (locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                Location lastGps = locationManager.getLastKnownLocation(LocationManager.GPS_PROVIDER);
                if (lastGps != null) {
                    updateCoordinates(lastGps.getLatitude(), lastGps.getLongitude());
                }
                locationManager.requestLocationUpdates(
                        LocationManager.GPS_PROVIDER,
                        2000L,
                        0f,
                        locationListener,
                        Looper.getMainLooper()
                );
            }
        } catch (Exception ignored) {
        }

        try {
            if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                if (Double.isNaN(lastLat) || Double.isNaN(lastLng)) {
                    Location lastNet = locationManager.getLastKnownLocation(LocationManager.NETWORK_PROVIDER);
                    if (lastNet != null) {
                        updateCoordinates(lastNet.getLatitude(), lastNet.getLongitude());
                    }
                }
                locationManager.requestLocationUpdates(
                        LocationManager.NETWORK_PROVIDER,
                        4000L,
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
                sendNativeHeartbeat();
            }
        }, 1, 5, TimeUnit.SECONDS);
    }

    private void sendNativeHeartbeat() {
        if (trackingToken == null || trackingToken.isEmpty()) return;

        if (Double.isNaN(lastLat) || Double.isNaN(lastLng)) {
            seedLastKnownLocation();
        }
        if (Double.isNaN(lastLat) || Double.isNaN(lastLng)) return;

        HttpURLConnection conn = null;
        try {
            URL url = new URL(serverUrl + "/api/radar/heartbeat");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("x-tracking-token", trackingToken);

            JSONObject payload = new JSONObject();
            payload.put("lat", lastLat);
            payload.put("lng", lastLng);
            payload.put("tracking_token", trackingToken);
            payload.put("map_open", true);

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
            if (gps != null) {
                updateCoordinates(gps.getLatitude(), gps.getLongitude());
                return;
            }
            Location net = locationManager.getLastKnownLocation(LocationManager.NETWORK_PROVIDER);
            if (net != null) {
                updateCoordinates(net.getLatitude(), net.getLongitude());
            }
        } catch (Exception ignored) {
        }
    }

    private void stopSelfCleanly() {
        isRunning = false;
        if (scheduler != null) {
            scheduler.shutdownNow();
            scheduler = null;
        }
        if (locationManager != null && listenerRegistered) {
            try {
                locationManager.removeUpdates(locationListener);
            } catch (Exception ignored) {
            }
            listenerRegistered = false;
        }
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
        isRunning = false;
        if (scheduler != null) {
            scheduler.shutdownNow();
            scheduler = null;
        }
        if (locationManager != null && listenerRegistered) {
            try {
                locationManager.removeUpdates(locationListener);
            } catch (Exception ignored) {
            }
            listenerRegistered = false;
        }
        releaseLocks();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
