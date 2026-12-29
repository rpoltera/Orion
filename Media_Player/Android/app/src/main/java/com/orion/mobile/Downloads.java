package com.orion.mobile;

import android.app.DownloadManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import java.io.File;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Titles kept on this phone, in the app's own folder. Android's download manager fetches them, also while the app is closed.
 * Orion's pages decide what is kept and for how long: { person, titles: [{ id, person, title, sub, until, state, percent }] }.
 */
class Downloads {
    private static final String LIST = "list", FOLDER = "titles", LOADING = "loading", DONE = "done", FAILED = "failed";

    private final Context app;
    private final DownloadManager manager;
    private final SharedPreferences saved;

    Downloads(Context app) {
        this.app = app;
        manager = app.getSystemService(DownloadManager.class);
        saved = app.getSharedPreferences("downloads", Context.MODE_PRIVATE);
    }

    /** The list as it is now, without what is out of date. */
    synchronized JSONObject list() throws JSONException {
        JSONObject all = read();
        JSONArray kept = new JSONArray(), titles = all.getJSONArray("titles");
        for (int i = 0; i < titles.length(); i++) {
            JSONObject title = titles.getJSONObject(i);
            if (title.getLong("until") < System.currentTimeMillis()) { delete(title); continue; }
            if (LOADING.equals(title.getString("state"))) look(title);
            else if (DONE.equals(title.getString("state")) && !file(title.getString("id")).exists()) continue;
            kept.put(title);
        }
        return save(all.put("titles", kept));
    }

    /** asked: { id, person, title, sub, size, until, url, token } */
    synchronized void start(JSONObject asked) throws JSONException {
        String id = nameOf(asked.getString("id"));
        remove(id);
        DownloadManager.Request request = new DownloadManager.Request(Uri.parse(asked.getString("url")))
            .addRequestHeader("Authorization", "Bearer " + asked.getString("token"))
            .setTitle(asked.getString("title")).setDescription(asked.optString("sub"))
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
            .setDestinationInExternalFilesDir(app, FOLDER, id + ".mp4");
        asked.remove("token");
        asked.remove("url");
        JSONObject all = read();
        all.getJSONArray("titles").put(asked.put("id", id).put("state", LOADING).put("percent", 0).put("job", manager.enqueue(request)));
        save(all);
    }

    /** wanted: { person, titles: [{ id, until }] }. This person's other titles go away. */
    synchronized void keep(JSONObject wanted) throws JSONException {
        JSONObject all = list(), until = new JSONObject();
        JSONArray kept = new JSONArray(), titles = all.getJSONArray("titles"), asked = wanted.getJSONArray("titles");
        for (int i = 0; i < asked.length(); i++) until.put(asked.getJSONObject(i).getString("id"), asked.getJSONObject(i).getLong("until"));
        for (int i = 0; i < titles.length(); i++) {
            JSONObject title = titles.getJSONObject(i);
            String id = title.getString("id");
            if (!title.getString("person").equals(wanted.getString("person"))) kept.put(title);
            else if (until.has(id)) kept.put(title.put("until", until.getLong(id)));
            else delete(title);
        }
        save(all.put("person", wanted.getString("person")).put("titles", kept));
    }

    synchronized void remove(String id) throws JSONException {
        JSONObject all = read();
        JSONArray kept = new JSONArray(), titles = all.getJSONArray("titles");
        for (int i = 0; i < titles.length(); i++) {
            JSONObject title = titles.getJSONObject(i);
            if (title.getString("id").equals(id)) delete(title); else kept.put(title);
        }
        save(all.put("titles", kept));
    }

    File file(String id) { return new File(app.getExternalFilesDir(FOLDER), nameOf(id) + ".mp4"); }

    private static String nameOf(String id) { return id.replaceAll("[^\\w-]", ""); }

    private void look(JSONObject title) throws JSONException {
        try (Cursor job = manager.query(new DownloadManager.Query().setFilterById(title.getLong("job")))) {
            if (job == null || !job.moveToFirst()) { title.put("state", FAILED); return; }
            int status = job.getInt(job.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
            long whole = job.getLong(job.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES)), here = job.getLong(job.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
            title.put("percent", whole > 0 ? 100 * here / whole : 0);
            if (status == DownloadManager.STATUS_SUCCESSFUL) title.put("state", DONE);
            if (status == DownloadManager.STATUS_FAILED) title.put("state", FAILED);
        }
    }

    private void delete(JSONObject title) throws JSONException {
        manager.remove(title.getLong("job"));                    // a finished file too
        file(title.getString("id")).delete();
    }

    private JSONObject read() throws JSONException {
        String list = saved.getString(LIST, "");
        return list.isEmpty() ? new JSONObject().put("person", "").put("titles", new JSONArray()) : new JSONObject(list);
    }

    private JSONObject save(JSONObject all) {
        saved.edit().putString(LIST, all.toString()).apply();
        return all;
    }
}
