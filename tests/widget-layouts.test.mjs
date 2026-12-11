import test from 'node:test';
import assert from 'node:assert/strict';
import { checkWidgetLayouts, REMOTEVIEWS_ALLOWED } from '../scripts/check-widget-layouts.mjs';

test('every widget layout only uses RemoteViews-safe views (no <Space>/<View> → no blank widgets)', () => {
  assert.deepEqual(checkWidgetLayouts(), []);
});

test('the guard really rejects the classes that broke the main widget', () => {
  for (const bad of ['Space', 'View', 'ConstraintLayout', 'CardView', 'ScrollView', 'Switch'.replace('Switch', 'MaterialButton')]) {
    assert.equal(REMOTEVIEWS_ALLOWED.has(bad), false, bad);
  }
  for (const ok of ['FrameLayout', 'LinearLayout', 'TextView', 'ImageView']) assert.equal(REMOTEVIEWS_ALLOWED.has(ok), true, ok);
});
