package id.hellomajesty.app;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.app.AlertDialog;
import android.provider.Settings;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.Toast;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.JavascriptInterface;
import android.util.Log;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import org.json.JSONObject;
import androidx.core.view.WindowCompat;
import androidx.core.content.FileProvider;
import androidx.core.app.NotificationCompat;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import org.json.JSONArray;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import com.google.firebase.messaging.FirebaseMessaging;

public class MainActivity extends Activity {
    private WebView webView;
    private volatile boolean pushResultToastShown = false;
    private ValueCallback<Uri[]> uploadCallback;
    private static final int FILE_CHOOSER_REQUEST = 4102;
    private static final int NOTIFICATION_PERMISSION_REQUEST = 4103;
    private static final String APP_URL = "https://app.hello-majesty.com/";

    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS
                | android.view.WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        getWindow().setStatusBarColor(android.graphics.Color.rgb(5, 16, 32));
        getWindow().setNavigationBarColor(android.graphics.Color.rgb(5, 16, 32));
        getWindow().getDecorView().setSystemUiVisibility(0);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        HelloMajestyMessagingService.createNotificationChannel(this);
        checkForAppUpdate();
        FirebaseMessaging.getInstance().getToken().addOnSuccessListener(token -> {
            getSharedPreferences("hello_majesty_native", MODE_PRIVATE).edit().putString("fcm_token", token).apply();
            // Token retrieval is asynchronous and may finish after WebView onPageFinished.
            // Retry registration as soon as both the native token and WebView are available.
            if (webView != null) registerNativePushToken(webView);
        });
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(android.graphics.Color.rgb(5, 16, 32));
        webView = new WebView(this);
        webView.addJavascriptInterface(new NativePushBridge(), "HelloMajestyNative");
        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
            androidx.core.graphics.Insets bars = insets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return insets;
        });
        ViewCompat.requestApplyInsets(root);
        setContentView(root);
        root.post(this::requestNotificationPermission);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        webView.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                registerNativePushToken(view);
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, android.webkit.WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme() == null ? "" : uri.getScheme();
                if ("https".equals(scheme) && "hello-majesty-lead-tracker.pages.dev".equalsIgnoreCase(uri.getHost())) {
                    String target = "https://app.hello-majesty.com" +
                        (uri.getEncodedPath() == null ? "/" : uri.getEncodedPath()) +
                        (uri.getEncodedQuery() == null ? "" : "?" + uri.getEncodedQuery());
                    view.loadUrl(target);
                    return true;
                }
                if ("https".equals(scheme) && uri.getHost() != null &&
                    (uri.getHost().equals("app.hello-majesty.com") ||
                     uri.getHost().equals("ksowzhhmzrumyciehuyv.supabase.co"))) return false;
                if ("http".equals(scheme) || "https".equals(scheme) ||
                    "whatsapp".equals(scheme) || "mailto".equals(scheme) ||
                    "tel".equals(scheme) || "intent".equals(scheme)) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); }
                    catch (ActivityNotFoundException ignored) {}
                    return true;
                }
                return false;
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (uploadCallback != null) uploadCallback.onReceiveValue(null);
                uploadCallback = callback;
                try {
                    // Explicit document picker avoids OEM WebView chooser issues with mixed media.
                    Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    picker.addCategory(Intent.CATEGORY_OPENABLE);
                    picker.setType("*/*");
                    picker.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/*", "video/*"});
                    picker.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    picker.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    try {
                        startActivityForResult(picker, FILE_CHOOSER_REQUEST);
                    } catch (ActivityNotFoundException noDocumentPicker) {
                        Log.w("HelloMajestyUpload", "Document picker unavailable; falling back to content picker.", noDocumentPicker);
                        Intent fallback = new Intent(Intent.ACTION_GET_CONTENT);
                        fallback.addCategory(Intent.CATEGORY_OPENABLE);
                        fallback.setType("*/*");
                        fallback.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/*", "video/*"});
                        fallback.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                        startActivityForResult(fallback, FILE_CHOOSER_REQUEST);
                    }
                    return true;
                } catch (ActivityNotFoundException | SecurityException error) {
                    Log.e("HelloMajestyUpload", "No Android media picker could be opened.", error);
                    if (uploadCallback != null) uploadCallback.onReceiveValue(null);
                    uploadCallback = null;
                    Toast.makeText(MainActivity.this, "Galeri/file picker tidak dapat dibuka. Periksa aplikasi Foto atau File di perangkat.", Toast.LENGTH_LONG).show();
                    return true;
                }
            }
        });
        if (savedInstanceState == null) {
            webView.loadUrl(resolveNotificationUrl(getIntent()));
        } else {
            android.webkit.WebBackForwardList restored = webView.restoreState(savedInstanceState);
            String restoredUrl = webView.getUrl();
            Uri restoredUri = restoredUrl == null ? null : Uri.parse(restoredUrl);
            // Never revive a WebView state saved on the legacy Pages.dev host.
            if (restored == null || restoredUri == null ||
                !"app.hello-majesty.com".equalsIgnoreCase(restoredUri.getHost())) {
                webView.loadUrl(resolveNotificationUrl(getIntent()));
            }
        }
    }

    private String resolveNotificationUrl(Intent intent) {
        String target = intent == null ? null : intent.getStringExtra("hm_notification_url");
        if (target == null && intent != null) target = intent.getStringExtra("url");
        if (target != null) {
            try {
                Uri uri = Uri.parse(target);
                if ("https".equals(uri.getScheme()) && uri.getHost() != null) {
                    if (uri.getHost().equals("app.hello-majesty.com")) return target;
                    if (uri.getHost().equals("hello-majesty-lead-tracker.pages.dev")) {
                        return "https://app.hello-majesty.com" + (uri.getEncodedPath() == null ? "/" : uri.getEncodedPath())
                            + (uri.getEncodedQuery() == null ? "" : "?" + uri.getEncodedQuery());
                    }
                }
            } catch (Exception ignored) {}
        }
        return APP_URL;
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String target = resolveNotificationUrl(intent);
        if (webView != null) webView.loadUrl(target);
    }


    private void checkForAppUpdate() {
        new Thread(() -> {
            HttpURLConnection connection = null;
            try {
                URL url = new URL("https://ksowzhhmzrumyciehuyv.supabase.co/rest/v1/hm_app_releases?select=version_name,version_code,title,message,download_url,mandatory&platform=eq.android&active=eq.true&order=version_code.desc&limit=1");
                connection = (HttpURLConnection) url.openConnection();
                connection.setRequestMethod("GET");
                connection.setConnectTimeout(10000);
                connection.setReadTimeout(10000);
                connection.setRequestProperty("apikey", "sb_publishable_WfnEfH3-TOZS6wTKV9Ac_w_F58DiOTW");
                int status = connection.getResponseCode();
                if (status < 200 || status >= 300) return;
                StringBuilder body = new StringBuilder();
                try (InputStream in = connection.getInputStream(); java.io.BufferedReader reader = new java.io.BufferedReader(new java.io.InputStreamReader(in, StandardCharsets.UTF_8))) {
                    String line; while ((line = reader.readLine()) != null) body.append(line);
                }
                JSONArray releases = new JSONArray(body.toString());
                if (releases.length() == 0) return;
                JSONObject release = releases.getJSONObject(0);
                int latestCode = release.optInt("version_code", 0);
                int installedCode = getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
                if (latestCode <= installedCode) return;
                String version = release.optString("version_name", "terbaru");
                android.content.SharedPreferences prefs = getSharedPreferences("hello_majesty_updates", MODE_PRIVATE);
                if (prefs.getInt("last_notified_version_code", 0) >= latestCode) return;
                String title = release.optString("title", "Pembaruan Hello Majesty tersedia");
                String message = release.optString("message", "Versi " + version + " tersedia. Silakan perbarui aplikasi.");
                String downloadUrl = release.optString("download_url", "");
                if (downloadUrl.isEmpty() || downloadUrl.equals("null")) message += " Hubungi Management untuk tautan APK terbaru.";
                Intent open;
                Uri releaseUri = Uri.parse(downloadUrl);
                String releaseHost = releaseUri.getHost() == null ? "" : releaseUri.getHost().toLowerCase(Locale.US);
                String releasePath = releaseUri.getEncodedPath() == null ? "" : releaseUri.getEncodedPath();
                boolean trustedReleaseUrl = "https".equals(releaseUri.getScheme()) &&
                    (("app.hello-majesty.com".equals(releaseHost) &&
                      ("/download".equals(releasePath) || "/download/".equals(releasePath))) ||
                     ("github.com".equals(releaseHost) &&
                      releasePath.startsWith("/gaguthc-alt/hello-majesty-lead-tracker/releases/download/")) ||
                     "objects.githubusercontent.com".equals(releaseHost));
                if (trustedReleaseUrl) {
                    // Open the verified release asset outside the WebView so Android/browser
                    // can handle the APK download instead of routing back to the app homepage.
                    open = new Intent(Intent.ACTION_VIEW, releaseUri);
                } else {
                    open = new Intent(this, MainActivity.class);
                    open.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                    open.putExtra("hm_notification_url", APP_URL);
                }
                android.app.PendingIntent pending = android.app.PendingIntent.getActivity(this, latestCode, open,
                    android.app.PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? android.app.PendingIntent.FLAG_IMMUTABLE : 0));
                NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                String channelId = "hm_app_updates";
                if (Build.VERSION.SDK_INT >= 26 && manager.getNotificationChannel(channelId) == null) {
                    manager.createNotificationChannel(new NotificationChannel(channelId, "Pembaruan Aplikasi", NotificationManager.IMPORTANCE_DEFAULT));
                }
                NotificationCompat.Builder notification = new NotificationCompat.Builder(this, channelId)
                    .setSmallIcon(id.hellomajesty.app.R.drawable.ic_launcher)
                    .setContentTitle(title + " · v" + version)
                    .setContentText(message)
                    .setStyle(new NotificationCompat.BigTextStyle().bigText(message))
                    .setAutoCancel(true).setContentIntent(pending).setPriority(NotificationCompat.PRIORITY_DEFAULT);
                manager.notify(7300, notification.build());
                prefs.edit().putInt("last_notified_version_code", latestCode).apply();
            } catch (Exception error) {
                Log.w("HelloMajestyUpdate", "Pemeriksaan versi terbaru gagal", error);
            } finally { if (connection != null) connection.disconnect(); }
        }).start();
    }

    private void registerNativePushToken(WebView view) {
        String script = """
            (function() {
              if (window.__hmNativePushWatcherStarted) return;
              window.__hmNativePushWatcherStarted = true;
              let lastRegisteredKey = '';
              const checkSessionOnce = () => {
                try {
                  let session = null;
                  try {
                    const value = JSON.parse(localStorage.getItem('hm_auth_session') || 'null');
                    if (value && value.access_token && value.user && value.user.id) session = value;
                  } catch (e) {}
                  if (!session) {
                    lastRegisteredKey = '';
                    return;
                  }
                  const key = session.user.id + ':' + session.access_token;
                  if (key !== lastRegisteredKey &&
                      window.HelloMajestyNative &&
                      typeof window.HelloMajestyNative.registerPushSession === 'function') {
                    lastRegisteredKey = key;
                    window.HelloMajestyNative.registerPushSession(session.access_token, session.user.id);
                  }
                } catch (error) { console.log('Native push registration watcher error', error); }
              };
              checkSessionOnce();
              // Poll only for a newly authenticated/changed account. Never re-upsert
              // the same FCM subscription on a timer; it overloads the database.
              setInterval(checkSessionOnce, 3000);
            })();
            """;
        view.evaluateJavascript(script, null);
    }

    public final class NativePushBridge {
        @JavascriptInterface
        public void openWhatsAppMessage(String message) {
            final String text = message == null ? "" : message;
            runOnUiThread(() -> {
                Intent share = new Intent(Intent.ACTION_SEND);
                share.setType("text/plain");
                share.putExtra(Intent.EXTRA_TEXT, text);
                try {
                    share.setPackage("com.whatsapp");
                    startActivity(share);
                } catch (ActivityNotFoundException personalUnavailable) {
                    try {
                        share.setPackage("com.whatsapp.w4b");
                        startActivity(share);
                    } catch (ActivityNotFoundException businessUnavailable) {
                        share.setPackage(null);
                        try {
                            startActivity(Intent.createChooser(share, "Kirim pemberitahuan persetujuan via WhatsApp"));
                        } catch (ActivityNotFoundException noShareApp) {
                            Toast.makeText(MainActivity.this, "WhatsApp atau aplikasi berbagi pesan tidak ditemukan.", Toast.LENGTH_LONG).show();
                        }
                    }
                }
            });
        }

        @JavascriptInterface
        public void shareStockProduct(String productText, String photoUrlsJson) {
            new Thread(() -> {
                ArrayList<Uri> imageUris = new ArrayList<>();
                HttpURLConnection connection = null;
                try {
                    JSONArray urls = new JSONArray(photoUrlsJson == null ? "[]" : photoUrlsJson);
                    File dir = new File(getCacheDir(), "shared-stock");
                    if (!dir.exists() && !dir.mkdirs()) throw new Exception("Folder sementara tidak dapat dibuat.");
                    for (int i = 0; i < urls.length(); i++) {
                        String photoUrl = urls.getString(i);
                        if (!photoUrl.startsWith("https://ksowzhhmzrumyciehuyv.supabase.co/storage/")) {
                            throw new Exception("Alamat foto produk tidak valid.");
                        }
                        connection = (HttpURLConnection) new URL(photoUrl).openConnection();
                        connection.setConnectTimeout(20000);
                        connection.setReadTimeout(30000);
                        connection.setInstanceFollowRedirects(true);
                        connection.connect();
                        int status = connection.getResponseCode();
                        if (status < 200 || status >= 300) throw new Exception("Foto ke-" + (i + 1) + " gagal diunduh (HTTP " + status + ").");
                        String type = connection.getContentType();
                        if (type == null || !type.toLowerCase(Locale.US).startsWith("image/")) throw new Exception("File produk bukan gambar.");
                        String ext = type.toLowerCase(Locale.US).contains("png") ? ".png" :
                                     type.toLowerCase(Locale.US).contains("webp") ? ".webp" : ".jpg";
                        File target = new File(dir, "hello-majesty-stock-" + System.currentTimeMillis() + "-" + i + ext);
                        try (InputStream in = connection.getInputStream(); FileOutputStream out = new FileOutputStream(target)) {
                            byte[] buffer = new byte[8192]; int count; long total = 0;
                            while ((count = in.read(buffer)) != -1) {
                                total += count;
                                if (total > 12L * 1024 * 1024) throw new Exception("Ukuran foto terlalu besar.");
                                out.write(buffer, 0, count);
                            }
                        } finally { connection.disconnect(); connection = null; }
                        Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fileprovider", target);
                        imageUris.add(uri);
                    }
                    if (imageUris.isEmpty()) throw new Exception("Foto produk belum tersedia.");
                    Intent share = new Intent(imageUris.size() == 1 ? Intent.ACTION_SEND : Intent.ACTION_SEND_MULTIPLE);
                    share.setType("image/*");
                    share.putExtra(Intent.EXTRA_TEXT, productText == null ? "" : productText);
                    if (imageUris.size() == 1) share.putExtra(Intent.EXTRA_STREAM, imageUris.get(0));
                    else share.putParcelableArrayListExtra(Intent.EXTRA_STREAM, imageUris);
                    share.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    runOnUiThread(() -> {
                        try { startActivity(Intent.createChooser(share, "Bagikan stok Hello Majesty")); }
                        catch (ActivityNotFoundException e) { Toast.makeText(MainActivity.this, "Tidak ada aplikasi untuk membagikan foto.", Toast.LENGTH_LONG).show(); }
                    });
                } catch (Exception error) {
                    if (connection != null) connection.disconnect();
                    Log.e("HelloMajestyShare", "Gagal menyiapkan foto stok", error);
                    runOnUiThread(() -> Toast.makeText(MainActivity.this, "Foto stok gagal disiapkan: " + error.getMessage(), Toast.LENGTH_LONG).show());
                }
            }).start();
        }

        @JavascriptInterface
        public void downloadBrochureFile(String imageUrl, String fileName) {
            try {
                Uri uri = Uri.parse(imageUrl == null ? "" : imageUrl);
                if (!"https".equals(uri.getScheme()) || !"ksowzhhmzrumyciehuyv.supabase.co".equalsIgnoreCase(uri.getHost()) ||
                    uri.getPath() == null || !uri.getPath().startsWith("/storage/v1/object/public/brochures/")) {
                    throw new IllegalArgumentException("Alamat brosur tidak valid.");
                }
                android.app.DownloadManager.Request request = new android.app.DownloadManager.Request(uri);
                request.setTitle(fileName == null ? "Brosur Hello Majesty" : fileName);
                request.setDescription("Mengunduh brosur Hello Majesty");
                request.setNotificationVisibility(android.app.DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                request.setDestinationInExternalPublicDir(android.os.Environment.DIRECTORY_DOWNLOADS,
                    fileName == null || fileName.isEmpty() ? "brosur-hello-majesty.jpg" : fileName.replaceAll("[^a-zA-Z0-9._-]", "_"));
                android.app.DownloadManager manager = (android.app.DownloadManager) getSystemService(DOWNLOAD_SERVICE);
                if (manager == null) throw new IllegalStateException("Layanan download Android tidak tersedia.");
                manager.enqueue(request);
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "Brosur sedang diunduh. Periksa folder Download.", Toast.LENGTH_LONG).show());
            } catch (Exception error) {
                Log.e("HelloMajestyBrochure", "Download brosur gagal", error);
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "Download brosur gagal: " + error.getMessage(), Toast.LENGTH_LONG).show());
            }
        }

        @JavascriptInterface
        public void shareBrochureImage(String imageUrl, String caption, String fileName) {
            new Thread(() -> {
                HttpURLConnection connection = null;
                try {
                    Uri remote = Uri.parse(imageUrl == null ? "" : imageUrl);
                    if (!"https".equals(remote.getScheme()) || !"ksowzhhmzrumyciehuyv.supabase.co".equalsIgnoreCase(remote.getHost()) ||
                        remote.getPath() == null || !remote.getPath().startsWith("/storage/v1/object/public/brochures/")) {
                        throw new IllegalArgumentException("Alamat brosur tidak valid.");
                    }
                    connection = (HttpURLConnection) new URL(imageUrl).openConnection();
                    connection.setConnectTimeout(20000);
                    connection.setReadTimeout(30000);
                    connection.setInstanceFollowRedirects(true);
                    int status = connection.getResponseCode();
                    if (status < 200 || status >= 300) throw new Exception("Brosur gagal diambil (HTTP " + status + ").");
                    String type = connection.getContentType();
                    if (type == null || !type.toLowerCase(Locale.US).startsWith("image/")) throw new Exception("File brosur bukan gambar.");
                    String ext = type.toLowerCase(Locale.US).contains("png") ? ".png" :
                                 type.toLowerCase(Locale.US).contains("webp") ? ".webp" : ".jpg";
                    File dir = new File(getCacheDir(), "shared-brochures");
                    if (!dir.exists() && !dir.mkdirs()) throw new Exception("Folder sementara tidak dapat dibuat.");
                    String safeName = (fileName == null ? "brosur-hello-majesty" : fileName).replaceAll("[^a-zA-Z0-9._-]", "_");
                    if (!safeName.contains(".")) safeName += ext;
                    File target = new File(dir, System.currentTimeMillis() + "-" + safeName);
                    try (InputStream in = connection.getInputStream(); FileOutputStream out = new FileOutputStream(target)) {
                        byte[] buffer = new byte[8192]; int count; long total = 0;
                        while ((count = in.read(buffer)) != -1) {
                            total += count;
                            if (total > 20L * 1024 * 1024) throw new Exception("Ukuran brosur melebihi 20 MB.");
                            out.write(buffer, 0, count);
                        }
                    } finally { connection.disconnect(); connection = null; }
                    Uri contentUri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fileprovider", target);
                    Intent share = new Intent(Intent.ACTION_SEND);
                    share.setType(type);
                    share.putExtra(Intent.EXTRA_STREAM, contentUri);
                    share.putExtra(Intent.EXTRA_TEXT, caption == null ? "" : caption);
                    share.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    runOnUiThread(() -> {
                        try { startActivity(Intent.createChooser(share, "Kirim brosur Hello Majesty")); }
                        catch (ActivityNotFoundException error) {
                            Toast.makeText(MainActivity.this, "Tidak ada aplikasi untuk membagikan brosur.", Toast.LENGTH_LONG).show();
                        }
                    });
                } catch (Exception error) {
                    if (connection != null) connection.disconnect();
                    Log.e("HelloMajestyBrochure", "Share brosur gagal", error);
                    runOnUiThread(() -> Toast.makeText(MainActivity.this, "Gagal menyiapkan brosur: " + error.getMessage(), Toast.LENGTH_LONG).show());
                }
            }).start();
        }

        @JavascriptInterface
        public void registerPushSession(String accessToken, String userId) {
            if (Build.VERSION.SDK_INT >= 33 &&
                checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                Log.w("HelloMajestyPush", "Push registration deferred: Android notification permission is not granted.");
                return;
            }
            if (accessToken == null || accessToken.isEmpty() || userId == null || userId.isEmpty()) {
                Log.e("HelloMajestyPush", "Push registration skipped: missing authenticated session.");
                return;
            }
            Log.i("HelloMajestyPush", "Authenticated session detected; requesting FCM token for current user.");
            String token = getSharedPreferences("hello_majesty_native", MODE_PRIVATE).getString("fcm_token", null);
            if (token == null || token.isEmpty()) {
                FirebaseMessaging.getInstance().getToken()
                    .addOnSuccessListener(fcmToken -> {
                        getSharedPreferences("hello_majesty_native", MODE_PRIVATE).edit().putString("fcm_token", fcmToken).apply();
                        postPushSubscription(accessToken, userId, fcmToken);
                    })
                    .addOnFailureListener(error -> {
                        Log.e("HelloMajestyPush", "FCM token retrieval failed", error);
                        showPushRegistrationResult("Token notifikasi gagal diambil: " + error.getMessage());
                    });
                return;
            }
            postPushSubscription(accessToken, userId, token);
        }
    }

    private void postPushSubscription(String accessToken, String userId, String fcmToken) {
        new Thread(() -> {
            HttpURLConnection connection = null;
            try {
                byte[] digest = MessageDigest.getInstance("SHA-256").digest(fcmToken.getBytes(StandardCharsets.UTF_8));
                StringBuilder hash = new StringBuilder();
                for (byte value : digest) hash.append(String.format("%02x", value & 0xff));
                android.content.SharedPreferences pushPrefs = getSharedPreferences("hello_majesty_native", MODE_PRIVATE);
                // Local preferences are only a cache. The server may have disabled this
                // exact token after Firebase returned UNREGISTERED, so verify server state
                // before skipping registration. Re-enable only this device when needed.
                if (userId.equals(pushPrefs.getString("push_registered_user_id", "")) &&
                    hash.toString().equals(pushPrefs.getString("push_registered_endpoint_hash", ""))) {
                    HttpURLConnection checkConnection = null;
                    try {
                        String checkUrl = "https://ksowzhhmzrumyciehuyv.supabase.co/rest/v1/hm_push_subscriptions?select=enabled&user_id=eq."
                            + Uri.encode(userId) + "&endpoint_hash=eq." + Uri.encode(hash.toString()) + "&limit=1";
                        checkConnection = (HttpURLConnection) new URL(checkUrl).openConnection();
                        checkConnection.setRequestMethod("GET");
                        checkConnection.setConnectTimeout(10000);
                        checkConnection.setReadTimeout(10000);
                        checkConnection.setRequestProperty("apikey", "sb_publishable_WfnEfH3-TOZS6wTKV9Ac_w_F58DiOTW");
                        checkConnection.setRequestProperty("Authorization", "Bearer " + accessToken);
                        int checkStatus = checkConnection.getResponseCode();
                        if (checkStatus >= 200 && checkStatus < 300) {
                            StringBuilder checkBody = new StringBuilder();
                            try (java.io.InputStream input = checkConnection.getInputStream();
                                 java.io.BufferedReader reader = new java.io.BufferedReader(
                                     new java.io.InputStreamReader(input, StandardCharsets.UTF_8))) {
                                String line;
                                while ((line = reader.readLine()) != null) checkBody.append(line);
                            }
                            JSONArray existing = new JSONArray(checkBody.toString());
                            if (existing.length() > 0 && existing.getJSONObject(0).optBoolean("enabled", false)) {
                                Log.i("HelloMajestyPush", "Server confirms this device subscription is active; skipping duplicate upsert.");
                                return;
                            }
                        }
                    } catch (Exception checkError) {
                        Log.w("HelloMajestyPush", "Could not verify cached push subscription; will safely upsert it.", checkError);
                    } finally {
                        if (checkConnection != null) checkConnection.disconnect();
                    }
                }
                JSONObject payload = new JSONObject();
                payload.put("user_id", userId);
                payload.put("endpoint_hash", hash.toString());
                payload.put("fcm_token", fcmToken);
                payload.put("device_label", "Hello Majesty Android");
                payload.put("app_version", "1.3.10");
                payload.put("app_version_code", 25);
                payload.put("platform", "android");
                payload.put("enabled", true);
                String now = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSSXXX", Locale.US).format(new Date());
                payload.put("last_seen_at", now);
                payload.put("updated_at", now);

                URL url = new URL("https://ksowzhhmzrumyciehuyv.supabase.co/rest/v1/hm_push_subscriptions?on_conflict=user_id,endpoint_hash");
                connection = (HttpURLConnection) url.openConnection();
                connection.setRequestMethod("POST");
                connection.setConnectTimeout(15000);
                connection.setReadTimeout(15000);
                connection.setDoOutput(true);
                connection.setRequestProperty("apikey", "sb_publishable_WfnEfH3-TOZS6wTKV9Ac_w_F58DiOTW");
                connection.setRequestProperty("Authorization", "Bearer " + accessToken);
                connection.setRequestProperty("Content-Type", "application/json");
                connection.setRequestProperty("Prefer", "resolution=merge-duplicates,return=minimal");
                try (OutputStream output = connection.getOutputStream()) {
                    output.write(payload.toString().getBytes(StandardCharsets.UTF_8));
                }
                int status = connection.getResponseCode();
                String responseMessage = connection.getResponseMessage();
                if (status >= 200 && status < 300) {
                    pushPrefs.edit()
                        .putString("push_registered_user_id", userId)
                        .putString("push_registered_endpoint_hash", hash.toString())
                        .apply();
                    Log.i("HelloMajestyPush", "Android push subscription registered for signed-in user. HTTP " + status);
                    showPushRegistrationResult("Notifikasi Android berhasil didaftarkan (HTTP " + status + ").");
                } else {
                    String errorBody = "";
                    try (java.io.InputStream errorStream = connection.getErrorStream()) {
                        if (errorStream != null) { java.io.ByteArrayOutputStream buffer = new java.io.ByteArrayOutputStream(); byte[] chunk = new byte[1024]; int count; while ((count = errorStream.read(chunk)) != -1) buffer.write(chunk, 0, count); errorBody = buffer.toString(StandardCharsets.UTF_8.name()); }
                    } catch (Exception ignored) {}
                    Log.e("HelloMajestyPush", "Push registration failed with HTTP " + status + ": " + errorBody);
                    showPushRegistrationResult("Registrasi notifikasi gagal (HTTP " + status + "): " + errorBody);
                }
            } catch (Exception error) {
                Log.e("HelloMajestyPush", "Push registration error", error);
                showPushRegistrationResult("Kesalahan registrasi notifikasi: " + error.getMessage());
            } finally {
                if (connection != null) connection.disconnect();
            }
        }).start();
    }

    private void showPushRegistrationResult(String message) {
        if (pushResultToastShown) return;
        pushResultToastShown = true;
        runOnUiThread(() -> Toast.makeText(getApplicationContext(), message, Toast.LENGTH_LONG).show());
    }

    private void requestNotificationPermission() {
        if (Build.VERSION.SDK_INT < 33 ||
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return;
        if (shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) {
            new AlertDialog.Builder(this)
                .setTitle("Izin Notifikasi Hello Majesty")
                .setMessage("Izinkan notifikasi agar CS menerima pesan WhatsApp baru sesuai area dan Sales menerima pesan baru setelah berhasil claim lead, termasuk saat aplikasi tidak sedang dibuka. Handover CS ke antrean Sales tidak mengirim notifikasi.")
                .setNegativeButton("Nanti", (dialog, which) -> dialog.dismiss())
                .setPositiveButton("Izinkan", (dialog, which) ->
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIFICATION_PERMISSION_REQUEST))
                .show();
        } else {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIFICATION_PERMISSION_REQUEST);
        }
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != NOTIFICATION_PERMISSION_REQUEST) return;
        if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            if (webView != null) registerNativePushToken(webView);
            return;
        }
        if (Build.VERSION.SDK_INT >= 33 &&
            !shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) {
            new AlertDialog.Builder(this)
                .setTitle("Notifikasi Hello Majesty Belum Aktif")
                .setMessage("Agar Leads baru dan Handover Sales masuk langsung ke HP ini, izinkan Notifikasi Hello Majesty. Tekan Buka Pengaturan, lalu aktifkan Izinkan notifikasi.")
                .setNegativeButton("Nanti", (dialog, which) -> dialog.dismiss())
                .setPositiveButton("Buka Pengaturan", (dialog, which) -> {
                    Intent settings = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                    settings.putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
                    startActivity(settings);
                }).show();
        }
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER_REQUEST && uploadCallback != null) {
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                ArrayList<Uri> selected = new ArrayList<>();
                if (data.getClipData() != null) {
                    for (int i = 0; i < data.getClipData().getItemCount(); i++) {
                        Uri uri = data.getClipData().getItemAt(i).getUri();
                        if (uri != null && !selected.contains(uri)) selected.add(uri);
                    }
                }
                if (data.getData() != null && !selected.contains(data.getData())) selected.add(data.getData());
                if (!selected.isEmpty()) results = selected.toArray(new Uri[0]);
            }
            uploadCallback.onReceiveValue(results);
            uploadCallback = null;
        }
    }

    @Override protected void onResume() {
        super.onResume();
        FirebaseMessaging.getInstance().getToken().addOnSuccessListener(token -> {
            getSharedPreferences("hello_majesty_native", MODE_PRIVATE).edit().putString("fcm_token", token).apply();
            if (webView != null) registerNativePushToken(webView);
        });
    }

    @Override protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
    }

    @Override public void onBackPressed() {
        if (webView != null && webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }
}
