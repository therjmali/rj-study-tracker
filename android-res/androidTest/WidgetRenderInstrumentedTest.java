package app.rjtracker.pro;

import static org.junit.Assert.assertEquals;

import android.content.Context;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.os.ParcelFileDescriptor;
import android.util.Base64;
import android.text.Layout;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;
import android.widget.FrameLayout;
import android.widget.RemoteViews;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.Calendar;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.Locale;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Renders every widget (all kinds x sizes x themes / options) through the SAME RemoteViews path the launcher
 * uses (RemoteViews.apply) on a real Android runtime. It FAILS if any layout cannot be inflated (e.g. a view class
 * RemoteViews does not allow) or if a widget comes out blank, and saves PNGs for visual review.
 * Run via the "Widget snapshots" workflow.
 */
@RunWith(AndroidJUnit4.class)
public class WidgetRenderInstrumentedTest {
  private static final String LOGO_A = "data:image/png;base64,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";
  private static final String LOGO_B = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAYAAADimHc4AAAEyklEQVR4nO2dy2sTURTGT0LTGEofoQ2FpIIbu62bbhTcWHSry+LKrVShUPwjSqUgxa0gCO7EjQhmJ8VFF+Ky2IVIktJnSmiNoZK6kNTMzJ2Z+zj3kZnzW06b+91+35wzN51kLgBBpJmM7Qnw0FxYuJB5XbFadf7vc26Csmbz4looTkxGt+lhuBCG1QnYMt6PzSCMC8uafm1rS+j3f8zPy8gYD8OYmIjxombzIhKKqSCMiPCYr8v0MHjCMBGCVoE4402bHkZcGDqD0DZwlPmuGO8nKghdIaAPOojG+zEZBOpgYeYPivF+woLADCGLNVDSzAcInzvm+xeUAJJofg/dISiXEmsiSTCeBaslqbYjpQpIk/kA7L9NtRKkA0ib+T2wQ5AKIK3m98AMQTiAtJvfAysEoQDIfC8YIShdhNNsfg9VD7gDcOXmySAg4hVXANR6olFpRVItiMwPIutJbAD+JMn8cPze8FRBZADU99WJ81CoBdHZH4+oR6EB0NmPR5SX3BVAZz8/Il6h3ZAh5GAGQCsfdXhXRFQBlgkEQBdffbC8ja0Aaj/y8Hg3JDro5twcVIaHmT97ubsLq7Va5Otfz87C7fHxwPHHOzvwodm0rheludFowFq9HqkniqcCVNvPo+lpKOVyajNyWA8Dv8eRLUi0/RSyWXhSLktMSw7TejLEeYi+CloslWAmn8ce1hk9bNADyGUysGzwrDSth42W9wEPpqbgeqGgY2gn9DC5DAD7844rlQrWcM7pqdLvdWgFiF6A/endKxZhbmREbGYO66kQ5SVaC/pwfBw49mxmBmt463q6QAvg1d4eHJ6fe47dGhuDm2NjWBJW9XSBFsCvbhc2dncDx3Wdlab1dIG6Cnqzvw+1Tsdz7MbICNwtFjFlrOnpADWA84sLWG80AsdXKhUt613TejpAn+e7w0P43m57js0WCnB/chJbyooeNugBdAHgOeM/hsuVCgxl8L/paVoPGy2V+rHZhG9nZ55jV/N5WCyVdMgZ18NEW6tcY/yf/mm5DFeyeiRN62GhbXafWy340mp5jpVyOZgfHU2EHhZaT49VRm/W2ZVN62EQGoDs83b6+Xp6Cp9OTpTHcVWPlygvL+8JF6vVjI5PRKzVanBnYsLYulyn3lK5DEuc9x42Wy14uL3N/Fn/d4u1+7LdbsP7oyPdMtb0VDFyYq7X6/DnwtzHjUzrqWAkgJ+dDrw9ODAhZUVPhcgAMC7EPV40GvC720UbzzW9MOI8DKzS6IO5uPgD8D/cw+23iSkgNgDMNpQ2eLwLBODC43yTCstbakGWYQbgT4rakDhxF98eVAGW4Q6AqoAfEa9CA6CLMR5RXgq1IKqCeEQ9igyAqkCdOA9jK4BWRPzwrnz6kVoFUQhBZD3hCoCVJIXwH5Un6nJXAF0P+BHxSumNGFWBugdCAVAr8oLxMG/hCqAQ/oH1JHWpFpT2EDAfYy99DUhrCNh7CChdhNMWgo4NHFCWlknewgRA72Y+KPcDwiaShGrQvZMS2g2ZJIZgYhsr2siNwcBu5NbPIAaRiK0M+6HNPOOh7WwjGPjtbPuhDZ3Z0JbmPhK7pTkLVx4Sa/NehxM3WWwF4cJNJusT8KM7DBdM78epyYQhG4prZhME4ecvC8lM6fWr8CEAAAAASUVORK5CYII=";
  private static final String AVATAR = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCABgAGADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDllSpFSnqlSqlffuR4tOYxUqRUp6pUqpWbkdtOYxUqRUp6pUqpWbkdtOYxUqRUp6pUqpWbkdtOYxUqRUp6pUqpWTkdlOYxUqRUp6pUqpWbkdtOZyqpUipT1SpVSu5yPzanMYqVIqU9UqVUrNyO2nMYqVIqU9UqVUrNyO2nMYqVIqU9UqVUrJyO2nMYqVIqU9UqVUrNyOynMYqVIqU9UqVUrNyO2nM5VUqRUp6pUqpXc5H5tTmMVKkVaeqVKqVm5HbTmMVKkVKeqVKqVk5HbTmMVKkVKeqVKqVm5HZTmMVKkVKeqVKqVm5HbTmMVKkVKeqVKqVk5HbTmcqqVIqU9UqVUrvcj82pzGKlSKlPVKlVKycjtpzGKlSKlPVKlVKzcjspzGKlSKlPVKlVKzcjtpzGKlSKlPVKlVKycjtpzGKlSKlPVKlVKzcjtpzOVVKkVKeqVKqV3OR+bU5jFWpFSnqlSqlZuR2U5jFSpFSnqlSqlZuR205jFSpFSnqlSqtZOR205jFSpFSnqlSqlZuR205jFSpFSnqlSqlZuR205nKqlSqlPVKkVK7nI/NacxipUipT1SpVSs3I7acxipUipT1SpVSs3I7acxipUipT1SpVSsnI7acxipUipT1SpVSs3I7KcxipUipT1SpVSs3I7acz/9k=";
  private static final String PHOTO = "data:image/jpeg;base64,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";

