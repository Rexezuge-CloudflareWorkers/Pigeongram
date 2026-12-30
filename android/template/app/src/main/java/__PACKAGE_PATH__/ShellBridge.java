package __PACKAGE_ID__;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebView;

import com.google.firebase.messaging.FirebaseMessaging;

import org.json.JSONObject;

/**
The narrow page/native channel. The shell transfers one WebMessagePort
targeted at the deployed origin after a page finishes loading; every frame is
JSON over that port. No JavaScript interface object is exposed to the page.
*/
final class ShellBridge {
    static final int REQUEST_NOTIFICATION_PERMISSION = 3;
    private static final int MAX_SHARE_TEXT = 50_000;
    private static final int MAX_ATTACH_ATTEMPTS = 3;
    private static final long ATTACH_RETRY_MS = 1200L;

    private static ShellBridge active;

    private final Activity activity;
    private final ShellNavigation navigation;
    private final String origin;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private WebView webView;
    private WebMessagePort localPort;
    private int generation;
    private boolean hello;
    private boolean visible = true;
    private boolean destroyed;
    private String pendingShare;
    private String pendingNotificationRequestId;

    ShellBridge(Activity activity, ShellNavigation navigation, String origin) {
        this.activity = activity;
        this.navigation = navigation;
        this.origin = origin;
        active = this;
    }

    void attach(WebView view) {
        if (destroyed) {
            return;
        }
        webView = view;
        hello = false;
        closePort();
        int currentGeneration = ++generation;
        attachChannel(view, currentGeneration, 0);
    }

