package com.uncut.music;

import android.content.Intent;
import android.os.Build;
import android.webkit.JavascriptInterface;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;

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

    @JavascriptInterface
    public String offlineTracks() {
        try {
            InputStream input = activity.getAssets().open("offline/index.json");
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int read;
            while ((read = input.read(buffer)) != -1) {
                output.write(buffer, 0, read);
            }
            input.close();
            return output.toString("UTF-8");
        } catch (Exception err) {
            return "[]";
        }
    }

    @JavascriptInterface
    public String texture(String name) {
        try {
            String file = "textures/" + name + ".bmp";
            InputStream input = activity.getAssets().open(file);
            input.close();
            return "https://appassets.androidplatform.net/assets/" + file;
        } catch (Exception err) {
            return "";
        }
    }
}
