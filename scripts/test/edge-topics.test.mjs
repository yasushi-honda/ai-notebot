import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeId } from '../lib/source-id.mjs';
import {
  EDGE_REFERENCES,
  referenceId,
  PROPOSAL_COMBOS,
  buildReferences,
  pickProposalCombo,
  isEdgeItem,
  referenceToItem,
} from '../lib/edge-topics.mjs';

test('カタログ: 全項目に URL・確認日・事実の文・一意の key と id がある', () => {
  const refs = buildReferences();
  assert.equal(refs.length, EDGE_REFERENCES.length);
  for (const r of refs) {
    assert.match(r.url, /^https:\/\//);
    assert.match(r.confirmedAt, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(r.fact.length > 20, `${r.key} の fact が短すぎる`);
    assert.match(r.id, /^s-[0-9a-f]{10}$/, '脚注の形式 [^s-<hex>] に合う id');
  }
  assert.equal(new Set(refs.map((r) => r.key)).size, refs.length);
  assert.equal(new Set(refs.map((r) => r.id)).size, refs.length);
});

test('組み合わせ: 全ての deviceKey / runtimeKey がカタログに実在し、key は一意で、端末かランタイムのどちらかは必ずある', () => {
  const keys = new Set(EDGE_REFERENCES.map((r) => r.key));
  for (const c of PROPOSAL_COMBOS) {
    assert.ok(c.deviceKey || c.runtimeKey, `${c.key}: 端末もランタイムも無い`);
    if (c.deviceKey) assert.ok(keys.has(c.deviceKey), `${c.key}: deviceKey ${c.deviceKey} が無い`);
    if (c.runtimeKey) assert.ok(keys.has(c.runtimeKey), `${c.key}: runtimeKey ${c.runtimeKey} が無い`);
  }
  assert.equal(new Set(PROPOSAL_COMBOS.map((c) => c.key)).size, PROPOSAL_COMBOS.length);
});

test('pickProposalCombo: 同じ日は同じ結果、隣の日は別の組み合わせ', () => {
  assert.equal(pickProposalCombo('2026-12-16').key, pickProposalCombo('2026-12-16').key);
  assert.notEqual(pickProposalCombo('2026-12-16').key, pickProposalCombo('2026-12-17').key);
});

test('pickProposalCombo: 直近に使った組み合わせを避ける。全て使用済みなら日付どおりの組み合わせに戻る', () => {
  const base = pickProposalCombo('2026-12-16');
  const avoided = pickProposalCombo('2026-12-16', [base.key]);
  assert.notEqual(avoided.key, base.key);
  const all = PROPOSAL_COMBOS.map((c) => c.key);
  assert.equal(pickProposalCombo('2026-12-16', all).key, base.key);
});

test('isEdgeItem: ローカルAI・フィジカルAI関連の語に当たり、無関係なものには当たらない', () => {
  assert.equal(isEdgeItem({ title: 'Ollama 0.9 released', summary: '' }), true);
  assert.equal(isEdgeItem({ title: 'ヒューマノイドロボットが工場で稼働', summary: '' }), true);
  assert.equal(isEdgeItem({ title: 'Cloud pricing update', summary: 'runs on Raspberry Pi 5' }), true);
  assert.equal(isEdgeItem({ title: 'New frontier model launched', summary: 'benchmarks improved' }), false);
  assert.equal(isEdgeItem({ title: undefined, summary: undefined }), false);
});

test('referenceToItem: 脚注定義で使う形（確認日つき）になる', () => {
  const item = referenceToItem(buildReferences()[0]);
  assert.equal(item.sourceType, 'reference');
  assert.equal(item.source, '公式情報');
  assert.match(item.confirmedAt, /^\d{4}-\d{2}-\d{2}$/);
});

test('参照 id: 収集した出典の id（URL から採番）と衝突しない。実際に収集される URL（Ollama の GitHub）でも別の id', () => {
  const refs = buildReferences();
  for (const r of refs) {
    assert.notEqual(r.id, makeId(r.url), `${r.key}: URL から採番した id と同じになっている`);
    assert.equal(r.id, referenceId(r.key));
    assert.match(r.id, /^s-[0-9a-f]{10}$/);
  }
});

test('組み合わせ: AI の実行環境（ランタイム）が確認できないものは入れない（端末だけの組み合わせが無い）', () => {
  for (const c of PROPOSAL_COMBOS) assert.ok(c.runtimeKey, `${c.key}: runtimeKey が無い`);
});
