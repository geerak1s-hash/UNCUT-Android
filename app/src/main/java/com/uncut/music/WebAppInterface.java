package com.uncut.music;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.media.AudioManager;
import android.os.Build;
import android.webkit.JavascriptInterface;

import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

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
    public void openTelegram() {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse("https://t.me/uncutMuss_bot?start=profile"));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(intent);
        } catch (Exception ignored) {
        }
    }

    @JavascriptInterface
    public String readClipboard() {
        try {
            ClipboardManager manager = (ClipboardManager) activity.getSystemService(Context.CLIPBOARD_SERVICE);
            if (manager == null || !manager.hasPrimaryClip()) return "";
            ClipData clip = manager.getPrimaryClip();
            if (clip == null || clip.getItemCount() == 0) return "";
            CharSequence text = clip.getItemAt(0).coerceToText(activity);
            return text == null ? "" : text.toString();
        } catch (Exception err) {
            return "";
        }
    }

    @JavascriptInterface
    public String fetchApi(String path, String method, String body) {
        HttpURLConnection connection = null;
        try {
            String target = path.startsWith("/") ? path : "/" + path;
            URL url = new URL("https://uncutmusic.vercel.app" + target);
            connection = (HttpURLConnection) url.openConnection();
            connection.setRequestMethod(method == null || method.isEmpty() ? "GET" : method);
            connection.setConnectTimeout(8000);
            connection.setReadTimeout(15000);
            connection.setRequestProperty("Accept", "application/json");
            if (body != null && !body.isEmpty()) {
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json");
                OutputStream out = connection.getOutputStream();
                out.write(body.getBytes("UTF-8"));
                out.close();
            }
            int code = connection.getResponseCode();
            InputStream in = code >= 200 && code < 300 ? connection.getInputStream() : connection.getErrorStream();
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            if (in != null) {
                byte[] buffer = new byte[8192];
                int read;
                while ((read = in.read(buffer)) != -1) output.write(buffer, 0, read);
                in.close();
            }
            return output.toString("UTF-8");
        } catch (Exception err) {
            return "{\"ok\":false,\"error\":\"native_fetch\"}";
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    @JavascriptInterface
    public String getSystemVolumes() {
        try {
            AudioManager audio = (AudioManager) activity.getSystemService(Context.AUDIO_SERVICE);
            if (audio == null) return "{}";
            JSONObject out = new JSONObject();
            out.put("music", volumeJson(audio, AudioManager.STREAM_MUSIC));
            out.put("notification", volumeJson(audio, AudioManager.STREAM_NOTIFICATION));
            out.put("alarm", volumeJson(audio, AudioManager.STREAM_ALARM));
            return out.toString();
        } catch (Exception err) {
            return "{}";
        }
    }

    private JSONObject volumeJson(AudioManager audio, int stream) {
        JSONObject item = new JSONObject();
        try {
            int max = audio.getStreamMaxVolume(stream);
            int current = audio.getStreamVolume(stream);
            int percent = max > 0 ? Math.round(current * 100f / max) : 0;
            item.put("max", max);
            item.put("current", current);
            item.put("percent", percent);
        } catch (Exception ignored) {
        }
        return item;
    }

    @JavascriptInterface
    public String setSystemVolume(String channel, int percent) {
        try {
            AudioManager audio = (AudioManager) activity.getSystemService(Context.AUDIO_SERVICE);
            if (audio != null) {
                int stream = AudioManager.STREAM_MUSIC;
                if ("notification".equals(channel)) stream = AudioManager.STREAM_NOTIFICATION;
                else if ("alarm".equals(channel)) stream = AudioManager.STREAM_ALARM;
                int max = audio.getStreamMaxVolume(stream);
                int value = Math.round(max * Math.max(0, Math.min(100, percent)) / 100f);
                audio.setStreamVolume(stream, value, 0);
            }
        } catch (Exception ignored) {
        }
        return getSystemVolumes();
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
