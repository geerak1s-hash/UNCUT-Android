package com.uncut.music;

import android.content.Intent;
import android.os.Build;
import android.webkit.JavascriptInterface;

public class WebAppInterface {
    private final MainActivity activity;

    WebAppInterface(MainActivity activity) {
        this.activity = activity;
    }

    @JavascriptInterface
    public void setPlaying(boolean playing, String title, String artist) {
        Intent intent = new Intent(activity, PlaybackService.class);
        intent.setAction(playing ? PlaybackService.ACTION_START : PlaybackService.ACTION_STOP);
        intent.putExtra("title", title == null ? "" : title);
        intent.putExtra("artist", artist == null ? "" : artist);
        if (playing) {
            if (Build.VERSION.SDK_INT >= 26) {
                activity.startForegroundService(intent);
            } else {
                activity.startService(intent);
            }
        } else {
            activity.startService(intent);
        }
    }
}
