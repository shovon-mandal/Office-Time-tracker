package com.shovon.officetracker;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Fires at the daily backup time, and after reboot / app update re-arms the alarm. */
public class BackupReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String a = intent.getAction();
        if (BackupScheduler.ACTION.equals(a)) {
            final PendingResult pr = goAsync();
            final Context c = context.getApplicationContext();
            new Thread(new Runnable() {
                @Override
                public void run() {
                    try {
                        BackupScheduler.backupNow(c);
                    } catch (Exception e) {
                        BackupScheduler.prefs(c).edit().putString("lastError", String.valueOf(e.getMessage())).apply();
                    } finally {
                        BackupScheduler.schedule(c);
                        pr.finish();
                    }
                }
            }).start();
        } else {
            BackupScheduler.schedule(context);
        }
    }
}
