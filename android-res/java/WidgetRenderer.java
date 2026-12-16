package app.rjtracker.pro;

import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.util.Log;
import android.util.LruCache;
import android.util.SizeF;
import android.util.TypedValue;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Shared building blocks for every RJ Tracker home-screen widget: payload store, per-widget
 * configuration, themes, exact-size bitmap helpers (background / avatar / logos / progress bars),
 * the logo download cache and the small diagnostics log shown in Widget Studio.
 *
 * Rules that keep widgets from going blank:
 *  - bitmaps are always rendered at the widget's real pixel size (never stretched from a guessed ratio);
 *  - nothing here throws to the caller: every helper degrades to "no image" instead.
 */
final class WidgetRenderer {
  private static final String TAG = "RJWidget";
  static final String PREFS = "rj_widget_prefs";
  static final String KEY_DATA = "widget_data";
  static final String KEY_DIAG = "widget_diag";

  /** Single worker for payload writes, widget updates and preview rendering (keeps them ordered). */
  static final ExecutorService EXEC = Executors.newSingleThreadExecutor();
  private static final ExecutorService NET = Executors.newFixedThreadPool(2);
  private static final AtomicLong WRITE_SEQ = new AtomicLong(0);

  private static final Object DATA_LOCK = new Object();
  private static String cachedRaw;
  private static JSONObject cachedObj;
  private static final Object DIAG_LOCK = new Object();

  private static final LruCache<String, Bitmap> BITMAP_CACHE = new LruCache<String, Bitmap>(14 * 1024 * 1024) {
    @Override protected int sizeOf(String key, Bitmap value) { return value.getByteCount(); }
  };
  private static final LruCache<String, Bitmap> SOURCE_CACHE = new LruCache<String, Bitmap>(8 * 1024 * 1024) {
    @Override protected int sizeOf(String key, Bitmap value) { return value.getByteCount(); }
  };

  private WidgetRenderer() {}

  // ------------------------------------------------------------------------------------------
  // Payload store
  // ------------------------------------------------------------------------------------------

