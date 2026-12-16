import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadRecentUrls, selectCandidates, runCollection, effectiveMaxAgeDays } from '../lib/collect-core.mjs';

// テスト対象が進捗を console に出す。出力がテストランナーの通信と混ざると CI で
// 「Unable to deserialize cloned data」になることがあるため、このファイルでは黙らせる。
for (const method of ['log', 'warn', 'error']) mock.method(console, method, () => {});

async function tmpRaw() {
  return mkdtemp(join(tmpdir(), 'collect-core-test-'));
}
async function exists(p) {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}
const day = (d) => new Date(`${d}T00:00:00Z`);
const archive = (urls) => JSON.stringify({ items: urls.map((url) => ({ url })) });

test('loadRecentUrls: 窓の境界（targetDate - lookbackDays は含み、その前日と targetDate 当日は含まない）', async () => {
  const rawDir = await tmpRaw();
  try {
    await writeFile(join(rawDir, '2099-03-02.json'), archive(['https://e.test/too-old'])); // 窓の1日前
    await writeFile(join(rawDir, '2099-03-03.json'), archive(['https://e.test/edge'])); // 窓の先頭（target-7日）
    await writeFile(join(rawDir, '2099-03-09.json'), archive(['https://e.test/yesterday']));
    await writeFile(join(rawDir, '2099-03-10.json'), archive(['https://e.test/same-day'])); // 当日は除外対象外
    const seen = await loadRecentUrls({ rawDir, targetDate: day('2099-03-10'), lookbackDays: 7 });
    assert.deepEqual([...seen].sort(), ['https://e.test/edge', 'https://e.test/yesterday']);
  } finally {
    await rm(rawDir, { recursive: true, force: true });
  }
});

test('loadRecentUrls: 日付形式でないファイル名は無視し、壊れた JSON があっても他のファイルの URL は集める', async () => {
  const rawDir = await tmpRaw();
  try {
    await writeFile(join(rawDir, 'notes.json'), archive(['https://e.test/ignored']));
    await writeFile(join(rawDir, '2099-03-08.json'), '{ 壊れた');
    await writeFile(join(rawDir, '2099-03-09.json'), archive(['https://e.test/ok']));
    const seen = await loadRecentUrls({ rawDir, targetDate: day('2099-03-10'), lookbackDays: 7 });
    assert.deepEqual([...seen], ['https://e.test/ok']);
  } finally {
    await rm(rawDir, { recursive: true, force: true });
  }
});

test('loadRecentUrls: rawDir が存在しなければ空の Set', async () => {
  const seen = await loadRecentUrls({ rawDir: join(tmpdir(), 'no-such-dir-collect-core'), targetDate: day('2099-03-10'), lookbackDays: 7 });
  assert.equal(seen.size, 0);
});

test('selectCandidates: 鮮度（JST 24時まで・3日以内）・正規化 URL での重複・1ソース上限・既出 URL を適用する', () => {
  const targetDate = day('2099-03-10'); // JST 2099-03-10 の 09:00 相当。終端は 2099-03-10T15:00Z
  const mk = (source, path, iso) => ({ source, sourceType: 'media', title: path, url: `https://e.test/${path}`, date: new Date(iso), description: '' });
  const all = [
    mk('A', 'fresh1', '2099-03-10T14:59:00Z'), // 終端の1分前 → 採用
    mk('A', 'future', '2099-03-10T15:00:00Z'), // 終端ちょうど → 除外（< futureCutoff）
    mk('A', 'edge-old', '2099-03-07T15:00:00Z'), // 窓の先頭ちょうど → 採用
    mk('A', 'too-old', '2099-03-07T14:59:00Z'), // 1分古い → 除外
    mk('A', 'seen-before', '2099-03-10T10:00:00Z'), // 既出 URL
    { ...mk('A', 'dup', '2099-03-10T09:00:00Z'), url: 'https://e.test/dup?utm_source=x' },
    { ...mk('B', 'dup', '2099-03-10T08:00:00Z'), url: 'https://e.test/dup' }, // 正規化すると同一
    mk('C', 'c1', '2099-03-10T07:00:00Z'),
    mk('C', 'c2', '2099-03-10T06:00:00Z'),
    mk('C', 'c3', '2099-03-10T05:00:00Z'),
    mk('C', 'c4', '2099-03-10T04:00:00Z'), // C は4件あるが上限3件
  ];
  const out = selectCandidates({
    all,
    targetDate,
    recentUrls: new Set(['https://e.test/seen-before']),
    maxAgeDays: 3,
    maxPerSource: 3,
  });
  const urls = out.map((c) => c.url);
  assert.ok(urls.includes('https://e.test/fresh1'));
  assert.ok(urls.includes('https://e.test/edge-old'));
  assert.ok(!urls.includes('https://e.test/future'));
  assert.ok(!urls.includes('https://e.test/too-old'));
  assert.ok(!urls.includes('https://e.test/seen-before'));
  assert.equal(urls.filter((u) => u.startsWith('https://e.test/dup')).length, 1);
  assert.equal(out.filter((c) => c.source === 'C').length, 3);
  assert.ok(out.every((c) => /^s-[0-9a-f]+$/.test(c.id)));
});

