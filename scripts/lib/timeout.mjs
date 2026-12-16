/**
 * promise が ms ミリ秒以内に終わらなければ例外にする。元の処理は中断できない（待つのをやめるだけ）。
 * 補足的な処理（ローカルAI欄の収集・生成）が遅くても、本体の公開を待たせないために使う。
 */
export function withTimeout(promise, ms, label = '処理') {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label}が ${Math.round(ms / 1000)} 秒以内に終わりませんでした`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
