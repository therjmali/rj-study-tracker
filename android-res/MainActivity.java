package app.rjtracker.pro;

import android.app.ActivityManager;
import android.appwidget.AppWidgetManager;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import org.json.JSONObject;

import java.lang.ref.WeakReference;
import java.util.List;

/**
 * Native glue for the web app:
 *  - safe-area insets + theme-coloured system bars (edge-to-edge is enforced on modern Android)
 *  - live timer notification with quick actions, and a finish alarm that works with the screen off
 *  - saving backup files to Downloads or a folder the student picked, with retention
 *  - one universal app icon (the student's picture) for the recent-apps card, notifications and widgets;
 *    no extra home-screen shortcut is ever created
 */
public class MainActivity extends BridgeActivity {

  private static final int DEFAULT_BG = Color.parseColor("#ECDFC8");
  private static final String SHORTCUT_ID = "rj-custom-icon";
  private static final String PKG_CLAUDE = "com.anthropic.claude";
  private static final String PKG_GEMINI = "com.google.android.apps.bard";
  private static final String AI_CACHE_SUBDIR = "ai_portal";
  private static final int MAX_SHARE_CONTEXT_BYTES = 5 * 1024 * 1024;

  /** The live activity (if any), so the manifest-declared receiver can wake the web view. */
  private static WeakReference<MainActivity> current = new WeakReference<>(null);

  private ActivityResultLauncher<Uri> folderPicker;
  private volatile String sessionBootTheme = "";

  /** Tell the web layer to pull the native action queue. No-op when the app is not running. */
  static void wakeWebView() {
    MainActivity a = current.get();
    if (a != null) a.js("window.dispatchEvent(new Event('rj:native-wake'))");
  }

  @Override
  public void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    if (savedInstanceState != null) {
      sessionBootTheme = savedInstanceState.getString("rj_session_boot_theme", "");
    }

    // Phones stay in portrait; tablets and foldables rotate freely (respecting the user's rotation lock)
    // and fill the whole screen instead of being letterboxed into a portrait strip.
    boolean largeScreen = getResources().getConfiguration().smallestScreenWidthDp >= 600;
    setRequestedOrientation(largeScreen
        ? ActivityInfo.SCREEN_ORIENTATION_FULL_USER
        : ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);

    WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      getWindow().getAttributes().layoutInDisplayCutoutMode =
          android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      getWindow().getAttributes().layoutInDisplayCutoutMode =
          android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
    }

    final View content = findViewById(android.R.id.content);
    ViewCompat.setOnApplyWindowInsetsListener(content, (v, insets) -> {
      Insets bars = insets.getInsets(
          WindowInsetsCompat.Type.systemBars()
              | WindowInsetsCompat.Type.displayCutout()
              | WindowInsetsCompat.Type.ime());
      v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
      return WindowInsetsCompat.CONSUMED;
    });

    applyBars(DEFAULT_BG, true);
    retireLegacyShortcut();

    android.content.SharedPreferences perfPrefs = getSharedPreferences("rj_perf", Context.MODE_PRIVATE);
    if (perfPrefs.getBoolean("perf_safe_fallback", false)) {
      recoveredRendererThisLaunch = true;
      perfPrefs.edit().putBoolean("perf_safe_fallback", false).apply();
    }

    // Smoothness & stability of the WebView: avoid duplicate View-level FBO hardware layers on Chromium WebView,
    // keep the renderer at foreground priority, and recover gracefully if Chromium evicts the renderer under OOM.
    try {
      android.webkit.WebView wv = getBridge().getWebView();
      wv.setOverScrollMode(View.OVER_SCROLL_NEVER);
      wv.setLayerType(View.LAYER_TYPE_NONE, null);
      if (android.os.Build.VERSION.SDK_INT >= 26) {
        wv.setRendererPriorityPolicy(android.webkit.WebView.RENDERER_PRIORITY_IMPORTANT, false);
      }
      getBridge().addWebViewListener(new WebViewListener() {
        @Override
        public boolean onRenderProcessGone(WebView webView, RenderProcessGoneDetail detail) {
          try {
            getSharedPreferences("rj_perf", Context.MODE_PRIVATE)
                .edit()
                .putBoolean("perf_safe_fallback", true)
                .apply();
            runOnUiThread(() -> {
              if (!isFinishing() && !isDestroyed()) {
                try {
                  recreate();
                } catch (Throwable ignored) {}
              }
            });
          } catch (Throwable ignored) {}
          return true;
        }
      });
    } catch (Throwable ignored) { /* best effort */ }

    folderPicker = registerForActivityResult(new ActivityResultContracts.OpenDocumentTree(), uri -> {
      if (uri == null) {
        js("window.dispatchEvent(new CustomEvent('rj:folder-picked',{detail:{cancelled:true}}))");
        return;
      }
      try {
        getContentResolver().takePersistableUriPermission(uri,
            Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
      } catch (Exception ignored) {
        // already persisted or not offered
      }
      String name = prettyTreeName(uri);
      js("window.dispatchEvent(new CustomEvent('rj:folder-picked',{detail:{uri:" + q(uri.toString()) + ",name:" + q(name) + "}}))");
    });

    cleanupAiShareCache(getApplicationContext());

    current = new WeakReference<>(this);
    NativeNotifier.ensureChannels(this);

    if (getBridge() != null && getBridge().getWebView() != null) {
      getBridge().getWebView().addJavascriptInterface(new RJBridge(), "RJNative");
    }

    getOnBackPressedDispatcher().addCallback(this, new androidx.activity.OnBackPressedCallback(true) {
      @Override
      public void handleOnBackPressed() {
        js("window.dispatchEvent(new CustomEvent('rj:hardware-back'))");
      }
    });

    handleLaunchIntent(getIntent());
  }

  private boolean recoveredRendererThisLaunch = false;

  @Override
  public void onTrimMemory(int level) {
    super.onTrimMemory(level);
    final boolean isCritical = level == TRIM_MEMORY_RUNNING_CRITICAL || level >= TRIM_MEMORY_COMPLETE;
    final boolean isLow = level == TRIM_MEMORY_RUNNING_LOW || isCritical || level >= TRIM_MEMORY_BACKGROUND;
    if (!isLow) return;
    try {
      WebView wv = getBridge() != null ? getBridge().getWebView() : null;
      if (wv != null) {
        wv.post(() -> {
          try {
            if (isCritical) wv.clearCache(false);
            wv.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('rj:memory-pressure',{detail:{level:" + level + ",critical:" + isCritical + "}}));",
                null);
          } catch (Throwable ignored) {}
        });
      }
    } catch (Throwable ignored) {}
  }

  @Override
  protected void onNewIntent(Intent intent) {
    super.onNewIntent(intent);
    setIntent(intent);
    handleLaunchIntent(intent);
  }

  private volatile String pendingDeepLink = "";

  @Override
  public void onWindowFocusChanged(boolean hasFocus) {
    super.onWindowFocusChanged(hasFocus);
    if (hasFocus) {
      hideStatusBar();
    }
  }

  @Override
  public void onSaveInstanceState(Bundle outState) {
    super.onSaveInstanceState(outState);
    if (outState != null && sessionBootTheme != null && !sessionBootTheme.isEmpty()) {
      outState.putString("rj_session_boot_theme", sessionBootTheme);
    }
  }

  @Override
  public void onDestroy() {
    // The timer notification and its end alarm deliberately OUTLIVE the activity: the web layer persists the
    // running session and restores it on launch, so closing the app mid-session must not cancel anything.
    if (current.get() == this) current = new WeakReference<>(null);
    super.onDestroy();
  }

  /* ───────────────────────────── helpers ───────────────────────────── */

  private void hideStatusBar() {
    WindowInsetsControllerCompat controller =
        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
    if (controller == null) return;
    controller.setSystemBarsBehavior(
        WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
    controller.hide(WindowInsetsCompat.Type.statusBars());
  }

  private static void cleanupAiShareCache(Context ctx) {
    try {
      File dir = new File(ctx.getCacheDir(), AI_CACHE_SUBDIR);
      if (!dir.exists()) return;
      File[] files = dir.listFiles();
      if (files != null) {
        for (File f : files) {
          if (f.isFile()) {
            try { f.delete(); } catch (Throwable ignored) {}
          }
        }
      }
    } catch (Throwable ignored) {}
  }

  private void applyBars(int color, boolean darkIcons) {
    getWindow().getDecorView().setBackgroundColor(color);
    WindowInsetsControllerCompat controller =
        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
    if (controller != null) {
      controller.setAppearanceLightStatusBars(darkIcons);
      controller.setAppearanceLightNavigationBars(darkIcons);
      controller.setSystemBarsBehavior(
          WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
      controller.hide(WindowInsetsCompat.Type.statusBars());
    }
  }

  private static String q(String s) {
    if (s == null) return "null";
    StringBuilder sb = new StringBuilder("\"");
    for (char c : s.toCharArray()) {
      if (c == '"' || c == '\\') sb.append('\\').append(c);
      else if (c == '\n') sb.append("\\n");
      else if (c < 0x20) sb.append(' ');
      else sb.append(c);
    }
    return sb.append('"').toString();
  }

  /** Progress / result events of the in-app updater, pushed to the web layer (window.__rjUpdate). */
  private final ApkUpdater.Listener updateListener = new ApkUpdater.Listener() {
    @Override public void onEvent(String state, long done, long total, String error) {
      js("window.__rjUpdate&&window.__rjUpdate({state:" + q(state) + ",done:" + done + ",total:" + total + ",error:" + q(error) + "})");
    }
  };

  /** Called by {@link WidgetPinReceiver}: the launcher confirmed that the user added a widget. */
  static void notifyWidgetPinned(String kind) {
    MainActivity a = current.get();
    if (a == null) return;
    a.js("window.dispatchEvent(new CustomEvent('rj:widget-pinned',{detail:{kind:" + JSONObject.quote(kind == null ? "" : kind) + "}}))");
  }

  private void js(final String script) {
    if (getBridge() == null || getBridge().getWebView() == null) return;
    final WebView wv = getBridge().getWebView();
    wv.post(() -> wv.evaluateJavascript(script, null));
  }

  /**
   * File names and folders arrive from the web layer. Never let them carry path separators or "..":
   * on Android 8/9 the name is used to build a java.io.File, and on newer versions it becomes a MediaStore path.
   */
  private static String safeFileName(String name) {
    String s = name == null ? "" : name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
    while (s.startsWith(".")) s = s.substring(1);
    if (s.isEmpty()) s = "backup.json";
    return s.length() > 120 ? s.substring(0, 120) : s;
  }

  private static String safeFolderName(String folder) {
    String s = folder == null ? "" : folder.replaceAll("[^A-Za-z0-9 _.-]", "_").trim();
    while (s.startsWith(".")) s = s.substring(1);
    if (s.isEmpty()) s = "RJ Tracker Backups";
    return s.length() > 60 ? s.substring(0, 60) : s;
  }

  private static String clean(String v) {
    return v == null ? "" : v.replaceAll("[^A-Za-z0-9_\\-]", "");
  }

  /** Queue a button / shortcut tap with its timestamp (and the topic it refers to), then wake the web layer. */
  private void dispatchAction(String id, String subjectId, String unitId, String topicId) {
    String safe = clean(id);
    if (safe.isEmpty()) return;
    NativeNotifier.queueAction(this, safe, System.currentTimeMillis(), clean(subjectId), clean(unitId), clean(topicId));
    js("window.dispatchEvent(new Event('rj:native-wake'))");
  }

  private void handleLaunchIntent(Intent intent) {
    if (intent == null) return;
    Uri data = intent.getData();
    if (data != null && "rjtracker".equalsIgnoreCase(data.getScheme())) {
      String raw = data.toString();
      pendingDeepLink = raw;
      js("window.__rjDeepLink=" + q(raw) + ";window.dispatchEvent(new CustomEvent('rj:deep-link',{detail:{url:" + q(raw) + "}}));");
      intent.setData(null);
    }
    String action = intent.getStringExtra("rj_action");
    if (action != null) {
      String s = intent.getStringExtra("rj_subject");
      String u = intent.getStringExtra("rj_unit");
      String t = intent.getStringExtra("rj_topic");
      intent.removeExtra("rj_action");
      intent.removeExtra("rj_subject");
      intent.removeExtra("rj_unit");
      intent.removeExtra("rj_topic");
      dispatchAction(action, s, u, t);
    }
  }

  private String prettyTreeName(Uri tree) {
    try {
      String id = DocumentsContract.getTreeDocumentId(tree);
      String[] parts = id.split(":", 2);
      String volume = "primary".equals(parts[0]) ? "Internal storage" : parts[0];
      return parts.length > 1 && !parts[1].isEmpty() ? volume + "/" + parts[1] : volume;
    } catch (Exception e) {
      return "Selected folder";
    }
  }

  /**
   * Earlier versions pinned a second home-screen icon (id "rj-custom-icon") next to the real app icon.
   * There is now ONE universal icon, so that shortcut is retired once per install. Android leaves a
   * disabled pinned shortcut on the home screen until the user removes it, so it carries a message
   * that says exactly that; nothing is ever pinned again.
   */
  private void retireLegacyShortcut() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N_MR1) return;
    try {
      android.content.SharedPreferences p = getSharedPreferences("rj_native", MODE_PRIVATE);
      if (p.getBoolean("legacy_shortcut_retired", false)) return;
      ShortcutManager sm = getSystemService(ShortcutManager.class);
      if (sm == null) return;
      for (ShortcutInfo info : sm.getPinnedShortcuts()) {
        if (SHORTCUT_ID.equals(info.getId())) {
          sm.disableShortcuts(
              Collections.singletonList(SHORTCUT_ID),
              "RJ Tracker now has one universal icon. Long-press this extra icon and remove it.");
          break;
        }
      }
      p.edit().putBoolean("legacy_shortcut_retired", true).apply();
    } catch (Throwable ignored) { /* cosmetic clean-up only; retried on the next start */ }
  }

  private static byte[] readAll(File f) {
    try (java.io.FileInputStream in = new java.io.FileInputStream(f)) {
      byte[] out = new byte[(int) f.length()];
      int off = 0;
      while (off < out.length) {
        int n = in.read(out, off, out.length - off);
        if (n < 0) break;
        off += n;
      }
      return off == out.length ? out : null;
    } catch (Throwable t) {
      return null;
    }
  }

  /** Recent-apps card icon. */
  private void applyTaskIcon(final String label, final Bitmap bmp) {
    runOnUiThread(() -> {
      try {
        setTaskDescription(new ActivityManager.TaskDescription(label, bmp));
      } catch (Throwable ignored) { /* cosmetic only */ }
    });
  }

  /** Re-post the running timer card so it picks up a new icon straight away. */
  private void refreshTimerCard() {
    try {
      android.content.SharedPreferences p = getSharedPreferences("rj_native", MODE_PRIVATE);
      String raw = p.getString("timer_payload", null);
      if (raw != null) NativeNotifier.updateTimer(this, raw);
    } catch (Throwable ignored) { /* cosmetic only */ }
  }

  private static String ok(String where) {
    return "{\"ok\":true,\"where\":" + q(where) + "}";
  }

  private static String fail(String msg) {
    return "{\"ok\":false,\"error\":" + q(msg) + "}";
  }

  /* ───────────────────────────── JS bridge ───────────────────────────── */

  /* ── home-screen (launcher) icon gallery ──
   * Every design ships inside the APK as its own <activity-alias> (generated by scripts/launcher-icons.mjs
   * from src/platform/launcherIcons.json); exactly one is enabled. Switching = enable the new alias, disable
   * the old one — the same technique Telegram forks (Niagram) and ReVanced's branding patches use. The web
   * layer passes the id list (default first), so the manifest and the picker can never disagree. */
  private static final String ICON_ALIAS_PREFIX = "app.rjtracker.pro.icon_";
  private static final java.util.regex.Pattern ICON_ID = java.util.regex.Pattern.compile("^[a-z][a-z0-9]{1,19}$");

  private static List<String> parseIconIds(String csv) {
    List<String> ids = new ArrayList<>();
    if (csv != null) {
      for (String part : csv.split(",")) {
        String id = part.trim();
        if (ICON_ID.matcher(id).matches() && !ids.contains(id)) ids.add(id);
      }
    }
    return ids;
  }

  private ComponentName iconAlias(String id) {
    return new ComponentName(getPackageName(), ICON_ALIAS_PREFIX + id);
  }

  private boolean iconEnabled(PackageManager pm, String id, boolean isDefault) {
    try {
      int state = pm.getComponentEnabledSetting(iconAlias(id));
      return state == PackageManager.COMPONENT_ENABLED_STATE_ENABLED
          || (state == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT && isDefault);
    } catch (IllegalArgumentException missing) {
      return false;
    }
  }

  /** Names of the launch-screen styles generated by scripts/launcher-icons.mjs ("RJLaunch_<id>" per design, "RJField_<RRGGBB>" colour-only). */
  private static final java.util.regex.Pattern SPLASH_STYLE =
      java.util.regex.Pattern.compile("^(RJLaunch_[a-z][a-z0-9]{1,19}|RJField_[0-9A-F]{6})$");

  @android.annotation.TargetApi(Build.VERSION_CODES.TIRAMISU)
  private void applySplashTheme(int styleId) {
    getSplashScreen().setSplashScreenTheme(styleId);
  }

  public class RJBridge {

    /* ── In-app updates ── */
    @JavascriptInterface
    public boolean canInstallPackages() {
      return Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls();
    }

    @JavascriptInterface
    public void openInstallPermission() {
      runOnUiThread(() -> ApkUpdater.openPermissionSettings(MainActivity.this));
    }

    @JavascriptInterface
    public void downloadUpdate(String url, String sha256) {
      ApkUpdater.download(getApplicationContext(), url, sha256, updateListener);
    }

    @JavascriptInterface
    public void installUpdate() {
      runOnUiThread(() -> ApkUpdater.install(MainActivity.this, updateListener));
    }

    @JavascriptInterface
    public void exitApp() {
      runOnUiThread(MainActivity.this::finish);
    }

    @JavascriptInterface
    public void setKeepScreenOn(final boolean keep) {
      runOnUiThread(() -> {
        try {
          if (keep) getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
          else getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        } catch (Throwable ignored) {}
      });
    }

    @JavascriptInterface
    public boolean isPackageInstalled(String pkg) {
      return MainActivity.this.isPackageInstalled(pkg);
    }

    @JavascriptInterface
    public boolean openExternalUri(String uriStr, String fallbackPkg) {
      if (uriStr == null || uriStr.isEmpty()) return false;
      try {
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(uriStr));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (fallbackPkg != null && !fallbackPkg.isEmpty() && MainActivity.this.isPackageInstalled(fallbackPkg)) {
          i.setPackage(fallbackPkg);
        }
        List<ResolveInfo> resolved = getPackageManager().queryIntentActivities(i, 0);
        if (resolved != null && !resolved.isEmpty()) {
          startActivity(i);
          return true;
        }
        if (fallbackPkg != null && !fallbackPkg.isEmpty() && MainActivity.this.isPackageInstalled(fallbackPkg)) {
          Intent launch = getPackageManager().getLaunchIntentForPackage(fallbackPkg);
          if (launch != null) {
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(launch);
            return true;
          }
        }
      } catch (Throwable ignored) {}
      return false;
    }

    @JavascriptInterface
    public String takePendingDeepLink() {
      String out = pendingDeepLink;
      pendingDeepLink = "";
      return out != null ? out : "";
    }

    /* ── Android Home Screen Widgets ── */

    @JavascriptInterface
    public void updateWidgetData(String json) {
      try {
        WidgetRenderer.saveAndUpdateAsync(MainActivity.this, json);
      } catch (Throwable ignored) {}
    }

    @JavascriptInterface
    public boolean isPinWidgetSupported() {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false;
      try {
        AppWidgetManager mgr = getSystemService(AppWidgetManager.class);
        return mgr != null && mgr.isRequestPinAppWidgetSupported();
      } catch (Throwable t) {
        return false;
      }
    }

    @JavascriptInterface
    public boolean requestPinWidget(String widgetType) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false;
      try {
        AppWidgetManager mgr = getSystemService(AppWidgetManager.class);
        if (mgr == null || !mgr.isRequestPinAppWidgetSupported()) return false;
        Class<?> providerClass;
        if ("focus".equalsIgnoreCase(widgetType)) {
          providerClass = FocusWidgetProvider.class;
        } else if ("subject".equalsIgnoreCase(widgetType)) {
          providerClass = SubjectWidgetProvider.class;
        } else if ("exam".equalsIgnoreCase(widgetType)) {
          providerClass = ExamWidgetProvider.class;
        } else if ("photo".equalsIgnoreCase(widgetType)) {
          providerClass = WidgetPhotoProvider.class;
        } else {
          providerClass = StudyWidgetProvider.class;
        }
        ComponentName provider = new ComponentName(MainActivity.this, providerClass);
        String kindName = "study";
        if (providerClass == FocusWidgetProvider.class) kindName = "focus";
        else if (providerClass == SubjectWidgetProvider.class) kindName = "subject";
        else if (providerClass == ExamWidgetProvider.class) kindName = "exam";
        else if (providerClass == WidgetPhotoProvider.class) kindName = "photo";
        PendingIntent success = null;
        try {
          Intent cb = new Intent(MainActivity.this, WidgetPinReceiver.class).putExtra("kind", kindName);
          success = PendingIntent.getBroadcast(MainActivity.this, 9100 + Math.abs(kindName.hashCode() % 50), cb,
              PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        } catch (Throwable ignored) {}
        Bundle extras = null;
        if (providerClass == WidgetPhotoProvider.class) {
          extras = new Bundle();
          extras.putParcelable(AppWidgetManager.EXTRA_APPWIDGET_PREVIEW,
              WidgetPhotoProvider.buildRemoteViews(MainActivity.this, -1, null));
        }
        return mgr.requestPinAppWidget(provider, extras, success);
      } catch (Throwable t) {
        return false;
      }
    }

    /**
     * Renders the REAL widget (same RemoteViews as the home screen) and returns it asynchronously as a PNG:
     * window event "rj:widget-preview" {id, ok, dataUrl, w, h, error}. Request: {id, kind, wDp, hDp, cfg}.
     */
    @JavascriptInterface
    public void renderWidgetPreview(String reqJson) {
      try {
        WidgetEngine.renderPreviewAsync(getApplicationContext(), reqJson, new WidgetEngine.PreviewCallback() {
          @Override public void onResult(String reqId, boolean ok, String dataUrl, int wPx, int hPx, String error) {
            String detail = "{id:" + JSONObject.quote(reqId == null ? "" : reqId) + ",ok:" + ok + ",w:" + wPx + ",h:" + hPx
                + (ok ? ",dataUrl:" + JSONObject.quote(dataUrl) : ",error:" + JSONObject.quote(error == null ? "" : error)) + "}";
            js("window.dispatchEvent(new CustomEvent('rj:widget-preview',{detail:" + detail + "}))");
          }
        });
      } catch (Throwable ignored) {}
    }

    /** JSON: installed widgets with their real size, last render mode and last error (Widget health). */
    @JavascriptInterface
    public String getWidgetStatus() {
      try {
        return WidgetEngine.statusJson(MainActivity.this);
      } catch (Throwable t) {
        return "{}";
      }
    }

    /** Re-renders every installed widget from the stored data right now. */
    @JavascriptInterface
    public void refreshWidgets() {
      try {
        WidgetEngine.updateAllAsync(MainActivity.this);
      } catch (Throwable ignored) {}
    }

    /** window.RJNative.setBars("#ecdfc8", true) */
    @JavascriptInterface
    public void setBars(String hex, boolean darkIcons) {
      try {
        final int color = Color.parseColor(hex);
        runOnUiThread(() -> applyBars(color, darkIcons));
      } catch (IllegalArgumentException ignored) {
        // malformed colour: keep current bars
      }
    }

    @JavascriptInterface
    public String setCustomIcon(String base64Png, String label) {
      return setCustomIconMeta(base64Png, label, false, "", "", "");
    }

    @JavascriptInterface
    public String setCustomIconMeta(String base64Png, String label, boolean isGallery, String presetId, String glyph, String bg) {
      try {
        byte[] bytes = Base64.decode(base64Png, Base64.DEFAULT);
        Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        if (bmp == null) return "error";
        File f = NativeNotifier.iconFile(MainActivity.this);
        byte[] existing = f.exists() && f.length() == bytes.length ? readAll(f) : null;
        boolean changed = existing == null || !java.util.Arrays.equals(existing, bytes);
        if (changed) {
          try (FileOutputStream fos = new FileOutputStream(f)) {
            fos.write(bytes);
          }
        }
        NativeNotifier.saveIconMeta(MainActivity.this, isGallery, presetId, glyph, bg);
        applyTaskIcon(label, bmp);
        refreshTimerCard();
        if (changed) {
          WidgetEngine.updateAllAsync(MainActivity.this);
        }
        WidgetPhotoProvider.updateAllAsync(MainActivity.this);
        return "applied";
      } catch (Throwable t) {
        return "error";
      }
    }

    @JavascriptInterface
    public String clearCustomIcon() {
      try {
        File f = NativeNotifier.iconFile(MainActivity.this);
        if (f.exists()) f.delete();
        NativeNotifier.clearIconMeta(MainActivity.this);
        applyTaskIcon("RJ Tracker", BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher));
        refreshTimerCard();
        WidgetEngine.updateAllAsync(MainActivity.this);
        WidgetPhotoProvider.updateAllAsync(MainActivity.this);
        return "cleared";
      } catch (Throwable t) {
        return "error";
      }
    }

    @JavascriptInterface
    public String getSessionBootTheme() {
      return sessionBootTheme != null ? sessionBootTheme : "";
    }

    @JavascriptInterface
    public void setSessionBootTheme(String json) {
      sessionBootTheme = json != null ? json : "";
    }

    @JavascriptInterface
    public int getPhotoWidgetCount() {
      return WidgetPhotoProvider.countPlaced(MainActivity.this);
    }

    @JavascriptInterface
    public boolean canPinCustomShortcut() {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false;
      try {
        ShortcutManager sm = getSystemService(ShortcutManager.class);
        return sm != null && sm.isRequestPinShortcutSupported() && NativeNotifier.iconFile(MainActivity.this).exists();
      } catch (Throwable t) {
        return false;
      }
    }

    @JavascriptInterface
    public String pinCustomShortcut(String label) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return "unsupported";
      try {
        ShortcutManager sm = getSystemService(ShortcutManager.class);
        if (sm == null || !sm.isRequestPinShortcutSupported()) return "unsupported";
        Bitmap bmp = NativeNotifier.loadCustomIcon(MainActivity.this, 192);
        if (bmp == null) return "error";
        Intent launch = new Intent(MainActivity.this, MainActivity.class)
            .setAction(Intent.ACTION_VIEW)
            .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
        String title = (label == null || label.trim().isEmpty()) ? "RJ Tracker" : label.trim();
        ShortcutInfo info = new ShortcutInfo.Builder(MainActivity.this, "rj-user-gallery-shortcut")
            .setShortLabel(title)
            .setLongLabel(title)
            .setIcon(Icon.createWithBitmap(bmp))
            .setIntent(launch)
            .build();
        boolean okPin = sm.requestPinShortcut(info, null);
        return okPin ? "pinned" : "error";
      } catch (Throwable t) {
        return "error";
      }
    }

    /* ── home-screen (launcher) icon gallery — see the helpers above the class ── */

    /** Id of the icon the launcher currently shows, or "" when unknown. Self-heals if no alias is enabled. */
    @JavascriptInterface
    public String getLauncherIcon(String idsCsv) {
      try {
        List<String> ids = parseIconIds(idsCsv);
        if (ids.isEmpty()) return "";
        PackageManager pm = getPackageManager();
        String def = ids.get(0);
        for (String id : ids) {
          if (iconEnabled(pm, id, id.equals(def))) return id;
        }
        // No launcher entry at all (an alias was dropped by mistake): re-enable the default so the app stays launchable.
        pm.setComponentEnabledSetting(iconAlias(def), PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP);
        return def;
      } catch (Throwable t) {
        return "";
      }
    }

    /** Switches the home-screen icon. Returns "applied" | "unknown" | "error". */
    @JavascriptInterface
    public String setLauncherIcon(String id, String idsCsv) {
      try {
        List<String> ids = parseIconIds(idsCsv);
        if (id == null || !ids.contains(id)) return "unknown";
        PackageManager pm = getPackageManager();
        String def = ids.get(0);
        // Enable the new one FIRST: there is never a moment without a launcher entry, and if this throws nothing changed.
        pm.setComponentEnabledSetting(iconAlias(id), PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP);
        for (String other : ids) {
          if (other.equals(id)) continue;
          try {
            if (iconEnabled(pm, other, other.equals(def))) {
              pm.setComponentEnabledSetting(iconAlias(other), PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP);
            }
          } catch (IllegalArgumentException missing) { /* design not in this build */ }
        }
        WidgetPhotoProvider.updateAllAsync(MainActivity.this);
        return "applied";
      } catch (Throwable t) {
        return "error";
      }
    }

    /**
     * Chooses the theme of the Android system splash for FUTURE cold starts (Android 13+): a design's own style
     * ("RJLaunch_<id>"), a colour-only one ("RJField_<RRGGBB>"), or "" for the built-in default. This is how the launch
     * screen follows the app icon automatically (an <activity-alias> cannot carry its own theme).
     * Returns "applied" | "unsupported" | "unknown" | "error".
     */
    @JavascriptInterface
    public String setSplashStyle(String name) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return "unsupported";
      try {
        final String n = name == null ? "" : name.trim();
        int id = 0;
        if (!n.isEmpty()) {
          if (!SPLASH_STYLE.matcher(n).matches()) return "unknown";
          id = getResources().getIdentifier(n, "style", getPackageName());
          if (id == 0) return "unknown";
        }
        final int styleId = id;
        runOnUiThread(() -> {
          try { applySplashTheme(styleId); } catch (Throwable ignored) { /* cosmetic */ }
        });
        return "applied";
      } catch (Throwable t) {
        return "error";
      }
    }

    /* ── live timer ── */

    /** Rich timer card + end alarm in one call. `json` is built by src/platform/timerNotify.ts. */
    @JavascriptInterface
    public void timerUpdate(String json) {
      try {
        NativeNotifier.updateTimer(MainActivity.this, json);
      } catch (Exception ignored) { /* notifications are best-effort */ }
    }

    /** Buttons tapped while the app was closed (or the page was not ready), as JSON [{id, at}]. Clears the queue. */
    @JavascriptInterface
    public String takePendingActions() {
      return NativeNotifier.takePending(MainActivity.this);
    }

    @JavascriptInterface
    public void timerShow(String title, String text, double whenMs, boolean countDown, boolean running, String actions) {
      try {
        NativeNotifier.showTimer(MainActivity.this, title, text, (long) whenMs, countDown, running, actions);
      } catch (Exception ignored) { /* notifications are best-effort */ }
    }

    @JavascriptInterface
    public void timerAlarm(double atMs, String title, String body, String nextAction, String nextLabel) {
      NativeNotifier.scheduleAlarm(MainActivity.this, (long) atMs, title, body, nextAction, nextLabel);
    }

    @JavascriptInterface
    public void timerClear() {
      try {
        NativeNotifier.cancelTimer(MainActivity.this);
        NativeNotifier.cancelAlarm(MainActivity.this);
      } catch (Exception ignored) { /* best-effort */ }
    }

    @JavascriptInterface
    public void timerCancelAlarm() {
      NativeNotifier.cancelAlarm(MainActivity.this);
    }

    @JavascriptInterface
    public void timerDone(String title, String body, String nextAction, String nextLabel) {
      try {
        NativeNotifier.cancelAlarm(MainActivity.this);
        NativeNotifier.showDone(MainActivity.this, title, body, nextAction, nextLabel);
      } catch (Exception ignored) { /* best-effort */ }
    }

    @JavascriptInterface
    public void timerSaved(String title, String body) {
      try {
        NativeNotifier.showSaved(MainActivity.this, title, body);
      } catch (Exception ignored) { /* best-effort */ }
    }

    /* ── backup files ── */

    @JavascriptInterface
    public void pickFolder() {
      runOnUiThread(() -> folderPicker.launch(null));
    }

    /** Writes a file into the chosen folder (tree URI) or Downloads/<subFolder>. Returns {ok, where|error}. */
    @JavascriptInterface
    public String saveFile(String name, String mime, String base64, String treeUri, String subFolder) {
      try {
        name = safeFileName(name);
        subFolder = safeFolderName(subFolder);
        if (mime == null || mime.isEmpty()) mime = "application/octet-stream";
        byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
        ContentResolver cr = getContentResolver();

        if (treeUri != null && !treeUri.isEmpty()) {
          Uri tree = Uri.parse(treeUri);
          Uri parent = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
          Uri doc = DocumentsContract.createDocument(cr, parent, mime, name);
          if (doc == null) return fail("Could not create the file in the chosen folder. Pick the folder again.");
          try (OutputStream os = cr.openOutputStream(doc)) {
            if (os == null) return fail("Could not open the file for writing.");
            os.write(bytes);
          }
          return ok(prettyTreeName(tree) + "/" + name);
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          ContentValues v = new ContentValues();
          v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
          v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
          v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/" + subFolder);
          v.put(MediaStore.MediaColumns.IS_PENDING, 1);
          Uri uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
          if (uri == null) return fail("Could not create the file in Downloads.");
          try (OutputStream os = cr.openOutputStream(uri)) {
            if (os == null) return fail("Could not open the file for writing.");
            os.write(bytes);
          }
          v.clear();
          v.put(MediaStore.MediaColumns.IS_PENDING, 0);
          cr.update(uri, v, null, null);
          return ok("Download/" + subFolder + "/" + name);
        }

        // Android 8/9: app-specific external folder (no storage permission needed).
        File dir = new File(getExternalFilesDir(null), subFolder);
        if (!dir.exists() && !dir.mkdirs()) return fail("Could not create the backup folder.");
        File out = new File(dir, name);
        try (FileOutputStream fos = new FileOutputStream(out)) { fos.write(bytes); }
        return ok(out.getAbsolutePath());
      } catch (Throwable t) {
        return fail(t.getMessage() == null ? t.getClass().getSimpleName() : t.getMessage());
      }
    }

    /** Keeps the newest `keep` files whose name starts with `prefix`; returns how many were deleted. */
    @JavascriptInterface
    public int pruneBackups(String treeUri, String subFolderIn, String prefixIn, int keep) {
      int deleted = 0;
      // final: the name filter below is a lambda, which can only capture effectively-final locals
      final String subFolder = safeFolderName(subFolderIn);
      final String prefix = safeFileName(prefixIn);
      try {
        ContentResolver cr = getContentResolver();
        if (treeUri != null && !treeUri.isEmpty()) {
          Uri tree = Uri.parse(treeUri);
          Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
          List<String[]> rows = new ArrayList<>();
          try (Cursor c = cr.query(children, new String[]{
              DocumentsContract.Document.COLUMN_DOCUMENT_ID,
              DocumentsContract.Document.COLUMN_DISPLAY_NAME,
              DocumentsContract.Document.COLUMN_LAST_MODIFIED}, null, null, null)) {
            while (c != null && c.moveToNext()) {
              String n = c.getString(1);
              if (n != null && n.startsWith(prefix)) rows.add(new String[]{c.getString(0), String.valueOf(c.getLong(2))});
            }
          }
          Collections.sort(rows, (a, b) -> Long.compare(Long.parseLong(b[1]), Long.parseLong(a[1])));
          for (int i = Math.max(keep, 0); i < rows.size(); i++) {
            try {
              if (DocumentsContract.deleteDocument(cr, DocumentsContract.buildDocumentUriUsingTree(tree, rows.get(i)[0]))) deleted++;
            } catch (Exception ignored) { /* skip files we cannot delete */ }
          }
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          String rel = Environment.DIRECTORY_DOWNLOADS + "/" + subFolder + "/";
          List<Long> ids = new ArrayList<>();
          try (Cursor c = cr.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI,
              new String[]{MediaStore.MediaColumns._ID},
              MediaStore.MediaColumns.RELATIVE_PATH + "=? AND " + MediaStore.MediaColumns.DISPLAY_NAME + " LIKE ?",
              new String[]{rel, prefix + "%"},
              MediaStore.MediaColumns.DATE_ADDED + " DESC")) {
            while (c != null && c.moveToNext()) ids.add(c.getLong(0));
          }
          for (int i = Math.max(keep, 0); i < ids.size(); i++) {
            try {
              deleted += cr.delete(ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, ids.get(i)), null, null);
            } catch (Exception ignored) { /* skip */ }
          }
        } else {
          File dir = new File(getExternalFilesDir(null), subFolder);
          File[] files = dir.listFiles((d, n) -> n.startsWith(prefix));
          if (files != null) {
            java.util.Arrays.sort(files, (a, b) -> Long.compare(b.lastModified(), a.lastModified()));
            for (int i = Math.max(keep, 0); i < files.length; i++) if (files[i].delete()) deleted++;
          }
        }
      } catch (Throwable ignored) { /* retention is best-effort */ }
      return deleted;
    }

    /* ── Direct File-Share to external AI apps (Claude, Gemini, or system share sheet) ── */

    private String aiOfficialPackage(String provider) {
      if ("claude".equals(provider)) return PKG_CLAUDE;
      if ("gemini".equals(provider)) return PKG_GEMINI;
      return null;
    }

    private boolean isPackageInstalled(String pkg) {
      if (pkg == null || pkg.isEmpty()) return false;
      try {
        getPackageManager().getPackageInfo(pkg, 0);
        return true;
      } catch (Throwable ignored) {
        return false;
      }
    }

    @JavascriptInterface
    public boolean aiPortalOpenOfficialApp(String provider) {
      String pkg = aiOfficialPackage(provider);
      if (pkg == null) return false;
      try {
        Intent launch = getPackageManager().getLaunchIntentForPackage(pkg);
        if (launch == null) return false;
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        startActivity(launch);
        return true;
      } catch (Throwable ignored) {
        return false;
      }
    }

    @JavascriptInterface
    public boolean aiPortalIsAppInstalled(String provider) {
      return isPackageInstalled(aiOfficialPackage(provider));
    }

    @JavascriptInterface
    public String aiPortalShareToApp(String provider, String fileName, String mime, String content, String starterPrompt) {
      try {
        if (content == null) return "{\"ok\":false,\"error\":\"Empty study data.\"}";
        byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_SHARE_CONTEXT_BYTES) return "{\"ok\":false,\"error\":\"Study data file exceeds 5 MB limit.\"}";

        File dir = new File(getCacheDir(), AI_CACHE_SUBDIR);
        if (!dir.exists() && !dir.mkdirs()) return "{\"ok\":false,\"error\":\"Could not create share directory.\"}";
        File[] prev = dir.listFiles();
        if (prev != null) {
          for (File old : prev) {
            if (old.isFile()) {
              try { old.delete(); } catch (Throwable ignored) {}
            }
          }
        }
        String safe = safeFileName(fileName);
        if (!safe.endsWith(".md") && !safe.endsWith(".json") && !safe.endsWith(".txt")) {
          safe = safe + ("application/json".equalsIgnoreCase(mime) ? ".json" : ".md");
        }
        File out = new File(dir, safe);
        if (!out.getCanonicalPath().startsWith(dir.getCanonicalPath() + File.separator)) {
          return "{\"ok\":false,\"error\":\"Invalid file path.\"}";
        }
        try (FileOutputStream fos = new FileOutputStream(out)) {
          fos.write(bytes);
          fos.flush();
        }

        Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fileprovider", out);
        String pkg = aiOfficialPackage(provider);
        PackageManager pm = getPackageManager();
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
              startActivity(direct);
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
        startActivity(chooser);
        return "{\"ok\":true,\"target\":\"chooser\"}";
      } catch (Throwable t) {
        String msg = t.getMessage() == null ? "Could not share file." : t.getMessage();
        return "{\"ok\":false,\"error\":" + JSONObject.quote(msg) + "}";
      }
    }

    @JavascriptInterface
    public void aiPortalCleanupCache() {
      cleanupAiShareCache(getApplicationContext());
    }

    /** Expose real physical RAM, low-RAM flag, and renderer-crash recovery state to JS perf controller. */
    @JavascriptInterface
    public String getDevicePerfInfo() {
      try {
        ActivityManager am = (ActivityManager) getSystemService(Context.ACTIVITY_SERVICE);
        ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
        if (am != null) am.getMemoryInfo(mi);
        long ramMb = mi.totalMem > 0 ? (mi.totalMem / (1024L * 1024L)) : 0L;
        long availMb = mi.availMem > 0 ? (mi.availMem / (1024L * 1024L)) : 0L;
        boolean lowRam = Build.VERSION.SDK_INT >= 19 && am != null && am.isLowRamDevice();
        int cores = Runtime.getRuntime().availableProcessors();
        return "{\"ramMb\":" + ramMb
            + ",\"availMb\":" + availMb
            + ",\"lowRam\":" + lowRam
            + ",\"lowMemory\":" + mi.lowMemory
            + ",\"cores\":" + cores
            + ",\"crashFallback\":" + recoveredRendererThisLaunch
            + ",\"sdk\":" + Build.VERSION.SDK_INT + "}";
      } catch (Throwable e) {
        return "{\"ramMb\":0,\"availMb\":0,\"lowRam\":false,\"lowMemory\":false,\"cores\":0,\"crashFallback\":" + recoveredRendererThisLaunch + ",\"sdk\":" + Build.VERSION.SDK_INT + "}";
      }
    }
  }
}
