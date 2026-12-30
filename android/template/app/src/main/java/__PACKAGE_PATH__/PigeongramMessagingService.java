package __PACKAGE_ID__;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import org.json.JSONObject;

import java.util.Map;

/** Receives data-only FCM messages and displays their decrypted payload. */
public final class PigeongramMessagingService extends FirebaseMessagingService {
    private static final String CHANNEL_ID = "messages";

    @Override
    public void onNewToken(String token) {
        super.onNewToken(token);
        NativePushManager.onTokenRefresh(this, token);
    }

    @Override
    public void onMessageReceived(RemoteMessage message) {
        super.onMessageReceived(message);
        Map<String, String> data = message.getData();
        String envelope = data.get("payload");
        if (envelope == null || envelope.isEmpty()) {
            return;
        }
        if (!NativePushManager.isConfigured(this) || !NativePushStore.isEnabled(this)) {
            return;
        }
        JSONObject payload = NativePushManager.decryptPayload(this, envelope);
        if (payload == null) {
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return;
        }
        String title = payload.optString("title", getString(R.string.app_name));
        String body = payload.optString("body", "");
        long chatId = payload.optLong("chatId", 0L);
        showNotification(title, body, chatId);
    }

    private void showNotification(String title, String body, long chatId) {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) {
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID, getString(R.string.notification_channel_messages), NotificationManager.IMPORTANCE_HIGH);
            channel.setShowBadge(true);
            manager.createNotificationChannel(channel);
        }
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (chatId != 0L) {
            open.putExtra(MainActivity.EXTRA_OPEN_CHAT, Long.toString(chatId));
        }
        int id = chatId != 0L ? (int) (chatId ^ (chatId >>> 32)) : 1;
        // PendingIntent identity ignores extras, so each chat needs its own
        // request code or every notification would open the newest chat.
        PendingIntent content = PendingIntent.getActivity(
                this,
                id,
                open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_notification)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setAutoCancel(true)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setContentIntent(content);
        NotificationManagerCompat.from(this).notify(id, builder.build());
    }
}
