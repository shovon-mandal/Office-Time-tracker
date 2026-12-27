package com.shovon.officetracker;

import android.accounts.Account;
import android.content.Context;
import android.util.Base64;

import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.common.api.Scope;
import com.google.android.gms.tasks.Tasks;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.ProtocolException;
import java.net.URL;
import java.net.URLEncoder;
import java.security.MessageDigest;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/**
 * The user's Google Drive after a Google login. Understands the same requests as the script in app.js (driveScript), so
 * DriveBackup works the same way with both. Permission: drive.file, which shows the app only the files it made itself.
 * The app is known to Google by its package name and signing key (an Android client in Google Cloud), so there is no key in the code.
 */
class GoogleDrive {
    static final String PREFIX = "google:"; // "google:name@gmail.com" stands where the script connection has its web address
    static final String LOGIN_AGAIN = "Log in to Google again";
    private static final String OTHER_PHONE = "Another phone now uses this backup";
    static final Scope SCOPE = new Scope("https://www.googleapis.com/auth/drive.file");
    private static final String DIR = "FacultyDay", MAIN = "FacultyDay-backup.json", FOLDER = "application/vnd.google-apps.folder";

    interface Tokens {
        String get(Context c, String account) throws Exception;
        void drop(Context c, String token) throws Exception;
    }

    static String api = "https://www.googleapis.com"; // the tests point these at a stand-in
    static Tokens tokens = new PlayServices();

    private static final Map<String, String> folders = new ConcurrentHashMap<>(); // folder ids of this run of the app

    /** The answer had this status: 401 = the token is no longer good, 404 = a remembered folder is gone. */
    private static class Again extends Exception {
        final int code;
        Again(int code) { this.code = code; }
    }

    static AuthorizationRequest request(String account) {
        return AuthorizationRequest.builder().setRequestedScopes(Collections.singletonList(SCOPE)).setAccount(new Account(account, "com.google")).build();
    }

    static class PlayServices implements Tokens {
        @Override
        public String get(Context c, String account) throws Exception {
            try {
                AuthorizationResult r = Tasks.await(Identity.getAuthorizationClient(c).authorize(request(account)), 60, TimeUnit.SECONDS);
                if (r.hasResolution() || r.getAccessToken() == null) throw new DriveBackup.Refused(LOGIN_AGAIN);
                return r.getAccessToken();
            } catch (ExecutionException e) {
                throw problem(e.getCause());
            } catch (TimeoutException e) {
                throw new IOException("Google did not answer");
            }
        }

        @Override
        public void drop(Context c, String token) throws Exception {
            try {
                Tasks.await(Identity.getAuthorizationClient(c).clearToken(ClearTokenRequest.builder().setToken(token).build()), 20, TimeUnit.SECONDS);
            } catch (ExecutionException | TimeoutException ignored) { }
        }
    }

    static Exception problem(Throwable t) {
        if (!(t instanceof ApiException)) return new DriveBackup.Refused("Google login failed");
        switch (((ApiException) t).getStatusCode()) {
            case CommonStatusCodes.NETWORK_ERROR:
            case CommonStatusCodes.TIMEOUT:
            case CommonStatusCodes.INTERNAL_ERROR:
                return new IOException("Google did not answer");
            case CommonStatusCodes.CANCELED:
                return new DriveBackup.Refused("Google login was cancelled");
            case CommonStatusCodes.DEVELOPER_ERROR:
                return new DriveBackup.Refused("Google login is not set up for this app yet");
            case CommonStatusCodes.SIGN_IN_REQUIRED:
            case CommonStatusCodes.INVALID_ACCOUNT:
            case CommonStatusCodes.RESOLUTION_REQUIRED:
                return new DriveBackup.Refused(LOGIN_AGAIN);
            default:
                return new DriveBackup.Refused("Google login failed (" + ((ApiException) t).getStatusCode() + ")");
        }
    }

    static JSONObject call(Context c, String account, JSONObject body) throws Exception {
        for (int i = 0; ; i++) {
            String token = tokens.get(c, account);
            try {
                return new Session(c, account, token).answer(body);
            } catch (Again e) {
                folders.clear();
                if (e.code == 401) tokens.drop(c, token);
                if (i > 0) throw new DriveBackup.Refused(e.code == 401 ? LOGIN_AGAIN : "The backup folder in Drive was changed. Try again.");
            }
        }
    }

    private static class Session {
        final Context c;
        final String account, token;

        Session(Context c, String account, String token) {
            this.c = c;
            this.account = account;
            this.token = token;
        }