  private Context ctx;
  private File outDir;
  private final StringBuilder failures = new StringBuilder();

  private static JSONObject subject(String id, String name, String shortName, String icon, String logo, String color,
                                    int pct, int done, int total, int mins, String lastKind, String lastName, String unit) throws Exception {
    JSONObject s = new JSONObject();
    s.put("id", id).put("name", name).put("shortName", shortName).put("color", color)
        .put("percent", pct).put("completedTopics", done).put("totalTopics", total).put("totalMinutes", mins);
    if (icon != null) s.put("icon", icon);
    if (logo != null) s.put("logoImage", logo);
    if (lastKind != null) s.put("lastKind", lastKind).put("lastTopicName", lastName).put("lastTopicId", "t" + id).put("activeUnitId", "u" + id);
    if (unit != null) s.put("activeUnitName", unit);
    return s;
  }

  private String payload() throws Exception {
    JSONObject p = new JSONObject();
    p.put("todayMinutes", 83).put("totalMinutes", 12028).put("todayTopics", 2).put("targetTopics", 3)
        .put("streakDays", 68).put("syllabusPercent", 30).put("activeTimer", false).put("timerDisplay", "25:00")
        .put("appTheme", "dark").put("payloadDate", WidgetRenderer.localDateStr());
    p.put("userProfile", new JSONObject().put("name", "Rana").put("avatarEmoji", "\uD83C\uDF93").put("avatarPhoto", AVATAR));
    JSONArray subs = new JSONArray();
    subs.put(subject("s1", "\uD83C\uDFA5Nursing Foundation NNL", "NF", null, LOGO_A, "#3B82F6", 47, 117, 247, 5720, "studied", "Urinary Catheterization Part-2 \u2014 #333 / \u2014", null));
    subs.put(subject("s2", "Fundamental of Nursing & Midwifery (Basic Concepts)", "FN", "\uD83C\uDFE5", null, "#22C55E", 21, 166, 789, 710, "completed", "Stages of Death and Dying (Kubler-Ross)", null));
    subs.put(subject("s3", "\uD83C\uDFA5Obstetrics & Gynecology NNL", "OG", null, LOGO_B, "#EF4444", 94, 724, 770, 4828, "revised", "Puberty \u2014 #1085 / #770", null));
    subs.put(subject("s4", "MSN", "MS", null, null, "#A855F7", 0, 0, 120, 0, null, null, "Immune System"));
    subs.put(subject("s5", "Pharmacology", "PH", null, null, "#F59E0B", 62, 74, 120, 1820, "studied", "Drug classification", null));
    p.put("subjects", subs);
    p.put("widgetSubjectIds", new JSONArray().put("s1").put("s2").put("s3").put("s4").put("s5"));
    Calendar c = Calendar.getInstance();
    c.add(Calendar.DAY_OF_YEAR, 12);
    String examDate = String.format(Locale.US, "%04d-%02d-%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH));
    p.put("examTarget", new JSONObject().put("title", "7th Sem \u2014 Nursing Foundation").put("date", examDate).put("daysRemaining", 12));
    p.put("exams", new JSONArray().put(new JSONObject().put("id", "e1").put("title", "7th Sem \u2014 Nursing Foundation").put("date", examDate)));
    return p.toString();
  }

  /** Gradle uninstalls the app after the run (wiping its private storage), so copy the PNGs to shell-owned storage. */
  private static void shell(String cmd) throws Exception {
    ParcelFileDescriptor pfd = InstrumentationRegistry.getInstrumentation().getUiAutomation().executeShellCommand(cmd);
    InputStream in = new ParcelFileDescriptor.AutoCloseInputStream(pfd);
    try {
      byte[] buf = new byte[4096];
      while (in.read(buf) >= 0) { /* drain until the command exits */ }
    } finally {
      in.close();
    }
  }

  private Bitmap snapshot(final RemoteViews rv, final int wDp, final int hDp) throws Exception {
    final float d = ctx.getResources().getDisplayMetrics().density;
    final int w = Math.round(wDp * d), h = Math.round(hDp * d);
    final AtomicReference<Bitmap> out = new AtomicReference<Bitmap>();
    final AtomicReference<Throwable> err = new AtomicReference<Throwable>();
    InstrumentationRegistry.getInstrumentation().runOnMainSync(new Runnable() {
      @Override public void run() {
        try {
          View v = rv.apply(ctx, new FrameLayout(ctx));
          v.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY));
          v.layout(0, 0, w, h);
          Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
          v.draw(new Canvas(b));
          out.set(b);
        } catch (Throwable t) {
          err.set(t);
        }
      }
    });
    if (err.get() != null) throw new Exception(err.get());
    return out.get();
  }

  private void save(String name, Bitmap b) throws Exception {
    FileOutputStream fos = new FileOutputStream(new File(outDir, name + ".png"));
    try { b.compress(Bitmap.CompressFormat.PNG, 100, fos); } finally { fos.close(); }
  }

  private static double opaqueShare(Bitmap b) {
    int n = 0, total = 0;
    for (int y = 0; y < b.getHeight(); y += 3) {
      for (int x = 0; x < b.getWidth(); x += 3) { total++; if ((b.getPixel(x, y) >>> 24) > 16) n++; }
    }
    return total == 0 ? 0 : n / (double) total;
  }

  private void renderEngine(String kind, int wDp, int hDp, String name, String cfgJson, boolean mayBeTransparent) {
    try {
      final CountDownLatch latch = new CountDownLatch(1);
      final AtomicReference<String> dataUrl = new AtomicReference<String>();
      final AtomicReference<String> error = new AtomicReference<String>();
      JSONObject req = new JSONObject();
      req.put("id", name).put("kind", kind).put("wDp", wDp).put("hDp", hDp).put("cfg", new JSONObject(cfgJson));
      WidgetEngine.renderPreviewAsync(ctx, req.toString(), new WidgetEngine.PreviewCallback() {
        @Override public void onResult(String reqId, boolean ok, String url, int wPx, int hPx, String e) {
          if (ok) dataUrl.set(url); else error.set(e == null ? "unknown" : e);
          latch.countDown();
        }
      });
      if (!latch.await(40, TimeUnit.SECONDS)) { failures.append(name).append(": timed out\n"); return; }
      if (dataUrl.get() == null) { failures.append(name).append(": ").append(error.get()).append('\n'); return; }
      byte[] png = Base64.decode(dataUrl.get().substring(dataUrl.get().indexOf(',') + 1), Base64.DEFAULT);
      Bitmap b = BitmapFactory.decodeByteArray(png, 0, png.length);
      if (b == null) { failures.append(name).append(": undecodable PNG\n"); return; }
      save(name, b);
      if (!mayBeTransparent && opaqueShare(b) < 0.5) failures.append(name).append(": widget is blank (only ").append((int) (opaqueShare(b) * 100)).append("% opaque)\n");
    } catch (Throwable t) {
      failures.append(name).append(": ").append(t).append('\n');
    }
  }

  private void renderLayout(String name, int layoutRes, int wDp, int hDp) {
    try {
      Bitmap b = snapshot(new RemoteViews(ctx.getPackageName(), layoutRes), wDp, hDp);
      save(name, b);
    } catch (Throwable t) {
      failures.append(name).append(": ").append(t).append('\n');
    }
  }

  @Test
  public void rendersEveryWidget() throws Exception {
    ctx = InstrumentationRegistry.getInstrumentation().getTargetContext();
    outDir = new File(ctx.getExternalFilesDir(null), "widget-shots");
    outDir.mkdirs();
    ctx.getSharedPreferences(WidgetRenderer.PREFS, Context.MODE_PRIVATE).edit().putString(WidgetRenderer.KEY_DATA, payload()).commit();

    // ---- Main (study)
    renderEngine("study", 338, 72, "study_4x1_obsidian", "{\"theme\":\"obsidian\"}", false);
    renderEngine("study", 338, 176, "study_4x2_obsidian", "{\"theme\":\"obsidian\"}", false);
    renderEngine("study", 338, 264, "study_4x3_obsidian", "{\"theme\":\"obsidian\"}", false);
    for (String th : new String[] {"light", "parchment", "ocean", "rose", "mint", "royal", "amoled", "forest", "sunset", "midnight"}) {
      renderEngine("study", 338, 176, "study_4x2_" + th, "{\"theme\":\"" + th + "\"}", false);
    }
    renderEngine("study", 338, 176, "study_4x2_photo", "{\"bgMode\":\"image\",\"customBgData\":\"" + PHOTO + "\",\"photoDim\":30,\"textTone\":\"light\"}", false);
    renderEngine("study", 338, 176, "study_4x2_glass", "{\"bgOpacity\":0,\"textTone\":\"light\",\"showBorder\":false}", true);
    renderEngine("study", 338, 176, "study_4x2_radius0", "{\"cornerRadius\":0,\"theme\":\"obsidian\"}", false);
    renderEngine("study", 338, 176, "study_4x2_radius40", "{\"cornerRadius\":40,\"theme\":\"obsidian\"}", false);
    renderEngine("study", 338, 176, "study_4x2_bigtext", "{\"fontScale\":130,\"theme\":\"obsidian\"}", false);
    renderEngine("study", 338, 176, "study_4x2_accent_gradient", "{\"theme\":\"midnight\",\"accentColor\":\"#EC4899\",\"bgMode\":\"gradient\",\"customBgColor\":\"#1E1B4B\",\"customGradientEnd\":\"#4C1D95\",\"gradientDir\":\"vertical\"}", false);
    renderEngine("study", 338, 176, "study_4x2_applogo_notitle", "{\"headerIdentity\":\"app-logo\",\"showStreak\":false,\"headerTitle\":\"NORCET 2026\"}", false);

    // ---- Subject
    renderEngine("subject", 338, 72, "subject_4x1", "{\"maxRows\":1}", false);
    renderEngine("subject", 338, 176, "subject_4x2", "{}", false);
    renderEngine("subject", 338, 264, "subject_4x3", "{}", false);
    renderEngine("subject", 338, 352, "subject_4x4", "{}", false);
    renderEngine("subject", 338, 264, "subject_4x3_circle_large", "{\"subjectLogoShape\":\"circle\",\"logoSize\":\"large\"}", false);
    renderEngine("subject", 338, 264, "subject_4x3_square_small", "{\"subjectLogoShape\":\"square\",\"logoSize\":\"small\"}", false);
    renderEngine("subject", 338, 264, "subject_4x3_parchment", "{\"theme\":\"parchment\"}", false);
    renderEngine("subject", 338, 264, "subject_4x3_nologos", "{\"showLogos\":false}", false);
    renderEngine("subject", 338, 264, "subject_4x3_customlogos", "{\"logos\":{\"s2\":{\"mode\":\"emoji\",\"emoji\":\"\\uD83E\\uDE7A\"},\"s4\":{\"mode\":\"initials\"},\"s5\":{\"mode\":\"upload\",\"data\":\"" + LOGO_B + "\"}}}", false);
    renderEngine("subject", 338, 264, "subject_4x3_sorted_compact", "{\"sortMode\":\"progress\",\"showLastActivity\":false,\"showSubjectTime\":false,\"size\":\"compact\"}", false);

    // ---- Exam
    renderEngine("exam", 338, 76, "exam_4x1", "{}", false);
    renderEngine("exam", 338, 176, "exam_4x2", "{}", false);
    renderEngine("exam", 338, 176, "exam_4x2_weeks_forest", "{\"countdownStyle\":\"weeks\",\"theme\":\"forest\"}", false);

    // ---- Focus
    renderEngine("focus", 169, 72, "focus_2x1", "{}", false);
    renderEngine("focus", 169, 176, "focus_2x2", "{}", false);
    renderEngine("focus", 254, 176, "focus_3x2", "{}", false);
    renderEngine("focus", 169, 176, "focus_2x2_accent_royal", "{\"accentColor\":\"#8B5CF6\",\"theme\":\"royal\"}", false);
    renderEngine("focus", 169, 176, "focus_2x2_light", "{\"theme\":\"light\",\"buttonLabel\":\"Start focus\"}", false);

    // ---- Every widget layout must inflate through RemoteViews (initial / safe / picker previews)
    renderLayout("layout_loading", R.layout.rj_widget_loading, 338, 176);
    renderLayout("layout_safe", R.layout.rj_widget_safe, 338, 176);
    renderLayout("layout_preview_study", R.layout.rj_widget_preview_study, 338, 176);
    renderLayout("layout_preview_subject", R.layout.rj_widget_preview_subject, 338, 264);
    renderLayout("layout_preview_exam", R.layout.rj_widget_preview_exam, 338, 176);
    renderLayout("layout_preview_focus", R.layout.rj_widget_preview_focus, 169, 176);
    JSONObject root = WidgetRenderer.readData(ctx);
    for (String k : new String[] {"study", "subject", "exam", "focus"}) {
      try {
        save("safe_" + k, snapshot(WidgetEngine.buildSafe(ctx, k, root, 0), 338, 120));
      } catch (Throwable t) {
        failures.append("safe_").append(k).append(": ").append(t).append('\n');
      }
    }

    try {
      shell("mkdir -p /data/local/tmp/widget-shots");
      shell("cp -r " + outDir.getAbsolutePath() + "/. /data/local/tmp/widget-shots/");
      shell("chmod -R a+rX /data/local/tmp/widget-shots");
    } catch (Throwable t) {
      failures.append("copy-out: ").append(t).append('\n');
    }
    assertEquals("Widget render failures:\n" + failures, 0, failures.length());
  }

  // ------------------------------------------------------------------------------------------
  // Fit matrix: no cut text, nothing outside the widget, progress bar always there
  // ------------------------------------------------------------------------------------------

  private static final Set<String> MAY_ELLIPSIZE = new HashSet<String>(Arrays.asList(
      "rjw_j_name1", "rjw_j_name2", "rjw_j_name3", "rjw_j_name4", "rjw_j_name5",
      "rjw_j_meta1", "rjw_j_meta2", "rjw_j_meta3", "rjw_j_meta4", "rjw_j_meta5",
      "rjw_j_meta2_1", "rjw_j_meta2_2", "rjw_j_meta2_3", "rjw_j_meta2_4", "rjw_j_meta2_5",
      "rjw_e_title", "rjw_f_btn"));

  private String idName(Context c, View v) {
    try { return v.getId() == View.NO_ID ? "" : c.getResources().getResourceEntryName(v.getId()); } catch (Throwable t) { return ""; }
  }

  private void walk(Context c, View v, float ox, float oy, int rootW, int rootH, String name, StringBuilder out) {
    if (v.getVisibility() != View.VISIBLE) return;
    float left = ox + v.getLeft(), top = oy + v.getTop();
    float right = left + v.getWidth(), bottom = top + v.getHeight();
    String id = idName(c, v);
    if (v.getWidth() > 0 && v.getHeight() > 0 && (right > rootW + 2 || bottom > rootH + 2 || left < -2 || top < -2)) {
      out.append(name).append(": ").append(id).append(" sticks out of the widget\n");
    }
    if (v instanceof TextView) {
      TextView tv = (TextView) v;
      CharSequence text = tv.getText();
      if (text != null && text.length() > 0) {
        if (tv.getWidth() < 4) out.append(name).append(": ").append(id).append(" '").append(text).append("' has no room\n");
        Layout l = tv.getLayout();
        if (l != null && !MAY_ELLIPSIZE.contains(id)) {
          for (int i = 0; i < l.getLineCount(); i++) {
            if (l.getEllipsisCount(i) > 0) { out.append(name).append(": ").append(id).append(" is cut: '").append(text).append("'\n"); break; }
          }
        }
      }
    }
    if (v instanceof ViewGroup) {
      ViewGroup g = (ViewGroup) v;
      float innerRight = right - g.getPaddingRight(), innerBottom = bottom - g.getPaddingBottom();
      for (int i = 0; i < g.getChildCount(); i++) {
        View ch = g.getChildAt(i);
        if (ch.getVisibility() == View.VISIBLE && ch.getWidth() > 0 && ch.getHeight() > 0 && g.getId() != R.id.rjw_root) {
          float cr = left + ch.getLeft() + ch.getWidth(), cb = top + ch.getTop() + ch.getHeight();
          if (cb > innerBottom + 2 || cr > innerRight + 2) {
            out.append(name).append(": ").append(idName(c, ch)).append(" overflows ").append(id).append('\n');
          }
        }
        walk(c, ch, left, top, rootW, rootH, name, out);
      }
    }
  }

  private String inspect(final Context c, final String kind, final int wDp, final int hDp, final String cfgJson, final String name, final boolean save) throws Exception {
    return inspect(c, kind, wDp, hDp, cfgJson, name, save, WidgetRenderer.readData(ctx));
  }

  private String inspect(final Context c, final String kind, final int wDp, final int hDp, final String cfgJson, final String name, final boolean save, final JSONObject root) throws Exception {
    final WidgetRenderer.Config cfg = WidgetRenderer.parseConfig(new JSONObject(cfgJson));
    final WidgetRenderer.Bounds b = WidgetRenderer.forSize(c, wDp, hDp, cfg);
    final RemoteViews rv = WidgetEngine.build(c, kind, b, cfg, root, 0, false);
    final StringBuilder out = new StringBuilder();
    final AtomicReference<Bitmap> shot = new AtomicReference<Bitmap>();
    final AtomicReference<Throwable> err = new AtomicReference<Throwable>();
    InstrumentationRegistry.getInstrumentation().runOnMainSync(new Runnable() {
      @Override public void run() {
        try {
          View v = rv.apply(c, new FrameLayout(c));
          v.measure(View.MeasureSpec.makeMeasureSpec(b.wPx, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(b.hPx, View.MeasureSpec.EXACTLY));
          v.layout(0, 0, b.wPx, b.hPx);
          walk(c, v, 0, 0, b.wPx, b.hPx, name, out);
          // essentials must be visible
          if ("study".equals(kind)) {
            View bar = v.findViewById(R.id.rjw_s_bar);
            if (cfg.showProgressBar && (bar == null || bar.getVisibility() != View.VISIBLE || bar.getHeight() <= 0)) out.append(name).append(": progress bar is hidden\n");
            View time = v.findViewById(R.id.rjw_s_time), goal = v.findViewById(R.id.rjw_s_goal);
            if (time == null || time.getVisibility() != View.VISIBLE || goal == null || goal.getVisibility() != View.VISIBLE) out.append(name).append(": study time / goal hidden\n");
          } else if ("subject".equals(kind)) {
            View row = v.findViewById(R.id.rjw_j_row1);
            if (row == null || row.getVisibility() != View.VISIBLE) out.append(name).append(": no subject row visible\n");
            else if (hDp >= 90) {
              // "fill the space": the content block must cover most of the widget, not float in empty space
              int[] rowIds = {R.id.rjw_j_row1, R.id.rjw_j_row2, R.id.rjw_j_row3, R.id.rjw_j_row4, R.id.rjw_j_row5};
              float spanTop = absTop(row), spanBottom = 0f;
              View header = v.findViewById(R.id.rjw_j_header);
              if (header != null && header.getVisibility() == View.VISIBLE) spanTop = Math.min(spanTop, absTop(header));
              for (int rid : rowIds) {
                View r = v.findViewById(rid);
                if (r != null && r.getVisibility() == View.VISIBLE) spanBottom = Math.max(spanBottom, absTop(r) + r.getHeight());
              }
              float empty = 1f - (spanBottom - spanTop) / b.hPx;
              if (empty > 0.42f) out.append(name).append(": subject content leaves ").append(Math.round(empty * 100)).append("% of the widget empty\n");
            }
          } else if ("exam".equals(kind)) {
            View t = v.findViewById(R.id.rjw_e_title), d = v.findViewById(R.id.rjw_e_days);
            if (t == null || t.getVisibility() != View.VISIBLE || d == null || d.getVisibility() != View.VISIBLE) out.append(name).append(": exam title / countdown hidden\n");
          } else if ("focus".equals(kind)) {
            View t = v.findViewById(R.id.rjw_f_timer);
            if (t == null || t.getVisibility() != View.VISIBLE) out.append(name).append(": focus timer hidden\n");
          }
          if (save) {
            Bitmap bm = Bitmap.createBitmap(b.wPx, b.hPx, Bitmap.Config.ARGB_8888);
            v.draw(new Canvas(bm));
            shot.set(bm);
          }
        } catch (Throwable t) {
          err.set(t);
        }
      }
    });
    if (err.get() != null) return name + ": " + err.get() + "\n";
    if (shot.get() != null) save(name, shot.get());
    return out.toString();
  }

  private static float absTop(View v) {
    float y = 0f;
    View cur = v;
    while (cur != null) {
      y += cur.getTop();
      Object parent = cur.getParent();
      cur = parent instanceof View ? (View) parent : null;
    }
    return y;
  }

  private Context scaled(float fontScale, int densityDpi) {
    Configuration conf = new Configuration(ctx.getResources().getConfiguration());
    conf.fontScale = fontScale;
    if (densityDpi > 0) conf.densityDpi = densityDpi;
    return ctx.createConfigurationContext(conf);
  }

  @Test
  public void noTextIsCutAtAnySize() throws Exception {
    ctx = InstrumentationRegistry.getInstrumentation().getTargetContext();
    outDir = new File(ctx.getExternalFilesDir(null), "widget-shots");
    outDir.mkdirs();
    ctx.getSharedPreferences(WidgetRenderer.PREFS, Context.MODE_PRIVATE).edit().putString(WidgetRenderer.KEY_DATA, payload()).commit();

    String[] kinds = {"study", "subject", "exam", "focus"};
    int[][] widths = {{150, 194, 250, 338, 400}, {170, 194, 250, 338, 400}, {170, 250, 338, 400}, {110, 140, 169, 254, 338}};
    int[] heights = {66, 72, 90, 110, 140, 176, 220, 273, 340};
    float[] fonts = {1.0f, 1.3f};
    int[] dpis = {0, 320, 560}; // 0 = the emulator's own density
    StringBuilder all = new StringBuilder();
    int count = 0;
    for (int k = 0; k < kinds.length; k++) {
      for (float fs : fonts) {
        for (int dpi : dpis) {
          Context c = scaled(fs, dpi);
          for (int w : widths[k]) {
            for (int h : heights) {
              String name = kinds[k] + "_" + w + "x" + h + "_fs" + (int) (fs * 10) + "_d" + dpi;
              // keep a gallery of the sizes that matter on a real phone (338dp = 4 columns, 194dp = 2 columns)
              boolean keep = dpi == 0 && (w == 338 || w == 194 || w == 169) && (h == 72 || h == 176 || h == 273) && fs > 1.05f;
              all.append(inspect(c, kinds[k], w, h, "{}", name, keep));
              count++;
            }
          }
        }
      }
    }
    // One subject selected (the common case): the row must grow to use the space instead of leaving it empty.
    JSONObject one = WidgetRenderer.merge(WidgetRenderer.readData(ctx), new JSONObject().put("widgetSubjectIds", new JSONArray().put("s1")));
    for (float fs : fonts) {
      Context c = scaled(fs, 0);
      for (int w : new int[] {170, 194, 250, 338, 400}) {
        for (int h : new int[] {66, 72, 90, 110, 140, 171, 220, 273, 340}) {
          String name = "one_" + w + "x" + h + "_fs" + (int) (fs * 10);
          boolean keep = fs > 1.05f && (w == 338 || w == 194) && (h == 72 || h == 171 || h == 273);
          all.append(inspect(c, "subject", w, h, "{}", name, keep, one));
          count++;
        }
      }
    }
    String report = all.toString();
    File f = new File(outDir, "fit-report.txt");
    FileOutputStream fos = new FileOutputStream(f);
    try { fos.write((count + " renders\n" + report).getBytes("UTF-8")); } finally { fos.close(); }
    try {
      shell("mkdir -p /data/local/tmp/widget-shots");
      shell("cp -r " + outDir.getAbsolutePath() + "/. /data/local/tmp/widget-shots/");
      shell("chmod -R a+rX /data/local/tmp/widget-shots");
    } catch (Throwable t) {
      report += "copy-out: " + t + "\n";
    }
    String shown = report.length() > 6000 ? report.substring(0, 6000) + "\n... (" + report.split("\n").length + " problems in total)" : report;
    assertEquals("Fit problems (" + report.split("\n").length + " lines):\n" + shown, 0, report.length());
  }

}
