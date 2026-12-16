/**
 * 独立版「ローカルAI・フィジカルAI」のパイプライン（build-edge → collect-edge → curate-edge → validate-citations）を、
 * fetch スタブで end-to-end 実行する。実ネットワーク・実 Vertex AI は使わない。
 * ニュース記事・提案記事・失敗（既存の記事を復元）の経路と、各経路で出典ゲート（変更していない）が通ることを確認する。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, writeFile, mkdir, rm, access } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

import { parseFrontmatter } from '../lib/frontmatter.mjs';
import { validateEdgeFrontmatter } from '../lib/edge-article.mjs';

const execFileAsync = promisify(execFile);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const STUB = pathToFileURL(join(ROOT, 'scripts', 'test', 'fixtures', 'stub-fetch.mjs')).href;

// 他テストの日付（2099-01-0x / 2098-12-20 / 2097-06-10 / 2097-07-12）と、収集の直近7日窓の両方から離す
const DATE = '2097-08-14';
const rawPath = join(ROOT, 'data', 'raw-edge', `${DATE}.json`);
const postPath = join(ROOT, 'site', 'src', 'content', 'edge', `${DATE}.md`);

const exists = (p) => access(p).then(() => true, () => false);
const cleanup = async () => {
  await rm(rawPath, { force: true });
  await rm(postPath, { force: true });
};

async function run(script, args, env) {
  try {
    const { stdout, stderr } = await execFileAsync('node', [join(ROOT, 'scripts', script), ...args], {
      env: { ...process.env, NODE_OPTIONS: `--import=${STUB}`, GEMINI_ACCESS_TOKEN: 'stub', COLLECT_SHORTFALL_RETRY_DELAY_MS: '0', ...env },
    });
    return { code: 0, stdout, stderr };
  } catch (err) {
    return { code: err.code, stdout: err.stdout ?? '', stderr: err.stderr ?? '' };
  }
}

const FEEDS_ON = { STUB_RSS_DATE: DATE, STUB_EDGE_EDITION: '1' };

async function readPost() {
  const markdown = await readFile(postPath, 'utf8');
  return { markdown, ...parseFrontmatter(markdown) };
}

test('build-edge: ニュース記事 — 収集→選定→Stage A/B→出典検証が通り、frontmatter はスキーマに適合する', async () => {
  try {
    const r = await run('build-edge.mjs', [DATE], { ...FEEDS_ON, STUB_EDGE: 'news' });
    assert.equal(r.code, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /ニュースモード/);
    const { markdown, frontmatter: fm } = await readPost();
    assert.equal(fm.mode, 'news');
    assert.equal(fm.proposal, undefined);
    // 軽量な parseFrontmatter は入れ子の themes（オブジェクトの配列）を読めないため、themeTitles で確認する。
    // スキーマ適合は curate-edge が書き出し前に validateEdgeFrontmatter で検査している（違反なら失敗する）
    assert.ok(fm.themeTitles.length >= 1);
    assert.ok(markdown.includes('## 今日のトピック'));
    assert.deepEqual(fm.stats.selected, 2, 'スタブは先頭2件を採用する');
    // アーカイブには参照カタログとフィードごとの取得状態がある
    const archive = JSON.parse(await readFile(rawPath, 'utf8'));
    assert.ok(archive.references.length > 0);
    assert.equal(archive.feedStatus.healthy, true);
    assert.equal(archive.feedStatus.feeds.length, 13);
    // 公開前ゲートを単独でも通る
    const gate = await run('validate-citations.mjs', [DATE, '--type=edge'], {});
    assert.equal(gate.code, 0, gate.stdout + gate.stderr);
  } finally {
    await cleanup();
  }
});

test('build-edge: 提案記事 — 選定が正常に0件のとき、事実は脚注つき・アイデアは frontmatter。出典ゲートを通る', async () => {
  try {
    const r = await run('build-edge.mjs', [DATE], { ...FEEDS_ON, STUB_EDGE: 'none' });
    assert.equal(r.code, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /提案モード/);
    const { markdown, frontmatter: fm, body } = await readPost();
    assert.equal(fm.mode, 'proposal');
    assert.ok(fm.proposal.title);
    assert.deepEqual(fm.themes, []);
    assert.deepEqual(validateEdgeFrontmatter(fm), []);
    assert.ok(markdown.includes('## 提案の前提（確認済みの事実）'));
    assert.ok(!body.includes(fm.proposal.summary), 'アイデアの文は記事本文に入れない');
    assert.match(markdown, /— 公式情報（2026-12-16 確認）/);
    // AI が考えた題名・概要は、ラベル付きの囲みの外（説明文）に出さない。説明文は固定のラベルとカタログの場面だけ
    assert.match(fm.description, /^AIからの提案（出典なし・未検証）：/);
    assert.ok(!fm.description.includes(fm.proposal.title));
    assert.ok(!fm.description.includes(fm.proposal.summary));
    const gate = await run('validate-citations.mjs', [DATE, '--type=edge'], {});
    assert.equal(gate.code, 0, gate.stdout + gate.stderr);
  } finally {
    await cleanup();
  }
});

test('build-edge: 選定が失敗したら提案に流さず、記事もアーカイブも残さない。--strict なら exit 1', async () => {
  try {
    const lenient = await run('build-edge.mjs', [DATE], { ...FEEDS_ON, STUB_EDGE: 'failed' });
    assert.equal(lenient.code, 0, lenient.stdout + lenient.stderr);
    assert.match(lenient.stdout + lenient.stderr, /::warning::\[build-edge\] 記事生成に失敗しました/);
    assert.equal(await exists(postPath), false);
    assert.equal(await exists(rawPath), false, 'アーカイブも実行前（無し）に復元される');
    const strict = await run('build-edge.mjs', [DATE, '--strict'], { ...FEEDS_ON, STUB_EDGE: 'failed' });
    assert.equal(strict.code, 1);
  } finally {
    await cleanup();
  }
});

test('build-edge: 選定で採用しても、全テーマの本文が品質基準を満たせなければ提案に流さず失敗する', async () => {
  try {
    const r = await run('build-edge.mjs', [DATE], { ...FEEDS_ON, STUB_EDGE: 'news', STUB_EDGE_B: 'bad' });
    assert.equal(r.code, 0);
    assert.match(r.stdout + r.stderr, /記事の生成に失敗しました/);
    assert.ok(!(r.stdout + r.stderr).includes('提案モード'));
    assert.equal(await exists(postPath), false);
  } finally {
    await cleanup();
  }
});

test('build-edge: 収集が健全でない日（全フィードが取得できない）は、提案にも流さず記事を作らない', async () => {
  try {
    const r = await run('build-edge.mjs', [DATE], { STUB_EDGE_EDITION: '1', STUB_EDGE: 'none' }); // STUB_RSS_DATE なし → 全フィード 404
    assert.equal(r.code, 0);
    assert.match(r.stdout + r.stderr, /::warning::\[build-edge\] 収集に失敗しました/);
    assert.equal(await exists(postPath), false);
    assert.equal(await exists(rawPath), false);
  } finally {
    await cleanup();
  }
});

test('build-edge: 同日に生成済みの記事があり再実行が失敗しても、公開済みの記事とアーカイブを保持する', async () => {
  try {
    await mkdir(dirname(rawPath), { recursive: true });
    await mkdir(dirname(postPath), { recursive: true });
    await writeFile(rawPath, '{"items":[]}', 'utf8');
    await writeFile(postPath, '既存の記事', 'utf8');
    const r = await run('build-edge.mjs', [DATE], { ...FEEDS_ON, STUB_EDGE: 'failed' });
    assert.equal(r.code, 0);
    assert.equal(await readFile(postPath, 'utf8'), '既存の記事');
    assert.equal(await readFile(rawPath, 'utf8'), '{"items":[]}');
  } finally {
    await cleanup();
  }
});

test('build-edge: Stage A の見出しに悪意のある記法（リンク・改行・見出し記号）があっても無害化され、記事が壊れない', async () => {
  try {
    const r = await run('build-edge.mjs', [DATE], { ...FEEDS_ON, STUB_EDGE: 'news', STUB_EDGE_TITLE: 'evil' });
    assert.equal(r.code, 0, r.stdout + r.stderr);
    const { markdown, frontmatter: fm } = await readPost();
    assert.ok(!markdown.includes('](javascript'), 'リンクの記法が残っていない');
    assert.ok(!/^## 偽の見出し/m.test(markdown), '改行で偽の見出しが作られていない');
    for (const t of fm.themeTitles) assert.ok(!/[\[\]\n]/.test(t), t);
  } finally {
    await cleanup();
  }
});

test('validate-citations --type=edge: 提案記事の本文に出典のない文を足すと exit 1（本文に未検証のアイデアを入れさせない）', async () => {
  try {
    const r = await run('build-edge.mjs', [DATE], { ...FEEDS_ON, STUB_EDGE: 'none' });
    assert.equal(r.code, 0, r.stdout + r.stderr);
    const { markdown } = await readPost();
    await writeFile(postPath, markdown.replace('## 提案の前提（確認済みの事実）\n', '## 提案の前提（確認済みの事実）\n\nこの端末で見守りができます。\n'), 'utf8');
    const gate = await run('validate-citations.mjs', [DATE, '--type=edge'], {});
    assert.equal(gate.code, 1);
    assert.match(gate.stderr, /裏取り率が100%未満/);
  } finally {
    await cleanup();
  }
});

test('validateEdgeFrontmatter: mode と proposal の整合（提案モードで proposal が無い・ニュースモードで proposal がある、は不合格）', () => {
  const proposal = {
    comboKey: 'k', tools: ['Ollama'], title: 't', summary: 's', steps: ['a'], humanCheck: 'h', privacyNote: 'p',
  };
  const base = { title: 't', date: '2099-01-01', description: 'd', tags: [], themeTitles: [], themes: [], sourceIds: ['s-abc'] };
  assert.deepEqual(validateEdgeFrontmatter({ ...base, mode: 'news' }), []);
  assert.deepEqual(validateEdgeFrontmatter({ ...base, mode: 'proposal', proposal }), []);
  assert.ok(validateEdgeFrontmatter({ ...base, mode: 'proposal' }).length > 0);
  assert.ok(validateEdgeFrontmatter({ ...base, mode: 'news', proposal }).length > 0);
  assert.ok(validateEdgeFrontmatter({ ...base, mode: 'other' }).length > 0);
  assert.ok(validateEdgeFrontmatter({ ...base, mode: 'proposal', proposal: { ...proposal, steps: [] } }).length > 0);
  assert.ok(validateEdgeFrontmatter({ ...base, mode: 'news', sourceIds: ['bad'] }).length > 0);
  assert.ok(validateEdgeFrontmatter({ ...base, mode: 'news', stats: { candidates: -1, selected: 0 } }).length > 0);
});

// --- curate-edge 単体（収集の段階を通さず、アーカイブを直接置く） ---

import { buildReferences } from '../lib/edge-topics.mjs';

async function putArchive(extra) {
  await mkdir(dirname(rawPath), { recursive: true });
  await writeFile(rawPath, JSON.stringify({ date: DATE, items: [], references: buildReferences(), ...extra }), 'utf8');
}

test('curate-edge: 収集が健全でない（feedStatus.healthy が true でない・feedStatus が無い）アーカイブでは、提案に流さず失敗する', async () => {
  try {
    for (const extra of [{ feedStatus: { healthy: false, reason: 'テスト', feeds: [] } }, {}]) {
      await putArchive(extra);
      const r = await run('curate-edge.mjs', [DATE], { STUB_EDGE: 'none' });
      assert.equal(r.code, 1, r.stdout + r.stderr);
      assert.match(r.stdout + r.stderr, /収集の健全性を確認できない/);
      assert.equal(await exists(postPath), false);
    }
  } finally {
    await cleanup();
  }
});

test('curate-edge: 収集が健全で新着が0件の日は、LLM の選定を呼ばず提案記事を作る', async () => {
  try {
    await putArchive({ feedStatus: { healthy: true, reason: null, feeds: [] } });
    const r = await run('curate-edge.mjs', [DATE], { STUB_EDGE: 'failed' }); // 選定を呼べば failed になる設定。呼ばれなければ提案になる
    assert.equal(r.code, 0, r.stdout + r.stderr);
    const { frontmatter: fm } = await readPost();
    assert.equal(fm.mode, 'proposal');
    assert.deepEqual(fm.stats, { candidates: 0, selected: 0 });
  } finally {
    await cleanup();
  }
});

test('curate-edge: 参照カタログが無いアーカイブでは、提案を作れず失敗する（例外にせず、記事を書かない）', async () => {
  try {
    await putArchive({ feedStatus: { healthy: true, reason: null, feeds: [] }, references: [] });
    const r = await run('curate-edge.mjs', [DATE], { STUB_EDGE: 'none' });
    assert.equal(r.code, 1, r.stdout + r.stderr);
    assert.equal(await exists(postPath), false);
  } finally {
    await cleanup();
  }
});

test('curate-edge: 公開済みのニュース記事は、提案記事で上書きしない（再実行で新着が取れなくなった日）。提案記事は上書きできる', async () => {
  try {
    await putArchive({ feedStatus: { healthy: true, reason: null, feeds: [] } });
    await mkdir(dirname(postPath), { recursive: true });
    await writeFile(postPath, '---\ntitle: "既存"\nmode: "news"\n---\n既存のニュース記事', 'utf8');
    const r = await run('curate-edge.mjs', [DATE], { STUB_EDGE: 'none' });
    assert.equal(r.code, 1, r.stdout + r.stderr);
    assert.match(r.stdout + r.stderr, /公開済みのニュース記事があります/);
    assert.match(await readFile(postPath, 'utf8'), /既存のニュース記事/);
    // 既存が提案記事なら、再生成で置き換えてよい
    await writeFile(postPath, '---\ntitle: "既存"\nmode: "proposal"\n---\n既存の提案記事', 'utf8');
    const again = await run('curate-edge.mjs', [DATE], { STUB_EDGE: 'none' });
    assert.equal(again.code, 0, again.stdout + again.stderr);
    assert.ok(!(await readFile(postPath, 'utf8')).includes('既存の提案記事'));
  } finally {
    await cleanup();
  }
});

test('build-edge: 概要表と出典数は、Stage A が割り当てた出典ではなく、本文で実際に引用された脚注の件数（脚注のリンクと一致する）', async () => {
  try {
    const r = await run('build-edge.mjs', [DATE], { ...FEEDS_ON, STUB_EDGE: 'news', STUB_EDGE_B: 'cite_first' });
    assert.equal(r.code, 0, r.stdout + r.stderr);
    const { markdown } = await readPost();
    // スタブの Stage A は、テーマ甲に2件の出典を割り当てる。本文は先頭の1件だけを引用する
    const row = markdown.split('\n').find((l) => l.startsWith('| 1 |'));
    assert.match(row, /\| 1件 \|/, row);
    assert.ok(!/\| 2件 \|/.test(row), '割り当てた件数（2件）ではなく、引用された件数');
  } finally {
    await cleanup();
  }
});
