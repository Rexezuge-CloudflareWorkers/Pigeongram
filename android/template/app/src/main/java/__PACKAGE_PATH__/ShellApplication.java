package __PACKAGE_ID__;

import android.app.Application;

/** Initializes optional Firebase client configuration before FCM receives anything. */
public final class ShellApplication extends Application {
    @Override
    public void onCreate() {
        super.onCreate();
        NativePushManager.ensureFirebase(this);
    }
}
