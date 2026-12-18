package id.ludotouring.app;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static volatile boolean notificationStopPromptPending = false;
    private static final String START_URL = "https://ludo-touring.vercel.app";

    private FrameLayout loadingOverlay;
    private TextView loadingStatusText;
    private ProgressBar loadingSpinner;
    private Button retryButton;
    private final Handler uiHandler = new Handler(Looper.getMainLooper());
    private long loadingStartedAtMs = 0L;
    private boolean pageRevealed = false;

    public static boolean consumeNotificationTap() {
        boolean current = notificationStopPromptPending;
        notificationStopPromptPending = false;
        return current;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        setTheme(R.style.AppTheme_NoActionBar);
        registerPlugin(NativeRadarPlugin.class);
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        if (window != null) {
            int bgColor = Color.parseColor("#09090B");
            window.setBackgroundDrawable(new ColorDrawable(bgColor));
            window.setStatusBarColor(bgColor);
            window.setNavigationBarColor(bgColor);
        }

        configureWebViewAndOverlay();
        checkNotificationIntent(getIntent());
    }

    private void configureWebViewAndOverlay() {
        if (getBridge() == null) return;
        WebView webView = getBridge().getWebView();
        if (webView == null) return;

        webView.setBackgroundColor(Color.parseColor("#09090B"));
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setGeolocationEnabled(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);

        clearWebCacheOnUpgrade(webView);
        attachLoadingOverlay(webView);
        startRenderWatchdog(webView);
    }

    private void clearWebCacheOnUpgrade(WebView webView) {
        try {
            PackageInfo pInfo = getPackageManager().getPackageInfo(getPackageName(), 0);
            long currentCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? pInfo.getLongVersionCode()
                    : pInfo.versionCode;
            SharedPreferences prefs = getSharedPreferences(NativeRadarService.PREFS_NAME, Context.MODE_PRIVATE);
            long lastCode = prefs.getLong("last_webview_version_code", -1L);
            if (lastCode != currentCode) {
                webView.clearCache(true);
                prefs.edit().putLong("last_webview_version_code", currentCode).apply();
            }
        } catch (Exception ignored) {
        }
    }

    private void attachLoadingOverlay(WebView webView) {
        ViewGroup root = findViewById(android.R.id.content);
        if (root == null) return;

        loadingOverlay = new FrameLayout(this);
        loadingOverlay.setBackgroundColor(Color.parseColor("#09090B"));
        loadingOverlay.setClickable(true);

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(Color.TRANSPARENT);
        int pad = dp(24);
        box.setPadding(pad, pad, pad, pad);

        ImageView logoView = new ImageView(this);
        logoView.setImageResource(R.drawable.ludo_logo);
        logoView.setScaleType(ImageView.ScaleType.FIT_CENTER);
        logoView.setBackgroundColor(Color.TRANSPARENT);
        LinearLayout.LayoutParams logoLp = new LinearLayout.LayoutParams(dp(180), dp(180));
        logoView.setLayoutParams(logoLp);

        loadingSpinner = new ProgressBar(this);
        loadingSpinner.setBackgroundColor(Color.TRANSPARENT);
        loadingSpinner.setIndeterminateTintList(ColorStateList.valueOf(Color.parseColor("#F97316")));
        LinearLayout.LayoutParams spinnerLp = new LinearLayout.LayoutParams(dp(36), dp(36));
        spinnerLp.topMargin = dp(18);
        loadingSpinner.setLayoutParams(spinnerLp);

        loadingStatusText = new TextView(this);
        loadingStatusText.setText("Memuat aplikasi...");
        loadingStatusText.setBackgroundColor(Color.TRANSPARENT);
        loadingStatusText.setTextColor(Color.parseColor("#A1A1AA"));
        loadingStatusText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        loadingStatusText.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams textLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        );
        textLp.topMargin = dp(12);
        loadingStatusText.setLayoutParams(textLp);

        retryButton = new Button(this);
        retryButton.setText("Muat Ulang Aplikasi");
        retryButton.setTextColor(Color.WHITE);
        retryButton.setBackgroundColor(Color.parseColor("#EA580C"));
        retryButton.setVisibility(View.GONE);
        LinearLayout.LayoutParams btnLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        );
        btnLp.topMargin = dp(16);
        retryButton.setLayoutParams(btnLp);
        retryButton.setOnClickListener(v -> {
            pageRevealed = false;
            loadingStartedAtMs = System.currentTimeMillis();
            retryButton.setVisibility(View.GONE);
            loadingSpinner.setVisibility(View.VISIBLE);
            loadingStatusText.setText("Menghubungkan ulang ke server...");
            webView.loadUrl(START_URL);
            startRenderWatchdog(webView);
        });

        box.addView(logoView);
        box.addView(loadingSpinner);
        box.addView(loadingStatusText);
        box.addView(retryButton);

        FrameLayout.LayoutParams boxLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        );
        loadingOverlay.addView(box, boxLp);

        root.addView(loadingOverlay, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));
    }

    private void startRenderWatchdog(WebView webView) {
        loadingStartedAtMs = System.currentTimeMillis();
        pageRevealed = false;
        uiHandler.removeCallbacksAndMessages(null);

        Runnable poll = new Runnable() {
            @Override
            public void run() {
                if (pageRevealed || isFinishing() || isDestroyed()) return;

                try {
                    webView.evaluateJavascript(
                            "(function(){return !!(document.body && (document.body.innerText||'').trim().length > 0 && document.readyState !== 'loading');})()",
                            value -> {
                                if ("true".equals(value)) {
                                    revealWebView();
                                } else {
                                    long elapsed = System.currentTimeMillis() - loadingStartedAtMs;
                                    if (elapsed > 14000L && loadingOverlay != null && retryButton != null) {
                                        loadingSpinner.setVisibility(View.GONE);
                                        loadingStatusText.setText("Server lambat merespons. Periksa koneksi internet Anda.");
                                        retryButton.setVisibility(View.VISIBLE);
                                    } else {
                                        uiHandler.postDelayed(this, 300L);
                                    }
                                }
                            }
                    );
                } catch (Exception e) {
                    revealWebView();
                }
            }
        };

        uiHandler.postDelayed(poll, 250L);
    }

    private void revealWebView() {
        pageRevealed = true;
        if (loadingOverlay != null) {
            loadingOverlay.setVisibility(View.GONE);
        }
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        checkNotificationIntent(intent);
    }

    @Override
    public void onDestroy() {
        uiHandler.removeCallbacksAndMessages(null);
        super.onDestroy();
    }

    private void checkNotificationIntent(Intent intent) {
        if (intent != null && intent.getBooleanExtra("from_radar_notification", false)) {
            notificationStopPromptPending = true;
            intent.removeExtra("from_radar_notification");
        }
    }
}
