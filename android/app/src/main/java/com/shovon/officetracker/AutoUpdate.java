package com.shovon.officetracker;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.os.Build;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Background auto update: every few hours (and after boot) checks GitHub for a newer release.
 * If there is one, it downloads the APK and installs it through PackageInstaller.
 * On Android 12+ the update is silent once FacultyDay installed itself before; otherwise Android asks once.
 */
public class AutoUpdate {
    static final String PREFS = "ott_update";
    static final String ACTION = "com.shovon.officetracker.AUTO_UPDATE";
    static final String REPO = "shovon-mandal/Office-Time-tracker";

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    public static void setEnabled(Context c, boolean on) {
        prefs(c).edit().putBoolean("auto", on).apply();
        schedule(c);
    }

    public static void schedule(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        Intent i = new Intent(c, BackupReceiver.class).setAction(ACTION);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getBroadcast(c, 7703, i, flags);
        am.cancel(pi);
        if (!prefs(c).getBoolean("auto", false)) return;
        long every = 4L * 60 * 60 * 1000;
        am.setInexactRepeating(AlarmManager.RTC, System.currentTimeMillis() + 30L * 60 * 1000, every, pi);
    }

    static int cmp(String a, String b) {
        String[] A = a.replaceFirst("^[vV]", "").split("\\."), B = b.replaceFirst("^[vV]", "").split("\\.");
        for (int i = 0; i < Math.max(A.length, B.length); i++) {
            int x = 0, y = 0;
            try { x = i < A.length ? Integer.parseInt(A[i].replaceAll("\\D", "")) : 0; } catch (Exception ignored) {}
            try { y = i < B.length ? Integer.parseInt(B[i].replaceAll("\\D", "")) : 0; } catch (Exception ignored) {}
            if (x != y) return x > y ? 1 : -1;
        }
        return 0;
    }

    /** Runs on a background thread. */
    public static void checkAndInstall(Context c) {
        SharedPreferences p = prefs(c);
        if (!p.getBoolean("auto", false)) return;
        if (Build.VERSION.SDK_INT >= 26 && !c.getPackageManager().canRequestPackageInstalls()) return;
        HttpURLConnection h = null;
        try {
            String cur = c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName;
            File vj = download(c, "https://github.com/" + REPO + "/releases/latest/download/version.json", "version.json");
            java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream(); FileInputStream fi = new FileInputStream(vj); byte[] bb = new byte[4096]; int k; while ((k = fi.read(bb)) > 0) bo.write(bb, 0, k); fi.close();
            String js = bo.toString("UTF-8");
            Matcher m = Pattern.compile("\"versionName\"\\s*:\\s*\"([\\d.]+)\"").matcher(js);
            if (!m.find()) return;
            String tag = "v" + m.group(1);
            p.edit().putLong("lastCheck", System.currentTimeMillis()).putString("latest", tag).apply();
            if (cur == null || cmp(tag, cur) <= 0) return;
            if (tag.equals(p.getString("triedTag", "")) && System.currentTimeMillis() - p.getLong("triedAt", 0) < 12L * 60 * 60 * 1000) return;
            p.edit().putString("triedTag", tag).putLong("triedAt", System.currentTimeMillis()).apply();
            File f = download(c, "https://github.com/" + REPO + "/releases/latest/download/FacultyDay.apk", "auto-update.apk");
            install(c, f);
        } catch (Exception e) {
            p.edit().putString("lastError", String.valueOf(e.getMessage())).apply();
        } finally {
            if (h != null) try { h.disconnect(); } catch (Exception ignored) {}
        }
    }

    static File download(Context c, String url, String name) throws Exception {
        File dir = new File(c.getCacheDir(), "updates");
        if (!dir.exists()) dir.mkdirs();
        File f = new File(dir, name);
        HttpURLConnection h = null;
        String u = url;
        int code = 0;
        for (int hop = 0; hop < 6; hop++) {
            h = (HttpURLConnection) new URL(u).openConnection();
            h.setInstanceFollowRedirects(false);
            h.setConnectTimeout(20000);
            h.setReadTimeout(30000);
            code = h.getResponseCode();
            if (code >= 300 && code < 400) {
                String loc = h.getHeaderField("Location");
                h.disconnect();
                if (loc == null) break;
                u = new URL(new URL(u), loc).toString();
                continue;
            }
            break;
        }
        if (code != 200) throw new Exception("HTTP " + code);
        InputStream in = h.getInputStream();
        FileOutputStream out = new FileOutputStream(f);
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        out.close();
        in.close();
        h.disconnect();
        return f;
    }

    static void install(Context c, File f) throws Exception {
        PackageInstaller installer = c.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(c.getPackageName());
        if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int sid = installer.createSession(params);
        PackageInstaller.Session session = installer.openSession(sid);
        try {
            OutputStream out = session.openWrite("base.apk", 0, f.length());
            FileInputStream in = new FileInputStream(f);
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            in.close();
            session.fsync(out);
            out.close();
            Intent cb = new Intent(c, InstallResultReceiver.class).putExtra("background", true);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            PendingIntent pi = PendingIntent.getBroadcast(c, sid, cb, flags);
            session.commit(pi.getIntentSender());
        } catch (Exception e) {
            session.abandon();
            throw e;
        } finally {
            session.close();
        }
    }
}
