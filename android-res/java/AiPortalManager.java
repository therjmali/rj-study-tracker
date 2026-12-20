package app.rjtracker.pro;

import android.app.Activity;
import android.app.Dialog;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Color;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.Message;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.core.content.FileProvider;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Native WebView portal host for Claude (claude.ai) and Gemini (gemini.google.com).
 *
 * Strict security & privacy guarantees:
 *  - NEVER calls addJavascriptInterface on any provider or popup WebView.
 *  - NEVER reads, stores, syncs, or logs cookie values, tokens, or credentials.
 *  - Domain-allowlisted HTTPS navigation; everything else opens externally.
 *  - SSL errors are cancelled immediately; mixed content and file access are disabled.
 *  - Per-provider sign-out clears ONLY that provider's cookies & WebStorage origins,
 *    never wiping Capacitor's own CookieManager jar.
 *  - One-shot armed file chooser returns the prepared FileProvider URI strictly when the
 *    user taps the site's own attach button within 60 seconds of arming.
 */
final class AiPortalManager {

  interface EventSink {
    void emit(String jsonDetail);
  }

  interface FileChooserHost {
    void launchFileChooser(ValueCallback<Uri[]> callback, WebChromeClient.FileChooserParams params);
  }

  private static final long ATTACH_TTL_MS = 60_000L;
  private static final long TEMP_DELETE_DELAY_MS = 15_000L;
  private static final int MAX_CONTEXT_BYTES = 5 * 1024 * 1024;
  private static final String CACHE_SUBDIR = "ai_portal";
  private static final String PKG_CLAUDE = "com.anthropic.claude";
  private static final String PKG_GEMINI = "com.google.android.apps.bard";
  private static final String PKG_CHROME = "com.android.chrome";

  private static final String[] ALLOWLIST_HOSTS = new String[]{
      "claude.ai",
      "anthropic.com",
      "gemini.google.com",
      "accounts.google.com",
      "google.com",
      "gstatic.com",
      "googleusercontent.com"
  };

  private static final String[] CLAUDE_COOKIE_URLS = new String[]{
      "https://claude.ai",
      "https://www.claude.ai",
      "https://anthropic.com",
      "https://console.anthropic.com"
  };

  private static final String[] GEMINI_COOKIE_URLS = new String[]{
      "https://gemini.google.com",
      "https://accounts.google.com",
      "https://myaccount.google.com",
      "https://google.com",
      "https://www.google.com"
  };

  private final Activity activity;
  private final EventSink sink;
  private final FileChooserHost chooserHost;
  private final Handler main = new Handler(Looper.getMainLooper());
  private final Map<String, WebView> webViews = new HashMap<>();
  private final Map<String, String> lastUrls = new HashMap<>();
  private final Map<String, List<Long>> authHits = new HashMap<>();

  private FrameLayout overlayHost;
  private String activeProvider = null;
  private boolean visible = false;
  private float leftRatio = 0f, topRatio = 0f, rightRatio = 1f, bottomRatio = 1f;

  private Dialog popupDialog = null;
  private WebView popupWebView = null;

  private final Object armLock = new Object();
  private volatile String armedProvider = null;
  private volatile File armedFile = null;
  private volatile long armedExpiresAt = 0L;
  private Runnable expireRunnable = null;

  private View.OnLayoutChangeListener layoutListener = null;

  AiPortalManager(Activity activity, EventSink sink, FileChooserHost chooserHost) {
    this.activity = activity;
    this.sink = sink;
    this.chooserHost = chooserHost;
    cleanupCacheDir(activity);
  }

  /** Deletes any previously prepared context files from cache. */
  static void cleanupCacheDir(Context ctx) {
    try {
      File dir = new File(ctx.getCacheDir(), CACHE_SUBDIR);
      if (!dir.exists()) return;
      File[] files = dir.listFiles();
      if (files != null) {
        for (File f : files) {
          try { if (f.isFile()) f.delete(); } catch (Throwable ignored) {}
        }
      }
    } catch (Throwable ignored) {}
  }

  private static boolean isValidProvider(String p) {
    return "claude".equals(p) || "gemini".equals(p);
  }

  private static String defaultUrl(String p) {
    return "claude".equals(p) ? "https://claude.ai/new" : "https://gemini.google.com/app";
  }

  private static String officialPackage(String p) {
    return "claude".equals(p) ? PKG_CLAUDE : ("gemini".equals(p) ? PKG_GEMINI : null);
  }

