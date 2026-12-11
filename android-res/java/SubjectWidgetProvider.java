package app.rjtracker.pro;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Bundle;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Subject Mastery widget provider. Rendering lives in {@link WidgetEngine}; this class owns the per-widget
 * subject selection (saved by {@link SubjectWidgetConfigActivity}) and schedules updates off the main thread.
 */
public class SubjectWidgetProvider extends AppWidgetProvider {

  static final String PREFS = WidgetRenderer.PREFS;
  static final int MAX_ROWS = 5;

  @Override
  public void onUpdate(final Context context, final AppWidgetManager appWidgetManager, final int[] appWidgetIds) {
    final PendingResult pr = goAsync();
    WidgetRenderer.EXEC.execute(new Runnable() {
      @Override
      public void run() {
        try {
          for (int id : appWidgetIds) WidgetEngine.updateInstance(context, appWidgetManager, id, WidgetEngine.K_SUBJECT);
        } catch (Throwable ignored) {
        } finally {
          if (pr != null) pr.finish();
        }
      }
    });
  }

  @Override
  public void onAppWidgetOptionsChanged(final Context context, final AppWidgetManager appWidgetManager, final int appWidgetId, Bundle newOptions) {
    final PendingResult pr = goAsync();
    WidgetRenderer.EXEC.execute(new Runnable() {
      @Override
      public void run() {
        try {
          WidgetEngine.updateInstance(context, appWidgetManager, appWidgetId, WidgetEngine.K_SUBJECT);
        } catch (Throwable ignored) {
        } finally {
          if (pr != null) pr.finish();
        }
      }
    });
  }

  @Override
  public void onEnabled(Context context) {
    WidgetRefreshReceiver.schedule(context);
  }

  @Override
  public void onDeleted(Context context, int[] appWidgetIds) {
    SharedPreferences.Editor ed = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit();
    for (int id : appWidgetIds) ed.remove(selectionKey(id));
    ed.apply();
    WidgetRenderer.forgetDiag(context, appWidgetIds);
  }

  /** Synchronous refresh used by the config activity right after the user saves a selection. */
  static void updateAppWidget(final Context context, final AppWidgetManager appWidgetManager, final int appWidgetId) {
    final Context app = context.getApplicationContext();
    WidgetRenderer.EXEC.execute(new Runnable() {
      @Override
      public void run() {
        WidgetEngine.updateInstance(app, appWidgetManager, appWidgetId, WidgetEngine.K_SUBJECT);
      }
    });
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
}
