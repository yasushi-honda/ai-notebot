import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFile, rm, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const execFileAsync = promisify(execFile);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
// 火曜（ソース数の要件は10）。他テストの日付と衝突しない専用日付。
const DATE = '2095-03-08';
assert.equal(new Date(`${DATE}T00:00:00Z`).getUTCDay(), 2);

async function run(items) {
  const path = join(ROOT, 'data', 'raw', `${DATE}.json`);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify({ date: DATE, items }), 'utf8');
  try {
    const { stdout } = await execFileAsync('node', [join(ROOT, 'scripts', 'verify-archive.mjs'), DATE]);
    return { code: 0, out: stdout };
  } catch (err) {
    return { code: err.code, out: `${err.stdout}${err.stderr}` };
  } finally {
    await rm(path, { force: true });
  }
}

const mainItems = (nSources, perSource) =>
  Array.from({ length: nSources * perSource }, (_, i) => ({ source: `S${i % nSources}`, sourceType: 'media', title: `t${i}`, url: `https://e.test/${i}` }));
const edgeItems = (n) => Array.from({ length: n }, (_, i) => ({ source: `Edge${i}`, sourceType: 'edge', title: `e${i}`, url: `https://edge.test/${i}` }));

test('verify-archive: 本体が基準ちょうど（10ソース・50件）なら通る', async () => {
  const r = await run(mainItems(10, 5));
  assert.equal(r.code, 0, r.out);
});

test('verify-archive: 本体が9ソースなら、edge を足して10ソースに見えても不合格（補足でしきい値を満たさせない）', async () => {
  const r = await run([...mainItems(9, 6), ...edgeItems(3)]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /sources=9/);
});

test('verify-archive: 本体が49件なら、edge を足して50件以上に見えても不合格', async () => {
  const r = await run([...mainItems(10, 4), ...mainItems(10, 1).slice(0, 9), ...edgeItems(3)]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /items=49/);
});
