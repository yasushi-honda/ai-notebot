/**
 * セキュリティ版パイプライン（build-security → collect-security → curate-security → validate-citations）を、
 * fetch スタブで end-to-end 実行する。実ネットワーク・実 Vertex AI は使わない。
 * golden の更新: UPDATE_GOLDEN=1 node --test scripts/test/security-pipeline.test.mjs
 */
import { SECURITY_TERMS } from '../lib/security-glossary.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { runSecurityBuild } from '../build-security.mjs';
import { promisify } from 'node:util';
import { readFile, writeFile, mkdir, rm, access } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const execFileAsync = promisify(execFile);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const STUB = pathToFileURL(join(ROOT, 'scripts', 'test', 'fixtures', 'stub-fetch.mjs')).href;
const GOLDEN_DIR = join(ROOT, 'scripts', 'test', 'fixtures', 'golden');
const UPDATE = process.env.UPDATE_GOLDEN === '1';

// 他テストの日付（2099-01-0x / 2098-12-20 / 2097-06-10）と、収集の直近7日窓の両方から離す
const DATE = '2097-07-12';
const rawPath = join(ROOT, 'data', 'raw-security', `${DATE}.json`);
const postPath = join(ROOT, 'site', 'src', 'content', 'security', `${DATE}.md`);

