package __PACKAGE_ID__;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.webkit.CookieManager;

import androidx.core.content.FileProvider;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
The WebView's outbound share sheet. Text goes straight to Android's chooser;
a file is downloaded only from the deployment's own HTTPS `/user/file` route
with the WebView's Access cookies and handed out through FileProvider. No
account token is ever placed in a URL.
*/
final class NativeShare {
    private static final class SharedFile {
        final File file;
        final String mime;

        SharedFile(File file, String mime) {
            this.file = file;
            this.mime = mime;
        }
    }

    private static final int MAX_FILE_BYTES = 100 * 1024 * 1024;
    private static final int CONNECT_TIMEOUT_MS = 10_000;
    private static final int READ_TIMEOUT_MS = 30_000;

    private NativeShare() {}

    static void shareText(Activity activity, String text) {
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType("text/plain");
        send.putExtra(Intent.EXTRA_TEXT, text);
        launchChooser(activity, send);
    }

    static void shareFile(Activity activity, ShellNavigation navigation, String url, String fileName, String caption) {
        Uri uri = Uri.parse(url);
        if (!navigation.isAllowedShareFile(uri)) {
            return;
        }
        String cookie = CookieManager.getInstance().getCookie(url);
        Handler main = new Handler(Looper.getMainLooper());
        new Thread(() -> {
            SharedFile shared = download(activity, url, fileName, cookie);
            if (shared == null) {
                return;
            }
            main.post(() -> launchFile(activity, shared, caption));
        }, "pigeongram-share").start();
    }

    private static SharedFile download(Activity activity, String url, String fileName, String cookie) {
        HttpURLConnection connection = null;
        File destination = null;
        boolean complete = false;
        try {
            connection = (HttpURLConnection) new URL(url).openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(READ_TIMEOUT_MS);
            connection.setRequestProperty("Accept", "*/*");
            if (cookie != null && !cookie.isEmpty()) {
                connection.setRequestProperty("Cookie", cookie);
            }
            if (connection.getResponseCode() != HttpURLConnection.HTTP_OK) {
                return null;
            }
            String contentType = connection.getContentType();
            String mime = contentType == null ? "application/octet-stream" : contentType.split(";", 2)[0].trim();
            if (mime.isEmpty()) {
                mime = "application/octet-stream";
            }
            File directory = new File(activity.getCacheDir(), "share");
            if (!directory.exists() && !directory.mkdirs()) {
                return null;
            }
            clearOldFiles(directory);
            destination = new File(directory, System.currentTimeMillis() + "-" + safeFileName(fileName));
            long total = 0;
            try (InputStream input = connection.getInputStream();
                    FileOutputStream output = new FileOutputStream(destination)) {
                byte[] buffer = new byte[16 * 1024];
                int read;
                while ((read = input.read(buffer)) != -1) {
                    total += read;
                    if (total > MAX_FILE_BYTES) {
                        return null;
                    }
                    output.write(buffer, 0, read);
                }
            }
            complete = true;
            return new SharedFile(destination, mime);
        } catch (Exception ignored) {
            return null;
        } finally {
            if (destination != null && !complete) {
                //noinspection ResultOfMethodCallIgnored
                destination.delete();
            }
            if (connection != null) {
                connection.disconnect();
            }
        }
    }

    private static void clearOldFiles(File directory) {
        File[] files = directory.listFiles();
        if (files == null) {
            return;
        }
        long cutoff = System.currentTimeMillis() - 60 * 60 * 1000L;
        for (File file : files) {
            if (file.isFile() && file.lastModified() < cutoff) {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
            }
        }
    }

    private static String safeFileName(String candidate) {
        String name = candidate == null ? "" : candidate.trim();
        name = name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_");
        if (name.isEmpty() || ".".equals(name) || "..".equals(name)) {
            return "shared-file";
        }
        return name.length() > 120 ? name.substring(0, 120) : name;
    }

    private static void launchFile(Activity activity, SharedFile shared, String caption) {
        if (activity.isFinishing() || activity.isDestroyed()) {
            return;
        }
        Uri uri = FileProvider.getUriForFile(activity, activity.getPackageName() + ".files", shared.file);
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType(shared.mime == null ? "application/octet-stream" : shared.mime);
        send.putExtra(Intent.EXTRA_STREAM, uri);
        send.setClipData(ClipData.newRawUri("shared file", uri));
        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        if (caption != null && !caption.isEmpty()) {
            send.putExtra(Intent.EXTRA_TEXT, caption);
        }
        launchChooser(activity, send);
    }

    private static void launchChooser(Activity activity, Intent send) {
        try {
            Intent chooser = Intent.createChooser(send, activity.getString(R.string.share_via));
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            activity.startActivity(chooser);
        } catch (ActivityNotFoundException ignored) {
            // No share target installed; stay in the app.
        }
    }
}
