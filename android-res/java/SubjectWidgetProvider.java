package app.rjtracker.pro;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Subject Mastery widget. Shows chosen or active subjects with crisp Subject Logo icons (replacing
 * text short-names) + per-subject Total Spend Time + adaptive rows with zero overlap.
 */
public class SubjectWidgetProvider extends AppWidgetProvider {

  static final String PREFS = WidgetRenderer.PREFS;
  static final int MAX_ROWS = 5;

  private static final int[] ROW = {R.id.rj_subj_row1, R.id.rj_subj_row2, R.id.rj_subj_row3, R.id.rj_subj_row4, R.id.rj_subj_row5};
  private static final int[] LOGO = {R.id.rj_subj_logo1, R.id.rj_subj_logo2, R.id.rj_subj_logo3, R.id.rj_subj_logo4, R.id.rj_subj_logo5};
  private static final int[] NAME = {R.id.rj_subj_name1, R.id.rj_subj_name2, R.id.rj_subj_name3, R.id.rj_subj_name4, R.id.rj_subj_name5};
  private static final int[] PCT = {R.id.rj_subj_pct1, R.id.rj_subj_pct2, R.id.rj_subj_pct3, R.id.rj_subj_pct4, R.id.rj_subj_pct5};
  private static final int[] META = {R.id.rj_subj_meta1, R.id.rj_subj_meta2, R.id.rj_subj_meta3, R.id.rj_subj_meta4, R.id.rj_subj_meta5};
  private static final int[] BAR = {R.id.rj_subj_bar1, R.id.rj_subj_bar2, R.id.rj_subj_bar3, R.id.rj_subj_bar4, R.id.rj_subj_bar5};

  @Override
  public void onUpdate(final Context context, final AppWidgetManager appWidgetManager, final int[] appWidgetIds) {
    final PendingResult pr = goAsync();
    WidgetRenderer.updateOnBackground(context, new Runnable() {
      @Override
      public void run() {
        try {
          for (int appWidgetId : appWidgetIds) {
            updateAppWidget(context, appWidgetManager, appWidgetId);
          }
        } finally {
          if (pr != null) pr.finish();
        }
      }
    });
  }

  @Override
  public void onAppWidgetOptionsChanged(final Context context, final AppWidgetManager appWidgetManager, final int appWidgetId, Bundle newOptions) {
    final PendingResult pr = goAsync();
    WidgetRenderer.updateOnBackground(context, new Runnable() {
      @Override
      public void run() {
        try {
          updateAppWidget(context, appWidgetManager, appWidgetId);
        } finally {
          if (pr != null) pr.finish();
        }
      }
    });
  }

  @Override
  public void onDeleted(Context context, int[] appWidgetIds) {
    SharedPreferences.Editor ed = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit();
    for (int id : appWidgetIds) ed.remove(selectionKey(id));
    ed.apply();
  }

  static String selectionKey(int appWidgetId) {
    return "subj_sel_" + appWidgetId;
  }

  static List<String> readSelection(Context context, int appWidgetId) {
    List<String> out = new ArrayList<String>();
    String raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(selectionKey(appWidgetId), "");
    if (raw == null || raw.isEmpty()) return out;
    for (String part : raw.split(",")) {
      String id = part.trim();
      if (!id.isEmpty()) out.add(id);
    }
    return out;
  }

  static void saveSelection(Context context, int appWidgetId, List<String> ids) {
    StringBuilder sb = new StringBuilder();
    for (String id : ids) {
      if (sb.length() > 0) sb.append(',');
      sb.append(id);
    }
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(selectionKey(appWidgetId), sb.toString()).apply();
  }

  static JSONObject readData(Context context) {
    return WidgetRenderer.readData(context);
  }

  static List<JSONObject> allSubjects(JSONObject root) {
    List<JSONObject> list = new ArrayList<JSONObject>();
    if (root == null) return list;
    JSONArray arr = root.optJSONArray("subjects");
    if (arr != null) {
      for (int i = 0; i < arr.length(); i++) {
        JSONObject o = arr.optJSONObject(i);
        if (o != null) list.add(o);
      }
    }
    if (list.isEmpty()) {
      JSONObject active = root.optJSONObject("activeSubject");
      if (active != null) list.add(active);
    }
    return list;
  }

