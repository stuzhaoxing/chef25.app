package com.chef25.mobile.nodespike;

import android.app.Activity;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

public abstract class TavernActivity extends Activity implements TavernRuntime.Listener {
    private static final String TAG = "Chef25NodeSpike";
    private WebView tavernWebView;
    private View launchScreen;
    private TextView status;
    private boolean pageFailed;
    private OnBackInvokedCallback webBack;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= 31) {
            // The first app frame already draws the same mark as the starting window.
            getSplashScreen().setOnExitAnimationListener(splash -> splash.remove());
        }
        FrameLayout content = new FrameLayout(this);
        int background = getColor(R.color.launch_background);
        content.setBackgroundColor(background);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(background);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE
            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        FrameLayout viewport = new FrameLayout(this);
        content.addView(viewport);
        // Resize the Tavern viewport above the keyboard on older Android versions.
        getWindow().setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);

        tavernWebView = new WebView(this);
        tavernWebView.setBackgroundColor(background);
        WebSettings settings = tavernWebView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        tavernWebView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                if (pageFailed) return;
                launchScreen.setVisibility(View.GONE);
                Log.i(TAG, "SillyTavern page loaded");
                onTavernPageLoaded(view);
            }

            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                updateBackNavigation();
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                if (request.isForMainFrame()) {
                    onFailure("酒馆页面加载失败（HTTP " + response.getStatusCode() + "）");
                }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    onFailure("酒馆页面加载失败：" + error.getDescription());
                }
            }
        });
        viewport.addView(tavernWebView);

        status = new TextView(this);
        status.setGravity(Gravity.CENTER);
        status.setBackgroundColor(getColor(R.color.chef_paper));
        status.setTextColor(getColor(R.color.chef_ink));
        status.setTextSize(16);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        status.setVisibility(View.GONE);
        viewport.addView(status);

        launchScreen = getLayoutInflater().inflate(R.layout.launch_screen, content, false);
        content.addView(launchScreen);
        View credit = launchScreen.findViewById(R.id.launch_credit);
        content.setOnApplyWindowInsetsListener((view, insets) -> {
            viewport.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            credit.setTranslationY(-insets.getStableInsetBottom());
            return insets.consumeSystemWindowInsets();
        });
        setContentView(content);
        TavernRuntime.INSTANCE.attach(getApplicationContext(), this);
    }

    @Override
    public void onReady() {
        tavernWebView.loadUrl("http://127.0.0.1:8123/");
    }

    @Override
    public void onFailure(String reason) {
        pageFailed = true;
        launchScreen.setVisibility(View.GONE);
        status.setText(reason + "\n请在系统设置中强行停止 App 后重新打开。");
        tavernWebView.setVisibility(View.INVISIBLE);
        status.setVisibility(View.VISIBLE);
        updateBackNavigation();
    }

    private void updateBackNavigation() {
        if (Build.VERSION.SDK_INT < 33) return;
        boolean canGoBack = !isDestroyed() && !pageFailed && tavernWebView.canGoBack();
        if (canGoBack && webBack == null) {
            webBack = tavernWebView::goBack;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT, webBack);
        } else if (!canGoBack && webBack != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(webBack);
            webBack = null;
        }
    }

    @Override
    public void onBackPressed() {
        if (!pageFailed && tavernWebView.canGoBack()) {
            tavernWebView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        TavernRuntime.INSTANCE.detach(this);
        if (Build.VERSION.SDK_INT >= 33 && webBack != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(webBack);
            webBack = null;
        }
        ((FrameLayout) tavernWebView.getParent()).removeView(tavernWebView);
        tavernWebView.destroy();
        super.onDestroy();
    }

    protected void onTavernPageLoaded(WebView view) {}
}
