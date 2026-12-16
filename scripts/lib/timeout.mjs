/**
 * promise が ms ミリ秒以内に終わらなければ例外にする。元の処理は中断できない（待つのをやめるだけ）。
 * 補足的な処理（ローカルAI欄の収集・生成）が遅くても、本体の公開を待たせないために使う。
 */
/** 時間超過を、他の失敗と区別するための型。 */
export class TimeoutError extends Error {}

export function withTimeout(promise, ms, label = '処理') {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(`${label}が ${Math.round(ms / 1000)} 秒以内に終わりませんでした`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * 補足処理が時間超過で打ち切られても、元の処理（Vertex AI への fetch や再試行の待機）は止まらず、
 * Node プロセスを生かし続ける。本体の成果物を書き終えたあとに呼び、残った処理を待たずに終了させる。
 * タイマーは unref しているので、他に何も残っていなければ通常どおり即座に終わる。
 */
export function exitSoon(ms = 2000) {
  setTimeout(() => process.exit(process.exitCode ?? 0), ms).unref();
}
