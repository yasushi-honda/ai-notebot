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
  for (const url of feed.urls) {
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': 'ai-notebot/0.1 (+https://github.com/yasushi-honda/ai-notebot)' },
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) { errors.push(`HTTP ${res.status}`); continue; }
      const items = parseFeed(await res.text());
      if (items.length > 0) return items.map((i) => ({ ...i, source: feed.source }));
      reachedEmpty = true;
    } catch (e) {
      errors.push(e?.message ?? String(e));
    }
  }
  if (reachedEmpty) return [];
  throw new Error(errors.join(' / ') || '取得できませんでした');
}

/** 直近の収集で作った、フィードごとの取得状態（アーカイブの feedStatus に書く） */
let lastFeedStatus = null;

/**
 * 全フィードを取得し、フィードごとの状態を記録する。健全性を満たさない日は successCount を0にして
 * runCollection のしきい値（minSuccessSources: 1）で失敗させる（古い・薄いアーカイブを書かない）。
 */
export async function collectEdgeFeeds(feeds = EDITIONS.edge.feeds, fetch = fetchFeedStrict, { dayStartMs } = {}) {
  const results = await Promise.allSettled(feeds.map((f) => fetch(f)));
  const statuses = [];
  const items = [];
  feeds.forEach((feed, i) => {
    const r = results[i];
    if (r.status === 'rejected') {
      statuses.push({ source: feed.source, category: feed.category, platform: feed.platform, status: 'failed', count: 0, reason: String(r.reason?.message ?? r.reason).slice(0, 200) });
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

  const health = assessEdgeHealth(statuses);
  lastFeedStatus = { feeds: statuses, healthy: health.healthy, reason: health.reason, platforms: health.platforms };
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
export function makeProfile(edition) {
  return {
    rawDir: join(ROOT, 'data', edition.rawDirName),
    rawLabel: `data/${edition.rawDirName}`,
    feeds: [], // フィードは collectExtra で取得する（フィードごとの状態と健全性の判定が必要なため）
    collectExtra: ({ dayStartMs } = {}) => collectEdgeFeeds(edition.feeds, fetchFeedStrict, { dayStartMs }),
    enrich,
    // 参照カタログとフィードごとの取得状態（頻度の運用判断に使う）。書き出し時に評価される
    extraPayload: () => ({ references: edition.buildReferences(), feedStatus: lastFeedStatus }),
    maxAgeDays: 3,
    weekendMaxAgeDays: 5,
    dedupLookbackDays: 7,
    maxPerSource: 8,
    minSuccessSources: 1, // 健全性は collectEdgeFeeds が判定し、満たさない日は successCount を0にして失敗させる
    minTotalItems: 0, // 新着が0件の日も書き出す（提案の記事を作る）
    shortfallRetries: 1,
    shortfallRetryDelayMs: Number(process.env.COLLECT_SHORTFALL_RETRY_DELAY_MS ?? 180_000),
  };
}

export const PROFILE = makeProfile(EDITIONS.edge);

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const edition = editionFromArgv(process.argv.slice(2));
  const dateArg = process.argv.slice(2).find((a) => !a.startsWith('--'));
  runCollection(makeProfile(edition), dateArg)
    .then((result) => {
      if (!result.ok) process.exit(1);
    })
    .catch((err) => {
      console.error('独立版（edge 系）の収集処理が失敗しました:', err);
      process.exit(1);
    });
}
