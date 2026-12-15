import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTs, closeLoader } from './_load.mjs';
import {
  ALIAS_PREFIX, aliasName, buildResources, loadIcons, patchManifest, validate, valuesXml,
} from '../scripts/launcher-icons.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = await loadTs('src/platform/launcherIcons.ts');
after(closeLoader);

const data = loadIcons();
const nonDefault = data.icons.filter(i => i.id !== data.default);

/** Capacitor 8's generated manifest, plus a deep-link filter to prove unrelated filters survive. */
const TEMPLATE = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <application
        android:icon="@mipmap/ic_launcher"
        android:roundIcon="@mipmap/ic_launcher_round"
        android:theme="@style/AppTheme">

        <activity
            android:name=".MainActivity"
            android:label="@string/title_activity_main"
            android:theme="@style/AppTheme.NoActionBarLaunch"
            android:launchMode="singleTask"
            android:exported="true">

            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:scheme="app.rjtracker.pro" />
            </intent-filter>

        </activity>

        <activity android:name=".SubjectWidgetConfigActivity" android:exported="true">
            <intent-filter>
                <action android:name="android.appwidget.action.APPWIDGET_CONFIGURE" />
            </intent-filter>
        </activity>

        <provider android:name="androidx.core.content.FileProvider" android:authorities="\${applicationId}.fileprovider" android:exported="false" />
    </application>
    <uses-permission android:name="android.permission.INTERNET" />