async function exists(p) {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

async function run(script, args, env) {
  try {
    const { stdout, stderr } = await execFileAsync('node', [join(ROOT, 'scripts', script), ...args], {
      env: { ...process.env, NODE_OPTIONS: `--import=${STUB}`, GEMINI_ACCESS_TOKEN: 'stub', ...env },
    });
    return { code: 0, stdout, stderr };
  } catch (err) {
    return { code: err.code, stdout: err.stdout ?? '', stderr: err.stderr ?? '' };
  }
}

async function cleanup() {
  await rm(rawPath, { force: true });
  await rm(postPath, { force: true });
}

test('build-security: 収集→生成→出典検証が通り、記事・アーカイブが書かれる（対策・用語の除外経路を含む）', async () => {
  try {
    const r = await run('build-security.mjs', [DATE, '--strict'], { STUB_RSS_DATE: DATE });
    assert.equal(r.code, 0, r.stdout + r.stderr);
    const post = await readFile(postPath, 'utf8');

    // 存在しない id を引用した対策と、出典に無い用語は検証で除外される（警告ログが出る）
    // 劣化は Actions のアノテーション（::warning::）で見える（通知経路が無いため）
    assert.match(r.stderr, /::warning::\[curate-security\] 「テーマ乙不正」で対策・用語を2件除外しました/);
    assert.match(r.stderr, /このテーマに与えられていない id/);
    assert.match(r.stderr, /用語が引用した出典の本文に見当たりません/);
    // スタブ環境では本文取得ができないため、要約の補強の失敗も警告される（理由は URL を除いてまとめられる）
    assert.match(r.stderr, /::warning::\[collect-security\] 要約の補強が\d+件中0件しか成功しませんでした（失敗の内訳: [^×]+×\d+）/);
    assert.ok(!/DNS解決先が許可されないアドレスです: https/.test(r.stderr), '集計キーに URL が混ざらない');
    assert.ok(!post.includes('s-ffffffffff'));
    assert.ok(!post.includes('出典に無い語'));
    // 通った対策・用語は本文と frontmatter の両方に出る
    assert.match(post, /### すぐできる対策\n\n- 旧版を使っている場合、該当製品の利用者は、最新版へ更新してください\[\^s-[0-9a-f]+\]。/);
    // 定義文は辞書（SECURITY_TERMS）から引く。文言を直すたびにテストを書き換えなくて済むように
    const vuln = SECURITY_TERMS.find((e) => e.term === '脆弱性');
    const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(post, new RegExp(`## 今日の用語\\n\\n- <strong>脆弱性</strong>（ぜいじゃくせい）：${esc(vuln.definition)}(?:\\[\\^s-[0-9a-f]+\\])+。`));
    assert.match(post, /^glossary: \[\{"term":"脆弱性","reading":"ぜいじゃくせい"/m);
    // 記事冒頭の「今日のポイント」: 検証済みの見出し1文と対策だけ。存在しない id を引用した見出し（乙不正）は載らない
    assert.match(post, /^---\n[\s\S]*?\n---\n## 今日のポイント\n\n- <strong>テーマ甲<\/strong>：テーマ甲で脆弱性が報告された\[\^s-[0-9a-f]+\]。\n- <strong>テーマ丙<\/strong>：/);
    assert.ok(!post.includes('テーマ乙不正の要点'));
    assert.match(post, /### 今日まずやること\n\n- 旧版を使っている場合、該当製品の利用者は、最新版へ更新してください/);
    assert.match(r.stderr, /::warning::\[curate-security\] 「テーマ乙不正」で対策・用語を2件除外しました/);
    // 見出し1文の除外は、対策・用語の除外とは別の警告で、ポイントから外れることと縮小を伝える
    assert.match(r.stderr, /::warning::\[curate-security\] 「テーマ乙不正」の見出し1文を除外しました（記事冒頭の「今日のポイント」から外れます）/);
    assert.match(r.stderr, /::warning::\[curate-security\] 「今日のポイント」は2\/3テーマ分です/);
    assert.ok(post.indexOf('## 今日のポイント') < post.indexOf('## 今日のトピック'), 'ポイントが先頭');
    assert.match(r.stdout, /出典検証|unresolved: 0/);

    if (UPDATE) {
      await mkdir(GOLDEN_DIR, { recursive: true });
      await writeFile(join(GOLDEN_DIR, 'security-post.md'), post, 'utf8');
    } else {
      assert.equal(post, await readFile(join(GOLDEN_DIR, 'security-post.md'), 'utf8'));
    }
  } finally {
    await cleanup();
  }
});

const assertColumn = async () => {
  const post = await readFile(postPath, 'utf8');
  assert.match(post, /^kind: "column"$/m);
  const archive = JSON.parse(await readFile(rawPath, 'utf8'));
  assert.deepEqual(archive.items, []);
  assert.ok(archive.references.length > 0);
};

test('build-security: 収集に失敗したらコラムを出す。--strict はコラムを作らず exit 1', async () => {
  try {
    const strict = await run('build-security.mjs', [DATE, '--strict'], {}); // STUB_RSS_DATE なし → 全フィード 404
    assert.equal(strict.code, 1);
    assert.equal(await exists(rawPath), false);
    assert.equal(await exists(postPath), false);

    const lenient = await run('build-security.mjs', [DATE], {});
    assert.equal(lenient.code, 0, lenient.stdout + lenient.stderr);
    assert.match(lenient.stdout + lenient.stderr, /::warning::\[build-security\] 収集に失敗しました/);
    await assertColumn();
  } finally {
    await cleanup();
  }
});

test('build-security: 記事生成に失敗してもコラムを出し、後で成功すればニュースに置き換わる。失敗すればコラムは残る', async () => {
  try {
    const failed = await run('build-security.mjs', [DATE], { STUB_RSS_DATE: DATE, GEMINI_ACCESS_TOKEN: '' });
    assert.equal(failed.code, 0, failed.stdout + failed.stderr);
    assert.match(failed.stderr, /記事生成に失敗しました/);
    await assertColumn();

    const column = await readFile(postPath, 'utf8');
    await run('build-security.mjs', [DATE], {}); // 後の枠も失敗
    assert.equal(await readFile(postPath, 'utf8'), column);

    const ok = await run('build-security.mjs', [DATE], { STUB_RSS_DATE: DATE });
    assert.equal(ok.code, 0, ok.stdout + ok.stderr);
    assert.doesNotMatch(await readFile(postPath, 'utf8'), /^kind: "column"$/m);
  } finally {
    await cleanup();
  }
});

test('runSecurityBuild: ニュースの出典検証に失敗したらコラムに進む。コラムの復元に失敗したら exit 1', async () => {
  try {
    const calls = [];
    const spawn = (_cmd, args) => {
      const script = args[0].split('/').pop();
      calls.push(script);
      return { status: script === 'validate-citations.mjs' && !calls.includes('column-security.mjs') ? 1 : 0 };
    };
    assert.equal(await runSecurityBuild({ dateArg: DATE, strict: false, spawn }), 0);
    assert.deepEqual(calls, ['collect-security.mjs', 'curate-security.mjs', 'validate-citations.mjs', 'column-security.mjs', 'validate-citations.mjs']);
  } finally {
    await cleanup();
  }
});

test('column-security --write: 既にニュースの記事がある日は上書きしない', async () => {
  try {
    await mkdir(dirname(postPath), { recursive: true });
    await writeFile(postPath, '---\ntitle: "news"\n---\n本文', 'utf8');
    const r = await run('column-security.mjs', [DATE, '--write'], {});
    assert.equal(r.code, 1);
    assert.match(await readFile(postPath, 'utf8'), /title: "news"/);
  } finally {
    await cleanup();
  }
});

test('runSecurityBuild: コラムの出典検証に失敗したら、記事もアーカイブも残さない', async () => {
  try {
    const spawn = (_cmd, args) => {
      const script = args[0].split('/').pop();
      if (script === 'column-security.mjs') {
        writeFileSync(rawPath, '{}');
        writeFileSync(postPath, 'x');
        return { status: 0 };
      }
      return { status: 1 };
    };
    const code = await runSecurityBuild({ dateArg: DATE, strict: false, spawn });
    assert.equal(code, 0);
    assert.equal(await exists(rawPath), false);
    assert.equal(await exists(postPath), false);
  } finally {
    await cleanup();
  }
});

test('build-security: 同日に生成済みの記事があり再実行が失敗しても、公開済みの記事とアーカイブを保持する', async () => {
  try {
    await mkdir(dirname(rawPath), { recursive: true });
    await mkdir(dirname(postPath), { recursive: true });
    await writeFile(rawPath, '{"items":[]}', 'utf8');
    await writeFile(postPath, '既存の記事', 'utf8');
    const r = await run('build-security.mjs', [DATE], {}); // 収集に失敗する
    assert.equal(r.code, 0);
    assert.equal(await readFile(postPath, 'utf8'), '既存の記事');
    assert.equal(await readFile(rawPath, 'utf8'), '{"items":[]}');
  } finally {
    await cleanup();
  }
});