  private static boolean isAllowedUrl(String raw) {
    if (raw == null || raw.trim().isEmpty()) return false;
    try {
      Uri u = Uri.parse(raw.trim());
      if (!"https".equalsIgnoreCase(u.getScheme())) return false;
      String host = u.getHost();
      if (host == null || host.isEmpty()) return false;
      host = host.toLowerCase(Locale.ROOT);
      if (host.endsWith(".")) host = host.substring(0, host.length() - 1);
      for (String allowed : ALLOWLIST_HOSTS) {
        if (host.equals(allowed) || host.endsWith("." + allowed)) return true;
      }
      return false;
    } catch (Throwable t) {
      return false;
    }
  }

  private static String sanitizeUserAgent(String raw) {
    if (raw == null || raw.isEmpty()) return "";
    String ua = raw.replaceAll(";\\s*wv", "")
        .replaceAll("Version/\\d+(?:\\.\\d+)*\\s*", "")
        .replaceAll("\\s{2,}", " ")
        .trim();
    return ua;
  }

  private static String safeFileName(String name, String mime) {
    String fallback = "application/json".equalsIgnoreCase(mime) ? "RJ-Tracker-Context.json" : "RJ-Tracker-Context.md";
    if (name == null) return fallback;
    String s = name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
    while (s.startsWith(".")) s = s.substring(1);
    if (s.isEmpty()) return fallback;
    if (!s.endsWith(".md") && !s.endsWith(".json") && !s.endsWith(".txt")) {
      s = s + ("application/json".equalsIgnoreCase(mime) ? ".json" : ".md");
    }
    return s.length() > 120 ? s.substring(0, 120) : s;
  }

  private File writeContextFile(String fileName, String mime, String content) throws Exception {
    if (content == null) throw new IllegalArgumentException("Empty study data.");
    byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
    if (bytes.length > MAX_CONTEXT_BYTES) throw new IllegalArgumentException("Study data file exceeds 5 MB limit.");
    File dir = new File(activity.getCacheDir(), CACHE_SUBDIR);
    if (!dir.exists() && !dir.mkdirs()) throw new IllegalStateException("Could not create cache directory.");
    File prevArmed;
    synchronized (armLock) {
      prevArmed = armedFile;
    }
    // Delete previous context files so stale copies never linger in cache.
    File[] prev = dir.listFiles();
    if (prev != null) {
      for (File old : prev) {
        if (old.isFile() && (prevArmed == null || !old.getAbsolutePath().equals(prevArmed.getAbsolutePath()))) {
          try { old.delete(); } catch (Throwable ignored) {}
        }
      }
    }
    String safe = safeFileName(fileName, mime);
    File out = new File(dir, safe);
    if (!out.getCanonicalPath().startsWith(dir.getCanonicalPath() + File.separator)) {
      throw new SecurityException("Invalid file path.");
    }
    try (FileOutputStream fos = new FileOutputStream(out)) {
      fos.write(bytes);
      fos.flush();
    }
    return out;
  }

  private void emitEvent(String provider, String type, Map<String, Object> extra) {
    try {
      JSONObject obj = new JSONObject();
      obj.put("provider", provider == null ? "" : provider);
      obj.put("type", type);
      if (extra != null) {
        for (Map.Entry<String, Object> e : extra.entrySet()) {
          obj.put(e.getKey(), e.getValue());
        }
      }
      sink.emit(obj.toString());
    } catch (Throwable ignored) {}
  }

  private void emitSimple(String provider, String type) {
    emitEvent(provider, type, null);
  }

  private void ensureOverlayHost() {
    if (overlayHost != null) return;
    final ViewGroup content = activity.findViewById(android.R.id.content);
    if (content == null) return;
    overlayHost = new FrameLayout(activity);
    overlayHost.setVisibility(View.GONE);
    overlayHost.setBackgroundColor(Color.TRANSPARENT);
    FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
    content.addView(overlayHost, lp);
    layoutListener = (v, l, t, r, b, ol, ot, or, ob) -> {
      if (visible && (r - l != or - ol || b - t != ob - ot)) {
        applyOverlayBounds();
      }
    };
    content.addOnLayoutChangeListener(layoutListener);
  }

