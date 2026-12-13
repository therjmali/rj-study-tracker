package app.rjtracker.pro;

import android.content.Context;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.util.DisplayMetrics;
import android.util.TypedValue;

/**
 * Measures text the way a TextView will draw it (same system font, same sp scaling, same letter spacing) so the
 * widget layouts can pick the variant that FITS — "0 / 3 Topics" → "0 / 3", "RJ TRACKER PRO" → hidden — instead of
 * letting Android cut words with "…", and can decide up-front which parts fit vertically (the progress bar always wins).
 */
final class WidgetFit {
  final DisplayMetrics dm;
  final float density;
  private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);

  WidgetFit(Context ctx) {
    dm = ctx.getResources().getDisplayMetrics();
    density = dm.density;
  }

  float dp(float v) {
    return v * density;
  }

  float spPx(float sp) {
    return TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp, dm);
  }

  private void setup(float sp, boolean bold, float letterSpacingEm) {
    paint.setTypeface(bold ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT);
    paint.setTextSize(spPx(sp));
    paint.setLetterSpacing(letterSpacingEm);
  }

  /** Width in px (with a small safety margin for hinting differences between this Paint and the TextView). */
  float width(String s, float sp, boolean bold, float letterSpacingEm) {
    if (s == null || s.isEmpty()) return 0f;
    setup(sp, bold, letterSpacingEm);
    return paint.measureText(s) * 1.04f + dp(1.5f);
  }

  /** One text line's height in px for a TextView with includeFontPadding=false. */
  float lineHeight(float sp, boolean bold) {
    setup(sp, bold, 0f);
    Paint.FontMetrics fm = paint.getFontMetrics();
    return (fm.descent - fm.ascent) + dp(1.5f);
  }

  /** First variant that fits in maxPx, or null when none does. */
  String first(String[] variants, float sp, boolean bold, float letterSpacingEm, float maxPx) {
    if (variants == null) return null;
    for (String v : variants) {
      if (v == null || v.isEmpty()) continue;
      if (width(v, sp, bold, letterSpacingEm) <= maxPx) return v;
    }
    return null;
  }

  /** Cuts {@code s} to fit maxPx with a trailing "…" (only used for free text such as topic names). */
  String truncate(String s, float sp, boolean bold, float maxPx) {
    if (s == null) return "";
    if (width(s, sp, bold, 0f) <= maxPx) return s;
    String t = s;
    while (t.length() > 1 && width(t + "\u2026", sp, bold, 0f) > maxPx) t = t.substring(0, t.length() - 1);
    return t.trim() + "\u2026";
  }

  /** How many lines {@code s} needs in a column of colPx (capped). */
  int lines(String s, float sp, boolean bold, float colPx, int cap) {
    if (s == null || s.isEmpty() || colPx <= 0) return 1;
    int n = (int) Math.ceil(width(s, sp, bold, 0f) / colPx);
    return Math.max(1, Math.min(cap, n));
  }

  /** Scaled font size with a readable floor. */
  static float sz(float base, float scale, float min) {
    return Math.max(min, base * scale);
  }

  static String join(String sep, String... parts) {
    StringBuilder sb = new StringBuilder();
    for (String p : parts) {
      if (p == null || p.isEmpty()) continue;
      if (sb.length() > 0) sb.append(sep);
      sb.append(p);
    }
    return sb.toString();
  }

  /** "RJ TRACKER PRO" → ["RJ TRACKER PRO", "RJ TRACKER"]; shorter variants are only offered when still meaningful. */
  static String[] titleVariants(String title) {
    String t = title == null ? "" : title.trim();
    if (t.isEmpty()) return new String[0];
    String[] words = t.split("\\s+");
    java.util.ArrayList<String> out = new java.util.ArrayList<String>();
    out.add(t);
    for (int n = words.length - 1; n >= 1; n--) {
      StringBuilder sb = new StringBuilder();
      for (int i = 0; i < n; i++) { if (i > 0) sb.append(' '); sb.append(words[i]); }
      String cand = sb.toString();
      if (cand.length() >= 6 && !out.contains(cand)) out.add(cand);
    }
    return out.toArray(new String[0]);
  }
}
