import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { withTimeout, TimeoutError } from '../lib/timeout.mjs';

const execFileAsync = promisify(execFile);
const sleep = (ms, v) => new Promise((r) => setTimeout(() => r(v), ms));

test('withTimeout: 期限前に解決すれば値をそのまま返す（解決済みの promise でも）', async () => {
  assert.equal(await withTimeout(sleep(5, 'ok'), 1000), 'ok');
  assert.equal(await withTimeout(Promise.resolve(7), 1000), 7);
});

test('withTimeout: 期限前に reject すれば元のエラーをそのまま伝える（TimeoutError に化けない）', async () => {
  const boom = new Error('boom');
  await assert.rejects(withTimeout(Promise.reject(boom), 1000), (err) => err === boom && !(err instanceof TimeoutError));
});

test('withTimeout: 期限を超えたら TimeoutError（label とおおよその秒数を含む）', async () => {
  await assert.rejects(withTimeout(sleep(500), 20, '補足収集'), (err) => {
    assert.ok(err instanceof TimeoutError);
    assert.ok(err instanceof Error);
    assert.match(err.message, /^補足収集が \d+ 秒以内に終わりませんでした$/);
    return true;
  });
  // 0ms でも例外になる（解決が間に合わなければ）
  await assert.rejects(withTimeout(sleep(50), 0), TimeoutError);
});

test('withTimeout: 解決後はタイマーが残らず、長い期限でもプロセスが居残らない（clearTimeout）', async () => {
  const code = `
    import { withTimeout } from ${JSON.stringify(new URL('../lib/timeout.mjs', import.meta.url).href)};
    await withTimeout(Promise.resolve(1), 60_000);
  `;
  const started = Date.now();
  await execFileAsync('node', ['--input-type=module', '-e', code], { timeout: 20_000 });
  assert.ok(Date.now() - started < 10_000, '60秒のタイマーが残っていれば、ここで10秒以上かかる');
});

test('exitSoon: 他に処理が残っていなければ即終了し、居残る処理があれば指定時間後に強制終了する（終了コードは exitCode に従う）', async () => {
  const url = JSON.stringify(new URL('../lib/timeout.mjs', import.meta.url).href);
  // 居残る処理（setInterval）があっても、exitSoon(100) で終わる。exitCode=3 が伝わる
  const hang = `import { exitSoon } from ${url}; setInterval(() => {}, 1000); process.exitCode = 3; exitSoon(100);`;
  await assert.rejects(execFileAsync('node', ['--input-type=module', '-e', hang], { timeout: 20_000 }), (err) => err.code === 3);
  // 居残りが無ければ、unref したタイマーは待たずに通常どおり終了（0）
  const idle = `import { exitSoon } from ${url}; exitSoon(60_000);`;
  const started = Date.now();
  await execFileAsync('node', ['--input-type=module', '-e', idle], { timeout: 20_000 });
  assert.ok(Date.now() - started < 10_000);
});
