package com.shovon.officetracker;

import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Backup to the user's own Google Drive: after a Google login (GoogleDrive.java), or through the small script they put at
 * script.google.com (driveScript() in app.js).
 * One data file, replaced each time; every photo and document is its own file and is sent only once.
 * Order matters: new documents and photos, then the data file, then removing photos that are no longer used, so a cut connection never harms the last backup.
 */
public class DriveBackup {
    /** Room for documents and photos: the limit chosen in Settings (500 MB if not changed) less a tenth, which is for the data file. */
    static long maxFiles(JSONObject data) {
        JSONObject s = data.optJSONObject("settings");
        int mb = s == null ? 500 : s.optInt("driveMaxMB", 500);
        return Math.max(200, mb) * 1024L * 1024 * 9 / 10;
    }

    static final int JOB_ID = 7711;

    interface Progress { void at(int done, int total); }

    /** The script answered, but said no (wrong key, wrong deployment...). Trying again soon does not help. */
    static class Refused extends Exception { Refused(String m) { super(m); } }

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("fd_drive", Context.MODE_PRIVATE); }
    static boolean connected(Context c) { return !prefs(c).getString("url", "").isEmpty(); }

    /** Runs as soon as there is internet, also when the app is closed; retried by Android if the connection fails. */
    static void enqueue(Context c) {
        if (!connected(c)) return;
        JobScheduler js = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (js == null) return;
        js.schedule(new JobInfo.Builder(JOB_ID, new ComponentName(c, DriveBackupJob.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setBackoffCriteria(10 * 60 * 1000L, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
            .setPersisted(true).build());
    }

    static void disconnect(Context c) {
        JobScheduler js = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (js != null) js.cancel(JOB_ID);
        prefs(c).edit().clear().commit();
    }

    /** A new connection. The one before it is kept until the first backup through the new one has worked. */
    static void connect(Context c, String url, String key, String phone, String account) throws JSONException {
        SharedPreferences p = prefs(c);
        JSONObject old = p.getString("url", "").isEmpty() ? null : new JSONObject(p.getAll());
        SharedPreferences.Editor e = p.edit().clear().putString("url", url).putString("key", key).putString("phone", phone).putString("account", account);
        if (old != null) e.putString("old", old.toString());
        e.commit();
    }

    /** Back to the connection before the last connect(), if its first backup never worked. */
    static boolean revert(Context c) throws JSONException {
        String old = prefs(c).getString("old", "");
        if (old.isEmpty()) return false;
        JSONObject o = new JSONObject(old);
        prefs(c).edit().clear().putString("url", o.optString("url")).putString("key", o.optString("key")).putString("phone", o.optString("phone")).putString("account", o.optString("account"))
            .putLong("last", o.optLong("last")).putLong("bytes", o.optLong("bytes")).putInt("photos", o.optInt("photos")).putInt("skipped", o.optInt("skipped")).commit();
        return true;
    }

    /** Sends the newest data now. Throws with a message for the user. */
    static synchronized void run(Context c, Progress progress) throws Exception {
        SharedPreferences p = prefs(c);
        String url = p.getString("url", ""), key = p.getString("key", ""), phone = p.getString("phone", "");
        if (url.isEmpty()) throw new Refused("Google Drive is not connected");
        try {
            String data = read(new File(c.getFilesDir(), "ott-data.json"));
            if (data.isEmpty()) throw new Refused("No data to back up yet");
            String raw = read(new File(c.getFilesDir(), "ott-photos.json"));
            JSONObject photos = raw.isEmpty() ? new JSONObject() : new JSONObject(raw);

            JSONObject app = new JSONObject(data);
            long max = maxFiles(app), bytes = 0;
            int skipped = 0;
            List<String> keep = new ArrayList<>();
            // documents before photos, so that they always fit
            List<File> docs = new ArrayList<>();
            JSONArray docFiles = new JSONArray();
            for (File f : Documents.files(c, app)) {
                if (bytes + f.length() > max) { skipped++; continue; }
                bytes += f.length();
                docs.add(f);
                docFiles.put(f.getName());
                keep.add(f.getName());
            }

            // newest photos first, up to the limit
            List<String> ids = new ArrayList<>();
            for (java.util.Iterator<String> it = photos.keys(); it.hasNext();) ids.add(it.next());
            Collections.reverse(ids);
            JSONObject files = new JSONObject();
            List<String> photoIds = new ArrayList<>();
            for (String id : ids) {
                String v = photos.optString(id);
                int comma = v.indexOf(',');
                if (!v.startsWith("data:") || comma < 0) continue;
                long size = (v.length() - comma) * 3L / 4;
                if (bytes + size > max) { skipped++; continue; }
                bytes += size;
                files.put(id, id + (v.startsWith("data:image/png") ? ".png" : ".jpg"));
                photoIds.add(id);
                keep.add(files.getString(id));
            }

            Set<String> have = new HashSet<>();
            JSONArray a = call(c, url, key, new JSONObject().put("phone", phone).put("action", "photos")).getJSONArray("names");
            for (int i = 0; i < a.length(); i++) have.add(a.getString(i));
            for (File f : Documents.all(c, app)) if (!f.isFile() && have.contains(f.getName())) { // only Drive has it: never remove that copy
                docFiles.put(f.getName());
                keep.add(f.getName());
            }
            List<String> send = new ArrayList<>();
            for (String id : photoIds) if (!have.contains(files.getString(id))) send.add(id);
            for (java.util.Iterator<File> it = docs.iterator(); it.hasNext();) if (have.contains(it.next().getName())) it.remove();
            int done = 0, total = docs.size() + send.size();
            for (File f : docs) {
                if (progress != null) progress.at(done++, total);
                call(c, url, key, new JSONObject().put("phone", phone).put("action", "putPhoto").put("name", f.getName()).put("mime", Documents.mime(f)).put("data", Documents.base64(f)));
            }
            for (String id : send) {
                if (progress != null) progress.at(done++, total);
                String v = photos.getString(id), mime = v.substring(5, Math.max(5, v.indexOf(';')));
                call(c, url, key, new JSONObject().put("phone", phone).put("action", "putPhoto").put("name", files.getString(id)).put("mime", mime).put("data", v.substring(v.indexOf(',') + 1)));
            }
            if (progress != null) progress.at(total, total);

            String now = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssZ", java.util.Locale.US).format(new java.util.Date());
            String json = "{\"app\":\"office-time-tracker\",\"format\":1,\"exportedAt\":\"" + now + "\",\"auto\":true,\"data\":" + data
                + (files.length() > 0 ? ",\"photoFiles\":" + files : "") + (docFiles.length() > 0 ? ",\"docFiles\":" + docFiles : "") + "}";
            JSONObject r = call(c, url, key, new JSONObject().put("phone", phone).put("action", "putData").put("text", json));
            if (r.optInt("length") != json.length()) throw new Refused("Drive did not keep the whole backup");
            JSONArray names = new JSONArray();
            for (String name : keep) names.put(name);
            call(c, url, key, new JSONObject().put("phone", phone).put("action", "tidy").put("keep", names));

            // disconnected or connected to another Drive meanwhile: leave the new state alone
            if (url.equals(p.getString("url", ""))) p.edit().putLong("last", System.currentTimeMillis()).putString("lastError", "").putInt("skipped", skipped)
                .putInt("photos", photoIds.size()).putLong("bytes", bytes + json.length()).remove("old").commit();
        } catch (Exception e) {
            if (url.equals(p.getString("url", ""))) p.edit().putString("lastError", message(e)).commit();
            throw e;
        }
    }

    static String message(Exception e) {
        if (e instanceof Refused) return e.getMessage();
        if (e instanceof IOException) return "No connection to Google Drive";
        return String.valueOf(e.getMessage());
    }

    /** One request to the connected Drive: after a Google login directly, otherwise through the user's script. */
    static JSONObject call(Context c, String url, String key, JSONObject body) throws Exception {
        return url.startsWith(GoogleDrive.PREFIX) ? GoogleDrive.call(c, url.substring(GoogleDrive.PREFIX.length()), body) : script(url, key, body);
    }

    /** One request to the script. Google answers a POST with a redirect to the page that holds the result. */
    private static JSONObject script(String url, String key, JSONObject body) throws Exception {
        body.put("key", key);
        byte[] out = body.toString().getBytes("UTF-8");
        HttpURLConnection h = open(url);
        try {
            h.setRequestMethod("POST");
            h.setDoOutput(true);
            h.setRequestProperty("Content-Type", "application/json");
            h.setFixedLengthStreamingMode(out.length);
            OutputStream os = h.getOutputStream();
            os.write(out);
            os.close();
            int code = h.getResponseCode();
            for (int i = 0; i < 5 && (code == 301 || code == 302 || code == 303 || code == 307 || code == 308); i++) {
                String to = h.getHeaderField("Location");
                if (to == null) break;
                URL next = new URL(h.getURL(), to);
                h.disconnect();
                h = open(next.toString());
                code = h.getResponseCode();
            }
            if (code == 429 || code >= 500) throw new IOException("HTTP " + code);
            String text = code < 400 ? text(h.getInputStream()) : "";
            JSONObject r;
            try {
                r = new JSONObject(text);
            } catch (JSONException e) {
                throw new Refused("Google did not run the script. Deploy it as \"Web app\", Execute as \"Me\", Who has access \"Anyone\".");
            }
            if (!r.optBoolean("ok")) throw new Refused(r.optString("error", "No answer from the script"));
            return r;
        } finally {
            h.disconnect();
        }
    }

    private static HttpURLConnection open(String url) throws IOException {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        h.setInstanceFollowRedirects(false);
        h.setConnectTimeout(20000);
        h.setReadTimeout(120000);
        return h;
    }

    private static String text(InputStream in) throws IOException {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
        in.close();
        return bo.toString("UTF-8").trim();
    }

    private static String read(File f) throws IOException { return f.exists() ? text(new FileInputStream(f)) : ""; }
}
