package __PACKAGE_ID__;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

import androidx.browser.customtabs.CustomTabsIntent;

import java.util.Locale;

/**
The shell's navigation policy and the transient Cloudflare Access login window.
Keeping it apart from the activity makes the main-frame rules testable by
inspection and keeps the WebView lifecycle code focused.
*/
final class ShellNavigation {
    enum Navigation {
        /** Load in this WebView (hosting domain, Access, or the SSO round trip). */
        STAY,
        /** Open in a Chrome Custom Tab window over the app. */
        CUSTOM_TAB,
        /** Hand to the system handler for a non-http(s) scheme. */
        SYSTEM,
        /** Refused outright (cleartext in-scope host, malformed URL). */
        BLOCK
    }

    private static final String STATE_ACCESS_LOGIN = "accessLoginInProgress";

    private final Activity activity;
    private final String hostingHost;
    private boolean accessLoginInProgress;

    ShellNavigation(Activity activity, String hostingHost, boolean accessLoginInProgress) {
        this.activity = activity;
        this.hostingHost = hostingHost;
        this.accessLoginInProgress = accessLoginInProgress;
    }

    void saveInstanceState(Bundle outState) {
        outState.putBoolean(STATE_ACCESS_LOGIN, accessLoginInProgress);
    }

    Navigation classify(Uri uri) {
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
        if (https && hasDefaultHttpsPort(uri) && isAccessHost(uri)) {
            accessLoginInProgress = true;
            return Navigation.STAY;
        }
        if (isHostingHost(uri)) {
            if (!https) {
                return Navigation.BLOCK;
            }
            if (!hasDefaultHttpsPort(uri)) {
                return Navigation.CUSTOM_TAB;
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

    private static boolean hasDefaultHttpsPort(Uri uri) {
        int port = uri.getPort();
        return port == -1 || port == 443;
    }

    /** Whether a URL is the deployed origin over its default HTTPS port. */
    boolean isHostingOrigin(Uri uri) {
        if (uri == null || uri.getUserInfo() != null || !"https".equalsIgnoreCase(uri.getScheme())) {
            return false;
        }
        return isHostingHost(uri) && hasDefaultHttpsPort(uri);
    }

    /** Validates the page's share target before native downloads a file. */
    boolean isAllowedShareFile(Uri uri) {
        if (!isHostingOrigin(uri) || uri.getFragment() != null) {
            return false;
        }
        return "/user/file".equals(uri.getPath());
    }

    /** Validates an incoming App Link or notification deep link. */
    boolean isAllowedAppLink(Uri uri) {
        return isHostingOrigin(uri);
    }

    void performNavigation(Navigation navigation, Uri uri) {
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

    private void launchExternal(Uri uri) {
        try {
            new CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(activity, uri);
        } catch (ActivityNotFoundException ignored) {
            launchSystemIntent(uri);
        }
    }

    private void launchSystemIntent(Uri uri) {
        Intent intent = new Intent(Intent.ACTION_VIEW, uri);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            activity.startActivity(intent);
        } catch (ActivityNotFoundException ignored) {
            // No handler for a tg:/mailto: link is a dead end, not a crash.
        }
    }
}
