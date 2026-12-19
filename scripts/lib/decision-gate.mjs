/**
 * Decision 2 ゲート: 選定（LLM）の前段で、候補ごとに Decisions API（gemini-decision-2、Preview）へ
 * 「ローカルAIが主題か」「機器を動かす制御が主題か」を採点させ、条件を満たす候補だけを選定に渡す。
 *
 * このモジュールは版の知識を持たない。質問・合格条件・入力の前置きは、版のプロファイル（edge-editions.mjs の gate）が
 * 唯一の定義元で、ここは渡された設定で採点する。decide と候補の整形関数は引数で受け取る
 * （edge-article.mjs との循環 import を避け、テストで差し替える）。
 *
 * 設計（docs/adr/adr-2026-12-19-decision-gate.md）:
 *   - モード: off（既定。未設定・無効値も off）/ shadow（採点して記録するだけ。候補は絞らない）/ on（不合格を選定から外す）
 *   - 失敗しても記事の生成を止めない（fail-open）。1件でも失敗・期限超過があれば、実行全体を「使えない」扱いにして全候補を選定に渡す。
 *   - 合格ゼロの日も、絞り込まず全候補を選定に渡す（API 障害とは別に数える）。
 *   - 全体の期限（既定45秒）を AbortController で持ち、期限・呼び出し側の中断で、実行中の fetch と再試行待ちを止める
 *     （既存の withTimeout は待つのをやめるだけで処理を止めない。残った fetch がプロセスの終了を遅らせ、8分の予算を食うため使わない）。
 *   - settled は決して reject しない（採点の失敗が選定・記事の生成に波及しない）。
 */

import { appendFileSync } from 'node:fs';

export const DEFAULT_DEADLINE_MS = 45_000;
const MAX_MESSAGE = 200; // 失敗の記録に残す原因のメッセージの最大長
const safeJson = (v) => {
  try {
    return JSON.stringify(v) ?? String(v);
  } catch {
    return String(v);
  }
};
const CONCURRENCY = { shadow: 4, on: 8 };

/** モードの解釈。shadow / on 以外（未設定・大文字・"true"・空白つきを含む）は off。 */
export function resolveGateMode(value) {
  return value === 'shadow' || value === 'on' ? value : 'off';
}

/**
 * 応答の検証。設定した質問ごとに、answers[key].noul が有限の数値で [0, 1] に収まるときだけ有効。
 * （HTTP 200 でも、安全フィルターなどで answers が空になることがあるため、理由を区別する）
 * @returns {{ok: true, values: Record<string, number>} | {ok: false, reason: string}}
 */
export function validateAnswers(answers, gate) {
  if (!answers || typeof answers !== 'object' || Object.keys(answers).length === 0) return { ok: false, reason: 'empty-answers' };
  const values = {};
  for (const key of Object.keys(gate.questions)) {
    const answer = answers[key];
    if (!answer || typeof answer !== 'object') return { ok: false, reason: 'missing-answer' };
    const v = answer.noul;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) return { ok: false, reason: 'invalid-value' };
    values[key] = v;
  }
  return { ok: true, values };
}

/** decide の失敗を、集計用の理由に分類する */
function failureReason(err, { timedOut }) {
  if (err?.kind === 'http') return `http-${err.status ?? 'unknown'}`;
  if (err?.kind === 'aborted') return timedOut ? 'deadline' : 'aborted';
  if (err?.kind === 'timeout') return 'timeout';
  if (err?.kind === 'network') return 'network';
  return 'error';
}

/**
 * ゲートを起動する。起動しない場合（off・gate の無い版・候補0件）は null（decide を1回も呼ばない）。
 * @returns {null | {settled: Promise<GateResult>, abort: () => void}}
 *
 * @typedef {object} GateResult
 * @property {boolean} usable   絞り込みに使えるか（失敗・期限超過・合格ゼロがなく、合格が1件以上）
 * @property {Set<string>|null} passedIds  usable のときだけ（合格した id）
 * @property {Array<{id: string, ok: boolean, local?: number, device?: number, pass?: boolean, reason?: string, ms: number}>} perCandidate
 * @property {object} stats
 */
