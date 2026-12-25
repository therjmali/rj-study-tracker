package app.rjtracker.pro;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.BitmapFactory;
import android.os.Build;
import android.os.SystemClock;
import android.widget.RemoteViews;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.text.DateFormat;
import java.util.Date;

/**
 * Notification helpers shared by MainActivity (live timer), TimerActionReceiver (buttons)
 * and TimerAlarmReceiver (session finished).
 *
 * The running-timer notification is a custom layout (compact + expanded) with a live system
 * chronometer, so it keeps counting with the screen off and without the web view being alive.
 */
final class NativeNotifier {
  static final String CHANNEL_TIMER = "rj_timer_live_v2";
  static final String CHANNEL_TIMER_LEGACY = "rj_timer";
  static final String CHANNEL_DONE = "rj_timer_done";
  static final String CHANNEL_SAVED = "rj_timer_saved";
  static final String ACTION_TIMER = "app.rjtracker.pro.TIMER_ACTION";
  static final int TIMER_ID = 4701;
  static final int DONE_ID = 4702;
  static final int SAVED_ID = 4703;
  static final int ALARM_REQUEST = 4721;

  private static final String PREFS = "rj_native";
  private static final String KEY_PAYLOAD = "timer_payload";
  private static final String KEY_PENDING = "pending_actions";
  private static final String KEY_FGS_FAILED = "fgs_failed";
  private static final String KEY_ICON_GALLERY = "icon_is_gallery";
  private static final String KEY_ICON_PRESET = "icon_preset";
  private static final String KEY_ICON_GLYPH = "icon_glyph";
  private static final String KEY_ICON_BG = "icon_bg";
  private static final String ICON_FILE = "rj_custom_icon.png";
  private static final int ACCENT = 0xFFB4452B;

  private NativeNotifier() {}

  /* ───────────────────────────── channels ───────────────────────────── */

  static void ensureChannels(Context ctx) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
    NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
    if (nm == null) return;

    // The old low-importance channel always collapsed the card under "Silent"; it cannot be upgraded in
    // place, so the live timer moved to a new default-importance (but silent, no vibration) channel.
    nm.deleteNotificationChannel(CHANNEL_TIMER_LEGACY);

    NotificationChannel timer = new NotificationChannel(CHANNEL_TIMER, "Live timer", NotificationManager.IMPORTANCE_DEFAULT);
    timer.setDescription("Live Focus Timer card with Pause, Stop & Save and Notes");
    timer.setShowBadge(false);
    timer.setSound(null, null);
    timer.enableVibration(false);
    timer.enableLights(false);
    timer.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
    nm.createNotificationChannel(timer);

    NotificationChannel done = new NotificationChannel(CHANNEL_DONE, "Timer finished", NotificationManager.IMPORTANCE_HIGH);
    done.setDescription("Alerts when a focus session or break ends");
    done.enableVibration(true);
    nm.createNotificationChannel(done);

