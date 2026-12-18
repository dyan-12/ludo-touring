package id.ludotouring.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.AlarmManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;

import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.android.gms.common.api.ResolvableApiException;
import com.google.android.gms.location.FusedLocationProviderClient;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.LocationSettingsRequest;
import com.google.android.gms.location.Priority;
import com.google.android.gms.location.SettingsClient;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

@CapacitorPlugin(
        name = "NativeRadar",
        permissions = {
                @Permission(
                        strings = {
                                Manifest.permission.ACCESS_COARSE_LOCATION,
                                Manifest.permission.ACCESS_FINE_LOCATION
                        },
                        alias = "location"
                ),
                @Permission(
                        strings = {
                                Manifest.permission.ACCESS_BACKGROUND_LOCATION
                        },
                        alias = "backgroundLocation"
                ),
                @Permission(
                        strings = {
                                Manifest.permission.POST_NOTIFICATIONS
                        },
                        alias = "notifications"
                )
        }
)
public class NativeRadarPlugin extends Plugin {
    private volatile boolean updateDownloading = false;

    @Override
    public void load() {
        super.load();
        NativeRadarService.setExternalLocationListener((lat, lng, accuracy, fixTimeMs, provider) -> {
            JSObject data = new JSObject();
            data.put("lat", lat);
            data.put("lng", lng);
            data.put("accuracy", accuracy);
            data.put("updatedAt", fixTimeMs);
            data.put("provider", provider != null ? provider : "native");
            notifyListeners("nativeLocationUpdate", data);
        });
        NativeRadarService.setServiceStopListener((manual) -> {
            JSObject data = new JSObject();
            data.put("manual", manual);
            notifyListeners("nativeRadarStopped", data);
        });
    }

    @Override
    protected void handleOnDestroy() {
        NativeRadarService.setExternalLocationListener(null);
        NativeRadarService.setServiceStopListener(null);
        super.handleOnDestroy();
    }

    private JSObject buildStatusObject() {
        Context ctx = getContext();
        boolean fine = ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
        boolean bg = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
                || ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_BACKGROUND_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
        boolean notif = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
                || ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;

        boolean ignoringBattery = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            ignoringBattery = pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
        }

