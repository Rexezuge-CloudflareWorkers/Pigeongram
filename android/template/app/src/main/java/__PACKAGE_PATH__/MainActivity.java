package __PACKAGE_ID__;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebView.WebViewTransport;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * The native half of the app: a full-screen WebView on the deployed origin.
 *
 * There is no bundled web code. The site's own service worker, Access cookies
 * and updates socket all live inside this WebView, so the PWA opens in the
 * app whatever the reader's default browser is. The activity delegates the
 * navigation policy to ShellNavigation and the narrow page channel, push,
 * sharing and call notification to ShellBridge.
 */
public final class MainActivity extends Activity {
    private static final int AUDIO_REQUEST = 1;
    private static final int FILE_REQUEST = 2;
    private static final long MAX_SAFE_CHAT_ID = 9_007_199_254_740_991L;
    public static final String EXTRA_OPEN_CHAT = "pigeongram.openChat";

    private WebView webView;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest pendingAudio;
    private OnBackInvokedCallback backCallback;
    private ShellNavigation shellNavigation;
    private ShellBridge shellBridge;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        keepBelowSystemBars();

        String startUrl = getString(R.string.start_url);
        Uri startUri = Uri.parse(startUrl);
        boolean accessLogin = savedInstanceState != null
                && savedInstanceState.getBoolean("accessLoginInProgress", false);
        shellNavigation = new ShellNavigation(this, startUri.getHost(), accessLogin);
        String origin = startUri.getScheme() + "://" + startUri.getHost();
        shellBridge = new ShellBridge(this, shellNavigation, origin);

        webView = new WebView(this);
        setContentView(webView);

