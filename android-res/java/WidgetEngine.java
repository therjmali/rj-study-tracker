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

  // ---- shared helpers -----------------------------------------------------------------------

  private static float logoFactor(Config cfg) {
    if ("small".equalsIgnoreCase(cfg.logoSize)) return 0.82f;
    if ("large".equalsIgnoreCase(cfg.logoSize)) return 1.18f;
    return 1f;
  }

  /** Launchers round widget sizes; plan against a slightly smaller box so nothing is ever clipped at the edge. */
  private static final float SAFE_DP = 3f;

  private static boolean growable(Config cfg) {
    // Auto-grow into spare room only while the student has not picked a custom text size.
    return cfg.fontScale == 100 && "standard".equalsIgnoreCase(cfg.size);
  }

  // ---- Study (main) -------------------------------------------------------------------------
  //
  // Priority when space is tight (richest -> leanest):
  //   tier 0  header + labels + values + bar + footer
  //   tier 1  header + labels + values + bar
  //   tier 2  header + values + bar
  //   tier 3  values + bar
  // The progress bar is part of every tier. Text first shrinks (down to a floor), then loses optional parts, and
  // words are swapped for shorter ones ("0 / 3 Topics" -> "0 / 3") instead of being cut with "...".

  private static final class StudyPlan {
    int tier;
    float s;
    int padH, padV;
    boolean header, avatar, streak;
    int avatarDp;
    String title;
    boolean labels;
    String labelToday, labelGoal, goal;
    boolean bar;
    int barDp;
    boolean footer, cta;
    String footerLeft;
    float spTitle, spStreak, spLabel, spTime, spGoal, spFoot;
  }

  private static StudyPlan tryStudy(WidgetFit f, Bounds b, Config cfg, int tier, float s, float hb, boolean wantAvatar, String timeText,
                                    String goalFull, String goalShort, String streakText, String[] titles, String[] footerLefts) {
    StudyPlan p = new StudyPlan();
    p.tier = tier;
    p.s = s;
    p.padH = b.wDp < 200 ? 10 : 14;
    p.padV = tier >= 3 ? 5 : (tier == 2 ? 6 : (b.hDp < 140 ? 8 : 12));
    float availW = b.wPx - 2f * f.dp(p.padH) - f.dp(SAFE_DP);
    float availH = b.hPx - 2f * f.dp(p.padV) - f.dp(SAFE_DP);

    p.spTitle = WidgetFit.sz(11f, s, 9f);
    p.spStreak = WidgetFit.sz(11f, s, 9f);
    p.spLabel = WidgetFit.sz(9f, s, 8f);
    p.spTime = WidgetFit.sz(tier >= 2 ? 19f : 21f, s, 14f) * hb;
    p.spGoal = WidgetFit.sz(14.5f, s, 11f) * (1f + (hb - 1f) * 0.7f);
    p.spFoot = WidgetFit.sz(9f, s, 8f);

    // values row: "1h 23m" ... "2 / 3 Topics" (right column keeps its natural width)
    float timeW = f.width(timeText, p.spTime, true, 0f);
    p.goal = f.first(new String[] {goalFull, goalShort}, p.spGoal, true, 0f, availW - timeW - f.dp(8));
    if (p.goal == null) return null;
    float statsH = Math.max(f.lineHeight(p.spTime, true), f.lineHeight(p.spGoal, true)) + f.dp(1);

    if (tier <= 1) {
      String[][] pairs = {{"TODAY'S STUDY", "DAILY GOAL"}, {"TODAY", "DAILY GOAL"}, {"TODAY", "GOAL"}};
      boolean ok = false;
      for (String[] pr : pairs) {
        if (f.width(pr[0], p.spLabel, true, 0.05f) + f.dp(8) + f.width(pr[1], p.spLabel, true, 0.05f) <= availW) {
          p.labels = true;
          p.labelToday = pr[0];
          p.labelGoal = pr[1];
          ok = true;
          break;
        }
      }
      if (!ok) return null;
      statsH += f.lineHeight(p.spLabel, true);
    }

    float headerH = 0f;
    if (tier <= 2) {
      boolean avatar = wantAvatar;
      p.avatarDp = WidgetRenderer.clamp(Math.round(24f * s), 18, 32);
      boolean streak = cfg.showStreak;
      float streakW = streak ? f.width(streakText, p.spStreak, true, 0f) + f.dp(16) : 0f;
      float avatarW = avatar ? f.dp(p.avatarDp) + f.dp(8) : 0f;
      if (avatarW + streakW > availW) { avatar = false; avatarW = 0f; }
      if (streakW > availW) { streak = false; streakW = 0f; }
      p.title = f.first(titles, p.spTitle, true, 0.06f, availW - avatarW - streakW - f.dp(6));
      if (avatar) headerH = Math.max(headerH, f.dp(p.avatarDp));
      if (streak) headerH = Math.max(headerH, f.lineHeight(p.spStreak, true) + f.dp(6));
      if (p.title != null) headerH = Math.max(headerH, f.lineHeight(p.spTitle, true));
      p.header = headerH > 0f;
      p.avatar = avatar && p.header;
      p.streak = streak && p.header;
    }

    p.bar = cfg.showProgressBar;
    p.barDp = WidgetRenderer.clamp(Math.round(6f * Math.max(1f, Math.min(1.3f, s))), 6, 8);
    float barH = p.bar ? f.dp(p.barDp) : 0f;

    float footerH = 0f;
    if (tier == 0) {
      float ctaW = cfg.showCtaFooter ? f.width("Tap to open \u26A1", p.spFoot, true, 0f) + f.dp(8) : 0f;
      p.footerLeft = f.first(footerLefts, p.spFoot, true, 0f, availW - ctaW);
      p.cta = p.footerLeft != null && cfg.showCtaFooter;
      if (p.footerLeft == null) {
        p.footerLeft = f.first(footerLefts, p.spFoot, true, 0f, availW);
        p.cta = false;
      }
      if (p.footerLeft == null) return null;
      p.footer = true;
      footerH = f.dp(5) + f.lineHeight(p.spFoot, true);
    }

    float need = (p.header ? headerH + f.dp(4) : 0f) + statsH + f.dp(3) + barH + footerH;
    return need <= availH ? p : null;
  }

  private static StudyPlan planStudy(WidgetFit f, Bounds b, Config cfg, boolean wantAvatar, String timeText, String goalFull,
                                     String goalShort, String streakText, String[] titles, String[] footerLefts) {
    float base = b.textScale;
    float top = growable(cfg) ? 1.2f : 1.0f;
    float[] floors = {0.88f, 0.82f, 0.76f, 0.70f};
    float[] boosts = growable(cfg) ? new float[] {1.4f, 1.25f, 1.12f, 1.0f} : new float[] {1.0f};
    for (int tier = 0; tier <= 3; tier++) {
      for (float rel = top; rel >= floors[tier] - 0.001f; rel -= 0.03f) {
        // spare height goes into a bigger headline number (time / goal) rather than into empty gaps
        for (float hb : boosts) {
          StudyPlan p = tryStudy(f, b, cfg, tier, base * rel, hb, wantAvatar, timeText, goalFull, goalShort, streakText, titles, footerLefts);
          if (p != null) return p;
        }
      }
    }
    // Absurdly small widget: essentials only, smallest readable text.
    StudyPlan p = new StudyPlan();
    p.tier = 3;
    p.s = base * 0.7f;
    p.padH = 8;
    p.padV = 4;
    p.spTime = 14f;
    p.spGoal = 11f;
    p.goal = goalShort;
    p.bar = cfg.showProgressBar;
    p.barDp = 5;
    return p;
  }

  private static RemoteViews buildStudy(Context ctx, Bounds b, Config cfg, JSONObject root, int widgetId, boolean lite) {
    RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.rj_widget_study);
    Theme t = WidgetRenderer.resolveTheme(ctx, root, cfg);
    float d = b.density;
    WidgetFit f = new WidgetFit(ctx);
    applyBackground(ctx, v, b, cfg, t, lite);

    boolean stale = isStaleDay(root);
    int todayMin = stale ? 0 : WidgetRenderer.num(root, "todayMinutes", 0);
    int totalMin = WidgetRenderer.num(root, "totalMinutes", 0);
    int todayTopics = stale ? 0 : WidgetRenderer.num(root, "todayTopics", 0);
    int target = Math.max(1, WidgetRenderer.num(root, "targetTopics", 5));
    int streak = WidgetRenderer.num(root, "streakDays", 0);
    int syllabus = WidgetRenderer.clamp(WidgetRenderer.num(root, "syllabusPercent", 0), 0, 100);

    String timeText = WidgetRenderer.formatDurationShort(todayMin);
    String goalFull = todayTopics + " / " + target + " Topics";
    String goalShort = todayTopics + " / " + target;
    String streakText = "\uD83D\uDD25 " + streak + "d";
    String title = cfg.headerTitle == null || cfg.headerTitle.trim().isEmpty() ? "RJ TRACKER PRO" : cfg.headerTitle.trim();
    String[] titles = WidgetFit.titleVariants(title.toUpperCase(Locale.getDefault()));
    String tot = WidgetRenderer.formatDurationShort(totalMin);
    String[] footerLefts = cfg.showTotalTime
        ? new String[] {"\u23F1 Total " + tot + " \u00B7 " + syllabus + "% Syllabus", "\u23F1 " + tot + " \u00B7 " + syllabus + "% Syllabus",
            "\u23F1 " + tot + " \u00B7 " + syllabus + "%", syllabus + "% Syllabus", syllabus + "%"}
        : new String[] {syllabus + "% Syllabus complete", syllabus + "% Syllabus", syllabus + "%"};
    boolean wantAvatar = !lite && !"none".equalsIgnoreCase(cfg.headerIdentity);

    StudyPlan p = planStudy(f, b, cfg, wantAvatar, timeText, goalFull, goalShort, streakText, titles, footerLefts);
    v.setViewPadding(R.id.rjw_content, dp(p.padH, d), dp(p.padV, d), dp(p.padH, d), dp(p.padV, d));

    // Header
    v.setViewVisibility(R.id.rjw_s_header, p.header ? View.VISIBLE : View.GONE);
    if (p.header) {
      Bitmap avatar = p.avatar ? WidgetRenderer.avatarBitmap(ctx, root, cfg, t, p.avatarDp, d) : null;
      if (avatar != null) {
        v.setImageViewBitmap(R.id.rjw_s_avatar, avatar);
        v.setViewVisibility(R.id.rjw_s_avatar, View.VISIBLE);
      } else {
        v.setViewVisibility(R.id.rjw_s_avatar, View.GONE);
      }
      if (p.title != null) {
        v.setViewVisibility(R.id.rjw_s_title, View.VISIBLE);
        setText(v, R.id.rjw_s_title, p.title, t.titleText, p.spTitle);
      } else {
        v.setViewVisibility(R.id.rjw_s_title, View.GONE);
      }
      if (p.streak) {
        v.setViewVisibility(R.id.rjw_s_streak, View.VISIBLE);
        setText(v, R.id.rjw_s_streak, streakText, t.streakText, p.spStreak);
        WidgetRenderer.setPillBackground(v, R.id.rjw_s_streak, t.light, false);
      } else {
        v.setViewVisibility(R.id.rjw_s_streak, View.GONE);
      }
    }

    // Values (+ optional labels)
    v.setViewVisibility(R.id.rjw_s_labels, p.labels ? View.VISIBLE : View.GONE);
    if (p.labels) {
      setText(v, R.id.rjw_s_label_today, p.labelToday, t.mutedText, p.spLabel);
      setText(v, R.id.rjw_s_label_goal, p.labelGoal, t.mutedText, p.spLabel);
    }
    setText(v, R.id.rjw_s_time, timeText, t.primaryStat, p.spTime);
    setText(v, R.id.rjw_s_goal, p.goal, t.goalStat, p.spGoal);

    // Progress bar (always kept) + footer
    int barW = b.wPx - dp(p.padH * 2, d);
    if (p.bar) {
      int pct = WidgetRenderer.clamp(Math.round(100f * todayTopics / target), 0, 100);
      Bitmap bar = WidgetRenderer.progressBitmap(barW, dp(p.barDp, d), pct, t.progressTrack, t.progressStart, t.progressEnd);
      if (bar != null) v.setImageViewBitmap(R.id.rjw_s_bar, bar);
      v.setViewVisibility(R.id.rjw_s_bar, View.VISIBLE);
    } else {
      v.setViewVisibility(R.id.rjw_s_bar, View.GONE);
    }
    if (p.footer) {
      v.setViewVisibility(R.id.rjw_s_footer, View.VISIBLE);
      setText(v, R.id.rjw_s_syllabus, p.footerLeft, t.mutedText, p.spFoot);
      if (p.cta) {
        v.setViewVisibility(R.id.rjw_s_cta, View.VISIBLE);
        setText(v, R.id.rjw_s_cta, "Tap to open \u26A1", t.ctaText, p.spFoot);
      } else {
        v.setViewVisibility(R.id.rjw_s_cta, View.GONE);
      }
    } else {
      v.setViewVisibility(R.id.rjw_s_footer, View.GONE);
    }
    v.setViewVisibility(R.id.rjw_s_bottom, (p.bar || p.footer) ? View.VISIBLE : View.GONE);

    v.setContentDescription(R.id.rjw_root, "RJ Tracker Pro. Today's study " + timeText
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
  private static final int[] META2 = {R.id.rjw_j_meta2_1, R.id.rjw_j_meta2_2, R.id.rjw_j_meta2_3, R.id.rjw_j_meta2_4, R.id.rjw_j_meta2_5};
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

  /** How a subject row is composed. Richer styles use spare room (bigger logo/text, 2nd info line); compact ones save it. */
  private static final class RowStyle {
    final float logo, nameSp, pctSp, metaSp, barDp, padV, padH, growMax, floorRel;
    final boolean meta1, meta2;

    RowStyle(float logo, float nameSp, float pctSp, float metaSp, float barDp, float padV, float padH, boolean meta1, boolean meta2,
             float growMax, float floorRel) {
      this.logo = logo; this.nameSp = nameSp; this.pctSp = pctSp; this.metaSp = metaSp; this.barDp = barDp;
      this.padV = padV; this.padH = padH; this.meta1 = meta1; this.meta2 = meta2; this.growMax = growMax; this.floorRel = floorRel;
    }
  }

  private static final RowStyle HERO = new RowStyle(56, 16, 16, 11, 6, 8, 10, true, true, 1.45f, 0.95f);
  private static final RowStyle RICH = new RowStyle(44, 13, 13, 10, 5, 6, 8, true, true, 1.3f, 0.92f);
  private static final RowStyle STD = new RowStyle(36, 12, 12, 9, 4, 5, 7, true, false, 1.2f, 0.88f);
  private static final RowStyle COMPACT = new RowStyle(30, 12, 12, 9, 4, 4, 6, false, false, 1.15f, 0.85f);
  private static final RowStyle MICRO = new RowStyle(0, 11, 11, 9, 3, 3, 6, false, false, 1.0f, 0.8f);
  private static final RowStyle[] STYLES = {HERO, RICH, STD, COMPACT};

  private static final class RowTexts {
    String name, pct, meta1, meta2;
    int meta2Lines = 1;
    int nameLines = 1;
    float h;
  }

  private static RowTexts rowTexts(WidgetFit f, Config cfg, JSONObject sj, RowStyle st, float s, float colW, boolean logos, float logoPx, boolean inlinePct) {
    RowTexts r = new RowTexts();
    float nameSp = WidgetFit.sz(st.nameSp, s, 10f);
    float metaSp = WidgetFit.sz(st.metaSp, s, 8f);
    int pct = WidgetRenderer.clamp(sj.optInt("percent", 0), 0, 100);
    int done = sj.optInt("completedTopics", 0);
    int total = sj.optInt("totalTopics", 0);
    int mins = sj.optInt("totalMinutes", 0);
    r.name = sj.optString("name", "Subject");
    String pctStr = pct + "%";
    r.pct = inlinePct ? null : pctStr; // narrow widgets: the percentage moves into the info line so the name keeps the width
    String s1 = total > 0 ? (inlinePct ? pctStr + " \u00B7 " + done + "/" + total : done + "/" + total) : pctStr;
    String s2 = (cfg.showSubjectTime && mins > 0) ? "\u23F1 " + WidgetRenderer.formatDurationShort(mins) : "";
    String s3 = "";
    if (cfg.showLastActivity) {
      String lastTopic = sj.optString("lastTopicName", "");
      String lastKind = sj.optString("lastKind", "");
      String unit = sj.optString("activeUnitName", "");
      if (!lastTopic.isEmpty()) {
        String sym = "completed".equals(lastKind) ? "\u2713" : ("revised".equals(lastKind) ? "\u21BB" : "\u25B6");
        s3 = sym + " " + lastTopic;
      } else if (!unit.isEmpty()) {
        s3 = unit;
      }
    }
    float nameRoom = inlinePct ? colW : colW - f.width("100%", WidgetFit.sz(st.pctSp, s, 10f), true, 0f) - f.dp(6);
    if (st == HERO || st == RICH) r.nameLines = f.lines(r.name, nameSp, true, nameRoom, 2);
    float colH = f.lineHeight(nameSp, true) * r.nameLines;
    if (st.meta1) {
      float metaH = f.lineHeight(metaSp, false);
      if (st.meta2) {
        r.meta1 = f.first(new String[] {WidgetFit.join(" \u00B7 ", s1, s2), s1}, metaSp, false, 0f, colW);
        if (r.meta1 == null) r.meta1 = s1;
        if (!s3.isEmpty()) {
          r.meta2 = s3;
          r.meta2Lines = st == HERO ? f.lines(s3, metaSp, false, colW, 2) : 1;
        }
      } else {
        String full = WidgetFit.join(" \u00B7 ", s1, s2, s3);
        String two = WidgetFit.join(" \u00B7 ", s1, s2);
        String m = f.first(new String[] {full, two, s1}, metaSp, false, 0f, colW);
        if (m == null) m = s1;
        if (!s3.isEmpty() && !m.equals(full)) {
          // a recognisable piece of the last topic beats none, when there is room for it
          String head = two + " \u00B7 ";
          float room = colW - f.width(head, metaSp, false, 0f);
          if (room >= f.dp(70)) m = head + f.truncate(s3, metaSp, false, room);
        }
        r.meta1 = m;
      }
      colH += f.dp(1) + metaH + (r.meta2 != null ? metaH * r.meta2Lines : 0f);
    }
    if (cfg.showProgressBar) colH += f.dp(3) + f.dp(barDpFor(st, s));
    r.h = 2f * f.dp(st.padV) + Math.max(logos ? logoPx : 0f, colH);
    return r;
  }

  private static float barDpFor(RowStyle st, float s) {
    return st.barDp * Math.max(1f, Math.min(1.3f, s));
  }

  private static final class SubjectPlan {
    RowStyle st;
    float s, logoDp, spHeader, spMore, colW, spare;
    int n, padH, padV;
    boolean header, more, logos;
    String title, summary, moreText;
    RowTexts[] rows;
  }

  private static SubjectPlan trySubject(WidgetFit f, Bounds b, Config cfg, List<JSONObject> list, int n, boolean header, RowStyle st,
                                        float s, String[] titleVars, String[] summaryVars, boolean strict) {
    SubjectPlan p = new SubjectPlan();
    p.st = st;
    p.s = s;
    p.n = n;
    p.header = header;
    p.padH = b.wDp < 200 ? 9 : 12;
    p.padV = header ? (b.hDp < 120 ? 7 : 9) : (b.hDp < 100 ? 4 : 6);
    float availW = b.wPx - 2f * f.dp(p.padH) - f.dp(SAFE_DP);
    float availH = b.hPx - 2f * f.dp(p.padV) - f.dp(SAFE_DP);
    p.logos = cfg.showLogos && st.logo > 0f;
    p.logoDp = p.logos ? st.logo * logoFactor(cfg) * Math.min(1.45f, s) : 0f;
    if (p.logos) p.logoDp = Math.min(p.logoDp, (availW / f.density) * (availW / f.density < 200f ? 0.24f : 0.27f));
    float logoPx = f.dp(p.logoDp);
    p.colW = availW - 2f * f.dp(st.padH) - (p.logos ? logoPx + f.dp(8) : 0f);
    if (p.colW < f.dp(64)) return null;

    float used = 0f;
    p.rows = new RowTexts[n];
    float pctW = f.width("100%", WidgetFit.sz(st.pctSp, s, 10f), true, 0f);
    float nameSp = WidgetFit.sz(st.nameSp, s, 10f);
    for (int i = 0; i < n; i++) {
      // the name needs room to be recognisable (about 8 characters) before this row style is acceptable
      float nameRoom = p.colW - pctW - f.dp(6);
      boolean wraps = st == HERO || st == RICH; // these styles can use a second line for the name
      float needRoom = wraps ? f.dp(70) : Math.min(f.width(list.get(i).optString("name", ""), nameSp, true, 0f), f.dp(78));
      boolean inline = false;
      if (nameRoom < needRoom) {
        if (!st.meta1 || p.colW < needRoom) return null; // no info line to carry the percentage, or still too narrow
        inline = true;
      }
      if (strict) {
        // strict pass: the whole name must be visible (two lines for the rich styles)
        float room = inline ? p.colW : nameRoom;
        float nameW = f.width(list.get(i).optString("name", ""), nameSp, true, 0f);
        if (nameW > (wraps ? 1.88f : 1f) * room) return null;
      }
      p.rows[i] = rowTexts(f, cfg, list.get(i), st, s, p.colW, p.logos, logoPx, inline);
      used += p.rows[i].h + f.dp(3);
    }

    if (header) {
      p.spHeader = WidgetFit.sz(10f, s, 8.5f);
      String pill = null;
      String title = null;
      for (String pv : summaryVars) {
        float pw = f.width(pv, p.spHeader, true, 0f) + f.dp(16);
        if (pw > availW) continue;
        String tv = f.first(titleVars, p.spHeader, true, 0.08f, availW - pw - f.dp(6));
        if (tv != null) { pill = pv; title = tv; break; }
      }
      if (pill == null) {
        for (String pv : summaryVars) {
          if (f.width(pv, p.spHeader, true, 0f) + f.dp(16) <= availW) { pill = pv; break; }
        }
      }
      if (pill == null) title = f.first(titleVars, p.spHeader, true, 0.08f, availW);
      if (pill == null && title == null) return null;
      p.title = title;
      p.summary = pill;
      used += f.lineHeight(p.spHeader, true) + (pill != null ? f.dp(6) : 0f) + f.dp(3);
    }

    int hidden = list.size() - n;
    if (hidden > 0) {
      p.spMore = WidgetFit.sz(9f, s, 8f);
      String mt = f.first(new String[] {"+" + hidden + " more \u00B7 resize taller to show", "+" + hidden + " more"}, p.spMore, false, 0f, availW);
      float moreH = f.lineHeight(p.spMore, false) + f.dp(2);
      if (mt != null && used + moreH <= availH) {
        p.more = true;
        p.moreText = mt;
        used += moreH;
      }
    }
    if (used > availH) return null;
    p.spare = availH - used;
    return p;
  }

  private static SubjectPlan planSubject(WidgetFit f, Bounds b, Config cfg, List<JSONObject> list, String[] titleVars, String[] summaryVars) {
    int cap = cfg.maxRows > 0 ? Math.min(cfg.maxRows, SubjectWidgetProvider.MAX_ROWS) : SubjectWidgetProvider.MAX_ROWS;
    int want = Math.min(list.size(), cap);
    float base = b.textScale;
    // More subjects on screen beats a header; richer rows beat compact ones whenever there is room.
    for (int n = want; n >= 1; n--) {
      // 0: names fully visible + header, 1: names fully visible, 2: header, 3: anything that fits
      for (int pass = 0; pass < 4; pass++) {
        boolean strict = pass < 2;
        boolean header = (pass % 2) == 0;
        for (RowStyle st : STYLES) {
          float top = growable(cfg) ? st.growMax : 1.0f;
          for (float rel = top; rel >= st.floorRel - 0.001f; rel -= 0.04f) {
            SubjectPlan p = trySubject(f, b, cfg, list, n, header, st, base * rel, titleVars, summaryVars, strict);
            if (p != null) return p;
          }
        }
      }
    }
    // Tiny widget: one name + bar line, no header, smallest text.
    SubjectPlan p = trySubject(f, b, cfg, list, 1, false, MICRO, base * 0.8f, titleVars, summaryVars, false);
    if (p == null) {
      p = new SubjectPlan();
      p.st = MICRO;
      p.s = base * 0.8f;
      p.n = 1;
      p.padH = 6;
      p.padV = 3;
      p.colW = b.wPx - 2f * f.dp(12);
      p.rows = new RowTexts[] {rowTexts(f, cfg, list.get(0), MICRO, p.s, p.colW, false, 0f, false)};
    }
    return p;
  }

  private static RemoteViews buildSubject(Context ctx, Bounds b, Config cfg, JSONObject root, int widgetId, boolean lite) {
    RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.rj_widget_subject);
    Theme t = WidgetRenderer.resolveTheme(ctx, root, cfg);
    float d = b.density;
    WidgetFit f = new WidgetFit(ctx);
    applyBackground(ctx, v, b, cfg, t, lite);

    List<JSONObject> list = chosenSubjects(ctx, root, widgetId, cfg);
    boolean empty = list.isEmpty();
    v.setViewVisibility(R.id.rjw_j_empty, empty ? View.VISIBLE : View.GONE);
    for (int i = 0; i < SubjectWidgetProvider.MAX_ROWS; i++) v.setViewVisibility(ROW[i], View.GONE);
    v.setViewVisibility(R.id.rjw_j_header, View.GONE);
    v.setViewVisibility(R.id.rjw_j_more, View.GONE);
    if (empty) {
      v.setViewPadding(R.id.rjw_content, dp(12, d), dp(10, d), dp(12, d), dp(10, d));
      setText(v, R.id.rjw_j_empty, "No subjects yet \u2014 open the app to add some", t.mutedText, 11f * b.textScale);
      v.setContentDescription(R.id.rjw_root, "Subject mastery. No subjects yet.");
      if (widgetId > 0) v.setOnClickPendingIntent(R.id.rjw_root, launch(ctx, widgetId * 16, actionFor(cfg.tapAction, "open-stats-today"), null, null, null));
      return v;
    }

    int sum = 0;
    for (JSONObject s : list) sum += s.optInt("percent", 0);
    int avg = Math.round(sum / (float) list.size());
    String tot = WidgetRenderer.formatDurationShort(WidgetRenderer.num(root, "totalMinutes", 0));
    String[] summaryVars = cfg.showTotalTime
        ? new String[] {"\u23F1 " + tot + " \u00B7 " + avg + "% avg", "\u23F1 " + tot, avg + "% avg"}
        : new String[] {avg + "% avg"};
    String title = cfg.headerTitle == null || cfg.headerTitle.trim().isEmpty() ? "SUBJECT MASTERY" : cfg.headerTitle.trim();
    String[] titleVars = WidgetFit.titleVariants(title.toUpperCase(Locale.getDefault()));
    if (titleVars.length == 1 && "SUBJECT MASTERY".equals(titleVars[0])) titleVars = new String[] {"SUBJECT MASTERY", "SUBJECTS"};

    SubjectPlan p = planSubject(f, b, cfg, list, titleVars, summaryVars);
    v.setViewPadding(R.id.rjw_content, dp(p.padH, d), dp(p.padV, d), dp(p.padH, d), dp(p.padV, d));

    if (p.header) {
      v.setViewVisibility(R.id.rjw_j_header, View.VISIBLE);
      if (p.title != null) {
        v.setViewVisibility(R.id.rjw_j_title, View.VISIBLE);
        setText(v, R.id.rjw_j_title, p.title, t.mutedText, p.spHeader);
      } else {
        v.setViewVisibility(R.id.rjw_j_title, View.GONE);
      }
      if (p.summary != null) {
        v.setViewVisibility(R.id.rjw_j_summary, View.VISIBLE);
        setText(v, R.id.rjw_j_summary, p.summary, t.goalStat, p.spHeader);
        WidgetRenderer.setPillBackground(v, R.id.rjw_j_summary, t.light, false);
      } else {
        v.setViewVisibility(R.id.rjw_j_summary, View.GONE);
      }
    }

    RowStyle st = p.st;
    float logoPx = f.dp(p.logoDp);
    for (int i = 0; i < p.n; i++) {
      JSONObject s = list.get(i);
      RowTexts rt = p.rows[i];
      v.setViewVisibility(ROW[i], View.VISIBLE);
      WidgetRenderer.setRowBackground(v, ROW[i], t.light);
      // spare height becomes comfortable card padding instead of an empty band around the list
      float extra = Math.min(p.spare / p.n, rt.h * 0.5f);
      int padTop = Math.round(dp(st.padV, d) + Math.max(0f, extra) / 2f);
      v.setViewPadding(ROW[i], dp(st.padH, d), padTop, dp(st.padH, d), padTop);

      String id = s.optString("id", "");
      int pct = WidgetRenderer.clamp(s.optInt("percent", 0), 0, 100);
      String icon = s.optString("icon", "");
      int color = WidgetRenderer.parseSubjectColor(s.optString("color", ""), t.light);

      boolean[] usedImage = new boolean[] {false};
      Bitmap logo = p.logos ? WidgetRenderer.subjectLogoBitmap(ctx, cfg, s, t, p.logoDp, d, lite, usedImage) : null;
      if (logo != null) {
        v.setImageViewBitmap(LOGO[i], logo);
        v.setViewVisibility(LOGO[i], View.VISIBLE);
      } else {
        v.setViewVisibility(LOGO[i], View.GONE);
      }

      String name = rt.name;
      if (logo != null && !usedImage[0]) name = WidgetRenderer.stripLeadingDuplicateIcon(name, icon);
      setText(v, NAME[i], name, t.titleText, WidgetFit.sz(st.nameSp, p.s, 10f));
      v.setInt(NAME[i], "setMaxLines", Math.max(1, rt.nameLines));
      if (rt.pct != null) {
        v.setViewVisibility(PCT[i], View.VISIBLE);
        setText(v, PCT[i], rt.pct, t.goalStat, WidgetFit.sz(st.pctSp, p.s, 10f));
      } else {
        v.setViewVisibility(PCT[i], View.GONE);
      }

      float metaSp = WidgetFit.sz(st.metaSp, p.s, 8f);
      if (rt.meta1 != null) {
        v.setViewVisibility(META[i], View.VISIBLE);
        setText(v, META[i], rt.meta1, t.mutedText, metaSp);
      } else {
        v.setViewVisibility(META[i], View.GONE);
      }
      if (rt.meta2 != null) {
        v.setViewVisibility(META2[i], View.VISIBLE);
        setText(v, META2[i], rt.meta2, t.mutedText, metaSp);
        v.setInt(META2[i], "setMaxLines", rt.meta2Lines);
      } else {
        v.setViewVisibility(META2[i], View.GONE);
      }

      if (cfg.showProgressBar) {
        int barBase = t.light ? color : WidgetRenderer.safeColor(s.optString("color", ""), color);
        Bitmap bar = WidgetRenderer.progressBitmap(Math.round(p.colW), dp(barDpFor(st, p.s), d), pct, t.progressTrack, barBase, mixWithWhite(barBase, 0.28f));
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

    if (p.more) {
      v.setViewVisibility(R.id.rjw_j_more, View.VISIBLE);
      setText(v, R.id.rjw_j_more, p.moreText, t.mutedText, p.spMore);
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

  private static final class ExamPlan {
    int tier;
    float s;
    int padH, padV, avatarDp;
    boolean header, avatar, footer, pace;
    String label, date, chip, paceText, footerText;
    int titleLines = 1;
    float spLabel, spDate, spTitle, spPace, spChip, spFoot;
  }

  private static ExamPlan tryExam(WidgetFit f, Bounds b, Config cfg, int tier, float s, boolean wantAvatar, String title, boolean has,
                                  String[] labels, String[] dates, String[] chips, String[] paces, String[] foots, boolean wantPace) {
    ExamPlan p = new ExamPlan();
    p.tier = tier;
    p.s = s;
    p.padH = b.wDp < 200 ? 10 : 14;
    p.padV = tier >= 2 ? 8 : (b.hDp < 110 ? 9 : 12);
    float availW = b.wPx - 2f * f.dp(p.padH) - f.dp(SAFE_DP);
    float availH = b.hPx - 2f * f.dp(p.padV) - f.dp(SAFE_DP);
    p.spLabel = WidgetFit.sz(10f, s, 8f);
    p.spDate = WidgetFit.sz(10f, s, 8f);
    p.spTitle = WidgetFit.sz(14f, s, 11f);
    p.spPace = WidgetFit.sz(10f, s, 8f);
    p.spChip = WidgetFit.sz(13f, s, 10f);
    p.spFoot = WidgetFit.sz(9f, s, 8f);

    p.chip = f.first(chips, p.spChip, true, 0f, availW * 0.46f - f.dp(20));
    if (p.chip == null) return null;
    float chipW = f.width(p.chip, p.spChip, true, 0f) + f.dp(20);
    float chipH = f.lineHeight(p.spChip, true) + f.dp(10);
    float titleW = availW - chipW - f.dp(8);
    if (titleW < f.dp(70)) return null;
    p.titleLines = f.lines(title, p.spTitle, true, titleW, 2);
    float titleH = p.titleLines * f.lineHeight(p.spTitle, true);
    p.paceText = wantPace ? f.first(paces, p.spPace, false, 0f, titleW) : null;
    p.pace = p.paceText != null;
    float mainH = Math.max(chipH, titleH + (p.pace ? f.lineHeight(p.spPace, false) + f.dp(3) : 0f));

    float headerH = 0f;
    if (tier <= 1 && has) {
      boolean avatar = wantAvatar;
      p.avatarDp = WidgetRenderer.clamp(Math.round(22f * s), 16, 28);
      p.date = f.first(dates, p.spDate, true, 0f, availW * 0.5f - f.dp(16));
      float dateW = p.date != null ? f.width(p.date, p.spDate, true, 0f) + f.dp(16) : 0f;
      float avatarW = avatar ? f.dp(p.avatarDp) + f.dp(8) : 0f;
      if (avatarW + dateW > availW) { avatar = false; avatarW = 0f; }
      p.label = f.first(labels, p.spLabel, true, 0.06f, availW - avatarW - dateW - f.dp(6));
      if (avatar) headerH = Math.max(headerH, f.dp(p.avatarDp));
      if (p.date != null) headerH = Math.max(headerH, f.lineHeight(p.spDate, true) + f.dp(6));
      if (p.label != null) headerH = Math.max(headerH, f.lineHeight(p.spLabel, true));
      p.header = headerH > 0f;
      p.avatar = avatar && p.header;
    }

    float footerH = 0f;
    if (tier == 0 && cfg.showCtaFooter) {
      p.footerText = f.first(foots, p.spFoot, true, 0f, availW);
      if (p.footerText != null) {
        p.footer = true;
        footerH = f.dp(4) + f.lineHeight(p.spFoot, true);
      }
    }
    float need = (p.header ? headerH + f.dp(4) : 0f) + mainH + footerH;
    return need <= availH ? p : null;
  }

  private static RemoteViews buildExam(Context ctx, Bounds b, Config cfg, JSONObject root, int widgetId, boolean lite) {
    RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.rj_widget_exam);
    Theme t = WidgetRenderer.resolveTheme(ctx, root, cfg);
    float d = b.density;
    WidgetFit f = new WidgetFit(ctx);
    applyBackground(ctx, v, b, cfg, t, lite);

    JSONObject exam = pickExam(root, cfg);
    String examTitle = WidgetRenderer.str(exam, "title", "");
    String date = WidgetRenderer.str(exam, "date", "");
    boolean has = exam != null && !examTitle.isEmpty();
    Integer calc = WidgetRenderer.daysUntil(date);
    int days = calc != null ? calc : WidgetRenderer.num(exam, "daysRemaining", 0);

    String title = has ? examTitle : "No exam scheduled";
    String[] chips;
    if (!has) chips = new String[] {"\u2014"};
    else if ("weeks".equalsIgnoreCase(cfg.countdownStyle) && days >= 7) {
      String wk = (days / 7) + "w" + (days % 7 > 0 ? " " + (days % 7) + "d" : "");
      chips = new String[] {wk, days + "d"};
    } else if (days > 1) chips = new String[] {days + " Days", days + "d"};
    else if (days == 1) chips = new String[] {"Tomorrow", "1d"};
    else if (days == 0) chips = new String[] {"TODAY!", "Today"};
    else chips = new String[] {"Done"};
    String[] paces;
    if (!has) paces = new String[] {"Add an exam in the app", "Add an exam"};
    else if (days > 0) {
      int perDay = Math.max(1, Math.round(15f / days));
      String unit = perDay == 1 ? "topic" : "topics";
      paces = new String[] {"\u26A1 Target: " + perDay + " " + unit + " / day", "\u26A1 " + perDay + " " + unit + " / day", "\u26A1 " + perDay + "/day"};
    } else if (days == 0) paces = new String[] {"\u26A1 Exam today \u2014 all the best!", "\u26A1 All the best!"};
    else paces = new String[] {"Exam finished"};
    String lbl = cfg.headerTitle == null || cfg.headerTitle.trim().isEmpty() ? "EXAM COUNTDOWN" : cfg.headerTitle.trim();
    String[] labels = WidgetFit.titleVariants(lbl.toUpperCase(Locale.getDefault()));
    if (labels.length == 1 && "EXAM COUNTDOWN".equals(labels[0])) labels = new String[] {"EXAM COUNTDOWN", "EXAM"};
    String[] dates = {prettyDate(date), prettyDateShort(date)};
    String[] foots = {"Tap to open exam planner \u26A1", "Tap to open \u26A1"};
    boolean wantAvatar = !lite && !"none".equalsIgnoreCase(cfg.headerIdentity);
    boolean wantPace = cfg.showPace || !has;

    ExamPlan p = null;
    float base = b.textScale;
    float top = growable(cfg) ? 1.15f : 1.0f;
    float[] floors = {0.88f, 0.8f, 0.72f};
    for (int tier = 0; tier <= 2 && p == null; tier++) {
      for (float rel = top; rel >= floors[tier] - 0.001f && p == null; rel -= 0.03f) {
        p = tryExam(f, b, cfg, tier, base * rel, wantAvatar, title, has, labels, dates, chips, paces, foots, wantPace);
      }
    }
    if (p == null) {
      p = new ExamPlan();
      p.tier = 2; p.s = base * 0.72f; p.padH = 8; p.padV = 6;
      p.spTitle = 11f; p.spChip = 10f; p.spPace = 8f;
      p.chip = chips[chips.length - 1];
      p.titleLines = 1;
    }
    v.setViewPadding(R.id.rjw_content, dp(p.padH, d), dp(p.padV, d), dp(p.padH, d), dp(p.padV, d));

    v.setViewVisibility(R.id.rjw_e_header, p.header ? View.VISIBLE : View.GONE);
    if (p.header) {
      Bitmap avatar = p.avatar ? WidgetRenderer.avatarBitmap(ctx, root, cfg, t, p.avatarDp, d) : null;
      if (avatar != null) {
        v.setImageViewBitmap(R.id.rjw_e_avatar, avatar);
        v.setViewVisibility(R.id.rjw_e_avatar, View.VISIBLE);
      } else {
        v.setViewVisibility(R.id.rjw_e_avatar, View.GONE);
      }
      if (p.label != null) {
        v.setViewVisibility(R.id.rjw_e_label, View.VISIBLE);
        setText(v, R.id.rjw_e_label, p.label, t.mutedText, p.spLabel);
      } else {
        v.setViewVisibility(R.id.rjw_e_label, View.GONE);
      }
      if (p.date != null) {
        v.setViewVisibility(R.id.rjw_e_date, View.VISIBLE);
        setText(v, R.id.rjw_e_date, p.date, t.pillText, p.spDate);
        WidgetRenderer.setPillBackground(v, R.id.rjw_e_date, t.light, false);
      } else {
        v.setViewVisibility(R.id.rjw_e_date, View.GONE);
      }
    }

    setText(v, R.id.rjw_e_title, title, t.titleText, p.spTitle);
    v.setInt(R.id.rjw_e_title, "setMaxLines", Math.max(1, p.titleLines));
    if (p.pace) {
      v.setViewVisibility(R.id.rjw_e_pace, View.VISIBLE);
      setText(v, R.id.rjw_e_pace, p.paceText, t.mutedText, p.spPace);
    } else {
      v.setViewVisibility(R.id.rjw_e_pace, View.GONE);
    }
    setText(v, R.id.rjw_e_days, p.chip, t.ctaText, p.spChip);
    WidgetRenderer.setPillBackground(v, R.id.rjw_e_days, t.light, true);
    v.setTextColor(R.id.rjw_e_days, t.light ? WidgetRenderer.darkenIfBright(t.ctaText) : t.ctaText);

    if (p.footer) {
      v.setViewVisibility(R.id.rjw_e_footer, View.VISIBLE);
      setText(v, R.id.rjw_e_footer, p.footerText, t.mutedText, p.spFoot);
    } else {
      v.setViewVisibility(R.id.rjw_e_footer, View.GONE);
    }

    v.setContentDescription(R.id.rjw_root, has ? ("Exam countdown. " + title + ", " + p.chip) : "Exam countdown. No exam scheduled.");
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

  private static String prettyDateShort(String yyyyMmDd) {
    try {
      java.text.SimpleDateFormat in = new java.text.SimpleDateFormat("yyyy-MM-dd", Locale.US);
      java.util.Date parsed = in.parse(yyyyMmDd.substring(0, 10));
      if (parsed == null) return "";
      return new java.text.SimpleDateFormat("d MMM", Locale.getDefault()).format(parsed);
    } catch (Throwable ignored) {
      return "";
    }
  }

  // ---- Focus --------------------------------------------------------------------------------

  private static final class FocusPlan {
    int tier;
    float s;
    int padH, padV;
    boolean header, streak, status, button;
    String label, statusText, btnLabel;
    float spLabel, spTimer, spStatus, spBtn;
  }

  private static FocusPlan tryFocus(WidgetFit f, Bounds b, Config cfg, int tier, float s, String big, String[] labels, String streakText,
                                    String[] statuses, String[] buttons) {
    FocusPlan p = new FocusPlan();
    p.tier = tier;
    p.s = s;
    p.padH = b.wDp < 130 ? 8 : 11;
    p.padV = tier >= 2 ? 6 : (b.hDp < 110 ? 8 : 11);
    float availW = b.wPx - 2f * f.dp(p.padH) - f.dp(SAFE_DP);
    float availH = b.hPx - 2f * f.dp(p.padV) - f.dp(SAFE_DP);
    p.spLabel = WidgetFit.sz(10f, s, 8f);
    p.spTimer = WidgetFit.sz(24f, s, 15f);
    p.spStatus = WidgetFit.sz(10f, s, 8f);
    p.spBtn = WidgetFit.sz(11f, s, 9f);

    if (f.width(big, p.spTimer, true, 0f) > availW) return null;
    float need = f.lineHeight(p.spTimer, true);

    if (tier <= 2) {
      p.statusText = f.first(statuses, p.spStatus, false, 0f, availW);
      p.status = p.statusText != null;
      if (p.status) need += f.dp(2) + f.lineHeight(p.spStatus, false);
    }
    if (tier <= 1) {
      p.btnLabel = f.first(buttons, p.spBtn, true, 0f, availW - f.dp(16));
      p.button = p.btnLabel != null;
      if (p.button) need += f.dp(6) + f.dp(30);
    }
    if (tier == 0) {
      float streakW = cfg.showStreak ? f.width(streakText, p.spLabel, true, 0f) + f.dp(4) : 0f;
      p.label = f.first(labels, p.spLabel, true, 0.06f, availW - streakW);
      p.streak = cfg.showStreak && streakW <= availW;
      if (p.label != null || p.streak) {
        p.header = true;
        need += f.lineHeight(p.spLabel, true) + f.dp(4);
      }
    }
    return need <= availH ? p : null;
  }

  private static RemoteViews buildFocus(Context ctx, Bounds b, Config cfg, JSONObject root, int widgetId, boolean lite) {
    RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.rj_widget_focus);
    Theme t = WidgetRenderer.resolveTheme(ctx, root, cfg);
    float d = b.density;
    WidgetFit f = new WidgetFit(ctx);
    applyBackground(ctx, v, b, cfg, t, lite);

    boolean stale = isStaleDay(root);
    boolean active = WidgetRenderer.bool(root, "activeTimer", false);
    int todayMin = stale ? 0 : WidgetRenderer.num(root, "todayMinutes", 0);
    int streak = WidgetRenderer.num(root, "streakDays", 0);
    String timer = WidgetRenderer.str(root, "timerDisplay", "");
    String big = (active && !timer.isEmpty()) ? timer : WidgetRenderer.formatDurationShort(todayMin);
    String streakText = "\uD83D\uDD25 " + streak + "d";
    String lbl = cfg.headerTitle == null || cfg.headerTitle.trim().isEmpty() ? "\u26A1 FOCUS" : cfg.headerTitle.trim();
    String[] labels = WidgetFit.titleVariants(lbl.toUpperCase(Locale.getDefault()));
    String totalText = WidgetRenderer.formatDurationShort(WidgetRenderer.num(root, "totalMinutes", 0));
    String[] statuses = active
        ? new String[] {"\u25CF Focus in progress", "\u25CF In progress", "\u25CF Live"}
        : (cfg.showTotalTime ? new String[] {"Today \u00B7 total " + totalText, "Today \u00B7 " + totalText, "Today"} : new String[] {"Studied today", "Today"});
    String btn = cfg.buttonLabel == null || cfg.buttonLabel.trim().isEmpty() ? (active ? "Open timer" : "\u23F1\uFE0F Start Study") : cfg.buttonLabel.trim();
    String[] buttons = {btn, WidgetFit.join(" ", btn.replace("\u23F1\uFE0F", "").trim()), "Start"};

    FocusPlan p = null;
    float base = b.textScale;
    float top = growable(cfg) ? 1.15f : 1.0f;
    float[] floors = {0.9f, 0.84f, 0.78f, 0.7f};
    for (int tier = 0; tier <= 3 && p == null; tier++) {
      for (float rel = top; rel >= floors[tier] - 0.001f && p == null; rel -= 0.03f) {
        p = tryFocus(f, b, cfg, tier, base * rel, big, labels, streakText, statuses, buttons);
      }
    }
    if (p == null) {
      p = new FocusPlan();
      p.tier = 3; p.s = base * 0.7f; p.padH = 6; p.padV = 4; p.spTimer = 15f;
    }
    v.setViewPadding(R.id.rjw_content, dp(p.padH, d), dp(p.padV, d), dp(p.padH, d), dp(p.padV, d));

    v.setViewVisibility(R.id.rjw_f_header, p.header ? View.VISIBLE : View.GONE);
    if (p.header) {
      if (p.label != null) {
        v.setViewVisibility(R.id.rjw_f_label, View.VISIBLE);
        setText(v, R.id.rjw_f_label, p.label, t.mutedText, p.spLabel);
      } else {
        v.setViewVisibility(R.id.rjw_f_label, View.GONE);
      }
      if (p.streak) {
        v.setViewVisibility(R.id.rjw_f_streak, View.VISIBLE);
        setText(v, R.id.rjw_f_streak, streakText, t.streakText, p.spLabel);
      } else {
        v.setViewVisibility(R.id.rjw_f_streak, View.GONE);
      }
    }
    setText(v, R.id.rjw_f_timer, big, active ? t.goalStat : t.primaryStat, p.spTimer);
    if (p.status) {
      v.setViewVisibility(R.id.rjw_f_status, View.VISIBLE);
      setText(v, R.id.rjw_f_status, p.statusText, active ? t.goalStat : t.mutedText, p.spStatus);
    } else {
      v.setViewVisibility(R.id.rjw_f_status, View.GONE);
    }
    if (p.button) {
      v.setViewVisibility(R.id.rjw_f_btn_wrap, View.VISIBLE);
      v.setTextViewText(R.id.rjw_f_btn, p.btnLabel);
      WidgetRenderer.setSp(v, R.id.rjw_f_btn, p.spBtn);
      v.setTextColor(R.id.rjw_f_btn, android.graphics.Color.WHITE);
      int accent = WidgetRenderer.safeColor(cfg.accentColor, android.graphics.Color.parseColor("#E0764F"));
      Bitmap bmp = WidgetRenderer.solidRoundBitmap(b.wPx - dp(p.padH * 2, d), dp(30, d), dp(12, d), accent);
      if (bmp != null) v.setImageViewBitmap(R.id.rjw_f_btn_bg, bmp);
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
    final Context ctx = rawCtx;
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
