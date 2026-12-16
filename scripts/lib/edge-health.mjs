/**
 * 独立版「ローカルAI・フィジカルAI」の収集の健全性判定（純関数）。
 *
 * 独立版は、取得できた新着が0件の日に「提案」の記事を作る。そのため「ニュースが無い」と「取得できなかった」を
 * 取り違えないことが重要になる。件数ではなく、次の3つを全て満たしたときだけ収集が健全とみなす:
 *   (a) 新着を1件以上返したフィードが3本以上
 *   (b) その取得元が2つ以上のプラットフォーム（zenn・qiita・github など）に分かれている
 *       → 同じサービスのタグのフィードだけが取れた日を「ニュース無し」と誤認しない
 *   (c) 公式（official）またはメディア（media）のフィードが2本以上
 *       → 公式発表・報道の取得状況が分からないまま、実践記事だけで判断しない。1本だと、ほぼ毎日項目を返す
 *         Ollama のリリース（official）だけで満たしてしまい、Raspberry Pi・IEEE Spectrum（フィジカルAI）が
 *         全滅した日を「ニュース無し」と誤認する（evaluator の指摘）
 *   (d) 対象日の鮮度の窓の開始まで遡れるフィード（最古の項目が窓の開始以前）が2本以上
 *       → 過去日の再生成では、フィードが新しい項目だけを返し、対象日の新着が見えない。その日を「ニュース無し」と
 *         誤認して提案に流さない（coversWindow が false のフィードは数えない。未指定は遡れるとみなす）
 * 「ゼロ件を返した」フィード（empty）は、正常な空なのか障害なのかを区別できないため、健全性には数えない。
 */

export const MIN_OK_FEEDS = 3;
export const MIN_PLATFORMS = 2;
export const MIN_OFFICIAL_OR_MEDIA = 2;
export const MIN_COVERING = 2;

/**
 * @param {Array<{source: string, category: string, platform: string, status: 'ok'|'empty'|'failed', count: number, coversWindow?: boolean}>} feeds
 * @returns {{healthy: boolean, reason: string|null, okFeeds: number, platforms: string[], officialOrMediaFeeds: number}}
 */
export function assessEdgeHealth(feeds) {
  const ok = feeds.filter((f) => f.status === 'ok');
  const platforms = [...new Set(ok.map((f) => f.platform))].sort();
  const coveringFeeds = ok.filter((f) => f.coversWindow !== false).length;
  const officialOrMediaFeeds = ok.filter((f) => f.category === 'official' || f.category === 'media').length;

  let reason = null;
  if (ok.length < MIN_OK_FEEDS) reason = `新着を取得できたフィードが${ok.length}本です（${MIN_OK_FEEDS}本以上が必要）`;
  else if (platforms.length < MIN_PLATFORMS) reason = `取得できたフィードが${platforms.join('・')}の1つのサービスに偏っています（${MIN_PLATFORMS}サービス以上が必要）`;
  else if (officialOrMediaFeeds < MIN_OFFICIAL_OR_MEDIA) reason = `公式・メディアのフィードが${officialOrMediaFeeds}本しか取得できていません（${MIN_OFFICIAL_OR_MEDIA}本以上が必要）`;
  else if (coveringFeeds < MIN_COVERING) reason = `対象日の新着を見渡せるフィードが${coveringFeeds}本です（${MIN_COVERING}本以上が必要。過去日の再生成では、フィードが対象日まで遡れないことがあります）`;

  return { healthy: reason === null, reason, okFeeds: ok.length, platforms, officialOrMediaFeeds, coveringFeeds };
}
