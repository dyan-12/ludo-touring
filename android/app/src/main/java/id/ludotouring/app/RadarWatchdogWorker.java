package id.ludotouring.app;

import android.content.Context;
import android.content.Intent;

import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import java.util.concurrent.TimeUnit;

public class RadarWatchdogWorker extends Worker {
    private static final String UNIQUE_WORK_NAME = "ludo_radar_watchdog_periodic";

    public RadarWatchdogWorker(@NonNull Context context, @NonNull WorkerParameters workerParams) {
        super(context, workerParams);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context appCtx = getApplicationContext();
        if (!RadarHeartbeatSender.isTrackingEnabled(appCtx)) {
            RadarHeartbeatSender.cancelDozeWakeAlarm(appCtx);
            cancel(appCtx);
            return Result.success();
        }

        RadarHeartbeatSender.scheduleDozeWakeAlarm(appCtx);
        RadarHeartbeatSender.sendHeartbeatSync(appCtx);

        if (!NativeRadarService.isRunning) {
            try {
                Intent serviceIntent = new Intent(appCtx, NativeRadarService.class);
                serviceIntent.setAction(NativeRadarService.ACTION_START);
                ContextCompat.startForegroundService(appCtx, serviceIntent);
            } catch (Throwable ignored) {
            }
        }

        return Result.success();
    }

    public static void schedule(Context ctx) {
        if (ctx == null) return;
        try {
            PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(
                    RadarWatchdogWorker.class,
                    15,
                    TimeUnit.MINUTES
            ).build();
            WorkManager.getInstance(ctx.getApplicationContext()).enqueueUniquePeriodicWork(
                    UNIQUE_WORK_NAME,
                    ExistingPeriodicWorkPolicy.KEEP,
                    req
            );
        } catch (Throwable ignored) {
        }
    }

    public static void cancel(Context ctx) {
        if (ctx == null) return;
        try {
            WorkManager.getInstance(ctx.getApplicationContext()).cancelUniqueWork(UNIQUE_WORK_NAME);
        } catch (Throwable ignored) {
        }
    }
}