function profileWith(rawDir, items, overrides = {}) {
  return {
    rawDir,
    rawLabel: 'raw',
    feeds: [],
    collectExtra: async () => ({ items, successCount: 1 }),
    maxAgeDays: 3,
    dedupLookbackDays: 7,
    maxPerSource: 8,
    minSuccessSources: 1,
    minTotalItems: 2,
    ...overrides,
  };
}
const item = (n) => ({ source: 'S', sourceType: 'media', title: `t${n}`, url: `https://e.test/p${n}`, date: new Date('2099-03-10T10:00:00Z'), description: `d${n}` });

test('runCollection: しきい値を満たせばアーカイブを書き、前日アーカイブの URL は候補から落ちる', async () => {
  const rawDir = await tmpRaw();
  try {
    await writeFile(join(rawDir, '2099-03-09.json'), archive(['https://e.test/p1']));
    const r = await runCollection(profileWith(rawDir, [item(1), item(2), item(3)]), '2099-03-10');
    assert.equal(r.ok, true);
    const written = JSON.parse(await readFile(join(rawDir, '2099-03-10.json'), 'utf8'));
    assert.deepEqual(written.items.map((i) => i.url).sort(), ['https://e.test/p2', 'https://e.test/p3']);
    assert.equal(written.sourceSuccessCount, 1);
  } finally {
    await rm(rawDir, { recursive: true, force: true });
  }
});

test('runCollection: 候補件数がしきい値未満なら ok:false でアーカイブを書かない', async () => {
  const rawDir = await tmpRaw();
  try {
    const r = await runCollection(profileWith(rawDir, [item(1)], { minTotalItems: 2 }), '2099-03-10');
    assert.equal(r.ok, false);
    assert.equal(await exists(join(rawDir, '2099-03-10.json')), false);
  } finally {
    await rm(rawDir, { recursive: true, force: true });
  }
});

test('runCollection: 成功ソース数がしきい値未満なら ok:false でアーカイブを書かない', async () => {
  const rawDir = await tmpRaw();
  try {
    const r = await runCollection(profileWith(rawDir, [item(1), item(2), item(3)], { minSuccessSources: 2 }), '2099-03-10');
    assert.equal(r.ok, false);
    assert.equal(await exists(join(rawDir, '2099-03-10.json')), false);
  } finally {
    await rm(rawDir, { recursive: true, force: true });
  }
});

test('effectiveMaxAgeDays: weekendMaxAgeDays 未指定なら曜日によらず maxAgeDays', () => {
  const p = { maxAgeDays: 3 };
  assert.equal(effectiveMaxAgeDays(p, new Date('2026-11-01T00:00:00Z')), 3); // 日
});

test('effectiveMaxAgeDays: 土日月(JST日付)だけ weekendMaxAgeDays、火〜金は maxAgeDays', () => {
  const p = { maxAgeDays: 3, weekendMaxAgeDays: 5 };
  assert.equal(effectiveMaxAgeDays(p, new Date('2026-10-31T00:00:00Z')), 5); // 土
  assert.equal(effectiveMaxAgeDays(p, new Date('2026-11-01T00:00:00Z')), 5); // 日
  assert.equal(effectiveMaxAgeDays(p, new Date('2026-11-02T00:00:00Z')), 5); // 月（週末に窓を使い切った後の枯渇対策）
  assert.equal(effectiveMaxAgeDays(p, new Date('2026-11-03T00:00:00Z')), 3); // 火
  assert.equal(effectiveMaxAgeDays(p, new Date('2026-10-30T00:00:00Z')), 3); // 金
});

