package com.shovon.officetracker;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** If the user swipes the punch timer away, put it back while still punched in. */
public class TimerRepostReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        final Context c = context.getApplicationContext();
        new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(new Runnable() {
            @Override public void run() { try { TimerStatus.notif(c); } catch (Exception ignored) {} }
        }, 400);
    }
}
