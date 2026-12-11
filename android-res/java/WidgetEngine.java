package app.rjtracker.pro;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.util.Log;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

import app.rjtracker.pro.WidgetRenderer.Bounds;
import app.rjtracker.pro.WidgetRenderer.Config;
import app.rjtracker.pro.WidgetRenderer.Theme;

/**
 * Builds every RJ Tracker widget. ONE code path produces the RemoteViews for both the real home-screen
 * widget and the in-app preview (the preview inflates the very same RemoteViews and snapshots it), which is
 * what guarantees "what you customise is what you get".
 */
final class WidgetEngine {
  static final String K_STUDY = "study";
  static final String K_SUBJECT = "subject";
  static final String K_EXAM = "exam";
  static final String K_FOCUS = "focus";
  private static final String TAG = "RJWidget";

  interface PreviewCallback {
    void onResult(String reqId, boolean ok, String dataUrl, int wPx, int hPx, String error);
  }

  private WidgetEngine() {}

  // ------------------------------------------------------------------------------------------
  // Providers / defaults
  // ------------------------------------------------------------------------------------------

  static Class<?> providerClass(String kind) {
    if (K_SUBJECT.equals(kind)) return SubjectWidgetProvider.class;
    if (K_EXAM.equals(kind)) return ExamWidgetProvider.class;
    if (K_FOCUS.equals(kind)) return FocusWidgetProvider.class;
    return StudyWidgetProvider.class;
  }

  static String[] kinds() {
    return new String[] {K_STUDY, K_SUBJECT, K_EXAM, K_FOCUS};
  }

  static int defaultW(String kind) { return K_FOCUS.equals(kind) ? 150 : 320; }

  static int defaultH(String kind) {
    if (K_SUBJECT.equals(kind)) return 190;
    if (K_EXAM.equals(kind)) return 120;
    return 150;
  }

  // ------------------------------------------------------------------------------------------
  // Update entry points
  // ------------------------------------------------------------------------------------------

  static void updateAllAsync(final Context ctx) {
    final Context app = ctx.getApplicationContext();
    WidgetRenderer.EXEC.execute(new Runnable() {
      @Override public void run() { updateAllNow(app); }
    });
  }

