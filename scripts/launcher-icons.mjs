#!/usr/bin/env node
/**
 * Launcher-icon gallery → Android resources + manifest aliases.
 *
 * Android cannot swap an installed app's launcher icon for an arbitrary picture; the only supported way
 * (used by Telegram forks such as Niagram and by ReVanced's branding patches) is to ship every icon inside the
 * APK as its own <activity-alias> and switch which alias is enabled at runtime with
 * PackageManager.setComponentEnabledSetting(). This script reads src/platform/launcherIcons.json (the single
 * source of truth, shared with the in-app picker) and produces, for every icon:
 *   - an adaptive icon (background colour + vector foreground + monochrome layer for themed icons),
 *   - a legacy fallback for Android 7.x, a matching splash theme / splash drawable,
 *   - the <activity-alias> entry (only the default one enabled), moved off MainActivity's launcher filter.
 *
 * Usage: node scripts/launcher-icons.mjs <androidProjectDir>        (run by scripts/android-prepare.sh)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ICONS_FILE = path.join(ROOT, 'src/platform/launcherIcons.json');
export const ALIAS_PREFIX = 'app.rjtracker.pro.icon_';
export const aliasName = id => `${ALIAS_PREFIX}${id}`;

const ID_RE = /^[a-z][a-z0-9]{1,19}$/;
const HEX_RE = /^#[0-9A-Fa-f]{6}$/;
const PATH_RE = /^[MmLlHhVvCcSsQqTtAaZz0-9eE+\-., ]+$/;

export function loadIcons(file = ICONS_FILE) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  validate(data);
  return data;
}

/** Throws one Error listing every problem, so a bad edit is fixed in a single pass. */
export function validate(data) {
  const errs = [];
  const icons = Array.isArray(data?.icons) ? data.icons : [];
  const glyphs = data?.glyphs && typeof data.glyphs === 'object' ? data.glyphs : {};
  if (!icons.length) errs.push('icons[] is empty');
  const seen = new Set();
  for (const ic of icons) {
    const w = `icon "${ic?.id}"`;
    if (!ID_RE.test(ic?.id ?? '')) errs.push(`${w}: id must match ${ID_RE}`);
    if (seen.has(ic?.id)) errs.push(`${w}: duplicate id`);
    seen.add(ic?.id);
    if (!ic?.label || typeof ic.label !== 'string') errs.push(`${w}: label missing`);
    if (!HEX_RE.test(ic?.bg ?? '')) errs.push(`${w}: bg must be #RRGGBB`);
    if (!HEX_RE.test(ic?.fg ?? '')) errs.push(`${w}: fg must be #RRGGBB`);
    if (!glyphs[ic?.glyph]) errs.push(`${w}: unknown glyph "${ic?.glyph}"`);
  }
  for (const f of data?.fields ?? []) if (!HEX_RE.test(f)) errs.push(`fields: "${f}" must be #RRGGBB`);
  if (!seen.has(data?.default)) errs.push(`default "${data?.default}" is not an icon id`);
  const def = icons.find(i => i.id === data?.default);
  if (def?.hidden) errs.push('the default icon cannot be hidden');
  for (const [name, g] of Object.entries(glyphs)) {
    if (!Array.isArray(g.paths) || !g.paths.length) { errs.push(`glyph "${name}": paths[] is empty`); continue; }
    for (const p of g.paths) {
      if (typeof p.d !== 'string' || !PATH_RE.test(p.d)) errs.push(`glyph "${name}": invalid path data`);
      if (p.stroke != null && !(p.stroke > 0)) errs.push(`glyph "${name}": stroke must be > 0`);
      if (p.alpha != null && !(p.alpha >= 0 && p.alpha <= 1)) errs.push(`glyph "${name}": alpha must be 0..1`);
    }
    const t = g.transform;
    if (t && !['s', 'tx', 'ty'].every(k => Number.isFinite(t[k]))) errs.push(`glyph "${name}": transform needs numeric s, tx, ty`);
  }
  if (errs.length) throw new Error(`launcherIcons.json is invalid:\n - ${errs.join('\n - ')}`);
}

