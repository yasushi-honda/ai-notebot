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
 *   (d) 対象日の始まり（JST 0時）まで遡れるフィード（最古の項目が対象日の始まり以前）が、取得できたフィードの過半数
 *       → 過去日の再生成では、フィードが新しい項目しか返さず、対象日の新着が見えない。その日を「ニュース無し」と
 *         誤認して提案に流さない。窓の長さではなく対象日の始まりで見るのは、活発なタグ（20件で1〜2日分しか遡れない）でも、
 *         当日の分は全て見えているため（coversWindow が false のフィードは数えない。未指定は遡れるとみなす）
 *       遡れるフィードも、複数のサービスにまたがり、公式・メディアを含むこと（遡れるのが1つのサービスだけだと、
 *       公式発表・他のサービスの新着が見えないまま「ニュース無し」と誤認する）
 *   (e) 公式・メディアのフィードに取得失敗（failed: 通信エラー・HTTP エラー・解析失敗）が1本もないこと
 *       → 物理AI側（IEEE Spectrum 等）だけが落ちた日を、残りの閾値を満たすからと「ニュース無し」に流さない
 * 「ゼロ件を返した」フィード（empty）は、正常な空なのか障害なのかを区別できないため、健全性には数えない。
 */

export const MIN_OK_FEEDS = 3;
export const MIN_PLATFORMS = 2;
export const MIN_OFFICIAL_OR_MEDIA = 2;
export const MIN_COVERING = 2; // 下限。実際の必要数は、取得できたフィードの過半数（切り上げ）とこの値の大きい方

/**
 * tolerateFailedFeeds: true なら、(e) の「公式・メディアに取得失敗が1本でもあれば不健全」を適用しない（フィジカルAI版）。
 *   フィジカルAI版は、構成案を毎日出し、「ニュースが無い」と断定する記事ではないため、取得できたフィードが閾値を満たせばニュースを載せる。
 * code は、記事側の理由コード（newsReason）に使う: 'feeds-failed'（公式・メディアの取得失敗）／'below-threshold'（取得できたが、
 *   本数・サービス数・公式/メディアの本数が閾値に満たない）／'not-covering'（対象日の始まりまで遡れない）。健全なら null。
 * @param {Array<{source: string, category: string, platform: string, status: 'ok'|'empty'|'failed'|'unparseable', count: number, coversWindow?: boolean}>} feeds
 * @returns {{healthy: boolean, reason: string|null, code: string|null, okFeeds: number, platforms: string[], officialOrMediaFeeds: number}}
 */
export function assessEdgeHealth(feeds, { tolerateFailedFeeds = false } = {}) {
  const ok = feeds.filter((f) => f.status === 'ok');
  const platforms = [...new Set(ok.map((f) => f.platform))].sort();
  const coveringFeeds = ok.filter((f) => f.coversWindow !== false).length;
  const covering = ok.filter((f) => f.coversWindow !== false);
  const coveringPlatforms = [...new Set(covering.map((f) => f.platform))].sort();
  const coveringHasOfficialOrMedia = covering.some((f) => f.category === 'official' || f.category === 'media');
  const needCovering = Math.max(MIN_COVERING, Math.ceil(ok.length / 2));
  const officialOrMediaFeeds = ok.filter((f) => f.category === 'official' || f.category === 'media').length;

  const failedOfficialOrMedia = tolerateFailedFeeds
    ? []
    : feeds.filter((f) => (f.status === 'failed' || f.status === 'unparseable') && (f.category === 'official' || f.category === 'media'));

  let reason = null;
  let code = null;
  if (failedOfficialOrMedia.length > 0) reason = `公式・メディアのフィードの取得に失敗しました（${failedOfficialOrMedia.map((f) => f.source).join('・')}）。「ニュースが無い」のか判断できません`;
  else if (ok.length < MIN_OK_FEEDS) reason = `新着を取得できたフィードが${ok.length}本です（${MIN_OK_FEEDS}本以上が必要）`;
  else if (platforms.length < MIN_PLATFORMS) reason = `取得できたフィードが${platforms.join('・')}の1つのサービスに偏っています（${MIN_PLATFORMS}サービス以上が必要）`;
  else if (officialOrMediaFeeds < MIN_OFFICIAL_OR_MEDIA) reason = `公式・メディアのフィードが${officialOrMediaFeeds}本しか取得できていません（${MIN_OFFICIAL_OR_MEDIA}本以上が必要）`;
  else if (coveringPlatforms.length < MIN_PLATFORMS || !coveringHasOfficialOrMedia) reason = `対象日の始まりまで遡れるフィードが、複数のサービスにまたがっていない、または公式・メディアを含んでいません（遡れるサービス: ${coveringPlatforms.join('・') || 'なし'}）`;
  else if (coveringFeeds < needCovering) reason = `対象日の始まりまで遡れるフィードが${coveringFeeds}/${ok.length}本です（${needCovering}本以上が必要。過去日の再生成では、フィードが対象日まで遡れないことがあります）`;

  if (reason !== null) {
    if (failedOfficialOrMedia.length > 0) code = 'feeds-failed';
    else if (ok.length >= MIN_OK_FEEDS && platforms.length >= MIN_PLATFORMS && officialOrMediaFeeds >= MIN_OFFICIAL_OR_MEDIA) code = 'not-covering';
    else code = 'below-threshold';
  }

  return { healthy: reason === null, reason, code, okFeeds: ok.length, platforms, officialOrMediaFeeds, coveringFeeds, coveringPlatforms };
}
