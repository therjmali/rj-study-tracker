import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTs, closeLoader } from './_load.mjs';
import { REMOTEVIEWS_ALLOWED } from '../scripts/check-widget-layouts.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const pickerMod = await loadTs('src/components/shared/DurationPicker.tsx');
after(closeLoader);

function assertRemoteViewsSafe(xml, label) {
  const stack = [];
  const body = xml.replace(/<\?xml[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '');
  for (const m of body.matchAll(/<(\/?)([A-Za-z][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g)) {
    const [, close, tag, , selfClose] = m;
    assert.ok(REMOTEVIEWS_ALLOWED.has(tag), `${label}: tag <${tag}> is not allowed in Android RemoteViews`);
    if (selfClose) continue;
    if (close) assert.equal(stack.pop(), tag, `${label}: unbalanced </${tag}>`);
    else stack.push(tag);
  }
  assert.deepEqual(stack, [], `${label}: unclosed XML tags`);
}

test('formatAutoDuration automatically converts minutes to readable duration strings', () => {
  const { formatAutoDuration } = pickerMod;
  assert.equal(formatAutoDuration(0), '0 min');
  assert.equal(formatAutoDuration(30), '30 min');
  assert.equal(formatAutoDuration(60), '1 h');
  assert.equal(formatAutoDuration(70), '1 h 10 min');
  assert.equal(formatAutoDuration(90), '1 h 30 min');
  assert.equal(formatAutoDuration(120), '2 h');
  assert.equal(formatAutoDuration(155), '2 h 35 min');
});

test('DurationPicker has no manual Set button and syncs typed minutes live', () => {
  const picker = read('src/components/shared/DurationPicker.tsx');
  assert.doesNotMatch(picker, />\s*Set\s*</, 'DurationPicker must not render a manual Set button');
  assert.match(picker, /handleDraftChange[\s\S]*?onChange\(clamp\(bounded\)\)/, 'typed minutes sync immediately via onChange');
  assert.match(picker, /formatAutoDuration\(/, 'displays live human-readable duration');

  const timerHook = read('src/hooks/useGlobalTimer.ts');
  assert.match(timerHook, /setCustomMinutes:\s*\(v\)[\s\S]*?setLength\(c,\s*cleaned\)/, 'countdown customMinutes syncs timer length immediately');
  const focusTimer = read('src/components/FocusTimer.tsx');
  assert.match(focusTimer, /formatAutoDuration\(/, 'FocusTimer shows readable countdown duration');
});

test('Android notification layouts are RemoteViews-safe and never render a duplicate inner logo', () => {
  for (const rel of ['android-res/layout/rj_notif_collapsed.xml', 'android-res/layout/rj_notif_expanded.xml']) {
    const xml = read(rel);
    assertRemoteViewsSafe(xml, rel);
    assert.doesNotMatch(xml, /rj_icon/, `${rel}: must not declare duplicate inner rj_icon ImageView`);
  }
});

test('NativeNotifier builds live timer cards with a single user-configured icon and zero duplicate setLargeIcon', () => {
  const src = read('android-res/java/NativeNotifier.java');
  assert.doesNotMatch(src, /R\.id\.rj_icon/, 'NativeNotifier must not bind removed rj_icon view');

  for (const sym of [
    'KEY_ICON_GALLERY', 'KEY_ICON_PRESET', 'KEY_ICON_GLYPH', 'KEY_ICON_BG',
    'smallIconRes', 'resolveAccent', 'isCustomGalleryPhoto',
  ]) {
    assert.ok(src.includes(sym), `NativeNotifier missing ${sym}`);
  }

  const start = src.indexOf('private static Notification buildRich(');
  assert.ok(start > 0, 'buildRich method exists');
  const nextMethod = src.indexOf('\n  private static ', start + 1);
  const buildRichBody = src.slice(start, nextMethod > start ? nextMethod : undefined);
  assert.doesNotMatch(buildRichBody, /\.setLargeIcon\(/, 'live timer buildRich must not duplicate the launcher icon via setLargeIcon');
});

test('Custom gallery app icon works end-to-end across web settings, TopHeader, WidgetLivePreview, and MainActivity', () => {
  const appIconTs = read('src/platform/appIcon.ts');
  for (const sym of [
    'rj-app-custom-photo-v1', '12 * 1024 * 1024', 'getSavedCustomPhoto',
    'clearSavedCustomPhoto', 'useSavedCustomPhoto', 'canPinCustomShortcut', 'pinCustomShortcut',
  ]) {
    assert.ok(appIconTs.includes(sym), `appIcon.ts missing ${sym}`);
  }

  const panel = read('src/components/platform/AppIconPanel.tsx');
  assert.match(panel, /__custom__/);
  assert.match(panel, /accept="image\/\*"/);
  assert.match(panel, /My Photo/);

  const topHeader = read('src/components/layout/TopHeader.tsx');
  assert.match(topHeader, /suppressCustom=\{Boolean\(customIcon\?\.preset\)\s*&&\s*logoDuplicatesAvatar\}/);

  const widgetPreview = read('src/components/widgets/WidgetLivePreview.tsx');
  assert.match(widgetPreview, /useAppIcon/);

  const mainActivity = read('android-res/MainActivity.java');
  assert.match(mainActivity, /import android\.graphics\.Color;/);
  assert.match(mainActivity, /import android\.graphics\.drawable\.Icon;/);
  assert.match(mainActivity, /setCustomIconMeta\(/);
  assert.match(mainActivity, /canPinCustomShortcut\(/);
  assert.match(mainActivity, /pinCustomShortcut\(/);
});
