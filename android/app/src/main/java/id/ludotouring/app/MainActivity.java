package id.ludotouring.app;

import android.content.Intent;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static volatile boolean notificationStopPromptPending = false;

    public static boolean consumeNotificationTap() {
        boolean current = notificationStopPromptPending;
        notificationStopPromptPending = false;
        return current;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativeRadarPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        checkNotificationIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        checkNotificationIntent(intent);
    }

    private void checkNotificationIntent(Intent intent) {
        if (intent != null && intent.getBooleanExtra("from_radar_notification", false)) {
            notificationStopPromptPending = true;
            intent.removeExtra("from_radar_notification");
        }
    }
}