  private void applyOverlayBounds() {
    if (overlayHost == null) return;
    ViewGroup content = activity.findViewById(android.R.id.content);
    if (content == null) return;
    int innerW = Math.max(0, content.getWidth() - content.getPaddingLeft() - content.getPaddingRight());
    int innerH = Math.max(0, content.getHeight() - content.getPaddingTop() - content.getPaddingBottom());
    if (innerW <= 0 || innerH <= 0) {
      content.post(this::applyOverlayBounds);
      return;
    }
    int left = Math.round(clamp(leftRatio) * innerW);
    int top = Math.round(clamp(topRatio) * innerH);
    int right = Math.round(clamp(rightRatio) * innerW);
    int bottom = Math.round(clamp(bottomRatio) * innerH);
    int w = Math.max(1, right - left);
    int h = Math.max(1, bottom - top);
    FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(w, h);
    lp.leftMargin = left;
    lp.topMargin = top;
    lp.gravity = Gravity.TOP | Gravity.START;
    overlayHost.setLayoutParams(lp);
  }

  private static float clamp(float v) {
    if (Float.isNaN(v) || Float.isInfinite(v)) return 0f;
    return Math.max(0f, Math.min(1f, v));
  }

  @SuppressWarnings("deprecation")
  private void configureWebView(WebView wv) {
    WebSettings ws = wv.getSettings();
    ws.setJavaScriptEnabled(true);
    ws.setDomStorageEnabled(true);
    ws.setDatabaseEnabled(true);
    ws.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    ws.setAllowFileAccess(false);
    ws.setAllowContentAccess(false);
    ws.setAllowFileAccessFromFileURLs(false);
    ws.setAllowUniversalAccessFromFileURLs(false);
    ws.setSupportMultipleWindows(true);
    ws.setJavaScriptCanOpenWindowsAutomatically(true);
    ws.setSupportZoom(true);
    ws.setBuiltInZoomControls(true);
    ws.setDisplayZoomControls(false);
    ws.setMediaPlaybackRequiresUserGesture(true);
    ws.setCacheMode(WebSettings.LOAD_DEFAULT);
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      ws.setSafeBrowsingEnabled(true);
    }
    String cleanUa = sanitizeUserAgent(ws.getUserAgentString());
    if (!cleanUa.isEmpty()) ws.setUserAgentString(cleanUa);

