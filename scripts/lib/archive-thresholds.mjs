/**
 * アーカイブ検証（verify-archive.mjs）のソース数しきい値。
 *
 * 月曜(JST日付)だけ8に緩める。土日の記事が新着を使い切り、直近7日の既出 URL 除外も効くため、
 * 月曜は構造的に候補が枯れてソース数が10未満になる（2026-11-30・12-14 に sources=9 で公開停止）。
 * 鮮度窓を5日→7日に広げても増えないことは 2026-12-14 の実フィードで確認済み（候補の最大経過日数は1日）。
 * 件数のしきい値（50）と火〜日のソース数（10）は変えない。
 * dateStr は JST 日付（YYYY-MM-DD）。UTC 0時として解釈すると getUTCDay() がそのまま JST の曜日になる。
 */
export function minSourcesFor(dateStr) {
  return new Date(`${dateStr}T00:00:00Z`).getUTCDay() === 1 ? 8 : 10;
}
