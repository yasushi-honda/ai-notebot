/**
 * 独立版「ローカルAI・フィジカルAI」のパイプライン（build-edge → collect-edge → curate-edge → validate-citations）を、
 * fetch スタブで end-to-end 実行する。実ネットワーク・実 Vertex AI は使わない。
 * ニュース記事・提案記事・失敗（既存の記事を復元）の経路と、各経路で出典ゲート（変更していない）が通ることを確認する。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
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
    assert.equal(archive.feedStatus.feeds.length, 12);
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


// --- Decision 2 ゲート（shadow）の E2E ---

/** run() に、実行時間の上限（ハングの検出）を足したもの */
async function runWithTimeout(script, args, env, timeout) {
  const t0 = Date.now();
  try {
    const { stdout, stderr } = await execFileAsync('node', [join(ROOT, 'scripts', script), ...args], {
      timeout,
      env: { ...process.env, NODE_OPTIONS: `--import=${STUB}`, GEMINI_ACCESS_TOKEN: 'stub', COLLECT_SHORTFALL_RETRY_DELAY_MS: '0', ...env },
    });
    return { code: 0, stdout, stderr, ms: Date.now() - t0, killed: false };
  } catch (err) {
    return { code: err.code, stdout: err.stdout ?? '', stderr: err.stderr ?? '', ms: Date.now() - t0, killed: err.killed === true };
  }
}

