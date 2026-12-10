package com.uncut.music;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class PlaybackService extends Service {
    public static final String ACTION_START = "com.uncut.music.START";
    public static final String ACTION_UPDATE = "com.uncut.music.UPDATE";
    public static final String ACTION_STOP = "com.uncut.music.STOP";
    public static final String ACTION_TOGGLE = "com.uncut.music.TOGGLE";
    public static final String ACTION_PLAY = "com.uncut.music.PLAY";
    public static final String ACTION_PAUSE = "com.uncut.music.PAUSE";
    public static final String ACTION_NEXT = "com.uncut.music.NEXT";
    public static final String ACTION_PREV = "com.uncut.music.PREV";
    public static final String ACTION_LIKE = "com.uncut.music.LIKE";
    public static final String ACTION_DISLIKE = "com.uncut.music.DISLIKE";
    public static final String ACTION_REWIND = "com.uncut.music.REWIND";
    public static final String ACTION_SEEK = "com.uncut.music.SEEK";

    public static final String EXTRA_POSITION = "position";

    private static final String CHANNEL_ID = "uncut_playback";
    private static final int NOTIFICATION_ID = 42;
    private static final long REWIND_MS = 15000L;
    private static volatile boolean running = false;

    public static boolean isRunning() {
        return running;
    }

    private MediaSession mediaSession;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;
    private long lastPositionUpdateAt = 0L;
    private long lastAutoNextAt = 0L;
    private AudioManager audioManager;
    private AudioFocusRequest focusRequest;

    private String title = "UNCUT";
    private String artist = "";
    private String coverUrl = "";
    private long position = 0L;
    private long duration = 0L;
    private boolean playing = false;
    private boolean liked = false;
    private boolean disliked = false;
    private boolean foregroundStarted = false;

    private Bitmap coverBitmap;
    private String coverBitmapUrl = "";
    private String coverLoadingUrl = "";
    private String coverFailedUrl = "";
    private Bitmap placeholderBitmap;
    private String placeholderKey = "";
    private String metadataKey = "";

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService coverExecutor = Executors.newSingleThreadExecutor();

    private final Runnable autoNextWatchdog = new Runnable() {
        @Override
        public void run() {
            checkAutoNext();
            mainHandler.postDelayed(this, 2500);
        }
    };

    private final AudioManager.OnAudioFocusChangeListener focusListener = new AudioManager.OnAudioFocusChangeListener() {
        @Override
        public void onAudioFocusChange(int change) {
            if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
                sendAction(ACTION_PAUSE);
            }
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        running = true;
        audioManager = (AudioManager) getSystemService(AUDIO_SERVICE);
        createChannel();
        createMediaSession();
        mainHandler.postDelayed(autoNextWatchdog, 2500);
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) return;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, "Воспроизведение", NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("Фоновое воспроизведение UNCUT");
        channel.setShowBadge(false);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        manager.createNotificationChannel(channel);
    }

    private void createMediaSession() {
        mediaSession = new MediaSession(this, "UNCUT");
        mediaSession.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS);
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        mediaSession.setSessionActivity(PendingIntent.getActivity(this, 0, openIntent, pendingFlags()));
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                handleIntent(new Intent().setAction(ACTION_PLAY));
            }

            @Override
            public void onPause() {
                handleIntent(new Intent().setAction(ACTION_PAUSE));
            }

            @Override
            public void onSkipToNext() {
                handleIntent(new Intent().setAction(ACTION_NEXT));
            }

            @Override
            public void onSkipToPrevious() {
                handleIntent(new Intent().setAction(ACTION_PREV));
            }

            @Override
            public void onRewind() {
                handleIntent(new Intent().setAction(ACTION_REWIND));
            }

            @Override
            public void onSeekTo(long pos) {
                Intent intent = new Intent().setAction(ACTION_SEEK);
                intent.putExtra(EXTRA_POSITION, pos);
                handleIntent(intent);
            }

            @Override
            public void onCustomAction(String action, android.os.Bundle extras) {
                if (action != null) handleIntent(new Intent().setAction(action));
            }

            @Override
            public void onStop() {
                handleIntent(new Intent().setAction(ACTION_PAUSE));
                stopPlayback();
            }
        });
        mediaSession.setActive(true);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        handleIntent(intent);
        return START_NOT_STICKY;
    }

    private void handleIntent(Intent intent) {
        String action = intent == null ? null : intent.getAction();
        if (action == null) return;

        if (ACTION_TOGGLE.equals(action)) {
            playing = !playing;
            if (!playing) {
                abandonFocus();
                releaseWakeLock();
            } else {
                lastPositionUpdateAt = SystemClock.elapsedRealtime();
                requestFocus();
                acquireWakeLock();
            }
            sendAction(ACTION_TOGGLE);
            updateUi();
            return;
        }

        if (ACTION_PLAY.equals(action)) {
            playing = true;
            lastPositionUpdateAt = SystemClock.elapsedRealtime();
            requestFocus();
            acquireWakeLock();
            sendAction(ACTION_PLAY);
            updateUi();
            return;
        }

        if (ACTION_PAUSE.equals(action)) {
            playing = false;
            abandonFocus();
            releaseWakeLock();
            sendAction(ACTION_PAUSE);
            updateUi();
            return;
        }

        if (ACTION_NEXT.equals(action)) {
            if (playing) {
                lastPositionUpdateAt = SystemClock.elapsedRealtime();
                requestFocus();
                acquireWakeLock();
            }
            sendAction(ACTION_NEXT);
            return;
        }

        if (ACTION_PREV.equals(action)) {
            if (playing) {
                lastPositionUpdateAt = SystemClock.elapsedRealtime();
                requestFocus();
                acquireWakeLock();
            }
            sendAction(ACTION_PREV);
            return;
        }

        if (ACTION_LIKE.equals(action)) {
            liked = !liked;
            if (liked) disliked = false;
            sendAction(ACTION_LIKE);
            updateUi();
            return;
        }

        if (ACTION_DISLIKE.equals(action)) {
            disliked = !disliked;
            if (disliked) liked = false;
            sendAction(ACTION_DISLIKE);
            updateUi();
            return;
        }

        if (ACTION_REWIND.equals(action)) {
            position = Math.max(0L, position - REWIND_MS);
            sendAction(ACTION_REWIND);
            updateUi();
            return;
        }

        if (ACTION_SEEK.equals(action)) {
            position = Math.max(0L, intent.getLongExtra(EXTRA_POSITION, position));
            if (duration > 0) position = Math.min(position, duration);
            sendAction(ACTION_SEEK, position);
            updateUi();
            return;
        }

        if (ACTION_STOP.equals(action)) {
            stopPlayback();
            return;
        }

        if (ACTION_START.equals(action) || ACTION_UPDATE.equals(action)) {
            String nextTitle = intent.getStringExtra("title");
            String nextArtist = intent.getStringExtra("artist");
            String nextCover = intent.getStringExtra("cover");
            if (nextTitle != null) title = nextTitle;
            if (nextArtist != null) artist = nextArtist;
            if (nextCover != null && !nextCover.equals(coverUrl)) {
                coverUrl = nextCover;
                coverBitmap = null;
                coverBitmapUrl = "";
                coverLoadingUrl = "";
                coverFailedUrl = "";
            } else if (nextCover != null) {
                coverUrl = nextCover;
            }
            position = Math.max(0L, intent.getLongExtra("position", position));
            duration = Math.max(0L, intent.getLongExtra("duration", duration));
            if (duration > 0) position = Math.min(position, duration);
            liked = intent.getBooleanExtra("liked", liked);
            disliked = intent.getBooleanExtra("disliked", disliked);
            playing = intent.getBooleanExtra("playing", ACTION_START.equals(action));
            lastPositionUpdateAt = SystemClock.elapsedRealtime();
            if (position < 5000L) lastAutoNextAt = 0L;
            if (playing) {
                if (!foregroundStarted) startForegroundCompat();
                requestFocus();
                acquireWakeLock();
            } else {
                abandonFocus();
                releaseWakeLock();
                if (!foregroundStarted) {
                    stopSelf();
                    return;
                }
            }
            loadCover(coverUrl);
            updateUi();
        }
    }

    private void sendAction(String action) {
        sendAction(action, 0L);
    }

    private void sendAction(String action, long position) {
        if (WebBridge.dispatch(action, position)) return;
        Intent intent = new Intent(action).setPackage(getPackageName());
        if (ACTION_SEEK.equals(action)) intent.putExtra(EXTRA_POSITION, position);
        sendBroadcast(intent);
    }

    private void startForegroundCompat() {
        Notification notification = buildNotification();
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
        foregroundStarted = true;
    }

    private void updateUi() {
        if (mediaSession != null) updateMediaSession();
        if (foregroundStarted) {
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) manager.notify(NOTIFICATION_ID, buildNotification());
        }
    }

    private Notification buildNotification() {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(this, 0, openIntent, pendingFlags());

        Notification.Builder builder;
        if (Build.VERSION.SDK_INT >= 26) {
            builder = new Notification.Builder(this, CHANNEL_ID);
        } else {
            builder = new Notification.Builder(this);
        }

        long shownDuration = duration > 0 ? duration : 0L;
        int progress = shownDuration > 0 ? (int) Math.min(1000L, position * 1000L / shownDuration) : 0;

        builder.setSmallIcon(R.drawable.ic_stat_uncut)
                .setContentTitle(title == null || title.isEmpty() ? "UNCUT" : title)
                .setContentText(artist == null ? "" : artist)
                .setContentIntent(contentIntent)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setCategory(Notification.CATEGORY_TRANSPORT)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setColor(Color.parseColor("#FF5A5F"))
                .addAction(action(R.drawable.ic_notif_like, liked ? "Убрать лайк" : "Лайк", ACTION_LIKE, 2))
                .addAction(action(R.drawable.ic_notif_dislike, disliked ? "Убрать дизлайк" : "Дизлайк", ACTION_DISLIKE, 3))
                .addAction(action(R.drawable.ic_notif_rewind, "−15 секунд", ACTION_REWIND, 4))
                .addAction(action(playing ? R.drawable.ic_notif_pause : R.drawable.ic_notif_play, playing ? "Пауза" : "Играть", ACTION_TOGGLE, 1))
                .addAction(action(R.drawable.ic_notif_next, "Следующий", ACTION_NEXT, 5));

        if (shownDuration > 0) {
            builder.setProgress(1000, progress, false);
            builder.setSubText(formatTime(position) + " / " + formatTime(shownDuration));
        }

        Bitmap art = coverBitmap != null ? coverBitmap : placeholderCover();
        if (art != null) builder.setLargeIcon(art);

        Notification.MediaStyle style = new Notification.MediaStyle()
                .setMediaSession(mediaSession == null ? null : mediaSession.getSessionToken())
                .setShowActionsInCompactView(2, 3, 4);
        builder.setStyle(style);

        if (shownDuration > 0) {
            builder.setProgress(1000, progress, false);
        }

        return builder.build();
    }

    private Notification.Action action(int icon, String title, String action, int requestCode) {
        Intent intent = new Intent(this, PlaybackService.class);
        intent.setAction(action);
        PendingIntent pending = PendingIntent.getService(this, requestCode, intent, pendingFlags());
        return new Notification.Action.Builder(icon, title, pending).build();
    }

    private void updateMediaSession() {
        if (mediaSession == null) return;

        String nextMetadataKey = title + "|" + artist + "|" + duration + "|" + (coverBitmap == null ? 0 : System.identityHashCode(coverBitmap));
        if (!nextMetadataKey.equals(metadataKey)) {
            MediaMetadata.Builder meta = new MediaMetadata.Builder()
                    .putString(MediaMetadata.METADATA_KEY_TITLE, title == null || title.isEmpty() ? "UNCUT" : title)
                    .putString(MediaMetadata.METADATA_KEY_ARTIST, artist == null ? "" : artist)
                    .putLong(MediaMetadata.METADATA_KEY_DURATION, duration);
            Bitmap art = coverBitmap != null ? coverBitmap : placeholderCover();
            if (art != null) meta.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, art);
            mediaSession.setMetadata(meta.build());
            metadataKey = nextMetadataKey;
        }

        PlaybackState.Builder state = new PlaybackState.Builder()
                .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE |
                        PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SKIP_TO_NEXT |
                        PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_SEEK_TO |
                        PlaybackState.ACTION_REWIND | PlaybackState.ACTION_STOP)
                .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                        position, playing ? 1f : 0f);
        state.addCustomAction(new PlaybackState.CustomAction.Builder(
                ACTION_LIKE, liked ? "Убрать лайк" : "Лайк",
                liked ? R.drawable.ic_notif_liked : R.drawable.ic_notif_like).build());
        state.addCustomAction(new PlaybackState.CustomAction.Builder(
                ACTION_DISLIKE, disliked ? "Убрать дизлайк" : "Дизлайк",
                disliked ? R.drawable.ic_notif_disliked : R.drawable.ic_notif_dislike).build());
        state.addCustomAction(new PlaybackState.CustomAction.Builder(
                ACTION_REWIND, "−15 секунд", R.drawable.ic_notif_rewind).build());
        mediaSession.setPlaybackState(state.build());
    }

    private void loadCover(String url) {
        if (url == null) url = "";
        if (url.startsWith("data:") || url.startsWith("blob:")) return;
        if (url.equals(coverBitmapUrl) && coverBitmap != null) return;
        if (url.isEmpty()) {
            coverBitmap = null;
            coverBitmapUrl = "";
            coverLoadingUrl = "";
            coverFailedUrl = "";
            return;
        }
        if (url.equals(coverFailedUrl) || url.equals(coverLoadingUrl)) return;
        coverLoadingUrl = url;
        final String target = url;
        coverExecutor.execute(new Runnable() {
            @Override
            public void run() {
                final Bitmap bitmap = decodeCover(target);
                mainHandler.post(new Runnable() {
                    @Override
                    public void run() {
                        if (!target.equals(coverUrl)) return;
                        coverLoadingUrl = "";
                        if (bitmap == null) {
                            coverFailedUrl = target;
                            return;
                        }
                        coverBitmap = bitmap;
                        coverBitmapUrl = target;
                        updateUi();
                    }
                });
            }
        });
    }

    private Bitmap decodeCover(String url) {
        try {
            byte[] data = readCoverBytes(url);
            if (data == null || data.length == 0) return null;
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(data, 0, data.length, bounds);
            int sample = 1;
            int max = Math.max(bounds.outWidth, bounds.outHeight);
            while (max / sample > 512) sample *= 2;
            BitmapFactory.Options options = new BitmapFactory.Options();
            options.inSampleSize = sample;
            return BitmapFactory.decodeByteArray(data, 0, data.length, options);
        } catch (Exception err) {
            return null;
        }
    }

    private byte[] readCoverBytes(String url) throws Exception {
        String source = url == null ? "" : url.trim();
        if (source.startsWith("/")) source = "https://uncutmusic.vercel.app" + source;
        else if (source.startsWith("//")) source = "https:" + source;
        if (source.startsWith("data:") || source.startsWith("blob:")) return null;
        url = source;
        InputStream input = null;
        HttpURLConnection connection = null;
        try {
            if (url.startsWith("https://appassets.androidplatform.net/assets/")) {
                String asset = url.substring("https://appassets.androidplatform.net/assets/".length());
                input = getAssets().open(asset);
            } else {
                connection = (HttpURLConnection) new URL(url).openConnection();
                connection.setConnectTimeout(8000);
                connection.setReadTimeout(8000);
                connection.setInstanceFollowRedirects(true);
                connection.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android)");
                int code = connection.getResponseCode();
                if (code < 200 || code >= 300) return null;
                input = connection.getInputStream();
            }
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int read;
            int total = 0;
            while ((read = input.read(buffer)) != -1) {
                total += read;
                if (total > 8 * 1024 * 1024) break;
                output.write(buffer, 0, read);
            }
            return output.toByteArray();
        } finally {
            if (input != null) {
                try { input.close(); } catch (Exception ignored) {}
            }
            if (connection != null) connection.disconnect();
        }
    }

    private Bitmap placeholderCover() {
        String key = (title == null ? "" : title) + "|" + (artist == null ? "" : artist);
        if (placeholderBitmap != null && key.equals(placeholderKey)) return placeholderBitmap;
        try {
            int[] colors = {0xFF1E88E5, 0xFFE53935, 0xFF8E24AA, 0xFF00897B, 0xFFF4511E, 0xFF3949AB};
            int color = colors[(key.hashCode() & 0x7fffffff) % colors.length];
            Bitmap bitmap = Bitmap.createBitmap(256, 256, Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(bitmap);
            canvas.drawColor(color);
            Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
            paint.setColor(Color.WHITE);
            paint.setTextSize(120f);
            paint.setTextAlign(Paint.Align.CENTER);
            paint.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
            String letter = title == null || title.isEmpty() ? "U" : title.substring(0, 1).toUpperCase();
            canvas.drawText(letter, 128f, 128f - (paint.descent() + paint.ascent()) / 2f, paint);
            placeholderBitmap = bitmap;
            placeholderKey = key;
            return bitmap;
        } catch (Exception err) {
            return null;
        }
    }

    private String formatTime(long ms) {
        long total = Math.max(0L, ms / 1000L);
        long minutes = total / 60L;
        long seconds = total % 60L;
        return minutes + ":" + (seconds < 10 ? "0" : "") + seconds;
    }

    private int pendingFlags() {
        return PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
    }

    private void requestFocus() {
        if (audioManager == null) return;
        if (Build.VERSION.SDK_INT >= 26) {
            if (focusRequest == null) {
                focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                        .setAudioAttributes(new AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_MEDIA)
                                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                                .build())
                        .setOnAudioFocusChangeListener(focusListener)
                        .build();
            }
            audioManager.requestAudioFocus(focusRequest);
        } else {
            audioManager.requestAudioFocus(focusListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN);
        }
    }

    private void abandonFocus() {
        if (audioManager == null) return;
        if (Build.VERSION.SDK_INT >= 26 && focusRequest != null) {
            audioManager.abandonAudioFocusRequest(focusRequest);
        } else {
            audioManager.abandonAudioFocus(focusListener);
        }
    }

    private void acquireWakeLock() {
        if (wakeLock == null) {
            PowerManager manager = (PowerManager) getSystemService(POWER_SERVICE);
            if (manager != null) {
                wakeLock = manager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "UNCUT:playback");
                wakeLock.setReferenceCounted(false);
            }
        }
        if (wakeLock != null && !wakeLock.isHeld()) {
            wakeLock.acquire(6 * 60 * 60 * 1000L);
        }
        if (wifiLock == null) {
            WifiManager wifi = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
            if (wifi != null) {
                wifiLock = wifi.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "UNCUT:wifi");
                wifiLock.setReferenceCounted(false);
            }
        }
        if (wifiLock != null && !wifiLock.isHeld()) {
            wifiLock.acquire();
        }
    }

    private void releaseWakeLock() {
        if (wakeLock != null && wakeLock.isHeld()) {
            wakeLock.release();
        }
        wakeLock = null;
        if (wifiLock != null && wifiLock.isHeld()) {
            wifiLock.release();
        }
        wifiLock = null;
    }

    private void checkAutoNext() {
        if (!playing || duration < 15000L) return;
        long now = SystemClock.elapsedRealtime();
        if (now - lastPositionUpdateAt < 5000L) return;
        if (position < duration - 3000L) return;
        if (now - lastAutoNextAt < 15000L) return;
        lastAutoNextAt = now;
        sendAction(ACTION_NEXT);
    }

    private void stopPlayback() {
        playing = false;
        foregroundStarted = false;
        abandonFocus();
        if (mediaSession != null) {
            mediaSession.setPlaybackState(new PlaybackState.Builder()
                    .setState(PlaybackState.STATE_STOPPED, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 0f)
                    .build());
            mediaSession.setActive(false);
        }
        releaseWakeLock();
        if (Build.VERSION.SDK_INT >= 24) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) manager.cancel(NOTIFICATION_ID);
        stopSelf();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // Keep playback and the notification alive when the task is swiped away.
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        running = false;
        mainHandler.removeCallbacks(autoNextWatchdog);
        mainHandler.removeCallbacksAndMessages(null);
        coverExecutor.shutdownNow();
        if (mediaSession != null) {
            mediaSession.release();
            mediaSession = null;
        }
        releaseWakeLock();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
