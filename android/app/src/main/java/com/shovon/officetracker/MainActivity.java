package com.shovon.officetracker;

import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private final Handler redraw = new Handler(Looper.getMainLooper());
    // On some phones the WebView stops drawing new seconds until the page is touched, so ask for a redraw every second while the app is open.
    private final Runnable redrawTick = new Runnable() {
        @Override
        public void run() {
            WebView w = getBridge() == null ? null : getBridge().getWebView();
            if (w != null) w.postInvalidateOnAnimation();
            redraw.postDelayed(this, 1000);
        }
    };

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativeToolsPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onResume() {
        super.onResume();
        WebView w = getBridge() == null ? null : getBridge().getWebView();
        if (w != null) { w.onResume(); w.resumeTimers(); }
        redraw.removeCallbacks(redrawTick);
        redraw.post(redrawTick);
    }

    @Override
    public void onPause() {
        redraw.removeCallbacks(redrawTick);
        super.onPause();
    }
}
