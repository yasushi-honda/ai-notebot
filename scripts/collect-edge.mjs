#!/usr/bin/env node
/**
 * 独立版「毎日のローカルAI・フィジカルAI」の収集スクリプト。EDGE_EDITION_FEEDS（公式・メディア・Zenn/Qiita）を
 * 収集し、要約が短い項目は元ページの本文で補ったうえで data/raw-edge/YYYY-MM-DD.json に書き出す。
 * 収集ロジック本体は AI 版・セキュリティ版と共通（lib/collect-core.mjs）。違いはソース一覧・保存先・しきい値だけ。
 *
 * - 新着が0件でも書き出す（その日は「提案」の記事を作るため。minTotalItems: 0）。代わりに、取得の健全性
 *   （lib/edge-health.mjs）を満たさない日は失敗にする（「ニュースが無い」と「取得できなかった」を取り違えない）。
 * - アーカイブには、参照カタログ（references）とフィードごとの取得状態（feedStatus）も保存する。
 *
 * 使い方: node scripts/collect-edge.mjs [YYYY-MM-DD]（省略時は今日の日付・JST基準）
 */

import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

import { runCollection } from './lib/collect-core.mjs';
import { parseFeed } from './lib/rss.mjs';
import { assessEdgeHealth } from './lib/edge-health.mjs';
import { EDITIONS, editionFromArgv } from './lib/edge-editions.mjs';
import { balanceByCategory } from './lib/edge-pool.mjs';
import { loadPublishedSourceIds, loadPublishedTitles, isRepost } from './lib/physical-article.mjs';
import { enrichSummaries } from './lib/summary-enrich.mjs';
import { resolveSource } from './lib/source-resolver.mjs';
import { extractMainText } from './lib/article-text.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXCERPT_LENGTH = 1500;

const warn = (message) => console.warn(`::warning::[collect-edge] ${message}`);

/**
 * 失敗の理由を区別するフィード取得。共有の fetchFeed は、通信エラー・HTTP エラー・解析失敗をすべて握りつぶして
 * [] を返すため、正常な空と障害を区別できない。ここでは、1つ以上の URL で取得・解析できて項目が0件なら []（empty）、
 * 全 URL が失敗したら例外（failed）にする。
 */
export async function fetchFeedStrict(feed) {
  const errors = [];
  let reachedEmpty = false;
  let sawUnparseable = false;
  for (const url of feed.urls) {
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': 'ai-notebot/0.1 (+https://github.com/yasushi-honda/ai-notebot)' },
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) { errors.push(`HTTP ${res.status}`); continue; }
      const text = await res.text();
      const items = parseFeed(text);
      if (items.length > 0) return items.map((i) => ({ ...i, source: feed.source }));
      // 項目が0件のとき: RSS/Atom として読めて項目が無いなら正常な空（empty）。フィードの形でない（HTML のエラーページなど）か、
      // 項目の要素はあるのに全て読めなかった（日付などが欠けている）なら、解析できない応答（unparseable）として区別する
      const isFeed = /<(rss|feed|rdf:RDF)[\s>]/i.test(text);
      const hasEntries = /<(item|entry)[\s>]/i.test(text);
      if (isFeed && !hasEntries) reachedEmpty = true;
      else {
        sawUnparseable = true;
        errors.push(isFeed ? '項目を読めませんでした' : 'RSS/Atom ではない応答です');
      }
    } catch (e) {
      errors.push(e?.message ?? String(e));
    }
  }
  if (reachedEmpty) return [];
  const err = new Error(errors.join(' / ') || '取得できませんでした');
  err.kind = sawUnparseable ? 'unparseable' : 'failed';
  throw err;
}

/** 直近の収集で作った、フィードごとの取得状態（アーカイブの feedStatus に書く） */
let lastFeedStatus = null;

/**
 * 全フィードを取得し、フィードごとの状態を記録する。健全性を満たさない日は successCount を0にして
 * runCollection のしきい値（minSuccessSources: 1）で失敗させる（古い・薄いアーカイブを書かない）。
 */
