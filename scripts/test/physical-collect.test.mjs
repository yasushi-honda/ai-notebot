import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { assessEdgeHealth } from '../lib/edge-health.mjs';
import { balanceByCategory } from '../lib/edge-pool.mjs';
import { fetchFeedStrict, collectEdgeFeeds, makeProfile } from '../collect-edge.mjs';
import { EDITIONS } from '../lib/edge-editions.mjs';
import { PHYSICAL_FEEDS } from '../lib/feeds.mjs';
import {
  newsReasonFromFeedStatus,
  loadPublishedSourceIds,
  loadPublishedTitles,
  loadPublishedPool,
  normalizeTitleForDedup,
  poolForNews,
  buildNews,
  buildDailyProposal,
  machineIdea,
} from '../lib/physical-article.mjs';
import { validateEdgeFrontmatter, PROPOSAL_HEADING } from '../lib/edge-article.mjs';
import { PHYSICAL_COMBOS, buildPhysicalReferences } from '../lib/physical-topics.mjs';

const f = (source, category, platform, status = 'ok', coversWindow = true) => ({ source, category, platform, status, count: status === 'ok' ? 3 : 0, coversWindow });
const physical = EDITIONS.physical;

// --- 健全性: 失敗の許容と理由コード ---

test('assessEdgeHealth: 公式・メディアが取得失敗でも、tolerateFailedFeeds なら閾値を満たせば健全。edge（既定）は不健全のまま', () => {
  const feeds = [f('a', 'official', 'github'), f('m', 'media', 'ieee'), f('c', 'community', 'zenn'), f('d', 'community', 'qiita'), f('x', 'official', 'arduino', 'failed')];
  assert.equal(assessEdgeHealth(feeds).healthy, false);
  assert.equal(assessEdgeHealth(feeds).code, 'feeds-failed');
  const tolerant = assessEdgeHealth(feeds, { tolerateFailedFeeds: true });
  assert.equal(tolerant.healthy, true);
  assert.equal(tolerant.code, null);
});

test('assessEdgeHealth: 理由コード — 閾値を満たさない＝below-threshold、遡れない＝not-covering（取得失敗とは別）', () => {
  const few = assessEdgeHealth([f('a', 'official', 'github'), f('c', 'community', 'zenn')], { tolerateFailedFeeds: true });
  assert.equal(few.code, 'below-threshold');
  // 全てのフィードが正常な空だった日も、below-threshold
  assert.equal(assessEdgeHealth([f('a', 'official', 'github', 'empty'), f('b', 'media', 'ieee', 'empty'), f('c', 'community', 'zenn', 'empty')], { tolerateFailedFeeds: true }).code, 'below-threshold');
  const notCovering = assessEdgeHealth(
    [f('a', 'official', 'github', 'ok', false), f('m', 'media', 'ieee', 'ok', false), f('c', 'community', 'zenn', 'ok', false), f('d', 'community', 'qiita', 'ok', false)],
    { tolerateFailedFeeds: true },
  );
  assert.equal(notCovering.healthy, false);
  assert.equal(notCovering.code, 'not-covering');
});

test('assessEdgeHealth: 解析できなかったフィード（unparseable）も、edge では公式・メディアの取得失敗として扱う', () => {
  const feeds = [f('a', 'official', 'github'), f('m', 'media', 'ieee'), f('c', 'community', 'zenn'), f('h', 'official', 'arduino', 'unparseable')];
  assert.equal(assessEdgeHealth(feeds).healthy, false);
  assert.equal(assessEdgeHealth(feeds, { tolerateFailedFeeds: true }).healthy, true);
});

test('newsReasonFromFeedStatus: フィード単位の状態と判定コードを、記事単位の理由に対応づける', () => {
  assert.equal(newsReasonFromFeedStatus({ code: 'not-covering', feeds: [] }), 'not-covering');
  assert.equal(newsReasonFromFeedStatus({ code: 'below-threshold', feeds: [f('x', 'official', 'a', 'unparseable')] }), 'unparseable');
  assert.equal(newsReasonFromFeedStatus({ code: 'below-threshold', feeds: [f('x', 'official', 'a', 'failed')] }), 'feeds-failed');
  assert.equal(newsReasonFromFeedStatus({ code: 'below-threshold', feeds: [f('x', 'official', 'a', 'empty')] }), 'below-threshold');
  assert.equal(newsReasonFromFeedStatus({ feeds: [] }), 'below-threshold', 'code の無い旧アーカイブ');
  assert.equal(newsReasonFromFeedStatus(undefined), 'below-threshold');
});