    CookieManager cm = CookieManager.getInstance();
    cm.setAcceptCookie(true);
    cm.setAcceptThirdPartyCookies(wv, true);
    wv.setOverScrollMode(View.OVER_SCROLL_NEVER);
    // Explicitly NEVER attach any addJavascriptInterface to external provider WebViews.
  }

  private WebView getOrCreateWebView(final String provider, String initialUrl) {
    WebView existing = webViews.get(provider);
    if (existing != null) return existing;

    final WebView wv = new WebView(activity);
    configureWebView(wv);
    wv.setBackgroundColor(Color.TRANSPARENT);
    wv.setDownloadListener(new DownloadListener() {
      @Override
      public void onDownloadStart(String url, String userAgent, String contentDisposition, String mimetype, long contentLength) {
        handleDownload(provider, url, contentDisposition, mimetype);
      }
    });
    wv.setWebViewClient(new WebViewClient() {
      @Override
      public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        String url = request != null && request.getUrl() != null ? request.getUrl().toString() : "";
        if (isAllowedUrl(url)) return false;
        openExternalUrl(url, false);
        Map<String, Object> extra = new HashMap<>();
        extra.put("url", url);
        emitEvent(provider, "external-opened", extra);
        return true;
      }

      @Override
      public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
        lastUrls.put(provider, url);
        Map<String, Object> extra = new HashMap<>();
        extra.put("url", safeHost(url));
        emitEvent(provider, "loading", extra);
        checkAuthBlocked(provider, url);
      }

      @Override
      public void onPageFinished(WebView view, String url) {
        lastUrls.put(provider, url);
        try { CookieManager.getInstance().flush(); } catch (Throwable ignored) {}
        Map<String, Object> extra = new HashMap<>();
        extra.put("canGoBack", view.canGoBack());
        extra.put("status", getAuthStatus(provider));
        emitEvent(provider, "loaded", extra);
        checkAuthBlocked(provider, url);
      }

      @Override
      public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
        handler.cancel();
        Map<String, Object> extra = new HashMap<>();
        extra.put("error", "Secure connection could not be verified (SSL error cancelled).");
        emitEvent(provider, "error", extra);
      }

      @Override
      public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
        if (request == null || !request.isForMainFrame()) return;
        Map<String, Object> extra = new HashMap<>();
        String desc = Build.VERSION.SDK_INT >= 23 && error != null && error.getDescription() != null
            ? error.getDescription().toString() : "Could not load page.";
        extra.put("error", desc);
        emitEvent(provider, "error", extra);
      }

      @Override
      public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
        webViews.remove(provider);
        if (overlayHost != null) overlayHost.removeView(view);
        try { view.destroy(); } catch (Throwable ignored) {}
        emitSimple(provider, "memory-evicted");
        return true;
      }
    });

    wv.setWebChromeClient(new WebChromeClient() {
      @Override
      public void onProgressChanged(WebView view, int newProgress) {
        Map<String, Object> extra = new HashMap<>();
        extra.put("progress", newProgress);
        emitEvent(provider, "progress", extra);
      }

      @Override
      public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
        return openAuthPopup(provider, resultMsg);
      }

      @Override
      public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> filePathCallback, FileChooserParams fileChooserParams) {
        return handleFileChooser(provider, filePathCallback, fileChooserParams);
      }
    });

    webViews.put(provider, wv);
    if (overlayHost != null) {
      FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
          ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
      overlayHost.addView(wv, lp);
    }
    String target = isAllowedUrl(initialUrl) ? initialUrl : defaultUrl(provider);
    wv.loadUrl(target);
    return wv;
  }

  private boolean openAuthPopup(final String provider, Message resultMsg) {
    try {
      closePopup();
      final Dialog dialog = new Dialog(activity, android.R.style.Theme_DeviceDefault_Light_NoActionBar);
      LinearLayout root = new LinearLayout(activity);
      root.setOrientation(LinearLayout.VERTICAL);
      root.setBackgroundColor(Color.WHITE);
      androidx.core.view.ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
        androidx.core.graphics.Insets bars = insets.getInsets(
            androidx.core.view.WindowInsetsCompat.Type.systemBars()
                | androidx.core.view.WindowInsetsCompat.Type.displayCutout()
                | androidx.core.view.WindowInsetsCompat.Type.ime());
        v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
        return androidx.core.view.WindowInsetsCompat.CONSUMED;
      });

      LinearLayout bar = new LinearLayout(activity);
      bar.setOrientation(LinearLayout.HORIZONTAL);
      bar.setGravity(Gravity.CENTER_VERTICAL);
      bar.setBackgroundColor(Color.parseColor("#F5F5F5"));
      int pad = Math.round(12 * activity.getResources().getDisplayMetrics().density);
      bar.setPadding(pad, pad / 2, pad, pad / 2);

      final TextView title = new TextView(activity);
      title.setText("Sign in");
      title.setTextSize(14f);
      title.setTextColor(Color.parseColor("#111827"));
      title.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

      TextView closeBtn = new TextView(activity);
      closeBtn.setText("Close");
      closeBtn.setTextSize(14f);
      closeBtn.setTextColor(Color.parseColor("#2563EB"));
      closeBtn.setPadding(pad, pad / 2, pad / 2, pad / 2);
      closeBtn.setOnClickListener(v -> closePopup());

      bar.addView(title);
      bar.addView(closeBtn);
      root.addView(bar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

      final WebView pop = new WebView(activity);
      configureWebView(pop);
      pop.setWebViewClient(new WebViewClient() {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
          String url = request != null && request.getUrl() != null ? request.getUrl().toString() : "";
          if (isAllowedUrl(url)) return false;
          openExternalUrl(url, false);
          return true;
        }

        @Override
        public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
          title.setText(safeHost(url));
          checkAuthBlocked(provider, url);
        }

        @Override
        public void onPageFinished(WebView view, String url) {
          try { CookieManager.getInstance().flush(); } catch (Throwable ignored) {}
          checkAuthBlocked(provider, url);
        }

        @Override
        public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
          handler.cancel();
        }
      });
      pop.setWebChromeClient(new WebChromeClient() {
        @Override
        public void onCloseWindow(WebView window) {
          closePopup();
          Map<String, Object> extra = new HashMap<>();
          extra.put("status", getAuthStatus(provider));
          emitEvent(provider, "auth-status", extra);
        }
      });

      root.addView(pop, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
      dialog.setContentView(root);
      dialog.setOnDismissListener(d -> {
        if (popupWebView != null) {
          try { popupWebView.destroy(); } catch (Throwable ignored) {}
          popupWebView = null;
        }
        popupDialog = null;
      });
      Window w = dialog.getWindow();
      if (w != null) {
        w.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
        androidx.core.view.WindowInsetsControllerCompat popCtrl =
            androidx.core.view.WindowCompat.getInsetsController(w, w.getDecorView());
        if (popCtrl != null) {
          popCtrl.setSystemBarsBehavior(
              androidx.core.view.WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
          popCtrl.hide(androidx.core.view.WindowInsetsCompat.Type.statusBars());
        }
      }
      popupDialog = dialog;
      popupWebView = pop;
      dialog.show();

      WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
      transport.setWebView(pop);
      resultMsg.sendToTarget();
      return true;
    } catch (Throwable t) {
      closePopup();
      return false;
    }
  }

  private void closePopup() {
    Dialog d = popupDialog;
    popupDialog = null;
    if (d != null) {
      try { if (d.isShowing()) d.dismiss(); } catch (Throwable ignored) {}
    }
    if (popupWebView != null) {
      try { popupWebView.destroy(); } catch (Throwable ignored) {}
      popupWebView = null;
    }
  }

  private static String safeHost(String url) {
    try {
      String h = Uri.parse(url).getHost();
      return h == null ? "" : h;
    } catch (Throwable t) {
      return "";
    }
  }

  private void checkAuthBlocked(String provider, String url) {
    if (url == null) return;
    String lower = url.toLowerCase(Locale.ROOT);
    boolean explicitBlock = lower.contains("accounts.google.com/v3/signin/rejected")
        || lower.contains("disallowed_useragent")
        || lower.contains("/signin/rejected")
        || (lower.contains("accounts.google.com") && lower.contains("error=access_denied"));
    boolean looped = false;
    if (lower.contains("accounts.google.com/v3/signin/identifier")
        || lower.contains("accounts.google.com/signin/v2/identifier")
        || lower.contains("accounts.google.com/servicelogin")) {
      long now = SystemClock.elapsedRealtime();
      List<Long> hits = authHits.get(provider);
      if (hits == null) {
        hits = new ArrayList<>();
        authHits.put(provider, hits);
      }
      hits.add(now);
      while (!hits.isEmpty() && now - hits.get(0) > 15_000L) hits.remove(0);
      if (hits.size() >= 4) {
        looped = true;
        hits.clear();
      }
    }
    if (explicitBlock || looped) {
      emitSimple(provider, "auth-blocked");
    }
  }

  private boolean handleFileChooser(String provider, ValueCallback<Uri[]> callback, WebChromeClient.FileChooserParams params) {
    final File fileToSupply;
    synchronized (armLock) {
      if (provider.equals(armedProvider) && armedFile != null && armedFile.exists()
          && SystemClock.elapsedRealtime() <= armedExpiresAt) {
        fileToSupply = armedFile;
      } else {
        fileToSupply = null;
      }
    }
    if (fileToSupply != null) {
      clearArmed(false);
      try {
        Uri uri = FileProvider.getUriForFile(activity, activity.getPackageName() + ".fileprovider", fileToSupply);
        callback.onReceiveValue(new Uri[]{uri});
        emitSimple(provider, "attach-consumed");
        // Delete temp file once Chromium has had time to read the stream.
        main.postDelayed(() -> {
          try { if (fileToSupply.exists()) fileToSupply.delete(); } catch (Throwable ignored) {}
        }, TEMP_DELETE_DELAY_MS);
        return true;
      } catch (Throwable t) {
        Map<String, Object> extra = new HashMap<>();
        extra.put("error", "Could not attach prepared study file.");
        emitEvent(provider, "error", extra);
        try { callback.onReceiveValue(null); } catch (Throwable ignored) {}
        return true;
      }
    }
    // Not armed: always open the user's normal picker.
    try {
      chooserHost.launchFileChooser(callback, params);
      return true;
    } catch (Throwable t) {
      try { callback.onReceiveValue(null); } catch (Throwable ignored) {}
      return false;
    }
  }

  private void clearArmed(boolean emitCancel) {
    final String prevProvider;
    final Runnable toRemove;
    synchronized (armLock) {
      prevProvider = armedProvider;
      armedProvider = null;
      armedFile = null;
      armedExpiresAt = 0L;
      toRemove = expireRunnable;
      expireRunnable = null;
    }
    if (toRemove != null) {
      main.removeCallbacks(toRemove);
    }
    if (emitCancel && prevProvider != null) {
      emitSimple(prevProvider, "attach-cancelled");
    }
  }

  private void handleDownload(String provider, String url, String contentDisposition, String mimetype) {
    if (url == null || !url.startsWith("https://")) {
      Map<String, Object> extra = new HashMap<>();
      extra.put("error", "Download link is not supported inside the portal.");
      emitEvent(provider, "error", extra);
      return;
    }
    try {
      DownloadManager dm = (DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE);
      if (dm == null) {
        openExternalUrl(url, false);
        return;
      }
      DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
      req.setMimeType(mimetype);
      String name = URLUtil.guessFileName(url, contentDisposition, mimetype);
      req.setTitle(name);
      req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
      req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
      dm.enqueue(req);
    } catch (Throwable t) {
      openExternalUrl(url, false);
    }
  }

  /* ───────────────────────────── Public API (called on UI thread) ───────────────────────────── */

  boolean show(String provider, String url, float left, float top, float right, float bottom) {
    if (!isValidProvider(provider)) return false;
    try {
      ensureOverlayHost();
      if (overlayHost == null) return false;
      this.activeProvider = provider;
      this.leftRatio = left;
      this.topRatio = top;
      this.rightRatio = right;
      this.bottomRatio = bottom;
      this.visible = true;

      for (Map.Entry<String, WebView> e : webViews.entrySet()) {
        e.getValue().setVisibility(provider.equals(e.getKey()) ? View.VISIBLE : View.GONE);
      }
      WebView wv = getOrCreateWebView(provider, url);
      wv.setVisibility(View.VISIBLE);
      wv.onResume();
      overlayHost.setVisibility(View.VISIBLE);
      applyOverlayBounds();
      overlayHost.bringToFront();

      Map<String, Object> extra = new HashMap<>();
      extra.put("canGoBack", wv.canGoBack());
      extra.put("status", getAuthStatus(provider));
      emitEvent(provider, "auth-status", extra);
      return true;
    } catch (Throwable t) {
      Map<String, Object> extra = new HashMap<>();
      extra.put("error", "WebView is unavailable on this device.");
      emitEvent(provider, "error", extra);
      return false;
    }
  }

  void hide(String providerOrEmpty) {
    if (providerOrEmpty != null && !providerOrEmpty.isEmpty() && !providerOrEmpty.equals(activeProvider)) {
      return;
    }
    this.visible = false;
    if (overlayHost != null) overlayHost.setVisibility(View.GONE);
  }

  void reload(String provider) {
    if (!isValidProvider(provider)) return;
    WebView wv = webViews.get(provider);
    if (wv != null) {
      String cur = wv.getUrl();
      if (cur == null || cur.isEmpty() || "about:blank".equals(cur)) {
        wv.loadUrl(defaultUrl(provider));
      } else {
        wv.reload();
      }
    }
  }

  boolean goBack(String providerOrEmpty) {
    if (popupDialog != null && popupDialog.isShowing()) {
      if (popupWebView != null && popupWebView.canGoBack()) {
        popupWebView.goBack();
      } else {
        closePopup();
      }
      return true;
    }
    String target = (providerOrEmpty == null || providerOrEmpty.isEmpty()) ? activeProvider : providerOrEmpty;
    if (target == null || !visible) return false;
    WebView wv = webViews.get(target);
    if (wv != null && wv.canGoBack()) {
      wv.goBack();
      return true;
    }
    return false;
  }

  boolean handleBackPressed() {
    return goBack("");
  }

  String armAttach(String provider, String fileName, String mime, String content) {
    if (!isValidProvider(provider)) return "{\"ok\":false,\"error\":\"Unknown provider.\"}";
    try {
      clearArmed(false);
      File file = writeContextFile(fileName, mime, content);
      final String pCopy = provider;
      final Runnable exp = () -> {
        final File expired;
        synchronized (armLock) {
          if (!pCopy.equals(armedProvider)) return;
          expired = armedFile;
        }
        clearArmed(false);
        if (expired != null && expired.exists()) {
          try { expired.delete(); } catch (Throwable ignored) {}
        }
        emitSimple(pCopy, "attach-expired");
      };
      synchronized (armLock) {
        this.armedProvider = provider;
        this.armedFile = file;
        this.armedExpiresAt = SystemClock.elapsedRealtime() + ATTACH_TTL_MS;
        this.expireRunnable = exp;
      }
      main.postDelayed(exp, ATTACH_TTL_MS);
      JSONObject res = new JSONObject();
      res.put("ok", true);
      res.put("expiresAt", System.currentTimeMillis() + ATTACH_TTL_MS);
      return res.toString();
    } catch (Throwable t) {
      String msg = t.getMessage() == null ? "Could not prepare file." : t.getMessage();
      return "{\"ok\":false,\"error\":" + JSONObject.quote(msg) + "}";
    }
  }

  void cancelAttach(String providerOrEmpty) {
    final File f;
    synchronized (armLock) {
      if (providerOrEmpty != null && !providerOrEmpty.isEmpty() && !providerOrEmpty.equals(armedProvider)) return;
      f = armedFile;
    }
    clearArmed(true);
    if (f != null && f.exists()) {
      try { f.delete(); } catch (Throwable ignored) {}
    }
  }

  String shareToApp(String provider, String fileName, String mime, String content, String starterPrompt) {
    try {
      File file = writeContextFile(fileName, mime, content);
      Uri uri = FileProvider.getUriForFile(activity, activity.getPackageName() + ".fileprovider", file);
      String pkg = officialPackage(provider);
      PackageManager pm = activity.getPackageManager();
      String[] mimes = "application/json".equalsIgnoreCase(mime)
          ? new String[]{"application/json", "text/plain"}
          : new String[]{"text/markdown", "text/plain"};

      if (pkg != null && isPackageInstalled(pkg)) {
        for (String tryMime : mimes) {
          Intent direct = new Intent(Intent.ACTION_SEND);
          direct.setType(tryMime);
          direct.setPackage(pkg);
          direct.putExtra(Intent.EXTRA_STREAM, uri);
          if (starterPrompt != null && !starterPrompt.isEmpty()) {
            direct.putExtra(Intent.EXTRA_TEXT, starterPrompt);
          }
          direct.setClipData(ClipData.newRawUri("RJ Tracker Context", uri));
          direct.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
          List<ResolveInfo> resolved = pm.queryIntentActivities(direct, 0);
          if (resolved != null && !resolved.isEmpty()) {
            activity.startActivity(direct);
            return "{\"ok\":true,\"target\":\"app\"}";
          }
        }
      }

      Intent generic = new Intent(Intent.ACTION_SEND);
      generic.setType(mimes[0]);
      generic.putExtra(Intent.EXTRA_STREAM, uri);
      if (starterPrompt != null && !starterPrompt.isEmpty()) {
        generic.putExtra(Intent.EXTRA_TEXT, starterPrompt);
      }
      generic.setClipData(ClipData.newRawUri("RJ Tracker Context", uri));
      generic.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
      Intent chooser = Intent.createChooser(generic, "Share study data to AI");
      chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      activity.startActivity(chooser);
      return "{\"ok\":true,\"target\":\"chooser\"}";
    } catch (Throwable t) {
      String msg = t.getMessage() == null ? "Could not share file." : t.getMessage();
      return "{\"ok\":false,\"error\":" + JSONObject.quote(msg) + "}";
    }
  }

  boolean isPackageInstalled(String pkg) {
    if (pkg == null || pkg.isEmpty()) return false;
    try {
      activity.getPackageManager().getPackageInfo(pkg, 0);
      return true;
    } catch (Throwable t) {
      return false;
    }
  }

  boolean isOfficialAppInstalled(String provider) {
    return isPackageInstalled(officialPackage(provider));
  }

  boolean openOfficialApp(String provider) {
    String pkg = officialPackage(provider);
    if (pkg == null) return false;
    try {
      Intent launch = activity.getPackageManager().getLaunchIntentForPackage(pkg);
      if (launch == null) return false;
      launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      activity.startActivity(launch);
      return true;
    } catch (Throwable t) {
      return false;
    }
  }

  boolean openExternalUrl(String rawUrl, boolean preferChrome) {
    if (rawUrl == null || rawUrl.trim().isEmpty()) return false;
    try {
      Uri u = Uri.parse(rawUrl.trim());
      String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase(Locale.ROOT);
      if (!"https".equals(scheme) && !"http".equals(scheme)) return false;
      if (preferChrome && isPackageInstalled(PKG_CHROME)) {
        try {
          Intent chrome = new Intent(Intent.ACTION_VIEW, u);
          chrome.setPackage(PKG_CHROME);
          chrome.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
          activity.startActivity(chrome);
          return true;
        } catch (ActivityNotFoundException ignored) { /* fall through */ }
      }
      Intent intent = new Intent(Intent.ACTION_VIEW, u);
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      activity.startActivity(intent);
      return true;
    } catch (Throwable t) {
      return false;
    }
  }

  /**
   * Best-effort sign-in status based STRICTLY on known cookie NAMES.
   * Cookie values are immediately discarded and never stored, returned, or logged.
   */
  String getAuthStatus(String provider) {
    if (!isValidProvider(provider)) return "unknown";
    try {
      CookieManager cm = CookieManager.getInstance();
      String[] urls = "claude".equals(provider) ? CLAUDE_COOKIE_URLS : GEMINI_COOKIE_URLS;
      boolean sawAnyCookie = false;
      for (String url : urls) {
        String header = cm.getCookie(url);
        if (header == null || header.trim().isEmpty()) continue;
        sawAnyCookie = true;
        String[] pairs = header.split(";");
        for (String pair : pairs) {
          int eq = pair.indexOf('=');
          String name = (eq >= 0 ? pair.substring(0, eq) : pair).trim();
          if ("claude".equals(provider)) {
            if ("sessionKey".equals(name) || "__Secure-next-auth.session-token".equals(name)) {
              return "signed-in";
            }
          } else {
            if ("__Secure-1PSID".equals(name) || "__Secure-3PSID".equals(name) || "SID".equals(name)) {
              return "signed-in";
            }
          }
        }
      }
      return sawAnyCookie ? "unknown" : "signed-out";
    } catch (Throwable t) {
      return "unknown";
    }
  }

  /**
   * Per-provider sign-out: expires ONLY that provider's cookies and deletes its WebStorage origins.
   * NEVER calls removeAllCookies(), so the Capacitor app's own CookieManager jar stays intact.
   */
  boolean signOut(String provider) {
    if (!isValidProvider(provider)) return false;
    try {
      CookieManager cm = CookieManager.getInstance();
      String[] urls = "claude".equals(provider) ? CLAUDE_COOKIE_URLS : GEMINI_COOKIE_URLS;
      WebStorage storage = WebStorage.getInstance();

      for (String url : urls) {
        String header = cm.getCookie(url);
        if (header != null && !header.trim().isEmpty()) {
          String host = safeHost(url);
          String rootDomain = "claude".equals(provider)
              ? (host.endsWith("anthropic.com") ? ".anthropic.com" : ".claude.ai")
              : ".google.com";
          for (String pair : header.split(";")) {
            int eq = pair.indexOf('=');
            String name = (eq >= 0 ? pair.substring(0, eq) : pair).trim();
            if (name.isEmpty()) continue;
            String base = name + "=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/";
            cm.setCookie(url, base);
            cm.setCookie(url, base + "; Secure");
            cm.setCookie(url, base + "; Domain=" + host);
            cm.setCookie(url, base + "; Domain=" + host + "; Secure");
            cm.setCookie(url, base + "; Domain=" + rootDomain);
            cm.setCookie(url, base + "; Domain=" + rootDomain + "; Secure");
          }
        }
        try { storage.deleteOrigin(url); } catch (Throwable ignored) {}
      }
      cm.flush();

      boolean wasShowing = visible && provider.equals(activeProvider);
      WebView old = webViews.remove(provider);
      if (old != null) {
        if (overlayHost != null) overlayHost.removeView(old);
        try {
          old.stopLoading();
          old.clearCache(true);
          old.clearHistory();
          old.destroy();
        } catch (Throwable ignored) {}
      }
      lastUrls.remove(provider);
      authHits.remove(provider);

      emitSimple(provider, "session-cleared");
      if (wasShowing) {
        show(provider, defaultUrl(provider), leftRatio, topRatio, rightRatio, bottomRatio);
      }
      return true;
    } catch (Throwable t) {
      return false;
    }
  }

  void onPause() {
    for (WebView wv : webViews.values()) {
      try { wv.onPause(); } catch (Throwable ignored) {}
    }
    try { CookieManager.getInstance().flush(); } catch (Throwable ignored) {}
  }

  void onResume() {
    if (visible && activeProvider != null) {
      WebView wv = webViews.get(activeProvider);
      if (wv != null) {
        try { wv.onResume(); } catch (Throwable ignored) {}
      }
    }
  }

  /** Destroy hidden WebViews on low memory and all WebViews on critical pressure. */
  void onTrimMemory(boolean critical) {
    if (critical) {
      destroyAllViews(true);
      return;
    }
    List<String> toEvict = new ArrayList<>();
    for (Map.Entry<String, WebView> e : webViews.entrySet()) {
      if (!visible || !e.getKey().equals(activeProvider)) {
        toEvict.add(e.getKey());
      }
    }
    for (String p : toEvict) {
      WebView wv = webViews.remove(p);
      if (wv != null) {
        if (overlayHost != null) overlayHost.removeView(wv);
        try { wv.destroy(); } catch (Throwable ignored) {}
        emitSimple(p, "memory-evicted");
      }
    }
  }

  private void destroyAllViews(boolean notify) {
    closePopup();
    for (Map.Entry<String, WebView> e : webViews.entrySet()) {
      WebView wv = e.getValue();
      if (overlayHost != null) overlayHost.removeView(wv);
      try { wv.destroy(); } catch (Throwable ignored) {}
      if (notify) emitSimple(e.getKey(), "memory-evicted");
    }
    webViews.clear();
  }

  void onDestroy() {
    clearArmed(false);
    destroyAllViews(false);
    if (layoutListener != null) {
      ViewGroup content = activity.findViewById(android.R.id.content);
      if (content != null) content.removeOnLayoutChangeListener(layoutListener);
      layoutListener = null;
    }
    overlayHost = null;
  }
}