test('runCollection: 週末は weekendMaxAgeDays まで遡って候補に入れる', async () => {
  const rawDir = await tmpRaw();
  try {
    // 10-28(水)の項目は、月曜11-02の窓(3日)では落ち、日曜11-01の週末窓(5日)では入る
    const old = { ...item(1), date: new Date('2026-10-28T10:00:00Z') };
    const weekday = await runCollection(profileWith(rawDir, [old], { minTotalItems: 1, weekendMaxAgeDays: 5 }), '2026-11-02');
    assert.equal(weekday.ok, false);
    const r = await runCollection(profileWith(rawDir, [old], { minTotalItems: 1, weekendMaxAgeDays: 5 }), '2026-11-01');
    assert.equal(r.ok, true);
  } finally {
    await rm(rawDir, { recursive: true, force: true });
  }
});

test('runCollection: 候補不足でも shortfallRetries があれば待機後に再収集し、回復すればアーカイブを書く', async () => {
  const rawDir = await tmpRaw();
  try {
    let calls = 0;
    const sleeps = [];
    const profile = profileWith(rawDir, [], {
      collectExtra: async () => ({ items: ++calls === 1 ? [item(1)] : [item(1), item(2), item(3)], successCount: 1 }),
      shortfallRetries: 1,
      shortfallRetryDelayMs: 1234,
      sleep: async (ms) => void sleeps.push(ms),
    });
    const r = await runCollection(profile, '2099-03-10');
    assert.equal(r.ok, true);
    assert.equal(r.count, 3);
    assert.equal(calls, 2);
    assert.deepEqual(sleeps, [1234]);
    assert.equal(await exists(join(rawDir, '2099-03-10.json')), true);
  } finally {
    await rm(rawDir, { recursive: true, force: true });
  }
});

test('runCollection: 再収集しても不足なら回数上限で ok:false（閾値は下げずアーカイブも書かない）', async () => {
  const rawDir = await tmpRaw();
  try {
    let calls = 0;
    const profile = profileWith(rawDir, [], {
      collectExtra: async () => ({ items: (calls++, [item(1)]), successCount: 1 }),
      shortfallRetries: 2,
      sleep: async () => {},
    });
    const r = await runCollection(profile, '2099-03-10');
    assert.equal(r.ok, false);
    assert.equal(calls, 3); // 初回 + 再収集2回
    assert.equal(await exists(join(rawDir, '2099-03-10.json')), false);
  } finally {
    await rm(rawDir, { recursive: true, force: true });
  }
});

test('runCollection: shortfallRetries 未指定なら再収集せず待機もしない（既定 0）', async () => {
  const rawDir = await tmpRaw();
  try {
    let calls = 0;
    const profile = profileWith(rawDir, [], {
      collectExtra: async () => ({ items: (calls++, [item(1)]), successCount: 1 }),
      sleep: async () => assert.fail('待機してはいけない'),
    });
    assert.equal((await runCollection(profile, '2099-03-10')).ok, false);
    assert.equal(calls, 1);
  } finally {
    await rm(rawDir, { recursive: true, force: true });
  }
});

test('normalizeUrl/makeId: YouTube の watch URL は動画 ID（v）を保つ。別動画は別 ID、同一動画は同一 ID', async () => {
  const { normalizeUrl, makeId } = await import('../lib/source-id.mjs');
  const a = 'https://www.youtube.com/watch?v=jgPRijtENYI';
  const b = 'https://www.youtube.com/watch?v=w8gtRpm40QA';
  assert.notEqual(normalizeUrl(a), normalizeUrl(b));
  assert.notEqual(makeId(a), makeId(b));
  // 同一動画は、トラッキング用の余計なクエリやフラグメントが付いても同じ
  assert.equal(normalizeUrl(a), normalizeUrl(`${a}&utm_source=x#t=10`));
  assert.equal(makeId(a), makeId(`${a}&feature=share`));
  // v 以外のクエリは従来どおり落とす（他サイトの挙動は変えない）
  assert.equal(normalizeUrl('https://example.test/post/?utm=1#x'), 'https://example.test/post');
  // youtube.com でも watch 以外は従来どおり
  assert.equal(normalizeUrl('https://www.youtube.com/channel/UCabc?x=1'), 'https://www.youtube.com/channel/UCabc');
});