// ── colour helpers ───────────────────────────────────────────────────────────
const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const hex = c => '#' + c.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('').toUpperCase();
const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * t)); };
const luminance = h => { const [r, g, b] = rgb(h).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = n => String(+Number(n).toFixed(4));

const ANDROID_NS = 'xmlns:android="http://schemas.android.com/apk/res/android"';
const XML_HEAD = '<?xml version="1.0" encoding="utf-8"?>\n';

// ── per-resource builders (pure → easy to test) ──────────────────────────────
/** 108x108 VectorDrawable of one glyph in one colour. */
export function vectorXml(glyph, color) {
  const pad = glyph.transform ? '        ' : '    ';
  const paths = glyph.paths.map(p => {
    const hasStroke = p.stroke != null;
    const attrs = [`android:pathData="${esc(p.d)}"`];
    if (hasStroke) {
      attrs.push(`android:strokeColor="${color}"`, `android:strokeWidth="${num(p.stroke)}"`, 'android:strokeLineCap="round"', 'android:strokeLineJoin="round"');
    }
    if (p.fill === true || !hasStroke) {
      attrs.push(`android:fillColor="${color}"`);
      if (p.alpha != null && p.alpha !== 1) attrs.push(`android:fillAlpha="${num(p.alpha)}"`);
    }
    return `${pad}<path\n${attrs.map(a => `${pad}    ${a}`).join('\n')} />`;
  }).join('\n');
  const t = glyph.transform;
  const body = t
    ? `    <group\n        android:scaleX="${num(t.s)}"\n        android:scaleY="${num(t.s)}"\n        android:translateX="${num(t.tx)}"\n        android:translateY="${num(t.ty)}">\n${paths}\n    </group>`
    : paths;
  return `${XML_HEAD}<vector ${ANDROID_NS}\n    android:width="108dp"\n    android:height="108dp"\n    android:viewportWidth="108"\n    android:viewportHeight="108">\n${body}\n</vector>\n`;
}

export function adaptiveXml(ic) {
  return `${XML_HEAD}<adaptive-icon ${ANDROID_NS}>\n    <background android:drawable="@color/rj_icon_${ic.id}_bg" />\n    <foreground android:drawable="@drawable/rj_icon_${ic.id}_fg" />\n    <monochrome android:drawable="@drawable/rj_glyph_${ic.glyph}_mono" />\n</adaptive-icon>\n`;
}

/** Android 7.x has no adaptive icons: a plain tile with the same artwork. */
export function legacyXml(ic, round) {
  const shape = round
    ? '<shape android:shape="oval">'
    : '<shape android:shape="rectangle">';
  const corners = round ? '' : '\n            <corners android:radius="24dp" />';
  return `${XML_HEAD}<layer-list ${ANDROID_NS}>\n    <item>\n        ${shape}\n            <solid android:color="@color/rj_icon_${ic.id}_bg" />${corners}\n        </shape>\n    </item>\n    <item android:drawable="@drawable/rj_icon_${ic.id}_fg" />\n</layer-list>\n`;
}

export function splashXml(ic) {
  return `${XML_HEAD}<!-- Launch background for the "${esc(ic.label)}" icon (Android < 12 and the gap before the web splash). -->\n<layer-list ${ANDROID_NS}>\n    <item>\n        <shape android:shape="rectangle">\n            <gradient\n                android:angle="270"\n                android:startColor="${mix(ic.bg, '#FFFFFF', 0.08)}"\n                android:endColor="${mix(ic.bg, '#000000', 0.28)}" />\n        </shape>\n    </item>\n    <item\n        android:width="168dp"\n        android:height="168dp"\n        android:gravity="center"\n        android:drawable="@drawable/rj_icon_${ic.id}_fg" />\n</layer-list>\n`;
}

/** Colour-only launch-screen styles: every design's background plus the extra neutrals/hues in "fields". */
export function splashFields(data) {
  return [...new Set([...data.icons.map(i => i.bg), ...(data.fields ?? [])].map(c => c.toUpperCase()))];
}

export const BLANK_SPLASH_ICON = `${XML_HEAD}<!-- Fully transparent splash icon, for the colour-only launch styles. -->
<vector ${ANDROID_NS}
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
    <path
        android:pathData="M0,0h1v1h-1z"
        android:fillColor="#00000000" />
</vector>
`;

/** Styles are looked up by NAME at runtime (setSplashScreenTheme), which resource shrinking cannot see: keep them. */
export const KEEP_XML = `${XML_HEAD}<resources xmlns:tools="http://schemas.android.com/tools"
    tools:keep="@style/RJLaunch_*,@style/RJField_*,@drawable/rj_splash_blank,@drawable/rj_icon_*,@drawable/rj_glyph_*,@mipmap/rj_icon_*,@color/rj_icon_*" />
`;

export function valuesXml(icons, fields = []) {
  const colors = icons.map(ic => `    <color name="rj_icon_${ic.id}_bg">${ic.bg.toUpperCase()}</color>`).join('\n');
  const styles = icons.map(ic => {
    const light = luminance(ic.bg) > 0.55;
    return `    <style name="RJLaunch_${ic.id}" parent="AppTheme.NoActionBarLaunch">\n        <item name="windowSplashScreenBackground">@color/rj_icon_${ic.id}_bg</item>\n        <item name="windowSplashScreenAnimatedIcon">@drawable/rj_icon_${ic.id}_fg</item>\n        <item name="windowSplashScreenIconBackgroundColor">@color/rj_icon_${ic.id}_bg</item>\n        <item name="android:background">@drawable/rj_icon_${ic.id}_splash</item>${light ? '\n        <item name="android:windowLightStatusBar">true</item>' : ''}\n    </style>`;
  }).join('\n');
  const fieldStyles = fields.map(hexColor => {
    const light = luminance(hexColor) > 0.55;
    return `    <style name="RJField_${hexColor.slice(1)}" parent="AppTheme.NoActionBarLaunch">\n        <item name="windowSplashScreenBackground">${hexColor}</item>\n        <item name="windowSplashScreenAnimatedIcon">@drawable/rj_splash_blank</item>\n        <item name="windowSplashScreenIconBackgroundColor">${hexColor}</item>\n        <item name="android:background">${hexColor}</item>${light ? '\n        <item name="android:windowLightStatusBar">true</item>' : ''}\n    </style>`;
  }).join('\n');
  return `${XML_HEAD}<!-- GENERATED by scripts/launcher-icons.mjs from src/platform/launcherIcons.json — do not edit. -->\n<resources>\n${colors}\n\n${styles}\n\n${fieldStyles}\n</resources>\n`;
}

/** Every generated resource as { 'values/x.xml': '<xml…>' } (the default icon keeps the project's own resources). */
export function buildResources(data) {
  const extra = data.icons.filter(i => i.id !== data.default);
  const out = {
    'values/rj_launcher_icons.xml': valuesXml(extra, splashFields(data)),
    'drawable/rj_splash_blank.xml': BLANK_SPLASH_ICON,
    'raw/rj_keep.xml': KEEP_XML,
  };
  for (const g of new Set(extra.map(i => i.glyph))) {
    out[`drawable/rj_glyph_${g}_mono.xml`] = vectorXml(data.glyphs[g], '#000000');
  }
  for (const ic of extra) {
    out[`drawable/rj_icon_${ic.id}_fg.xml`] = vectorXml(data.glyphs[ic.glyph], ic.fg.toUpperCase());
    out[`drawable/rj_icon_${ic.id}_splash.xml`] = splashXml(ic);
    out[`mipmap/rj_icon_${ic.id}.xml`] = legacyXml(ic, false);
    out[`mipmap/rj_icon_${ic.id}_round.xml`] = legacyXml(ic, true);
    out[`mipmap-anydpi-v26/rj_icon_${ic.id}.xml`] = adaptiveXml(ic);
    out[`mipmap-anydpi-v26/rj_icon_${ic.id}_round.xml`] = adaptiveXml(ic);
  }
  return out;
}

// ── manifest ─────────────────────────────────────────────────────────────────
export function aliasXml(ic, isDefault) {
  const icon = isDefault ? '@mipmap/ic_launcher' : `@mipmap/rj_icon_${ic.id}`;
  const round = isDefault ? '@mipmap/ic_launcher_round' : `@mipmap/rj_icon_${ic.id}_round`;
  const theme = isDefault ? '' : `\n            android:theme="@style/RJLaunch_${ic.id}"`;
  return `        <activity-alias
            android:name="${aliasName(ic.id)}"
            android:targetActivity=".MainActivity"
            android:enabled="${isDefault}"
            android:exported="true"
            android:icon="${icon}"
            android:roundIcon="${round}"${theme}>
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity-alias>`;
}

const MAIN_ACTIVITY_RE = /<activity\b(?:(?!<\/?activity\b)[\s\S])*?android:name="\.MainActivity"[\s\S]*?<\/activity>/;
// Removes each alias together with the blank line/indent BEFORE it, so whatever follows keeps its own indentation.
const OUR_ALIAS_RE = new RegExp(`\\n*[ \\t]*<activity-alias\\b[^>]*android:name="${ALIAS_PREFIX.replace(/\./g, '\\.')}[a-z0-9]+"[\\s\\S]*?</activity-alias>`, 'g');

/**
 * Moves the MAIN/LAUNCHER filter from MainActivity onto one alias per icon. Idempotent: re-running replaces our
 * aliases instead of duplicating them. Throws if the result is not exactly one enabled launcher entry.
 */
export function patchManifest(xml, data) {
  const icons = data.icons;
  let m = xml.replace(OUR_ALIAS_RE, '');
  const block = m.match(MAIN_ACTIVITY_RE);
  if (!block) throw new Error('MainActivity <activity> block not found in AndroidManifest.xml');
  const original = block[0];
  const stripped = original.replace(/[ \t]*<intent-filter>(?:(?!<\/intent-filter>)[\s\S])*?<\/intent-filter>[ \t]*\n?/g, f =>
    f.includes('android.intent.action.MAIN') && f.includes('android.intent.category.LAUNCHER') ? '' : f);
  const aliases = icons.map(ic => aliasXml(ic, ic.id === data.default)).join('\n\n');
  m = m.replace(original, `${stripped}\n\n${aliases}`);

  // verification — fail the build instead of shipping an app with no (or two) launcher icons
  const mainAfter = m.match(MAIN_ACTIVITY_RE)?.[0] ?? '';
  const ours = [...m.matchAll(/<activity-alias\b[\s\S]*?<\/activity-alias>/g)].map(x => x[0]).filter(a => a.includes(ALIAS_PREFIX));
  if (/android\.intent\.category\.LAUNCHER/.test(mainAfter)) throw new Error('MainActivity still has a LAUNCHER filter');
  if (ours.length !== icons.length) throw new Error(`expected ${icons.length} icon aliases, found ${ours.length}`);
  const enabled = ours.filter(a => /android:enabled="true"/.test(a));
  if (enabled.length !== 1 || !enabled[0].includes(aliasName(data.default))) throw new Error('exactly one alias (the default) must start enabled');
  return m;
}

// ── CLI ──────────────────────────────────────────────────────────────────────
function main(androidDir) {
  const data = loadIcons();
  const resDir = path.join(androidDir, 'app/src/main/res');
  const manifestPath = path.join(androidDir, 'app/src/main/AndroidManifest.xml');
  if (!fs.existsSync(manifestPath)) throw new Error(`${manifestPath} not found — run "npx cap add android" first`);
  // clear what an earlier run generated, so a removed/renamed design cannot linger
  for (const f of ['drawable', 'mipmap', 'mipmap-anydpi-v26', 'values', 'raw']) {
    const dir = path.join(resDir, f);
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      if (/^rj_(icon|glyph)_.*\.xml$/.test(name) || name === 'rj_launcher_icons.xml' || name === 'rj_splash_blank.xml' || name === 'rj_keep.xml') fs.rmSync(path.join(dir, name));
    }
  }
  const files = buildResources(data);
  for (const [rel, body] of Object.entries(files)) {
    const dest = path.join(resDir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, body);
  }
  fs.writeFileSync(manifestPath, patchManifest(fs.readFileSync(manifestPath, 'utf8'), data));
  console.log(`Launcher icons: ${data.icons.length} designs (${Object.keys(files).length} resources), default "${data.default}" enabled.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv[2] || 'android'); }
  catch (e) { console.error(`::error::${e.message}`); process.exit(1); }
}
