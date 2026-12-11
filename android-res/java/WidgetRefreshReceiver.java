package app.rjtracker.pro;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

import java.util.Calendar;

/**
 * Keeps widgets honest while the app is closed: refreshes just after midnight (so "Today" resets and exam
 * countdowns tick over), after date / time-zone / clock changes, and right after the app is updated.
 */
public class WidgetRefreshReceiver extends BroadcastReceiver {
  static final String ACTION_REFRESH = "app.rjtracker.pro.WIDGET_REFRESH";
  private static final int REQ = 7391;

  @Override
  public void onReceive(final Context context, Intent intent) {
    final PendingResult pr = goAsync();
    final Context app = context.getApplicationContext();
    WidgetRenderer.EXEC.execute(new Runnable() {
      @Override
      public void run() {
        try {
          WidgetEngine.updateAllNow(app);
          schedule(app);
        } catch (Throwable t) {
          Log.w("RJWidget", "refresh failed", t);
        } finally {
          if (pr != null) pr.finish();
        }
      }
    });
  }

  /** Arms (or re-arms) one inexact alarm for 00:00:05 local time. Safe to call repeatedly. */
  static void schedule(Context context) {
    try {
      AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
      if (am == null) return;
      Calendar c = Calendar.getInstance();
      c.add(Calendar.DAY_OF_YEAR, 1);
      c.set(Calendar.HOUR_OF_DAY, 0);
      c.set(Calendar.MINUTE, 0);
      c.set(Calendar.SECOND, 5);
      c.set(Calendar.MILLISECOND, 0);
      Intent i = new Intent(context, WidgetRefreshReceiver.class).setAction(ACTION_REFRESH);
      PendingIntent pi = PendingIntent.getBroadcast(context, REQ, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
      am.set(AlarmManager.RTC, c.getTimeInMillis(), pi);
    } catch (Throwable t) {
      Log.w("RJWidget", "schedule failed", t);
    }
  }
}