export function startDecisionGate({
  mode,
  candidates,
  edition,
  format,
  decide,
  deadlineMs = DEFAULT_DEADLINE_MS,
  concurrency = CONCURRENCY[mode],
}) {
  const gate = edition?.gate;
  if ((mode !== 'shadow' && mode !== 'on') || !gate || !Array.isArray(candidates) || candidates.length === 0) return null;

  const controller = new AbortController();
  const startedAt = Date.now();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error('decision-gate deadline'));
  }, deadlineMs);
  // 期限のタイマーは参照のままにする（unref しない）。採点の promise がイベントループのハンドルを持たないとき（Node 22 では
  // AbortSignal.timeout のタイマーも参照されない）、プロセスが期限の前に終わってしまい、fail-open が働かないため。
  // 採点が終わる・中断されると clearTimeout されるので、期限を過ぎてまで残らない。

  const records = new Array(candidates.length).fill(null);
  const startedIdx = new Set();
  const startTimes = new Array(candidates.length).fill(null);
  let next = 0;

  // 中断（期限・呼び出し側）の時点で、完了済みの採点を確定する。以降に届く応答（中断の直後・decide が signal に応じず遅れて返る場合）は、
  // 集計に混ぜない（期限の後の応答を成功として数えると、timedOut なのに valid=targets となり、ゼロ件の警告も出なくなる）。
  // decide が自分の abort リスナーを登録する前に動くよう、ワーカーの起動より先に登録する。
  let snapshotAtAbort = null;
  controller.signal.addEventListener(
    'abort',
    () => {
      snapshotAtAbort = { records: records.slice(), startedIdx: new Set(startedIdx), timedOut };
    },
    { once: true },
  );

  const scoreOne = async (index) => {
    startedIdx.add(index);
    const c = candidates[index];
    const t0 = Date.now();
    startTimes[index] = t0;
    try {
      const input = `${gate.inputPreamble}\n\n${format([c])}`;
      const answers = await decide({ input, questions: gate.questions, signal: controller.signal });
      const checked = validateAnswers(answers, gate);
      if (!checked.ok) {
        // 受け取った応答の一部を残す（原因の調査用）
        records[index] = { id: c.id, ok: false, reason: checked.reason, message: `応答: ${safeJson(answers)}`.slice(0, MAX_MESSAGE), ms: Date.now() - t0 };
        return;
      }
      records[index] = { id: c.id, ok: true, local: checked.values.local, device: checked.values.device, pass: gate.pass(checked.values) === true, ms: Date.now() - t0 };
    } catch (err) {
      // 原因のメッセージを残す（HTTP の 400 と 403 の区別、トークン未設定などの設定ミスの原因が、reason だけでは分からないため）
      records[index] = { id: c.id, ok: false, reason: failureReason(err, { timedOut }), message: String(err?.message ?? err).slice(0, MAX_MESSAGE), ms: Date.now() - t0 };
    }
  };

  const worker = async () => {
    while (!controller.signal.aborted && next < candidates.length) {
      const index = next++;
      await scoreOne(index);
    }
  };

  // 期限・呼び出し側の中断では、decide が signal に応じず返らなくても settled を終わらせる（fetch は中断に応じるが、
  // 応じない呼び出しが残っても、選定と記事の生成を待たせない）。実行中だった候補は失敗として数える
  const abortedSignal = new Promise((resolve) => {
    if (controller.signal.aborted) resolve();
    else controller.signal.addEventListener('abort', () => resolve(), { once: true });
  });
  const workersDone = Promise.all(Array.from({ length: Math.min(concurrency, candidates.length) }, worker));

  const settled = (async () => {
    try {
      await Promise.race([workersDone, abortedSignal]);
    } catch (err) {
      // worker は例外を投げない設計だが、想定外でも settled を reject させない
      console.warn(`  ⚠ decision-gate: 想定外のエラー: ${err?.message ?? err}`);
    } finally {
      clearTimeout(timer);
    }
    // 中断された場合は、中断の時点の集計を使う。実行中だった候補は、期限超過（または中断）の失敗として数える。
    // 所要時間は、その候補自身の開始から数える（後の組で始まった候補が、実行全体の経過時間にならない）
    const snap = snapshotAtAbort ?? { records: records.slice(), startedIdx: new Set(startedIdx), timedOut };
    const snapshot = snap.records.slice();
    const reason = snap.timedOut ? 'deadline' : 'aborted';
    for (const index of snap.startedIdx) {
      if (!snapshot[index]) snapshot[index] = { id: candidates[index].id, ok: false, reason, ms: Date.now() - startTimes[index] };
    }
    workersDone.catch(() => {}); // 返らない・遅れて失敗する呼び出しの拒否を、未処理にしない
    return summarize({ candidates, records: snapshot, timedOut: snap.timedOut, elapsedMs: Date.now() - startedAt });
  })();

  return {
    settled,
    info: { deadlineMs, concurrency },
    abort: () => {
      clearTimeout(timer);
      controller.abort(new Error('decision-gate aborted by caller'));
    },
  };
}