    NotificationChannel saved = new NotificationChannel(CHANNEL_SAVED, "Session saved", NotificationManager.IMPORTANCE_LOW);
    saved.setDescription("Quiet receipt after a study session is saved");
    saved.setShowBadge(false);
    nm.createNotificationChannel(saved);
  }

  /* ───────────────────────────── intents ───────────────────────────── */

  /** Opens the app and hands `action` to the web layer (applied with the moment the user tapped). */
  static PendingIntent openApp(Context ctx, int requestCode, String action) {
    return openApp(ctx, requestCode, action, null, null, null);
  }

  /** Same, carrying the topic the timer is running for so the app can open that topic's window. */
  static PendingIntent openApp(Context ctx, int requestCode, String action, String subjectId, String unitId, String topicId) {
    Intent open = new Intent(ctx, MainActivity.class)
        .setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    if (action != null) open.putExtra("rj_action", action);
    if (subjectId != null) open.putExtra("rj_subject", subjectId);
    if (unitId != null) open.putExtra("rj_unit", unitId);
    if (topicId != null) open.putExtra("rj_topic", topicId);
    return PendingIntent.getActivity(ctx, requestCode, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
  }

  /** Tap target for the card: the running topic's window, or the Focus Timer when no topic is linked. */
  static PendingIntent openTopicOrTimer(Context ctx, int requestCode, JSONObject p) {
    String t = p == null ? "" : p.optString("topicId", "");
    if (t.isEmpty()) return openApp(ctx, requestCode, "timer-open");
    return openApp(ctx, requestCode, "timer-topic", p.optString("subjectId", ""), p.optString("unitId", ""), t);
  }

  /** Background button: handled by the manifest-declared TimerActionReceiver, so it works with the app closed. */
  static PendingIntent actionBroadcast(Context ctx, String id) {
    Intent i = new Intent(ctx, TimerActionReceiver.class).setAction(ACTION_TIMER).putExtra("id", id);
    return PendingIntent.getBroadcast(ctx, 5000 + Math.abs(id.hashCode() % 900), i,
        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
  }

  /* ───────────────────────────── pending actions queue ───────────────────────────── */

  private static SharedPreferences prefs(Context ctx) {
    return ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
  }

  /** Remember a tapped button together with the moment it was tapped. Survives the app being closed. */
  static synchronized void queueAction(Context ctx, String id, long at) {
    queueAction(ctx, id, at, null, null, null);
  }

  static synchronized void queueAction(Context ctx, String id, long at, String subjectId, String unitId, String topicId) {
    try {
      SharedPreferences p = prefs(ctx);
      JSONArray arr = new JSONArray(p.getString(KEY_PENDING, "[]"));
      JSONArray next = new JSONArray();
      int start = Math.max(0, arr.length() - 19);
      for (int i = start; i < arr.length(); i++) next.put(arr.get(i));
      JSONObject o = new JSONObject().put("id", id).put("at", at);
      if (subjectId != null && !subjectId.isEmpty()) o.put("subjectId", subjectId);
      if (unitId != null && !unitId.isEmpty()) o.put("unitId", unitId);
      if (topicId != null && !topicId.isEmpty()) o.put("topicId", topicId);
      next.put(o);
      p.edit().putString(KEY_PENDING, next.toString()).apply();
    } catch (Exception ignored) { /* best-effort */ }
  }

  /** Returns the queued actions as JSON and clears the queue. */
  static synchronized String takePending(Context ctx) {
    SharedPreferences p = prefs(ctx);
    String s = p.getString(KEY_PENDING, "[]");
    p.edit().remove(KEY_PENDING).commit();
    return s == null ? "[]" : s;
  }

  /* ───────────────────────────── custom icon ───────────────────────────── */

  static File iconFile(Context ctx) {
    return new File(ctx.getFilesDir(), ICON_FILE);
  }

  static Bitmap loadCustomIcon(Context ctx, int maxPx) {
    try {
      File f = iconFile(ctx);
      if (!f.exists()) return null;
      BitmapFactory.Options o = new BitmapFactory.Options();
      o.inJustDecodeBounds = true;
      BitmapFactory.decodeFile(f.getAbsolutePath(), o);
      int sample = 1;
      while (o.outWidth / (sample * 2) >= maxPx) sample *= 2;
      BitmapFactory.Options d = new BitmapFactory.Options();
      d.inSampleSize = sample;
      return BitmapFactory.decodeFile(f.getAbsolutePath(), d);
    } catch (Throwable t) {
      return null;
    }
  }

  /* ───────────────────────────── the rich running-timer card ───────────────────────────── */

  private static String fmtClock(long ms, boolean ceil) {
    long totalSec = ceil ? (ms + 999) / 1000 : ms / 1000;
    if (totalSec < 0) totalSec = 0;
    long h = totalSec / 3600, m = (totalSec % 3600) / 60, s = totalSec % 60;
    if (h > 0) return String.format("%d:%02d:%02d", h, m, s);
    return String.format("%02d:%02d", m, s);
  }

  private static String fmtTime(Context ctx, long ms) {
    if (ms <= 0) return "—";
    try {
      DateFormat f = android.text.format.DateFormat.getTimeFormat(ctx);
      return f.format(new Date(ms));
    } catch (Throwable t) {
      return "—";
    }
  }

  static void saveIconMeta(Context ctx, boolean isGallery, String presetId, String glyph, String bg) {
    prefs(ctx).edit()
        .putBoolean(KEY_ICON_GALLERY, isGallery)
        .putString(KEY_ICON_PRESET, presetId == null ? "" : presetId)
        .putString(KEY_ICON_GLYPH, glyph == null ? "" : glyph)
        .putString(KEY_ICON_BG, bg == null ? "" : bg)
        .apply();
  }

  static void clearIconMeta(Context ctx) {
    prefs(ctx).edit()
        .remove(KEY_ICON_GALLERY)
        .remove(KEY_ICON_PRESET)
        .remove(KEY_ICON_GLYPH)
        .remove(KEY_ICON_BG)
        .apply();
  }

  static boolean isCustomGalleryPhoto(Context ctx) {
    return prefs(ctx).getBoolean(KEY_ICON_GALLERY, false) && iconFile(ctx).exists();
  }

  /** Uses the user's selected monochrome glyph drawable when available, else default app status icon. */
  static int smallIconRes(Context ctx) {
    try {
      String glyph = prefs(ctx).getString(KEY_ICON_GLYPH, "");
      if (glyph != null && !glyph.isEmpty() && glyph.matches("[a-z0-9_]+")) {
        int id = ctx.getResources().getIdentifier("rj_glyph_" + glyph + "_mono", "drawable", ctx.getPackageName());
        if (id != 0) return id;
      }
    } catch (Throwable ignored) {}
    return R.drawable.ic_stat_rj;
  }

  /** User's chosen app-icon background tint or active subject tint. */
  static int resolveAccent(Context ctx, String subjectColor) {
    try {
      String userBg = prefs(ctx).getString(KEY_ICON_BG, "");
      if (userBg != null && !userBg.isEmpty()) return Color.parseColor(userBg);
    } catch (Throwable ignored) {}
    try {
      if (subjectColor != null && !subjectColor.isEmpty()) return Color.parseColor(subjectColor);
    } catch (Throwable ignored) {}
    return ACCENT;
  }

  /** Live chronometer while running; a plain text time while paused (a frozen Chronometer would drift). */
  private static void bindTime(RemoteViews rv, int chronoId, int pausedId, boolean running, boolean countDown,
                               long anchorMs, long valueMs) {
    if (running) {
      long wall = System.currentTimeMillis();
      long real = SystemClock.elapsedRealtime();
      long base = countDown ? real + (anchorMs - wall) : real - (wall - anchorMs);
      rv.setChronometerCountDown(chronoId, countDown);
      rv.setChronometer(chronoId, base, null, true);
      rv.setViewVisibility(chronoId, android.view.View.VISIBLE);
      rv.setViewVisibility(pausedId, android.view.View.GONE);
    } else {
      rv.setChronometer(chronoId, SystemClock.elapsedRealtime(), null, false);
      rv.setViewVisibility(chronoId, android.view.View.GONE);
      rv.setViewVisibility(pausedId, android.view.View.VISIBLE);
      rv.setTextViewText(pausedId, fmtClock(valueMs, countDown));
    }
  }

  private static String clip(String v, int max) {
    if (v == null) return "";
    v = v.trim();
    return v.length() <= max ? v : v.substring(0, max - 1) + "…";
  }

  /** Builds the running / paused timer notification (custom card; plain fallback if the layout cannot be built). */
  static Notification buildTimerNotification(Context ctx, JSONObject p) {
    ensureChannels(ctx);
    try {
      return buildRich(ctx, p);
    } catch (Throwable richFailed) {
      return buildPlain(ctx, p);
    }
  }

  private static Notification buildRich(Context ctx, JSONObject p) throws Exception {
    boolean running = p.optBoolean("running");
    boolean countDown = p.optBoolean("countDown");
    long anchor = p.optLong("anchorMs");
    long value = p.optLong("valueMs");
    long total = p.optLong("totalMs");
    long started = p.optLong("startedAtMs");
    String modeLabel = p.optString("modeLabel", "Timer");
    String topic = p.optString("topic", "");
    String subject = p.optString("subject", "");
    String unit = p.optString("unit", "");
    String headline = p.optString(running ? "headlineRunning" : "headlinePaused", modeLabel);
    String stopLabel = p.optString("stopLabel", "Stop & Save");
    String statusText = running ? "Running" : "Paused";

    // Topic first, always: topic name → else subject → else the mode.
    String title = !topic.isEmpty() ? topic : (!subject.isEmpty() ? subject : modeLabel);
    String crumb;
    if (!subject.isEmpty() && !unit.isEmpty() && !topic.isEmpty()) crumb = subject + "  ›  " + unit;
    else if (!subject.isEmpty() && !topic.isEmpty()) crumb = subject;
    else crumb = "Focus session";
    if (!modeLabel.isEmpty()) crumb = crumb + "  •  " + modeLabel;

    String startedLine;
    if (running && countDown) startedLine = "Ends at " + fmtTime(ctx, anchor) + "  •  Countdown active";
    else if (running) startedLine = "Started " + fmtTime(ctx, started > 0 ? started : anchor) + "  •  Live stopwatch";
    else startedLine = "Session paused  •  Tap Resume to continue";

    int chipTextColor = running ? 0xFF10B981 : 0xFFF59E0B;
    int accent = resolveAccent(ctx, p.optString("color", ""));

    PendingIntent openTopic = openTopicOrTimer(ctx, 4711, p);

    /* compact (zero duplicate inner icon — only single system header icon) */
    RemoteViews small = new RemoteViews(ctx.getPackageName(), R.layout.rj_notif_collapsed);
    small.setTextViewText(R.id.rj_title, clip(title, 44));
    bindTime(small, R.id.rj_time, R.id.rj_time_paused, running, countDown, anchor, value);
    small.setTextViewText(R.id.rj_state, "• " + (running ? (countDown ? "Left" : "Running") : "Paused"));
    small.setTextViewText(R.id.rj_btn_toggle, running ? "Pause" : "Resume");
    small.setTextViewText(R.id.rj_btn_stop, "Save");
    small.setOnClickPendingIntent(R.id.rj_btn_toggle, actionBroadcast(ctx, "timer-toggle"));
    small.setOnClickPendingIntent(R.id.rj_btn_stop, openApp(ctx, 4730, "timer-stop"));

    /* expanded (editorial Live Activity card, single icon only) */
    RemoteViews big = new RemoteViews(ctx.getPackageName(), R.layout.rj_notif_expanded);
    bindTime(big, R.id.rj_time, R.id.rj_time_paused, running, countDown, anchor, value);
    big.setTextViewText(R.id.rj_status_chip, (running ? "● " : "❚❚ ") + statusText.toUpperCase());
    big.setTextColor(R.id.rj_status_chip, chipTextColor);
    big.setInt(R.id.rj_status_chip, "setBackgroundResource", running ? R.drawable.rj_bg_chip_running : R.drawable.rj_bg_chip_paused);
    big.setTextViewText(R.id.rj_topic, clip(title, 72));
    big.setTextViewText(R.id.rj_crumb, clip(crumb, 76));
    big.setOnClickPendingIntent(R.id.rj_topic_row, openTopic);
    big.setTextViewText(R.id.rj_started, startedLine);

    if (countDown && total > 0) {
      long remaining = running ? Math.max(0, anchor - System.currentTimeMillis()) : Math.max(0, value);
      int progress = (int) Math.max(0, Math.min(1000, (total - remaining) * 1000 / total));
      big.setViewVisibility(R.id.rj_progress, android.view.View.VISIBLE);
      big.setProgressBar(R.id.rj_progress, 1000, progress, false);
    } else {
      big.setViewVisibility(R.id.rj_progress, android.view.View.GONE);
    }

    big.setTextViewText(R.id.rj_btn_toggle, running ? "Pause" : "Resume");
    big.setTextViewText(R.id.rj_btn_stop, stopLabel);
    big.setOnClickPendingIntent(R.id.rj_btn_toggle, actionBroadcast(ctx, "timer-toggle"));
    big.setOnClickPendingIntent(R.id.rj_btn_stop, openApp(ctx, 4730, "timer-stop"));
    big.setOnClickPendingIntent(R.id.rj_btn_notes, openApp(ctx, 4731, "timer-notes"));

    big.setTextViewText(R.id.rj_d_start, fmtTime(ctx, started > 0 ? started : (running && !countDown ? anchor : 0)));
    bindTime(big, R.id.rj_d_time, R.id.rj_d_time_paused, running, countDown, anchor, value);
    big.setTextViewText(R.id.rj_d_time_label, countDown ? "REMAINING" : "DURATION");
    String modeShort = countDown && total > 0 ? (Math.max(1, total / 60000L) + "m Block") : clip(modeLabel, 14);
    big.setTextViewText(R.id.rj_d_status, modeShort);
    big.setOnClickPendingIntent(R.id.rj_f_report, openApp(ctx, 4732, "open-report"));
    big.setOnClickPendingIntent(R.id.rj_f_history, openApp(ctx, 4733, "open-history"));
    big.setOnClickPendingIntent(R.id.rj_f_settings, openApp(ctx, 4734, "open-settings"));

    NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL_TIMER)
        .setSmallIcon(smallIconRes(ctx))
        .setColor(accent)
        .setStyle(new NotificationCompat.DecoratedCustomViewStyle())
        .setCustomContentView(small)
        .setCustomBigContentView(big)
        .setContentTitle(title)
        .setContentText(headline)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setShowWhen(false)
        .setCategory("stopwatch")
        .setPriority(NotificationCompat.PRIORITY_DEFAULT)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
        .setContentIntent(openTopic);
    if (!subject.isEmpty()) b.setSubText(clip(subject, 28));
    return b.build();
  }

  /** Standard (non-custom) fallback so the timer is never invisible. */
  private static Notification buildPlain(Context ctx, JSONObject p) {
    boolean running = p.optBoolean("running");
    boolean countDown = p.optBoolean("countDown");
    String topic = p.optString("topic", "");
    String subject = p.optString("subject", "");
    NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL_TIMER)
        .setSmallIcon(R.drawable.ic_stat_rj)
        .setColor(ACCENT)
        .setContentTitle(!topic.isEmpty() ? topic : p.optString(running ? "headlineRunning" : "headlinePaused", "Timer"))
        .setContentText(!subject.isEmpty() ? subject + " · " + p.optString("modeLabel", "") : p.optString("modeLabel", ""))
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setCategory("stopwatch")
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
        .setContentIntent(openTopicOrTimer(ctx, 4711, p));
    if (running) {
      long wall = System.currentTimeMillis();
      long anchor = p.optLong("anchorMs");
      b.setShowWhen(true).setWhen(anchor).setUsesChronometer(true).setChronometerCountDown(countDown);
      if (!countDown && anchor > wall) b.setWhen(wall);
    } else {
      b.setShowWhen(false).setUsesChronometer(false);
    }
    b.addAction(0, running ? "Pause" : "Resume", actionBroadcast(ctx, "timer-toggle"));
    b.addAction(0, p.optString("stopLabel", "Stop & Save"), openApp(ctx, 4730, "timer-stop"));
    return b.build();
  }

  /** Tiny notification used only to satisfy the foreground-service contract when there is nothing to show. */
  static Notification placeholder(Context ctx) {
    ensureChannels(ctx);
    return new NotificationCompat.Builder(ctx, CHANNEL_TIMER)
        .setSmallIcon(R.drawable.ic_stat_rj)
        .setColor(ACCENT)
        .setContentTitle("RJ Tracker")
        .setContentText("Focus Timer")
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .build();
  }

  static String storedPayload(Context ctx) {
    return prefs(ctx).getString(KEY_PAYLOAD, null);
  }

  static void markForegroundFailed(Context ctx) {
    prefs(ctx).edit().putBoolean(KEY_FGS_FAILED, true).apply();
  }

  /**
   * Posts the card. Preferred path is the foreground service (top of the shade, survives swiping the app
   * away); if the system refuses it, a normal ongoing notification is used instead, and the service is not
   * tried again.
   */
  private static void postTimer(Context ctx, JSONObject p, String json) {
    NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
    if (TimerService.running) {
      if (nm != null) nm.notify(TIMER_ID, buildTimerNotification(ctx, p));
      return;
    }
    boolean fgsOk = !prefs(ctx).getBoolean(KEY_FGS_FAILED, false);
    if (fgsOk) {
      try {
        Intent i = new Intent(ctx, TimerService.class).putExtra("payload", json);
        ContextCompat.startForegroundService(ctx, i);
        return;
      } catch (Throwable t) {
        // Not allowed right now (e.g. background start restriction) — fall through to a normal notification.
      }
    }
    if (nm != null) nm.notify(TIMER_ID, buildTimerNotification(ctx, p));
  }

  static void stopTimerService(Context ctx) {
    try {
      ctx.stopService(new Intent(ctx, TimerService.class));
    } catch (Throwable ignored) { /* best-effort */ }
  }

  /** Full update from the web layer: persist, post the card, and (re)arm or cancel the end alarm. */
  static void updateTimer(Context ctx, String json) throws Exception {
    JSONObject p = new JSONObject(json);
    prefs(ctx).edit().putString(KEY_PAYLOAD, json).apply();
    postTimer(ctx, p, json);
    boolean running = p.optBoolean("running");
    boolean countDown = p.optBoolean("countDown");
    if (running && countDown) {
      scheduleAlarm(ctx, p.optLong("anchorMs") + 1500, p.optString("endTitle", ""), p.optString("endBody", ""),
          p.optString("nextId", ""), p.optString("nextLabel", ""));
    } else {
      cancelAlarm(ctx);
    }
  }

  /**
   * Pause / resume from the notification while the web layer may not be running: flip the stored state,
   * redraw the card immediately and move the end alarm. The web layer replays the same tap (with its
   * timestamp) from the pending queue, so both sides end up identical.
   */
  static void applyToggle(Context ctx, long at) {
    try {
      String raw = prefs(ctx).getString(KEY_PAYLOAD, null);
      if (raw == null) return;
      JSONObject p = new JSONObject(raw);
      boolean running = p.optBoolean("running");
      boolean countDown = p.optBoolean("countDown");
      long anchor = p.optLong("anchorMs");
      long value = p.optLong("valueMs");

      if (running) {
        if (countDown && anchor <= at) return;          // already finished — the alarm announces it
        long v = countDown ? Math.max(0, anchor - at) : Math.max(0, at - anchor);
        p.put("running", false).put("valueMs", v).put("anchorMs", 0);
      } else {
        p.put("running", true).put("valueMs", 0).put("anchorMs", countDown ? at + value : at - value);
        if (p.optLong("startedAtMs") <= 0) p.put("startedAtMs", countDown ? at : at - value);
      }
      updateTimer(ctx, p.toString());
    } catch (Throwable ignored) { /* the web layer will repaint when it starts */ }
  }

  /* ───────────────────────────── alarm ───────────────────────────── */

  static void scheduleAlarm(Context ctx, long atMs, String title, String body, String nextAction, String nextLabel) {
    try {
      AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
      if (am == null) return;
      Intent i = new Intent(ctx, TimerAlarmReceiver.class)
          .setAction(TimerAlarmReceiver.ACTION_ALARM)
          .putExtra("title", title).putExtra("body", body)
          .putExtra("next", nextAction).putExtra("nextLabel", nextLabel);
      PendingIntent fire = PendingIntent.getBroadcast(ctx, ALARM_REQUEST, i,
          PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
      PendingIntent show = openApp(ctx, 4714, "timer-open");
      // setAlarmClock is exact, survives Doze and needs no special permission.
      am.setAlarmClock(new AlarmManager.AlarmClockInfo(atMs, show), fire);
    } catch (Exception ignored) { /* best-effort */ }
  }

  static void cancelAlarm(Context ctx) {
    try {
      AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
      if (am == null) return;
      Intent i = new Intent(ctx, TimerAlarmReceiver.class).setAction(TimerAlarmReceiver.ACTION_ALARM);
      am.cancel(PendingIntent.getBroadcast(ctx, ALARM_REQUEST, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
    } catch (Exception ignored) { /* best-effort */ }
  }

  /* ───────────────────────────── legacy simple timer (older web bundles) ───────────────────────────── */

  /** Ongoing timer notification with a live system chronometer. actions = "id:Label,id:Label". */
  static void showTimer(Context ctx, String title, String text, long whenMs, boolean countDown, boolean running, String actions) {
    ensureChannels(ctx);
    NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL_TIMER)
        .setSmallIcon(R.drawable.ic_stat_rj)
        .setColor(ACCENT)
        .setContentTitle(title)
        .setContentText(text)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setShowWhen(true)
        .setCategory("stopwatch")
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setContentIntent(openApp(ctx, 4711, null));
    if (running) b.setWhen(whenMs).setUsesChronometer(true).setChronometerCountDown(countDown);
    else b.setUsesChronometer(false).setShowWhen(false);
    if (actions != null && !actions.isEmpty()) {
      for (String part : actions.split(",")) {
        int c = part.indexOf(':');
        if (c <= 0) continue;
        b.addAction(0, part.substring(c + 1), actionBroadcast(ctx, part.substring(0, c)));
      }
    }
    NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
    if (nm != null) nm.notify(TIMER_ID, b.build());
  }

  /* ───────────────────────────── finished / saved ───────────────────────────── */

  static void showDone(Context ctx, String title, String text, String nextAction, String nextLabel) {
    ensureChannels(ctx);
    NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL_DONE)
        .setSmallIcon(smallIconRes(ctx))
        .setColor(resolveAccent(ctx, null))
        .setContentTitle(title)
        .setContentText(text)
        .setAutoCancel(true)
        .setPriority(NotificationCompat.PRIORITY_HIGH)
        .setDefaults(Notification.DEFAULT_ALL)
        .setCategory(NotificationCompat.CATEGORY_ALARM)
        .setContentIntent(openTopicOrTimer(ctx, 4712, storedJson(ctx)));
    if (isCustomGalleryPhoto(ctx)) {
      Bitmap custom = loadCustomIcon(ctx, 128);
      if (custom != null) b.setLargeIcon(custom);
    }
    if (nextAction != null && !nextAction.isEmpty()) {
      b.addAction(0, nextLabel == null || nextLabel.isEmpty() ? "Continue" : nextLabel, openApp(ctx, 4713, nextAction));
    }
    // A foreground-service notification cannot be cancelled while the service runs — stop it first.
    stopTimerService(ctx);
    NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
    if (nm != null) {
      nm.cancel(TIMER_ID);
      nm.notify(DONE_ID, b.build());
    }
  }

  static void showSaved(Context ctx, String title, String text) {
    ensureChannels(ctx);
    NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL_SAVED)
        .setSmallIcon(smallIconRes(ctx))
        .setColor(resolveAccent(ctx, null))
        .setContentTitle(title)
        .setContentText(text)
        .setAutoCancel(true)
        .setTimeoutAfter(20000)
        .setPriority(NotificationCompat.PRIORITY_LOW)
        .setCategory(NotificationCompat.CATEGORY_STATUS)
        .setContentIntent(openApp(ctx, 4735, "open-history"));
    if (isCustomGalleryPhoto(ctx)) {
      Bitmap custom = loadCustomIcon(ctx, 128);
      if (custom != null) b.setLargeIcon(custom);
    }
    NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
    if (nm != null) nm.notify(SAVED_ID, b.build());
  }

  private static JSONObject storedJson(Context ctx) {
    try {
      String raw = storedPayload(ctx);
      return raw == null ? null : new JSONObject(raw);
    } catch (Throwable t) {
      return null;
    }
  }

  static void cancelTimer(Context ctx) {
    stopTimerService(ctx);
    NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
    if (nm != null) nm.cancel(TIMER_ID);
    prefs(ctx).edit().remove(KEY_PAYLOAD).apply();
  }
}
