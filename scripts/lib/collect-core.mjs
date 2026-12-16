/**
 * 日次ダイジェスト（AIトレンド版・セキュリティ版）共通の収集ロジック。
 * ソース一覧・保存先・しきい値は呼び出し側のプロファイルで差し替える（collect.mjs が AI 版、
 * collect-security.mjs がセキュリティ版）。挙動は scripts/test/digest-characterization.test.mjs で固定している。
 *
 * 流れ: RSS/Atom（＋プロファイル固有の追加ソース）→ 鮮度フィルタ → 直近の既出 URL 除外 →
 *       1ソース上限 → <rawDir>/<date>.json。フィードが1つ落ちていても他は生かす。
 */

import { writeFile, readFile, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { fetchFeed } from './rss.mjs';
import { todayJst } from './date.mjs';
import { normalizeUrl, makeId } from './source-id.mjs';
import { withTimeout } from './timeout.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;
const JST_OFFSET_HOURS = 9;

/**
 * 直近 lookbackDays 日のアーカイブに既出の URL（正規化済み）を集める。壊れたファイルは無視する。
 * excludeSourceTypes に挙げた sourceType の項目は集めない。本体の収集は 'edge'（ローカルAI欄の補足項目）を
 * 除く: 前日に補足だけで拾った URL が、翌日の本体候補を落とし、しきい値の判定に影響しないようにする。
 */
export async function loadRecentUrls({ rawDir, targetDate, lookbackDays, excludeSourceTypes = [] }) {
  const seen = new Set();
  let files;
  try {
    files = await readdir(rawDir);
  } catch {
    return seen;
  }
  const cutoff = targetDate.getTime() - lookbackDays * DAY_MS;
  for (const f of files) {
    const m = f.match(/^(\d{4}-\d{2}-\d{2})\.json$/);
    if (!m) continue;
    const fileDate = new Date(`${m[1]}T00:00:00Z`);
    if (fileDate.getTime() >= cutoff && fileDate.getTime() < targetDate.getTime()) {
      try {
        const data = JSON.parse(await readFile(join(rawDir, f), 'utf8'));
        for (const item of data.items ?? []) {
          if (excludeSourceTypes.includes(item.sourceType)) continue;
          seen.add(normalizeUrl(item.url));
        }
      } catch {
        // 壊れたアーカイブファイルは無視して続行
      }
    }
  }
  return seen;
}

/** RSS/Atom フィード群を並列取得する。ゼロ件・失敗のフィードは警告だけ出して他は生かす。 */
export async function collectRssFeeds(feeds) {
  const results = await Promise.allSettled(feeds.map((f) => fetchFeed(f)));
  const items = [];
  let successCount = 0;
  feeds.forEach((feed, i) => {
    const r = results[i];
    if (r.status === 'fulfilled' && r.value.length > 0) {
      successCount++;
      items.push(...r.value.map((it) => ({ ...it, sourceType: feed.category })));
    } else {
      console.warn(`✗ ${feed.source}: 取得失敗またはゼロ件`);
    }
  });
  return { items, successCount };
}

/**
 * 実効の鮮度窓（日数）。土日月(JST日付)だけ weekendMaxAgeDays を使う（未指定なら maxAgeDays）。
 * 公的機関のフィードは週末に更新が止まるため、週末は窓を広げて一次情報を拾う。月曜も広げるのは、
 * 土日の記事が週末の新着を使い切り、3日窓のままだと未使用分が残らず候補が閾値未満になるため（2026-11-09 に判明）。
 * targetDate は JST 日付を UTC 0時として持っているので getUTCDay() がそのまま JST の曜日になる。
 */
export function effectiveMaxAgeDays(profile, targetDate) {
  const day = targetDate.getUTCDay();
  const weekend = day === 0 || day === 1 || day === 6;
  return weekend && profile.weekendMaxAgeDays ? profile.weekendMaxAgeDays : profile.maxAgeDays;
}

/** 鮮度の窓の開始時刻（ms）。selectCandidates の cutoff と同じ式（JST 24時終端から maxAgeDays 日前）。 */
export function windowStartMs(targetDate, maxAgeDays) {
  return targetDate.getTime() + (24 - JST_OFFSET_HOURS) * 60 * 60 * 1000 - maxAgeDays * DAY_MS;
}

/**
 * 鮮度フィルタ・既出 URL 除外・当日内の重複除外・1ソース上限をかけ、アーカイブ項目の形に整える。
 *
 * targetDate は JST 基準の日付文字列を `${dateStr}T00:00:00Z` として UTC 解釈しているため、
 * 実時刻は JST では既に「その日の09:00」になっている（todayJst() 参照）。JST 日付としての
 * 「その日の終わり（24:00 JST）」に相当する UTC 時刻は、targetDate から単純に24時間後ではなく、
 * 9時間のズレを補正した15時間後になる（+24時間のままだと翌日09:00 JST までのソースを誤って
 * 許容してしまう。codex review で指摘・修正）。
 */
export function selectCandidates({ all, targetDate, recentUrls, maxAgeDays, maxPerSource }) {
  const futureCutoff = targetDate.getTime() + (24 - JST_OFFSET_HOURS) * 60 * 60 * 1000;
  const cutoff = futureCutoff - maxAgeDays * DAY_MS;

  const seenToday = new Set();
  const perSource = new Map();
  return all
    .filter(
      (i) =>
        i.date instanceof Date &&
        !Number.isNaN(i.date.getTime()) &&
        i.date.getTime() >= cutoff &&
        i.date.getTime() < futureCutoff,
    )
    .sort((a, b) => b.date.getTime() - a.date.getTime())
    .filter((i) => {
      const key = normalizeUrl(i.url);
      if (seenToday.has(key) || recentUrls.has(key)) return false;
      seenToday.add(key);
      const count = perSource.get(i.source) ?? 0;
      if (count >= maxPerSource) return false;
      perSource.set(i.source, count + 1);
      return true;
    })
    .map((i) => ({
      id: makeId(i.url),
      source: i.source,
      sourceType: i.sourceType,
      title: i.title,
      url: i.url,
      publishedAt: i.date.toISOString(),
      summary: i.description || '',
    }));
}

/**
 * 収集のオーケストレーション。しきい値未満なら { ok: false } を返し、アーカイブは書かない
 * （呼び出し側が exit 1 にする。古い/薄いアーカイブを書かないための安全弁）。
 *
 * @param {object} profile
 * @param {string} profile.rawDir 保存先ディレクトリ（絶対パス）
 * @param {string} profile.rawLabel ログ表示用の相対パス（例: 'data/raw'）
 * @param {Array} profile.feeds RSS/Atom ソース定義（feeds.mjs の形）
 * @param {() => Promise<{items: Array, successCount: number}>} [profile.collectExtra] RSS 以外のソース（API 等）
 * @param {number} profile.maxAgeDays 新着とみなす日数
 * @param {number} [profile.weekendMaxAgeDays] 土日月(JST)だけ使う新着の日数（未指定なら maxAgeDays）
 * @param {number} profile.dedupLookbackDays 直近何日の既出 URL を除外するか
 * @param {number} profile.maxPerSource 1ソースが候補を占拠しないための上限
 * @param {number} profile.minSuccessSources 成功ソース数の下限
 * @param {number} profile.minTotalItems 候補件数の下限
 * @param {number} [profile.shortfallRetries] 成功ソース数/候補件数が不足したときの再収集回数（既定 0）
 * @param {number} [profile.shortfallRetryDelayMs] 再収集までの待機ms（既定 180000）
 * @param {(ms: number) => Promise<void>} [profile.sleep] 待機関数（テスト用）
 * @param {(candidates: Array) => Promise<Array>} [profile.enrich] しきい値を満たした候補に対する補強（要約の取得等）。
 *   書き出し直前に1回だけ呼ぶ。失敗しても候補を返す責任は enrich 側が持つ
 * @param {(ctx: {targetDate: Date, candidates: Array, profile: object}) => Promise<{items: Array, payload: object}>} [profile.supplement]
 *   しきい値判定が通った後に1回だけ呼ぶ補足収集（AI 版のローカルAI・フィジカルAI欄）。戻りの items は
 *   しきい値・sourceSuccessCount に数えず候補の末尾に足し、payload はアーカイブの最上位に追記する。
 *   例外・時間超過は握って本体の収集を成功させ、profile.supplementFailurePayload を追記する
 * @param {object|(() => object)} [profile.extraPayload] アーカイブの最上位に追記する静的な追加フィールド（関数なら書き出し時に評価）。
 *   date・collectedAt・sourceSuccessCount・items は上書きさせない（独立版の references・feedStatus 用）
 * @param {number} [profile.supplementTimeoutMs] 補足収集の時間上限（既定 120000）
 * @param {object} [profile.supplementFailurePayload] 補足収集が失敗したときにアーカイブへ追記する内容
 * @param {string} [dateArg] YYYY-MM-DD（省略時は今日・JST）
 */
export async function runCollection(profile, dateArg) {
  const targetDate = new Date(`${dateArg || todayJst()}T00:00:00Z`);
  const dateStr = targetDate.toISOString().slice(0, 10);

  console.log(`収集対象日: ${dateStr}`);
  const retries = profile.shortfallRetries ?? 0;
  const delayMs = profile.shortfallRetryDelayMs ?? 180_000;
  const sleep = profile.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));

  let attempt = 0;
  let successCount;
  let candidates;
  for (;;) {
    const rss = await collectRssFeeds(profile.feeds);
    // collectExtra には対象日と鮮度の窓を渡す（独立版が、フィードが対象日まで遡れるかを判定するために使う。
    // 既存の collectExtra は引数を取らないので影響しない）
    const extra = profile.collectExtra
      ? await profile.collectExtra({ targetDate, windowStartMs: windowStartMs(targetDate, effectiveMaxAgeDays(profile, targetDate)) })
      : { items: [], successCount: 0 };
    const all = [...rss.items, ...extra.items];
    successCount = rss.successCount + extra.successCount;
    console.log(`ソース成功数: ${successCount} / 生データ件数: ${all.length}`);

    let shortfall = null;
    candidates = [];
    if (successCount < profile.minSuccessSources) {
      shortfall = `成功ソース数が閾値(${profile.minSuccessSources})未満です。`;
    } else {
      const recentUrls = await loadRecentUrls({
        rawDir: profile.rawDir,
        targetDate,
        lookbackDays: profile.dedupLookbackDays,
        excludeSourceTypes: ['edge'],
      });
      candidates = selectCandidates({
        all,
        targetDate,
        recentUrls,
        maxAgeDays: effectiveMaxAgeDays(profile, targetDate),
        maxPerSource: profile.maxPerSource,
      });
      console.log(`重複排除・鮮度フィルタ後の件数: ${candidates.length}`);
      if (candidates.length < profile.minTotalItems) {
        shortfall = `候補件数が閾値(${profile.minTotalItems})未満です（${candidates.length}件）。`;
      }
    }

    if (!shortfall) break;
    // 429 等の一時的な取得失敗で不足することがあるため、待ってから再収集する（閾値は下げない）
    if (attempt < retries) {
      attempt += 1;
      console.warn(`${shortfall}${Math.round(delayMs / 1000)}秒後に再収集します（${attempt}/${retries}）。`);
      await sleep(delayMs);
      continue;
    }
    console.error(`${shortfall}${profile.rawLabel} は更新しません。`);
    return { ok: false };
  }

  if (profile.enrich) candidates = await profile.enrich(candidates);

  const mainCount = candidates.length;
  let supplementPayload = {};
  if (profile.supplement) {
    try {
      const sup = await withTimeout(
        profile.supplement({ targetDate, candidates, profile }),
        profile.supplementTimeoutMs ?? 120_000,
        '補足収集',
      );
      candidates = [...candidates, ...sup.items];
      // 補足の payload は追加のフィールドだけ。本体の項目（date・collectedAt・sourceSuccessCount・items）は上書きさせない
      const { date: _d, collectedAt: _c, sourceSuccessCount: _s, items: _i, ...extra } = sup.payload ?? {};
      supplementPayload = extra;
    } catch (err) {
      // 補足は本体の公開を止めない。失敗は payload（edgeStatus: 'failed' 等）で記事生成側に伝える
      console.warn(`✗ 補足収集が失敗しました（本体の収集は成功として続行）: ${err.message}`);
      supplementPayload = profile.supplementFailurePayload ?? {};
    }
  }

  // プロファイルの追加フィールド。本体の項目（date・collectedAt・sourceSuccessCount・items）は上書きさせない
  const extraRaw = typeof profile.extraPayload === 'function' ? profile.extraPayload() : (profile.extraPayload ?? {});
  const { date: _d, collectedAt: _c, sourceSuccessCount: _s, items: _i, ...extraPayload } = extraRaw ?? {};

  await mkdir(profile.rawDir, { recursive: true });
  const payload = {
    date: dateStr,
    collectedAt: new Date().toISOString(),
    sourceSuccessCount: successCount,
    ...extraPayload,
    ...supplementPayload,
    items: candidates,
  };
  await writeFile(join(profile.rawDir, `${dateStr}.json`), JSON.stringify(payload, null, 2) + '\n', 'utf8');
  console.log(`${profile.rawLabel}/${dateStr}.json を書き出しました（${candidates.length}件 / ${successCount}ソース成功）`);
  return { ok: true, dateStr, count: mainCount, successCount };
}