        boolean canScheduleExactAlarms = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
            canScheduleExactAlarms = am != null && am.canScheduleExactAlarms();
        }

        boolean canInstallPackages = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            canInstallPackages = ctx.getPackageManager().canRequestPackageInstalls();
        }

        boolean locationEnabled = false;
        try {
            LocationManager lm = (LocationManager) ctx.getSystemService(Context.LOCATION_SERVICE);
            if (lm != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    locationEnabled = lm.isLocationEnabled();
                } else {
                    locationEnabled = lm.isProviderEnabled(LocationManager.GPS_PROVIDER)
                            || lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
                }
            }
        } catch (Exception ignored) {
        }

        SharedPreferences prefs = ctx.getSharedPreferences(NativeRadarService.PREFS_NAME, Context.MODE_PRIVATE);
        boolean stoppedManually = prefs.getBoolean("stopped_manually", false);

        long versionCode = 0L;
        String versionName = "";
        try {
            PackageInfo pInfo = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            versionCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? pInfo.getLongVersionCode()
                    : pInfo.versionCode;
            if (pInfo.versionName != null) {
                versionName = pInfo.versionName;
            }
        } catch (Exception ignored) {
        }

        JSObject res = new JSObject();
        res.put("fineLocation", fine);
        res.put("backgroundLocation", bg);
        res.put("notifications", notif);
        res.put("locationEnabled", locationEnabled);
        res.put("ignoringBatteryOptimizations", ignoringBattery);
        res.put("canScheduleExactAlarms", canScheduleExactAlarms);
        res.put("canInstallPackages", canInstallPackages);
        res.put("serviceRunning", NativeRadarService.isRunning);
        res.put("stoppedManually", stoppedManually);
        res.put("notificationTapped", MainActivity.consumeNotificationTap());
        res.put("sdkInt", Build.VERSION.SDK_INT);
        res.put("versionCode", versionCode);
        res.put("versionName", versionName);
        return res;
    }

    @PluginMethod
    public void getCurrentLocation(PluginCall call) {
        Context ctx = getContext();
        boolean hasFine = ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
        boolean hasCoarse = ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_COARSE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
        if (!hasFine && !hasCoarse) {
            JSObject res = new JSObject();
            res.put("available", false);
            res.put("reason", "LOCATION_PERMISSION_REQUIRED");
            call.resolve(res);
            return;
        }

        NativeRadarService.NativeFixSnapshot snapshot = NativeRadarService.getLatestFixSnapshot(ctx);
        if (snapshot != null
                && (System.currentTimeMillis() - snapshot.updatedAtMs) <= 5000L
                && snapshot.accuracy <= 65f) {
            JSObject res = new JSObject();
            res.put("available", true);
            res.put("lat", snapshot.lat);
            res.put("lng", snapshot.lng);
            res.put("accuracy", snapshot.accuracy);
            res.put("updatedAt", snapshot.updatedAtMs);
            res.put("provider", snapshot.provider);
            call.resolve(res);
            return;
        }

        try {
            FusedLocationProviderClient fused = LocationServices.getFusedLocationProviderClient(ctx);
            fused.getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, null)
                    .addOnSuccessListener(loc -> {
                        if (loc != null
                                && loc.hasAccuracy()
                                && loc.getAccuracy() <= 150f
                                && !(Math.abs(loc.getLatitude()) < 0.00001 && Math.abs(loc.getLongitude()) < 0.00001)) {
                            double lat = Math.round(loc.getLatitude() * 1_000_000.0) / 1_000_000.0;
                            double lng = Math.round(loc.getLongitude() * 1_000_000.0) / 1_000_000.0;
                            float acc = loc.getAccuracy();
                            NativeRadarService.syncExternalCoordinates(ctx, lat, lng, acc);
                            JSObject res = new JSObject();
                            res.put("available", true);
                            res.put("lat", lat);
                            res.put("lng", lng);
                            res.put("accuracy", acc);
                            res.put("updatedAt", System.currentTimeMillis());
                            res.put("provider", loc.getProvider() != null ? loc.getProvider() : "fused");
                            call.resolve(res);
                            return;
                        }
                        resolveWithFallbackSnapshot(ctx, call, snapshot);
                    })
                    .addOnFailureListener(err -> resolveWithFallbackSnapshot(ctx, call, snapshot));
        } catch (Throwable ignored) {
            resolveWithFallbackSnapshot(ctx, call, snapshot);
        }
    }

    private void resolveWithFallbackSnapshot(
            Context ctx,
            PluginCall call,
            NativeRadarService.NativeFixSnapshot snapshot
    ) {
        if (snapshot != null && snapshot.accuracy <= 150f) {
            JSObject res = new JSObject();
            res.put("available", true);
            res.put("lat", snapshot.lat);
            res.put("lng", snapshot.lng);
            res.put("accuracy", snapshot.accuracy);
            res.put("updatedAt", snapshot.updatedAtMs);
            res.put("provider", snapshot.provider);
            call.resolve(res);
            return;
        }
        try {
            LocationManager lm = (LocationManager) ctx.getSystemService(Context.LOCATION_SERVICE);
            if (lm != null && ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION)
                    == PackageManager.PERMISSION_GRANTED) {
                Location gps = lm.getLastKnownLocation(LocationManager.GPS_PROVIDER);
                if (gps != null
                        && gps.hasAccuracy()
                        && gps.getAccuracy() <= 120f
                        && (System.currentTimeMillis() - gps.getTime()) <= 45_000L
                        && !(Math.abs(gps.getLatitude()) < 0.00001 && Math.abs(gps.getLongitude()) < 0.00001)) {
                    double lat = Math.round(gps.getLatitude() * 1_000_000.0) / 1_000_000.0;
                    double lng = Math.round(gps.getLongitude() * 1_000_000.0) / 1_000_000.0;
                    JSObject res = new JSObject();
                    res.put("available", true);
                    res.put("lat", lat);
                    res.put("lng", lng);
                    res.put("accuracy", gps.getAccuracy());
                    res.put("updatedAt", System.currentTimeMillis());
                    res.put("provider", "gps");
                    call.resolve(res);
                    return;
                }
            }
        } catch (Exception ignored) {
        }
        JSObject res = new JSObject();
        res.put("available", false);
        call.resolve(res);
    }

    @PluginMethod
    public void getDiagnosticLogs(PluginCall call) {
        Context ctx = getContext();
        JSObject res = new JSObject();
        JSArray arr = new JSArray();
        for (String line : RadarHeartbeatSender.getDiagnosticLogs(ctx)) {
            arr.put(line);
        }
        res.put("logs", arr);
        res.put("lastSuccessAt", RadarHeartbeatSender.getLastSuccessMs(ctx));
        res.put("lastError", RadarHeartbeatSender.getLastError(ctx));
        res.put("serviceRunning", NativeRadarService.isRunning);
        call.resolve(res);
    }

    @PluginMethod
    public void clearDiagnosticLogs(PluginCall call) {
        RadarHeartbeatSender.clearDiagnosticLogs(getContext());
        JSObject res = new JSObject();
        res.put("cleared", true);
        call.resolve(res);
    }

    @PluginMethod
    public void getPermissionStatus(PluginCall call) {
        call.resolve(buildStatusObject());
    }

    @PluginMethod
    public void installApkUpdate(PluginCall call) {
        String downloadUrl = call.getString("downloadUrl", "https://ludo-touring.vercel.app/api/download-apk");
        if (downloadUrl == null || !downloadUrl.startsWith("https://")) {
            call.reject("URL pembaruan tidak valid.");
            return;
        }

        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !ctx.getPackageManager().canRequestPackageInstalls()) {
            try {
                Intent permIntent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                permIntent.setData(Uri.parse("package:" + ctx.getPackageName()));
                permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(permIntent);
            } catch (Exception ignored) {
            }
            JSObject res = new JSObject();
            res.put("started", false);
            res.put("needsInstallPermission", true);
            call.resolve(res);
            return;
        }

        if (updateDownloading) {
            JSObject res = new JSObject();
            res.put("started", true);
            res.put("alreadyDownloading", true);
            call.resolve(res);
            return;
        }

        updateDownloading = true;
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                emitProgress(0, "downloading", "");
                String currentUrl = downloadUrl;
                for (int hops = 0; hops < 5; hops++) {
                    URL url = new URL(currentUrl);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(30000);
                    conn.setRequestProperty("User-Agent", "LudoTouring-Android-Updater/1.0");
                    int code = conn.getResponseCode();
                    if (code == HttpURLConnection.HTTP_MOVED_TEMP
                            || code == HttpURLConnection.HTTP_MOVED_PERM
                            || code == HttpURLConnection.HTTP_SEE_OTHER
                            || code == 307
                            || code == 308) {
                        String nextLoc = conn.getHeaderField("Location");
                        conn.disconnect();
                        if (nextLoc == null || nextLoc.trim().isEmpty()) {
                            throw new IllegalStateException("Redirect URL kosong");
                        }
                        currentUrl = nextLoc;
                        continue;
                    }
                    break;
                }

                if (conn == null || conn.getResponseCode() < 200 || conn.getResponseCode() >= 300) {
                    throw new IllegalStateException("Gagal mengunduh APK pembaruan (HTTP "
                            + (conn != null ? conn.getResponseCode() : 0) + ")");
                }

                long totalBytes = conn.getContentLengthLong();
                File outFile = new File(ctx.getCacheDir(), "ludo-touring-update.apk");
                File tmpFile = new File(ctx.getCacheDir(), "ludo-touring-update.apk.tmp");
                if (tmpFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    tmpFile.delete();
                }

                try (InputStream in = conn.getInputStream();
                     FileOutputStream out = new FileOutputStream(tmpFile)) {
                    byte[] buffer = new byte[16384];
                    long downloaded = 0L;
                    int lastPercent = -1;
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                        downloaded += read;
                        if (totalBytes > 0) {
                            int pct = (int) Math.min(99L, (downloaded * 100L) / totalBytes);
                            if (pct != lastPercent) {
                                lastPercent = pct;
                                emitProgress(pct, "downloading", "");
                            }
                        }
                    }
                    out.flush();
                }

                if (outFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    outFile.delete();
                }
                if (!tmpFile.renameTo(outFile)) {
                    throw new IllegalStateException("Gagal menyimpan file pembaruan APK");
                }

                emitProgress(100, "installing", "");
                Uri apkUri = FileProvider.getUriForFile(
                        ctx,
                        ctx.getPackageName() + ".fileprovider",
                        outFile
                );
                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(installIntent);

                JSObject res = new JSObject();
                res.put("started", true);
                res.put("installedPromptShown", true);
                call.resolve(res);
            } catch (Exception e) {
                emitProgress(0, "error", e.getMessage() != null ? e.getMessage() : "Gagal update");
                call.reject("Gagal memasang pembaruan APK: " + e.getMessage());
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
                updateDownloading = false;
            }
        }).start();
    }

    private void emitProgress(int progress, String status, String message) {
        JSObject data = new JSObject();
        data.put("progress", progress);
        data.put("status", status);
        if (message != null && !message.isEmpty()) {
            data.put("message", message);
        }
        notifyListeners("apkDownloadProgress", data);
    }

    @PluginMethod
    public void startTracking(PluginCall call) {
        String token = call.getString("trackingToken", "");
        String serverUrl = call.getString("serverUrl", "https://ludo-touring.vercel.app");
        Double initLat = call.getDouble("lat");
        Double initLng = call.getDouble("lng");
        Double initAcc = call.getDouble("accuracy");

        if (token == null || token.trim().isEmpty()) {
            call.reject("Tracking token kosong.");
            return;
        }

        Context ctx = getContext();
        if (initLat != null && initLng != null
                && !Double.isNaN(initLat) && !Double.isNaN(initLng)
                && initLat >= -90.0 && initLat <= 90.0
                && initLng >= -180.0 && initLng <= 180.0) {
            float accVal = (initAcc != null && !Double.isNaN(initAcc) && initAcc > 0) ? initAcc.floatValue() : 150f;
            NativeRadarService.syncExternalCoordinates(ctx, initLat, initLng, accVal);
        }

        boolean hasFine = ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
        boolean hasCoarse = ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_COARSE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;

        if (!hasFine && !hasCoarse) {
            JSObject res = buildStatusObject();
            res.put("started", false);
            res.put("reason", "LOCATION_PERMISSION_REQUIRED");
            call.resolve(res);
            return;
        }

        Intent intent = new Intent(ctx, NativeRadarService.class);
        intent.setAction(NativeRadarService.ACTION_START);
        intent.putExtra("tracking_token", token.trim());
        intent.putExtra("server_url", serverUrl);

        try {
            ContextCompat.startForegroundService(ctx, intent);
            JSObject res = buildStatusObject();
            res.put("started", true);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Gagal menjalankan NativeRadarService: " + e.getMessage());
        }
    }

    @PluginMethod
    public void syncCoordinates(PluginCall call) {
        Double lat = call.getDouble("lat");
        Double lng = call.getDouble("lng");
        Double acc = call.getDouble("accuracy");
        if (lat == null || lng == null
                || Double.isNaN(lat) || Double.isNaN(lng)
                || lat < -90.0 || lat > 90.0
                || lng < -180.0 || lng > 180.0) {
            JSObject res = new JSObject();
            res.put("synced", false);
            call.resolve(res);
            return;
        }
        float accVal = (acc != null && !Double.isNaN(acc) && acc > 0) ? acc.floatValue() : 150f;
        NativeRadarService.syncExternalCoordinates(getContext(), lat, lng, accVal);
        JSObject res = new JSObject();
        res.put("synced", true);
        call.resolve(res);
    }

    @PluginMethod
    public void stopTracking(PluginCall call) {
        Context ctx = getContext();
        boolean manual = Boolean.TRUE.equals(call.getBoolean("manual", true));
        try {
            SharedPreferences prefs = ctx.getSharedPreferences(NativeRadarService.PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit()
                    .putBoolean("enabled", false)
                    .putBoolean("stopped_manually", manual)
                    .apply();
            RadarHeartbeatSender.cancelDozeWakeAlarm(ctx);
            RadarWatchdogWorker.cancel(ctx);
            Intent intent = new Intent(ctx, NativeRadarService.class);
            intent.setAction(NativeRadarService.ACTION_STOP);
            intent.putExtra("manual", manual);
            ctx.startService(intent);
        } catch (Exception ignored) {
        }
        JSObject res = new JSObject();
        res.put("stopped", true);
        call.resolve(res);
    }

    @PluginMethod
    public void requestWhenInUseLocationPermission(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) {
            requestPermissionForAlias("location", call, "onWhenInUsePermissionResult");
            return;
        }
        call.resolve(buildStatusObject());
    }

    @PermissionCallback
    private void onWhenInUsePermissionResult(PluginCall call) {
        call.resolve(buildStatusObject());
    }

    @PluginMethod
    public void requestBackgroundLocationPermission(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) {
            requestPermissionForAlias("location", call, "onLocationPermissionResult");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "onNotificationsPermissionResult");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                && getPermissionState("backgroundLocation") != PermissionState.GRANTED) {
            requestPermissionForAlias("backgroundLocation", call, "onBackgroundPermissionResult");
            return;
        }
        call.resolve(buildStatusObject());
    }

    @PluginMethod
    public void requestAllPermissions(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) {
            requestPermissionForAlias("location", call, "onLocationPermissionResult");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "onNotificationsPermissionResult");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                && getPermissionState("backgroundLocation") != PermissionState.GRANTED) {
            requestPermissionForAlias("backgroundLocation", call, "onBackgroundPermissionResult");
            return;
        }
        call.resolve(buildStatusObject());
    }

    @PermissionCallback
    private void onLocationPermissionResult(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "onNotificationsPermissionResult");
            return;
        }
        if (getPermissionState("location") == PermissionState.GRANTED
                && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                && getPermissionState("backgroundLocation") != PermissionState.GRANTED) {
            requestPermissionForAlias("backgroundLocation", call, "onBackgroundPermissionResult");
            return;
        }
        call.resolve(buildStatusObject());
    }

    @PermissionCallback
    private void onNotificationsPermissionResult(PluginCall call) {
        if (getPermissionState("location") == PermissionState.GRANTED
                && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                && getPermissionState("backgroundLocation") != PermissionState.GRANTED) {
            requestPermissionForAlias("backgroundLocation", call, "onBackgroundPermissionResult");
            return;
        }
        call.resolve(buildStatusObject());
    }

    @PermissionCallback
    private void onBackgroundPermissionResult(PluginCall call) {
        call.resolve(buildStatusObject());
    }

    @SuppressLint("BatteryLife")
    @PluginMethod
    public void requestBatteryOptimization(PluginCall call) {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            call.resolve(buildStatusObject());
            return;
        }

        PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        if (pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName())) {
            call.resolve(buildStatusObject());
            return;
        }

        try {
            Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            intent.setData(Uri.parse("package:" + ctx.getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
        } catch (Exception e) {
            try {
                Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(fallback);
            } catch (Exception ignored) {
            }
        }
        call.resolve(buildStatusObject());
    }

    @PluginMethod
    public void requestEnableLocation(PluginCall call) {
        Context ctx = getContext();
        JSObject currentStatus = buildStatusObject();
        if (Boolean.TRUE.equals(currentStatus.getBool("locationEnabled"))) {
            call.resolve(currentStatus);
            return;
        }

        try {
            LocationRequest req = new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 1500L)
                    .setMinUpdateIntervalMillis(1000L)
                    .build();
            LocationSettingsRequest settingsReq = new LocationSettingsRequest.Builder()
                    .addLocationRequest(req)
                    .setAlwaysShow(true)
                    .build();
            SettingsClient client = LocationServices.getSettingsClient(ctx);
            client.checkLocationSettings(settingsReq)
                    .addOnSuccessListener(response -> call.resolve(buildStatusObject()))
                    .addOnFailureListener(e -> {
                        if (e instanceof ResolvableApiException && getActivity() != null) {
                            try {
                                ResolvableApiException resolvable = (ResolvableApiException) e;
                                resolvable.startResolutionForResult(getActivity(), 9012);
                                call.resolve(buildStatusObject());
                                return;
                            } catch (Exception ignored) {
                            }
                        }
                        openSystemLocationSettings(ctx);
                        call.resolve(buildStatusObject());
                    });
        } catch (Throwable ignored) {
            openSystemLocationSettings(ctx);
            call.resolve(buildStatusObject());
        }
    }

    private void openSystemLocationSettings(Context ctx) {
        try {
            Intent intent = new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
        } catch (Exception ignored) {
        }
    }

    @PluginMethod
    public void requestExactAlarmPermission(PluginCall call) {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
            if (am != null && !am.canScheduleExactAlarms()) {
                try {
                    Intent intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
                    intent.setData(Uri.parse("package:" + ctx.getPackageName()));
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(intent);
                } catch (Exception ignored) {
                }
            }
        }
        call.resolve(buildStatusObject());
    }

    @PluginMethod
    public void openAppLocationSettings(PluginCall call) {
        Context ctx = getContext();
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.parse("package:" + ctx.getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
        } catch (Exception ignored) {
        }
        call.resolve(buildStatusObject());
    }
}
