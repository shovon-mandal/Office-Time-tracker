package com.shovon.officetracker;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.os.Build;
import androidx.core.app.NotificationCompat;

/** Fires at the daily backup time, and after reboot / app update re-arms the alarm. */
public class BackupReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String a = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(a) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)) TimerStatus.refresh(context.getApplicationContext());
        if (AutoUpdate.ACTION.equals(a)) {
            final PendingResult pr = goAsync();
            final Context c = context.getApplicationContext();
            new Thread(new Runnable() {
                @Override
                public void run() {
                    try { AutoUpdate.checkAndInstall(c); } finally { pr.finish(); }
                }
            }).start();
            return;
        }
        if (BackupScheduler.ACTION.equals(a)) {
            final PendingResult pr = goAsync();
            final Context c = context.getApplicationContext();
            new Thread(new Runnable() {
                @Override
                public void run() {
                    try {
                        DriveBackup.enqueue(c);
                        if (BackupScheduler.prefs(c).getBoolean("enabled", true)) BackupScheduler.backupNow(c);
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
            AutoUpdate.schedule(context);
            if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)) notifyUpdated(context);
        }
    }

    private void notifyUpdated(Context c) {
        try {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(new NotificationChannel("app_update", "App updates", NotificationManager.IMPORTANCE_DEFAULT));
            Intent open = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
            if (open == null) return;
            open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            PendingIntent pi = PendingIntent.getActivity(c, 7702, open, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
            String ver = "";
            try { ver = " " + c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName; } catch (Exception ignored) {}
            NotificationCompat.Builder b = new NotificationCompat.Builder(c, "app_update")
                .setSmallIcon(R.drawable.ic_stat_notify)
                .setContentTitle("✅ FacultyDay updated" + ver)
                .setContentText("Tap to open the app")
                .setContentIntent(pi)
                .setAutoCancel(true);
            nm.notify(7702, b.build());
        } catch (Exception ignored) {}
    }
}