        JSONObject answer(JSONObject b) throws Exception {
            String action = b.optString("action"), phone = b.optString("phone");
            JSONObject ok = new JSONObject();
            if (action.equals("hello")) {
                JSONObject dir = find(null, DIR, "id"), f = dir == null ? null : find(dir.getString("id"), MAIN, "id,modifiedTime");
                return ok.put("account", account).put("at", f == null ? 0 : time(f.getString("modifiedTime")));
            }
            if (action.equals("photos") || action.equals("link")) folders.clear(); // the start of a backup: look again
            String root = folder(null, DIR);
            if (action.equals("link")) { // only the phone connected last may write
                claim(root, phone);
                return ok;
            }
            if (!phone.isEmpty() && (action.equals("photos") || action.equals("putData"))) {
                JSONObject own = json("GET", "/drive/v3/files/" + root + "?fields=appProperties", null).optJSONObject("appProperties");
                String owner = own == null ? "" : own.optString("phone");
                // no owner: the user deleted the folder in Drive and this one is new. A phone that was replaced before must not take it.
                if (owner.isEmpty() && !DriveBackup.prefs(c).getString("lastError", "").startsWith(OTHER_PHONE)) claim(root, phone);
                else if (!phone.equals(owner)) throw new DriveBackup.Refused(OTHER_PHONE + ". To use this phone instead, disconnect and connect again.");
            }
            switch (action) {
                case "putData": {
                    String text = b.getString("text");
                    JSONObject old = find(root, MAIN, "id");
                    upload(old == null ? null : old.getString("id"), root, MAIN, "application/json", text.getBytes("UTF-8"));
                    return ok.put("length", text.length());
                }
                case "getData": {
                    JSONObject f = find(root, MAIN, "id");
                    if (f == null) throw new DriveBackup.Refused("No backup in this Drive yet");
                    return ok.put("text", new String(download(f.getString("id")), "UTF-8"));
                }
                case "putPhoto": {
                    String dir = folder(root, "photos"), name = b.getString("name");
                    if (find(dir, name, "id") == null) upload(null, dir, name, b.getString("mime"), Base64.decode(b.getString("data"), Base64.DEFAULT));
                    return ok;
                }
                case "getPhoto": {
                    JSONObject f = find(folder(root, "photos"), b.getString("name"), "id,mimeType");
                    if (f == null) return ok.put("data", "");
                    return ok.put("mime", f.getString("mimeType")).put("data", Base64.encodeToString(download(f.getString("id")), Base64.NO_WRAP));
                }
                case "photos":
                case "tidy": {
                    Set<String> keep = new HashSet<>();
                    JSONArray k = b.optJSONArray("keep"), names = new JSONArray();
                    for (int i = 0; k != null && i < k.length(); i++) keep.add(k.getString(i));
                    JSONArray all = list(folder(root, "photos"), null, "id,name");
                    for (int i = 0; i < all.length(); i++) {
                        JSONObject f = all.getJSONObject(i);
                        // removed for good, not to the bin: the bin counts as used space
                        if (action.equals("tidy") && !keep.contains(f.getString("name"))) send("DELETE", api + "/drive/v3/files/" + f.getString("id"), null, null);
                        else names.put(f.getString("name"));
                    }
                    return ok.put("names", names);
                }
                default:
                    throw new DriveBackup.Refused("Unknown request");
            }
        }

        void claim(String root, String phone) throws Exception {
            json("PATCH", "/drive/v3/files/" + root + "?fields=id", new JSONObject().put("appProperties", new JSONObject().put("phone", phone)));
        }

        String folder(String parent, String name) throws Exception {
            String key = account + "/" + parent + "/" + name, id = folders.get(key);
            if (id != null) return id;
            JSONObject f = find(parent, name, "id");
            if (f == null) {
                JSONObject meta = new JSONObject().put("name", name).put("mimeType", FOLDER);
                if (parent != null) meta.put("parents", new JSONArray().put(parent));
                f = json("POST", "/drive/v3/files?fields=id", meta);
            }
            folders.put(key, f.getString("id"));
            return f.getString("id");
        }

        JSONObject find(String parent, String name, String fields) throws Exception {
            JSONArray a = list(parent, name, fields);
            return a.length() == 0 ? null : a.getJSONObject(0);
        }

        /** Files in a folder; without a folder: the app's own top folder, wherever the user moved it. */
        JSONArray list(String parent, String name, String fields) throws Exception {
            String q = "trashed=false" + (name == null ? "" : " and name='" + name.replace("\\", "\\\\").replace("'", "\\'") + "'")
                + (parent == null ? " and mimeType='" + FOLDER + "'" : " and '" + parent + "' in parents");
            JSONArray out = new JSONArray();
            String page = "";
            do {
                JSONObject r = json("GET", "/drive/v3/files?pageSize=1000&orderBy=createdTime&q=" + URLEncoder.encode(q, "UTF-8")
                    + "&fields=" + URLEncoder.encode("nextPageToken,files(" + fields + ")", "UTF-8") + (page.isEmpty() ? "" : "&pageToken=" + URLEncoder.encode(page, "UTF-8")), null);
                JSONArray f = r.getJSONArray("files");
                for (int i = 0; i < f.length(); i++) out.put(f.get(i));
                page = r.optString("nextPageToken");
            } while (!page.isEmpty());
            return out;
        }