export async function collectEdgeFeeds(feeds = EDITIONS.edge.feeds, fetch = fetchFeedStrict, { dayStartMs, tolerateFailedFeeds = false } = {}) {
  const results = await Promise.allSettled(feeds.map((f) => fetch(f)));
  const statuses = [];
  const items = [];
  feeds.forEach((feed, i) => {
    const r = results[i];
    if (r.status === 'rejected') {
      statuses.push({ source: feed.source, category: feed.category, platform: feed.platform, status: r.reason?.kind === 'unparseable' ? 'unparseable' : 'failed', count: 0, reason: String(r.reason?.message ?? r.reason).slice(0, 200) });
      console.warn(`✗ ${feed.source}: 取得失敗（${r.reason?.message ?? r.reason}）`);
    } else if (r.value.length === 0) {
      statuses.push({ source: feed.source, category: feed.category, platform: feed.platform, status: 'empty', count: 0 });
      console.warn(`✗ ${feed.source}: ゼロ件`);
    } else {
      // フィードの最古の項目が対象日の始まり（JST 0時）以前なら、対象日の新着を全て見渡せている。対象日より新しい
      // 項目しか無いフィード（過去日の再生成など）は、対象日の新着が見えないので「遡れる」に数えない
      const oldest = Math.min(...r.value.map((it) => it.date.getTime()));
      const coversWindow = dayStartMs === undefined ? true : oldest <= dayStartMs;
      statuses.push({
        source: feed.source, category: feed.category, platform: feed.platform, status: 'ok', count: r.value.length,
        oldest: new Date(oldest).toISOString(), coversWindow,
      });
      items.push(...r.value.map((it) => ({ ...it, sourceType: feed.category })));
    }
  });

  const health = assessEdgeHealth(statuses, { tolerateFailedFeeds });
  lastFeedStatus = { feeds: statuses, healthy: health.healthy, reason: health.reason, code: health.code, platforms: health.platforms };
  if (tolerateFailedFeeds) {
    // フィジカルAI版: 取得の健全性を満たさない日も、構成案だけの記事（newsStatus: incomplete）を出すため、アーカイブは書く。
    // ニュースの候補は載せない（「ニュースを出せなかった」日に、一部のフィードだけの候補を載せない）
    if (!health.healthy) warn(`収集の健全性を満たしません: ${health.reason}。ニュースは載せず、構成案だけの記事にします。`);
    return { items: health.healthy ? items : [], successCount: health.okFeeds };
  }
  if (!health.healthy) warn(`収集の健全性を満たしません: ${health.reason}。記事は作りません（提案にも流しません）。`);
  return { items, successCount: health.healthy ? health.okFeeds : 0 };
}

async function enrich(candidates) {
  const { items, attempted, enriched, failures } = await enrichSummaries(candidates, {
    resolve: (url) => resolveSource(url, { extractText: (html) => extractMainText(html, EXCERPT_LENGTH) }),
  });
  console.log(`要約の補強: ${attempted}件を取得し、${enriched}件で本文の抜粋に置き換えました`);
  if (attempted > 0 && enriched * 2 < attempted) {
    const reasons = Object.entries(failures).map(([r, n]) => `${r}×${n}`).join(' / ');
    warn(`要約の補強が${attempted}件中${enriched}件しか成功しませんでした（失敗の内訳: ${reasons}）。材料が薄い記事になる可能性があります。`);
  }
  return items;
}

/** 版のプロファイルから、収集のプロファイル（collect-core 向け）を作る。 */
export function makeProfile(edition, { dateStr = null, postsDir = join(ROOT, 'site', 'src', 'content', edition.contentDirName), enrichFn = enrich } = {}) {
  return {
    rawDir: join(ROOT, 'data', edition.rawDirName),
    rawLabel: `data/${edition.rawDirName}`,
    feeds: [], // フィードは collectExtra で取得する（フィードごとの状態と健全性の判定が必要なため）
    collectExtra: ({ dayStartMs } = {}) => collectEdgeFeeds(edition.feeds, fetchFeedStrict, { dayStartMs, tolerateFailedFeeds: edition.tolerateFailedFeeds === true }),
    // 候補の枠（種別を考慮した集合と順序）を要約補強の前に適用し、記事生成の選定と同じ候補を補強する
    enrich: async (candidates) => {
      // 公開済みのニュースの出典は、枠を適用する前に除く（既出が枠を占めて、未掲載の新着が押し出されないように）
      if (edition.dedupFromPublished && dateStr) {
        const published = await loadPublishedSourceIds({ postsDir, dateStr });
        const publishedTitles = await loadPublishedTitles({ postsDir, dateStr });
        candidates = candidates.filter((c) => !published.has(c.id) && !isRepost(c, publishedTitles));
      }
      return enrichFn(edition.poolSize ? balanceByCategory(candidates, edition.poolSize) : candidates);
    },
    // 参照カタログとフィードごとの取得状態（頻度の運用判断に使う）。書き出し時に評価される
    extraPayload: () => ({ references: edition.buildReferences(), feedStatus: lastFeedStatus }),
    maxAgeDays: 3,
    weekendMaxAgeDays: 5,
    // 公開したニュースの出典だけを既出とする版は、収集側の既出除外を使わない（記事生成が、公開済みの出典 id で除く）
    dedupLookbackDays: edition.dedupFromPublished ? 0 : 7,
    maxPerSource: 8,
    minSuccessSources: edition.tolerateFailedFeeds ? 0 : 1, // 健全性は collectEdgeFeeds が判定し、満たさない日は successCount を0にして失敗させる（失敗を許容する版を除く）
    minTotalItems: 0, // 新着が0件の日も書き出す（提案の記事を作る）
    shortfallRetries: 1,
    shortfallRetryDelayMs: Number(process.env.COLLECT_SHORTFALL_RETRY_DELAY_MS ?? 180_000),
  };
}

export const PROFILE = makeProfile(EDITIONS.edge);

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const edition = editionFromArgv(process.argv.slice(2));
  const dateArg = process.argv.slice(2).find((a) => !a.startsWith('--'));
  runCollection(makeProfile(edition, { dateStr: dateArg ?? null }), dateArg)
    .then((result) => {
      if (!result.ok) process.exit(1);
    })
    .catch((err) => {
      console.error('独立版（edge 系）の収集処理が失敗しました:', err);
      process.exit(1);
    });
}
