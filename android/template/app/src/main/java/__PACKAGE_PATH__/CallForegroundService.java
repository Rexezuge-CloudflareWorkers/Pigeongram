package __PACKAGE_ID__;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

/**
Keeps an active call alive while the WebView activity is backgrounded, with
one ongoing notification whose End Call action reaches the page through the
shell bridge.
*/
public final class CallForegroundService extends Service {
    private static final String CHANNEL_ID = "calls";
    private static final int NOTIFICATION_ID = 42;
    private static final String EXTRA_TITLE = "title";
    private static final String EXTRA_MUTED = "muted";
    private static final String ACTION_START = "__PACKAGE_ID__.action.CALL_START";

    private String callTitle = "";
    private boolean muted;

    static void start(Context context, String title, boolean muted) {
        Intent intent = new Intent(context, CallForegroundService.class);
        intent.setAction(ACTION_START);
        intent.putExtra(EXTRA_TITLE, title == null ? "" : title);
        intent.putExtra(EXTRA_MUTED, muted);
        ContextCompat.startForegroundService(context, intent);
    }

    static void stop(Context context) {
        context.stopService(new Intent(context, CallForegroundService.class));
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || !ACTION_START.equals(intent.getAction())) {
            stopSelf();
            return START_NOT_STICKY;
        }
        callTitle = intent.getStringExtra(EXTRA_TITLE);
        if (callTitle == null) {
            callTitle = "";
        }
        muted = intent.getBooleanExtra(EXTRA_MUTED, false);
        showOngoing();
        return START_NOT_STICKY;
    }

    private void showOngoing() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel =
                    new NotificationChannel(CHANNEL_ID, getString(R.string.call_channel), NotificationManager.IMPORTANCE_LOW);
            channel.setSound(null, null);
            channel.enableVibration(false);
            channel.setShowBadge(false);
            manager.createNotificationChannel(channel);
        }
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent content = PendingIntent.getActivity(
                this,
                101,
                open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Intent end = new Intent(this, CallActionReceiver.class)
                .setAction(CallActionReceiver.ACTION_END_CALL);
        PendingIntent endAction = PendingIntent.getBroadcast(
                this,
                102,
                end,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        String detail = callTitle.isEmpty() ? getString(R.string.call_active) : getString(R.string.call_with, callTitle);
        if (muted) {
            detail = detail + " · " + getString(R.string.call_muted);
        }
        Notification notification = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_notification)
                .setContentTitle(getString(R.string.call_ongoing))
                .setContentText(detail)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setContentIntent(content)
                .addAction(R.drawable.ic_notification, getString(R.string.call_end), endAction)
                .build();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (RuntimeException refused) {
            // Android 14+ can refuse a microphone-type start if RECORD_AUDIO
            // was revoked mid-call; the WebRTC call stays in the page.
            stopSelf();
        }
    }

    @Override
    public void onDestroy() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
