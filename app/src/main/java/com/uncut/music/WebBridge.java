package com.uncut.music;

import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;

public final class WebBridge {
    private static MainActivity activity;
    private static WebView webView;
    private static final Handler handler = new Handler(Looper.getMainLooper());

    private WebBridge() {
    }

    public static synchronized void attach(MainActivity owner, WebView view) {
        activity = owner;
        webView = view;
    }

    public static synchronized void detach(MainActivity owner) {
        if (activity == owner) {
            activity = null;
            webView = null;
        }
    }

    public static boolean dispatch(final String action, final long position) {
        final WebView view;
        synchronized (WebBridge.class) {
            view = webView;
        }
        if (view == null) return false;
        handler.post(new Runnable() {
            @Override
            public void run() {
                WebView target;
                synchronized (WebBridge.class) {
                    target = webView;
                }
                if (target == null) return;
                String js = script(action, position);
                if (js == null) return;
                try {
                    target.resumeTimers();
                    target.evaluateJavascript(js, null);
                } catch (Exception ignored) {
                }
            }
        });
        return true;
    }

    private static String script(String action, long position) {
        if (PlaybackService.ACTION_TOGGLE.equals(action)) return "window.UM && UM.player && UM.player.toggle()";
        if (PlaybackService.ACTION_PLAY.equals(action)) return "window.UM && UM.player && UM.player.play()";
        if (PlaybackService.ACTION_PAUSE.equals(action)) return "window.UM && UM.player && UM.player.pause()";
        if (PlaybackService.ACTION_NEXT.equals(action)) return "window.UM && UM.bus && UM.bus.emit('media:next')";
        if (PlaybackService.ACTION_PREV.equals(action)) return "window.UM && UM.bus && UM.bus.emit('media:prev')";
        if (PlaybackService.ACTION_LIKE.equals(action)) return "window.UM && UM.bus && UM.bus.emit('media:like')";
        if (PlaybackService.ACTION_DISLIKE.equals(action)) return "window.UM && UM.bus && UM.bus.emit('media:dislike')";
        if (PlaybackService.ACTION_REWIND.equals(action)) return "window.UM && UM.bus && UM.bus.emit('media:rewind')";
        if (PlaybackService.ACTION_SEEK.equals(action)) return "window.UM && UM.bus && UM.bus.emit('media:seek',{position:" + position + "})";
        if (PlaybackService.ACTION_STOP.equals(action)) return "window.UM && UM.bus && UM.bus.emit('media:stop')";
        return null;
    }
}
