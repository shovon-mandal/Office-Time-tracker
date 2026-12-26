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

    /** Current task (ends at runEnd) and next task, worked out from the list the app sends. */
    static class Tasks { long runEnd = 0; String runKind = ""; String runTxt = ""; String next = ""; }

    static String kindName(String k) { return "duty".equals(k) ? "Duty" : "class".equals(k) ? "Class" : ""; }

    static void notif(Context c) {
        SharedPreferences s = p(c);
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        long in = s.getLong("activeIn", 0);
        boolean punched = in > 0 && s.getBoolean("showNotif", true);
        if (!NotificationManagerCompat.from(c).areNotificationsEnabled()) { nm.cancel(NID); return; }
        Tasks t = tasks(c, s, punched);
        boolean hasTask = t.runEnd > 0 || !t.next.isEmpty();
        if (!punched && (!hasTask || !s.getBoolean("nbAlways", false))) { nm.cancel(NID); return; }
        if (Build.VERSION.SDK_INT >= 26) {
            try { nm.deleteNotificationChannel("punch_timer"); } catch (Exception ignored) {}
            NotificationChannel ch = new NotificationChannel(CH, "Punch timer", NotificationManager.IMPORTANCE_DEFAULT);
            ch.setSound(null, null); ch.enableVibration(false); ch.setShowBadge(false); nm.createNotificationChannel(ch);
        }
        long need = s.getLong("needMin", 0); String lbl = s.getString("label", "");
        String title = punched ? "⏱ Punched in at " + t12(in) : "FacultyDay";
        String sub = punched ? (need > 0 && s.getBoolean("nbNeed", true) ? "Need today " + hm(need) + (lbl.isEmpty() ? "" : " · " + lbl) : "Timer is running") : "";
        String extra = punched ? s.getString("extra", "") : "";
        // one short line: "Duty ends in 19:58 · Next class 302 · 1:00 PM" (the countdown ticks by itself)
        String left = "", right = "";
        boolean cd = t.runEnd > 0 && Build.VERSION.SDK_INT >= 24;
        if (t.runEnd > 0) { left = "▶ " + t.runTxt + (cd ? " ends in " : " ends " + t12(t.runEnd)); }
        String plain = (t.runEnd > 0 ? t.runTxt + " ends " + t12(t.runEnd) : "") + (t.runEnd > 0 && !t.next.isEmpty() ? " · " : "") + t.next;
        RemoteViews small = view(c, title, sub, hasTask, cd, t.runEnd, left, t.next, "", punched, in, true);
        RemoteViews big = view(c, title, sub, hasTask, cd, t.runEnd, left, t.next, extra, punched, in, false);
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CH)
            .setSmallIcon(R.drawable.ic_stat_notify)
            .setContentTitle(title).setContentText(hasTask ? plain : sub)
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

    static RemoteViews view(Context c, String title, String sub, boolean hasTask, boolean cd, long runEnd, String left, String next, String extra, boolean punched, long in, boolean folded) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.notif_timer);
        v.setTextViewText(R.id.n_title, title);
        v.setTextViewText(R.id.n_sub, sub);
        // The first line is always "Punched in at 9:05 AM" with the running time beside it; never hide it for a task.
        // Then "Duty ends in 19:58" (ticking) and "Next duty 304 · tomorrow 10:30 AM". Folded there is room for three
        // short lines, so only "Need today" steps aside when a task is shown.
        v.setViewVisibility(R.id.n_title, punched || !folded || runEnd == 0 || next.isEmpty() ? android.view.View.VISIBLE : android.view.View.GONE);
        boolean showSub = !sub.isEmpty() && (!folded || !hasTask);
        v.setViewVisibility(R.id.n_sub, showSub ? android.view.View.VISIBLE : android.view.View.GONE);
        v.setViewVisibility(R.id.n_trow, runEnd > 0 ? android.view.View.VISIBLE : android.view.View.GONE);
        v.setTextViewText(R.id.n_tl, left);
        v.setTextViewText(R.id.n_tr, "");
        v.setTextViewText(R.id.n_next, next);
        v.setViewVisibility(R.id.n_next, next.isEmpty() ? android.view.View.GONE : android.view.View.VISIBLE);
        if (cd && Build.VERSION.SDK_INT >= 24) {
            v.setChronometer(R.id.n_tcd, SystemClock.elapsedRealtime() + (runEnd - System.currentTimeMillis()), null, true);
            v.setChronometerCountDown(R.id.n_tcd, true);
            v.setViewVisibility(R.id.n_tcd, android.view.View.VISIBLE);
        } else v.setViewVisibility(R.id.n_tcd, android.view.View.GONE);
        // folded with three lines: a little smaller and not scaled by the phone's font size, so the last line is not cut off
        boolean tight = folded && punched && runEnd > 0 && !next.isEmpty();
        int unit = tight ? android.util.TypedValue.COMPLEX_UNIT_DIP : android.util.TypedValue.COMPLEX_UNIT_SP;
        v.setTextViewTextSize(R.id.n_title, unit, tight ? 13 : 14);
        for (int id : new int[]{R.id.n_tl, R.id.n_tcd, R.id.n_next}) v.setTextViewTextSize(id, unit, tight ? 11 : 12);
        v.setTextViewText(R.id.n_task, extra);
        v.setViewVisibility(R.id.n_task, extra.isEmpty() ? android.view.View.GONE : android.view.View.VISIBLE);
        if (punched) v.setChronometer(R.id.n_chrono, SystemClock.elapsedRealtime() - (System.currentTimeMillis() - in), null, true);
        // set both ways: Android re-uses the shown view, so a time hidden before punch in would stay hidden after it
        v.setViewVisibility(R.id.n_chrono, punched ? android.view.View.VISIBLE : android.view.View.GONE);
        return v;
    }

    /** Running / next class or exam duty from the app's list; re-drawn when one ends or starts. */
    static Tasks tasks(Context c, SharedPreferences s, boolean punched) {
        Tasks r = new Tasks();
        try {
            org.json.JSONArray a = new org.json.JSONArray(s.getString("tasks", "[]"));
            long now = System.currentTimeMillis(), wake = 0;
            String today = new SimpleDateFormat("yyyyMMdd", Locale.US).format(new Date(now));
            boolean wantNow = s.getBoolean("nbNow", true), wantNext = s.getBoolean("nbNext", true);
            for (int i = 0; i < a.length(); i++) {
                org.json.JSONObject o = a.getJSONObject(i);
                long st = o.optLong("s"), en = o.optLong("e");
                String k = o.optString("k"), room = o.optString("r"), txt = o.optString("t");
                if (en > 0 && st <= now && en > now) {
                    if (wake == 0 || en < wake) wake = en;
                    if (wantNow && r.runEnd == 0) { r.runEnd = en; r.runKind = k; r.runTxt = kindName(k).isEmpty() ? (txt.isEmpty() ? "Now" : txt) : kindName(k); }
                } else if (st > now) {
                    if (wake == 0 || st < wake) wake = st;
                    boolean sameDay = today.equals(new SimpleDateFormat("yyyyMMdd", Locale.US).format(new Date(st)));
                    if (wantNext && r.next.isEmpty() && (punched || sameDay)) {
                        String what = kindName(k).isEmpty() ? "task: " + (txt.isEmpty() ? "reminder" : txt) : kindName(k).toLowerCase(Locale.US) + (room.isEmpty() ? "" : " " + room);
                        r.next = "Next " + what + " · " + (sameDay ? "" : "tomorrow ") + t12(st);
                    }
                }
            }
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
        return r;
    }

    static void widgets(Context c) {
        AppWidgetManager am = AppWidgetManager.getInstance(c);
        int[] ids = am.getAppWidgetIds(new ComponentName(c, PunchWidget.class));
        if (ids == null || ids.length == 0) return;
        SharedPreferences s = p(c);
        long in = s.getLong("activeIn", 0), need = s.getLong("needMin", 0), done = s.getLong("doneMin", 0);
        String day = s.getString("day", ""), today = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
        if (!today.equals(day)) { done = 0; }
        org.json.JSONObject off = null; // today is a holiday / leave / weekend: no punch needed
        try { off = new org.json.JSONObject(s.getString("offDays", "{}")).optJSONObject(today); } catch (Exception ignored) {}
        boolean isOff = in <= 0 && done <= 0 && off != null;
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_punch);
        v.setTextColor(R.id.w_btn, isOff ? 0xFFFFFFFF : 0xFF0B1020);
        if (in > 0) {
            long base = SystemClock.elapsedRealtime() - (System.currentTimeMillis() - in);
            v.setChronometer(R.id.w_chrono, base, null, true);
            v.setViewVisibility(R.id.w_chrono, android.view.View.VISIBLE);
            v.setViewVisibility(R.id.w_state, android.view.View.GONE);
            v.setTextViewText(R.id.w_sub, "In " + t12(in) + (need > 0 ? " · need " + hm(need) : ""));
            v.setTextViewText(R.id.w_btn, "■  Punch Out");
            v.setInt(R.id.w_btn, "setBackgroundResource", R.drawable.widget_btn_out);
        } else if (isOff) {
            String why = off.optString("r");
            v.setChronometer(R.id.w_chrono, SystemClock.elapsedRealtime(), null, false);
            v.setViewVisibility(R.id.w_chrono, android.view.View.GONE);
            v.setViewVisibility(R.id.w_state, android.view.View.VISIBLE);
            v.setTextViewText(R.id.w_state, off.optString("t", "Holiday"));
            v.setTextViewText(R.id.w_sub, why.isEmpty() ? "No punch needed today" : why);
            v.setTextViewText(R.id.w_btn, "Open app");
            v.setInt(R.id.w_btn, "setBackgroundResource", R.drawable.widget_btn_off);
        } else {
            v.setChronometer(R.id.w_chrono, SystemClock.elapsedRealtime(), null, false);
            v.setViewVisibility(R.id.w_chrono, android.view.View.GONE);
            v.setViewVisibility(R.id.w_state, android.view.View.VISIBLE);
            v.setTextViewText(R.id.w_state, done > 0 ? hm(done) : "Not punched in");
            v.setTextViewText(R.id.w_sub, done > 0 ? "Done today" : "Tap to start your day");
            v.setTextViewText(R.id.w_btn, done > 0 ? "↻  Punch Out" : "▶  Punch In");
            v.setInt(R.id.w_btn, "setBackgroundResource", done > 0 ? R.drawable.widget_btn_out : R.drawable.widget_btn_in);
        }
        v.setOnClickPendingIntent(R.id.w_btn, isOff ? deep(c, "open", 7822) : deep(c, "punch", 7821));
        v.setOnClickPendingIntent(R.id.w_root, deep(c, "open", 7822));
        v.setOnClickPendingIntent(R.id.w_note, deep(c, "note", 7823));
        am.updateAppWidget(ids, v);
        midnight(c, ids);
    }

    /** Re-draw the widget just after midnight, when a holiday / leave / weekend starts or ends. */
    static void midnight(Context c, int[] ids) {
        android.app.AlarmManager al = (android.app.AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (al == null) return;
        java.util.Calendar d = java.util.Calendar.getInstance();
        d.add(java.util.Calendar.DAY_OF_MONTH, 1);
        d.set(java.util.Calendar.HOUR_OF_DAY, 0); d.set(java.util.Calendar.MINUTE, 0); d.set(java.util.Calendar.SECOND, 5);
        Intent i = new Intent(c, PunchWidget.class).setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE).putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids);
        al.set(android.app.AlarmManager.RTC, d.getTimeInMillis(), PendingIntent.getBroadcast(c, 7824, i, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0)));
    }
}