        // Apps targeting SDK 36 are no longer called back through
        // onBackPressed on Android 16, so the gesture is registered with the
        // platform dispatcher. The onBackPressed override stays as the
        // API 24-32 path.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            backCallback = this::handleBack;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, backCallback);
        }

        WebSettings settings = webView.getSettings();
        // The deployed origin is a React SPA, so a WebView with JS disabled
        // renders nothing. The risk this setting names is bounded by the
        // shell's trust model: it starts on the compiled-in https origin,
        // cleartext traffic is refused by the manifest, file and content://
        // access are off, no addJavascriptInterface bridge is exposed, and the
        // account API sits behind Cloudflare Access.
        // codeql[java/android/websettings-javascript-enabled]
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        // `target="_blank"` anchors and `window.open()` calls arrive through
        // onCreateWindow below, which routes them out of this WebView instead
        // of dropping the click.
        settings.setSupportMultipleWindows(true);
        settings.setUseWideViewPort(true);
        settings.setAllowFileAccess(false);
        // Attachments come from the native picker below, which grants this app
        // a read permission for each chosen URI. The WebView itself only loads
        // the deployed https origin, so it never needs to load content:// URLs.
        settings.setAllowContentAccess(false);

        // Access runs on the origin itself, but its login round trip may involve
        // another Cloudflare host. Both need cookies to survive inside WebView.
        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, true);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // Only main-frame navigations are scoped. Subframe loads
                // (the `tg://` handoff iframe, widget documents, media) are
                // the page's own business and never leave the WebView.
                if (!request.isForMainFrame()) {
                    return false;
                }
                ShellNavigation.Navigation navigation = shellNavigation.classify(request.getUrl());
                if (navigation == ShellNavigation.Navigation.STAY) {
                    return false;
                }
                shellNavigation.performNavigation(navigation, request.getUrl());
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                shellBridge.detach();
                // Safety net for server redirects, which can bypass
                // shouldOverrideUrlLoading: a page that nevertheless starts
                // out of scope is stopped and handed out before it can
                // replace the app, and the previous page is restored.
                Uri uri = url == null ? null : Uri.parse(url);
                ShellNavigation.Navigation navigation = shellNavigation.classify(uri);
                if (navigation != ShellNavigation.Navigation.STAY) {
                    view.stopLoading();
                    shellNavigation.performNavigation(navigation, uri);
                    leaveInterceptedPage();
                }
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (url != null && shellNavigation.isHostingOrigin(Uri.parse(url))) {
                    shellBridge.attach(view);
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                String[] audio = { PermissionRequest.RESOURCE_AUDIO_CAPTURE };
                if (!Arrays.asList(request.getResources()).contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) {
                    request.deny();
                    return;
                }
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    request.grant(audio);
                    return;
                }
                if (pendingAudio != null) {
                    pendingAudio.deny();
                }
                pendingAudio = request;
                requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, AUDIO_REQUEST);
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) {
                    fileCallback.onReceiveValue(null);
                }
                fileCallback = callback;
                Intent picker = params.createIntent();
                if (picker == null) {
                    fileCallback.onReceiveValue(null);
                    fileCallback = null;
                    return false;
                }
                picker.addCategory(Intent.CATEGORY_OPENABLE);
                picker.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    startActivityForResult(Intent.createChooser(picker, getString(R.string.choose_files)), FILE_REQUEST);
                } catch (ActivityNotFoundException error) {
                    fileCallback.onReceiveValue(null);
                    fileCallback = null;
                }
                return true;
            }

            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                // A `target="_blank"` anchor or `window.open()` call: a
                // throwaway child WebView captures the requested URL, the
                // URL is then classified exactly like a main-frame
                // navigation, and the child is destroyed without ever
                // being shown. Out-of-scope links open in a Custom Tab;
                // an in-scope URL (hosting or Access) has the Access
                // cookies this WebView holds, so it loads here instead.
                WebViewTransport transport = (WebViewTransport) resultMsg.obj;
                WebView child = new WebView(MainActivity.this);
                child.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView childView, WebResourceRequest request) {
                        Uri url = request.getUrl();
                        if (url == null || "about".equalsIgnoreCase(url.getScheme())) {
                            // The child's initial blank load; wait for the
                            // real navigation it precedes.
                            return false;
                        }
                        ShellNavigation.Navigation navigation = shellNavigation.classify(url);
                        childView.post(() -> destroyWindow(childView));
                        if (navigation == ShellNavigation.Navigation.STAY) {
                            if (webView != null) {
                                webView.loadUrl(url.toString());
                            }
                        } else {
                            shellNavigation.performNavigation(navigation, url);
                        }
                        return true;
                    }
                });
                transport.setWebView(child);
                resultMsg.sendToTarget();
                return true;
            }

            @Override
            public void onCloseWindow(WebView window) {
                if (window != webView) {
                    destroyWindow(window);
                }
                super.onCloseWindow(window);
            }
        });

        webView.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String userAgent, String disposition, String mimeType, long contentLength) {
                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                intent.setType(mimeType == null || mimeType.isEmpty() ? "*/*" : mimeType);
                try {
                    startActivity(intent);
                } catch (ActivityNotFoundException ignored) {
                    // Nothing on the device can open this type; stay in the app.
                }
            }
        });

        String initialUrl = initialUrl(startUrl, getIntent());
        handleIncomingShare(getIntent());
        webView.loadUrl(initialUrl);
    }

    private String initialUrl(String startUrl, Intent intent) {
        String target = startUrl;
        if (intent != null && Intent.ACTION_VIEW.equals(intent.getAction())) {
            Uri data = intent.getData();
            if (data != null && shellNavigation.isAllowedAppLink(data)) {
                target = data.toString();
            }
        }
        if (target.equals(startUrl)) {
            String chatId = chatIdExtra(intent);
            if (isChatId(chatId)) {
                target = chatUrl(startUrl, chatId);
                intent.removeExtra(EXTRA_OPEN_CHAT);
            }
        }
        return target;
    }

    private void handleIncomingShare(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) {
            return;
        }
        CharSequence extra = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        if (extra != null) {
            shellBridge.deliverShare(extra.toString());
        }
        intent.removeExtra(Intent.EXTRA_TEXT);
    }

    private static String chatIdExtra(Intent intent) {
        if (intent == null || intent.getExtras() == null) {
            return null;
        }
        Object value = intent.getExtras().get(EXTRA_OPEN_CHAT);
        return value instanceof String ? (String) value : null;
    }

    private static boolean isChatId(String value) {
        if (value == null || !value.matches("-?[1-9][0-9]{0,15}")) {
            return false;
        }
        try {
            return Math.abs(Long.parseLong(value)) <= MAX_SAFE_CHAT_ID;
        } catch (NumberFormatException ignored) {
            return false;
        }
    }

    private static String chatUrl(String startUrl, String chatId) {
        return startUrl + "chat/" + chatId;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent == null) {
            return;
        }
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            handleIncomingShare(intent);
            return;
        }
        String startUrl = getString(R.string.start_url);
        String target = null;
        if (Intent.ACTION_VIEW.equals(intent.getAction())) {
            Uri data = intent.getData();
            if (data != null && shellNavigation.isAllowedAppLink(data)) {
                target = data.toString();
            }
        }
        String chatId = chatIdExtra(intent);
        if (target == null && isChatId(chatId)) {
            target = chatUrl(startUrl, chatId);
            intent.removeExtra(EXTRA_OPEN_CHAT);
        }
        if (target != null && webView != null) {
            webView.loadUrl(target);
        }
    }

    private void destroyWindow(WebView window) {
        try {
            window.stopLoading();
            window.destroy();
        } catch (RuntimeException ignored) {
            // The window was already torn down (e.g. by onCloseWindow).
        }
    }

    private void leaveInterceptedPage() {
        if (webView != null && webView.copyBackForwardList().getCurrentIndex() > 0) {
            webView.evaluateJavascript("history.back()", null);
            return;
        }
        if (webView != null) {
            webView.loadUrl(getString(R.string.start_url));
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        shellNavigation.saveInstanceState(outState);
    }

    @Override
    protected void onResume() {
        super.onResume();
        shellBridge.setVisible(true);
    }

    @Override
    protected void onPause() {
        shellBridge.setVisible(false);
        super.onPause();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != FILE_REQUEST || fileCallback == null) {
            return;
        }
        List<Uri> picked = new ArrayList<>();
        if (resultCode == RESULT_OK && data != null) {
            Uri single = data.getData();
            if (single != null) {
                picked.add(single);
            }
            if (data.getClipData() != null) {
                for (int index = 0; index < data.getClipData().getItemCount(); index += 1) {
                    Uri uri = data.getClipData().getItemAt(index).getUri();
                    if (!picked.contains(uri)) {
                        picked.add(uri);
                    }
                }
            }
            for (Uri uri : picked) {
                try {
                    getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                } catch (SecurityException ignored) {
                    // A single-shot URI is still readable for this upload.
                }
            }
        }
        fileCallback.onReceiveValue(picked.toArray(new Uri[0]));
        fileCallback = null;
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == ShellBridge.REQUEST_NOTIFICATION_PERMISSION) {
            boolean granted = grantResults.length > 0
                    && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            shellBridge.onNotificationPermissionResult(granted);
            return;
        }
        if (requestCode != AUDIO_REQUEST || pendingAudio == null) {
            return;
        }
        if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            pendingAudio.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
        } else {
            pendingAudio.deny();
        }
        pendingAudio = null;
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        handleBack();
    }

    /**
     * The page owns in-app navigation, so back asks it first. The SPA's
     * `window.__pigeongramBack` closes an overlay or moves back, answers 1
     * when it handled the press, 0 when the chat list is the root, and is
     * absent on the login screen or an older web build.
     */
    private void handleBack() {
        if (webView == null) {
            finish();
            return;
        }
        webView.evaluateJavascript(
                "(window.__pigeongramBack ? (window.__pigeongramBack() ? 1 : 0) : -1)",
                value -> {
                    if ("1".equals(value)) {
                        return;
                    }
                    if ("0".equals(value)) {
                        finish();
                        return;
                    }
                    goBackInHistory();
                });
    }

    /**
     * The fallback when the page cannot answer. canGoBack() and goBack() go
     * stale for entries the SPA seeds with back-to-back replaceState and
     * pushState, so the back-forward list gates the step and the page's own
     * history performs it.
     */
    private void goBackInHistory() {
        if (webView.copyBackForwardList().getCurrentIndex() > 0) {
            webView.evaluateJavascript("history.back()", null);
            return;
        }
        finish();
    }

    @Override
    protected void onDestroy() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && backCallback != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(backCallback);
        }
        backCallback = null;
        if (fileCallback != null) {
            fileCallback.onReceiveValue(null);
        }
        fileCallback = null;
        if (shellBridge != null) {
            shellBridge.destroy();
        }
        if (isFinishing()) {
            CallForegroundService.stop(this);
        }
        super.onDestroy();
    }

    // Android 15+ draws under the system bars. Padding the decor view keeps the
    // WebView below them without consuming the insets `adjustResize` needs.
    @SuppressWarnings("deprecation")
    private void keepBelowSystemBars() {
        getWindow().getDecorView().setOnApplyWindowInsetsListener((view, insets) -> {
            view.setPadding(
                    insets.getSystemWindowInsetLeft(),
                    insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(),
                    insets.getSystemWindowInsetBottom());
            return insets;
        });
    }
}