  private static List<JSONObject> chosen(Context context, JSONObject root, int appWidgetId) {
    List<JSONObject> all = allSubjects(root);
    List<JSONObject> out = new ArrayList<JSONObject>();
    for (String id : readSelection(context, appWidgetId)) {
      for (JSONObject s : all) {
        if (id.equals(s.optString("id"))) { out.add(s); break; }
      }
    }
    if (out.isEmpty() && root != null) {
      JSONArray appIds = root.optJSONArray("widgetSubjectIds");
      if (appIds != null) {
        for (int i = 0; i < appIds.length() && out.size() < MAX_ROWS; i++) {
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
    return out;
  }

  static int rowsFor(int heightDp, float scale) {
    int perRow = Math.round(48 * Math.max(0.9f, scale));
    int rows = (heightDp - 52) / Math.max(38, perRow);
    if (rows < 1) rows = 1;
    if (rows > MAX_ROWS) rows = MAX_ROWS;
    return rows;
  }

  private static PendingIntent openIntent(Context context, int requestCode, String subjectId, String unitId, String topicId) {
    Intent intent = new Intent(context, MainActivity.class);
    if (subjectId != null && !subjectId.isEmpty()) {
      intent.putExtra("rj_action", "open-unit");
      intent.putExtra("rj_subject", subjectId);
      if (unitId != null && !unitId.isEmpty()) intent.putExtra("rj_unit", unitId);
      if (topicId != null && !topicId.isEmpty()) intent.putExtra("rj_topic", topicId);
    } else {
      intent.putExtra("rj_action", "open-stats-today");
    }
    intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    return PendingIntent.getActivity(context, requestCode, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
  }

  public static void updateAppWidget(Context context, AppWidgetManager appWidgetManager, int appWidgetId) {
    try {
      RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.rj_widget_subject);
      JSONObject root = readData(context);
      WidgetRenderer.Config cfg = WidgetRenderer.readConfig(root);
      WidgetRenderer.Theme theme = WidgetRenderer.resolveTheme(context, root, cfg);
      WidgetRenderer.WidgetBounds bounds = WidgetRenderer.measureBounds(appWidgetManager, appWidgetId, 260, 125, cfg);

      List<JSONObject> list = chosen(context, root, appWidgetId);
      int rows = rowsFor(bounds.heightDp, bounds.scale);
      int shown = Math.min(list.size(), rows);

      WidgetRenderer.applyBackgroundBitmap(context, views, R.id.rj_widget_bg_img, bounds, cfg, theme, "subj");

      int padH = WidgetRenderer.dpToPx(context, bounds.tightHeight ? 10 : (bounds.spacious ? 14 : 12));
      int padV = WidgetRenderer.dpToPx(context, bounds.tightHeight ? 8 : (bounds.spacious ? 13 : 10));
      views.setViewPadding(R.id.rj_subj_content, padH, padV, padH, padV);

      views.setTextColor(R.id.rj_subj_title, theme.mutedText);
      int sum = 0;
      int totalSpendAll = root != null ? Math.max(0, root.optInt("totalMinutes", 0)) : 0;
      for (JSONObject s : list) sum += Math.max(0, Math.min(100, s.optInt("percent", 0)));
      String avgStr = list.isEmpty() ? "—" : ((sum / list.size()) + "% avg");
      String headerRight = (cfg.showTotalTime && totalSpendAll > 0)
          ? ("⏱ " + WidgetRenderer.formatDurationShort(totalSpendAll) + " · " + avgStr)
          : avgStr;
      views.setTextViewText(R.id.rj_subj_summary, headerRight);
      views.setTextColor(R.id.rj_subj_summary, theme.goalStat);
      WidgetRenderer.setPillBackground(views, R.id.rj_subj_summary, theme.light, false);

      float sScale = bounds.scale;
      WidgetRenderer.setSp(views, R.id.rj_subj_title, Math.max(8.5f, 9f * sScale));
      WidgetRenderer.setSp(views, R.id.rj_subj_summary, Math.max(8.5f, 9.5f * sScale));

      boolean circleLogo = "circle".equalsIgnoreCase(cfg.subjectLogoShape);
      int base = appWidgetId * 16;

      for (int i = 0; i < MAX_ROWS; i++) {
        if (i < shown) {
          JSONObject s = list.get(i);
          int pct = Math.max(0, Math.min(100, s.optInt("percent", 0)));
          int done = s.optInt("completedTopics", 0);
          int total = s.optInt("totalTopics", 0);
          int subjMins = Math.max(0, s.optInt("totalMinutes", 0));
          String icon = s.optString("icon", "");
          String shortName = s.optString("shortName", "SUBJ");
          String rawName = s.optString("name", "Subject");
          String cleanName = WidgetRenderer.stripLeadingDuplicateIcon(rawName, icon);
          String logoImg = s.optString("logoImage", s.optString("image", ""));
          boolean rowCircle = circleLogo || "circle".equalsIgnoreCase(s.optString("iconShape", ""));
          int subjColor = WidgetRenderer.parseSubjectColor(s.optString("color", "#6366F1"), theme.light);

          String unit = s.optString("activeUnitName", "");
          String lastTopic = s.optString("lastTopicName", "");
          String lastKind = s.optString("lastKind", "");

          StringBuilder meta = new StringBuilder();
          meta.append(total > 0 ? (done + "/" + total) : (pct + "%"));
          if (cfg.showTotalTime && subjMins > 0) {
            meta.append(" · ⏱ ").append(WidgetRenderer.formatDurationShort(subjMins));
          }
          if (!lastTopic.isEmpty()) {
            String sym = "completed".equals(lastKind) ? "\u2713" : ("revised".equals(lastKind) ? "\u21BB" : "\u25B6");
            meta.append(" · ").append(sym).append(" ").append(lastTopic);
          } else if (!unit.isEmpty()) {
            meta.append(" · ").append(unit);
          }

          views.setViewVisibility(ROW[i], View.VISIBLE);
          WidgetRenderer.applySubjectLogo(views, LOGO[i], logoImg, icon, shortName, cleanName, subjColor, rowCircle, theme);
          views.setTextViewText(NAME[i], cleanName);
          views.setTextColor(NAME[i], theme.titleText);
          views.setTextViewText(PCT[i], pct + "%");
          views.setTextColor(PCT[i], theme.goalStat);
          views.setTextViewText(META[i], meta.toString());
          views.setTextColor(META[i], theme.mutedText);

          WidgetRenderer.setSp(views, NAME[i], Math.max(10.5f, 12f * sScale));
          WidgetRenderer.setSp(views, PCT[i], Math.max(10f, 11f * sScale));
          WidgetRenderer.setSp(views, META[i], Math.max(8f, 9f * sScale));

          views.setViewVisibility(BAR[i], cfg.showProgressBar ? View.VISIBLE : View.GONE);
          if (cfg.showProgressBar) {
            WidgetRenderer.applyProgressBarBitmap(views, BAR[i], pct, theme.progressTrack, subjColor, theme.goalStat);
          }

          views.setOnClickPendingIntent(ROW[i], openIntent(context, base + i + 1, s.optString("id", ""), s.optString("activeUnitId", ""), s.optString("lastTopicId", "")));
        } else {
          views.setViewVisibility(ROW[i], View.GONE);
        }
      }

      views.setViewVisibility(R.id.rj_subj_empty, list.isEmpty() ? View.VISIBLE : View.GONE);
      views.setTextColor(R.id.rj_subj_empty, theme.mutedText);
      if (list.size() > shown && shown > 0) {
        views.setTextViewText(R.id.rj_subj_more, "+" + (list.size() - shown) + " more · resize taller");
        views.setTextColor(R.id.rj_subj_more, theme.ctaText);
        views.setViewVisibility(R.id.rj_subj_more, View.VISIBLE);
      } else {
        views.setViewVisibility(R.id.rj_subj_more, View.GONE);
      }

      views.setOnClickPendingIntent(R.id.rj_subj_header, openIntent(context, base + 15, null, null, null));
      appWidgetManager.updateAppWidget(appWidgetId, views);
    } catch (Throwable ignored) {}
  }

  public static void updateAll(Context context) {
    try {
      AppWidgetManager mgr = AppWidgetManager.getInstance(context);
      ComponentName cn = new ComponentName(context, SubjectWidgetProvider.class);
      int[] ids = mgr.getAppWidgetIds(cn);
      if (ids != null) {
        for (int id : ids) {
          updateAppWidget(context, mgr, id);
        }
      }
    } catch (Throwable ignored) {}
  }
}
