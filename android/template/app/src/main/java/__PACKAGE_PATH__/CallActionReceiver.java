package __PACKAGE_ID__;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** The foreground call notification's End Call action. */
public final class CallActionReceiver extends BroadcastReceiver {
    static final String ACTION_END_CALL = "__PACKAGE_ID__.action.CALL_END";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !ACTION_END_CALL.equals(intent.getAction())) {
            return;
        }
        CallForegroundService.stop(context);
        ShellBridge.deliverCallEnd();
    }
}