// --- フィード取得: 失敗・解析不能・正常な空の区別 ---

async function withFetch(impl, fn) {
  const orig = globalThis.fetch;
  globalThis.fetch = impl;
  try {
    return await fn();
  } finally {
    globalThis.fetch = orig;
  }
}
const feed = { source: 'x', urls: ['https://x.invalid/feed'] };
const resp = (body, over = {}) => async () => ({ ok: true, status: 200, text: async () => body, ...over });

test('fetchFeedStrict: HTTP エラー・通信エラーは failed、HTML のエラーページ・項目を読めない応答は unparseable、項目の無い正常なフィードは空（[]）', async () => {
  await withFetch(resp('', { ok: false, status: 503 }), async () => {
    await assert.rejects(() => fetchFeedStrict(feed), (e) => e.kind === 'failed' && /HTTP 503/.test(e.message));
  });
  await withFetch(async () => { throw new Error('ECONNRESET'); }, async () => {
    await assert.rejects(() => fetchFeedStrict(feed), (e) => e.kind === 'failed');
  });
  await withFetch(resp('<html><body>Service unavailable</body></html>'), async () => {
    await assert.rejects(() => fetchFeedStrict(feed), (e) => e.kind === 'unparseable' && /RSS\/Atom ではない/.test(e.message));
  });
  // 項目の要素はあるのに、日付が無く全て読めない
  await withFetch(resp('<rss><channel><item><title>t</title><link>https://e.test/1</link></item></channel></rss>'), async () => {
    await assert.rejects(() => fetchFeedStrict(feed), (e) => e.kind === 'unparseable');
  });
  await withFetch(resp('<rss><channel></channel></rss>'), async () => {
    assert.deepEqual(await fetchFeedStrict(feed), []);
  });
});

test('collectEdgeFeeds: unparseable を status に記録する。tolerateFailedFeeds の版は、不健全な日もアーカイブを書き（successCount は取得できた数）、ニュースの候補は載せない', async () => {
  const feeds = [
    { source: 'ok1', category: 'official', platform: 'p1', urls: ['u1'] },
    { source: 'html', category: 'media', platform: 'p2', urls: ['u2'] },
  ];
  const fetcher = async (fd) => {
    if (fd.source === 'html') { const e = new Error('RSS/Atom ではない応答です'); e.kind = 'unparseable'; throw e; }
    return [{ title: 't', url: 'https://e.test/1', date: new Date(), description: 'd', source: fd.source }];
  };
  const tolerant = await collectEdgeFeeds(feeds, fetcher, { dayStartMs: undefined, tolerateFailedFeeds: true });
  assert.deepEqual(tolerant.items, [], '不健全な日のニュース候補は載せない');
  assert.equal(tolerant.successCount, 1);
  const strict = await collectEdgeFeeds(feeds, fetcher, { dayStartMs: undefined });
  assert.equal(strict.successCount, 0, 'edge は不健全なら成功ソース数0で失敗させる');
});

test('makeProfile: physical は失敗を許容（minSuccessSources 0）・収集側の既出除外を使わず（公開した出典で除く）・候補の枠を持つ。edge は従来どおり', () => {
  const p = makeProfile(physical);
  assert.equal(p.minSuccessSources, 0);
  assert.equal(p.dedupLookbackDays, 0);
  assert.match(p.rawDir, /data[\\/]raw-physical$/);
  const e = makeProfile(EDITIONS.edge);
  assert.equal(e.minSuccessSources, 1);
  assert.equal(e.dedupLookbackDays, 7);
});