test('selectCandidates: 別々の YouTube 動画は両方残り、7日以内に既出の同一動画だけを除外する', () => {
  const a = 'https://www.youtube.com/watch?v=aaaaaaaaaaa';
  const b = 'https://www.youtube.com/watch?v=bbbbbbbbbbb';
  const c = 'https://www.youtube.com/watch?v=ccccccccccc';
  const date = new Date('2026-12-14T00:00:00Z');
  const mk = (url, source) => ({ source, sourceType: 'vendor', title: url, url, date, description: 'd' });
  const targetDate = new Date('2026-12-14T00:00:00Z');
  const out = selectCandidates({
    all: [mk(a, 'OpenAI (YouTube)'), mk(b, 'Anthropic (YouTube)'), mk(c, 'NVIDIA (YouTube)')],
    targetDate,
    recentUrls: new Set([normalizeUrlForTest(c)]),
    maxAgeDays: 3,
    maxPerSource: 8,
  });
  assert.deepEqual(out.map((i) => i.url).sort(), [a, b]);
});

import { normalizeUrl as normalizeUrlForTest } from '../lib/source-id.mjs';

test('normalizeUrl/makeId: youtu.be 短縮リンクは同じ動画の watch URL と同一キー・同一 id になる', async () => {
  const { normalizeUrl, makeId } = await import('../lib/source-id.mjs');
  const watch = 'https://www.youtube.com/watch?v=jgPRijtENYI';
  assert.equal(normalizeUrl('https://youtu.be/jgPRijtENYI'), watch);
  assert.equal(normalizeUrl('https://youtu.be/jgPRijtENYI?si=abc&t=10'), watch);
  assert.equal(makeId('https://youtu.be/jgPRijtENYI'), makeId(watch));
  assert.notEqual(normalizeUrl('https://youtu.be/w8gtRpm40QA'), watch);
});

test('selectCandidates: 直近7日に youtu.be で既出の動画は、公式フィードの watch URL 側でも除外する', () => {
  const targetDate = new Date('2026-12-14T00:00:00Z');
  const date = new Date('2026-12-14T00:00:00Z');
  const out = selectCandidates({
    all: [{ source: 'OpenAI (YouTube)', sourceType: 'vendor', title: 't', url: 'https://www.youtube.com/watch?v=jgPRijtENYI', date, description: 'd' }],
    targetDate,
    recentUrls: new Set([normalizeUrlForTest('https://youtu.be/jgPRijtENYI')]),
    maxAgeDays: 3,
    maxPerSource: 8,
  });
  assert.equal(out.length, 0);
});

// --- 補足収集（supplement: ローカルAI・フィジカルAI欄） ---

const supItem = (n) => ({ id: `s-sup${n}`, source: 'Edge', sourceType: 'edge', title: `e${n}`, url: `https://edge.test/p${n}`, publishedAt: '2099-03-10T10:00:00.000Z', summary: '' });

test('runCollection: 補足項目はしきい値に数えない（本体が1件不足なら補足が何件あっても ok:false で何も書かない）', async () => {
  const rawDir = await tmpRaw();
  try {
    const profile = profileWith(rawDir, [item(1)], {
      minTotalItems: 2, // 本体は1件で不足
      supplement: async () => ({ items: [supItem(1), supItem(2), supItem(3)], payload: { edgeStatus: 'ok' } }),
    });
    const r = await runCollection(profile, '2099-03-10');
    assert.equal(r.ok, false);
    assert.equal(await exists(join(rawDir, '2099-03-10.json')), false);
  } finally {
    await rm(rawDir, { recursive: true, force: true });
  }
});

test('runCollection: しきい値ちょうどの本体に補足を足して書き出し、payload を最上位に、count と sourceSuccessCount は本体のまま', async () => {
  const rawDir = await tmpRaw();
  try {
    const profile = profileWith(rawDir, [item(1), item(2)], {
      minTotalItems: 2, // 本体はちょうど2件
      supplement: async () => ({ items: [supItem(1)], payload: { references: [{ id: 's-ref1' }], edgeStatus: 'ok' } }),
    });
    const r = await runCollection(profile, '2099-03-10');
    assert.equal(r.ok, true);
    assert.equal(r.count, 2, '戻り値の count は本体の件数');
    const archive = JSON.parse(await readFile(join(rawDir, '2099-03-10.json'), 'utf8'));
    assert.equal(archive.sourceSuccessCount, 1, '補足は成功ソース数に数えない');
    assert.equal(archive.items.length, 3);
    assert.equal(archive.items.at(-1).sourceType, 'edge');
    assert.equal(archive.edgeStatus, 'ok');
    assert.deepEqual(archive.references, [{ id: 's-ref1' }]);
  } finally {
    await rm(rawDir, { recursive: true, force: true });
  }
});

