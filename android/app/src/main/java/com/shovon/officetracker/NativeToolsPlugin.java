package com.shovon.officetracker;

import android.Manifest;
import android.app.PendingIntent;
import android.content.ContentProviderOperation;
import android.content.pm.PackageInstaller;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.provider.CalendarContract;
import android.provider.ContactsContract;

import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;

import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.AccountPicker;
import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailability;
import com.google.android.gms.common.api.ApiException;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import androidx.core.content.FileProvider;

/**
 * Small native helpers: phone dialer, calendar events (weekly recurring classes),
 * contacts saved into a named group (e.g. "NUBTK").
 */
@CapacitorPlugin(
    name = "NativeTools",
    permissions = {
        @Permission(alias = "calendar", strings = { Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR }),
        @Permission(alias = "contacts", strings = { Manifest.permission.READ_CONTACTS, Manifest.permission.WRITE_CONTACTS })
    }
)
public class NativeToolsPlugin extends Plugin {

    // ---------------- Punch timer: notification bar + widget ----------------
    @PluginMethod
    public void setTimerState(PluginCall call) {
        android.content.Context c = getContext();
        android.content.SharedPreferences.Editor e = TimerStatus.p(c).edit();
        Long in = call.getLong("activeIn", 0L);
        e.putLong("activeIn", in == null ? 0 : in);
        e.putLong("needMin", call.getInt("needMin", 0));
        e.putLong("doneMin", call.getInt("doneMin", 0));
        e.putString("label", call.getString("label", ""));
        e.putString("day", call.getString("day", ""));
        e.putString("offDays", call.getString("offDays", "{}"));
        e.putBoolean("showNotif", call.getBoolean("showNotif", true));
        e.putString("tasks", call.getString("tasks", "[]"));
        e.putBoolean("nbNow", call.getBoolean("nbNow", true));
        e.putBoolean("nbNext", call.getBoolean("nbNext", true));
        e.putBoolean("nbAlways", call.getBoolean("nbAlways", false));
        e.putBoolean("nbNeed", call.getBoolean("nbNeed", true));
        e.putString("extra", call.getString("extra", ""));
        e.apply();
        TimerStatus.refresh(c);
        call.resolve();
    }

    @PluginMethod
    public void pinWidget(PluginCall call) {
        JSObject r = new JSObject();
        try {
            android.appwidget.AppWidgetManager am = android.appwidget.AppWidgetManager.getInstance(getContext());
            if (Build.VERSION.SDK_INT >= 26 && am.isRequestPinAppWidgetSupported()) {
                am.requestPinAppWidget(new android.content.ComponentName(getContext(), PunchWidget.class), null, null);
                r.put("ok", true);
            } else r.put("ok", false);
        } catch (Exception ex) { r.put("ok", false); r.put("error", ex.getMessage()); }
        call.resolve(r);
    }