</manifest>
`;

/** Minimal well-formedness check (balanced tags) — enough to catch a broken generator without an XML dependency. */
function assertWellFormed(xml, label) {
  const stack = [];
  const body = xml.replace(/<\?xml[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '');
  for (const m of body.matchAll(/<(\/?)([A-Za-z][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g)) {
    const [, close, name, , selfClose] = m;
    if (selfClose) continue;
    if (close) assert.equal(stack.pop(), name, `${label}: unbalanced </${name}>`);
    else stack.push(name);
  }
  assert.deepEqual(stack, [], `${label}: unclosed tags`);
}

// ── the design list ──────────────────────────────────────────────────────────

test('a shipped icon is never removed or renamed (Android remembers the enabled alias; dropping it would hide the app)', () => {
  // Append-only. To retire a design set "hidden": true in launcherIcons.json instead of deleting it.
  const SHIPPED = ['classic', 'midnight', 'forest', 'ocean', 'royal', 'rose', 'gold', 'paper', 'pulse', 'vital', 'nurse', 'steth', 'library', 'tracker'];
  const ids = data.icons.map(i => i.id);
  for (const id of SHIPPED) assert.ok(ids.includes(id), `icon "${id}" was removed`);
  assert.equal(data.default, 'classic');
});

test('the shipped data is valid, and bad edits are rejected with a clear message', () => {
  assert.doesNotThrow(() => validate(data));
  const clone = () => JSON.parse(JSON.stringify(data));
  const bad = (mut, re) => { const d = clone(); mut(d); assert.throws(() => validate(d), re); };
  bad(d => { d.icons[1].id = d.icons[2].id; }, /duplicate id/);
  bad(d => { d.icons[1].id = 'Bad_Id'; }, /id must match/);
  bad(d => { d.icons[1].bg = 'red'; }, /bg must be #RRGGBB/);
  bad(d => { d.icons[1].glyph = 'nope'; }, /unknown glyph/);
  bad(d => { d.default = 'ghost'; }, /default "ghost"/);
  bad(d => { d.icons[0].hidden = true; }, /default icon cannot be hidden/);
  bad(d => { d.glyphs.cap.paths[0].d = 'M0 0 <script>'; }, /invalid path data/);
  bad(d => { d.glyphs.pulse.paths[0].stroke = 0; }, /stroke must be > 0/);
});

// ── generated resources ──────────────────────────────────────────────────────

test('every non-default icon gets a full resource set; the default keeps the project\'s own launcher resources', () => {
  const files = buildResources(data);
  for (const ic of nonDefault) {
    for (const f of [
      `drawable/rj_icon_${ic.id}_fg.xml`, `drawable/rj_icon_${ic.id}_splash.xml`,
      `mipmap/rj_icon_${ic.id}.xml`, `mipmap/rj_icon_${ic.id}_round.xml`,
      `mipmap-anydpi-v26/rj_icon_${ic.id}.xml`, `mipmap-anydpi-v26/rj_icon_${ic.id}_round.xml`,
      `drawable/rj_glyph_${ic.glyph}_mono.xml`,
    ]) assert.ok(files[f], `missing ${f}`);
  }
  assert.ok(!Object.keys(files).some(f => f.includes(`rj_icon_${data.default}_`)), 'the default icon must not generate resources');
  for (const [f, body] of Object.entries(files)) assertWellFormed(body, f);
});

test('every resource a generated file or alias refers to is defined (no build-time "resource not found")', () => {
  const files = buildResources(data);
  const defined = new Set();
  for (const f of Object.keys(files)) {
    const [dir, file] = f.split('/');
    if (dir === 'values') continue;
    defined.add(`${dir.startsWith('mipmap') ? 'mipmap' : 'drawable'}/${file.replace(/\.xml$/, '')}`);
  }
  for (const m of files['values/rj_launcher_icons.xml'].matchAll(/<(color|style) name="([^"]+)"/g)) defined.add(`${m[1]}/${m[2]}`);
  // resources the project itself provides
  const styles = fs.readFileSync(path.join(root, 'android-res/values/styles.xml'), 'utf8');
  for (const m of styles.matchAll(/<style name="([^"]+)"/g)) defined.add(`style/${m[1]}`);
  for (const n of fs.readdirSync(path.join(root, 'android-res/mipmap-xxxhdpi'))) defined.add(`mipmap/${n.replace(/\.png$/, '')}`);

  const manifest = patchManifest(TEMPLATE, data);
  const sources = [...Object.values(files), manifest];
  let checked = 0;
  for (const src of sources) {
    for (const m of src.matchAll(/@(drawable|mipmap|color|style)\/([A-Za-z0-9_.]+)/g)) {
      assert.ok(defined.has(`${m[1]}/${m[2]}`), `@${m[1]}/${m[2]} is referenced but not defined`);
      checked++;
    }
  }
  assert.ok(checked > nonDefault.length * 6, 'the reference scan should actually find references');
});

test('themed (monochrome) layers are pure black so Android can tint them; foregrounds use the icon colour', () => {
  const files = buildResources(data);
  for (const g of new Set(nonDefault.map(i => i.glyph))) {
    const mono = files[`drawable/rj_glyph_${g}_mono.xml`];
    const colors = new Set([...mono.matchAll(/#[0-9A-Fa-f]{6}/g)].map(m => m[0].toUpperCase()));
    assert.deepEqual([...colors], ['#000000'], `${g} mono layer`);
  }
  for (const ic of nonDefault) {
    const fg = files[`drawable/rj_icon_${ic.id}_fg.xml`];
    const colors = new Set([...fg.matchAll(/#[0-9A-Fa-f]{6}/g)].map(m => m[0].toUpperCase()));
    assert.deepEqual([...colors], [ic.fg.toUpperCase()], `${ic.id} foreground`);
  }
});

test('light launch backgrounds get dark status-bar icons; dark ones do not', () => {
  const v = valuesXml(nonDefault);
  const style = id => v.match(new RegExp(`<style name="RJLaunch_${id}"[\\s\\S]*?</style>`))[0];
  assert.match(style('paper'), /windowLightStatusBar/);
  assert.match(style('nurse'), /windowLightStatusBar/);
  assert.doesNotMatch(style('midnight'), /windowLightStatusBar/);
  assert.doesNotMatch(style('classic'.replace('classic', 'forest')), /windowLightStatusBar/);
});

// ── manifest ─────────────────────────────────────────────────────────────────

test('the manifest ends up with exactly one enabled launcher entry, and MainActivity is no longer a launcher', () => {
  const out = patchManifest(TEMPLATE, data);
  const main = out.match(/<activity\b[^>]*android:name="\.MainActivity"[\s\S]*?<\/activity>/)[0];
  assert.doesNotMatch(main, /category\.LAUNCHER/);
  const aliases = [...out.matchAll(/<activity-alias\b[\s\S]*?<\/activity-alias>/g)].map(m => m[0]);
  assert.equal(aliases.length, data.icons.length);
  const enabled = aliases.filter(a => /android:enabled="true"/.test(a));
  assert.equal(enabled.length, 1);
  assert.ok(enabled[0].includes(aliasName(data.default)));
  for (const a of aliases) {
    assert.match(a, /android:exported="true"/);
    assert.match(a, /android:targetActivity="\.MainActivity"/);
    assert.match(a, /android\.intent\.category\.LAUNCHER/);
  }
  // the default alias reuses the app's existing launcher resources; the others get their own theme
  assert.match(aliases.find(a => a.includes(aliasName(data.default))), /@mipmap\/ic_launcher"/);
  for (const ic of nonDefault) assert.ok(out.includes(`android:theme="@style/RJLaunch_${ic.id}"`));
  assertWellFormed(out, 'AndroidManifest.xml');
});

test('patching is idempotent and leaves unrelated manifest content alone', () => {
  const once = patchManifest(TEMPLATE, data);
  assert.equal(patchManifest(once, data), once, 'second run must not duplicate anything');
  // deep link + widget-config filters + provider + permission all survive
  assert.match(once, /android:scheme="app\.rjtracker\.pro"/);
  assert.match(once, /APPWIDGET_CONFIGURE/);
  assert.match(once, /androidx\.core\.content\.FileProvider/);
  assert.match(once, /android\.permission\.INTERNET/);
  // a design added later is picked up on the next run, nothing else changes
  const more = JSON.parse(JSON.stringify(data));
  more.icons.push({ id: 'extra', label: 'Extra', bg: '#112233', fg: '#FFFFFF', glyph: 'cap' });
  const grown = patchManifest(once, more);
  assert.equal([...grown.matchAll(/<activity-alias\b/g)].length, data.icons.length + 1);
});

test('a manifest without MainActivity fails loudly instead of shipping an app with no launcher icon', () => {
  assert.throws(() => patchManifest('<manifest><application></application></manifest>', data), /MainActivity/);
});

// ── Java ↔ JS ↔ build contract ───────────────────────────────────────────────

test('the Java bridge, the build script and the web layer agree on alias names and ids', () => {
  const java = fs.readFileSync(path.join(root, 'android-res/MainActivity.java'), 'utf8');
  assert.ok(java.includes(`ICON_ALIAS_PREFIX = "${ALIAS_PREFIX}"`), 'MainActivity.java alias prefix differs from scripts/launcher-icons.mjs');
  const idPattern = java.match(/Pattern\.compile\("([^"]+)"\)/)?.[1];
  assert.ok(idPattern, 'Java id pattern not found');
  const re = new RegExp(idPattern);
  for (const ic of data.icons) assert.match(ic.id, re, `Java would reject id "${ic.id}"`);
  for (const name of ['getLauncherIcon', 'setLauncherIcon']) assert.match(java, new RegExp(`@JavascriptInterface\\s+public String ${name}\\(`));
  // the web layer sends the default first, then every shipped id
  assert.equal(mod.LAUNCHER_ICON_IDS[0], data.default);
  assert.deepEqual([...mod.LAUNCHER_ICON_IDS].sort(), data.icons.map(i => i.id).sort());
  // the build script is actually invoked by the Android prepare step
  assert.match(fs.readFileSync(path.join(root, 'scripts/android-prepare.sh'), 'utf8'), /node scripts\/launcher-icons\.mjs android/);
});

test('hidden designs stay installed (native side can still switch away from them) but leave the picker', () => {
  assert.ok(mod.LAUNCHER_ICONS.every(i => !i.hidden));
  assert.equal(mod.LAUNCHER_ICONS.length, data.icons.filter(i => !i.hidden).length);
});

test('the in-app artwork is built from the same data as the Android resources', () => {
  for (const ic of data.icons) {
    const svg = mod.launcherIconSvg(ic, 256);
    assert.match(svg, /^<svg [^>]*viewBox="18 18 72 72"/);
    assert.ok(svg.includes(`fill="${ic.bg}"`), `${ic.id} background`);
    assert.ok(svg.includes(ic.fg), `${ic.id} foreground colour`);
    assertWellFormed(svg, `${ic.id}.svg`);
    const { shapes } = mod.iconShapes(ic);
    assert.equal(shapes.length, data.glyphs[ic.glyph].paths.length);
  }
});
