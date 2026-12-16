/**
 * 候補の枠。実践記事（community）が多いフィジカルAI版で、公式・メディアの記事が選定・要約補強の候補から
 * 押し出されないように、種別を考慮して候補の集合と順序を決める。収集（要約補強の前）と記事生成（選定に渡す候補）が
 * 同じ関数を使い、補強した記事と選定の対象が食い違わないようにする。
 *
 * 公式・メディアを先に（新しい順）、枠の6割まで。残りを実践記事（新しい順）で埋める。
 * 同じ URL が複数のタグのフィードに現れても、1件として数える（枠を複数消費しない）。
 */

const OFFICIAL_OR_MEDIA = new Set(['official', 'media']);
const byDateDesc = (a, b) => String(b.publishedAt ?? '').localeCompare(String(a.publishedAt ?? ''));

/**
 * @param {Array<{url: string, sourceType?: string, publishedAt?: string}>} items
 * @param {number} poolSize 枠の合計
 * @param {number} [officialShare] 公式・メディアに使う枠の割合の上限
 */
export function balanceByCategory(items, poolSize, officialShare = 0.6) {
  const seen = new Set();
  const unique = [];
  for (const item of [...items].sort(byDateDesc)) {
    const key = item.url;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(item);
  }
  const om = unique.filter((i) => OFFICIAL_OR_MEDIA.has(i.sourceType));
  const community = unique.filter((i) => !OFFICIAL_OR_MEDIA.has(i.sourceType));
  const omSel = om.slice(0, Math.ceil(poolSize * officialShare));
  const comSel = community.slice(0, Math.max(0, poolSize - omSel.length));
  // 公式・メディアで枠が埋まらないときは、余りを実践記事に回す（上で poolSize - omSel.length を使っている）
  return [...omSel, ...comSel];
}