    private void attachChannel(WebView view, int currentGeneration, int attempt) {
        if (destroyed || currentGeneration != generation) {
            return;
        }
        closePort();
        try {
            WebMessagePort[] ports = view.createWebMessageChannel().getPorts();
            localPort = ports[0];
            localPort.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                @Override
                public void onMessage(WebMessagePort callbackPort, WebMessage message) {
                    String data = message == null ? null : message.getData();
                    mainHandler.post(() -> {
                        if (!destroyed && currentGeneration == generation && callbackPort == localPort) {
                            handleFrame(data);
                        }
                    });
                }
            });
            JSONObject portMessage = new JSONObject();
            portMessage.put("type", "pigeongram-native-port");
            view.postWebMessage(
                    new WebMessage(portMessage.toString(), new WebMessagePort[] { ports[1] }),
                    Uri.parse(origin));
        } catch (Exception ignored) {
            closePort();
        }
        if (!hello && attempt + 1 < MAX_ATTACH_ATTEMPTS) {
            mainHandler.postDelayed(() -> {
                if (!destroyed && currentGeneration == generation && !hello) {
                    attachChannel(view, currentGeneration, attempt + 1);
                }
            }, ATTACH_RETRY_MS);
        }
    }

    /** Called before a full page navigation; the old document's port is gone. */
    void detach() {
        generation++;
        hello = false;
        pendingNotificationRequestId = null;
        closePort();
        CallForegroundService.stop(activity);
    }

    void setVisible(boolean nextVisible) {
        visible = nextVisible;
        if (hello) {
            sendVisibility();
        }
    }

    void deliverShare(String raw) {
        if (raw == null) {
            return;
        }
        String text = raw.trim();
        if (text.isEmpty()) {
            return;
        }
        if (text.length() > MAX_SHARE_TEXT) {
            text = text.substring(0, MAX_SHARE_TEXT);
        }
        if (hello) {
            sendShare(text);
        } else {
            pendingShare = text;
        }
    }

    void onNotificationPermissionResult(boolean granted) {
        String requestId = pendingNotificationRequestId;
        pendingNotificationRequestId = null;
        if (requestId == null || requestId.isEmpty()) {
            return;
        }
        if (!granted) {
            sendPushError(requestId, "denied");
            return;
        }
        finishEnable(requestId);
    }

    void destroy() {
        destroyed = true;
        generation++;
        closePort();
        CallForegroundService.stop(activity);
        webView = null;
        if (active == this) {
            active = null;
        }
    }

    static void deliverCallEnd() {
        ShellBridge bridge = active;
        if (bridge != null) {
            bridge.mainHandler.post(() -> {
                if (bridge.hello) {
                    JSONObject message = new JSONObject();
                    try {
                        message.put("type", "call.end");
                    } catch (Exception ignored) {
                        return;
                    }
                    bridge.send(message);
                }
            });
        }
    }

    static void notifyTokenRotated() {
        ShellBridge bridge = active;
        if (bridge != null) {
            bridge.mainHandler.post(bridge::reportPendingRefresh);
        }
    }

    private void handleFrame(String raw) {
        if (raw == null) {
            return;
        }
        JSONObject message;
        try {
            message = new JSONObject(raw);
        } catch (Exception ignored) {
            return;
        }
        switch (message.optString("type", "")) {
            case "hello":
                onHello();
                break;
            case "theme":
                onTheme(message);
                break;
            case "share":
                onOutboundShare(message);
                break;
            case "call":
                onCall(message);
                break;
            case "notifications.enable":
                onEnableNotifications(message.optString("requestId", ""));
                break;
            case "notifications.confirm":
                onConfirmNotifications(message);
                break;
            case "notifications.disable":
                onDisableNotifications();
                break;
            default:
                break;
        }
    }

    private void onHello() {
        if (hello) {
            return;
        }
        hello = true;
        sendReady();
        sendVisibility();
        if (pendingShare != null) {
            String shared = pendingShare;
            pendingShare = null;
            sendShare(shared);
        }
        reportPendingRefresh();
    }

    private void sendReady() {
        try {
            boolean pushConfigured = NativePushManager.isConfigured(activity);
            JSONObject capabilities = new JSONObject();
            capabilities.put("push", pushConfigured);
            capabilities.put("share", true);
            capabilities.put("calls", true);
            JSONObject ready = new JSONObject();
            ready.put("type", "ready");
            ready.put("capabilities", capabilities);
            ready.put("pushAvailable", pushConfigured);
            ready.put("pushEnabled", pushConfigured && NativePushStore.isEnabled(activity));
            String endpoint = NativePushStore.registeredEndpoint(activity);
            ready.put("pushEndpoint", endpoint.isEmpty() ? JSONObject.NULL : endpoint);
            send(ready);
        } catch (Exception ignored) {
            // A malformed response must not take the WebView down.
        }
    }

    private void sendVisibility() {
        JSONObject message = new JSONObject();
        try {
            message.put("type", "visibility");
            message.put("visible", visible);
        } catch (Exception ignored) {
            return;
        }
        send(message);
    }

    private void reportPendingRefresh() {
        if (!hello
                || destroyed
                || !NativePushManager.isConfigured(activity)
                || !NativePushStore.isEnabled(activity)) {
            return;
        }
        String token = NativePushStore.token(activity);
        if (token.isEmpty()) {
            return;
        }
        String registered = NativePushStore.registeredEndpoint(activity);
        if (("fcm:" + token).equals(registered)) {
            return;
        }
        try {
            JSONObject message = new JSONObject();
            message.put("type", "push.credentials");
            message.put("reason", "refresh");
            message.put("credentials", NativePushManager.credentials(activity, token, registered));
            send(message);
        } catch (Exception ignored) {
            // The next connection retries the refresh.
        }
    }

    private void onTheme(JSONObject message) {
        String color = message.optString("color", "");
        if (!color.matches("#[0-9a-fA-F]{6}")) {
            return;
        }
        ShellAppearance.apply(activity, "dark".equals(message.optString("theme", "dark")), color);
    }

    private void sendShare(String text) {
        try {
            JSONObject message = new JSONObject();
            message.put("type", "share");
            message.put("text", text);
            send(message);
        } catch (Exception ignored) {
            // Nothing to do for an unencodable share.
        }
    }

    private void onOutboundShare(JSONObject message) {
        String text = message.optString("text", "");
        if (text.length() > MAX_SHARE_TEXT) {
            text = text.substring(0, MAX_SHARE_TEXT);
        }
        String url = message.optString("url", "");
        if (!url.isEmpty()) {
            NativeShare.shareFile(activity, navigation, url, message.optString("fileName", ""), text);
        } else if (!text.isEmpty()) {
            NativeShare.shareText(activity, text);
        }
    }

    private void onCall(JSONObject message) {
        if (message.optBoolean("active", false)) {
            try {
                CallForegroundService.start(activity, message.optString("title", ""), message.optBoolean("muted", false));
            } catch (RuntimeException ignored) {
                // A foreground-service start refusal leaves the call in the page.
            }
        } else {
            CallForegroundService.stop(activity);
        }
    }

    private void onEnableNotifications(String requestId) {
        if (requestId.isEmpty()) {
            return;
        }
        if (!NativePushManager.ensureFirebase(activity)) {
            sendPushError(requestId, "unsupported");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                        != PackageManager.PERMISSION_GRANTED) {
            pendingNotificationRequestId = requestId;
            activity.requestPermissions(
                    new String[] { Manifest.permission.POST_NOTIFICATIONS },
                    REQUEST_NOTIFICATION_PERMISSION);
            return;
        }
        finishEnable(requestId);
    }

    private void finishEnable(String requestId) {
        int requestGeneration = generation;
        FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> mainHandler.post(() -> {
            if (destroyed || requestGeneration != generation) {
                return;
            }
            String token = task.isSuccessful() && task.getResult() != null ? task.getResult() : "";
            if (token.isEmpty()) {
                sendPushError(requestId, "failed");
                return;
            }
            NativePushStore.setToken(activity, token);
            try {
                String previous = NativePushStore.isEnabled(activity)
                        ? NativePushStore.registeredEndpoint(activity)
                        : "";
                JSONObject message = new JSONObject();
                message.put("type", "push.credentials");
                message.put("requestId", requestId);
                message.put("reason", "enable");
                message.put("credentials", NativePushManager.credentials(activity, token, previous));
                send(message);
            } catch (Exception ignored) {
                sendPushError(requestId, "failed");
            }
        }));
    }

    private void sendPushError(String requestId, String problem) {
        try {
            JSONObject message = new JSONObject();
            message.put("type", "push.error");
            message.put("requestId", requestId);
            message.put("problem", problem);
            send(message);
        } catch (Exception ignored) {
            // Nothing left to report to.
        }
    }

    private void onConfirmNotifications(JSONObject message) {
        String endpoint = message.isNull("endpoint") ? "" : message.optString("endpoint", "");
        if (endpoint.isEmpty()) {
            NativePushStore.setEnabled(activity, false);
            NativePushStore.setRegisteredEndpoint(activity, "");
        } else if (endpoint.startsWith("fcm:")) {
            NativePushStore.setEnabled(activity, true);
            NativePushStore.setRegisteredEndpoint(activity, endpoint);
        } else {
            return;
        }
        sendPushStatus();
    }

    private void onDisableNotifications() {
        NativePushStore.setEnabled(activity, false);
        NativePushStore.setRegisteredEndpoint(activity, "");
        sendPushStatus();
    }

    private void sendPushStatus() {
        try {
            String endpoint = NativePushStore.registeredEndpoint(activity);
            JSONObject message = new JSONObject();
            message.put("type", "push.status");
            message.put("enabled", NativePushStore.isEnabled(activity));
            message.put("endpoint", endpoint.isEmpty() ? JSONObject.NULL : endpoint);
            send(message);
        } catch (Exception ignored) {
            // Status is advisory; the page keeps its last state.
        }
    }

    private void send(JSONObject message) {
        WebMessagePort port = localPort;
        if (port == null) {
            return;
        }
        try {
            port.postMessage(new WebMessage(message.toString()));
        } catch (RuntimeException ignored) {
            // A torn-down port is replaced when the next page finishes loading.
        }
    }

    private void closePort() {
        if (localPort != null) {
            try {
                localPort.close();
            } catch (RuntimeException ignored) {
                // Already closed by the WebView.
            }
            localPort = null;
        }
    }
}
