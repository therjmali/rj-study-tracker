package app.rjtracker.pro;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.os.Bundle;

/**
 * Study widget provider. All rendering lives in {@link WidgetEngine}; this class only schedules the work off the
 * main thread (goAsync) and keeps the midnight refresh alarm armed.
 */
public class StudyWidgetProvider extends AppWidgetProvider {

  @Override
  public void onUpdate(final Context context, final AppWidgetManager appWidgetManager, final int[] appWidgetIds) {
    final PendingResult pr = goAsync();
    WidgetRenderer.EXEC.execute(new Runnable() {
      @Override
      public void run() {
        try {
          for (int id : appWidgetIds) WidgetEngine.updateInstance(context, appWidgetManager, id, WidgetEngine.K_STUDY);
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
          WidgetEngine.updateInstance(context, appWidgetManager, appWidgetId, WidgetEngine.K_STUDY);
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
    WidgetRenderer.forgetDiag(context, appWidgetIds);
  }
}
