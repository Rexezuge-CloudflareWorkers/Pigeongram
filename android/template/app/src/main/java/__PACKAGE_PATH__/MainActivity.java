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

import androidx.browser.customtabs.CustomTabsIntent;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;

/**
 * The whole native half of the app: a full-screen WebView on the deployed origin.
 *
 * There is no bundled web code. The site's own service worker, Access cookies
 * and updates socket all live inside this WebView, so the PWA opens in the
 * app whatever the reader's default browser is.
 *
 * The WebView is scoped to the hosting domain and to Cloudflare Access:
 * main-frame navigations to the hosting host (and to an Access login, with
 * its identity-provider round trip) stay here, while every other http(s)
 * link — a same-tab anchor, a `target="_blank"` link or a `window.open()`
 * call — launches in a Chrome Custom Tab window over this activity instead
 * of hijacking the app's page. Non-http(s) schemes (`tg:`, `mailto:`, …)
 * keep going to the system handler for the scheme.
 */
public final class MainActivity extends Activity {
    private static final int AUDIO_REQUEST = 1;
    private static final int FILE_REQUEST = 2;
    private static final String STATE_ACCESS_LOGIN = "accessLoginInProgress";

    /** Where a main-frame navigation belongs. */
    private enum Navigation {
        /** Load in this WebView (hosting domain, Access, or the SSO round trip). */
        STAY,
        /** Open in a Chrome Custom Tab window over the app. */
        CUSTOM_TAB,
        /** Hand to the system handler for a non-http(s) scheme. */
        SYSTEM,
        /** Refused outright (cleartext in-scope host, malformed URL). */
        BLOCK
    }

    private WebView webView;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest pendingAudio;
    private OnBackInvokedCallback backCallback;
    private String hostingHost;
    // The transient SSO window: set when a navigation enters the Access login
    // (`/user/login` or a `*.cloudflareaccess.com` host), which allows the
    // identity provider's hosts to load here too, and cleared when the round
    // trip lands back on the hosting host. Without it, an out-of-scope IdP
    // host would be kicked to a Custom Tab mid-login and the Access cookie
    // would never reach this WebView.
    private boolean accessLoginInProgress;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        keepBelowSystemBars();
        hostingHost = Uri.parse(getString(R.string.start_url)).getHost();
        if (savedInstanceState != null) {
            accessLoginInProgress = savedInstanceState.getBoolean(STATE_ACCESS_LOGIN, false);
        }

        webView = new WebView(this);
        setContentView(webView);

