package com.shovon.officetracker;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;

/** Receives the result of an in-app update session. If Android needs the user to confirm, shows the confirm screen. */
public class InstallResultReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null) {
                confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                try { context.startActivity(confirm); } catch (Exception ignored) {}
                // from the background Android may block the screen: also show a notification to finish it
                if (intent.getBooleanExtra("background", false)) {
                    try {
                        android.app.NotificationManager nm = (android.app.NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
                        if (nm != null) {
                            if (android.os.Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(new android.app.NotificationChannel("app_update", "App updates", android.app.NotificationManager.IMPORTANCE_DEFAULT));
                            android.app.PendingIntent pi = android.app.PendingIntent.getActivity(context, 7704, confirm, android.app.PendingIntent.FLAG_UPDATE_CURRENT | (android.os.Build.VERSION.SDK_INT >= 23 ? android.app.PendingIntent.FLAG_IMMUTABLE : 0));
                            nm.notify(7704, new androidx.core.app.NotificationCompat.Builder(context, "app_update")
                                .setSmallIcon(R.drawable.ic_stat_notify)
                                .setContentTitle("🆕 FacultyDay update ready")
                                .setContentText("Tap to finish installing the new version")
                                .setContentIntent(pi).setAutoCancel(true).build());
                        }
                    } catch (Exception ignored) {}
                }
            }
        } else if (status != PackageInstaller.STATUS_SUCCESS) {
            String msg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
            context.getSharedPreferences("ott_update", Context.MODE_PRIVATE).edit().putString("lastError", msg == null ? ("status " + status) : msg).apply();
        }
    }
}
