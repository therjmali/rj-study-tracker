package app.rjtracker.pro;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.drawable.Drawable;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;

/**
 * Badge-free 1x1 Home Screen App Icon Widget that mirrors the user's active gallery photo or preset
 * icon design and live-updates whenever the icon changes inside the app.
 */
public class WidgetPhotoProvider extends AppWidgetProvider {

  private static Bitmap drawableToBitmap(Drawable d, int size) {
    if (d == null) return null;
    Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
    Canvas c = new Canvas(bmp);
    d.setBounds(0, 0, size, size);
    d.draw(c);
    return bmp;
  }

  private static Bitmap loadCurrentSourceBitmap(Context ctx, int size) {
    Bitmap custom = NativeNotifier.loadCustomIcon(ctx, size);
    if (custom != null) return custom;
    try {
      Drawable appIcon = ctx.getPackageManager().getApplicationIcon(ctx.getPackageName());
      Bitmap rendered = drawableToBitmap(appIcon, size);
      if (rendered != null) return rendered;
    } catch (Throwable ignored) {}
    try {
      return drawableToBitmap(ctx.getResources().getDrawable(R.mipmap.ic_launcher, null), size);
    } catch (Throwable ignored) {
      return null;
    }
  }

  static Bitmap shapeSquircleBitmap(Bitmap src, int size) {
    if (src == null) return null;
    Bitmap out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
    Canvas c = new Canvas(out);
    BitmapShader shader = new BitmapShader(src, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
    Matrix m = new Matrix();
    float scale = Math.max((float) size / Math.max(1, src.getWidth()), (float) size / Math.max(1, src.getHeight()));
    float dx = (size - src.getWidth() * scale) * 0.5f;
    float dy = (size - src.getHeight() * scale) * 0.5f;
    m.setScale(scale, scale);
    m.postTranslate(dx, dy);
    shader.setLocalMatrix(m);

    Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    p.setShader(shader);
    float r = size * 0.22f;
    RectF rect = new RectF(0, 0, size, size);
    c.drawRoundRect(rect, r, r, p);

    Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
    ring.setStyle(Paint.Style.STROKE);
    ring.setStrokeWidth(Math.max(1.5f, size / 96f));
    ring.setColor(0x28FFFFFF);
    c.drawRoundRect(new RectF(1f, 1f, size - 1f, size - 1f), r, r, ring);
    return out;
  }

  static RemoteViews buildRemoteViews(Context ctx, int appWidgetId, Bundle options) {
    RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.rj_widget_photo_icon);
    Bitmap src = loadCurrentSourceBitmap(ctx, 256);
    Bitmap squircle = shapeSquircleBitmap(src, 192);
    if (squircle != null) {
      v.setImageViewBitmap(R.id.rjw_photo_img, squircle);
    }

    int maxH = options != null ? options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 76) : 76;
    v.setViewVisibility(R.id.rjw_photo_label, maxH > 0 && maxH < 56 ? View.GONE : View.VISIBLE);
    v.setTextViewText(R.id.rjw_photo_label, "RJ Tracker");

    Intent launch = new Intent(ctx, MainActivity.class);
    launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    PendingIntent pi = PendingIntent.getActivity(
        ctx,
        7401 + Math.max(0, appWidgetId % 500),
        launch,
        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    v.setOnClickPendingIntent(R.id.rjw_photo_root, pi);
    return v;
  }

  static int countPlaced(Context ctx) {
    try {
      AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
      if (mgr == null) return 0;
      int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, WidgetPhotoProvider.class));
      return ids == null ? 0 : ids.length;
    } catch (Throwable ignored) {
      return 0;
    }
  }

  static void updateAll(Context ctx) {
    try {
      AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
      if (mgr == null) return;
      int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, WidgetPhotoProvider.class));
      if (ids == null || ids.length == 0) return;
      for (int id : ids) {
        mgr.updateAppWidget(id, buildRemoteViews(ctx, id, mgr.getAppWidgetOptions(id)));
      }
    } catch (Throwable ignored) {}
  }

  static void updateAllAsync(Context ctx) {
    final Context app = ctx.getApplicationContext();
    WidgetRenderer.EXEC.execute(() -> updateAll(app));
  }

  @Override
  public void onReceive(Context context, Intent intent) {
    super.onReceive(context, intent);
    if (intent != null && Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction())) {
      updateAllAsync(context);
    }
  }

  @Override
  public void onUpdate(final Context context, final AppWidgetManager appWidgetManager, final int[] appWidgetIds) {
    final PendingResult pr = goAsync();
    WidgetRenderer.EXEC.execute(() -> {
      try {
        for (int id : appWidgetIds) {
          appWidgetManager.updateAppWidget(id, buildRemoteViews(context, id, appWidgetManager.getAppWidgetOptions(id)));
        }
      } catch (Throwable ignored) {
      } finally {
        if (pr != null) pr.finish();
      }
    });
  }

  @Override
  public void onAppWidgetOptionsChanged(final Context context, final AppWidgetManager appWidgetManager, final int appWidgetId, final Bundle newOptions) {
    final PendingResult pr = goAsync();
    WidgetRenderer.EXEC.execute(() -> {
      try {
        appWidgetManager.updateAppWidget(appWidgetId, buildRemoteViews(context, appWidgetId, newOptions));
      } catch (Throwable ignored) {
      } finally {
        if (pr != null) pr.finish();
      }
    });
  }
}
