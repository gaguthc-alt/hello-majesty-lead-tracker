package id.hellomajesty.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

public class HelloMajestyMessagingService extends FirebaseMessagingService {
    public static final String CHANNEL_ID = "hello_majesty_alerts_v2";

    @Override public void onMessageReceived(RemoteMessage message) {
        String title = message.getNotification() != null && message.getNotification().getTitle() != null
            ? message.getNotification().getTitle() : message.getData().getOrDefault("title", "Hello Majesty");
        String body = message.getNotification() != null && message.getNotification().getBody() != null
            ? message.getNotification().getBody() : message.getData().getOrDefault("body", "Ada pemberitahuan baru");
        createNotificationChannel(this);
        Intent intent = new Intent(this, MainActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        String targetUrl = message.getData().getOrDefault("url",
            "https://app.hello-majesty.com/");
        intent.putExtra("hm_notification_url", targetUrl);
        PendingIntent pendingIntent = PendingIntent.getActivity(this, 0, intent,
            PendingIntent.FLAG_ONE_SHOT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder notification = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title).setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setAutoCancel(true).setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)).setContentIntent(pendingIntent);
        NotificationManagerCompat.from(this).notify((int) (System.currentTimeMillis() & 0x7fffffff), notification.build());
    }

    @Override public void onNewToken(String token) {
        // Persist the rotated FCM token. MainActivity re-reads Firebase's current
        // token on launch/resume and re-registers it for the authenticated user.
        // Clear the local registration cache so the next authenticated session
        // cannot incorrectly treat the previous token as already registered.
        getSharedPreferences("hello_majesty_native", Context.MODE_PRIVATE)
            .edit()
            .putString("fcm_token", token)
            .remove("push_registered_user_id")
            .remove("push_registered_endpoint_hash")
            .apply();
        android.util.Log.i("HelloMajestyPush",
            "FCM token refreshed and saved; server registration will sync on next authenticated app session.");
    }

    public static void createNotificationChannel(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID,
                "Notifikasi Hello Majesty", NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription("Notifikasi lead dan aktivitas penting Hello Majesty");
            channel.enableVibration(true);
            channel.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION),
                new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).build());
            NotificationManager manager = context.getSystemService(NotificationManager.class);
            if (manager != null) manager.createNotificationChannel(channel);
        }
    }
}
