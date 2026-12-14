/**
 * 出典URLからの決定的id採番。collect.mjs（AIトレンド版）と collect-care.mjs（介護版）で
 * 同一のロジックを共有するために抽出した（元は collect.mjs にのみ存在した）。
 */
import { createHash } from 'node:crypto';

/**
 * 重複排除・id 採番用に URL を正規化する（クエリとフラグメントを落とし、末尾スラッシュも落とす）。
 * 例外: youtu.be の短縮リンクは watch URL と同じ動画なので同一キーにする。YouTube の watch URL は動画 ID が `v` クエリにしか無いため、`v` だけを残す。
 * 落とすと全動画が同じ URL・同じ id になり、別の動画に同じ脚注が付いてしまう。
 */
export function normalizeUrl(url) {
  const short = url.match(/^https?:\/\/youtu\.be\/([\w-]{6,20})(?:[/?#]|$)/i);
  if (short) return `https://www.youtube.com/watch?v=${short[1]}`;
  const yt = url.match(/^(https?:\/\/(?:www\.|m\.)?youtube\.com\/watch)\?(?:[^#]*&)?v=([\w-]{6,20})(?:[&#]|$)/i);
  if (yt) return `${yt[1]}?v=${yt[2]}`;
  return url.replace(/[?#].*$/, '').replace(/\/$/, '');
}

export function makeId(url) {
  return 's-' + createHash('sha1').update(normalizeUrl(url)).digest('hex').slice(0, 10);
}
