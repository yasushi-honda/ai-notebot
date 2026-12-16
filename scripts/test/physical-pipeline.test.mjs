/**
 * フィジカルAI版のパイプライン（build-edge --edition=physical → collect-edge → curate-edge → validate-citations --type=physical）を、
 * fetch スタブで end-to-end 実行する。実ネットワーク・実 Vertex AI は使わない。
 *
 * 毎日の構成案（ニュースの有無・取得失敗・ニュースの生成失敗・時間超過でも出る）、ニュースの完了状態 newsStatus、
 * 確定した記事を失敗した再実行で上書きしないこと（失敗時は両ファイルが元に戻る）、各経路で出典ゲート（変更していない）が通ることを確認する。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, writeFile, mkdir, rm, access } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

import { parseFrontmatter } from '../lib/frontmatter.mjs';
import { PHYSICAL_COMBOS } from '../lib/physical-topics.mjs';

const execFileAsync = promisify(execFile);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const STUB = pathToFileURL(join(ROOT, 'scripts', 'test', 'fixtures', 'stub-fetch.mjs')).href;

// 他テストの日付と、収集の窓の両方から離す
const DATE = '2097-09-16';
const rawPath = join(ROOT, 'data', 'raw-physical', `${DATE}.json`);
const postPath = join(ROOT, 'site', 'src', 'content', 'physical', `${DATE}.md`);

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

const build = (env, extra = []) => run('build-edge.mjs', [DATE, '--edition=physical', ...extra], env);
const FEEDS_ON = { STUB_RSS_DATE: DATE, STUB_PHYSICAL_EDITION: '1' };
const comboKeys = new Set(PHYSICAL_COMBOS.map((c) => c.key));

async function readPost() {
  const markdown = await readFile(postPath, 'utf8');
  return { markdown, ...parseFrontmatter(markdown) };
}

test('physical: ニュース＋構成案 — newsStatus は complete、本文は「ニュース → 組み合わせ案の前提」、構成案は frontmatter、出典ゲートが通る', async () => {
  try {
    const r = await build({ ...FEEDS_ON, STUB_EDGE: 'news' });
    assert.equal(r.code, 0, r.stdout + r.stderr);
    const { markdown, frontmatter: fm } = await readPost();
    assert.equal(fm.mode, 'news');
    assert.equal(fm.newsStatus, 'complete');
    assert.equal(fm.newsReason, undefined);
    assert.ok(fm.themeTitles.length >= 1);
    assert.ok(comboKeys.has(fm.proposal.comboKey), '台帳の組み合わせ');
    assert.equal(fm.proposal.origin, 'ai');
    assert.ok(fm.proposal.tools.length >= 1);
    assert.ok(fm.proposal.flow.input && fm.proposal.flow.transfer);
    // 本文の順序: ニュースのテーマ → 組み合わせ案の前提。アイデアの文は本文に入らない
    const firstTheme = markdown.indexOf('## テーマ甲');
    const premise = markdown.indexOf('## 提案の前提（確認済みの事実）');
    assert.ok(firstTheme > 0 && premise > firstTheme, '前提の節がニュースの後にある');
    assert.ok(!markdown.slice(premise).includes(fm.proposal.summary), '構成案のアイデアは記事本文に入らない');
    assert.match(markdown, /— 公式情報（2026-12-16 確認）/, '台帳の脚注定義は確認日を出す');
    assert.ok(await exists(rawPath));
  } finally {
    await cleanup();
  }
});

test('physical: ニュースの採用ゼロ — newsStatus は none、構成案だけの記事（mode: proposal）。出典ゲートが通る', async () => {
  try {
    const r = await build({ ...FEEDS_ON, STUB_EDGE: 'none' });
    assert.equal(r.code, 0, r.stdout + r.stderr);
    const { frontmatter: fm } = await readPost();
    assert.equal(fm.mode, 'proposal');
    assert.equal(fm.newsStatus, 'none');
    assert.ok(fm.proposal.title);
    assert.match(fm.description, /^AIからの提案（出典なし・未検証）：/);
  } finally {
    await cleanup();
  }
});

test('physical: 全てのフィードが取得できない日 — 失敗にせず、構成案だけの記事（incomplete・feeds-failed）。取得失敗のフィード名を残す', async () => {
  try {
    const r = await build({ STUB_RSS_DATE: DATE }); // 物理版のフィードを返さない（404）
    assert.equal(r.code, 0, r.stdout + r.stderr);
    const { frontmatter: fm } = await readPost();
    assert.equal(fm.mode, 'proposal');
    assert.equal(fm.newsStatus, 'incomplete');
    assert.equal(fm.newsReason, 'feeds-failed');
    assert.ok(fm.feedIssues.length > 10, '取得に失敗したフィードの名前を記録する');
    assert.ok(comboKeys.has(fm.proposal.comboKey));
    const archive = JSON.parse(await readFile(rawPath, 'utf8'));
    assert.equal(archive.feedStatus.healthy, false);
    assert.deepEqual(archive.items, [], '不健全な日のニュース候補は載せない');
  } finally {
    await cleanup();
  }
});

test('physical: 構成案の LLM が不採用になり続けても、台帳から組み立てた構成案で記事が出る（origin: machine）。ニュースは通常どおり', async () => {
  try {
    const r = await build({ ...FEEDS_ON, STUB_EDGE: 'news', STUB_PROPOSAL: 'bad' });
    assert.equal(r.code, 0, r.stdout + r.stderr);
    const { frontmatter: fm } = await readPost();
    assert.equal(fm.newsStatus, 'complete');
    assert.equal(fm.proposal.origin, 'machine');
    const combo = PHYSICAL_COMBOS.find((c) => c.key === fm.proposal.comboKey);
    assert.equal(fm.proposal.title, combo.machine.title);
    assert.deepEqual(fm.proposal.steps, combo.machine.steps);
    assert.match(r.stdout + r.stderr, /台帳から組み立てた構成案/);
  } finally {
    await cleanup();
  }
});

test('physical: 構成案の LLM が時間超過でも、台帳から組み立てた構成案で記事が出る。打ち切った処理を待たずに終了する', async () => {
  try {
    const started = Date.now();
    const r = await build({ ...FEEDS_ON, STUB_EDGE: 'news', STUB_PROPOSAL: 'hang', EDGE_PROPOSAL_TIMEOUT_MS: '400' });
    assert.equal(r.code, 0, r.stdout + r.stderr);
    const { frontmatter: fm } = await readPost();
    assert.equal(fm.proposal.origin, 'machine');
    assert.equal(fm.newsStatus, 'complete');
    assert.ok(Date.now() - started < 30_000, 'プロセスが居残らず終了する');
  } finally {
    await cleanup();
  }
});

test('physical: ニュースの本文生成が失敗しても、構成案だけの記事（incomplete・generation-failed）を公開する。全体を失敗にしない', async () => {
  try {
    const r = await build({ ...FEEDS_ON, STUB_EDGE: 'news', STUB_EDGE_B: 'bad' });
    assert.equal(r.code, 0, r.stdout + r.stderr);
    const { frontmatter: fm } = await readPost();
    assert.equal(fm.mode, 'proposal');
    assert.equal(fm.newsStatus, 'incomplete');
    assert.equal(fm.newsReason, 'generation-failed');
    assert.ok(comboKeys.has(fm.proposal.comboKey));
  } finally {
    await cleanup();
  }
});

test('physical: ニュースの選定が時間超過 — 構成案だけの記事（incomplete・timeout）を公開し、打ち切った処理を待たずに終了する', async () => {
  try {
    const started = Date.now();
    const r = await build({ ...FEEDS_ON, STUB_EDGE: 'hang', EDGE_NEWS_BUDGET_MS: '400' });
    assert.equal(r.code, 0, r.stdout + r.stderr);
    const { frontmatter: fm } = await readPost();
    assert.equal(fm.newsStatus, 'incomplete');
    assert.equal(fm.newsReason, 'timeout');
    assert.ok(Date.now() - started < 30_000);
  } finally {
    await cleanup();
  }
});

test('physical: 初回に incomplete で公開した日の再実行で、ニュースが加わる（complete）— 後続の定時枠での回復', async () => {
  try {
    const first = await build({ ...FEEDS_ON, STUB_EDGE: 'news', STUB_EDGE_B: 'bad' });
    assert.equal(first.code, 0, first.stdout + first.stderr);
    assert.equal((await readPost()).frontmatter.newsStatus, 'incomplete');
    const second = await build({ ...FEEDS_ON, STUB_EDGE: 'news' });
    assert.equal(second.code, 0, second.stdout + second.stderr);
    const { frontmatter: fm } = await readPost();
    assert.equal(fm.newsStatus, 'complete');
    assert.equal(fm.mode, 'news');
  } finally {
    await cleanup();
  }
});

test('physical: 確定したニュース（complete / none）の記事は、ニュースを出せなかった再実行（incomplete）で上書きしない。失敗にして、アーカイブと記事の両方が元に戻る', async () => {
  for (const status of ['complete', 'none']) {
    try {
      await mkdir(dirname(rawPath), { recursive: true });
      await mkdir(dirname(postPath), { recursive: true });
      const originalRaw = JSON.stringify({ keep: 'archive', status }) + '\n';
      const originalPost = `---\ntitle: "keep"\nnewsStatus: "${status}"\n---\nkeep body\n`;
      await writeFile(rawPath, originalRaw, 'utf8');
      await writeFile(postPath, originalPost, 'utf8');
      const r = await build({ ...FEEDS_ON, STUB_EDGE: 'news', STUB_EDGE_B: 'bad' });
      assert.equal(r.code, 0, `${status}: 既定では exit 0（他の版を止めない）\n${r.stdout}${r.stderr}`);
      assert.match(r.stdout + r.stderr, /上書きしません/);
      assert.equal(await readFile(postPath, 'utf8'), originalPost, `${status}: 記事が元に戻る`);
      assert.equal(await readFile(rawPath, 'utf8'), originalRaw, `${status}: アーカイブも元に戻る`);
      const strict = await build({ ...FEEDS_ON, STUB_EDGE: 'news', STUB_EDGE_B: 'bad' }, ['--strict']);
      assert.equal(strict.code, 1, `${status}: --strict では失敗として扱う`);
      assert.equal(await readFile(postPath, 'utf8'), originalPost);
    } finally {
      await cleanup();
    }
  }
});

test('physical: 出典のない文を本文に足すと、出典ゲートが exit 1（アイデアの文を本文に入れさせない）', async () => {
  try {
    const r = await build({ ...FEEDS_ON, STUB_EDGE: 'none' });
    assert.equal(r.code, 0, r.stdout + r.stderr);
    const { markdown } = await readPost();
    await writeFile(postPath, markdown.replace('## 提案の前提（確認済みの事実）', '## 提案の前提（確認済みの事実）\n\n出典のない主張の文です。'), 'utf8');
    const gate = await run('validate-citations.mjs', [DATE, '--type=physical'], {});
    assert.equal(gate.code, 1, gate.stdout + gate.stderr);
  } finally {
    await cleanup();
  }
});
