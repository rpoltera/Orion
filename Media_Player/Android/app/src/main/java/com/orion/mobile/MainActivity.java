package com.orion.mobile;

import android.Manifest;
import android.app.Activity;
import android.app.PictureInPictureParams;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Rational;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.MediaController;
import android.widget.VideoView;
import java.io.File;
import org.json.JSONException;
import org.json.JSONObject;

/** Orion for Android phones and tablets: the player's own pages, with what a phone adds around them. */
public class MainActivity extends Activity {
    private static final String SETUP = "file:///android_asset/setup.html", OFFLINE = "file:///android_asset/offline.html", SERVER = "server";
    private static final int CAMERA = 1;
    private static final long SETTLED = 20_000;          // milliseconds a page that was opened again has to last

    private FrameLayout screen;
    private WebView page;
    private final FullScreen fullScreen = new FullScreen();
    private SharedPreferences saved;
    private PermissionRequest waiting;
    private Downloads downloads;
    private KeptTitle watching;
    private long reopened = -SETTLED;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        saved = getPreferences(MODE_PRIVATE);
        downloads = new Downloads(getApplicationContext());
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        screen = new FrameLayout(this);
        screen.setOnApplyWindowInsetsListener((view, insets) -> { fullScreen.keepClear(insets); return insets; });
        setContentView(screen);
        page = newPage();
        openOrion("");
    }

    private WebView newPage() {
        WebView page = new WebView(this);
        page.setBackgroundColor(getColor(R.color.night));
        WebSettings settings = page.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setTextZoom(100);
        page.addJavascriptInterface(new Bridge(), "OrionApp");
        page.setWebViewClient(new Pages());
        page.setWebChromeClient(new Chrome());
        screen.addView(page, 0);
        return page;
    }

    // A picture-in-picture window still plays, so only a hidden app pauses.
    @Override protected void onStop() { page.onPause(); if (watching != null) watching.pause(); super.onStop(); }
    @Override protected void onStart() { super.onStart(); page.onResume(); }
    @Override protected void onDestroy() { page.destroy(); super.onDestroy(); }

    @Override
    protected void onUserLeaveHint() {
        if (!fullScreen.isOn() || !getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) return;
        enterPictureInPictureMode(new PictureInPictureParams.Builder().setAspectRatio(new Rational(16, 9)).build());
    }

    /** The page knows what Back undoes; when there is nothing left, Back leaves the app. */
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (watching != null) { fullScreen.end(); return; }
        page.evaluateJavascript("Boolean(window.orionBack && window.orionBack())", undone -> { if (!"true".equals(undone)) moveTaskToBack(true); });
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] names, int[] answers) {
        if (request != CAMERA || waiting == null) return;
        if (answers.length > 0 && answers[0] == PackageManager.PERMISSION_GRANTED) waiting.grant(waiting.getResources()); else waiting.deny();
        waiting = null;
    }

    private String server() { return saved.getString(SERVER, ""); }

    /** Orion's page, or the page that asks for its address: always when there is a problem to tell. */
    private void openOrion(String problem) {
        String server = server();
        page.loadUrl(server.isEmpty() || !problem.isEmpty() ? SETUP + "#" + Uri.encode(problem) : server + "/");
    }

    /** What the pages may ask of the phone. */
    private class Bridge {
        /** For the notice that there is a newer app. */
        @JavascriptInterface public String version() { return BuildConfig.VERSION_NAME; }

        /** Titles to take along: see Downloads. */
        @JavascriptInterface public String downloads() { try { return downloads.list().toString(); } catch (JSONException damaged) { return ""; } }
        @JavascriptInterface public void download(String title) throws JSONException {
            JSONObject asked = new JSONObject(title);
            if (asked.getString("url").startsWith(MainActivity.this.server() + "/")) downloads.start(asked);
        }
        @JavascriptInterface public void keepDownloads(String wanted) throws JSONException { downloads.keep(new JSONObject(wanted)); }
        @JavascriptInterface public void removeDownload(String id) throws JSONException { downloads.remove(id); }
        @JavascriptInterface public String playDownload(String id) { runOnUiThread(() -> watch(id)); return ""; }
        @JavascriptInterface public void openDownloads() { runOnUiThread(() -> page.loadUrl(OFFLINE)); }
        @JavascriptInterface public void openOrion() { runOnUiThread(() -> MainActivity.this.openOrion("")); }

        @JavascriptInterface public void changeServer() { runOnUiThread(() -> page.loadUrl(SETUP)); }

        /** Only the setup page needs these; Orion's own pages learn nothing from them they do not know. */
        @JavascriptInterface public String server() { return MainActivity.this.server(); }

        @JavascriptInterface public void connect(String typed) {
            new Thread(() -> {
                String found = ServerFinder.find(typed);
                runOnUiThread(() -> connected(found));
            }).start();
        }
    }

    private void connected(String found) {
        if (isDestroyed() || !String.valueOf(page.getUrl()).startsWith(SETUP)) return;
        if (found == null) { page.evaluateJavascript("notFound()", null); return; }
        saved.edit().putString(SERVER, found).apply();
        openOrion("");
    }

    private void watch(String id) {
        File file = downloads.file(id);
        if (!file.exists() || watching != null) return;
        watching = new KeptTitle(id, file);
        fullScreen.begin(watching, () -> { watching.leave(); watching = null; });
    }

    /** A downloaded title on the whole screen. It goes on where it was left. */
    private class KeptTitle extends FrameLayout {
        private static final int NEARLY_OVER = 60_000;
        private final VideoView video = new VideoView(MainActivity.this);
        private final String at;

        KeptTitle(String id, File file) {
            super(MainActivity.this);
            at = "at:" + id;
            setBackgroundColor(Color.BLACK);
            addView(video, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT, Gravity.CENTER));
            MediaController buttons = new MediaController(MainActivity.this);
            buttons.setAnchorView(video);
            video.setMediaController(buttons);
            video.setOnPreparedListener(ready -> { video.seekTo(saved.getInt(at, 0)); video.start(); });
            video.setOnCompletionListener(over -> fullScreen.end());
            video.setVideoPath(file.getPath());
        }

        void pause() { remember(); video.pause(); }
        void leave() { remember(); video.stopPlayback(); }

        private void remember() {
            int now = video.getCurrentPosition(), whole = video.getDuration();
            if (whole > 0) saved.edit().putInt(at, whole - now < NEARLY_OVER ? 0 : now).apply();
        }
    }

    private class Pages extends WebViewClient {
        /** The page runs by itself, and Android can end it, for want of memory for one. The app would close with it: open it again, unless it ends again and again. */
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            if (view != page) return true;
            fullScreen.end();
            screen.removeView(view);
            view.destroy();
            waiting = null;
            page = newPage();
            boolean again = SystemClock.elapsedRealtime() - reopened < SETTLED;
            reopened = SystemClock.elapsedRealtime();
            openOrion(again ? "Orion's page stopped. Connect to open it again." : "");
            return true;
        }

        /** Orion stays here; every other address opens in the phone's browser. */
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri to = request.getUrl();
            if (!request.isForMainFrame() || (!server().isEmpty() && (to + "/").startsWith(server() + "/"))) return false;
            if ("https".equals(to.getScheme()) || "http".equals(to.getScheme())) {
                try { startActivity(new Intent(Intent.ACTION_VIEW, to)); } catch (ActivityNotFoundException none) { /* no browser on this phone */ }
            }
            return true;
        }

        @Override public void onPageStarted(WebView view, String address, Bitmap icon) { fullScreen.end(); }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) openOrion("Orion does not answer. Is the server on, and this phone on the right network?");
        }
    }

    private class Chrome extends WebChromeClient {
        @Override public void onShowCustomView(View view, CustomViewCallback left) { fullScreen.begin(view, left); }
        @Override public void onHideCustomView() { fullScreen.end(); }

        /** Watch together: the camera, once its owner allows it. Never the microphone. */
        @Override
        public void onPermissionRequest(PermissionRequest request) {
            String[] wanted = request.getResources();
            boolean cameraOnly = wanted.length == 1 && PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(wanted[0]);
            if (!cameraOnly || !request.getOrigin().toString().startsWith(server())) { request.deny(); return; }
            if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) { request.grant(wanted); return; }
            waiting = request;
            requestPermissions(new String[] {Manifest.permission.CAMERA}, CAMERA);
        }
    }

    /** A video on the whole screen, sideways, without the phone's bars. */
    private class FullScreen {
        private View video;
        private WebChromeClient.CustomViewCallback left;

        boolean isOn() { return video != null; }

        void begin(View view, WebChromeClient.CustomViewCallback callback) {
            if (isOn()) { callback.onCustomViewHidden(); return; }
            video = view;
            left = callback;
            screen.addView(video, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
            page.setVisibility(View.INVISIBLE);
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            showBars(false);
        }

        void end() {
            if (!isOn()) return;
            screen.removeView(video);
            video = null;
            page.setVisibility(View.VISIBLE);
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            showBars(true);
            left.onCustomViewHidden();
        }

        /** Keeps the pages out from under the phone's bars and its keyboard; a video may use all of it. */
        @SuppressWarnings("deprecation")
        void keepClear(WindowInsets insets) {
            if (isOn()) screen.setPadding(0, 0, 0, 0);
            else screen.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(), insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
        }

        @SuppressWarnings("deprecation")
        private void showBars(boolean shown) {
            getWindow().getDecorView().setSystemUiVisibility(shown ? View.SYSTEM_UI_FLAG_VISIBLE
                : View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
            screen.requestApplyInsets();
        }
    }
}
