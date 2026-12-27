/**
 * 週刊まとめの末尾の「手口の解説」。組み立ての単体テストと、curate-weekly → validate-citations の通し（Vertex AI はスタブ）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, writeFile, mkdir, rm, access } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

import { COLUMN_TOPICS } from '../lib/security-column-topics.mjs';
import { buildWeeklyTrick, WEEKLY_TRICK_FROM } from '../lib/security-column.mjs';
import { checkCitations } from '../lib/citation-gate.mjs';
import { combineTrickSources } from '../curate-weekly.mjs';

const exec = promisify(execFile);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const STUB = pathToFileURL(join(ROOT, 'scripts', 'test', 'fixtures', 'stub-fetch.mjs')).href;

const issues = (n) => COLUMN_TOPICS.slice(0, n).map((t, i) => ({ date: `2026-10-${String(i + 1).padStart(2, '0')}`, columnTopics: [t.key] }));

test('buildWeeklyTrick: 全話題で裏取り100%。小見出しは ### で、参照は脚注の定義とそろう', () => {
  COLUMN_TOPICS.forEach((topic, n) => {
    const r = buildWeeklyTrick({ publishDate: '2027-01-10', weekStart: '2027-01-03', pastIssues: issues(n) });
    assert.equal(r.topicKey, topic.key);
    assert.match(r.section, new RegExp(`^## 手口を知る：`));
    assert.doesNotMatch(r.section, /^####/m);
    assert.equal(/^### 用語$/m.test(r.section), topic.terms.length > 0);
    const gate = checkCitations({ markdown: `${r.section}\n\n${r.footnotes}\n`, validIds: new Set(r.references.map((x) => x.id)), bodyOnly: true });
    assert.equal(gate.backingRate, 100, topic.key);
    assert.deepEqual(gate.unresolved, []);
    assert.deepEqual([...r.sourceIds].sort(), r.references.map((x) => x.id).sort());
  });
});

test('buildWeeklyTrick: 開始日より前は null。対象週以降の号は履歴に数えない', () => {
  assert.equal(WEEKLY_TRICK_FROM, '2027-01-03');
  assert.equal(buildWeeklyTrick({ publishDate: '2027-01-02', weekStart: '2026-12-26', pastIssues: [] }), null);
  assert.ok(buildWeeklyTrick({ publishDate: '2027-01-03', weekStart: '2026-12-27', pastIssues: [] }));
  const later = [{ date: '2027-01-03', columnTopics: [COLUMN_TOPICS[0].key] }];
  assert.equal(buildWeeklyTrick({ publishDate: '2027-01-10', weekStart: '2027-01-03', pastIssues: later }).topicKey, COLUMN_TOPICS[0].key);
});

test('buildWeeklyTrick: 節が検査に落ちる話題は例外にする（呼び出し側が節ごと省く）', () => {
  const broken = { ...COLUMN_TOPICS[0], answers: [{ ...COLUMN_TOPICS[0].answers[0], text: '脚注のない文。続き' }] };
  assert.throws(() => buildWeeklyTrick({ publishDate: '2027-01-10', weekStart: '2027-01-03', pastIssues: [], topic: broken }), /手口の節/);
  const malformed = { ...COLUMN_TOPICS[0], answers: [{ ...COLUMN_TOPICS[0].answers[0], text: '壊れた脚注[^s-aaa, s-bbb]がある文' }] };
  assert.throws(() => buildWeeklyTrick({ publishDate: '2027-01-10', weekStart: '2027-01-03', pastIssues: [], topic: malformed }), /手口の節/);
});

test('combineTrickSources: ニュースと節が同じ出典を引くとき、id と脚注の定義は1つにする', () => {
  const trick = buildWeeklyTrick({ publishDate: '2027-01-10', weekStart: '2027-01-03', pastIssues: [] });
  const shared = trick.sourceIds[0];
  const r = combineTrickSources(new Set([shared, 's-1111111111']), trick);
  assert.equal(r.sourceIds.filter((id) => id === shared).length, 1);
  assert.doesNotMatch(r.footnotes, new RegExp(`^\\[\\^${shared}\\]:`, 'm'));
  assert.equal(r.sourceIds.length, trick.sourceIds.length + 1);
});

// --- 通し。他のテストと重ならない日付を使う
const PUBLISH = '2097-11-10';
const DATES = ['2097-11-03', '2097-11-04', '2097-11-05', '2097-11-06', '2097-11-07', '2097-11-08', '2097-11-09'];
const post = (d) => join(ROOT, 'site', 'src', 'content', 'posts', `${d}.md`);
const raw = (d) => join(ROOT, 'data', 'raw', `${d}.json`);
const weeklyPath = join(ROOT, 'site', 'src', 'content', 'weekly', `${DATES[0]}.md`);
const refsPath = join(ROOT, 'data', 'raw-weekly', `${DATES[0]}.json`);
const run = (script, args, env = {}) =>
  exec('node', [join(ROOT, 'scripts', script), ...args], { env: { ...process.env, NODE_OPTIONS: `--import=${STUB}`, GEMINI_ACCESS_TOKEN: 'stub', STUB_WEEKLY: '1', ...env } });

test('curate-weekly: 末尾に手口の節と参照ファイルが入り、出典検証が通る。参照が無ければ落ちる', async () => {
  try {
    await mkdir(dirname(post(DATES[0])), { recursive: true });
    await mkdir(dirname(raw(DATES[0])), { recursive: true });
    for (const [i, d] of DATES.entries()) {
      const id = `s-bbbb0000${i}`;
      await writeFile(post(d), `---\ntitle: "t"\ndate: "${d}"\nsourceIds: ["${id}"]\nthemeTitles:\n  - "テーマ"\n---\n本文\n`);
      await writeFile(raw(d), JSON.stringify({ date: d, items: [{ id, source: 'S', title: `${d} の出典`, url: `https://e.test/${i}`, publishedAt: `${d}T00:00:00Z`, summary: '概要' }] }));
    }
    await mkdir(dirname(refsPath), { recursive: true });
    await writeFile(refsPath, JSON.stringify({ date: DATES[0], references: [{ id: 's-0ddba11000', url: 'https://e.test/old-ledger' }] }));
    await run('curate-weekly.mjs', [PUBLISH]);
    const md = await readFile(weeklyPath, 'utf8');
    const refs = JSON.parse(await readFile(refsPath, 'utf8')).references;
    const key = md.match(/^columnTopics: \["([a-z-]+)"\]$/m)?.[1];
    assert.ok(COLUMN_TOPICS.some((t) => t.key === key));
    assert.match(md, /\n## 手口を知る：[^\n]+（セキュリティの基礎知識）\n/);
    // 作り直しで本文を書き損ねても公開済みの号を再検証できるように、前の参照は残す
    assert.ok(refs.some((r) => r.id === 's-0ddba11000'));
    assert.ok(refs.filter((r) => r.id !== 's-0ddba11000').every((r) => md.includes(`[^${r.id}]: [`)));
    await run('validate-citations.mjs', [PUBLISH, '--type=weekly']);

    // 参照ファイルの形が壊れていても検証は例外で止まらず、未解決の脚注として扱う
    await writeFile(refsPath, JSON.stringify({ references: { broken: true } }));
    await assert.rejects(() => run('validate-citations.mjs', [PUBLISH, '--type=weekly']), (err) => {
      assert.match(err.stderr, /unresolved citations/);
      return true;
    });

    await rm(refsPath);
    await assert.rejects(() => run('validate-citations.mjs', [PUBLISH, '--type=weekly']), (err) => {
      assert.match(err.stderr, /unresolved citations/);
      return true;
    });
  } finally {
    for (const d of DATES) {
      await rm(post(d), { force: true });
      await rm(raw(d), { force: true });
    }
    await rm(weeklyPath, { force: true });
    await rm(refsPath, { force: true });
  }
});

test('curate-weekly: 参照ファイルを書けないときは、節なしの週刊まとめを出す', async () => {
  try {
    for (const [i, d] of DATES.entries()) {
      const id = `s-bbbb0000${i}`;
      await writeFile(post(d), `---\ntitle: "t"\ndate: "${d}"\nsourceIds: ["${id}"]\n---\n本文\n`);
      await writeFile(raw(d), JSON.stringify({ date: d, items: [{ id, source: 'S', title: 'x', url: `https://e.test/${i}`, publishedAt: `${d}T00:00:00Z` }] }));
    }
    await mkdir(refsPath, { recursive: true }); // 書き出し先がディレクトリなので失敗する
    const r = await run('curate-weekly.mjs', [PUBLISH]);
    assert.match(r.stderr, /::warning::\[curate-weekly\] 手口の解説を省きます/);
    const md = await readFile(weeklyPath, 'utf8');
    assert.doesNotMatch(md, /手口を知る|columnTopics/);
    await run('validate-citations.mjs', [PUBLISH, '--type=weekly']);
  } finally {
    for (const d of DATES) {
      await rm(post(d), { force: true });
      await rm(raw(d), { force: true });
    }
    await rm(weeklyPath, { force: true });
    await rm(refsPath, { recursive: true, force: true });
  }
});

test('curate-weekly: 過去の号の columnTopics を読んで、次の話題を選ぶ', async () => {
  // 全話題を使い済みにした過去号を置く。実在の号より新しい日付なので、いちばん昔に使った扱いの COLUMN_TOPICS[3] が選ばれる
  const past = COLUMN_TOPICS.map((t, i) => ({ path: join(ROOT, 'site', 'src', 'content', 'weekly', `2096-0${i === 3 ? 1 : i + 2}-01.md`), key: t.key }));
  try {
    for (const { path, key } of past) await writeFile(path, `---\ncolumnTopics: ["${key}"]\n---\n`);
    for (const [i, d] of DATES.entries()) {
      const id = `s-bbbb0000${i}`;
      await writeFile(post(d), `---\ntitle: "t"\ndate: "${d}"\nsourceIds: ["${id}"]\n---\n本文\n`);
      await writeFile(raw(d), JSON.stringify({ date: d, items: [{ id, source: 'S', title: 'x', url: `https://e.test/${i}`, publishedAt: `${d}T00:00:00Z` }] }));
    }
    await run('curate-weekly.mjs', [PUBLISH]);
    assert.match(await readFile(weeklyPath, 'utf8'), new RegExp(`^columnTopics: \\["${COLUMN_TOPICS[3].key}"\\]$`, 'm'));
  } finally {
    for (const { path } of past) await rm(path, { force: true });
    for (const d of DATES) {
      await rm(post(d), { force: true });
      await rm(raw(d), { force: true });
    }
    await rm(weeklyPath, { force: true });
    await rm(refsPath, { force: true });
  }
});
