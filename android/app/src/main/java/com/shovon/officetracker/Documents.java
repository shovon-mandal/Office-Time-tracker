package com.shovon.officetracker;

import android.content.Context;
import android.util.Base64;
import android.util.Base64OutputStream;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

/** The files behind the Documents page. Names and groups are in the app data (docs), each picture / PDF is its own file in documents/. */
class Documents {
    /** The files that documents use and that are on this phone, newest document first. */
    static List<File> files(Context c, JSONObject data) throws JSONException {
        List<File> out = all(c, data);
        for (java.util.Iterator<File> it = out.iterator(); it.hasNext();) if (!it.next().isFile()) it.remove();
        return out;
    }

    /** The same with the files that are not on this phone (it was moved without a full restore). */
    static List<File> all(Context c, JSONObject data) throws JSONException {
        List<File> out = new ArrayList<>();
        JSONObject docs = data.optJSONObject("docs");
        JSONArray items = docs == null ? null : docs.optJSONArray("items");
        File dir = new File(c.getFilesDir(), "documents");
        for (int i = items == null ? -1 : items.length() - 1; i >= 0; i--) {
            JSONArray files = items.getJSONObject(i).optJSONArray("files");
            for (int k = 0; files != null && k < files.length(); k++) {
                String name = files.getJSONObject(k).optString("f");
                if (name.matches("[a-z0-9]+\\.(jpg|pdf)")) out.add(new File(dir, name));
            }
        }
        return out;
    }

    static String mime(File f) { return f.getName().endsWith(".pdf") ? "application/pdf" : "image/jpeg"; }

    static String base64(File f) throws IOException {
        byte[] b = new byte[(int) f.length()];
        try (java.io.DataInputStream in = new java.io.DataInputStream(new FileInputStream(f))) { in.readFully(b); }
        return Base64.encodeToString(b, Base64.NO_WRAP);
    }

    /** The file as base64, piece by piece, so its size does not matter. */
    static void writeBase64(File f, OutputStream out) throws IOException {
        try (Base64OutputStream b = new Base64OutputStream(out, Base64.NO_WRAP | Base64.NO_CLOSE)) { copy(f, b); }
    }

    static void copy(File f, OutputStream out) throws IOException {
        try (InputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        }
    }
}
