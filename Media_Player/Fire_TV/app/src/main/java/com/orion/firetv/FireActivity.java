package com.orion.firetv;

import android.os.Bundle;
import android.view.KeyEvent;
import android.view.ViewGroup;
import android.webkit.WebView;
import com.orion.tv.MainActivity;

/** Orion for Fire TV: the Google TV app, and the keys only a Fire TV remote has. What they do is in firetv.js. */
public class FireActivity extends MainActivity {
    private WebView page;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        page = (WebView) ((ViewGroup) findViewById(android.R.id.content)).getChildAt(0);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        String name = nameOf(event.getKeyCode());
        if (name == null) return super.dispatchKeyEvent(event);
        if (event.getAction() == KeyEvent.ACTION_DOWN) page.evaluateJavascript("window.orionFireTV&&orionFireTV." + name + "()", null);
        return true;
    }

    private static String nameOf(int code) {
        switch (code) {
            case KeyEvent.KEYCODE_MENU: return "menu";
            case KeyEvent.KEYCODE_CHANNEL_UP: return "channelUp";
            case KeyEvent.KEYCODE_CHANNEL_DOWN: return "channelDown";
            default: return null;
        }
    }
}
