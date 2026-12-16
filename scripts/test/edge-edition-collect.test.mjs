import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

for (const method of ['log', 'warn', 'error']) mock.method(console, method, () => {});

import { assessEdgeHealth } from '../lib/edge-health.mjs';
import { collectEdgeFeeds, PROFILE } from '../collect-edge.mjs';
import { runCollection } from '../lib/collect-core.mjs';
import { EDGE_EDITION_FEEDS } from '../lib/feeds.mjs';

const f = (source, category, platform, status = 'ok', count = 3, coversWindow = true) => ({ source, category, platform, status, count, coversWindow });

test('assessEdgeHealth: 3本以上・2サービス以上・公式/メディア2本以上を全て満たせば健全', () => {
  const r = assessEdgeHealth([f('a', 'official', 'github'), f('m', 'media', 'ieee'), f('c', 'community', 'zenn')]);
  assert.equal(r.healthy, true);
  assert.equal(r.reason, null);
});

test('assessEdgeHealth: 境界 — 取得できたフィードが2本なら不健全、3本なら健全', () => {
  assert.equal(assessEdgeHealth([f('a', 'official', 'github'), f('b', 'community', 'zenn')]).healthy, false);
  assert.equal(assessEdgeHealth([f('a', 'official', 'github'), f('b', 'community', 'zenn'), f('c', 'media', 'ieee')]).healthy, true);
});

test('assessEdgeHealth: 同じサービスのタグだけが3本取れた日は不健全（「ニュース無し」と誤認しない）', () => {
  const r = assessEdgeHealth([f('a', 'official', 'zenn'), f('b', 'community', 'zenn'), f('c', 'community', 'zenn')]);
  assert.equal(r.healthy, false);
  assert.match(r.reason, /偏っています/);
});

test('assessEdgeHealth: 公式・メディアが2本未満なら不健全（実践記事だけ、または Ollama のリリース1本だけで満たさない）', () => {
  const r = assessEdgeHealth([f('a', 'community', 'zenn'), f('b', 'community', 'qiita'), f('c', 'community', 'qiita')]);
  assert.equal(r.healthy, false);
  assert.match(r.reason, /公式・メディア/);
  // Ollama（official・ほぼ毎日項目を返す）と Zenn だけが取れ、Raspberry Pi・IEEE・Qiita が全滅した日は、ニュース無しと誤認しない
  const partial = [
    f('Ollama', 'official', 'github'), f('Zenn1', 'community', 'zenn'), f('Zenn2', 'community', 'zenn'),
    f('Pi', 'official', 'raspberrypi', 'failed', 0), f('IEEE', 'media', 'ieee', 'failed', 0), f('Qiita', 'community', 'qiita', 'failed', 0),
  ];
  const p = assessEdgeHealth(partial);
  assert.equal(p.healthy, false);
  assert.equal(p.officialOrMediaFeeds, 1);
  // 公式・メディアが2本取れていれば（Ollama + IEEE）健全
  assert.equal(assessEdgeHealth([...partial.slice(0, 3), f('IEEE', 'media', 'ieee')]).healthy, true);
});

test('assessEdgeHealth: ゼロ件（empty）と失敗（failed）のフィードは数えない', () => {
  const feeds = [f('a', 'official', 'github'), f('b', 'community', 'zenn'), f('c', 'media', 'ieee', 'empty', 0), f('d', 'community', 'qiita', 'failed', 0)];
  const r = assessEdgeHealth(feeds);
  assert.equal(r.okFeeds, 2);
  assert.equal(r.healthy, false);
});