test('runCollection: 補足収集が例外でも本体は成功し、supplementFailurePayload を書く', async () => {
  const rawDir = await tmpRaw();
  try {
    const profile = profileWith(rawDir, [item(1), item(2)], {
      supplement: async () => {
        throw new Error('boom');
      },
      supplementFailurePayload: { references: [], edgeStatus: 'failed' },
    });
    const r = await runCollection(profile, '2099-03-10');
    assert.equal(r.ok, true);
    const archive = JSON.parse(await readFile(join(rawDir, '2099-03-10.json'), 'utf8'));
    assert.equal(archive.edgeStatus, 'failed');
    assert.equal(archive.items.length, 2);
  } finally {
    await rm(rawDir, { recursive: true, force: true });
  }
});

test('runCollection: 補足収集が時間上限を超えても本体は成功する', async () => {
  const rawDir = await tmpRaw();
  try {
    const profile = profileWith(rawDir, [item(1), item(2)], {
      supplement: () => new Promise(() => {}), // 終わらない
      supplementTimeoutMs: 20,
      supplementFailurePayload: { edgeStatus: 'failed' },
    });
    const r = await runCollection(profile, '2099-03-10');
    assert.equal(r.ok, true);
    const archive = JSON.parse(await readFile(join(rawDir, '2099-03-10.json'), 'utf8'));
    assert.equal(archive.edgeStatus, 'failed');
  } finally {
    await rm(rawDir, { recursive: true, force: true });
  }
});

test('loadRecentUrls: excludeSourceTypes に挙げた sourceType（edge）の URL は集めない。指定しなければ全件', async () => {
  const rawDir = await tmpRaw();
  try {
    await writeFile(
      join(rawDir, '2099-03-09.json'),
      JSON.stringify({ items: [{ url: 'https://e.test/main', sourceType: 'media' }, { url: 'https://e.test/edge', sourceType: 'edge' }] }),
    );
    const base = { rawDir, targetDate: day('2099-03-10'), lookbackDays: 7 };
    assert.deepEqual([...(await loadRecentUrls(base))].sort(), ['https://e.test/edge', 'https://e.test/main']);
    assert.deepEqual([...(await loadRecentUrls({ ...base, excludeSourceTypes: ['edge'] }))], ['https://e.test/main']);
  } finally {
    await rm(rawDir, { recursive: true, force: true });
  }
});

test('runCollection: 前日に補足（edge）だけで拾った URL は、翌日の本体候補を落とさない（しきい値ちょうどの本体が不足しない）', async () => {
  const rawDir = await tmpRaw();
  try {
    await writeFile(
      join(rawDir, '2099-03-09.json'),
      JSON.stringify({ items: [{ url: 'https://e.test/p2', sourceType: 'edge' }] }), // 本体の item(2) と同じ URL
    );
    const r = await runCollection(profileWith(rawDir, [item(1), item(2)], { minTotalItems: 2 }), '2099-03-10');
    assert.equal(r.ok, true, '前日の edge の URL で本体が1件落ちて、しきい値を割らない');
    assert.equal(r.count, 2);
  } finally {
    await rm(rawDir, { recursive: true, force: true });
  }
});

test('runCollection: しきい値を満たさない日は、補足収集を一度も呼ばない（無駄な外部アクセスをしない）', async () => {
  const rawDir = await tmpRaw();
  try {
    let called = 0;
    const profile = profileWith(rawDir, [item(1)], {
      minTotalItems: 2,
      supplement: async () => {
        called++;
        return { items: [], payload: {} };
      },
    });
    const r = await runCollection(profile, '2099-03-10');
    assert.equal(r.ok, false);
    assert.equal(called, 0);
  } finally {
    await rm(rawDir, { recursive: true, force: true });
  }
});

test('runCollection: 補足の payload は追加のフィールドだけ。本体の date・sourceSuccessCount・items は上書きさせない', async () => {
  const rawDir = await tmpRaw();
  try {
    const profile = profileWith(rawDir, [item(1), item(2)], {
      supplement: async () => ({
        items: [],
        payload: { date: '1999-01-01', collectedAt: 'x', sourceSuccessCount: 999, items: [], edgeStatus: 'ok' },
      }),
    });
    await runCollection(profile, '2099-03-10');
    const archive = JSON.parse(await readFile(join(rawDir, '2099-03-10.json'), 'utf8'));
    assert.equal(archive.date, '2099-03-10');
    assert.equal(archive.sourceSuccessCount, 1);
    assert.equal(archive.items.length, 2);
    assert.notEqual(archive.collectedAt, 'x');
    assert.equal(archive.edgeStatus, 'ok', '追加のフィールドは反映される');
  } finally {
    await rm(rawDir, { recursive: true, force: true });
  }
});