        // Apps targeting SDK 36 are no longer called back through
        // onBackPressed on Android 16, so the gesture is registered with the
        // platform dispatcher. The onBackPressed override stays as the
        // API 24-32 path.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            backCallback = this::handleBack;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, backCallback);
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
                Navigation navigation = classify(request.getUrl());
                if (navigation == Navigation.STAY) {
                    return false;
                }
                performNavigation(navigation, request.getUrl());
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                // Safety net for server redirects, which can bypass
                // shouldOverrideUrlLoading: a page that nevertheless starts
                // out of scope is stopped and handed out before it can
                // replace the app, and the previous page is restored.
                Uri uri = url == null ? null : Uri.parse(url);
                Navigation navigation = classify(uri);
                if (navigation != Navigation.STAY) {
                    view.stopLoading();
                    performNavigation(navigation, uri);
                    leaveInterceptedPage();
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
                        Navigation navigation = classify(url);
                        childView.post(() -> destroyWindow(childView));
                        if (navigation == Navigation.STAY) {
                            if (webView != null) {
                                webView.loadUrl(url.toString());
                            }
                        } else {
                            performNavigation(navigation, url);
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

        webView.loadUrl(getString(R.string.start_url));
    }

    /**
     * Classifies a main-frame navigation and maintains the SSO window state.
     *
     * The hosting host and every `*.cloudflareaccess.com` host stay in the
     * WebView over https. Entering the Access login (`/user/login` on the
     * hosting host, or any Access host) opens the transient SSO window in
     * which the identity provider's https hosts may load here as well; it
     * closes when the round trip lands back on the hosting host. Anything
     * else http(s) outside that window belongs in a Custom Tab, cleartext
     * to an in-scope host is refused, and non-http(s) schemes go to the
     * system handler for the scheme.
     */
    private Navigation classify(Uri uri) {
        if (uri == null || uri.getScheme() == null) {
            return Navigation.BLOCK;
        }
        String scheme = uri.getScheme();
        if ("about".equalsIgnoreCase(scheme)) {
            return Navigation.STAY;
        }
        if (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme)) {
            return Navigation.SYSTEM;
        }
        boolean https = "https".equalsIgnoreCase(scheme);
        if (https && isAccessHost(uri)) {
            accessLoginInProgress = true;
            return Navigation.STAY;
        }
        if (isHostingHost(uri)) {
            if (!https) {
                return Navigation.BLOCK;
            }
            if (isAccessLoginPath(uri)) {
                accessLoginInProgress = true;
            } else if (accessLoginInProgress) {
                // Landing back on the hosting host outside the login entry
                // point ends the round trip — completed, or backed out of.
                accessLoginInProgress = false;
            }
            return Navigation.STAY;
        }
        if (isAccessHost(uri)) {
            // Cleartext to an Access host.
            return Navigation.BLOCK;
        }
        if (accessLoginInProgress && https) {
            // Inside the SSO round trip: the identity provider's host.
            return Navigation.STAY;
        }
        return Navigation.CUSTOM_TAB;
    }

    private boolean isHostingHost(Uri uri) {
        return hostingHost != null && hostingHost.equalsIgnoreCase(uri.getHost());
    }

    private boolean isAccessHost(Uri uri) {
        String host = uri.getHost();
        if (host == null) {
            return false;
        }
        String lower = host.toLowerCase(Locale.ROOT);
        return lower.equals("cloudflareaccess.com") || lower.endsWith(".cloudflareaccess.com");
    }

    private boolean isAccessLoginPath(Uri uri) {
        String path = uri.getPath();
        return "/user/login".equals(path) || (path != null && path.startsWith("/user/login/"));
    }

    /** Acts on a non-STAY classification; STAY and BLOCK load nothing extra. */
    private void performNavigation(Navigation navigation, Uri uri) {
        if (uri == null) {
            return;
        }
        switch (navigation) {
            case CUSTOM_TAB:
                launchExternal(uri);
                break;
            case SYSTEM:
                launchSystemIntent(uri);
                break;
            default:
                break;
        }
    }

    /**
     * Opens an out-of-scope http(s) link in a Chrome Custom Tab: a separate
     * browser window over this activity, whose Back returns here with the
     * app's page untouched. Falls back to a plain browser intent when no
     * Custom Tab provider can take it.
     */
    private void launchExternal(Uri uri) {
        try {
            new CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(this, uri);
        } catch (ActivityNotFoundException ignored) {
            launchSystemIntent(uri);
        }
    }

    private void launchSystemIntent(Uri uri) {
        Intent intent = new Intent(Intent.ACTION_VIEW, uri);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            startActivity(intent);
        } catch (ActivityNotFoundException ignored) {
            // No handler for a tg:/mailto: link is a dead end, not a crash.
        }
    }

    /**
     * Leaves a page the onPageStarted safety net intercepted: back to the
     * page before it, or to the start URL when there is none.
     */
    private void leaveInterceptedPage() {
        if (webView != null && webView.copyBackForwardList().getCurrentIndex() > 0) {
            webView.evaluateJavascript("history.back()", null);
            return;
        }
        if (webView != null) {
            webView.loadUrl(getString(R.string.start_url));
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

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        outState.putBoolean(STATE_ACCESS_LOGIN, accessLoginInProgress);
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
     * `window.__pigeongramBack` is the same traversal as its own back button:
     * it answers 1 when it moved, 0 when the chat list is the root, and is
     * absent on the login screen or a web build older than the seam.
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
