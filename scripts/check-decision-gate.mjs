/**
 * Decision 2 ゲートの権限確認（.github/workflows/decision-gate-check.yml が、WIF のトークンで実行する）。
 * 公開・コミットはしない。固定の1件を実際に採点し、有効な2つのスコア（local・device）を受け取れたら成功、
 * 権限不足（403）・応答の形が不正などなら例外で失敗する。定時実行を待たずに、CI の認証と権限を確認するためのもの。
 *
 * 使い方: GEMINI_ACCESS_TOKEN=... node scripts/check-decision-gate.mjs
 */
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

import { decide } from './lib/vertex.mjs';
import { EDITIONS } from './lib/edge-editions.mjs';
import { formatEdgeCandidates } from './lib/edge-article.mjs';
import { validateAnswers } from './lib/decision-gate.mjs';

/** 確認用の固定の候補（ローカルAIが主題の記事の例） */
const SAMPLE = {
  id: 's-0000000000',
  title: 'RTX 4060 Ti 8GBで35B MoEを手元で動かし、Ollama の並列設定で速度を測った',
  source: 'check',
  sourceType: 'community',
  summary: '手元の GPU で量子化した MoE モデルを llama.cpp と Ollama で動かし、並列リクエスト数ごとのトークン毎秒を比べた記録。',
};

export async function runDecisionGateCheck({ edition = EDITIONS.edge, format = formatEdgeCandidates, decide: decideFn = decide, log = console.log } = {}) {
  const gate = edition.gate;
  if (!gate) throw new Error(`${edition.key} には gate が設定されていません`);
  const input = `${gate.inputPreamble}\n\n${format([SAMPLE])}`;
  const answers = await decideFn({ input, questions: gate.questions });
  const checked = validateAnswers(answers, gate);
  if (!checked.ok) throw new Error(`Decisions API の応答が無効です（${checked.reason}）: ${JSON.stringify(answers).slice(0, 300)}`);
  // 形式が正しいだけでは成功にしない。サンプルはローカルAIが主題の記事なので、合格するはず（API の挙動が変わって 0・0 を返す、などを検出）
  if (!gate.pass(checked.values)) {
    throw new Error(`サンプル（ローカルAIが主題）が合格しません: local=${checked.values.local} device=${checked.values.device}`);
  }
  log(`decision-gate-check: OK local=${checked.values.local} device=${checked.values.device}`);
  return checked.values;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  runDecisionGateCheck().catch((err) => {
    console.error(`::error::decision-gate-check: ${err?.message ?? err}`);
    process.exit(1);
  });
}