function summarize({ candidates, records, timedOut, elapsedMs }) {
  // 未着手の候補（期限・中断で採点に入れなかった）も、候補ごとの記録に not-started として残す（どの候補に採点が無いかを監査できる）
  const perCandidate = candidates.map((c, i) => records[i] ?? { id: c.id, ok: false, reason: 'not-started', ms: 0 });
  const valid = perCandidate.filter((r) => r.ok);
  const failed = perCandidate.filter((r) => !r.ok && r.reason !== 'not-started');
  const notStarted = perCandidate.filter((r) => r.reason === 'not-started').length;
  const reasons = {};
  for (const r of failed) reasons[r.reason] = (reasons[r.reason] ?? 0) + 1;
  if (notStarted > 0) reasons['not-started'] = notStarted;

  const allScored = failed.length === 0 && notStarted === 0 && !timedOut;
  const passed = new Set(valid.filter((r) => r.pass).map((r) => r.id));
  const zeroPass = allScored && passed.size === 0;
  const usable = allScored && passed.size > 0;

  return {
    usable,
    passedIds: usable ? passed : null,
    perCandidate,
    stats: {
      targets: candidates.length,
      valid: valid.length,
      failed: failed.length,
      notStarted,
      reasons,
      timedOut,
      zeroPass,
      wouldFallBack: !usable, // 絞り込みに使えない採点だった（失敗・期限超過・合格ゼロ。on なら全候補を選定に渡す）
      elapsedMs,
    },
  };
}

/**
 * 観測用の出力を作る（副作用なし）。候補ごとの採点と、LLM が採用したかを並べ、ずれ（採用されたのに不合格）を出す。
 * 採点対象があるのに有効な採点が0件なら warning（ゲートが静かに無効になっていることに気づくため）。
 */
export function formatGateReport({ mode, editionKey, result, adoptedIds = [] }) {
  const adopted = new Set(adoptedIds);
  const perCandidate = result.perCandidate.map((r) => ({
    id: r.id,
    adopted: adopted.has(r.id),
    ok: r.ok,
    ...(r.ok ? { local: r.local, device: r.device, pass: r.pass } : { reason: r.reason, ...(r.message ? { message: r.message } : {}) }), // 生の値（しきい値の境界の監査のため、丸めない）
    ms: r.ms,
  }));
  const disagreements = {
    adoptedButRejected: perCandidate.filter((r) => r.adopted && r.ok && !r.pass).map((r) => r.id),
    adoptedButUnscored: perCandidate.filter((r) => r.adopted && !r.ok).map((r) => r.id),
  };
  // 実際に絞り込んだか（shadow は絞らない。on でも、採点が使えなければ全候補を選定に渡す）
  const allPassed = result.usable && result.passedIds.size === result.stats.targets;
  const filtered = mode === 'on' && result.usable && !allPassed;
  const payload = { mode, edition: editionKey, filtered, stats: result.stats, disagreements, perCandidate };
  const { stats } = result;
  const summary = [
    `### decision-gate（${editionKey}・${mode}）`,
    `- 対象 ${stats.targets} 件 / 有効な採点 ${stats.valid} 件 / 失敗 ${stats.failed} 件（${JSON.stringify(stats.reasons)}）/ 経過 ${stats.elapsedMs} ms`,
    `- 候補を絞り込んだか: ${
      filtered
        ? `はい（${result.passedIds.size}/${stats.targets}件に絞った）`
        : `いいえ（${mode === 'shadow' ? 'shadow は絞らない' : allPassed ? '全件が合格したため、絞り込みなし' : '採点が使えず、全候補を選定に渡した'}）`
    }`,
    `- 絞り込みに使える採点だったか: ${result.usable ? 'はい' : 'いいえ'}（合格ゼロ: ${stats.zeroPass ? 'はい' : 'いいえ'}・期限超過: ${stats.timedOut ? 'はい' : 'いいえ'}）`,
    `- LLM が採用したのにゲートが不合格: ${disagreements.adoptedButRejected.join(', ') || 'なし'}`,
  ].join('\n');
  // 警告: 有効な採点が0件（ゲートが機能していない）／一部の採点が失敗・期限超過・未着手（on にすると、毎回全候補を選定に渡す＝ゲートが効かない）。
  // 合格ゼロ・全件有効は、正常な結果なので警告しない。失敗の例（原因のメッセージ）を添える
  const firstFailure = result.perCandidate.find((r) => !r.ok && r.reason !== 'not-started');
  const sample = firstFailure ? `（例: ${firstFailure.reason}${firstFailure.message ? ` ${firstFailure.message}` : ''}）` : '';
  let warning = null;
  if (stats.targets > 0 && stats.valid === 0) {
    warning = `::warning::[decision-gate] 有効な採点が0件でした（対象${stats.targets}件、理由: ${JSON.stringify(stats.reasons)}）${sample}。ゲートが機能していない可能性があります`;
  } else if (stats.failed > 0 || stats.notStarted > 0 || stats.timedOut) {
    warning = `::warning::[decision-gate] 一部の採点が失敗または未着手でした（有効${stats.valid}/${stats.targets}件、理由: ${JSON.stringify(stats.reasons)}）${sample}。on にすると、この実行は全候補を選定に渡します（ゲートが効きません）`;
  }
  return { line: `[decision-gate] ${JSON.stringify(payload)}`, summary, warning };
}

