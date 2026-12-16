/**
 * PR #132 のレビュー指摘（契約・同期・プライバシー検査・ニュースの確定条件）を固定するテスト。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { NEWS_STATUSES, NEWS_REASONS } from '../lib/edge-article.mjs';
import { evaluateProposal } from '../lib/edge-section.mjs';
import { buildNews } from '../lib/physical-article.mjs';
import { EDITIONS } from '../lib/edge-editions.mjs';
import { PHYSICAL_COMBOS, PHYSICAL_FORBIDDEN_NAMES } from '../lib/physical-topics.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => readFile(join(ROOT, rel), 'utf8');

function enumValues(src, key) {
  const m = src.match(new RegExp(`${key}: z\\.enum\\(\\[([^\\]]+)\\]\\)`));
  assert.ok(m, `${key} の z.enum が content.config.ts に見つかりません`);
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
}

test('同期: content.config.ts の newsStatus・newsReason が、生成側の定数と一致する', async () => {
  const cfg = await read('site/src/content.config.ts');
  assert.deepEqual(enumValues(cfg, 'newsStatus').sort(), [...NEWS_STATUSES].sort());
  assert.deepEqual(enumValues(cfg, 'newsReason').sort(), [...NEWS_REASONS].sort());
});

test('同期: EditionArticle.astro の REASON_TEXT が全ての理由コードの文言を持つ', async () => {
  const src = await read('site/src/components/EditionArticle.astro');
  const block = src.match(/const REASON_TEXT[^{]*\{([\s\S]*?)\n\};/);
  assert.ok(block, 'REASON_TEXT が見つかりません');
  const keys = [...block[1].matchAll(/^\s*'?([a-z-]+)'?:/gm)].map((x) => x[1]);
  assert.deepEqual(keys.sort(), [...NEWS_REASONS].sort());
});

test('同期: EditionProposal.astro が、台帳の privacyKinds の全ての種類の注意書きを持ち、クラウド構成では端末内の注意書きと併記しない', async () => {
  const src = await read('site/src/components/EditionProposal.astro');
  for (const kind of new Set(PHYSICAL_COMBOS.flatMap((c) => c.privacyKinds))) {
    assert.match(src, new RegExp(`\\n  ${kind}: '`), `privacyKinds「${kind}」の固定の注意書きがありません`);
  }
  assert.match(src, /kinds\.includes\('cloud'\)/, 'クラウド構成では camera/mic/wearable の「外部へ送らない」注意書きを出さない');
});

test('契約: daily.yml の確定判定の grep が、complete・none に一致し、incomplete に一致しない書式を使っている', async () => {
  const yaml = await read('.github/workflows/daily.yml');
  assert.match(yaml, /grep -Eq '\^newsStatus: "\(complete\|none\)"'/);
});

const combo = (key) => PHYSICAL_COMBOS.find((c) => c.key === key);
const opts = { extraForbiddenNames: PHYSICAL_FORBIDDEN_NAMES, skipRecentTitleCheck: true };

test('提案の検査: クラウドに送る構成で「クラウドに送らず端末内で扱う」と書いた privacyNote は不採用', () => {
  const c = combo('atom-voice-stt');
  const idea = { ...c.machine, privacyNote: '音声をクラウドに送らず端末内で扱う。本人の同意を得る。' };
  assert.ok(evaluateProposal(idea, c, opts).some((p) => /送られうる構成なのに/.test(p)));
});

test('提案の検査: 時計→スマートフォンだけの構成で、クラウドへの送信を書いた案は不採用（クラウド経由の可能性の開示は許す）', () => {
  const c = combo('watch-heart-review');
  assert.deepEqual(evaluateProposal(c.machine, c, opts), [], '台帳の固定の案は通る（クラウド経由の開示を含む）');
  const bad = { ...c.machine, steps: [...c.machine.steps.slice(0, 3), '集めた心拍をクラウドで集計して、結果を表にする'] };
  assert.ok(evaluateProposal(bad, c, opts).some((p) => /クラウド/.test(p)));
});

test('提案の検査: 転送なしの構成で「送って」「クラウドで処理」「外部サーバー」の言い回しも不採用', () => {
  const c = combo('rpi-webcam-room');
  for (const step of ['映像を外部のサーバーに預けて解析する', '結果をクラウドで処理する', '映像をまとめて送って確認する']) {
    const idea = { ...c.machine, steps: [...c.machine.steps.slice(0, 2), step] };
    assert.ok(evaluateProposal(idea, c, opts).length > 0, step);
  }
  const ok = { ...c.machine, privacyNote: `${c.machine.privacyNote} クラウドや外部のサービスには送らない。` };
  assert.deepEqual(evaluateProposal(ok, c, opts), [], '「クラウドや外部のサービスには送らない」は否定として許す');
});

const feedStatus = (feeds, healthy = true) => ({ healthy, code: null, feeds });
const officialFailed = { source: 'x', category: 'official', status: 'failed' };

test('buildNews: 公式・メディアのフィードが取得失敗の日は、採用ゼロでも none と確定せず incomplete（feeds-failed）にする（後の枠で再試行できる）', async () => {
  const archive = { feedStatus: feedStatus([officialFailed, { source: 'y', category: 'media', status: 'ok' }]) };
  const r = await buildNews({ archive, items: [], edition: EDITIONS.physical });
  assert.deepEqual(r, { status: 'incomplete', reason: 'feeds-failed' });
  const sel = await buildNews({ archive, items: [{ id: 'a' }], edition: EDITIONS.physical, selectNews: async () => ({ status: 'none' }) });
  assert.deepEqual(sel, { status: 'incomplete', reason: 'feeds-failed' });
});

test('buildNews: 取得失敗が無い日の採用ゼロは none のまま', async () => {
  const archive = { feedStatus: feedStatus([{ source: 'y', category: 'media', status: 'ok' }]) };
  assert.deepEqual(await buildNews({ archive, items: [], edition: EDITIONS.physical }), { status: 'none' });
});
