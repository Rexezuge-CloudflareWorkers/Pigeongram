package __PACKAGE_ID__;

import android.app.Activity;
import android.graphics.Color;
import android.os.Build;
import android.view.Window;
import android.view.WindowManager;

import androidx.core.view.WindowInsetsControllerCompat;

/** Paints the native system bars with the theme surface the SPA reports. */
final class ShellAppearance {
    private ShellAppearance() {}

    static void apply(Activity activity, boolean dark, String colorHex) {
        int color;
        try {
            color = Color.parseColor(colorHex);
        } catch (IllegalArgumentException ignored) {
            return;
        }
        Window window = activity.getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setStatusBarColor(color);
        window.setNavigationBarColor(color);
        // Android 15's edge-to-edge system bars show the decor behind the
        // padded WebView, where setStatusBarColor is no longer enough.
        window.getDecorView().setBackgroundColor(color);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setNavigationBarContrastEnforced(false);
        }
        WindowInsetsControllerCompat controller =
                new WindowInsetsControllerCompat(window, window.getDecorView());
        controller.setAppearanceLightStatusBars(!dark);
        controller.setAppearanceLightNavigationBars(!dark);
    }
}
