package com.orion.tv;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.IOException;
import java.util.HashMap;
import java.util.Map;

/** Orion for Google TV and Android TV: the TV app's pages, shipped inside this app, on the whole screen. */
public class MainActivity extends Activity {
    /** A secure address, which cameras need; nothing is ever fetched from it, see {@link Pages}. */
    private static final String HOME = "https://appassets.androidplatform.net/";
    private static final int CAMERA = 1;

    private WebView page;
    private PermissionRequest waiting;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        page = new WebView(this);
        page.setBackgroundColor(0xFF111315);
        WebSettings settings = page.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setTextZoom(100);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);   // Orion at home has a plain http address
        page.addJavascriptInterface(new Bridge(), "OrionTV");
        page.setWebViewClient(new Pages());
        page.setWebChromeClient(new Cameras());
        setContentView(page);
        page.requestFocus();
        page.loadUrl(HOME + "index.html");
    }

    @Override protected void onPause() { page.onPause(); super.onPause(); }
    @Override protected void onResume() { super.onResume(); page.onResume(); }
    @Override protected void onDestroy() { page.destroy(); super.onDestroy(); }

    /** The app's pages listen to key names; a remote's Back and play keys get theirs here. */
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        String name = nameOf(event.getKeyCode());
        if (name == null) return super.dispatchKeyEvent(event);
        if (event.getAction() == KeyEvent.ACTION_DOWN) {
            page.evaluateJavascript("(document.activeElement||document.body).dispatchEvent(new KeyboardEvent('keydown',{key:'" + name + "',bubbles:true,cancelable:true}))", null);
        }
        return true;
    }

    private static String nameOf(int code) {
        switch (code) {
            case KeyEvent.KEYCODE_BACK: return "Back";
            case KeyEvent.KEYCODE_MEDIA_PLAY: return "MediaPlay";
            case KeyEvent.KEYCODE_MEDIA_PAUSE: return "MediaPause";
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE: return "MediaPlayPause";
            case KeyEvent.KEYCODE_MEDIA_STOP: return "MediaStop";
            case KeyEvent.KEYCODE_MEDIA_REWIND: return "MediaRewind";
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD: return "MediaFastForward";
            default: return null;
        }
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] names, int[] answers) {
        if (request != CAMERA || waiting == null) return;
        if (answers.length > 0 && answers[0] == PackageManager.PERMISSION_GRANTED) waiting.grant(waiting.getResources()); else waiting.deny();
        waiting = null;
    }

    /** What the pages may ask of the device. */
    private class Bridge {
        @JavascriptInterface public String name() { return (Build.MANUFACTURER + " " + Build.MODEL).replaceAll("[^A-Za-z0-9 ._-]", ""); }
        @JavascriptInterface public void leave() { runOnUiThread(MainActivity.this::finish); }
    }

    /** Hands out the pages that came with the app, and opens no other page. */
    private class Pages extends WebViewClient {
        private final Map<String, String> kinds = new HashMap<>();

        Pages() {
            kinds.put("html", "text/html"); kinds.put("js", "text/javascript"); kinds.put("css", "text/css");
            kinds.put("json", "application/json"); kinds.put("png", "image/png");
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            if (!request.getUrl().toString().startsWith(HOME)) return null;
            String file = request.getUrl().getPath().substring(1);
            String kind = kinds.get(file.substring(file.lastIndexOf('.') + 1));
            try {
                return new WebResourceResponse(kind, kind != null && kind.startsWith("image") ? null : "utf-8", getAssets().open(file));
            } catch (IOException missing) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", null, null);
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) { return !request.getUrl().toString().startsWith(HOME); }
    }

    /** Watch together: a camera that is plugged into the TV, once the viewer allows it. Never a microphone. */
    private class Cameras extends WebChromeClient {
        @Override
        public void onPermissionRequest(PermissionRequest request) {
            String[] wanted = request.getResources();
            boolean cameraOnly = wanted.length == 1 && PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(wanted[0]);
            if (!cameraOnly || !getPackageManager().hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)) { request.deny(); return; }
            if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) { request.grant(wanted); return; }
            waiting = request;
            requestPermissions(new String[] {Manifest.permission.CAMERA}, CAMERA);
        }
    }
}
