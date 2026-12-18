package id.ludotouring.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.PowerManager;

import androidx.core.content.ContextCompat;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class RadarAlarmReceiver extends BroadcastReceiver {
    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null) return;
        final Context appCtx = context.getApplicationContext();

        if (!RadarHeartbeatSender.isTrackingEnabled(appCtx)) {
            RadarHeartbeatSender.cancelDozeWakeAlarm(appCtx);
            RadarWatchdogWorker.cancel(appCtx);
            return;
        }

        RadarHeartbeatSender.scheduleDozeWakeAlarm(appCtx);

        final PendingResult pendingResult = goAsync();
        EXECUTOR.execute(() -> {
            PowerManager.WakeLock wakeLock = null;
            try {
                PowerManager pm = (PowerManager) appCtx.getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(
                            PowerManager.PARTIAL_WAKE_LOCK,
                            "LudoTouring::AlarmPingWakeLock"
                    );
                    wakeLock.setReferenceCounted(false);
                    wakeLock.acquire(15_000L);
                }

                RadarHeartbeatSender.sendHeartbeatSync(appCtx);

                if (!NativeRadarService.isRunning) {
                    try {
                        Intent serviceIntent = new Intent(appCtx, NativeRadarService.class);
                        serviceIntent.setAction(NativeRadarService.ACTION_START);
                        ContextCompat.startForegroundService(appCtx, serviceIntent);
                    } catch (Throwable err) {
                        RadarHeartbeatSender.appendLog(
                                appCtx,
                                "WARN",
                                "Alarm revive FGS ditahan OS (" + err.getClass().getSimpleName() + "), HTTP ping tetap dikirim"
                        );
                    }
                }
            } finally {
                if (wakeLock != null && wakeLock.isHeld()) {
                    try {
                        wakeLock.release();
                    } catch (Exception ignored) {
                    }
                }
                pendingResult.finish();
            }
        });
    }
}