test('PHYSICAL_FEEDS: 全フィードに種別・プラットフォーム・https の URL があり、公式・メディアと実践記事の両方を含む。URL は重複しない', () => {
  for (const fd of PHYSICAL_FEEDS) {
    assert.ok(['official', 'media', 'community'].includes(fd.category), fd.source);
    assert.ok(fd.platform, fd.source);
    assert.match(fd.urls[0], /^https:\/\//, fd.source);
  }
  assert.ok(PHYSICAL_FEEDS.filter((x) => x.category !== 'community').length >= 5);
  assert.ok(PHYSICAL_FEEDS.some((x) => x.category === 'community'));
  const urls = PHYSICAL_FEEDS.flatMap((x) => x.urls);
  assert.equal(new Set(urls).size, urls.length);
});

// --- 候補の枠・既出除外 ---

const item = (id, sourceType, publishedAt, url = `https://e.test/${id}`) => ({ id, sourceType, publishedAt, url, title: id, summary: '' });

test('balanceByCategory: 公式・メディアを先に（枠の6割まで）、残りを実践記事で埋める。同じ URL は1件として数える。公式・メディアが少ない日は余りを実践記事に回す', () => {
  const items = [
    ...Array.from({ length: 10 }, (_, i) => item(`o${i}`, 'official', `2026-12-${String(10 + i).padStart(2, '0')}`)),
    ...Array.from({ length: 30 }, (_, i) => item(`c${i}`, 'community', `2026-12-${String(1 + (i % 28)).padStart(2, '0')}T${String(i % 24).padStart(2, '0')}`)),
  ];
  const pool = balanceByCategory(items, 10);
  assert.equal(pool.length, 10);
  assert.equal(pool.filter((x) => x.sourceType === 'official').length, 6, '公式・メディアは枠の6割');
  assert.deepEqual(pool.slice(0, 6).map((x) => x.sourceType), Array(6).fill('official'), '公式・メディアが先');
  // 実践記事が新しくても、公式・メディアを押し出さない
  const newer = [item('c-new', 'community', '2026-12-31'), item('o-old', 'official', '2026-12-01')];
  assert.ok(balanceByCategory(newer, 2).some((x) => x.id === 'o-old'));
  // 同じ URL が複数のタグのフィードに現れても、1件
  const dup = [item('a1', 'community', '2026-12-10', 'https://e.test/same'), item('a2', 'community', '2026-12-11', 'https://e.test/same'), item('b', 'community', '2026-12-09')];
  assert.equal(balanceByCategory(dup, 10).length, 2);
  // 公式・メディアが2件しかない日は、余りの枠を実践記事に回す
  const few = [item('o1', 'official', '2026-12-10'), item('o2', 'media', '2026-12-09'), ...Array.from({ length: 20 }, (_, i) => item(`c${i}`, 'community', '2026-12-08'))];
  assert.equal(balanceByCategory(few, 10).length, 10);
});

test('loadPublishedSourceIds / poolForNews: 公開したニュースの出典だけを既出とする。障害日に拾って載せなかった候補は、復旧後も選定の対象になる', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'physical-published-'));
  try {
    await writeFile(join(dir, '2026-12-14.md'), '---\ntitle: "t"\nsourceIds: ["s-aaaaaaaaaa", "s-bbbbbbbbbb"]\n---\nbody\n', 'utf8');
    await writeFile(join(dir, '2026-12-01.md'), '---\ntitle: "old"\nsourceIds: ["s-cccccccccc"]\n---\nbody\n', 'utf8'); // 7日より前
    await writeFile(join(dir, '2026-12-16.md'), '---\ntitle: "same day"\nsourceIds: ["s-dddddddddd"]\n---\nbody\n', 'utf8'); // 当日は除く
    const published = await loadPublishedSourceIds({ postsDir: dir, dateStr: '2026-12-16' });
    assert.deepEqual([...published].sort(), ['s-aaaaaaaaaa', 's-bbbbbbbbbb']);
    const archiveItems = [item('s-aaaaaaaaaa', 'official', '2026-12-15'), item('s-eeeeeeeeee', 'official', '2026-12-15'), { ...item('s-ffffffffff', 'reference', '2026-12-15') }];
    const pool = poolForNews(archiveItems, published, physical);
    assert.deepEqual(pool.map((x) => x.id), ['s-eeeeeeeeee'], '公開済みの出典と、参照カタログの項目を除く');
    // 掲載しなかった候補（障害日に拾っただけ）は、公開済みの出典に入っていないので、選定の対象のまま
    assert.ok(poolForNews([item('s-gggggggggg', 'community', '2026-12-15')], published, physical).length === 1);
    assert.equal((await loadPublishedSourceIds({ postsDir: join(dir, 'none'), dateStr: '2026-12-16' })).size, 0, 'ディレクトリが無い（初回）');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

const REPOST_TITLE = 'AIグラス作成の道のり — 音声で指示して、人間は配線だけ。一晩でラズパイ実機まで動かした記録';

test('normalizeTitleForDedup: 全角半角・大文字小文字・空白・記号の違いを吸収する。短すぎるタイトルは空文字（誤って別記事を既出にしない）', () => {
  assert.equal(normalizeTitleForDedup(' AIグラス作成の道のり — 音声で指示して！ '), normalizeTitleForDedup('ＡＩグラス作成の道のり―音声で指示して'));
  assert.equal(normalizeTitleForDedup('Pi 5'), '', '12文字未満は照合に使わない');
  assert.notEqual(normalizeTitleForDedup('ESP32でC++を使ってセンサーを読む'), normalizeTitleForDedup('ESP32でCを使ってセンサーを読む'), '意味を分ける + は残す');
  assert.equal(normalizeTitleForDedup('Raspberry Pi で AI を動かす記録'), normalizeTitleForDedup('raspberry pi で ai を動かす記録'), '大文字小文字を区別しない');
  assert.notEqual(normalizeTitleForDedup('ESP32でC#を使ってセンサーを読む'), normalizeTitleForDedup('ESP32でCを使ってセンサーを読む'), '意味を分ける # は残す');
  assert.equal(normalizeTitleForDedup(''), '');
  assert.equal(normalizeTitleForDedup(undefined), '');
  assert.equal(normalizeTitleForDedup('a'.repeat(11)), '', '境界: 11文字は使わない');
  assert.notEqual(normalizeTitleForDedup('a'.repeat(12)), '', '境界: 12文字は使う');
});

test('loadPublishedTitles: 日付の窓は、対象日の前日から7日前まで。対象日の当日と翌日、8日前は含めない', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'physical-window-'));
  try {
    const write = (d, n) => writeFile(join(dir, `${d}.md`), `---\ntitle: "t"\nsourceIds: ["s-${n.repeat(10)}"]\n---\n本文[^s-${n.repeat(10)}]\n\n[^s-${n.repeat(10)}]: [窓の境界を調べるための記事のタイトル ${n}](https://e.test/${n})\n`, 'utf8');
    await write('2026-12-10', 'a'); // 8日前: 含めない
    await write('2026-12-11', 'b'); // 7日前: 含める
    await write('2026-12-17', 'c'); // 前日: 含める
    await write('2026-12-18', 'd'); // 当日: 含めない
    await write('2026-12-19', 'e'); // 翌日: 含めない
    const titles = await loadPublishedTitles({ postsDir: dir, dateStr: '2026-12-18' });
    assert.deepEqual([...titles].sort(), ['b', 'c'].map((n) => normalizeTitleForDedup(`窓の境界を調べるための記事のタイトル ${n}`)).sort());
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('loadPublishedTitles / poolForNews: 別サイトへの転載（URL も ID も違うが同じタイトル）を、公開済みの出典として除く', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'physical-titles-'));
  try {
    await writeFile(
      join(dir, '2026-12-17.md'),
      `---\ntitle: "t"\nsourceIds: ["s-aaaaaaaaaa", "s-zzzzzzzzzz"]\n---\nニュース本文[^s-aaaaaaaaaa]\n\n## ${PROPOSAL_HEADING}\n\n台帳[^s-zzzzzzzzzz]\n\n[^s-aaaaaaaaaa]: [${REPOST_TITLE}](https://qiita.com/x/items/1) — Qiita（Raspberry Pi）（2026-12-16）\n[^s-zzzzzzzzzz]: [提案の前提だけで引用した台帳のタイトルは使わない](https://example.com/ref)\n`,
      'utf8',
    );
    await writeFile(join(dir, '2026-12-01.md'), `---\ntitle: "old"\nsourceIds: ["s-cccccccccc"]\n---\n[^s-cccccccccc]: [七日より前の記事のタイトルは使わない記事です](https://e.test/old)\n`, 'utf8');
    await writeFile(join(dir, '2026-12-16.md'), `---\ntitle: "h"\nsourceIds: ["s-hhhhhhhhhh"]\n---\n## 提案の前提（確認済みの事実）を検証する\n\n本文[^s-hhhhhhhhhh]\n\n## ${PROPOSAL_HEADING}\n\n[^s-hhhhhhhhhh]: [見出しが前方一致しても本文を切らない記事のタイトル](https://e.test/h)\n`, 'utf8');
    const titles = await loadPublishedTitles({ postsDir: dir, dateStr: '2026-12-18' });
    assert.equal(titles.size, 2);
    assert.ok(titles.has(normalizeTitleForDedup('見出しが前方一致しても本文を切らない記事のタイトル')), '前方一致するニュースの見出しで、本文を切らない');
    assert.ok(titles.has(normalizeTitleForDedup(REPOST_TITLE)));
    const repost = { ...item('s-bbbbbbbbbb', 'community', '2026-12-17', 'https://zenn.dev/y/articles/2'), title: REPOST_TITLE };
    const other = { ...item('s-dddddddddd', 'community', '2026-12-17'), title: '全く別の記事のタイトルです。長さは十分にあります' };
    const published = await loadPublishedSourceIds({ postsDir: dir, dateStr: '2026-12-18' });
    assert.deepEqual(poolForNews([repost, other], published, physical, titles).map((x) => x.id), ['s-dddddddddd'], '転載は除き、別の記事は残す');
    const sameAsLedger = { ...item('s-eeeeeeeeee', 'community', '2026-12-17'), title: '提案の前提だけで引用した台帳のタイトルは使わない' };
    assert.equal(poolForNews([sameAsLedger], published, physical, titles).length, 1, '台帳（提案の前提）だけで引用した出典と同じタイトルの新着は、ニュースとして載せていないので除かない');
    assert.equal(poolForNews([repost], published, physical).length, 1, 'タイトルを渡さなければ、従来どおり ID だけで判定する');
    assert.equal((await loadPublishedTitles({ postsDir: join(dir, 'none'), dateStr: '2026-12-18' })).size, 0, 'ディレクトリが無い（初回）');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// --- 受け渡し（収集側 enrich と、記事生成側の候補の絞り込み）---

/** 公開済みの記事（12-17）を1本置いた、一時の記事ディレクトリを作る。 */
async function postsDirWithPublished() {
  const dir = await mkdtemp(join(tmpdir(), 'physical-wiring-'));
  await writeFile(
    join(dir, '2026-12-17.md'),
    `---\ntitle: "t"\nsourceIds: ["s-aaaaaaaaaa"]\n---\n本文[^s-aaaaaaaaaa]\n\n[^s-aaaaaaaaaa]: [${REPOST_TITLE}](https://qiita.com/x/items/1)\n`,
    'utf8',
  );
  return dir;
}
const wiringItems = () => [
  { ...item('s-aaaaaaaaaa', 'community', '2026-12-17', 'https://qiita.com/x/items/1'), title: REPOST_TITLE }, // 公開済みそのもの（ID もタイトルも一致）
  { ...item('s-bbbbbbbbbb', 'community', '2026-12-17', 'https://zenn.dev/y/articles/2'), title: REPOST_TITLE }, // 転載（別 ID・同じタイトル）
  { ...item('s-aaaaaaaaaa', 'community', '2026-12-17', 'https://qiita.com/x/items/1'), title: 'タイトルが後から変わった公開済みの記事（ID だけ一致）です' }, // 公開済みの ID だけ一致
  { ...item('s-dddddddddd', 'community', '2026-12-17'), title: '全く別の記事のタイトルです。長さは十分にあります' },
];

test('makeProfile の enrich: 公開済みの出典と、その転載（同じタイトル）を、候補の枠と要約の補強より前に除く', async () => {
  const dir = await postsDirWithPublished();
  try {
    let received = null;
    const profile = makeProfile(physical, { dateStr: '2026-12-18', postsDir: dir, enrichFn: async (c) => { received = c; return c; } });
    await profile.enrich(wiringItems());
    assert.deepEqual(received.map((x) => x.id), ['s-dddddddddd'], 'ID 一致も転載も除き、別の記事だけを補強に渡す');
    // 日付が無い（日付なしで収集を実行した）ときは、既出除外を行わない（既存の挙動）
    received = null;
    await makeProfile(physical, { dateStr: null, postsDir: dir, enrichFn: async (c) => { received = c; return c; } }).enrich(wiringItems());
    assert.equal(received.length, 3, '除外しない（ID が同じ2件は、候補の枠の段階で1件にまとまる）');
    // 既出除外を使わない版（edge）は除かない
    received = null;
    await makeProfile(EDITIONS.edge, { dateStr: '2026-12-18', postsDir: dir, enrichFn: async (c) => { received = c; return c; } }).enrich(wiringItems());
    assert.equal(received.length, 4, '除外しない（edge は候補の枠を使わないので、4件のまま）');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('makeProfile の enrich: 既出の除外は候補の枠より先に効く（枠が埋まる日も、既出が枠を占めて未掲載の新着が押し出されない）', async () => {
  const dir = await postsDirWithPublished();
  try {
    let received = null;
    const tiny = { ...physical, poolSize: 1 };
    const profile = makeProfile(tiny, { dateStr: '2026-12-18', postsDir: dir, enrichFn: async (c) => { received = c; return c; } });
    // 既出（公開済みの ID）の方が新しい。除外が枠より後だと、枠の1件を既出が取り、新着が押し出される
    // ID だけ一致（タイトルは後から変わった）と、タイトルだけ一致（転載）を別の項目にして、両方の規則を枠より先に効かせる
    const published = { ...item('s-aaaaaaaaaa', 'community', '2026-12-17', 'https://qiita.com/x/items/1'), title: 'タイトルが後から変わった公開済みの記事（ID だけ一致）です' };
    const repost = { ...item('s-bbbbbbbbbb', 'community', '2026-12-17', 'https://zenn.dev/y/articles/2'), title: REPOST_TITLE };
    const fresh = { ...item('s-dddddddddd', 'community', '2026-12-10'), title: '全く別の記事のタイトルです。長さは十分にあります' };
    await profile.enrich([published, repost, fresh]);
    assert.deepEqual(received.map((x) => x.id), ['s-dddddddddd']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('loadPublishedPool: 記事生成側は、公開済みの出典 ID と転載のタイトルの両方で候補を絞る。参照カタログの項目も除く', async () => {
  const dir = await postsDirWithPublished();
  try {
    const archive = { items: [...wiringItems(), item('s-ffffffffff', 'reference', '2026-12-17')] };
    const pool = await loadPublishedPool({ archive, edition: physical, postsDir: dir, dateStr: '2026-12-18' });
    assert.deepEqual(pool.map((x) => x.id), ['s-dddddddddd']);
    assert.deepEqual((await loadPublishedPool({ archive: {}, edition: physical, postsDir: dir, dateStr: '2026-12-18' })), [], 'items が無いアーカイブ');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// --- ニュースの状態 ---

const healthyArchive = { feedStatus: { healthy: true, feeds: [] } };

test('buildNews: 収集が不健全なら LLM を呼ばずに incomplete（理由つき）。候補が無ければ none。選定の失敗・本文の失敗は incomplete（generation-failed）', async () => {
  let called = 0;
  const selectNews = async () => { called++; return { status: 'news', ids: ['s-1'] }; };
  const unhealthy = await buildNews({ archive: { feedStatus: { healthy: false, code: 'below-threshold', feeds: [] } }, items: [item('s-1', 'official', 'x')], edition: physical, selectNews });
  assert.deepEqual(unhealthy, { status: 'incomplete', reason: 'below-threshold' });
  assert.equal(called, 0);
  assert.deepEqual(await buildNews({ archive: healthyArchive, items: [], edition: physical, selectNews }), { status: 'none' });
  const failedSelect = await buildNews({ archive: healthyArchive, items: [item('s-1', 'official', 'x')], edition: physical, selectNews: async () => ({ status: 'failed', ids: [] }) });
  assert.deepEqual(failedSelect, { status: 'incomplete', reason: 'generation-failed' });
  const noneSelect = await buildNews({ archive: healthyArchive, items: [item('s-1', 'official', 'x')], edition: physical, selectNews: async () => ({ status: 'none', ids: [] }) });
  assert.deepEqual(noneSelect, { status: 'none' });
  const throws = await buildNews({ archive: healthyArchive, items: [item('s-1', 'official', 'x')], edition: physical, selectNews, buildSections: async () => { throw new Error('boom'); } });
  assert.deepEqual(throws, { status: 'incomplete', reason: 'generation-failed' });
  const timeout = await buildNews({ archive: healthyArchive, items: [item('s-1', 'official', 'x')], edition: physical, budgetMs: 20, selectNews: () => new Promise(() => {}) });
  assert.deepEqual(timeout, { status: 'incomplete', reason: 'timeout' });
});

// --- 構成案 ---

test('buildDailyProposal: LLM が成功すれば origin: ai。失敗・不採用・時間超過なら台帳から組み立てる（origin: machine）。台帳が揃わなければ null', async () => {
  const archive = { references: buildPhysicalReferences() };
  const history = { comboKeys: [], titles: [] };
  const good = async () => JSON.stringify({ title: '題', summary: '概要の文です。', steps: ['架空のデータ（ダミー）を用意する', '動かす', '見比べる'], humanCheck: '必ず人が確認する。', privacyNote: '端末内で扱い、クラウドへ送りません。本人の同意を事前に得る。' });
  const ai = await buildDailyProposal({ archive, dateArg: '2026-12-21', history, edition: physical, generate: good });
  assert.equal(ai.origin, 'ai');
  const bad = await buildDailyProposal({ archive, dateArg: '2026-12-21', history, edition: physical, generate: async () => { throw new Error('LLM down'); } });
  assert.equal(bad.origin, 'machine');
  assert.deepEqual(bad.idea.steps, PHYSICAL_COMBOS.find((c) => c.key === bad.combo.key).machine.steps);
  const hung = await buildDailyProposal({ archive, dateArg: '2026-12-21', history, edition: physical, generate: () => new Promise(() => {}), timeoutMs: 30 });
  assert.equal(hung.origin, 'machine');
  assert.equal(await buildDailyProposal({ archive: { references: [] }, dateArg: '2026-12-21', history, edition: physical, generate: good }), null);
  assert.ok(machineIdea(PHYSICAL_COMBOS[0]).check);
});

// --- frontmatter の規則（毎日構成案を出す版）---

const baseFm = (over = {}) => ({
  title: 't', date: '2026-12-16', description: 'd', tags: [], themeTitles: [], themes: [], sourceIds: ['s-aaaaaaaaaa'],
  mode: 'proposal', newsStatus: 'none',
  proposal: { comboKey: 'k', tools: ['x'], title: 't', summary: 's', steps: ['a'], humanCheck: 'h', privacyNote: 'p' },
  ...over,
});

test('validateEdgeFrontmatter（daily の版）: proposal は news・proposal の両モードで必須。newsStatus と mode・理由の整合を検査する', () => {
  assert.deepEqual(validateEdgeFrontmatter(baseFm(), physical), []);
  assert.deepEqual(validateEdgeFrontmatter(baseFm({ mode: 'news', newsStatus: 'complete', themeTitles: ['a'], themes: [{ title: 'a', sourceCount: 1 }] }), physical), [], 'ニュースの日も構成案つき');
  assert.ok(validateEdgeFrontmatter(baseFm({ proposal: undefined }), physical).some((p) => /proposal/.test(p)));
  assert.ok(validateEdgeFrontmatter(baseFm({ newsStatus: 'x' }), physical).some((p) => /newsStatus/.test(p)));
  assert.ok(validateEdgeFrontmatter(baseFm({ mode: 'news', newsStatus: 'none' }), physical).some((p) => /news なのに/.test(p)));
  assert.ok(validateEdgeFrontmatter(baseFm({ mode: 'proposal', newsStatus: 'complete' }), physical).some((p) => /proposal なのに/.test(p)));
  assert.ok(validateEdgeFrontmatter(baseFm({ newsStatus: 'incomplete' }), physical).some((p) => /newsReason/.test(p)));
  assert.deepEqual(validateEdgeFrontmatter(baseFm({ newsStatus: 'incomplete', newsReason: 'timeout' }), physical), []);
  assert.ok(validateEdgeFrontmatter(baseFm({ newsStatus: 'none', newsReason: 'timeout' }), physical).some((p) => /newsReason/.test(p)));
  assert.ok(validateEdgeFrontmatter(baseFm({ feedIssues: 'x' }), physical).some((p) => /feedIssues/.test(p)));
  // edge（既定）は従来どおり: news に proposal があれば不適合
  assert.ok(validateEdgeFrontmatter({ ...baseFm({ mode: 'news' }), newsStatus: undefined }).some((p) => /news なのに proposal/.test(p)));
});
