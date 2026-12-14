package id.ludotouring.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;

import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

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

        boolean canInstallPackages = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            canInstallPackages = ctx.getPackageManager().canRequestPackageInstalls();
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
        res.put("ignoringBatteryOptimizations", ignoringBattery);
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

        if (token == null || token.trim().isEmpty()) {
            call.reject("Tracking token kosong.");
            return;
        }

        Context ctx = getContext();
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
    public void stopTracking(PluginCall call) {
        Context ctx = getContext();
        try {
            SharedPreferences prefs = ctx.getSharedPreferences(NativeRadarService.PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit()
                    .putBoolean("enabled", false)
                    .putBoolean("stopped_manually", true)
                    .apply();
            Intent intent = new Intent(ctx, NativeRadarService.class);
            intent.setAction(NativeRadarService.ACTION_STOP);
            ctx.startService(intent);
        } catch (Exception ignored) {
        }
        JSObject res = new JSObject();
        res.put("stopped", true);
        call.resolve(res);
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