function appendToStepSummary(text) {
  const path = process.env.GITHUB_STEP_SUMMARY;
  if (path) appendFileSync(path, text);
}

// --- 記録の回収（shadow は採点を待たずに選定を返す。記録は、実行の最後に回収する）---

const pendingReports = new Map(); // 登録した promise → その採点（中断用）

/**
 * 採点が終わったら記録を出す promise を登録する（決して reject しない）。curate-edge が、記事の書き出し後・終了前に flushGateReports で回収する。
 * @param {Promise<unknown>} promise
 * @param {{abort: () => void}} [gateRun] 回収が間に合わないときに中断する採点
 */
export function trackGateReport(promise, gateRun) {
  const tracked = promise.catch((err) => console.warn(`  ⚠ 採点ゲートの記録に失敗しました: ${err?.message ?? err}`)).finally(() => pendingReports.delete(tracked));
  pendingReports.set(tracked, gateRun ?? null);
  return tracked;
}

/**
 * 登録された記録が出るまで、**最大 maxWaitMs** だけ待つ。間に合わなければ採点を中断し（中断した採点の記録が出る）、それも待つ（中断は即座に反映される）。
 * 記事の書き出し後に呼ぶ。記録は観測のための補助なので、パイプライン全体の時間予算（8分）の残りを食って、公開を巻き込まないよう、待ちを短く切る
 * （通常は、実行が採点の期限（45秒）より長いので、採点はとうに終わっていて、待たない）。
 */
export async function flushGateReports({ maxWaitMs = 5000 } = {}) {
  const entries = [...pendingReports.entries()];
  if (entries.length === 0) return;
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve('timeout'), maxWaitMs);
  });
  const outcome = await Promise.race([Promise.all(entries.map(([tracked]) => tracked)), timeout]);
  clearTimeout(timer);
  if (outcome === 'timeout') {
    for (const [, gateRun] of entries) gateRun?.abort();
    await Promise.all(entries.map(([tracked]) => tracked));
  }
}

/**
 * 選定は成功したが、その後の記事の生成・書き出しが失敗して実行が終わる場合に、採点を中断し、記録を出さない旨を1行出す
 * （shadow の観測の日数が、失敗日の分だけ静かに欠けないように）。登録が無ければ何もしない。返り値は、中断した採点の数。
 */
export function discardGateReports(reason) {
  const entries = [...pendingReports.entries()];
  if (entries.length === 0) return 0;
  for (const [, gateRun] of entries) gateRun?.abort();
  pendingReports.clear();
  console.log(`[decision-gate] ${reason}ため、記録を出しません（採点は中断）。`);
  return entries.length;
}

/** 観測用の出力を書く。書き込みに失敗しても例外にしない（観測が記事の生成を止めない）。 */
export function emitGateReport(report, { log = console.log, appendSummary = appendToStepSummary } = {}) {
  log(report.line);
  if (report.warning) log(report.warning);
  try {
    appendSummary(`${report.summary}\n`);
  } catch {
    // Step Summary に書けなくても、ログには残っている
  }
}
