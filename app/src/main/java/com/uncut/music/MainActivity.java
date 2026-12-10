package com.uncut.music;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Display;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.view.WindowInsets;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.ValueCallback;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.io.ByteArrayInputStream;
import java.io.InputStream;

public class MainActivity extends Activity {
    private static final String START_URL = "https://appassets.androidplatform.net/assets/www/index.html?app=231";
    private WebView webView;

    private final BroadcastReceiver mediaReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null || webView == null) return;
            String action = intent.getAction();
            String js = null;
            if (PlaybackService.ACTION_TOGGLE.equals(action)) {
                js = "window.UM && UM.player && UM.player.toggle()";
            } else if (PlaybackService.ACTION_PLAY.equals(action)) {
                js = "window.UM && UM.player && UM.player.play()";
            } else if (PlaybackService.ACTION_PAUSE.equals(action)) {
                js = "window.UM && UM.player && UM.player.pause()";
            } else if (PlaybackService.ACTION_NEXT.equals(action)) {
                js = "window.UM && UM.bus && UM.bus.emit('media:next')";
            } else if (PlaybackService.ACTION_PREV.equals(action)) {
                js = "window.UM && UM.bus && UM.bus.emit('media:prev')";
            } else if (PlaybackService.ACTION_LIKE.equals(action)) {
                js = "window.UM && UM.bus && UM.bus.emit('media:like')";
            } else if (PlaybackService.ACTION_DISLIKE.equals(action)) {
                js = "window.UM && UM.bus && UM.bus.emit('media:dislike')";
            } else if (PlaybackService.ACTION_REWIND.equals(action)) {
                js = "window.UM && UM.bus && UM.bus.emit('media:rewind')";
            } else if (PlaybackService.ACTION_SEEK.equals(action)) {
                long position = intent.getLongExtra(PlaybackService.EXTRA_POSITION, 0L);
                js = "window.UM && UM.bus && UM.bus.emit('media:seek',{position:" + position + "})";
            } else if (PlaybackService.ACTION_STOP.equals(action)) {
                js = "window.UM && UM.bus && UM.bus.emit('media:stop')";
            }
            if (js != null) {
                webView.resumeTimers();
                webView.evaluateJavascript(js, null);
            }
        }
    };

    private void applyHighRefresh(Window window) {
        if (Build.VERSION.SDK_INT < 23) return;
        try {
            Display display = window.getWindowManager().getDefaultDisplay();
            Display.Mode best = display.getMode();
            for (Display.Mode mode : display.getSupportedModes()) {
                boolean faster = mode.getRefreshRate() > best.getRefreshRate() + 0.5f;
                boolean sameButBigger = Math.abs(mode.getRefreshRate() - best.getRefreshRate()) < 0.5f
                        && mode.getPhysicalWidth() >= best.getPhysicalWidth();
                if (faster || sameButBigger) best = mode;
            }
            WindowManager.LayoutParams attrs = window.getAttributes();
            attrs.preferredDisplayModeId = best.getModeId();
            attrs.preferredRefreshRate = best.getRefreshRate();
            window.setAttributes(attrs);
        } catch (Exception ignored) {
            /* устройство не отдало режимы */
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false);
        } else {
            window.getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE |
                            View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN |
                            View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
        applyHighRefresh(window);
        if (Build.VERSION.SDK_INT >= 29) {
            window.setNavigationBarContrastEnforced(false);
        }

        if (Build.VERSION.SDK_INT >= 33 &&
                checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 10);
        }

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#0b0b0c"));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#0b0b0c"));
        webView.setFitsSystemWindows(false);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        if (Build.VERSION.SDK_INT >= 26) {
            webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        }

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setLoadWithOverviewMode(false);
        settings.setUseWideViewPort(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setTextZoom(100);
        settings.setOffscreenPreRaster(true);

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                if (Build.VERSION.SDK_INT >= 21) {
                    request.grant(request.getResources());
                }
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && "appassets.androidplatform.net".equals(uri.getHost())) {
                    String path = uri.getPath();
                    if (path != null && path.startsWith("/assets/")) {
                        String asset = path.substring("/assets/".length());
                        try {
                            InputStream input = MainActivity.this.getAssets().open(asset);
                            String mime = "application/octet-stream";
                            if (asset.endsWith(".bmp")) mime = "image/bmp";
                            else if (asset.endsWith(".mp3")) mime = "audio/mpeg";
                            else if (asset.endsWith(".json")) mime = "application/json";
                            else if (asset.endsWith(".jpg") || asset.endsWith(".jpeg")) mime = "image/jpeg";
                            else if (asset.endsWith(".png")) mime = "image/png";
                            else if (asset.endsWith(".css")) mime = "text/css";
                            else if (asset.endsWith(".js")) mime = "application/javascript";
                            else if (asset.endsWith(".html")) mime = "text/html";
                            else if (asset.endsWith(".svg")) mime = "image/svg+xml";
                            else if (asset.endsWith(".woff2")) mime = "font/woff2";
                            return new WebResourceResponse(mime, null, input);
                        } catch (Exception err) {
                            return new WebResourceResponse(
                                    "text/plain", "UTF-8", 404, "Not Found",
                                    null, new ByteArrayInputStream(new byte[0]));
                        }
                    }
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                view.evaluateJavascript("document.documentElement.classList.add('uncut-android')", null);
                super.onPageFinished(view, url);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String host = uri.getHost();
                if (host == null) return false;
                if (host.endsWith("uncutmusic.vercel.app") ||
                        host.endsWith("appassets.androidplatform.net") ||
                        host.endsWith("soundcloud.com") ||
                        host.endsWith("sndcdn.com") ||
                        host.endsWith("soundcloud.cloud")) {
                    return false;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception ignored) {
                }
                return true;
            }
        });

        webView.addJavascriptInterface(new WebAppInterface(this), "UncutAndroid");
        WebBridge.attach(this, webView);
        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);

        root.setFitsSystemWindows(false);
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override
            public WindowInsets onApplyWindowInsets(View view, WindowInsets insets) {
                int top;
                int bottom;
                if (Build.VERSION.SDK_INT >= 30) {
                    android.graphics.Insets bars = insets.getInsets(
                            WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                    top = bars.top;
                    bottom = bars.bottom;
                } else {
                    top = insets.getSystemWindowInsetTop();
                    bottom = insets.getSystemWindowInsetBottom();
                    if (Build.VERSION.SDK_INT >= 28 && insets.getDisplayCutout() != null) {
                        top = Math.max(top, insets.getDisplayCutout().getSafeInsetTop());
                    }
                }
                int statusId = getResources().getIdentifier("status_bar_height", "dimen", "android");
                if (statusId > 0) top = Math.max(top, getResources().getDimensionPixelSize(statusId));
                int navId = getResources().getIdentifier("navigation_bar_height", "dimen", "android");
                if (navId > 0) bottom = Math.max(bottom, getResources().getDimensionPixelSize(navId));
                top += dp(10);
                bottom += dp(4);
                FrameLayout.LayoutParams params = (FrameLayout.LayoutParams) webView.getLayoutParams();
                params.topMargin = top;
                params.bottomMargin = bottom;
                webView.setLayoutParams(params);
                webView.setPadding(0, 0, 0, 0);
                return insets;
            }
        });
        root.requestApplyInsets();

        IntentFilter filter = new IntentFilter();
        filter.addAction(PlaybackService.ACTION_TOGGLE);
        filter.addAction(PlaybackService.ACTION_PLAY);
        filter.addAction(PlaybackService.ACTION_PAUSE);
        filter.addAction(PlaybackService.ACTION_NEXT);
        filter.addAction(PlaybackService.ACTION_PREV);
        filter.addAction(PlaybackService.ACTION_LIKE);
        filter.addAction(PlaybackService.ACTION_DISLIKE);
        filter.addAction(PlaybackService.ACTION_REWIND);
        filter.addAction(PlaybackService.ACTION_SEEK);
        filter.addAction(PlaybackService.ACTION_STOP);
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(mediaReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(mediaReceiver, filter);
        }

        webView.loadUrl(START_URL);
    }

    @Override
    public void onBackPressed() {
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        webView.evaluateJavascript(
                "(function(){try{return window.UM && UM.handleBack ? String(UM.handleBack()) : 'exit';}catch(e){return 'exit';}})()",
                new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String value) {
                        if (value == null || value.indexOf("exit") != -1) {
                            exitApp();
                        }
                    }
                }
        );
    }

    private void exitApp() {
        super.onBackPressed();
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
            webView.resumeTimers();
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        // Не вызываем webView.onPause(): звук должен продолжаться в фоне.
        if (webView != null) webView.resumeTimers();
    }

    @Override
    protected void onDestroy() {
        try {
            unregisterReceiver(mediaReceiver);
        } catch (Exception ignored) {
        }
        WebBridge.detach(this);
        if (webView != null) {
            webView.loadUrl("about:blank");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
