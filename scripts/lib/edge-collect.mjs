/**
 * 「ローカルAI・フィジカルAI」欄用の補足収集（collect.mjs の profile.supplement）。
 *
 * - 本体のしきい値判定が通った後に1回だけ呼ばれる。ここで取れた件数は、成功ソース数・候補件数の
 *   しきい値にも sourceSuccessCount にも数えない（本体の安全弁の意味を変えないため）。
 * - 端末系にも本体と同じ selectCandidates（鮮度・直近7日の既出除外・1ソース上限）を使い、
 *   そのうえで本体の候補と URL が重なるものは落とす（本体を優先）。
 * - 参照カタログは items に入れず、アーカイブの `references` に保存する
 *   （既出判定・verify-archive・週刊版の候補に混ざらないようにするため）。
 * - 全フィードが取得できなかった場合は edgeStatus: 'failed'。記事側は「ニュースが無い」ではなく
 *   「欄を作れない」と扱い、提案モードに流さず欄を省略する。
 */

import { collectRssFeeds, loadRecentUrls, selectCandidates, effectiveMaxAgeDays } from './collect-core.mjs';
import { normalizeUrl } from './source-id.mjs';
import { EDGE_FEEDS } from './feeds.mjs';
import { buildReferences } from './edge-topics.mjs';

const EDGE_MAX_PER_SOURCE = 3;

/**
 * @param {object} ctx
 * @param {Date} ctx.targetDate
 * @param {Array} ctx.candidates 本体の候補（URL の重複除外に使う）
 * @param {object} ctx.profile runCollection のプロファイル（rawDir・maxAgeDays・dedupLookbackDays を使う）
 * @param {Array} [ctx.feeds]
 * @returns {Promise<{items: Array, payload: {references: Array, edgeStatus: 'ok'|'failed'}}>}
 */
export async function collectEdge({ targetDate, candidates, profile, feeds = EDGE_FEEDS }) {
  const references = buildReferences();
  const rss = await collectRssFeeds(feeds);
  if (rss.successCount === 0) {
    console.warn('✗ ローカルAI・フィジカルAI欄: 補足フィードが全て取得できませんでした（欄は作りません）');
    return { items: [], payload: { references, edgeStatus: 'failed' } };
  }

  const recentUrls = await loadRecentUrls({
    rawDir: profile.rawDir,
    targetDate,
    lookbackDays: profile.dedupLookbackDays,
  });
  const mainUrls = new Set(candidates.map((c) => normalizeUrl(c.url)));
  const picked = selectCandidates({
    all: rss.items.filter((i) => !mainUrls.has(normalizeUrl(i.url))),
    targetDate,
    recentUrls,
    maxAgeDays: effectiveMaxAgeDays(profile, targetDate),
    maxPerSource: EDGE_MAX_PER_SOURCE,
  });
  const items = picked.map((i) => ({ ...i, sourceType: 'edge' }));
  console.log(`ローカルAI・フィジカルAI欄の補足候補: ${items.length}件（${rss.successCount}/${feeds.length}ソース成功。しきい値には数えません）`);
  return { items, payload: { references, edgeStatus: 'ok' } };
}