  /** Must run on {@link WidgetRenderer#EXEC} (or any background thread). */
  static void updateAllNow(Context ctx) {
    try {
      AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
      boolean any = false;
      for (String kind : kinds()) {
        int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, providerClass(kind)));
        for (int id : ids) {
          any = true;
          updateInstance(ctx, mgr, id, kind);
        }
      }
      if (any) WidgetRefreshReceiver.schedule(ctx);
    } catch (Throwable t) {
      Log.w(TAG, "updateAll failed", t);
    }
  }

  /** Builds and pushes one widget. Never throws; falls back to lighter and finally text-only widgets. */
  static void updateInstance(Context ctx, AppWidgetManager mgr, int id, String kind) {
    JSONObject root = WidgetRenderer.readData(ctx);
    Config cfg = WidgetRenderer.readConfig(root, kind);
    Bounds b = WidgetRenderer.measure(ctx, mgr, id, defaultW(kind), defaultH(kind), cfg);
    try {
      RemoteViews rv = build(ctx, kind, b, cfg, root, id, false);
      mgr.updateAppWidget(id, rv);
      WidgetRenderer.recordDiag(ctx, id, kind, true, "", b, "full");
      return;
    } catch (Throwable first) {
      Log.w(TAG, "full widget failed (" + kind + ")", first);
      String err = describe(first);
      try {
        RemoteViews rv = build(ctx, kind, b, cfg, root, id, true);
        mgr.updateAppWidget(id, rv);
        WidgetRenderer.recordDiag(ctx, id, kind, true, "lite: " + err, b, "lite");
        return;
      } catch (Throwable second) {
        Log.w(TAG, "lite widget failed (" + kind + ")", second);
        err = describe(second);
      }
      try {
        mgr.updateAppWidget(id, buildSafe(ctx, kind, root, id));
        WidgetRenderer.recordDiag(ctx, id, kind, false, "safe: " + err, b, "safe");
      } catch (Throwable third) {
        WidgetRenderer.recordDiag(ctx, id, kind, false, describe(third), b, "none");
      }
    }
  }

  private static String describe(Throwable t) {
    String m = t.getMessage();
    return t.getClass().getSimpleName() + (m == null ? "" : ": " + m);
  }

  // ------------------------------------------------------------------------------------------
  // Build
  // ------------------------------------------------------------------------------------------

  static RemoteViews build(Context ctx, String kind, Bounds b, Config cfg, JSONObject root, int widgetId, boolean lite) {
    if (K_SUBJECT.equals(kind)) return buildSubject(ctx, b, cfg, root, widgetId, lite);
    if (K_EXAM.equals(kind)) return buildExam(ctx, b, cfg, root, widgetId, lite);
    if (K_FOCUS.equals(kind)) return buildFocus(ctx, b, cfg, root, widgetId, lite);
    return buildStudy(ctx, b, cfg, root, widgetId, lite);
  }

  private static int dp(float v, float density) {
    return Math.round(v * density);
  }

  private static boolean isStaleDay(JSONObject root) {
    String pd = WidgetRenderer.str(root, "payloadDate", "");
    return !pd.isEmpty() && !pd.equals(WidgetRenderer.localDateStr());
  }

  private static void applyBackground(Context ctx, RemoteViews v, Bounds b, Config cfg, Theme t, boolean lite) {
    Bitmap bg = WidgetRenderer.backgroundBitmap(ctx, b, cfg, t, lite);
    if (bg != null) {
      v.setImageViewBitmap(R.id.rjw_bg, bg);
    } else {
      v.setInt(R.id.rjw_root, "setBackgroundResource", R.drawable.rj_widget_bg);
    }
  }

  private static String actionFor(String tap, String fallback) {
    if (tap == null) return fallback;
    switch (tap) {
      case "stats-today": return "open-stats-today";
      case "progress": return "open-progress";
      case "timer": return "timer-open";
      case "exam": return "open-exam";
      default: return fallback;
    }
  }

  private static PendingIntent launch(Context ctx, int reqCode, String action, String subjectId, String unitId, String topicId) {
    Intent intent = new Intent(ctx, MainActivity.class);
    if (action != null && !action.isEmpty()) intent.putExtra("rj_action", action);
    if (subjectId != null && !subjectId.isEmpty()) intent.putExtra("rj_subject", subjectId);
    if (unitId != null && !unitId.isEmpty()) intent.putExtra("rj_unit", unitId);
    if (topicId != null && !topicId.isEmpty()) intent.putExtra("rj_topic", topicId);
    intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    return PendingIntent.getActivity(ctx, reqCode, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
  }

  private static void setText(RemoteViews v, int id, CharSequence text, int color, float sp) {
    v.setTextViewText(id, text);
    v.setTextColor(id, color);
    WidgetRenderer.setSp(v, id, sp);
  }

  // ---- Study (main) -------------------------------------------------------------------------

  private static RemoteViews buildStudy(Context ctx, Bounds b, Config cfg, JSONObject root, int widgetId, boolean lite) {
    RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.rj_widget_study);
    Theme t = WidgetRenderer.resolveTheme(ctx, root, cfg);
    float sc = b.textScale;
    float d = b.density;
    float hE = b.hEff();
    applyBackground(ctx, v, b, cfg, t, lite);

    boolean strip = hE < 100f;
    boolean showLabels = hE >= 112f;
    boolean showBar = cfg.showProgressBar && hE >= 84f;
    boolean showFooter = hE >= 138f;
    float k = hE >= 210f ? 1.22f : (hE >= 175f ? 1.1f : 1f); // roomy widgets get bigger numbers
    int padH = strip ? 12 : 14;
    int padV = strip ? 7 : (hE < 138f ? 10 : 13);
    v.setViewPadding(R.id.rjw_content, dp(padH, d), dp(padV, d), dp(padH, d), dp(padV, d));

    boolean stale = isStaleDay(root);
    int todayMin = stale ? 0 : WidgetRenderer.num(root, "todayMinutes", 0);
    int totalMin = WidgetRenderer.num(root, "totalMinutes", 0);
    int todayTopics = stale ? 0 : WidgetRenderer.num(root, "todayTopics", 0);
    int target = Math.max(1, WidgetRenderer.num(root, "targetTopics", 5));
    int streak = WidgetRenderer.num(root, "streakDays", 0);
    int syllabus = WidgetRenderer.clamp(WidgetRenderer.num(root, "syllabusPercent", 0), 0, 100);

    // Header
    boolean showIdentity = !"none".equalsIgnoreCase(cfg.headerIdentity);
    Bitmap avatar = showIdentity && !lite ? WidgetRenderer.avatarBitmap(ctx, root, cfg, t, 26, d) : null;
    if (avatar != null) {
      v.setImageViewBitmap(R.id.rjw_s_avatar, avatar);
      v.setViewVisibility(R.id.rjw_s_avatar, View.VISIBLE);
    } else {
      v.setViewVisibility(R.id.rjw_s_avatar, View.GONE);
    }
    String title = cfg.headerTitle == null || cfg.headerTitle.trim().isEmpty() ? "RJ TRACKER PRO" : cfg.headerTitle.trim();
    setText(v, R.id.rjw_s_title, title.toUpperCase(Locale.getDefault()), t.titleText, 11f * sc);
    if (cfg.showStreak) {
      v.setViewVisibility(R.id.rjw_s_streak, View.VISIBLE);
      setText(v, R.id.rjw_s_streak, "\uD83D\uDD25 " + streak + "d", t.streakText, 11f * sc);
      WidgetRenderer.setPillBackground(v, R.id.rjw_s_streak, t.light, false);
    } else {
      v.setViewVisibility(R.id.rjw_s_streak, View.GONE);
    }

    // Stats
    int labelVis = showLabels ? View.VISIBLE : View.GONE;
    v.setViewVisibility(R.id.rjw_s_label_today, labelVis);
    v.setViewVisibility(R.id.rjw_s_label_goal, labelVis);
    setText(v, R.id.rjw_s_label_today, "TODAY'S STUDY", t.mutedText, 9f * sc * k);
    setText(v, R.id.rjw_s_label_goal, "DAILY GOAL", t.mutedText, 9f * sc * k);
    setText(v, R.id.rjw_s_time, WidgetRenderer.formatDurationShort(todayMin), t.primaryStat, (strip ? 18f : 21f) * sc * k);
    setText(v, R.id.rjw_s_goal, todayTopics + " / " + target + " Topics", t.goalStat, (strip ? 13f : 14.5f) * sc * k);

    // Progress + footer
    if (showBar) {
      int pct = WidgetRenderer.clamp(Math.round(100f * todayTopics / target), 0, 100);
      int barW = b.wPx - dp(padH * 2, d);
      Bitmap bar = WidgetRenderer.progressBitmap(barW, dp(6, d), pct, t.progressTrack, t.progressStart, t.progressEnd);
      if (bar != null) v.setImageViewBitmap(R.id.rjw_s_bar, bar);
      v.setViewVisibility(R.id.rjw_s_bar, View.VISIBLE);
    } else {
      v.setViewVisibility(R.id.rjw_s_bar, View.GONE);
    }
    if (showFooter) {
      v.setViewVisibility(R.id.rjw_s_footer, View.VISIBLE);
      String left = cfg.showTotalTime
          ? "\u23F1 Total " + WidgetRenderer.formatDurationShort(totalMin) + " \u00B7 " + syllabus + "% Syllabus"
          : syllabus + "% Syllabus complete";
      setText(v, R.id.rjw_s_syllabus, left, t.mutedText, 9f * sc * k);
      if (cfg.showCtaFooter) {
        v.setViewVisibility(R.id.rjw_s_cta, View.VISIBLE);
        setText(v, R.id.rjw_s_cta, "Tap to open \u26A1", t.ctaText, 9f * sc * k);
      } else {
        v.setViewVisibility(R.id.rjw_s_cta, View.GONE);
      }
    } else {
      v.setViewVisibility(R.id.rjw_s_footer, View.GONE);
    }
    v.setViewVisibility(R.id.rjw_s_bottom, (showBar || showFooter) ? View.VISIBLE : View.GONE);

    v.setContentDescription(R.id.rjw_root, "RJ Tracker Pro. Today's study " + WidgetRenderer.formatDurationShort(todayMin)
        + ". Daily goal " + todayTopics + " of " + target + " topics. Streak " + streak + " days.");
    if (widgetId > 0) {
      v.setOnClickPendingIntent(R.id.rjw_root,
          launch(ctx, widgetId * 16, actionFor(cfg.tapAction, "open-stats-today"), null, null, null));
    }
    return v;
  }

  // ---- Subject ------------------------------------------------------------------------------

  private static final int[] ROW = {R.id.rjw_j_row1, R.id.rjw_j_row2, R.id.rjw_j_row3, R.id.rjw_j_row4, R.id.rjw_j_row5};
  private static final int[] LOGO = {R.id.rjw_j_logo1, R.id.rjw_j_logo2, R.id.rjw_j_logo3, R.id.rjw_j_logo4, R.id.rjw_j_logo5};
  private static final int[] NAME = {R.id.rjw_j_name1, R.id.rjw_j_name2, R.id.rjw_j_name3, R.id.rjw_j_name4, R.id.rjw_j_name5};
  private static final int[] PCT = {R.id.rjw_j_pct1, R.id.rjw_j_pct2, R.id.rjw_j_pct3, R.id.rjw_j_pct4, R.id.rjw_j_pct5};
  private static final int[] META = {R.id.rjw_j_meta1, R.id.rjw_j_meta2, R.id.rjw_j_meta3, R.id.rjw_j_meta4, R.id.rjw_j_meta5};
  private static final int[] BAR = {R.id.rjw_j_bar1, R.id.rjw_j_bar2, R.id.rjw_j_bar3, R.id.rjw_j_bar4, R.id.rjw_j_bar5};

  static List<JSONObject> chosenSubjects(Context ctx, JSONObject root, int widgetId, final Config cfg) {
    List<JSONObject> all = SubjectWidgetProvider.allSubjects(root);
    List<JSONObject> out = new ArrayList<JSONObject>();
    if (widgetId > 0) {
      for (String id : SubjectWidgetProvider.readSelection(ctx, widgetId)) {
        for (JSONObject s : all) {
          if (id.equals(s.optString("id"))) { out.add(s); break; }
        }
      }
    }
    if (out.isEmpty() && root != null) {
      JSONArray appIds = root.optJSONArray("widgetSubjectIds");
      if (appIds != null) {
        for (int i = 0; i < appIds.length() && out.size() < SubjectWidgetProvider.MAX_ROWS; i++) {
          String id = appIds.optString(i, "");
          for (JSONObject s : all) {
            if (id.equals(s.optString("id"))) { out.add(s); break; }
          }
        }
      }
    }
    if (out.isEmpty() && root != null) {
      JSONObject active = root.optJSONObject("activeSubject");
      if (active != null) out.add(active);
      else if (!all.isEmpty()) out.add(all.get(0));
    }
    final String mode = cfg.sortMode == null ? "manual" : cfg.sortMode;
    if (out.size() > 1 && !"manual".equals(mode)) {
      Collections.sort(out, new Comparator<JSONObject>() {
        @Override public int compare(JSONObject a, JSONObject c) {
          switch (mode) {
            case "progress": return Integer.compare(c.optInt("percent", 0), a.optInt("percent", 0));
            case "time": return Integer.compare(c.optInt("totalMinutes", 0), a.optInt("totalMinutes", 0));
            case "recent": return c.optString("lastDate", "").compareTo(a.optString("lastDate", ""));
            case "name": return a.optString("name", "").compareToIgnoreCase(c.optString("name", ""));
            default: return 0;
          }
        }
      });
    }
    return out;
  }

  private static int mixWithWhite(int color, float amount) {
    int r = android.graphics.Color.red(color);
    int g = android.graphics.Color.green(color);
    int bl = android.graphics.Color.blue(color);
    return android.graphics.Color.rgb(Math.round(r + (255 - r) * amount), Math.round(g + (255 - g) * amount), Math.round(bl + (255 - bl) * amount));
  }

  private static RemoteViews buildSubject(Context ctx, Bounds b, Config cfg, JSONObject root, int widgetId, boolean lite) {
    RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.rj_widget_subject);
    Theme t = WidgetRenderer.resolveTheme(ctx, root, cfg);
    float sc = b.textScale;
    float d = b.density;
    float hE = b.hEff();
    applyBackground(ctx, v, b, cfg, t, lite);

    List<JSONObject> list = chosenSubjects(ctx, root, widgetId, cfg);
    boolean showHeader = hE >= 96f;
    int padH = 12;
    int padV = showHeader ? 11 : 6;
    v.setViewPadding(R.id.rjw_content, dp(padH, d), dp(padV, d), dp(padH, d), dp(padV, d));

    float rowH = Math.max(38f, 35f * b.layoutScale) + 11f;
    float headerH = showHeader ? 22f * Math.max(1f, b.layoutScale) : 0f;
    float usable = b.hDp - 2f * padV - headerH;
    int cap = cfg.maxRows > 0 ? Math.min(cfg.maxRows, SubjectWidgetProvider.MAX_ROWS) : SubjectWidgetProvider.MAX_ROWS;
    int rows = WidgetRenderer.clamp((int) Math.floor(usable / rowH), 1, cap);
    int shown = Math.min(rows, list.size());

    // Header
    if (showHeader) {
      v.setViewVisibility(R.id.rjw_j_header, View.VISIBLE);
      String title = cfg.headerTitle == null || cfg.headerTitle.trim().isEmpty() ? "SUBJECT MASTERY" : cfg.headerTitle.trim();
      setText(v, R.id.rjw_j_title, title.toUpperCase(Locale.getDefault()), t.mutedText, 10f * sc);
      int sum = 0;
      for (JSONObject s : list) sum += s.optInt("percent", 0);
      int avg = list.isEmpty() ? 0 : Math.round(sum / (float) list.size());
      int totalMin = WidgetRenderer.num(root, "totalMinutes", 0);
      String summary = cfg.showTotalTime
          ? "\u23F1 " + WidgetRenderer.formatDurationShort(totalMin) + " \u00B7 " + avg + "% avg"
          : avg + "% avg";
      setText(v, R.id.rjw_j_summary, summary, t.goalStat, 10f * sc);
      WidgetRenderer.setPillBackground(v, R.id.rjw_j_summary, t.light, false);
    } else {
      v.setViewVisibility(R.id.rjw_j_header, View.GONE);
    }

    boolean empty = list.isEmpty();
    v.setViewVisibility(R.id.rjw_j_empty, empty ? View.VISIBLE : View.GONE);
    if (empty) WidgetRenderer.setSp(v, R.id.rjw_j_empty, 11f * sc);
    if (empty) v.setTextColor(R.id.rjw_j_empty, t.mutedText);

    int logoBox = 38;
    for (int i = 0; i < SubjectWidgetProvider.MAX_ROWS; i++) {
      if (i >= shown) {
        v.setViewVisibility(ROW[i], View.GONE);
        continue;
      }
      JSONObject s = list.get(i);
      v.setViewVisibility(ROW[i], View.VISIBLE);
      WidgetRenderer.setRowBackground(v, ROW[i], t.light);

      String id = s.optString("id", "");
      int pct = WidgetRenderer.clamp(s.optInt("percent", 0), 0, 100);
      int done = s.optInt("completedTopics", 0);
      int total = s.optInt("totalTopics", 0);
      int mins = s.optInt("totalMinutes", 0);
      String icon = s.optString("icon", "");
      int color = WidgetRenderer.parseSubjectColor(s.optString("color", ""), t.light);

      // Logo (image / emoji / initials / uploaded) — or hidden entirely when "Show logos" is off.
      boolean[] usedImage = new boolean[] {false};
      Bitmap logo = cfg.showLogos ? WidgetRenderer.subjectLogoBitmap(ctx, cfg, s, t, logoBox, d, lite, usedImage) : null;
      if (logo != null) {
        v.setImageViewBitmap(LOGO[i], logo);
        v.setViewVisibility(LOGO[i], View.VISIBLE);
      } else {
        v.setViewVisibility(LOGO[i], View.GONE);
      }

      String name = s.optString("name", "Subject");
      if (logo != null && !usedImage[0]) name = WidgetRenderer.stripLeadingDuplicateIcon(name, icon);
      setText(v, NAME[i], name, t.titleText, 12f * sc);
      setText(v, PCT[i], pct + "%", t.goalStat, 12f * sc);

      StringBuilder meta = new StringBuilder();
      meta.append(total > 0 ? (done + "/" + total) : (pct + "%"));
      if (cfg.showSubjectTime && mins > 0) meta.append(" \u00B7 \u23F1 ").append(WidgetRenderer.formatDurationShort(mins));
      if (cfg.showLastActivity) {
        String lastTopic = s.optString("lastTopicName", "");
        String lastKind = s.optString("lastKind", "");
        String unit = s.optString("activeUnitName", "");
        if (!lastTopic.isEmpty()) {
          String sym = "completed".equals(lastKind) ? "\u2713" : ("revised".equals(lastKind) ? "\u21BB" : "\u25B6");
          meta.append(" \u00B7 ").append(sym).append(' ').append(lastTopic);
        } else if (!unit.isEmpty()) {
          meta.append(" \u00B7 ").append(unit);
        }
      }
      setText(v, META[i], meta.toString(), t.mutedText, 9f * sc);

      if (cfg.showProgressBar) {
        int barW = b.wPx - dp(padH * 2 + 14 + 8, d) - (logo != null ? dp(logoBox, d) : 0);
        int barBase = t.light ? color : WidgetRenderer.safeColor(s.optString("color", ""), color);
        Bitmap bar = WidgetRenderer.progressBitmap(barW, dp(4, d), pct, t.progressTrack, barBase, mixWithWhite(barBase, 0.28f));
        if (bar != null) v.setImageViewBitmap(BAR[i], bar);
        v.setViewVisibility(BAR[i], View.VISIBLE);
      } else {
        v.setViewVisibility(BAR[i], View.GONE);
      }

      if (widgetId > 0) {
        v.setOnClickPendingIntent(ROW[i], launch(ctx, widgetId * 16 + 1 + i, "open-unit", id,
            s.optString("activeUnitId", ""), s.optString("lastTopicId", "")));
      }
    }

    int hidden = list.size() - shown;
    float spare = usable - shown * rowH;
    if (hidden > 0 && spare >= 14f * b.layoutScale) {
      v.setViewVisibility(R.id.rjw_j_more, View.VISIBLE);
      setText(v, R.id.rjw_j_more, "+" + hidden + " more \u00B7 resize taller to show", t.mutedText, 9f * sc);
    } else {
      v.setViewVisibility(R.id.rjw_j_more, View.GONE);
    }

    v.setContentDescription(R.id.rjw_root, "Subject mastery. " + list.size() + " subjects.");
    if (widgetId > 0) {
      v.setOnClickPendingIntent(R.id.rjw_root,
          launch(ctx, widgetId * 16, actionFor(cfg.tapAction, "open-stats-today"), null, null, null));
    }
    return v;
  }

  // ---- Exam ---------------------------------------------------------------------------------

  private static JSONObject pickExam(JSONObject root, Config cfg) {
    if (root == null) return null;
    if (cfg.examId != null && !cfg.examId.isEmpty()) {
      JSONArray exams = root.optJSONArray("exams");
      if (exams != null) {
        for (int i = 0; i < exams.length(); i++) {
          JSONObject e = exams.optJSONObject(i);
          if (e != null && cfg.examId.equals(e.optString("id", ""))) return e;
        }
      }
    }
    return root.optJSONObject("examTarget");
  }

  private static RemoteViews buildExam(Context ctx, Bounds b, Config cfg, JSONObject root, int widgetId, boolean lite) {
    RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.rj_widget_exam);
    Theme t = WidgetRenderer.resolveTheme(ctx, root, cfg);
    float sc = b.textScale;
    float d = b.density;
    float hE = b.hEff();
    applyBackground(ctx, v, b, cfg, t, lite);

    boolean showHeader = hE >= 78f;
    boolean showFooter = hE >= 112f && cfg.showCtaFooter;
    int padH = 14;
    int padV = hE < 96f ? 8 : 12;
    v.setViewPadding(R.id.rjw_content, dp(padH, d), dp(padV, d), dp(padH, d), dp(padV, d));

    JSONObject exam = pickExam(root, cfg);
    String title = WidgetRenderer.str(exam, "title", "");
    String date = WidgetRenderer.str(exam, "date", "");
    boolean has = exam != null && !title.isEmpty();
    Integer calc = WidgetRenderer.daysUntil(date);
    int days = calc != null ? calc : WidgetRenderer.num(exam, "daysRemaining", 0);

    // Header
    if (showHeader) {
      v.setViewVisibility(R.id.rjw_e_header, View.VISIBLE);
      boolean showIdentity = !"none".equalsIgnoreCase(cfg.headerIdentity);
      Bitmap avatar = showIdentity && !lite ? WidgetRenderer.avatarBitmap(ctx, root, cfg, t, 22, d) : null;
      if (avatar != null) {
        v.setImageViewBitmap(R.id.rjw_e_avatar, avatar);
        v.setViewVisibility(R.id.rjw_e_avatar, View.VISIBLE);
      } else {
        v.setViewVisibility(R.id.rjw_e_avatar, View.GONE);
      }
      String label = cfg.headerTitle == null || cfg.headerTitle.trim().isEmpty() ? "EXAM COUNTDOWN" : cfg.headerTitle.trim();
      setText(v, R.id.rjw_e_label, label.toUpperCase(Locale.getDefault()), t.mutedText, 10f * sc);
      if (has && !date.isEmpty()) {
        v.setViewVisibility(R.id.rjw_e_date, View.VISIBLE);
        setText(v, R.id.rjw_e_date, prettyDate(date), t.pillText, 10f * sc);
        WidgetRenderer.setPillBackground(v, R.id.rjw_e_date, t.light, false);
      } else {
        v.setViewVisibility(R.id.rjw_e_date, View.GONE);
      }
    } else {
      v.setViewVisibility(R.id.rjw_e_header, View.GONE);
    }

    // Main row
    setText(v, R.id.rjw_e_title, has ? title : "No exam scheduled", t.titleText, 14f * sc);
    String pace;
    if (!has) pace = "Add an exam in the app";
    else if (days > 0) {
      int perDay = Math.max(1, Math.round(15f / days));
      pace = "\u26A1 Target: " + perDay + (perDay == 1 ? " topic / day" : " topics / day");
    }
    else if (days == 0) pace = "\u26A1 Exam today \u2014 all the best!";
    else pace = "Exam finished";
    if (cfg.showPace || !has) {
      v.setViewVisibility(R.id.rjw_e_pace, View.VISIBLE);
      setText(v, R.id.rjw_e_pace, pace, t.mutedText, 10f * sc);
    } else {
      v.setViewVisibility(R.id.rjw_e_pace, View.GONE);
    }
    String chip;
    if (!has) chip = "\u2014";
    else if ("weeks".equalsIgnoreCase(cfg.countdownStyle) && days >= 7) chip = (days / 7) + "w" + (days % 7 > 0 ? " " + (days % 7) + "d" : "");
    else if (days > 1) chip = days + " Days";
    else if (days == 1) chip = "Tomorrow";
    else if (days == 0) chip = "TODAY!";
    else chip = "Done";
    setText(v, R.id.rjw_e_days, chip, t.ctaText, 13f * sc);
    WidgetRenderer.setPillBackground(v, R.id.rjw_e_days, t.light, true);
    v.setTextColor(R.id.rjw_e_days, t.light ? WidgetRenderer.darkenIfBright(t.ctaText) : t.ctaText);

    if (showFooter) {
      v.setViewVisibility(R.id.rjw_e_footer, View.VISIBLE);
      setText(v, R.id.rjw_e_footer, "Tap to open exam planner \u26A1", t.mutedText, 9f * sc);
    } else {
      v.setViewVisibility(R.id.rjw_e_footer, View.GONE);
    }

    v.setContentDescription(R.id.rjw_root, has ? ("Exam countdown. " + title + ", " + chip) : "Exam countdown. No exam scheduled.");
    if (widgetId > 0) {
      v.setOnClickPendingIntent(R.id.rjw_root, launch(ctx, widgetId * 16, actionFor(cfg.tapAction, "open-exam"), null, null, null));
    }
    return v;
  }

  private static String prettyDate(String yyyyMmDd) {
    try {
      java.text.SimpleDateFormat in = new java.text.SimpleDateFormat("yyyy-MM-dd", Locale.US);
      java.util.Date parsed = in.parse(yyyyMmDd.substring(0, 10));
      if (parsed == null) return yyyyMmDd;
      return new java.text.SimpleDateFormat("d MMM yyyy", Locale.getDefault()).format(parsed);
    } catch (Throwable ignored) {
      return yyyyMmDd;
    }
  }

  // ---- Focus --------------------------------------------------------------------------------

  private static RemoteViews buildFocus(Context ctx, Bounds b, Config cfg, JSONObject root, int widgetId, boolean lite) {
    RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.rj_widget_focus);
    Theme t = WidgetRenderer.resolveTheme(ctx, root, cfg);
    float sc = b.textScale;
    float d = b.density;
    float hE = b.hEff();
    applyBackground(ctx, v, b, cfg, t, lite);

    boolean showHeader = hE >= 104f;
    boolean showStatus = hE >= 84f;
    boolean showButton = hE >= 120f;
    int padV = hE < 104f ? 8 : 11;
    v.setViewPadding(R.id.rjw_content, dp(11, d), dp(padV, d), dp(11, d), dp(padV, d));

    boolean stale = isStaleDay(root);
    boolean active = WidgetRenderer.bool(root, "activeTimer", false);
    int todayMin = stale ? 0 : WidgetRenderer.num(root, "todayMinutes", 0);
    int streak = WidgetRenderer.num(root, "streakDays", 0);
    String timer = WidgetRenderer.str(root, "timerDisplay", "");

    if (showHeader) {
      v.setViewVisibility(R.id.rjw_f_header, View.VISIBLE);
      String label = cfg.headerTitle == null || cfg.headerTitle.trim().isEmpty() ? "\u26A1 FOCUS" : cfg.headerTitle.trim();
      setText(v, R.id.rjw_f_label, label.toUpperCase(Locale.getDefault()), t.mutedText, 10f * sc);
      if (cfg.showStreak) {
        v.setViewVisibility(R.id.rjw_f_streak, View.VISIBLE);
        setText(v, R.id.rjw_f_streak, "\uD83D\uDD25 " + streak + "d", t.streakText, 10f * sc);
      } else {
        v.setViewVisibility(R.id.rjw_f_streak, View.GONE);
      }
    } else {
      v.setViewVisibility(R.id.rjw_f_header, View.GONE);
    }

    String big = (active && !timer.isEmpty()) ? timer : WidgetRenderer.formatDurationShort(todayMin);
    float bigSp = (b.wDp < 120 ? 20f : 24f) * sc;
    setText(v, R.id.rjw_f_timer, big, active ? t.goalStat : t.primaryStat, bigSp);

    if (showStatus) {
      v.setViewVisibility(R.id.rjw_f_status, View.VISIBLE);
      String status = active ? "\u25CF Focus in progress"
          : (cfg.showTotalTime ? "Today \u00B7 total " + WidgetRenderer.formatDurationShort(WidgetRenderer.num(root, "totalMinutes", 0)) : "Studied today");
      setText(v, R.id.rjw_f_status, status, active ? t.goalStat : t.mutedText, 10f * sc);
    } else {
      v.setViewVisibility(R.id.rjw_f_status, View.GONE);
    }

    if (showButton) {
      v.setViewVisibility(R.id.rjw_f_btn_wrap, View.VISIBLE);
      String label = cfg.buttonLabel == null || cfg.buttonLabel.trim().isEmpty()
          ? (active ? "Open timer" : "\u23F1\uFE0F Start Study") : cfg.buttonLabel.trim();
      v.setTextViewText(R.id.rjw_f_btn, label);
      WidgetRenderer.setSp(v, R.id.rjw_f_btn, 11f * sc);
      v.setTextColor(R.id.rjw_f_btn, android.graphics.Color.WHITE);
      int accent = WidgetRenderer.safeColor(cfg.accentColor, android.graphics.Color.parseColor("#E0764F"));
      Bitmap btn = WidgetRenderer.solidRoundBitmap(b.wPx - dp(22, d), dp(30, d), dp(12, d), accent);
      if (btn != null) v.setImageViewBitmap(R.id.rjw_f_btn_bg, btn);
    } else {
      v.setViewVisibility(R.id.rjw_f_btn_wrap, View.GONE);
    }

    v.setContentDescription(R.id.rjw_root, "Focus timer. " + big);
    if (widgetId > 0) {
      v.setOnClickPendingIntent(R.id.rjw_root, launch(ctx, widgetId * 16, actionFor(cfg.tapAction, "timer-open"), null, null, null));
    }
    return v;
  }

  // ---- Safe fallback ------------------------------------------------------------------------

  static RemoteViews buildSafe(Context ctx, String kind, JSONObject root, int widgetId) {
    RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.rj_widget_safe);
    boolean stale = isStaleDay(root);
    int todayMin = stale ? 0 : WidgetRenderer.num(root, "todayMinutes", 0);
    int streak = WidgetRenderer.num(root, "streakDays", 0);
    String l1;
    String l2;
    if (K_EXAM.equals(kind)) {
      JSONObject e = root != null ? root.optJSONObject("examTarget") : null;
      Integer calc = WidgetRenderer.daysUntil(WidgetRenderer.str(e, "date", ""));
      int days = calc != null ? calc : WidgetRenderer.num(e, "daysRemaining", 0);
      l1 = e != null ? (days > 0 ? days + " days left" : (days == 0 ? "Exam today" : "Exam done")) : "No exam yet";
      l2 = WidgetRenderer.str(e, "title", "Add an exam in the app");
    } else if (K_SUBJECT.equals(kind)) {
      List<JSONObject> list = SubjectWidgetProvider.allSubjects(root);
      JSONObject first = list.isEmpty() ? null : list.get(0);
      l1 = first != null ? (first.optInt("percent", 0) + "%") : "Subjects";
      l2 = first != null ? first.optString("name", "Subject") : "Open the app to add subjects";
    } else if (K_FOCUS.equals(kind)) {
      l1 = WidgetRenderer.formatDurationShort(todayMin);
      l2 = "Tap to open the focus timer";
    } else {
      l1 = WidgetRenderer.formatDurationShort(todayMin) + " today";
      l2 = "\uD83D\uDD25 " + streak + " day streak \u00B7 tap to open";
    }
    v.setTextViewText(R.id.rjw_safe_l1, l1);
    v.setTextViewText(R.id.rjw_safe_l2, l2);
    if (widgetId > 0) {
      String action = K_EXAM.equals(kind) ? "open-exam" : (K_FOCUS.equals(kind) ? "timer-open" : "open-stats-today");
      v.setOnClickPendingIntent(R.id.rjw_safe_root, launch(ctx, widgetId * 16, action, null, null, null));
    }
    return v;
  }

  // ------------------------------------------------------------------------------------------
  // Live preview: render the real RemoteViews in-process and hand the pixels to the web UI
  // ------------------------------------------------------------------------------------------

  static void renderPreviewAsync(final Context rawCtx, final String reqJson, final PreviewCallback cb) {
    final Context ctx = rawCtx.getApplicationContext();
    WidgetRenderer.EXEC.execute(new Runnable() {
      @Override public void run() {
        String reqId = "";
        try {
          JSONObject req = new JSONObject(reqJson);
          reqId = req.optString("id", "");
          String kind = req.optString("kind", K_STUDY);
          int wDp = req.optInt("wDp", defaultW(kind));
          int hDp = req.optInt("hDp", defaultH(kind));
          JSONObject root = WidgetRenderer.readData(ctx);
          JSONArray selection = req.optJSONArray("subjectIds");
          if (selection != null) {
            JSONObject patch = new JSONObject();
            patch.put("widgetSubjectIds", selection);
            root = WidgetRenderer.merge(root, patch);
          }
          JSONObject merged = WidgetRenderer.merge(WidgetRenderer.kindConfigJson(root, kind), req.optJSONObject("cfg"));
          Config cfg = WidgetRenderer.parseConfig(merged);
          Bounds b = WidgetRenderer.forSize(ctx, wDp, hDp, cfg);
          RemoteViews rv;
          try {
            rv = build(ctx, kind, b, cfg, root, 0, false);
          } catch (Throwable heavy) {
            rv = build(ctx, kind, b, cfg, root, 0, true);
          }
          snapshotOnMain(ctx, rv, b, reqId, cb);
        } catch (Throwable t) {
          Log.w(TAG, "preview failed", t);
          cb.onResult(reqId, false, null, 0, 0, describe(t));
        }
      }
    });
  }

  private static void snapshotOnMain(final Context ctx, final RemoteViews rv, final Bounds b, final String reqId, final PreviewCallback cb) {
    new Handler(Looper.getMainLooper()).post(new Runnable() {
      @Override public void run() {
        try {
          FrameLayout parent = new FrameLayout(ctx);
          View view = rv.apply(ctx, parent);
          int w = b.wPx;
          int h = b.hPx;
          view.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY));
          view.layout(0, 0, w, h);
          Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
          view.draw(new Canvas(bmp));
          ByteArrayOutputStream bos = new ByteArrayOutputStream();
          bmp.compress(Bitmap.CompressFormat.PNG, 100, bos);
          String data = "data:image/png;base64," + Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP);
          cb.onResult(reqId, true, data, w, h, "");
        } catch (Throwable t) {
          Log.w(TAG, "preview snapshot failed", t);
          cb.onResult(reqId, false, null, 0, 0, describe(t));
        }
      }
    });
  }

  // ------------------------------------------------------------------------------------------
  // Status for "Widget health"
  // ------------------------------------------------------------------------------------------

  static String statusJson(Context ctx) {
    JSONObject out = new JSONObject();
    try {
      AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
      JSONObject diag = WidgetRenderer.readDiag(ctx);
      JSONObject root = WidgetRenderer.readData(ctx);
      JSONArray list = new JSONArray();
      for (String kind : kinds()) {
        int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, providerClass(kind)));
        Config cfg = WidgetRenderer.readConfig(root, kind);
        for (int id : ids) {
          JSONObject w = new JSONObject();
          Bounds b = WidgetRenderer.measure(ctx, mgr, id, defaultW(kind), defaultH(kind), cfg);
          w.put("id", id);
          w.put("kind", kind);
          w.put("wDp", b.wDp);
          w.put("hDp", b.hDp);
          JSONObject e = diag.optJSONObject(String.valueOf(id));
          if (e != null) {
            w.put("ok", e.optBoolean("ok", true));
            w.put("ts", e.optLong("ts", 0));
            w.put("mode", e.optString("mode", ""));
            w.put("err", e.optString("err", ""));
          }
          list.put(w);
        }
      }
      out.put("sdk", Build.VERSION.SDK_INT);
      out.put("widgets", list);
      out.put("hasData", root != null);
    } catch (Throwable t) {
      try { out.put("error", describe(t)); } catch (Throwable ignored) {}
    }
    return out.toString();
  }
}