test('EDGE_EDITION_FEEDS: 全フィードに種別とプラットフォームがあり、公式/メディアと実践記事の両方を含む。旧 EDGE_FEEDS とは別', async () => {
  for (const feed of EDGE_EDITION_FEEDS) {
    assert.ok(['official', 'media', 'community'].includes(feed.category), feed.source);
    assert.ok(feed.platform, feed.source);
    assert.match(feed.urls[0], /^https:\/\//);
  }
  assert.ok(EDGE_EDITION_FEEDS.some((x) => x.category === 'community'));
  assert.ok(EDGE_EDITION_FEEDS.some((x) => x.category !== 'community'));
  const { EDGE_FEEDS } = await import('../lib/feeds.mjs');
  assert.equal(EDGE_FEEDS.length, 3, 'AIトレンドの旧補足収集のフィード定義は変えない');
});

// --- collectEdgeFeeds ---

const mk = (n, date = new Date('2099-03-10T02:00:00Z')) => ({ title: `t${n}`, url: `https://e.test/${n}`, date, description: `d${n}` });
const feeds3 = [
  { source: 'A', category: 'official', platform: 'github', urls: ['x'] },
  { source: 'B', category: 'community', platform: 'zenn', urls: ['x'] },
  { source: 'C', category: 'media', platform: 'ieee', urls: ['x'] },
];

test('collectEdgeFeeds: 健全なら項目に種別（sourceType）を付けて返し、取得できた本数を successCount にする', async () => {
  const fetch = async (feed) => [mk(feed.source.charCodeAt(0))];
  const r = await collectEdgeFeeds(feeds3, fetch);
  assert.equal(r.successCount, 3);
  assert.deepEqual(r.items.map((i) => i.sourceType).sort(), ['community', 'media', 'official']);
});

test('collectEdgeFeeds: 不健全なら successCount が0（runCollection のしきい値で失敗させる）', async () => {
  const fetch = async (feed) => {
    if (feed.source === 'A') throw new Error('timeout');
    if (feed.source === 'B') return [];
    return [mk(1)];
  };
  const r = await collectEdgeFeeds(feeds3, fetch);
  assert.equal(r.successCount, 0);
});

// --- PROFILE を runCollection に通す ---

async function withTmp(fn) {
  const rawDir = await mkdtemp(join(tmpdir(), 'edge-collect-'));
  try {
    return await fn(rawDir);
  } finally {
    await rm(rawDir, { recursive: true, force: true });
  }
}
const exists = (p) => access(p).then(() => true, () => false);

test('PROFILE: 新着が0件でも（健全なら）アーカイブを書き、references と feedStatus を持つ', async () => {
  await withTmp(async (rawDir) => {
    const profile = {
      ...PROFILE,
      rawDir,
      collectExtra: () => collectEdgeFeeds(feeds3, async () => [mk(1, new Date('2090-01-01T00:00:00Z'))]), // 古い項目だけ → 鮮度フィルタで0件
      enrich: undefined,
    };
    const r = await runCollection(profile, '2099-03-10');
    assert.equal(r.ok, true);
    const archive = JSON.parse(await readFile(join(rawDir, '2099-03-10.json'), 'utf8'));
    assert.equal(archive.items.length, 0);
    assert.ok(archive.references.length > 0);
    assert.equal(archive.feedStatus.healthy, true);
    assert.equal(archive.feedStatus.feeds.length, 3);
  });
});

test('PROFILE: 健全性を満たさない日は、アーカイブを書かず失敗する（提案に流さない）', async () => {
  await withTmp(async (rawDir) => {
    const profile = {
      ...PROFILE,
      rawDir,
      collectExtra: () => collectEdgeFeeds(feeds3, async (feed) => (feed.source === 'A' ? [mk(1)] : [])),
      enrich: undefined,
      shortfallRetries: 0,
    };
    const r = await runCollection(profile, '2099-03-10');
    assert.equal(r.ok, false);
    assert.equal(await exists(join(rawDir, '2099-03-10.json')), false);
  });
});

test('PROFILE: extraPayload は date・sourceSuccessCount・items を上書きできない', async () => {
  await withTmp(async (rawDir) => {
    const profile = {
      ...PROFILE,
      rawDir,
      collectExtra: () => collectEdgeFeeds(feeds3, async () => [mk(1)]),
      enrich: undefined,
      extraPayload: () => ({ date: '1999-01-01', sourceSuccessCount: 999, items: [], references: ['kept'] }),
    };
    await runCollection(profile, '2099-03-10');
    const archive = JSON.parse(await readFile(join(rawDir, '2099-03-10.json'), 'utf8'));
    assert.equal(archive.date, '2099-03-10');
    assert.notEqual(archive.sourceSuccessCount, 999);
    assert.deepEqual(archive.references, ['kept']);
  });
});

test('PROFILE: AI版・セキュリティ版のしきい値は変わらない（minTotalItems 0 は独立版だけ）', async () => {
  const ai = await import('node:fs/promises').then((fs) => fs.readFile(new URL('../collect.mjs', import.meta.url), 'utf8'));
  assert.match(ai, /minTotalItems: 50/);
  const { PROFILE: sec } = await import('../collect-security.mjs');
  assert.equal(sec.minTotalItems, 10);
  assert.equal(PROFILE.minTotalItems, 0);
});

test('assessEdgeHealth: 対象日の始まりまで遡れるフィードが、取得できたフィードの過半数（かつ2本以上）に満たなければ不健全', () => {
  const feeds = (...covers) => covers.map((c, i) => f(`f${i}`, i < 2 ? (i === 0 ? 'official' : 'media') : 'community', ['github', 'ieee', 'zenn', 'zenn', 'qiita'][i % 5], 'ok', 3, c));
  assert.equal(assessEdgeHealth(feeds(true, true, false)).healthy, true); // 2/3
  const r = assessEdgeHealth(feeds(true, false, false));
  assert.equal(r.healthy, false);
  assert.match(r.reason, /遡れる/);
  assert.equal(r.coveringFeeds, 1);
  assert.equal(assessEdgeHealth(feeds(false, false, false)).healthy, false);
  // 過半数の境界: 5本中3本は健全、2本は不健全。4本中2本は健全（ちょうど半分）、1本は不健全
  assert.equal(assessEdgeHealth(feeds(true, true, true, false, false)).healthy, true);
  assert.equal(assessEdgeHealth(feeds(true, true, false, false, false)).healthy, false);
  assert.equal(assessEdgeHealth(feeds(true, true, false, false)).healthy, true);
  assert.equal(assessEdgeHealth(feeds(true, false, false, false)).healthy, false);
});

test('collectEdgeFeeds: 対象日の始まりより新しい項目しか返さないフィード（過去日の再生成）は遡れるに数えず、不健全になる', async () => {
  const dayStartMs = new Date('2099-03-09T15:00:00Z').getTime(); // 2099-03-10 の JST 0時
  const recentOnly = async () => [mk(1, new Date('2099-03-12T00:00:00Z')), mk(2, new Date('2099-03-13T00:00:00Z'))];
  assert.equal((await collectEdgeFeeds(feeds3, recentOnly, { dayStartMs })).successCount, 0);
  const deep = async () => [mk(1, new Date('2099-03-10T00:00:00Z')), mk(2, new Date('2099-03-09T00:00:00Z'))];
  assert.equal((await collectEdgeFeeds(feeds3, deep, { dayStartMs })).successCount, 3);
  assert.equal((await collectEdgeFeeds(feeds3, recentOnly)).successCount, 3, '対象日を渡さなければ従来どおり');
});

test('runCollection: collectExtra に対象日と、その始まり（JST 0時）を渡す（既存の引数なしの collectExtra には影響しない）', async () => {
  const rawDir = await mkdtemp(join(tmpdir(), 'edge-ctx-'));
  try {
    let ctx = null;
    const profile = { ...PROFILE, rawDir, collectExtra: async (c) => ((ctx = c), { items: [], successCount: 1 }), enrich: undefined };
    await runCollection(profile, '2099-03-10');
    assert.equal(ctx.targetDate.toISOString().slice(0, 10), '2099-03-10');
    assert.equal(new Date(ctx.dayStartMs).toISOString(), '2099-03-09T15:00:00.000Z');
  } finally {
    await rm(rawDir, { recursive: true, force: true });
  }
});

test('assessEdgeHealth: 遡れるフィードが1つのサービスだけ・公式/メディアを含まない場合は、過半数でも不健全（過去日に、一部のサービスの新着だけが見える）', () => {
  // 取得できた5本のうち、遡れる3本が全て Zenn（コミュニティ）。公式・IEEE は新しい項目しか返さない
  const oneService = [
    f('z1', 'community', 'zenn', 'ok', 3, true), f('z2', 'community', 'zenn', 'ok', 3, true), f('z3', 'community', 'zenn', 'ok', 3, true),
    f('o', 'official', 'github', 'ok', 3, false), f('m', 'media', 'ieee', 'ok', 3, false),
  ];
  const r = assessEdgeHealth(oneService);
  assert.equal(r.healthy, false);
  assert.match(r.reason, /複数のサービスにまたがっていない/);
  // 遡れるのが2サービス・公式を含むなら健全
  assert.equal(assessEdgeHealth([f('z1', 'community', 'zenn', 'ok', 3, true), f('o', 'official', 'github', 'ok', 3, true), f('m', 'media', 'ieee', 'ok', 3, false)]).healthy, true);
  // 遡れるのが2サービスでも、公式・メディアを含まなければ不健全
  assert.equal(assessEdgeHealth([f('z1', 'community', 'zenn', 'ok', 3, true), f('q1', 'community', 'qiita', 'ok', 3, true), f('o', 'official', 'github', 'ok', 3, false), f('m', 'media', 'ieee', 'ok', 3, false), f('z2', 'community', 'zenn', 'ok', 3, true)]).healthy, false);
});

test('assessEdgeHealth: 公式・メディアのフィードが取得失敗なら、他の閾値を満たしても不健全（物理AI側の障害を「ニュース無し」にしない）', () => {
  const healthy = [f('a', 'official', 'github'), f('m', 'media', 'ieee'), f('c', 'community', 'zenn'), f('d', 'community', 'qiita')];
  assert.equal(assessEdgeHealth(healthy).healthy, true);
  const r = assessEdgeHealth([...healthy, { source: 'RPi', category: 'media', platform: 'raspberrypi', status: 'failed', count: 0 }]);
  assert.equal(r.healthy, false);
  assert.match(r.reason, /取得に失敗/);
  // コミュニティのフィードの失敗は、障害でも公式・メディアの判断を妨げない
  assert.equal(assessEdgeHealth([...healthy, { source: 'Q', category: 'community', platform: 'qiita', status: 'failed', count: 0 }]).healthy, true);
});

test('fetchFeedStrict: HTTP エラーは失敗（例外）、取得できて0件なら empty（[]）を区別する', async () => {
  const { fetchFeedStrict } = await import('../collect-edge.mjs');
  const orig = globalThis.fetch;
  try {
    globalThis.fetch = async () => ({ ok: false, status: 503, text: async () => '' });
    await assert.rejects(() => fetchFeedStrict({ source: 'x', urls: ['https://x.invalid/feed'] }), /HTTP 503/);
    globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => '<rss><channel></channel></rss>' });
    assert.deepEqual(await fetchFeedStrict({ source: 'x', urls: ['https://x.invalid/feed'] }), []);
  } finally {
    globalThis.fetch = orig;
  }
});
