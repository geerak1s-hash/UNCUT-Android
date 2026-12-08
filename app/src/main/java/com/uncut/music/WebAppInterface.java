package com.uncut.music;

import android.content.Intent;
import android.os.Build;
import android.webkit.JavascriptInterface;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;

public class WebAppInterface {
    private final MainActivity activity;

    WebAppInterface(MainActivity activity) {
        this.activity = activity;
    }

    @JavascriptInterface
    public void updatePlayback(String json) {
        try {
            JSONObject data = new JSONObject(json == null ? "{}" : json);
            boolean playing = data.optBoolean("playing", false);
            Intent intent = new Intent(activity, PlaybackService.class);
            intent.setAction(PlaybackService.ACTION_UPDATE);
            intent.putExtra("playing", playing);
            intent.putExtra("title", data.optString("title", ""));
            intent.putExtra("artist", data.optString("artist", ""));
            intent.putExtra("cover", data.optString("cover", ""));
            intent.putExtra("position", data.optLong("position", 0L));
            intent.putExtra("duration", data.optLong("duration", 0L));
            intent.putExtra("liked", data.optBoolean("liked", false));
            intent.putExtra("disliked", data.optBoolean("disliked", false));
            if (playing && !PlaybackService.isRunning()) {
                if (Build.VERSION.SDK_INT >= 26) {
                    activity.startForegroundService(intent);
                } else {
                    activity.startService(intent);
                }
            } else {
                activity.startService(intent);
            }
        } catch (Exception ignored) {
        }
    }

    @JavascriptInterface
    public void setPlaying(boolean playing, String title, String artist) {
        try {
            JSONObject data = new JSONObject();
            data.put("playing", playing);
            data.put("title", title == null ? "" : title);
            data.put("artist", artist == null ? "" : artist);
            updatePlayback(data.toString());
        } catch (Exception ignored) {
        }
    }

    @JavascriptInterface
    public void stopPlayback() {
        Intent intent = new Intent(activity, PlaybackService.class);
        intent.setAction(PlaybackService.ACTION_STOP);
        activity.startService(intent);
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