        /** New file, or new content for the file with this id. Drive keeps the old content until the whole upload has arrived. */
        void upload(String id, String parent, String name, String mime, byte[] data) throws Exception {
            JSONObject meta = new JSONObject();
            if (id == null) meta.put("name", name).put("parents", new JSONArray().put(parent));
            HttpURLConnection h = start(id == null ? "POST" : "PATCH", api + "/upload/drive/v3/files" + (id == null ? "" : "/" + id) + "?uploadType=resumable&fields=md5Checksum");
            h.setRequestProperty("X-Upload-Content-Type", mime);
            String to;
            try {
                body(h, "application/json; charset=UTF-8", meta.toString().getBytes("UTF-8"));
                check(h);
                to = h.getHeaderField("Location");
            } finally {
                h.disconnect();
            }
            if (to == null) throw new IOException("No upload address");
            JSONObject r = new JSONObject(new String(send("PUT", to, mime, data), "UTF-8"));
            StringBuilder md5 = new StringBuilder();
            for (byte x : MessageDigest.getInstance("MD5").digest(data)) md5.append(String.format("%02x", x));
            if (!md5.toString().equals(r.optString("md5Checksum"))) throw new DriveBackup.Refused("Drive did not keep the whole backup");
        }

        byte[] download(String id) throws Exception { return send("GET", api + "/drive/v3/files/" + id + "?alt=media", null, null); }

        JSONObject json(String method, String path, JSONObject body) throws Exception {
            return new JSONObject(new String(send(method, api + path, "application/json; charset=UTF-8", body == null ? null : body.toString().getBytes("UTF-8")), "UTF-8"));
        }

        byte[] send(String method, String url, String mime, byte[] data) throws Exception {
            HttpURLConnection h = start(method, url);
            try {
                if (data != null) body(h, mime, data);
                check(h);
                return bytes(h.getInputStream());
            } finally {
                h.disconnect();
            }
        }

        HttpURLConnection start(String method, String url) throws IOException {
            HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
            h.setConnectTimeout(20000);
            h.setReadTimeout(120000);
            try {
                h.setRequestMethod(method);
            } catch (ProtocolException e) { // plain Java knows no PATCH; Android does
                h.setRequestMethod("POST");
                h.setRequestProperty("X-HTTP-Method-Override", method);
            }
            h.setRequestProperty("Authorization", "Bearer " + token);
            return h;
        }

        void body(HttpURLConnection h, String mime, byte[] data) throws IOException {
            h.setDoOutput(true);
            h.setRequestProperty("Content-Type", mime);
            h.setFixedLengthStreamingMode(data.length);
            OutputStream os = h.getOutputStream();
            os.write(data);
            os.close();
        }

        void check(HttpURLConnection h) throws Exception {
            int code = h.getResponseCode();
            if (code < 300) return;
            if (code == 401 || code == 404) throw new Again(code);
            if (code == 429 || code >= 500) throw new IOException("HTTP " + code);
            InputStream in = h.getErrorStream();
            String text = in == null ? "" : new String(bytes(in), "UTF-8"), message = "";
            if (text.contains("storageQuotaExceeded")) throw new DriveBackup.Refused("This Google Drive is full");
            if (text.contains("ateLimitExceeded")) throw new IOException("HTTP " + code);
            if (text.contains("accessNotConfigured") || text.contains("SERVICE_DISABLED")) throw new DriveBackup.Refused("Google Drive is not set up for this app yet");
            if (text.contains("insufficientPermissions") || text.contains("ACCESS_TOKEN_SCOPE_INSUFFICIENT")) throw new DriveBackup.Refused(LOGIN_AGAIN);
            try { message = new JSONObject(text).getJSONObject("error").optString("message"); } catch (JSONException ignored) { }
            throw new DriveBackup.Refused("Google Drive said no (" + code + ") " + message);
        }
    }

    static long time(String rfc) throws Exception {
        java.text.SimpleDateFormat f = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", java.util.Locale.US);
        f.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
        return f.parse(rfc.substring(0, 19)).getTime();
    }

    private static byte[] bytes(InputStream in) throws IOException {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
        in.close();
        return bo.toByteArray();
    }
}