  /** Persists the JSON payload sent by the web app and refreshes every widget (newest payload wins). */
  static void saveAndUpdateAsync(final Context rawCtx, final String json) {
    final Context ctx = rawCtx.getApplicationContext();
    final long seq = WRITE_SEQ.incrementAndGet();
    EXEC.execute(new Runnable() {
      @Override public void run() {
        try {
          if (seq != WRITE_SEQ.get()) return; // a newer payload is already queued
          ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_DATA, json).commit();
          WidgetEngine.updateAllNow(ctx);
        } catch (Throwable t) {
          Log.w(TAG, "saveAndUpdate failed", t);
        }
      }
    });
  }

  static JSONObject readData(Context ctx) {
    try {
      String raw = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_DATA, null);
      if (raw == null || raw.isEmpty()) return null;
      synchronized (DATA_LOCK) {
        if (cachedRaw != null && (cachedRaw == raw || cachedRaw.equals(raw))) return cachedObj;
        JSONObject parsed = new JSONObject(raw);
        cachedRaw = raw;
        cachedObj = parsed;
        return parsed;
      }
    } catch (Throwable t) {
      Log.w(TAG, "readData failed", t);
      return null;
    }
  }

  static String str(JSONObject o, String k, String d) {
    if (o == null || !o.has(k) || o.isNull(k)) return d;
    String v = o.optString(k, d);
    return v == null ? d : v;
  }

  static boolean bool(JSONObject o, String k, boolean d) {
    if (o == null || !o.has(k) || o.isNull(k)) return d;
    return o.optBoolean(k, d);
  }

  static int num(JSONObject o, String k, int d) {
    if (o == null || !o.has(k) || o.isNull(k)) return d;
    double v = o.optDouble(k, Double.NaN);
    return Double.isNaN(v) ? d : (int) Math.round(v);
  }

  // ------------------------------------------------------------------------------------------
  // Per-widget configuration
  // ------------------------------------------------------------------------------------------

  static final class Config {
    String theme = "auto";
    String textTone = "auto";
    String size = "standard";
    int fontScale = 100;
    String bgMode = "theme";
    String customBgColor = "#1B1F27";
    String customGradientEnd = "#12161E";
    String gradientDir = "diagonal";
    int bgOpacity = 96;
    int cornerRadius = 24;
    boolean showBorder = true;
    int borderWidth = 1;
    int photoDim = 40;
    String accentColor = "";
    String customBgData = "";
    String headerIdentity = "avatar";
    String headerTitle = "";
    String tapAction = "default";
    boolean showStreak = true;
    boolean showTotalTime = true;
    boolean showProgressBar = true;
    boolean showCtaFooter = true;
    // Subject widget
    String subjectLogoShape = "rounded";
    String logoSize = "medium";
    boolean showLogos = true;
    boolean showLastActivity = true;
    boolean showSubjectTime = true;
    int maxRows = 0;
    String sortMode = "manual";
    JSONObject logos;
    // Exam widget
    String examId = "";
    String countdownStyle = "days";
    boolean showPace = true;
    // Focus widget
    String buttonLabel = "";
  }

  /** Returns the stored configuration block for one widget kind (falls back to the legacy shared block). */
  static JSONObject kindConfigJson(JSONObject root, String kind) {
    if (root == null) return null;
    JSONObject all = root.optJSONObject("widgetConfigs");
    JSONObject o = all != null ? all.optJSONObject(kind) : null;
    if (o == null) o = root.optJSONObject("widgetConfig");
    return o;
  }

  static Config readConfig(JSONObject root, String kind) {
    return parseConfig(kindConfigJson(root, kind));
  }

  static Config parseConfig(JSONObject o) {
    Config c = new Config();
    if (o == null) return c;
    c.theme = str(o, "theme", c.theme);
    c.textTone = str(o, "textTone", c.textTone);
    c.size = str(o, "size", c.size);
    c.fontScale = clamp(num(o, "fontScale", c.fontScale), 80, 140);
    c.bgMode = str(o, "bgMode", c.bgMode);
    c.customBgColor = str(o, "customBgColor", c.customBgColor);
    c.customGradientEnd = str(o, "customGradientEnd", c.customGradientEnd);
    c.gradientDir = str(o, "gradientDir", c.gradientDir);
    c.bgOpacity = clamp(num(o, "bgOpacity", c.bgOpacity), 0, 100);
    c.cornerRadius = clamp(num(o, "cornerRadius", c.cornerRadius), 0, 40);
    c.showBorder = bool(o, "showBorder", c.showBorder);
    c.borderWidth = clamp(num(o, "borderWidth", c.borderWidth), 1, 4);
    c.photoDim = clamp(num(o, "photoDim", c.photoDim), 0, 85);
    c.accentColor = str(o, "accentColor", "");
    c.customBgData = str(o, "customBgData", str(o, "customBgImage", ""));
    c.headerIdentity = str(o, "headerIdentity", c.headerIdentity);
    c.headerTitle = str(o, "headerTitle", "");
    c.tapAction = str(o, "tapAction", c.tapAction);
    c.showStreak = bool(o, "showStreak", c.showStreak);
    c.showTotalTime = bool(o, "showTotalTime", c.showTotalTime);
    c.showProgressBar = bool(o, "showProgressBar", c.showProgressBar);
    c.showCtaFooter = bool(o, "showCtaFooter", c.showCtaFooter);
    c.subjectLogoShape = str(o, "subjectLogoShape", c.subjectLogoShape);
    c.logoSize = str(o, "logoSize", c.logoSize);
    c.showLogos = bool(o, "showLogos", c.showLogos);
    c.showLastActivity = bool(o, "showLastActivity", c.showLastActivity);
    c.showSubjectTime = bool(o, "showSubjectTime", c.showSubjectTime);
    c.maxRows = clamp(num(o, "maxRows", c.maxRows), 0, 5);
    c.sortMode = str(o, "sortMode", c.sortMode);
    c.logos = o.optJSONObject("logos");
    c.examId = str(o, "examId", "");
    c.countdownStyle = str(o, "countdownStyle", c.countdownStyle);
    c.showPace = bool(o, "showPace", c.showPace);
    c.buttonLabel = str(o, "buttonLabel", "");
    return c;
  }

  /** Shallow-merges {@code over} on top of {@code base} (used by the live in-app preview). */
  static JSONObject merge(JSONObject base, JSONObject over) {
    JSONObject out = new JSONObject();
    try {
      if (base != null) {
        java.util.Iterator<String> it = base.keys();
        while (it.hasNext()) { String k = it.next(); out.put(k, base.get(k)); }
      }
      if (over != null) {
        java.util.Iterator<String> it = over.keys();
        while (it.hasNext()) { String k = it.next(); out.put(k, over.get(k)); }
      }
    } catch (Throwable ignored) {}
    return out;
  }

  static float presetScale(Config cfg) {
    if ("compact".equalsIgnoreCase(cfg.size)) return 0.92f;
    if ("large".equalsIgnoreCase(cfg.size)) return 1.1f;
    return 1f;
  }

  // ------------------------------------------------------------------------------------------
  // Themes
  // ------------------------------------------------------------------------------------------

  static final class Theme {
    boolean light;
    int bgStart;
    int bgEnd;
    int border;
    int titleText;
    int mutedText;
    int primaryStat;
    int goalStat;
    int streakText;
    int ctaText;
    int progressTrack;
    int progressStart;
    int progressEnd;
    int pillText;
  }

  private static Theme make(boolean light, String bgS, String bgE, String border, String title, String muted,
                            String primary, String goal, String streak, String cta, String track,
                            String pStart, String pEnd, String pill) {
    Theme t = new Theme();
    t.light = light;
    t.bgStart = Color.parseColor(bgS);
    t.bgEnd = Color.parseColor(bgE);
    t.border = Color.parseColor(border);
    t.titleText = Color.parseColor(title);
    t.mutedText = Color.parseColor(muted);
    t.primaryStat = Color.parseColor(primary);
    t.goalStat = Color.parseColor(goal);
    t.streakText = Color.parseColor(streak);
    t.ctaText = Color.parseColor(cta);
    t.progressTrack = Color.parseColor(track);
    t.progressStart = Color.parseColor(pStart);
    t.progressEnd = Color.parseColor(pEnd);
    t.pillText = Color.parseColor(pill);
    return t;
  }

  private static Theme lightText(Theme t) {
    t.light = false;
    t.titleText = Color.parseColor("#F8FAFC");
    t.mutedText = Color.parseColor("#CBD5E1");
    t.primaryStat = Color.parseColor("#7DD3FC");
    t.goalStat = Color.parseColor("#6EE7B7");
    t.streakText = Color.parseColor("#FDBA74");
    t.ctaText = Color.parseColor("#FCA5A5");
    t.progressTrack = Color.parseColor("#40FFFFFF");
    t.pillText = Color.parseColor("#F1F5F9");
    t.border = Color.parseColor("#40FFFFFF");
    return t;
  }

  private static Theme darkText(Theme t) {
    t.light = true;
    t.titleText = Color.parseColor("#0F172A");
    t.mutedText = Color.parseColor("#334155");
    t.primaryStat = Color.parseColor("#0369A1");
    t.goalStat = Color.parseColor("#047857");
    t.streakText = Color.parseColor("#C2410C");
    t.ctaText = Color.parseColor("#B45309");
    t.progressTrack = Color.parseColor("#3394A3B8");
    t.pillText = Color.parseColor("#0F172A");
    t.border = Color.parseColor("#400F172A");
    return t;
  }

  static Theme resolveTheme(Context ctx, JSONObject root, Config cfg) {
    String key = cfg.theme == null ? "auto" : cfg.theme.toLowerCase(Locale.US);
    if ("auto".equals(key)) {
      String appTheme = root != null ? root.optString("appTheme", "") : "";
      if ("light".equalsIgnoreCase(appTheme)) key = "light";
      else if ("dark".equalsIgnoreCase(appTheme)) key = "obsidian";
      else {
        int night = ctx.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        key = (night == Configuration.UI_MODE_NIGHT_YES) ? "obsidian" : "light";
      }
    }

    Theme t;
    if ("light".equals(key)) {
      t = make(true, "#FFFFFF", "#EEF4FC", "#CBD5E1", "#0F172A", "#475569", "#0284C7", "#059669", "#EA580C",
          "#C2410C", "#3394A3B8", "#0284C7", "#0D9488", "#0F172A");
    } else if ("parchment".equals(key)) {
      t = make(true, "#FAF3E6", "#EFE2C8", "#D5C09D", "#2B2118", "#6B5A49", "#9A3412", "#15803D", "#C2410C",
          "#B45309", "#308B7355", "#C25236", "#D97706", "#3E2B1B");
    } else if ("rose".equals(key)) {
      t = make(true, "#FFF1F2", "#FFE0E4", "#F6BCC5", "#3B0A14", "#7A4A55", "#BE123C", "#0F766E", "#C2410C",
          "#BE123C", "#26BE123C", "#E11D48", "#F59E0B", "#4C0519");
    } else if ("mint".equals(key)) {
      t = make(true, "#F0FDF7", "#D5F5E5", "#A7E3C6", "#052E1C", "#3F6B58", "#047857", "#0369A1", "#C2410C",
          "#047857", "#26047857", "#10B981", "#0EA5E9", "#064E3B");
    } else if ("amoled".equals(key)) {
      t = make(false, "#000000", "#090B10", "#272B36", "#F8FAFC", "#94A3B8", "#38BDF8", "#34D399", "#FB923C",
          "#F472B6", "#383F4B", "#38BDF8", "#34D399", "#E2E8F0");
    } else if ("ocean".equals(key)) {
      t = make(false, "#0E223D", "#0A172B", "#294B78", "#F0F9FF", "#93C5FD", "#38BDF8", "#2DD4BF", "#FBBF24",
          "#60A5FA", "#441E3A5F", "#38BDF8", "#2DD4BF", "#DBEAFE");
    } else if ("forest".equals(key)) {
      t = make(false, "#0E2920", "#081B14", "#245242", "#ECFDF5", "#A7F3D0", "#34D399", "#6EE7B7", "#FBBF24",
          "#34D399", "#44143D30", "#10B981", "#2DD4BF", "#D1FAE5");
    } else if ("royal".equals(key)) {
      t = make(false, "#21163A", "#140D26", "#443072", "#F5F3FF", "#C4B5FD", "#C084FC", "#4EDBD4", "#FBBF24",
          "#E879F9", "#442E1E57", "#A855F7", "#EC4899", "#EDE9FE");
    } else if ("sunset".equals(key)) {
      t = make(false, "#2B1618", "#1B1016", "#61302D", "#FFF7ED", "#FDBA74", "#FB923C", "#4ADE80", "#FBBF24",
          "#F97316", "#44522423", "#FB923C", "#F43F5E", "#FFEDD5");
    } else if ("midnight".equals(key)) {
      t = make(false, "#0B1020", "#060913", "#1E2A4A", "#E8EEFF", "#8FA0C8", "#7C9CFF", "#5EEAD4", "#FBBF24",
          "#A78BFA", "#33283556", "#7C9CFF", "#5EEAD4", "#DCE6FF");
    } else {
      // obsidian (default dark)
      t = make(false, "#1B1F27", "#12161E", "#334155", "#F1F5F9", "#94A3B8", "#38BDF8", "#34D399", "#FB923C",
          "#E0764F", "#40343C4A", "#E0764F", "#4EDBD4", "#E2E8F0");
    }

    if ("custom-color".equalsIgnoreCase(cfg.bgMode) || "gradient".equalsIgnoreCase(cfg.bgMode)) {
      int c1 = safeColor(cfg.customBgColor, t.bgStart);
      int c2 = "gradient".equalsIgnoreCase(cfg.bgMode) ? safeColor(cfg.customGradientEnd, c1) : c1;
      t.bgStart = c1;
      t.bgEnd = c2;
      boolean brightBg = luminance(c1) >= 0.56;
      if (brightBg && !t.light) {
        int bgS = t.bgStart, bgE = t.bgEnd, pS = t.progressStart, pE = t.progressEnd;
        darkText(t);
        t.border = Color.parseColor("#CBD5E1");
        t.bgStart = bgS; t.bgEnd = bgE; t.progressStart = pS; t.progressEnd = pE;
      } else if (!brightBg && t.light) {
        int bgS = t.bgStart, bgE = t.bgEnd, pS = t.progressStart, pE = t.progressEnd;
        lightText(t);
        t.border = Color.parseColor("#334155");
        t.bgStart = bgS; t.bgEnd = bgE; t.progressStart = pS; t.progressEnd = pE;
      }
    }

    // Text tone override — handy for transparent / photo backgrounds.
    if ("light".equalsIgnoreCase(cfg.textTone)) {
      int bgS = t.bgStart, bgE = t.bgEnd, pS = t.progressStart, pE = t.progressEnd;
      lightText(t);
      t.bgStart = bgS; t.bgEnd = bgE; t.progressStart = pS; t.progressEnd = pE;
    } else if ("dark".equalsIgnoreCase(cfg.textTone)) {
      int bgS = t.bgStart, bgE = t.bgEnd, pS = t.progressStart, pE = t.progressEnd;
      darkText(t);
      t.bgStart = bgS; t.bgEnd = bgE; t.progressStart = pS; t.progressEnd = pE;
    }

    if (cfg.accentColor != null && !cfg.accentColor.trim().isEmpty()) {
      int customAcc = safeColor(cfg.accentColor.trim(), t.primaryStat);
      t.primaryStat = t.light ? darkenIfBright(customAcc) : lightenIfDark(customAcc);
      t.progressStart = customAcc;
      t.ctaText = t.primaryStat;
    }
    return t;
  }

  // ------------------------------------------------------------------------------------------
  // Real widget size
  // ------------------------------------------------------------------------------------------

  static final class Bounds {
    int wDp;
    int hDp;
    float density;
    int wPx;
    int hPx;
    float textScale;   // multiplies every sp size we set
    float layoutScale; // textScale * system font scale; used for "does it fit" decisions
    boolean landscape;
    float hEff() { return hDp / layoutScale; }
    float wEff() { return wDp / layoutScale; }
  }

  static Bounds forSize(Context ctx, int wDp, int hDp, Config cfg) {
    Bounds b = new Bounds();
    b.wDp = clamp(wDp, 60, 900);
    b.hDp = clamp(hDp, 40, 900);
    b.density = ctx.getResources().getDisplayMetrics().density;
    b.wPx = Math.max(24, Math.round(b.wDp * b.density));
    b.hPx = Math.max(24, Math.round(b.hDp * b.density));
    b.textScale = presetScale(cfg) * (cfg.fontScale / 100f);
    float sys = ctx.getResources().getConfiguration().fontScale;
    if (sys < 0.8f || sys > 2f) sys = 1f;
    b.layoutScale = b.textScale * Math.max(1f, sys);
    b.landscape = ctx.getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE;
    return b;
  }

  /**
   * The widget's real size. Portrait uses (MIN_WIDTH x MAX_HEIGHT), landscape (MAX_WIDTH x MIN_HEIGHT) —
   * the previous build used MIN x MIN which made the prerendered background the wrong shape.
   */
  @SuppressWarnings({"deprecation", "unchecked"})
  static Bounds measure(Context ctx, AppWidgetManager mgr, int widgetId, int defW, int defH, Config cfg) {
    int w = 0, h = 0;
    try {
      Bundle o = mgr.getAppWidgetOptions(widgetId);
      if (o != null) {
        boolean land = ctx.getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE;
        int minW = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0);
        int maxW = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, 0);
        int minH = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0);
        int maxH = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
        w = land ? maxW : minW;
        h = land ? minH : maxH;
        if (w <= 0) w = Math.max(minW, maxW);
        if (h <= 0) h = Math.max(minH, maxH);
        if (Build.VERSION.SDK_INT >= 31) {
          try {
            List<SizeF> sizes = o.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES);
            if (sizes != null && !sizes.isEmpty()) {
              SizeF pick = null;
              for (SizeF s : sizes) {
                if (s == null || s.getWidth() <= 0 || s.getHeight() <= 0) continue;
                if (pick == null) { pick = s; continue; }
                if (land ? s.getWidth() > pick.getWidth() : s.getWidth() < pick.getWidth()) pick = s;
              }
              if (pick != null) { w = Math.round(pick.getWidth()); h = Math.round(pick.getHeight()); }
            }
          } catch (Throwable ignored) {}
        }
      }
    } catch (Throwable ignored) {}
    if (w <= 0) w = defW;
    if (h <= 0) h = defH;
    return forSize(ctx, w, h, cfg);
  }

  // ------------------------------------------------------------------------------------------
  // Bitmaps (all rendered at real pixel size)
  // ------------------------------------------------------------------------------------------

  /** Rounded background (theme / solid / gradient / photo) rendered at the widget's real pixel size. */
  static Bitmap backgroundBitmap(Context ctx, Bounds b, Config cfg, Theme t, boolean lite) {
    try {
      int w = Math.max(16, b.wPx);
      int h = Math.max(16, b.hPx);
      int maxPixels = lite ? 160000 : 760000;
      float shrink = 1f;
      if ((long) w * h > maxPixels) {
        shrink = (float) Math.sqrt(maxPixels / (double) ((long) w * h));
        w = Math.max(16, Math.round(w * shrink));
        h = Math.max(16, Math.round(h * shrink));
      }
      float pxPerDp = b.density * shrink;
      float radius = Math.min(cfg.cornerRadius * pxPerDp, Math.min(w, h) / 2f);
      float stroke = cfg.showBorder ? Math.max(1f, cfg.borderWidth * pxPerDp) : 0f;
      int alpha = clamp(Math.round(cfg.bgOpacity * 2.55f), 0, 255);

      boolean wantPhoto = "image".equalsIgnoreCase(cfg.bgMode) && !lite && cfg.customBgData != null && !cfg.customBgData.isEmpty();
      String photoKey = wantPhoto ? (cfg.customBgData.length() + ":" + cfg.customBgData.hashCode()) : "-";
      String key = "bg:" + w + "x" + h + ":" + Math.round(radius * 10) + ":" + Math.round(stroke * 10) + ":" + alpha
          + ":" + t.bgStart + ":" + t.bgEnd + ":" + t.border + ":" + cfg.bgMode + ":" + cfg.gradientDir
          + ":" + photoKey + ":" + cfg.photoDim;
      Bitmap cached = BITMAP_CACHE.get(key);
      if (cached != null) return cached;

      Bitmap out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
      Canvas c = new Canvas(out);
      RectF rect = new RectF(0f, 0f, w, h);

      Bitmap photo = wantPhoto ? decodeSource("photo:" + photoKey, cfg.customBgData, Math.min(w, 720), Math.min(h, 720)) : null;
      if (photo != null) {
        // Anti-aliased rounded photo: centre-crop to the exact widget size, then fill the round-rect with it as a shader.
        Bitmap fitted = cropToSize(photo, w, h);
        c.drawRoundRect(rect, radius, radius, shaderPaint(fitted, 0f, 0f, alpha));
        if (cfg.photoDim > 0) {
          Paint scrim = new Paint(Paint.ANTI_ALIAS_FLAG);
          scrim.setColor(Color.argb(Math.round(cfg.photoDim * 2.55f * (alpha / 255f)), 0, 0, 0));
          c.drawRoundRect(rect, radius, radius, scrim);
        }
      } else {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        int c1 = withAlpha(t.bgStart, alpha);
        int c2 = withAlpha(t.bgEnd, alpha);
        if (c1 == c2 || "custom-color".equalsIgnoreCase(cfg.bgMode)) {
          p.setColor(c1);
        } else {
          float x1 = 0f, y1 = 0f, x2 = w, y2 = h;
          if ("vertical".equalsIgnoreCase(cfg.gradientDir)) { x2 = 0f; }
          else if ("horizontal".equalsIgnoreCase(cfg.gradientDir)) { y2 = 0f; }
          p.setShader(new LinearGradient(x1, y1, x2, y2, c1, c2, Shader.TileMode.CLAMP));
        }
        c.drawRoundRect(rect, radius, radius, p);
      }

      if (stroke > 0f) {
        Paint s = new Paint(Paint.ANTI_ALIAS_FLAG);
        s.setStyle(Paint.Style.STROKE);
        s.setStrokeWidth(stroke);
        s.setColor(withAlpha(t.border, Math.max(alpha, 150)));
        float half = stroke / 2f;
        RectF inset = new RectF(half, half, w - half, h - half);
        float r2 = Math.max(0f, radius - half);
        c.drawRoundRect(inset, r2, r2, s);
      }
      out.setDensity(Bitmap.DENSITY_NONE); // pixel-exact: never rescaled by a density mismatch
      BITMAP_CACHE.put(key, out);
      return out;
    } catch (Throwable t2) {
      Log.w(TAG, "backgroundBitmap failed", t2);
      return null;
    }
  }

  /** Circular profile badge: user photo → app logo → gradient emoji/initials badge. */
  static Bitmap avatarBitmap(Context ctx, JSONObject root, Config cfg, Theme t, int sizeDp, float density) {
    try {
      int size = Math.max(24, Math.round(sizeDp * density));
      JSONObject profile = root != null ? root.optJSONObject("userProfile") : null;
      String photo = str(profile, "avatarPhoto", "");
      String emoji = str(profile, "avatarEmoji", "");
      String name = str(profile, "name", "");
      boolean appLogo = "app-logo".equalsIgnoreCase(cfg.headerIdentity);
      String key = "av:" + size + ":" + (appLogo ? "logo" + NativeNotifier.iconFile(ctx).lastModified() : (photo.isEmpty() ? emoji + "|" + name : photo.length() + ":" + photo.hashCode()))
          + ":" + t.primaryStat + ":" + t.goalStat;
      Bitmap cached = BITMAP_CACHE.get(key);
      if (cached != null) return cached;

      Bitmap out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
      Canvas canvas = new Canvas(out);
      float cx = size / 2f, cy = size / 2f;
      float ringW = Math.max(1.5f, size * 0.045f);
      float r = (size - ringW) / 2f;
      RectF rect = new RectF(ringW / 2f, ringW / 2f, size - ringW / 2f, size - ringW / 2f);

      Bitmap img = null;
      if (appLogo) img = appLogoBitmap(ctx, size);
      else if (!photo.isEmpty()) img = decodeSource("avp:" + photo.hashCode(), photo, size, size);

      if (img != null) {
        Bitmap fitted = cropToSize(img, size, size);
        canvas.drawCircle(cx, cy, r, shaderPaint(fitted, 0f, 0f, 255));
        if (!appLogo) {
          Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
          ring.setStyle(Paint.Style.STROKE);
          ring.setStrokeWidth(ringW);
          ring.setColor(t.primaryStat);
          canvas.drawCircle(cx, cy, r, ring);
        }
      } else {
        Paint bg = new Paint(Paint.ANTI_ALIAS_FLAG);
        bg.setShader(new LinearGradient(0f, 0f, size, size, t.primaryStat, t.goalStat, Shader.TileMode.CLAMP));
        canvas.drawCircle(cx, cy, r, bg);
        Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
        ring.setStyle(Paint.Style.STROKE);
        ring.setStrokeWidth(ringW);
        ring.setColor(Color.argb(140, 255, 255, 255));
        canvas.drawCircle(cx, cy, r, ring);

        String glyph;
        boolean isEmoji = false;
        if (!emoji.trim().isEmpty() && !emoji.startsWith("http") && !emoji.startsWith("data:") && !emoji.contains("__files/")) {
          glyph = emoji.trim();
          isEmoji = true;
        } else {
          glyph = initialsFor(name, "");
          if (glyph.isEmpty()) glyph = "RJ";
        }
        Paint text = new Paint(Paint.ANTI_ALIAS_FLAG);
        text.setColor(Color.WHITE);
        text.setTextAlign(Paint.Align.CENTER);
        text.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        text.setTextSize(size * (isEmoji ? 0.48f : (glyph.length() > 1 ? 0.36f : 0.42f)));
        drawCenteredText(canvas, text, glyph, cx, cy);
      }
      out.setDensity(Bitmap.DENSITY_NONE); // pixel-exact: never rescaled by a density mismatch
      BITMAP_CACHE.put(key, out);
      return out;
    } catch (Throwable t2) {
      return null;
    }
  }

  private static Bitmap appLogoBitmap(Context ctx, int size) {
    try {
      // The universal icon: the student's own picture when one is set, otherwise the built-in app icon.
      Bitmap custom = NativeNotifier.loadCustomIcon(ctx, size);
      if (custom != null) return custom;
      Drawable d = ctx.getResources().getDrawable(R.mipmap.ic_launcher_round, ctx.getTheme());
      if (d == null) return null;
      Bitmap out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
      Canvas c = new Canvas(out);
      d.setBounds(0, 0, size, size);
      d.draw(c);
      return out;
    } catch (Throwable ignored) {
      return null;
    }
  }

  /** Square box (boxDp) containing the subject logo drawn at the chosen size/shape. */
  static Bitmap subjectLogoBitmap(Context ctx, Config cfg, JSONObject subject, Theme t, float sizeDp, float density, boolean lite, boolean[] usedImageOut) {
    try {
      String id = str(subject, "id", "");
      JSONObject ov = (cfg.logos != null && !id.isEmpty()) ? cfg.logos.optJSONObject(id) : null;
      String mode = str(ov, "mode", "auto");
      int size = Math.max(20, Math.round(sizeDp * density));
      int box = size;

      int subjectColor = parseSubjectColor(str(subject, "color", ""), t.light);
      String shapePref = cfg.subjectLogoShape == null ? "rounded" : cfg.subjectLogoShape.toLowerCase(Locale.US);
      boolean circle = "circle".equals(shapePref) || ("rounded".equals(shapePref) && "circle".equalsIgnoreCase(str(subject, "iconShape", "")));
      float radius = circle ? size / 2f : ("square".equals(shapePref) ? size * 0.10f : size * 0.27f);

      String name = str(subject, "name", "Subject");
      String shortName = str(subject, "shortName", "");
      String icon = str(subject, "icon", "");
      boolean iconIsEmoji = !icon.isEmpty() && !icon.startsWith("http") && !icon.startsWith("data:") && !icon.contains("__files/");

      Bitmap img = null;
      String glyph = "";
      if ("upload".equals(mode)) {
        String data = str(ov, "data", "");
        if (!data.isEmpty()) img = decodeSource("lg:" + data.hashCode(), data, size, size);
      }
      if (img == null && ("auto".equals(mode) || "subject".equals(mode) || "upload".equals(mode))) {
        String data = str(subject, "logoImage", "");
        if (!data.isEmpty()) img = decodeSource("lg:" + data.hashCode(), data, size, size);
        if (img == null && !lite) {
          String url = str(subject, "logoUrl", "");
          if (!url.isEmpty()) img = loadUrlLogo(ctx, url, size);
        }
      }
      if (img == null) {
        if ("emoji".equals(mode)) {
          String em = str(ov, "emoji", "").trim();
          glyph = !em.isEmpty() ? em : (iconIsEmoji ? icon.trim() : initialsFor(name, shortName));
        } else if ("initials".equals(mode)) {
          glyph = initialsFor(name, shortName);
        } else {
          String g = str(subject, "logoGlyph", "").trim();
          glyph = !g.isEmpty() ? g : (iconIsEmoji ? icon.trim() : extractInitialEmojiOrLetter(name, shortName));
        }
        if (glyph.isEmpty()) glyph = "S";
      }

      if (usedImageOut != null && usedImageOut.length > 0) usedImageOut[0] = img != null;
      String key = "lg:" + box + ":" + size + ":" + Math.round(radius) + ":" + subjectColor + ":" + t.light
          + ":" + (img != null ? ("img" + img.getWidth() + "x" + img.getHeight() + ":" + System.identityHashCode(img)) : glyph);
      Bitmap cached = BITMAP_CACHE.get(key);
      if (cached != null) return cached;

      Bitmap out = Bitmap.createBitmap(box, box, Bitmap.Config.ARGB_8888);
      Canvas canvas = new Canvas(out);
      float off = (box - size) / 2f;
      float ringW = Math.max(1.5f, size * 0.035f);
      RectF full = new RectF(off, off, off + size, off + size);
      RectF inner = new RectF(off + ringW / 2f, off + ringW / 2f, off + size - ringW / 2f, off + size - ringW / 2f);
      float rr = Math.max(0f, radius - ringW / 2f);
      int sr = Color.red(subjectColor), sg = Color.green(subjectColor), sb = Color.blue(subjectColor);

      if (img != null) {
        Paint soft = new Paint(Paint.ANTI_ALIAS_FLAG);
        soft.setColor(Color.argb(t.light ? 30 : 44, sr, sg, sb));
        canvas.drawRoundRect(full, radius, radius, soft);
        Bitmap fitted = cropToSize(img, size, size);
        canvas.drawRoundRect(full, radius, radius, shaderPaint(fitted, off, off, 255));
        Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
        ring.setStyle(Paint.Style.STROKE);
        ring.setStrokeWidth(ringW);
        ring.setColor(Color.argb(175, sr, sg, sb));
        canvas.drawRoundRect(inner, rr, rr, ring);
      } else {
        Paint bg = new Paint(Paint.ANTI_ALIAS_FLAG);
        bg.setColor(Color.argb(t.light ? 38 : 54, sr, sg, sb));
        canvas.drawRoundRect(full, radius, radius, bg);
        Paint bdr = new Paint(Paint.ANTI_ALIAS_FLAG);
        bdr.setStyle(Paint.Style.STROKE);
        bdr.setStrokeWidth(ringW);
        bdr.setColor(Color.argb(t.light ? 135 : 150, sr, sg, sb));
        canvas.drawRoundRect(inner, rr, rr, bdr);

        boolean looksLikeEmoji = glyph.codePointAt(0) > 0x2000;
        Paint text = new Paint(Paint.ANTI_ALIAS_FLAG);
        text.setColor(t.light ? darkenIfBright(subjectColor) : lightenIfDark(subjectColor));
        text.setTextAlign(Paint.Align.CENTER);
        text.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        text.setTextSize(size * (looksLikeEmoji ? 0.47f : (glyph.length() > 1 ? 0.33f : 0.40f)));
        drawCenteredText(canvas, text, glyph, box / 2f, box / 2f);
      }
      out.setDensity(Bitmap.DENSITY_NONE); // pixel-exact: never rescaled by a density mismatch
      BITMAP_CACHE.put(key, out);
      return out;
    } catch (Throwable ignored) {
      return null;
    }
  }

  /** Progress bar bitmap rendered at the (approximate) real pixel width so the rounded caps stay round. */
  static Bitmap progressBitmap(int wPx, int hPx, int pct, int track, int start, int end) {
    try {
      int w = Math.max(40, Math.min(wPx, 1400));
      int h = Math.max(4, Math.min(hPx, 40));
      int p = clamp(pct, 0, 100);
      String key = "pb:" + w + "x" + h + ":" + p + ":" + track + ":" + start + ":" + end;
      Bitmap cached = BITMAP_CACHE.get(key);
      if (cached != null) return cached;
      Bitmap out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
      Canvas canvas = new Canvas(out);
      float r = h / 2f;
      Paint tp = new Paint(Paint.ANTI_ALIAS_FLAG);
      tp.setColor(track);
      canvas.drawRoundRect(new RectF(0f, 0f, w, h), r, r, tp);
      if (p > 0) {
        float fillW = Math.max(h, (w * p) / 100f);
        Paint fp = new Paint(Paint.ANTI_ALIAS_FLAG);
        fp.setShader(new LinearGradient(0f, 0f, fillW, 0f, start, end, Shader.TileMode.CLAMP));
        canvas.drawRoundRect(new RectF(0f, 0f, fillW, h), r, r, fp);
      }
      out.setDensity(Bitmap.DENSITY_NONE); // pixel-exact: never rescaled by a density mismatch
      BITMAP_CACHE.put(key, out);
      return out;
    } catch (Throwable ignored) {
      return null;
    }
  }

  /** Solid rounded rectangle at real pixel size (used for the Focus button so a custom accent keeps round corners). */
  static Bitmap solidRoundBitmap(int wPx, int hPx, int radiusPx, int color) {
    try {
      int w = Math.max(24, Math.min(wPx, 1400));
      int h = Math.max(12, Math.min(hPx, 200));
      String key = "sr:" + w + "x" + h + ":" + radiusPx + ":" + color;
      Bitmap cached = BITMAP_CACHE.get(key);
      if (cached != null) return cached;
      Bitmap out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
      Canvas canvas = new Canvas(out);
      Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
      p.setColor(color);
      float r = Math.min(radiusPx, Math.min(w, h) / 2f);
      canvas.drawRoundRect(new RectF(0f, 0f, w, h), r, r, p);
      out.setDensity(Bitmap.DENSITY_NONE); // pixel-exact: never rescaled by a density mismatch
      BITMAP_CACHE.put(key, out);
      return out;
    } catch (Throwable ignored) {
      return null;
    }
  }

  // ------------------------------------------------------------------------------------------
  // Logo download cache (https images the WebView could display but not read back)
  // ------------------------------------------------------------------------------------------

  private static final Set<String> INFLIGHT = ConcurrentHashMap.newKeySet();
  private static final Map<String, Long> FAILED = new ConcurrentHashMap<String, Long>();

  private static File logoFile(Context ctx, String url) {
    File dir = new File(ctx.getCacheDir(), "rjw");
    if (!dir.exists()) dir.mkdirs();
    return new File(dir, sha1(url) + ".img");
  }

  static Bitmap loadUrlLogo(final Context ctx, final String url, int reqPx) {
    if (url == null || !url.startsWith("https://")) return null;
    try {
      final File f = logoFile(ctx, url);
      if (f.exists() && f.length() > 0) {
        String memKey = "url:" + f.getName() + ":" + reqPx;
        Bitmap hit = SOURCE_CACHE.get(memKey);
        if (hit != null) return hit;
        Bitmap b = decodeFile(f, reqPx, reqPx);
        if (b != null) {
          SOURCE_CACHE.put(memKey, b);
          return b;
        }
        f.delete();
      }
      Long failedAt = FAILED.get(url);
      if (failedAt != null && System.currentTimeMillis() - failedAt < 30L * 60L * 1000L) return null;
      if (!INFLIGHT.add(url)) return null;
      final Context app = ctx.getApplicationContext();
      NET.execute(new Runnable() {
        @Override public void run() {
          boolean ok = false;
          try {
            ok = download(url, f);
          } catch (Throwable ignored) {}
          INFLIGHT.remove(url);
          if (ok) {
            FAILED.remove(url);
            try { WidgetEngine.updateAllAsync(app); } catch (Throwable ignored) {}
          } else {
            FAILED.put(url, System.currentTimeMillis());
          }
        }
      });
    } catch (Throwable ignored) {}
    return null;
  }

  private static boolean download(String url, File dest) throws Exception {
    HttpURLConnection c = null;
    try {
      c = (HttpURLConnection) new URL(url).openConnection();
      c.setConnectTimeout(8000);
      c.setReadTimeout(12000);
      c.setInstanceFollowRedirects(true);
      c.setRequestProperty("User-Agent", "RJTrackerWidget/1.0 (Android)");
      c.setRequestProperty("Accept", "image/*,*/*;q=0.5");
      if (c.getResponseCode() != 200) return false;
      InputStream in = c.getInputStream();
      ByteArrayOutputStream bos = new ByteArrayOutputStream();
      byte[] buf = new byte[8192];
      int n;
      int total = 0;
      while ((n = in.read(buf)) > 0) {
        total += n;
        if (total > 3 * 1024 * 1024) return false;
        bos.write(buf, 0, n);
      }
      byte[] bytes = bos.toByteArray();
      BitmapFactory.Options o = new BitmapFactory.Options();
      o.inJustDecodeBounds = true;
      BitmapFactory.decodeByteArray(bytes, 0, bytes.length, o);
      if (o.outWidth <= 0 || o.outHeight <= 0) return false;
      File tmp = new File(dest.getParentFile(), dest.getName() + ".tmp");
      FileOutputStream fos = new FileOutputStream(tmp);
      try { fos.write(bytes); } finally { fos.close(); }
      return tmp.renameTo(dest);
    } finally {
      if (c != null) c.disconnect();
    }
  }

  private static Bitmap decodeFile(File f, int reqW, int reqH) {
    try {
      BitmapFactory.Options bounds = new BitmapFactory.Options();
      bounds.inJustDecodeBounds = true;
      BitmapFactory.decodeFile(f.getAbsolutePath(), bounds);
      if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null;
      BitmapFactory.Options opts = new BitmapFactory.Options();
      opts.inSampleSize = sampleSize(bounds.outWidth, bounds.outHeight, reqW, reqH);
      opts.inPreferredConfig = Bitmap.Config.ARGB_8888;
      return BitmapFactory.decodeFile(f.getAbsolutePath(), opts);
    } catch (Throwable ignored) {
      return null;
    }
  }

  // ------------------------------------------------------------------------------------------
  // Diagnostics (shown in Widget Studio → "Widget health")
  // ------------------------------------------------------------------------------------------

  static void recordDiag(Context ctx, int widgetId, String kind, boolean ok, String err, Bounds b, String mode) {
    try {
      synchronized (DIAG_LOCK) {
        SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        JSONObject all;
        try { all = new JSONObject(sp.getString(KEY_DIAG, "{}")); } catch (Throwable e) { all = new JSONObject(); }
        JSONObject e = new JSONObject();
        e.put("kind", kind);
        e.put("ok", ok);
        e.put("ts", System.currentTimeMillis());
        e.put("w", b != null ? b.wDp : 0);
        e.put("h", b != null ? b.hDp : 0);
        e.put("mode", mode == null ? "" : mode);
        e.put("err", err == null ? "" : (err.length() > 180 ? err.substring(0, 180) : err));
        all.put(String.valueOf(widgetId), e);
        sp.edit().putString(KEY_DIAG, all.toString()).apply();
      }
    } catch (Throwable ignored) {}
  }

  static JSONObject readDiag(Context ctx) {
    try {
      synchronized (DIAG_LOCK) {
        return new JSONObject(ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_DIAG, "{}"));
      }
    } catch (Throwable e) {
      return new JSONObject();
    }
  }

  static void forgetDiag(Context ctx, int[] ids) {
    try {
      synchronized (DIAG_LOCK) {
        SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        JSONObject all = new JSONObject(sp.getString(KEY_DIAG, "{}"));
        for (int id : ids) all.remove(String.valueOf(id));
        sp.edit().putString(KEY_DIAG, all.toString()).apply();
      }
    } catch (Throwable ignored) {}
  }

  // ------------------------------------------------------------------------------------------
  // Formatting / small helpers
  // ------------------------------------------------------------------------------------------

  static String formatDurationShort(int totalMinutes) {
    if (totalMinutes <= 0) return "0m";
    int h = totalMinutes / 60;
    int m = totalMinutes % 60;
    if (h == 0) return m + "m";
    return m == 0 ? h + "h" : (h + "h " + String.format(Locale.US, "%02dm", m));
  }

  static String localDateStr() {
    return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
  }

  /** Whole days from today (local midnight) to the given yyyy-MM-dd date; null when unparsable. */
  static Integer daysUntil(String yyyyMmDd) {
    try {
      if (yyyyMmDd == null || yyyyMmDd.length() < 10) return null;
      SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
      f.setLenient(false);
      Date target = f.parse(yyyyMmDd.substring(0, 10));
      if (target == null) return null;
      Calendar today = Calendar.getInstance();
      today.set(Calendar.HOUR_OF_DAY, 0);
      today.set(Calendar.MINUTE, 0);
      today.set(Calendar.SECOND, 0);
      today.set(Calendar.MILLISECOND, 0);
      return (int) Math.round((target.getTime() - today.getTimeInMillis()) / 86400000.0);
    } catch (Throwable ignored) {
      return null;
    }
  }

  /** Strips a leading emoji prefix from a subject title when the logo already renders it. */
  static String stripLeadingDuplicateIcon(String name, String icon) {
    if (name == null) return "";
    String out = name.trim();
    if (icon != null && !icon.isEmpty() && !icon.startsWith("http") && !icon.startsWith("data:") && out.startsWith(icon)) {
      out = out.substring(icon.length()).trim();
    }
    return out.isEmpty() ? name.trim() : out;
  }

  static void setPillBackground(RemoteViews views, int viewId, boolean isLight, boolean isAccent) {
    int res;
    if (isAccent) res = isLight ? R.drawable.rj_widget_pill_accent_light : R.drawable.rj_widget_pill_accent;
    else res = isLight ? R.drawable.rj_widget_pill_light : R.drawable.rj_widget_pill;
    views.setInt(viewId, "setBackgroundResource", res);
  }

  static void setRowBackground(RemoteViews views, int viewId, boolean isLight) {
    views.setInt(viewId, "setBackgroundResource", isLight ? R.drawable.rj_widget_row_light : R.drawable.rj_widget_row);
  }

  static void setSp(RemoteViews views, int viewId, float sp) {
    views.setTextViewTextSize(viewId, TypedValue.COMPLEX_UNIT_SP, sp);
  }

  static int parseSubjectColor(String hex, boolean lightTheme) {
    int base = safeColor(hex, Color.parseColor("#6366F1"));
    return lightTheme ? darkenIfBright(base) : lightenIfDark(base);
  }

  static int safeColor(String hex, int fallback) {
    if (hex == null || hex.trim().isEmpty()) return fallback;
    try {
      return Color.parseColor(hex.trim());
    } catch (Throwable ignored) {
      return fallback;
    }
  }

  static String initialsFor(String name, String shortName) {
    String src = (shortName != null && !shortName.trim().isEmpty()) ? shortName : (name == null ? "" : name);
    StringBuilder letters = new StringBuilder();
    for (int i = 0; i < src.length(); ) {
      int cp = src.codePointAt(i);
      i += Character.charCount(cp);
      if (Character.isLetterOrDigit(cp) || Character.isWhitespace(cp)) letters.appendCodePoint(cp);
    }
    String clean = letters.toString().trim();
    if (clean.isEmpty()) return "";
    String[] parts = clean.split("\\s+");
    if (parts.length > 1 && (shortName == null || shortName.trim().isEmpty())) {
      return (firstChar(parts[0]) + firstChar(parts[1])).toUpperCase(Locale.getDefault());
    }
    String compact = clean.replaceAll("\\s+", "");
    int end = compact.offsetByCodePoints(0, Math.min(2, compact.codePointCount(0, compact.length())));
    return compact.substring(0, end).toUpperCase(Locale.getDefault());
  }

  private static String firstChar(String s) {
    if (s == null || s.isEmpty()) return "";
    return new String(Character.toChars(s.codePointAt(0)));
  }

  private static String extractInitialEmojiOrLetter(String name, String shortName) {
    if (name != null) {
      String trimmed = name.trim();
      if (!trimmed.isEmpty()) {
        int cp = trimmed.codePointAt(0);
        if (cp > 0x2000) return new String(Character.toChars(cp));
      }
    }
    String ini = initialsFor(name, shortName);
    return ini.isEmpty() ? "S" : ini;
  }

  private static Bitmap decodeSource(String cacheKey, String raw, int reqW, int reqH) {
    if (raw == null || raw.isEmpty()) return null;
    String key = cacheKey + ":" + reqW + "x" + reqH;
    Bitmap cached = SOURCE_CACHE.get(key);
    if (cached != null) return cached;
    Bitmap bmp = decodeDataBitmap(raw, reqW, reqH);
    if (bmp != null) SOURCE_CACHE.put(key, bmp);
    return bmp;
  }

  private static Bitmap decodeDataBitmap(String raw, int reqW, int reqH) {
    if (raw == null || raw.isEmpty()) return null;
    try {
      String b64 = raw;
      int comma = raw.indexOf(',');
      if (raw.startsWith("data:") && comma >= 0) {
        b64 = raw.substring(comma + 1);
      } else if (raw.startsWith("http://") || raw.startsWith("https://")) {
        return null;
      }
      byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
      if (bytes == null || bytes.length == 0) return null;
      BitmapFactory.Options bounds = new BitmapFactory.Options();
      bounds.inJustDecodeBounds = true;
      BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
      if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null;
      BitmapFactory.Options opts = new BitmapFactory.Options();
      opts.inSampleSize = sampleSize(bounds.outWidth, bounds.outHeight, reqW, reqH);
      opts.inPreferredConfig = Bitmap.Config.ARGB_8888;
      return BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
    } catch (Throwable ignored) {
      return null;
    }
  }

  private static int sampleSize(int w, int h, int reqW, int reqH) {
    int inSample = 1;
    int halfW = w / 2;
    int halfH = h / 2;
    while ((halfW / inSample) >= Math.max(1, reqW) && (halfH / inSample) >= Math.max(1, reqH)) inSample *= 2;
    return Math.max(1, inSample);
  }

  /** Centre-crops {@code src} to exactly w×h pixels (scaled), as a new bitmap. */
  private static Bitmap cropToSize(Bitmap src, int w, int h) {
    Bitmap out = Bitmap.createBitmap(Math.max(1, w), Math.max(1, h), Bitmap.Config.ARGB_8888);
    Canvas c = new Canvas(out);
    drawCenterCrop(c, src, new RectF(0f, 0f, out.getWidth(), out.getHeight()), new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG));
    return out;
  }

  /** Paint that fills shapes with {@code b} (anti-aliased edges, unlike Canvas.clipPath on a bitmap canvas). */
  private static Paint shaderPaint(Bitmap b, float tx, float ty, int alpha) {
    Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    BitmapShader shader = new BitmapShader(b, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
    Matrix m = new Matrix();
    m.setTranslate(tx, ty);
    shader.setLocalMatrix(m);
    p.setShader(shader);
    p.setAlpha(alpha);
    return p;
  }

  private static void drawCenterCrop(Canvas canvas, Bitmap src, RectF dst, Paint p) {
    int bw = src.getWidth();
    int bh = src.getHeight();
    if (bw <= 0 || bh <= 0) return;
    float scale = Math.max(dst.width() / bw, dst.height() / bh);
    float sw = dst.width() / scale;
    float sh = dst.height() / scale;
    int left = Math.max(0, Math.round((bw - sw) / 2f));
    int top = Math.max(0, Math.round((bh - sh) / 2f));
    int right = Math.min(bw, Math.round(left + sw));
    int bottom = Math.min(bh, Math.round(top + sh));
    Rect srcRect = new Rect(left, top, Math.max(left + 1, right), Math.max(top + 1, bottom));
    canvas.drawBitmap(src, srcRect, dst, p);
  }

  private static void drawCenteredText(Canvas canvas, Paint p, String s, float cx, float cy) {
    Paint.FontMetrics fm = p.getFontMetrics();
    canvas.drawText(s, cx, cy - (fm.ascent + fm.descent) / 2f, p);
  }

  private static String sha1(String s) {
    try {
      MessageDigest md = MessageDigest.getInstance("SHA-1");
      byte[] d = md.digest(s.getBytes("UTF-8"));
      StringBuilder sb = new StringBuilder();
      for (byte x : d) sb.append(String.format(Locale.US, "%02x", x));
      return sb.toString();
    } catch (Throwable e) {
      return Integer.toHexString(s.hashCode());
    }
  }

  static int withAlpha(int color, int alpha255) {
    int a = clamp(Math.round(Color.alpha(color) * (clamp(alpha255, 0, 255) / 255f)), 0, 255);
    return Color.argb(a, Color.red(color), Color.green(color), Color.blue(color));
  }

  static double luminance(int color) {
    return (0.299 * Color.red(color) + 0.587 * Color.green(color) + 0.114 * Color.blue(color)) / 255.0;
  }

  static int lightenIfDark(int color) {
    if (luminance(color) >= 0.54) return color;
    int r = Color.red(color) + (255 - Color.red(color)) / 2;
    int g = Color.green(color) + (255 - Color.green(color)) / 2;
    int b = Color.blue(color) + (255 - Color.blue(color)) / 2;
    return Color.rgb(r, g, b);
  }

  static int darkenIfBright(int color) {
    if (luminance(color) <= 0.45) return color;
    return Color.rgb(Math.round(Color.red(color) * 0.62f), Math.round(Color.green(color) * 0.62f), Math.round(Color.blue(color) * 0.62f));
  }

  static int clamp(int v, int lo, int hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  /** Used by JSON arrays of subjects etc. */
  static JSONArray arr(JSONObject o, String k) {
    JSONArray a = o == null ? null : o.optJSONArray(k);
    return a == null ? new JSONArray() : a;
  }
}
