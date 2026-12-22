package com.shovon.officetracker;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;
import android.widget.RemoteViews;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** Punch timer shown in the notification bar and on the home-screen widget. */
public class TimerStatus {
    static final String PREF = "fd_timer";
    static final int NID = 7801;
    static final String CH = "punch_timer_live";

    static SharedPreferences p(Context c) { return c.getSharedPreferences(PREF, Context.MODE_PRIVATE); }

    static PendingIntent deep(Context c, String what, int req) {
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("facultyday://" + what));
        i.setPackage(c.getPackageName());
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, req, i, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
    }

    static String hm(long min) { if (min < 0) min = 0; return (min / 60) + "h " + String.format(Locale.US, "%02d", min % 60) + "m"; }
    static String t12(long ms) { return new SimpleDateFormat("h:mm a", Locale.US).format(new Date(ms)); }

    /** Re-draw notification + widgets from saved state. */
    static void refresh(Context c) {
        try { notif(c); } catch (Exception ignored) {}
        try { widgets(c); } catch (Exception ignored) {}
    }

    static void notif(Context c) {
        SharedPreferences s = p(c);
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        long in = s.getLong("activeIn", 0);
        if (in <= 0 || !s.getBoolean("showNotif", true) || !NotificationManagerCompat.from(c).areNotificationsEnabled()) { nm.cancel(NID); return; }
        if (Build.VERSION.SDK_INT >= 26) {
            try { nm.deleteNotificationChannel("punch_timer"); } catch (Exception ignored) {}
            NotificationChannel ch = new NotificationChannel(CH, "Punch timer", NotificationManager.IMPORTANCE_DEFAULT);
            ch.setSound(null, null); ch.enableVibration(false); ch.setShowBadge(false); nm.createNotificationChannel(ch);
        }
        long need = s.getLong("needMin", 0); String lbl = s.getString("label", "");
        String title = "⏱ Punched in at " + t12(in);
        String sub = need > 0 ? "Need today " + hm(need) + (lbl.isEmpty() ? "" : " · " + lbl) : "Timer is running";
        long base = SystemClock.elapsedRealtime() - (System.currentTimeMillis() - in);
        String task = taskLine(c, s);
        RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.notif_timer);
        rv.setTextViewText(R.id.n_title, title); rv.setTextViewText(R.id.n_sub, sub);
        rv.setTextViewText(R.id.n_task, task);
        rv.setViewVisibility(R.id.n_task, task.isEmpty() ? android.view.View.GONE : android.view.View.VISIBLE);
        rv.setChronometer(R.id.n_chrono, base, null, true);
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CH)
            .setSmallIcon(R.drawable.ic_stat_notify)
            .setContentTitle(title).setContentText(task.isEmpty() ? sub : task.replace("\n", " · "))
            .setCustomContentView(rv).setCustomBigContentView(rv)
            .setStyle(new NotificationCompat.DecoratedCustomViewStyle())
            .setWhen(in).setShowWhen(true).setUsesChronometer(true)
            .setOngoing(true).setOnlyAlertOnce(true).setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setCategory("stopwatch")
            .setContentIntent(deep(c, "open", 7811))
            .addAction(0, "Punch out", deep(c, "punch", 7812))
            .setDeleteIntent(PendingIntent.getBroadcast(c, 7813, new Intent(c, TimerRepostReceiver.class), PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0)));
        nm.notify(NID, b.build());
    }

    /** "Now: … ends 12:00 PM · Next: … starts 1:00 PM" from today's classes / exam duties; re-drawn at the next change. */
    static String taskLine(Context c, SharedPreferences s) {
        String out = "";
        try {
            org.json.JSONArray a = new org.json.JSONArray(s.getString("tasks", "[]"));
            long now = System.currentTimeMillis(), wake = 0;
            String run = "", next = "";
            for (int i = 0; i < a.length(); i++) {
                org.json.JSONObject o = a.getJSONObject(i);
                long st = o.optLong("s"), en = o.optLong("e"); String t = o.optString("t");
                if (run.isEmpty() && en > 0 && st <= now && en > now) { run = t + " ends " + t12(en); if (wake == 0 || en < wake) wake = en; }
                else if (next.isEmpty() && st > now) { next = t + " starts " + t12(st); if (wake == 0 || st < wake) wake = st; }
            }
            if (!run.isEmpty()) out = "▶ " + run;
            if (!next.isEmpty()) out += (out.isEmpty() ? "" : "\n") + "⏭ Next: " + next;
            android.app.AlarmManager am = (android.app.AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
            PendingIntent pi = PendingIntent.getBroadcast(c, 7814, new Intent(c, TimerRepostReceiver.class), PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
            if (am != null) {
                am.cancel(pi);
                if (wake > now) {
                    if (Build.VERSION.SDK_INT >= 23) am.setAndAllowWhileIdle(android.app.AlarmManager.RTC_WAKEUP, wake + 1000, pi);
                    else am.set(android.app.AlarmManager.RTC_WAKEUP, wake + 1000, pi);
                }
            }
        } catch (Exception ignored) {}
        return out;
    }

    static void widgets(Context c) {
        AppWidgetManager am = AppWidgetManager.getInstance(c);
        int[] ids = am.getAppWidgetIds(new ComponentName(c, PunchWidget.class));
        if (ids == null || ids.length == 0) return;
        SharedPreferences s = p(c);
        long in = s.getLong("activeIn", 0), need = s.getLong("needMin", 0), done = s.getLong("doneMin", 0);
        String day = s.getString("day", ""), today = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
        if (!today.equals(day)) { done = 0; }
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_punch);
        if (in > 0) {
            long base = SystemClock.elapsedRealtime() - (System.currentTimeMillis() - in);
            v.setChronometer(R.id.w_chrono, base, null, true);
            v.setViewVisibility(R.id.w_chrono, android.view.View.VISIBLE);
            v.setViewVisibility(R.id.w_state, android.view.View.GONE);
            v.setTextViewText(R.id.w_sub, "In " + t12(in) + (need > 0 ? " · need " + hm(need) : ""));
            v.setTextViewText(R.id.w_btn, "■  Punch Out");
            v.setInt(R.id.w_btn, "setBackgroundResource", R.drawable.widget_btn_out);
        } else {
            v.setChronometer(R.id.w_chrono, SystemClock.elapsedRealtime(), null, false);
            v.setViewVisibility(R.id.w_chrono, android.view.View.GONE);
            v.setViewVisibility(R.id.w_state, android.view.View.VISIBLE);
            v.setTextViewText(R.id.w_state, done > 0 ? hm(done) : "Not punched in");
            v.setTextViewText(R.id.w_sub, done > 0 ? "Done today" : "Tap to start your day");
            v.setTextViewText(R.id.w_btn, done > 0 ? "↻  Punch Out" : "▶  Punch In");
            v.setInt(R.id.w_btn, "setBackgroundResource", done > 0 ? R.drawable.widget_btn_out : R.drawable.widget_btn_in);
        }
        v.setOnClickPendingIntent(R.id.w_btn, deep(c, "punch", 7821));
        v.setOnClickPendingIntent(R.id.w_root, deep(c, "open", 7822));
        v.setOnClickPendingIntent(R.id.w_note, deep(c, "note", 7823));
        am.updateAppWidget(ids, v);
    }
}
