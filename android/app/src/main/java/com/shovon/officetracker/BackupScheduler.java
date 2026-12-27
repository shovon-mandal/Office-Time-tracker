package com.shovon.officetracker;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;

import org.json.JSONObject;

import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;

/** Daily automatic backup (default 23:00) of the app data mirror into Documents/FacultyDay. */
public class BackupScheduler {
    static final String PREFS = "ott_backup";
    static final String ACTION = "com.shovon.officetracker.DAILY_BACKUP";
    static final String FOLDER = "FacultyDay";
    static final int KEEP_DAYS = 14;

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    public static void configure(Context c, boolean enabled, int hour, int minute) {
        prefs(c).edit().putBoolean("enabled", enabled).putInt("hour", hour).putInt("minute", minute).apply();
        schedule(c);
    }

    public static void schedule(Context c) {
        SharedPreferences p = prefs(c);
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        Intent i = new Intent(c, BackupReceiver.class).setAction(ACTION);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getBroadcast(c, 7701, i, flags);
        am.cancel(pi);
        if (!p.getBoolean("enabled", true) && !DriveBackup.connected(c)) return; // the Drive backup uses the same daily time
        Calendar cal = Calendar.getInstance();
        cal.set(Calendar.HOUR_OF_DAY, p.getInt("hour", 23));
        cal.set(Calendar.MINUTE, p.getInt("minute", 0));
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);
        if (cal.getTimeInMillis() <= System.currentTimeMillis() + 5000) cal.add(Calendar.DAY_OF_MONTH, 1);
        long at = cal.getTimeInMillis();
        boolean exactOk = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms();
        if (Build.VERSION.SDK_INT >= 23) {
            if (exactOk) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
        } else {
            am.set(AlarmManager.RTC_WAKEUP, at, pi);
        }
        p.edit().putLong("next", at).apply();
    }

    /** The last backup as one file that can be shared. */
    static File readyFile(Context c) {
        File dir = new File(c.getCacheDir(), "backup");
        dir.mkdirs();
        return new File(dir, "FacultyDay-backup.json");
    }

    private static void put(OutputStream out, String s) throws IOException { out.write(s.getBytes(StandardCharsets.UTF_8)); }

    /** returns a short description of where the file went, or throws */
    public static synchronized String backupNow(Context c) throws Exception {
        File src = new File(c.getFilesDir(), "ott-data.json");
        if (!src.exists()) throw new Exception("No data to back up yet");
        FileInputStream in = new FileInputStream(src);
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
        in.close();
        String data = bo.toString("UTF-8").trim();
        if (data.isEmpty()) throw new Exception("No data to back up yet");
        String now = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssZ", Locale.US).format(new Date());
        // made as a whole first, then copied over the last backup: a problem half way never harms that one. Written piece by piece, documents can be big.
        File ready = readyFile(c);
        File pf = new File(c.getFilesDir(), "ott-photos.json"); // photos (leave form / notice / ID card)
        try (OutputStream out = new BufferedOutputStream(new FileOutputStream(ready))) {
            put(out, "{\"app\":\"office-time-tracker\",\"format\":1,\"exportedAt\":\"" + now + "\",\"auto\":true,\"data\":" + data);
            if (pf.length() > 2) {
                put(out, ",\"photos\":");
                Documents.copy(pf, out);
            }
            String sep = ",\"docs\":{";
            for (File f : Documents.files(c, new JSONObject(data))) {
                put(out, sep + "\"" + f.getName() + "\":\"");
                Documents.writeBase64(f, out);
                put(out, "\"");
                sep = ",";
            }
            put(out, sep.equals(",") ? "}}" : "}");
        }
        String name = "FacultyDay-backup.json"; // always the same file — overwritten every time
        String where;
        if (Build.VERSION.SDK_INT >= 29) {
            ContentResolver cr = c.getContentResolver();
            Uri col = MediaStore.Files.getContentUri("external");
            String rel = Environment.DIRECTORY_DOCUMENTS + "/" + FOLDER + "/";
            Uri uri = null;
            Cursor cur = null;
            try {
                cur = cr.query(col, new String[] { MediaStore.MediaColumns._ID },
                    MediaStore.MediaColumns.DISPLAY_NAME + "=? AND " + MediaStore.MediaColumns.RELATIVE_PATH + "=?", new String[] { name, rel }, null);
                if (cur != null && cur.moveToFirst()) uri = Uri.withAppendedPath(col, String.valueOf(cur.getLong(0)));
            } catch (Exception ignored) {
            } finally {
                if (cur != null) cur.close();
            }
            OutputStream os = null;
            if (uri != null) {
                try { os = cr.openOutputStream(uri, "wt"); } catch (Exception e) { os = null; }
            }
            if (os == null) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                v.put(MediaStore.MediaColumns.MIME_TYPE, "application/json");
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, rel);
                uri = cr.insert(col, v);
                if (uri == null) throw new Exception("Could not create backup file");
                os = cr.openOutputStream(uri, "wt");
            }
            if (os == null) throw new Exception("Could not write backup file");
            Documents.copy(ready, os);
            os.close();
            where = "Documents/" + FOLDER + "/" + name;
        } else {
            File dir = new File(c.getExternalFilesDir(Environment.DIRECTORY_DOCUMENTS), FOLDER);
            if (!dir.exists()) dir.mkdirs();
            File f = new File(dir, name);
            FileOutputStream fo = new FileOutputStream(f, false);
            Documents.copy(ready, fo);
            fo.close();
            where = f.getAbsolutePath();
        }
        prefs(c).edit().putLong("last", System.currentTimeMillis()).putString("lastWhere", where).putString("lastError", "").apply();
        return where;
    }

    static boolean isOld(String name) {
        try {
            if (!name.startsWith("OfficeTimeTracker-backup-") || name.length() < 35) return false;
            String d = name.substring(25, 35);
            Date dt = new SimpleDateFormat("yyyy-MM-dd", Locale.US).parse(d);
            return dt != null && System.currentTimeMillis() - dt.getTime() > KEEP_DAYS * 86400000L;
        } catch (Exception e) {
            return false;
        }
    }

    static void pruneMediaStore(Context c, ContentResolver cr, Uri col, String rel) {
        try {
            Cursor cur = cr.query(col, new String[] { MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DISPLAY_NAME },
                MediaStore.MediaColumns.RELATIVE_PATH + "=?", new String[] { rel }, null);
            if (cur == null) return;
            try {
                while (cur.moveToNext()) {
                    String nm = cur.getString(1);
                    if (nm != null && isOld(nm)) {
                        cr.delete(Uri.withAppendedPath(col, String.valueOf(cur.getLong(0))), null, null);
                    }
                }
            } finally {
                cur.close();
            }
        } catch (Exception ignored) {}
    }
}
