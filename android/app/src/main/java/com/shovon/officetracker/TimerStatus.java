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
        boolean punched = in > 0 && s.getBoolean("showNotif", true);
        if (!NotificationManagerCompat.from(c).areNotificationsEnabled()) { nm.cancel(NID); return; }
        String task = taskLine(c, s, punched);
        StringBuilder more = new StringBuilder();
        if (!task.isEmpty()) more.append(task);
        String extra = s.getString("extra", "");
        if (punched && !extra.isEmpty()) { if (more.length() > 0) more.append("\n"); more.append(extra); }
        if (!punched && (task.isEmpty() || !s.getBoolean("nbAlways", false))) { nm.cancel(NID); return; }
        if (Build.VERSION.SDK_INT >= 26) {
            try { nm.deleteNotificationChannel("punch_timer"); } catch (Exception ignored) {}
            NotificationChannel ch = new NotificationChannel(CH, "Punch timer", NotificationManager.IMPORTANCE_DEFAULT);
            ch.setSound(null, null); ch.enableVibration(false); ch.setShowBadge(false); nm.createNotificationChannel(ch);
        }
        long need = s.getLong("needMin", 0); String lbl = s.getString("label", "");
        String title, sub;
        if (punched) {
            title = "⏱ Punched in at " + t12(in);
            sub = need > 0 && s.getBoolean("nbNeed", true) ? "Need today " + hm(need) + (lbl.isEmpty() ? "" : " · " + lbl) : "Timer is running";
        } else {
            String[] ls = task.split("\n", 2);
            title = ls[0]; sub = ls.length > 1 ? ls[1] : "";
            more.setLength(0);
        }
        String body = more.toString();
        String oneLine = body.isEmpty() ? sub : body.replace("\n", " · ");
        // folded: title + one line (current / next first); opened: every line
        RemoteViews small = new RemoteViews(c.getPackageName(), R.layout.notif_timer);
        small.setTextViewText(R.id.n_title, title);
        small.setTextViewText(R.id.n_sub, punched ? oneLine : sub);
        small.setInt(R.id.n_sub, "setMaxLines", 1);
        small.setViewVisibility(R.id.n_task, android.view.View.GONE);
        RemoteViews big = new RemoteViews(c.getPackageName(), R.layout.notif_timer);
        big.setTextViewText(R.id.n_title, title); big.setTextViewText(R.id.n_sub, sub);
        big.setInt(R.id.n_sub, "setMaxLines", 3);
        big.setTextViewText(R.id.n_task, body);
        big.setViewVisibility(R.id.n_task, body.isEmpty() ? android.view.View.GONE : android.view.View.VISIBLE);
        if (punched) {
            long base = SystemClock.elapsedRealtime() - (System.currentTimeMillis() - in);
            small.setChronometer(R.id.n_chrono, base, null, true); big.setChronometer(R.id.n_chrono, base, null, true);
        } else {
            small.setViewVisibility(R.id.n_chrono, android.view.View.GONE); big.setViewVisibility(R.id.n_chrono, android.view.View.GONE);
        }
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CH)
            .setSmallIcon(R.drawable.ic_stat_notify)
            .setContentTitle(title).setContentText(punched ? oneLine : sub)
            .setStyle(new NotificationCompat.DecoratedCustomViewStyle())
            .setCustomContentView(small).setCustomBigContentView(big)
            .setOnlyAlertOnce(true).setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setContentIntent(deep(c, "open", 7811));
        if (punched) {
            b.setWhen(in).setShowWhen(true).setUsesChronometer(true).setOngoing(true).setCategory("stopwatch")
             .addAction(0, "Punch out", deep(c, "punch", 7812))
             .setDeleteIntent(PendingIntent.getBroadcast(c, 7813, new Intent(c, TimerRepostReceiver.class), PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0)));
        } else {
            b.setShowWhen(false).setOngoing(false).addAction(0, "Punch in", deep(c, "punch", 7812));
        }
        nm.notify(NID, b.build());
    }

    /** "▶ … ends 12:00 PM" and "⏭ Next: … starts 1:00 PM" from today's classes / exam duties; re-drawn at the next change. */
    static String taskLine(Context c, SharedPreferences s, boolean punched) {
        String out = "";
        try {
            org.json.JSONArray a = new org.json.JSONArray(s.getString("tasks", "[]"));
            long now = System.currentTimeMillis(), wake = 0;
            String today = new SimpleDateFormat("yyyyMMdd", Locale.US).format(new Date(now));
            String run = "", next = "";
            for (int i = 0; i < a.length(); i++) {
                org.json.JSONObject o = a.getJSONObject(i);
                long st = o.optLong("s"), en = o.optLong("e"); String t = o.optString("t");
                if (en > 0 && st <= now && en > now) { if (run.isEmpty()) run = t + " ends " + t12(en); if (wake == 0 || en < wake) wake = en; }
                else if (st > now) {
                    if (wake == 0 || st < wake) wake = st;
                    boolean sameDay = today.equals(new SimpleDateFormat("yyyyMMdd", Locale.US).format(new Date(st)));
                    if (next.isEmpty() && (punched || sameDay)) next = t + " starts " + (sameDay ? "" : "tomorrow ") + t12(st);
                }
            }
            if (!run.isEmpty() && s.getBoolean("nbNow", true)) out = "▶ " + run;
            if (!next.isEmpty() && s.getBoolean("nbNext", true)) out += (out.isEmpty() ? "" : "\n") + "⏭ Next: " + next;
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
