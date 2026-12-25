package app.rjtracker.pro;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Fired by the launcher once the user confirms "Add to home screen" (requestPinAppWidget success callback). */
public class WidgetPinReceiver extends BroadcastReceiver {
  @Override
  public void onReceive(Context context, Intent intent) {
    String kind = intent != null ? intent.getStringExtra("kind") : null;
    WidgetEngine.updateAllAsync(context);
    WidgetPhotoProvider.updateAllAsync(context);
    MainActivity.notifyWidgetPinned(kind == null ? "" : kind);
  }
}