    @PluginMethod
    public void pinShortcut(PluginCall call) {
        JSObject r = new JSObject();
        try {
            String id = call.getString("id", "punch"), label = call.getString("label", "Punch");
            if (Build.VERSION.SDK_INT >= 26) {
                android.content.pm.ShortcutManager sm = getContext().getSystemService(android.content.pm.ShortcutManager.class);
                if (sm != null && sm.isRequestPinShortcutSupported()) {
                    Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("facultyday://" + id));
                    i.setClassName(getContext(), "com.shovon.officetracker.MainActivity");
                    android.content.pm.ShortcutInfo info = new android.content.pm.ShortcutInfo.Builder(getContext(), "pin_" + id)
                        .setShortLabel(label).setIcon(android.graphics.drawable.Icon.createWithResource(getContext(), R.mipmap.ic_launcher)).setIntent(i).build();
                    sm.requestPinShortcut(info, null);
                    r.put("ok", true); call.resolve(r); return;
                }
            }
            r.put("ok", false);
        } catch (Exception ex) { r.put("ok", false); r.put("error", ex.getMessage()); }
        call.resolve(r);
    }

    // ---------------- Dialer ----------------
    @PluginMethod
    public void dial(PluginCall call) {
        String num = call.getString("number", "");
        try {
            Intent i = new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + num));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not open dialer: " + e.getMessage());
        }
    }

    // ---------------- In-app update: download APK + open installer ----------------
    @PluginMethod
    public void installUpdate(final PluginCall call) {
        final String url = call.getString("url", "");
        final String pkg = getContext().getPackageName();
        if (Build.VERSION.SDK_INT >= 26 && !getContext().getPackageManager().canRequestPackageInstalls()) {
            try {
                Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + pkg));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i);
            } catch (Exception ignored) {}
            JSObject r = new JSObject();
            r.put("needsPermission", true);
            call.resolve(r);
            return;
        }
        new Thread(new Runnable() {
            @Override
            public void run() {
                HttpURLConnection c = null;
                try {
                    File dir = new File(getContext().getCacheDir(), "updates");
                    if (!dir.exists()) dir.mkdirs();
                    File f = new File(dir, "update.apk");
                    String u = url;
                    int code = 0;
                    for (int hop = 0; hop < 6; hop++) {
                        c = (HttpURLConnection) new URL(u).openConnection();
                        c.setInstanceFollowRedirects(false);
                        c.setConnectTimeout(20000);
                        c.setReadTimeout(30000);
                        code = c.getResponseCode();
                        if (code >= 300 && code < 400) {
                            String loc = c.getHeaderField("Location");
                            c.disconnect();
                            if (loc == null) break;
                            u = new URL(new URL(u), loc).toString();
                            continue;
                        }
                        break;
                    }
                    if (code != 200) throw new Exception("HTTP " + code);
                    int total = c.getContentLength();
                    InputStream in = c.getInputStream();
                    FileOutputStream out = new FileOutputStream(f);
                    byte[] buf = new byte[16384];
                    int n;
                    long done = 0;
                    int lastPct = -1;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                        done += n;
                        if (total > 0) {
                            int pct = (int) (done * 100 / total);
                            if (pct != lastPct) {
                                lastPct = pct;
                                JSObject ev = new JSObject();
                                ev.put("percent", pct);
                                notifyListeners("updateProgress", ev);
                            }
                        }
                    }
                    out.close();
                    in.close();
                    String mode = "session";
                    try {
                        installWithSession(f, pkg);
                    } catch (Exception se) {
                        // fallback: classic installer screen
                        mode = "view";
                        Uri apk = FileProvider.getUriForFile(getContext(), pkg + ".fileprovider", f);
                        Intent i = new Intent(Intent.ACTION_VIEW);
                        i.setDataAndType(apk, "application/vnd.android.package-archive");
                        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                        getContext().startActivity(i);
                    }
                    JSObject r = new JSObject();
                    r.put("started", true);
                    r.put("mode", mode);
                    r.put("bytes", done);
                    call.resolve(r);
                } catch (Exception e) {
                    call.reject("Download failed: " + e.getMessage());
                } finally {
                    if (c != null) c.disconnect();
                }
            }
        }).start();
    }

    // ---------------- Daily auto-backup ----------------
    @PluginMethod
    public void configureBackup(PluginCall call) {
        BackupScheduler.configure(getContext(), call.getBoolean("enabled", true), call.getInt("hour", 23), call.getInt("minute", 0));
        backupInfo(call);
    }

    @PluginMethod
    public void backupInfo(PluginCall call) {
        android.content.SharedPreferences p = BackupScheduler.prefs(getContext());
        JSObject r = new JSObject();
        r.put("last", p.getLong("last", 0));
        r.put("lastWhere", p.getString("lastWhere", ""));
        r.put("lastError", p.getString("lastError", ""));
        r.put("next", p.getLong("next", 0));
        r.put("enabled", p.getBoolean("enabled", true));
        android.content.SharedPreferences d = DriveBackup.prefs(getContext());
        JSObject g = new JSObject();
        g.put("on", DriveBackup.connected(getContext()));
        g.put("google", d.getString("url", "").startsWith(GoogleDrive.PREFIX));
        g.put("account", d.getString("account", ""));
        g.put("last", d.getLong("last", 0));
        g.put("lastError", d.getString("lastError", ""));
        g.put("photos", d.getInt("photos", 0));
        g.put("skipped", d.getInt("skipped", 0));
        g.put("bytes", d.getLong("bytes", 0));
        r.put("drive", g);
        call.resolve(r);
    }

    // ---------------- Google Drive backup (DriveBackup.java) ----------------
    /** One request to the user's script; without url, to the connected one. */
    @PluginMethod
    public void driveCall(final PluginCall call) {
        final android.content.SharedPreferences d = DriveBackup.prefs(getContext());
        final String url = call.getString("url", d.getString("url", "")), key = call.getString("key", d.getString("key", ""));
        final JSObject body = call.getObject("body", new JSObject());
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    call.resolve(JSObject.fromJSONObject(DriveBackup.call(getContext(), url, key, body)));
                } catch (Exception e) {
                    call.reject(DriveBackup.message(e));
                }
            }
        }).start();
    }

    @PluginMethod
    public void driveConnect(PluginCall call) {
        try {
            DriveBackup.connect(getContext(), call.getString("url", ""), call.getString("key", ""), call.getString("phone", ""), call.getString("account", ""));
        } catch (org.json.JSONException e) {
            call.reject(String.valueOf(e.getMessage()));
            return;
        }
        BackupScheduler.schedule(getContext());
        call.resolve();
    }

    @PluginMethod
    public void driveRevert(PluginCall call) {
        try {
            call.resolve(new JSObject().put("reverted", DriveBackup.revert(getContext())));
        } catch (org.json.JSONException e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    // Google login: the phone's own account list, then Google's page that asks for the permission (only if it was not given before)
    private ActivityResultLauncher<IntentSenderRequest> consent;
    private PluginCall loginCall;

    @Override
    public void load() {
        consent = getBridge().registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), result -> {
            PluginCall call = loginCall;
            loginCall = null;
            if (call == null) return;
            try {
                loggedIn(call, Identity.getAuthorizationClient(getActivity()).getAuthorizationResultFromIntent(result.getData()));
            } catch (ApiException e) {
                call.reject(DriveBackup.message(GoogleDrive.problem(e)));
            }
        });
    }

    /** account: log in to this one again; without it the user chooses. */
    @PluginMethod
    public void driveLogin(PluginCall call) {
        if (GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(getContext()) != ConnectionResult.SUCCESS) {
            call.reject("Google Play services is missing or too old on this phone");
            return;
        }
        String account = call.getString("account", "");
        if (!account.isEmpty()) {
            authorize(call, account);
            return;
        }
        Intent pick = AccountPicker.newChooseAccountIntent(new AccountPicker.AccountChooserOptions.Builder()
            .setAllowableAccountsTypes(java.util.Collections.singletonList("com.google")).setAlwaysShowAccountPicker(true).build());
        startActivityForResult(call, pick, "driveAccountPicked");
    }

    @ActivityCallback
    private void driveAccountPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        String account = result.getData() == null ? null : result.getData().getStringExtra(android.accounts.AccountManager.KEY_ACCOUNT_NAME);
        if (account == null) call.reject("Google login was cancelled");
        else authorize(call, account);
    }

    private void authorize(final PluginCall call, String account) {
        call.getData().put("account", account);
        Identity.getAuthorizationClient(getActivity()).authorize(GoogleDrive.request(account)).addOnSuccessListener(r -> {
            if (!r.hasResolution()) {
                loggedIn(call, r);
                return;
            }
            loginCall = call;
            consent.launch(new IntentSenderRequest.Builder(r.getPendingIntent().getIntentSender()).build());
        }).addOnFailureListener(e -> call.reject(DriveBackup.message(GoogleDrive.problem(e))));
    }

    private void loggedIn(PluginCall call, AuthorizationResult r) {
        if (r.getGrantedScopes().contains(GoogleDrive.SCOPE.getScopeUri())) call.resolve(new JSObject().put("account", call.getString("account")));
        else call.reject("Google Drive was not allowed. Log in again and tick the Drive box.");
    }

    @PluginMethod
    public void driveDisconnect(PluginCall call) {
        DriveBackup.disconnect(getContext());
        BackupScheduler.schedule(getContext());
        call.resolve();
    }

    @PluginMethod
    public void driveBackup(final PluginCall call) {
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    DriveBackup.run(getContext(), new DriveBackup.Progress() {
                        @Override
                        public void at(int done, int total) {
                            JSObject o = new JSObject();
                            o.put("done", done);
                            o.put("total", total);
                            notifyListeners("driveProgress", o);
                        }
                    });
                    call.resolve();
                } catch (Exception e) {
                    if (e instanceof java.io.IOException) DriveBackup.enqueue(getContext()); // sent by itself when there is internet
                    call.reject(DriveBackup.message(e));
                }
            }
        }).start();
    }

    @PluginMethod
    public void backupToDocuments(final PluginCall call) {
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    String where = BackupScheduler.backupNow(getContext());
                    JSObject r = new JSObject();
                    r.put("where", where);
                    r.put("uri", Uri.fromFile(BackupScheduler.readyFile(getContext())).toString());
                    call.resolve(r);
                } catch (Exception e) {
                    call.reject(String.valueOf(e.getMessage()));
                }
            }
        }).start();
    }

    /** Installs the APK through PackageInstaller. On Android 12+ later self-updates need no confirmation. */
    private void installWithSession(File f, String pkg) throws Exception {
        PackageInstaller installer = getContext().getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(pkg);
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
            Intent cb = new Intent(getContext(), InstallResultReceiver.class);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            PendingIntent pi = PendingIntent.getBroadcast(getContext(), sid, cb, flags);
            session.commit(pi.getIntentSender());
        } catch (Exception e) {
            session.abandon();
            throw e;
        } finally {
            session.close();
        }
    }

    // Save a file (base64) into Downloads/FacultyDay — used for PDFs
    @PluginMethod
    public void saveToDownloads(final PluginCall call) {
        final String name = call.getString("name", "file.pdf");
        final String mime = call.getString("mime", "application/pdf");
        final String b64 = call.getString("data", "");
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    byte[] bytes = android.util.Base64.decode(b64, android.util.Base64.DEFAULT);
                    String where; String uriStr = "";
                    if (Build.VERSION.SDK_INT >= 29) {
                        ContentValues v = new ContentValues();
                        v.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, name);
                        v.put(android.provider.MediaStore.MediaColumns.MIME_TYPE, mime);
                        v.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS + "/FacultyDay/");
                        v.put(android.provider.MediaStore.MediaColumns.IS_PENDING, 1);
                        ContentResolver cr = getContext().getContentResolver();
                        Uri uri = cr.insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                        if (uri == null) throw new Exception("Could not create the file");
                        java.io.OutputStream os = cr.openOutputStream(uri);
                        if (os == null) throw new Exception("Could not write the file");
                        os.write(bytes); os.flush(); os.close();
                        // finish: the file becomes visible to file managers only after IS_PENDING = 0
                        ContentValues done = new ContentValues();
                        done.put(android.provider.MediaStore.MediaColumns.IS_PENDING, 0);
                        cr.update(uri, done, null, null);
                        where = "Download/FacultyDay/" + name;
                        // the real folder/name Android used (it may rename, e.g. "name (1).pdf")
                        try (Cursor c = cr.query(uri, new String[]{ android.provider.MediaStore.MediaColumns.RELATIVE_PATH, android.provider.MediaStore.MediaColumns.DISPLAY_NAME }, null, null, null)) {
                            if (c != null && c.moveToFirst()) where = c.getString(0) + c.getString(1);
                        } catch (Exception ignored) {}
                        uriStr = uri.toString();
                    } else {
                        java.io.File dir = new java.io.File(android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_DOWNLOADS), "FacultyDay");
                        if (!dir.exists()) dir.mkdirs();
                        java.io.File f = new java.io.File(dir, name);
                        java.io.FileOutputStream fo = new java.io.FileOutputStream(f);
                        fo.write(bytes); fo.close();
                        android.media.MediaScannerConnection.scanFile(getContext(), new String[]{ f.getAbsolutePath() }, new String[]{ mime }, null);
                        where = "Download/FacultyDay/" + name;
                        uriStr = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f).toString();
                    }
                    JSObject r = new JSObject();
                    r.put("where", where);
                    r.put("uri", uriStr);
                    call.resolve(r);
                } catch (Exception e) {
                    call.reject(String.valueOf(e.getMessage()));
                }
            }
        }).start();
    }

    /** Open a saved file (content:// uri from saveToDownloads) in a viewer app. */
    @PluginMethod
    public void openFile(PluginCall call) {
        try {
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(Uri.parse(call.getString("uri", "")), call.getString("mime", "application/pdf"));
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(Intent.createChooser(i, "Open with").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            call.resolve();
        } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
    }

    /** Open the Downloads screen of the phone's file manager. */
    @PluginMethod
    public void openDownloads(PluginCall call) {
        try {
            Intent i = new Intent(android.app.DownloadManager.ACTION_VIEW_DOWNLOADS);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
    }

    @PluginMethod
    public void setAutoUpdate(PluginCall call) {
        AutoUpdate.setEnabled(getContext().getApplicationContext(), call.getBoolean("on", true));
        call.resolve();
    }

    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject r = new JSObject();
        r.put("allowed", Build.VERSION.SDK_INT < 26 || getContext().getPackageManager().canRequestPackageInstalls());
        r.put("lastError", getContext().getSharedPreferences("ott_update", android.content.Context.MODE_PRIVATE).getString("lastError", ""));
        call.resolve(r);
    }

    // ---------------- Permissions overview ----------------
    @PluginMethod
    public void permStatus(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("calendar", getPermissionState("calendar") == PermissionState.GRANTED);
        ret.put("contacts", getPermissionState("contacts") == PermissionState.GRANTED);
        boolean battery = true;
        if (Build.VERSION.SDK_INT >= 23) {
            PowerManager pm = (PowerManager) getContext().getSystemService(android.content.Context.POWER_SERVICE);
            battery = pm != null && pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
        }
        ret.put("battery", battery);
        ret.put("manufacturer", Build.MANUFACTURER);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestBattery(PluginCall call) {
        try {
            Intent i;
            if (Build.VERSION.SDK_INT >= 23) {
                i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getContext().getPackageName()));
            } else {
                i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
            }
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            try {
                Intent i2 = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                i2.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i2);
                call.resolve();
            } catch (Exception e2) {
                call.reject("Could not open battery settings");
            }
        }
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not open app settings");
        }
    }

    @PluginMethod
    public void requestCalendarPerm(PluginCall call) {
        if (getPermissionState("calendar") == PermissionState.GRANTED) { call.resolve(); return; }
        requestPermissionForAlias("calendar", call, "simplePermCallback");
    }

    @PluginMethod
    public void requestContactsPerm(PluginCall call) {
        if (getPermissionState("contacts") == PermissionState.GRANTED) { call.resolve(); return; }
        requestPermissionForAlias("contacts", call, "simplePermCallback");
    }

    @PermissionCallback
    private void simplePermCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("calendar", getPermissionState("calendar") == PermissionState.GRANTED);
        ret.put("contacts", getPermissionState("contacts") == PermissionState.GRANTED);
        call.resolve(ret);
    }

    // ---------------- Calendar ----------------
    @PluginMethod
    public void addCalendarEvents(PluginCall call) {
        if (getPermissionState("calendar") != PermissionState.GRANTED) {
            requestPermissionForAlias("calendar", call, "calendarPermsCallback");
            return;
        }
        doAddCalendar(call);
    }

    @PluginMethod
    public void removeCalendarEvents(PluginCall call) {
        if (getPermissionState("calendar") != PermissionState.GRANTED) {
            requestPermissionForAlias("calendar", call, "calendarPermsCallback");
            return;
        }
        doRemoveCalendar(call);
    }

    @PermissionCallback
    private void calendarPermsCallback(PluginCall call) {
        if (getPermissionState("calendar") != PermissionState.GRANTED) {
            call.reject("Calendar permission denied");
            return;
        }
        if ("removeCalendarEvents".equals(call.getMethodName())) doRemoveCalendar(call);
        else doAddCalendar(call);
    }

    private long findCalendarId(ContentResolver cr) {
        String[] proj = {
            CalendarContract.Calendars._ID,
            CalendarContract.Calendars.ACCOUNT_TYPE,
            CalendarContract.Calendars.IS_PRIMARY,
            CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL,
            CalendarContract.Calendars.VISIBLE
        };
        long best = -1;
        int bestScore = -1;
        Cursor c = cr.query(CalendarContract.Calendars.CONTENT_URI, proj, null, null, null);
        if (c == null) return -1;
        try {
            while (c.moveToNext()) {
                long id = c.getLong(0);
                String type = c.getString(1);
                int primary = c.isNull(2) ? 0 : c.getInt(2);
                int access = c.isNull(3) ? 0 : c.getInt(3);
                int vis = c.isNull(4) ? 0 : c.getInt(4);
                if (access < CalendarContract.Calendars.CAL_ACCESS_CONTRIBUTOR) continue;
                int score = (vis == 1 ? 1 : 0) + ("com.google".equals(type) ? 2 : 0) + (primary == 1 ? 4 : 0);
                if (score > bestScore) {
                    bestScore = score;
                    best = id;
                }
            }
        } finally {
            c.close();
        }
        return best;
    }

    private void doAddCalendar(PluginCall call) {
        try {
            ContentResolver cr = getContext().getContentResolver();
            long calId = findCalendarId(cr);
            if (calId < 0) {
                call.reject("No writable calendar found. Please add a Google account / calendar on the phone.");
                return;
            }
            JSArray events = call.getArray("events", new JSArray());
            String tz = call.getString("timezone", "Asia/Dhaka");
            JSArray ids = new JSArray();
            for (int i = 0; i < events.length(); i++) {
                JSONObject ev = events.getJSONObject(i);
                ContentValues v = new ContentValues();
                v.put(CalendarContract.Events.CALENDAR_ID, calId);
                v.put(CalendarContract.Events.TITLE, ev.optString("title", "Class"));
                v.put(CalendarContract.Events.DESCRIPTION, ev.optString("description", ""));
                v.put(CalendarContract.Events.EVENT_LOCATION, ev.optString("location", ""));
                v.put(CalendarContract.Events.DTSTART, ev.getLong("start"));
                v.put(CalendarContract.Events.EVENT_TIMEZONE, tz);
                String rrule = ev.optString("rrule", "");
                int dur = ev.optInt("durationMin", 60);
                if (rrule.length() > 0) {
                    v.put(CalendarContract.Events.RRULE, rrule);
                    v.put(CalendarContract.Events.DURATION, "P" + (dur * 60) + "S");
                } else {
                    v.put(CalendarContract.Events.DTEND, ev.getLong("start") + dur * 60000L);
                }
                v.put(CalendarContract.Events.HAS_ALARM, 1);
                Uri uri = cr.insert(CalendarContract.Events.CONTENT_URI, v);
                if (uri == null) continue;
                long eventId = ContentUris.parseId(uri);
                ids.put(eventId);
                JSONArray rem = ev.optJSONArray("reminders");
                if (rem != null) {
                    for (int r = 0; r < rem.length(); r++) {
                        ContentValues rv = new ContentValues();
                        rv.put(CalendarContract.Reminders.EVENT_ID, eventId);
                        rv.put(CalendarContract.Reminders.MINUTES, rem.getInt(r));
                        rv.put(CalendarContract.Reminders.METHOD, CalendarContract.Reminders.METHOD_ALERT);
                        cr.insert(CalendarContract.Reminders.CONTENT_URI, rv);
                    }
                }
            }
            JSObject ret = new JSObject();
            ret.put("ids", ids);
            ret.put("calendarId", calId);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Calendar error: " + e.getMessage());
        }
    }

    private void doRemoveCalendar(PluginCall call) {
        try {
            ContentResolver cr = getContext().getContentResolver();
            JSArray ids = call.getArray("ids", new JSArray());
            int n = 0;
            for (int i = 0; i < ids.length(); i++) {
                long id = ids.getLong(i);
                n += cr.delete(ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, id), null, null);
            }
            JSObject ret = new JSObject();
            ret.put("removed", n);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Calendar error: " + e.getMessage());
        }
    }

    // ---------------- Contacts ----------------
    @PluginMethod
    public void saveContacts(PluginCall call) {
        if (getPermissionState("contacts") != PermissionState.GRANTED) {
            requestPermissionForAlias("contacts", call, "contactsPermsCallback");
            return;
        }
        doSaveContacts(call);
    }

    @PermissionCallback
    private void contactsPermsCallback(PluginCall call) {
        if (getPermissionState("contacts") != PermissionState.GRANTED) {
            call.reject("Contacts permission denied");
            return;
        }
        doSaveContacts(call);
    }

    private String[] findAccount(ContentResolver cr) {
        // Prefer a Google account that already has contact groups
        Cursor c = cr.query(ContactsContract.Groups.CONTENT_URI,
            new String[] { ContactsContract.Groups.ACCOUNT_NAME, ContactsContract.Groups.ACCOUNT_TYPE },
            ContactsContract.Groups.ACCOUNT_TYPE + "=?", new String[] { "com.google" }, null);
        if (c != null) {
            try {
                if (c.moveToFirst()) return new String[] { c.getString(0), c.getString(1) };
            } finally {
                c.close();
            }
        }
        c = cr.query(ContactsContract.RawContacts.CONTENT_URI,
            new String[] { ContactsContract.RawContacts.ACCOUNT_NAME, ContactsContract.RawContacts.ACCOUNT_TYPE },
            ContactsContract.RawContacts.ACCOUNT_TYPE + "=?", new String[] { "com.google" }, null);
        if (c != null) {
            try {
                if (c.moveToFirst()) return new String[] { c.getString(0), c.getString(1) };
            } finally {
                c.close();
            }
        }
        return new String[] { null, null };
    }

    /** returns {groupId, accountName, accountType} */
    private Object[] ensureGroup(ContentResolver cr, String title) {
        Cursor c = cr.query(ContactsContract.Groups.CONTENT_URI,
            new String[] { ContactsContract.Groups._ID, ContactsContract.Groups.ACCOUNT_NAME, ContactsContract.Groups.ACCOUNT_TYPE },
            ContactsContract.Groups.TITLE + "=? AND " + ContactsContract.Groups.DELETED + "=0", new String[] { title }, null);
        if (c != null) {
            try {
                if (c.moveToFirst()) return new Object[] { c.getLong(0), c.getString(1), c.getString(2) };
            } finally {
                c.close();
            }
        }
        String[] acc = findAccount(cr);
        ContentValues v = new ContentValues();
        v.put(ContactsContract.Groups.TITLE, title);
        v.put(ContactsContract.Groups.GROUP_VISIBLE, 1);
        v.put(ContactsContract.Groups.ACCOUNT_NAME, acc[0]);
        v.put(ContactsContract.Groups.ACCOUNT_TYPE, acc[1]);
        Uri uri = cr.insert(ContactsContract.Groups.CONTENT_URI, v);
        long gid = uri == null ? -1 : ContentUris.parseId(uri);
        return new Object[] { gid, acc[0], acc[1] };
    }

    private long contactIdByName(ContentResolver cr, String name) {
        Cursor c = cr.query(ContactsContract.Contacts.CONTENT_URI, new String[] { ContactsContract.Contacts._ID },
            ContactsContract.Contacts.DISPLAY_NAME + "=?", new String[] { name }, null);
        if (c == null) return -1;
        try { return c.moveToFirst() ? c.getLong(0) : -1; } finally { c.close(); }
    }

    private long contactIdByPhone(ContentResolver cr, String phone) {
        try {
            Uri u = Uri.withAppendedPath(ContactsContract.PhoneLookup.CONTENT_FILTER_URI, Uri.encode(phone));
            Cursor c = cr.query(u, new String[] { ContactsContract.PhoneLookup._ID }, null, null, null);
            if (c == null) return -1;
            try { return c.moveToFirst() ? c.getLong(0) : -1; } finally { c.close(); }
        } catch (Exception e) {
            return -1;
        }
    }

    private long rawIdOf(ContentResolver cr, long contactId) {
        Cursor c = cr.query(ContactsContract.RawContacts.CONTENT_URI, new String[] { ContactsContract.RawContacts._ID },
            ContactsContract.RawContacts.CONTACT_ID + "=? AND " + ContactsContract.RawContacts.DELETED + "=0", new String[] { String.valueOf(contactId) }, null);
        if (c == null) return -1;
        try { return c.moveToFirst() ? c.getLong(0) : -1; } finally { c.close(); }
    }

    private boolean hasData(ContentResolver cr, long rawId, String mime, String col, String value) {
        Cursor c = cr.query(ContactsContract.Data.CONTENT_URI, new String[] { ContactsContract.Data._ID },
            ContactsContract.Data.RAW_CONTACT_ID + "=? AND " + ContactsContract.Data.MIMETYPE + "=? AND " + col + "=?",
            new String[] { String.valueOf(rawId), mime, value }, null);
        if (c == null) return false;
        try { return c.getCount() > 0; } finally { c.close(); }
    }

    private void addData(ContentResolver cr, long rawId, String mime, String col, Object value, Integer type, String typeCol) {
        ContentValues v = new ContentValues();
        v.put(ContactsContract.Data.RAW_CONTACT_ID, rawId);
        v.put(ContactsContract.Data.MIMETYPE, mime);
        if (value instanceof Long) v.put(col, (Long) value); else v.put(col, String.valueOf(value));
        if (type != null && typeCol != null) v.put(typeCol, type);
        cr.insert(ContactsContract.Data.CONTENT_URI, v);
    }

    /** puts an existing contact into the group (if not already) — returns true if something changed */
    private boolean ensureInGroup(ContentResolver cr, long rawId, long groupId) {
        if (groupId < 0 || rawId < 0) return false;
        String gm = ContactsContract.CommonDataKinds.GroupMembership.CONTENT_ITEM_TYPE;
        if (hasData(cr, rawId, gm, ContactsContract.CommonDataKinds.GroupMembership.GROUP_ROW_ID, String.valueOf(groupId))) return false;
        addData(cr, rawId, gm, ContactsContract.CommonDataKinds.GroupMembership.GROUP_ROW_ID, Long.valueOf(groupId), null, null);
        return true;
    }

    private void doSaveContacts(PluginCall call) {
        try {
            ContentResolver cr = getContext().getContentResolver();
            String groupName = call.getString("group", "NUBTK");
            JSArray list = call.getArray("contacts", new JSArray());
            Object[] g = ensureGroup(cr, groupName);
            long groupId = (Long) g[0];
            String accName = (String) g[1];
            String accType = (String) g[2];
            int saved = 0, skipped = 0, merged = 0;
            for (int i = 0; i < list.length(); i++) {
                JSONObject ct = list.getJSONObject(i);
                String name = ct.optString("name", "").trim();
                String phone = ct.optString("phone", "").trim();
                if (name.isEmpty() || phone.isEmpty()) { skipped++; continue; }
                long byName = contactIdByName(cr, name);
                long byPhone = contactIdByPhone(cr, phone);
                if (byName >= 0) {
                    // same name already saved: add the number if it is new, make sure it is in the group
                    long raw = rawIdOf(cr, byName);
                    boolean changed = false;
                    if (byPhone != byName && raw >= 0) {
                        addData(cr, raw, ContactsContract.CommonDataKinds.Phone.CONTENT_ITEM_TYPE, ContactsContract.CommonDataKinds.Phone.NUMBER, phone,
                            ContactsContract.CommonDataKinds.Phone.TYPE_MOBILE, ContactsContract.CommonDataKinds.Phone.TYPE);
                        changed = true;
                    }
                    if (ensureInGroup(cr, raw, groupId)) changed = true;
                    if (changed) merged++; else skipped++;
                    continue;
                }
                if (byPhone >= 0) {
                    // number already saved under another name: merge — keep their name, add ours as a nickname + group
                    long raw = rawIdOf(cr, byPhone);
                    if (raw >= 0) {
                        String nick = ContactsContract.CommonDataKinds.Nickname.CONTENT_ITEM_TYPE;
                        if (!hasData(cr, raw, nick, ContactsContract.CommonDataKinds.Nickname.NAME, name))
                            addData(cr, raw, nick, ContactsContract.CommonDataKinds.Nickname.NAME, name, null, null);
                        ensureInGroup(cr, raw, groupId);
                    }
                    merged++;
                    continue;
                }
                ArrayList<ContentProviderOperation> ops = new ArrayList<>();
                ops.add(ContentProviderOperation.newInsert(ContactsContract.RawContacts.CONTENT_URI)
                    .withValue(ContactsContract.RawContacts.ACCOUNT_TYPE, accType)
                    .withValue(ContactsContract.RawContacts.ACCOUNT_NAME, accName)
                    .build());
                ops.add(ContentProviderOperation.newInsert(ContactsContract.Data.CONTENT_URI)
                    .withValueBackReference(ContactsContract.Data.RAW_CONTACT_ID, 0)
                    .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.StructuredName.CONTENT_ITEM_TYPE)
                    .withValue(ContactsContract.CommonDataKinds.StructuredName.DISPLAY_NAME, name)
                    .build());
                ops.add(ContentProviderOperation.newInsert(ContactsContract.Data.CONTENT_URI)
                    .withValueBackReference(ContactsContract.Data.RAW_CONTACT_ID, 0)
                    .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.Phone.CONTENT_ITEM_TYPE)
                    .withValue(ContactsContract.CommonDataKinds.Phone.NUMBER, phone)
                    .withValue(ContactsContract.CommonDataKinds.Phone.TYPE, ContactsContract.CommonDataKinds.Phone.TYPE_MOBILE)
                    .build());
                String email = ct.optString("email", "").trim();
                if (!email.isEmpty()) {
                    ops.add(ContentProviderOperation.newInsert(ContactsContract.Data.CONTENT_URI)
                        .withValueBackReference(ContactsContract.Data.RAW_CONTACT_ID, 0)
                        .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.Email.CONTENT_ITEM_TYPE)
                        .withValue(ContactsContract.CommonDataKinds.Email.ADDRESS, email)
                        .withValue(ContactsContract.CommonDataKinds.Email.TYPE, ContactsContract.CommonDataKinds.Email.TYPE_WORK)
                        .build());
                }
                String note = ct.optString("note", "").trim();
                if (!note.isEmpty()) {
                    ops.add(ContentProviderOperation.newInsert(ContactsContract.Data.CONTENT_URI)
                        .withValueBackReference(ContactsContract.Data.RAW_CONTACT_ID, 0)
                        .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.Note.CONTENT_ITEM_TYPE)
                        .withValue(ContactsContract.CommonDataKinds.Note.NOTE, note)
                        .build());
                }
                if (groupId >= 0) {
                    ops.add(ContentProviderOperation.newInsert(ContactsContract.Data.CONTENT_URI)
                        .withValueBackReference(ContactsContract.Data.RAW_CONTACT_ID, 0)
                        .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.GroupMembership.CONTENT_ITEM_TYPE)
                        .withValue(ContactsContract.CommonDataKinds.GroupMembership.GROUP_ROW_ID, groupId)
                        .build());
                }
                cr.applyBatch(ContactsContract.AUTHORITY, ops);
                saved++;
            }
            JSObject ret = new JSObject();
            ret.put("saved", saved);
            ret.put("skipped", skipped);
            ret.put("merged", merged);
            ret.put("group", groupName);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Contacts error: " + e.getMessage());
        }
    }
}
