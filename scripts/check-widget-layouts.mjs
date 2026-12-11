#!/usr/bin/env node
/**
 * Widget layout guard.
 *
 * Home-screen widgets are RemoteViews: the launcher inflates them in ITS process and refuses any view class that
 * is not on a short allow-list. One stray <Space> or <View> and the whole widget silently stays blank / shows a
 * loading spinner (that is exactly the "white main widget" bug). This script fails the build before that can ship.
 * It also cross-checks that every R.id / R.layout / R.drawable the widget Java code uses really exists.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const res = path.join(root, 'android-res');

// https://developer.android.com/reference/android/widget/RemoteViews
export const REMOTEVIEWS_ALLOWED = new Set([
  'FrameLayout', 'LinearLayout', 'RelativeLayout', 'GridLayout',
  'AnalogClock', 'Button', 'Chronometer', 'ImageButton', 'ImageView', 'ProgressBar', 'TextClock', 'TextView',
  'ViewFlipper', 'ListView', 'GridView', 'StackView', 'AdapterViewFlipper',
]);

const read = (p) => fs.readFileSync(p, 'utf8');
const stripComments = (xml) => xml.replace(/<!--[\s\S]*?-->/g, '');

export function checkWidgetLayouts() {
  const problems = [];
  const layoutDir = path.join(res, 'layout');
  const layouts = fs.readdirSync(layoutDir).filter(f => /^rj_widget_.*\.xml$/.test(f));
  if (layouts.length === 0) problems.push('no rj_widget_*.xml layouts found');

  const ids = new Set();
  const layoutNames = new Set(fs.readdirSync(layoutDir).map(f => f.replace(/\.xml$/, '')));
  for (const f of fs.readdirSync(layoutDir)) {
    for (const m of read(path.join(layoutDir, f)).matchAll(/@\+id\/([A-Za-z0-9_]+)/g)) ids.add(m[1]);
  }

  for (const f of layouts) {
    const xml = stripComments(read(path.join(layoutDir, f)));
    for (const m of xml.matchAll(/<([A-Za-z][\w.]*)[\s>/]/g)) {
      if (!REMOTEVIEWS_ALLOWED.has(m[1])) {
        problems.push(`${f}: <${m[1]}> is not allowed in RemoteViews — the widget would never render (use FrameLayout/LinearLayout/TextView/ImageView)`);
      }
    }
  }

  // Java → resources cross-check
  const javaFiles = fs.readdirSync(path.join(res, 'java')).filter(f => /^(Widget|Study|Subject|Exam|Focus).*\.java$/.test(f));
  const drawables = new Set(fs.readdirSync(path.join(res, 'drawable')).map(f => f.replace(/\.[^.]+$/, '')));
  const mipmaps = new Set();
  for (const d of fs.readdirSync(res).filter(n => n.startsWith('mipmap'))) {
    for (const f of fs.readdirSync(path.join(res, d))) mipmaps.add(f.replace(/\.[^.]+$/, ''));
  }
  for (const f of javaFiles) {
    const java = read(path.join(res, 'java', f));
    for (const m of java.matchAll(/R\.id\.(rjw_[A-Za-z0-9_]+)/g)) {
      if (!ids.has(m[1])) problems.push(`${f}: R.id.${m[1]} is not defined in any layout`);
    }
    for (const m of java.matchAll(/R\.layout\.([A-Za-z0-9_]+)/g)) {
      if (!layoutNames.has(m[1])) problems.push(`${f}: R.layout.${m[1]} does not exist`);
    }
    for (const m of java.matchAll(/R\.drawable\.([A-Za-z0-9_]+)/g)) {
      if (!drawables.has(m[1])) problems.push(`${f}: R.drawable.${m[1]} does not exist`);
    }
    for (const m of java.matchAll(/R\.mipmap\.([A-Za-z0-9_]+)/g)) {
      if (!mipmaps.has(m[1]) && !/ic_launcher/.test(m[1])) problems.push(`${f}: R.mipmap.${m[1]} does not exist`);
    }
  }

  // widget info XML → layouts
  const xmlDir = path.join(res, 'xml');
  for (const f of fs.readdirSync(xmlDir).filter(n => /^rj_.*widget_info\.xml$/.test(n))) {
    const xml = read(path.join(xmlDir, f));
    for (const attr of ['initialLayout', 'previewLayout']) {
      const m = xml.match(new RegExp(`android:${attr}="@layout/([A-Za-z0-9_]+)"`));
      if (attr === 'initialLayout' && !m) problems.push(`${f}: missing android:initialLayout`);
      if (m && !layoutNames.has(m[1])) problems.push(`${f}: android:${attr} points to missing layout ${m[1]}`);
    }
  }
  return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problems = checkWidgetLayouts();
  if (problems.length) {
    console.error('Widget layout check FAILED:\n' + problems.map(p => '  - ' + p).join('\n'));
    process.exit(1);
  }
  console.log('Widget layout check passed (all widget layouts are RemoteViews-safe).');
}
