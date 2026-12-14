import { test } from 'node:test';
import assert from 'node:assert/strict';
import { minSourcesFor } from '../lib/archive-thresholds.mjs';

test('minSourcesFor: 月曜(JST日付)だけ8、他の曜日は10', () => {
  assert.equal(minSourcesFor('2026-12-14'), 8); // 月
  assert.equal(minSourcesFor('2026-11-30'), 8); // 月
  assert.equal(minSourcesFor('2026-12-13'), 10); // 日
  assert.equal(minSourcesFor('2026-12-15'), 10); // 火
  assert.equal(minSourcesFor('2026-12-12'), 10); // 土
});