test('採点ゲート shadow: off と shadow で、記事（Markdown）が完全に一致する。shadow は判定を記録し、記事は変えない', async () => {
  try {
    const off = await run('build-edge.mjs', [DATE], { ...FEEDS_ON, STUB_EDGE: 'news', DECISION_GATE_MODE: 'off' });
    assert.equal(off.code, 0, off.stdout + off.stderr);
    assert.ok(!/\[decision-gate\]/.test(off.stdout), 'off は採点しない');
    const offMd = await readFile(postPath, 'utf8');
    await cleanup();

    const log = join(ROOT, 'data', `.decision-stub-${DATE}.log`);
    await rm(log, { force: true });
    const shadow = await run('build-edge.mjs', [DATE], { ...FEEDS_ON, STUB_EDGE: 'news', DECISION_GATE_MODE: 'shadow', STUB_DECISION_LOG: log });
    assert.equal(shadow.code, 0, shadow.stdout + shadow.stderr);
    assert.match(shadow.stdout, /\[decision-gate\] \{/);
    const shadowMd = await readFile(postPath, 'utf8');
    assert.equal(shadowMd, offMd, 'shadow は記事を変えない');
    const calls = (await readFile(log, 'utf8')).trim().split('\n').map((l) => JSON.parse(l));
    assert.ok(calls.length >= 1);
    assert.deepEqual(calls[0], { model: 'gemini-decision-2', questions: ['local', 'device'] });
    await rm(log, { force: true });
  } finally {
    await cleanup();
  }
});

test('採点ゲート shadow: 採点が 403 でも、記事は off と同じで、警告が出る（fail-open）', async () => {
  try {
    const off = await run('build-edge.mjs', [DATE], { ...FEEDS_ON, STUB_EDGE: 'news', DECISION_GATE_MODE: 'off' });
    assert.equal(off.code, 0, off.stdout + off.stderr);
    const offMd = await readFile(postPath, 'utf8');
    await cleanup();

    const r = await run('build-edge.mjs', [DATE], { ...FEEDS_ON, STUB_EDGE: 'news', DECISION_GATE_MODE: 'shadow', STUB_DECISIONS: '403' });
    assert.equal(r.code, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /::warning::\[decision-gate\] 有効な採点が0件/);
    assert.equal(await readFile(postPath, 'utf8'), offMd);
  } finally {
    await cleanup();
  }
});

test('採点ゲート shadow: 採点が応答しなくても、期限（DECISION_GATE_DEADLINE_MS）で打ち切り、残ったタイマーがあってもプロセスは終わる（8分の予算を食わない）', async () => {
  try {
    const collect = await run('collect-edge.mjs', [DATE], FEEDS_ON);
    assert.equal(collect.code, 0, collect.stdout + collect.stderr);
    // 採点のスタブは応答せず、タイマーでプロセスを生かし続ける。期限で中断・強制終了しなければ、このプロセスは終わらない
    const r = await runWithTimeout('curate-edge.mjs', [DATE], { ...FEEDS_ON, STUB_EDGE: 'news', DECISION_GATE_MODE: 'shadow', STUB_DECISIONS: 'hang', DECISION_GATE_DEADLINE_MS: '1500' }, 60_000);
    assert.equal(r.killed, false, `期限と強制終了で終わるはず（${r.ms}ms で打ち切り）: ${r.stdout}${r.stderr}`);
    assert.equal(r.code, 0, r.stdout + r.stderr);
    assert.ok(r.ms < 30_000, `期限（1.5秒）の直後に終わる: ${r.ms}ms`);
    assert.ok(await exists(postPath), '採点が応答しなくても、記事は書かれる');
    assert.match(r.stdout, /::warning::\[decision-gate\] 有効な採点が0件/);
  } finally {
    await cleanup();
  }
});

test('採点ゲート shadow: 選定の後に記事の生成が失敗する実行でも、採点を中断し、「記録を出しません」と出して終わる（観測の日数が静かに欠けない）', async () => {
  try {
    const collect = await run('collect-edge.mjs', [DATE], FEEDS_ON);
    assert.equal(collect.code, 0, collect.stdout + collect.stderr);
    // 採点は応答せず（期限 20 秒）、本文生成は常に不合格（STUB_EDGE_B=bad）で、選定の後に記事の生成が失敗する
    const r = await runWithTimeout('curate-edge.mjs', [DATE], { ...FEEDS_ON, STUB_EDGE: 'news', STUB_EDGE_B: 'bad', DECISION_GATE_MODE: 'shadow', STUB_DECISIONS: 'hang', DECISION_GATE_DEADLINE_MS: '20000' }, 60_000);
    assert.equal(r.killed, false, `プロセスが終わるはず: ${r.stdout}${r.stderr}`);
    assert.notEqual(r.code, 0, '記事の生成が失敗する');
    assert.match(r.stdout, /\[decision-gate\] 選定は成功したが、記事の生成が失敗したため、記録を出しません/);
    assert.ok(r.ms < 15_000, `期限（20秒）を待たずに終わる: ${r.ms}ms`);
  } finally {
    await cleanup();
  }
});

test('採点ゲート shadow: 期限（30秒）が exitSoon（2秒）より長くても、記録の回収が最大5秒で採点を中断し、警告つきの記録が出る（回収を書き出しの後に置いた意味）', async () => {
  try {
    const collect = await run('collect-edge.mjs', [DATE], FEEDS_ON);
    assert.equal(collect.code, 0, collect.stdout + collect.stderr);
    const r = await runWithTimeout('curate-edge.mjs', [DATE], { ...FEEDS_ON, STUB_EDGE: 'news', DECISION_GATE_MODE: 'shadow', STUB_DECISIONS: 'hang', DECISION_GATE_DEADLINE_MS: '30000' }, 60_000);
    assert.equal(r.killed, false, r.stdout + r.stderr);
    assert.equal(r.code, 0, r.stdout + r.stderr);
    assert.ok(r.ms < 12_000, `回収は最大5秒で打ち切る（期限30秒を待たない）: ${r.ms}ms`);
    assert.match(r.stdout, /::warning::\[decision-gate\] 有効な採点が0件/, '回収がないと、exitSoon の2秒で記録が出ないまま終わる');
    assert.ok(await exists(postPath));
    // 記事の書き出しが、記録の回収（採点の待ち）より先（回収を書き出しの前に置くと、公開が採点を最大5秒待つ）
    const written = r.stdout.indexOf('を書き出しました');
    const warned = r.stdout.indexOf('::warning::[decision-gate] 有効な採点が0件');
    assert.ok(written >= 0 && warned > written, `書き出し(${written}) → 記録(${warned}) の順`);
  } finally {
    await cleanup();
  }
});

test('check-decision-gate.mjs（decision-gate-check.yml が実行する）: 403 は exit 1 で ::error:: を出し（ワークフローを失敗させる）、成功は exit 0 で OK を出す', () => {
  const script = join(ROOT, 'scripts', 'check-decision-gate.mjs');
  const exec = (extra) => spawnSync(process.execPath, ['--import', STUB, script], { encoding: 'utf8', env: { ...process.env, GEMINI_ACCESS_TOKEN: 'stub', GCP_PROJECT: 'ai-notebot-yh', ...extra } });
  const denied = exec({ STUB_DECISIONS: '403' });
  assert.equal(denied.status, 1);
  assert.match(denied.stderr, /::error::decision-gate-check:/);
  assert.match(denied.stderr, /403/);
  const ok = exec({ STUB_DECISIONS: 'pass' });
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /decision-gate-check: OK local=0\.9 device=0\.1/);
  const rejected = exec({ STUB_DECISIONS: 'reject' });
  assert.equal(rejected.status, 1, 'サンプルが合格しない応答は失敗');
  assert.match(rejected.stderr, /合格しません/);
});
