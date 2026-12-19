/**
 * selectEdgeEditionNews への Decision 2 ゲートの組み込みのテスト（lib/edge-article.mjs）。
 * 実 API は呼ばない。decide と generate（LLM 選定）は差し替える。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { selectEdgeEditionNews } from '../lib/edge-article.mjs';
import { EDITIONS } from '../lib/edge-editions.mjs';
import { DecideError } from '../lib/vertex.mjs';
import { flushGateReports } from '../lib/decision-gate.mjs';

const cand = (id) => ({ id, title: `title-${id}`, source: 'S', sourceType: 'community', summary: `summary-${id}` });
const answersOf = (local, device) => ({ local: { type: 'noul', noul: local }, device: { type: 'noul', noul: device } });
const idOf = (input) => input.match(/<source id="([^"]+)">/)[1];

/** a・b・c は合格、r は機器の制御（不合格） */
const table = { a: answersOf(0.9, 0.1), b: answersOf(0.8, 0.05), c: answersOf(0.7, 0.2), r: answersOf(0.68, 0.93) };
const gateDecide = async ({ input }) => table[idOf(input)] ?? answersOf(0.9, 0.1);

/** 候補の id が prompt に含まれるか */
const promptIds = (prompt, ids) => ids.filter((id) => prompt.includes(`<source id="${id}">`));

function makeGenerate(returnIds, prompts = []) {
  return async ({ prompt }) => {
    prompts.push(prompt);
    return JSON.stringify({ selected: returnIds.map((id) => ({ id, reason: 'r' })) });
  };
}
const reports = () => {
  const list = [];
  return { list, report: (r) => list.push(r) };
};
const CANDS = ['a', 'b', 'c', 'r'].map(cand);

test('off: ゲートを呼ばず（decide 0回）、全候補を選定に渡す（現行と同じ）', async () => {
  let calls = 0;
  const prompts = [];
  const res = await selectEdgeEditionNews({
    candidates: CANDS,
    generate: makeGenerate(['a'], prompts),
    decisionGate: { mode: 'off', decide: async () => { calls++; return answersOf(0.9, 0.1); } },
  });
  assert.equal(calls, 0);
  assert.deepEqual(promptIds(prompts[0], ['a', 'b', 'c', 'r']), ['a', 'b', 'c', 'r']);
  assert.deepEqual(res, { status: 'news', ids: ['a'] });
});

test('環境変数 DECISION_GATE_MODE が未設定なら off（既存のテスト・ローカル実行に通信を足さない）', async () => {
  const saved = process.env.DECISION_GATE_MODE;
  delete process.env.DECISION_GATE_MODE;
  try {
    let calls = 0;
    await selectEdgeEditionNews({ candidates: CANDS, generate: makeGenerate(['a']), decisionGate: { decide: async () => { calls++; return answersOf(0.9, 0.1); } } });
    assert.equal(calls, 0);
  } finally {
    if (saved !== undefined) process.env.DECISION_GATE_MODE = saved;
  }
});

test('shadow: 候補は絞らず（不合格の r も選定に渡す）、結果は off と同じ。判定は記録され、ずれ（採用されたのに不合格）が出る', async () => {
  const prompts = [];
  const { list, report } = reports();
  const res = await selectEdgeEditionNews({
    candidates: CANDS,
    generate: makeGenerate(['a', 'r'], prompts),
    decisionGate: { mode: 'shadow', decide: gateDecide, report },
  });
  assert.deepEqual(promptIds(prompts[0], ['a', 'b', 'c', 'r']), ['a', 'b', 'c', 'r'], 'shadow は絞らない');
  assert.deepEqual(res, { status: 'news', ids: ['a', 'r'] }, 'off と同じ結果');
  await flushGateReports();
  assert.equal(list.length, 1);
  assert.match(list[0].line, /^\[decision-gate\] /);
  assert.deepEqual(JSON.parse(list[0].line.replace('[decision-gate] ', '')).disagreements.adoptedButRejected, ['r']);
});

test('shadow: 採点が全件失敗（403）しても、選定の結果は変わらず、警告が出る', async () => {
  const { list, report } = reports();
  const res = await selectEdgeEditionNews({
    candidates: CANDS,
    generate: makeGenerate(['a']),
    decisionGate: { mode: 'shadow', decide: async () => { throw new DecideError('http', 'x', 403); }, report },
  });
  assert.deepEqual(res, { status: 'news', ids: ['a'] });
  await flushGateReports();
  assert.match(list[0].warning, /有効な採点が0件/);
});

test('shadow: 採点が遅くても、選定は採点を待たずに返る（記事の生成を待たせない）。記録は期限で出て、decide は中断される', async () => {
  let aborted = false;
  const { list, report } = reports();
  const t0 = Date.now();
  const res = await selectEdgeEditionNews({
    candidates: CANDS,
    generate: makeGenerate(['a']),
    decisionGate: {
      mode: 'shadow',
      deadlineMs: 300,
      decide: ({ signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => { aborted = true; reject(new DecideError('aborted', 'x')); })),
      report,
    },
  });
  assert.deepEqual(res, { status: 'news', ids: ['a'] });
  assert.ok(Date.now() - t0 < 150, `選定は採点の期限（300ms）を待たずに返る: ${Date.now() - t0}ms`);
  assert.equal(list.length, 0, 'この時点では記録は出ていない');
  await flushGateReports();
  assert.ok(Date.now() - t0 >= 250, '回収は期限まで待つ');
  assert.equal(aborted, true, '期限で decide は中断される');
  assert.equal(list.length, 1);
  assert.match(list[0].warning, /有効な採点が0件/);
});

test('shadow: 選定が失敗・例外で先に終わっても、採点は中断され、拒否された promise でプロセスが落ちない。選定の結果（failed）は従来どおり', async () => {
  const unhandled = [];
  const onUnhandled = (e) => unhandled.push(e);
  process.on('unhandledRejection', onUnhandled);
  try {
    let aborted = false;
    const { list, report } = reports();
    const res = await selectEdgeEditionNews({
      candidates: CANDS,
      generate: async () => { throw new Error('LLM down'); },
      decisionGate: {
        mode: 'shadow',
        deadlineMs: 5000,
        decide: ({ signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => { aborted = true; setTimeout(() => reject(new Error('late rejection')), 5); })),
        report,
      },
    });
    assert.deepEqual(res, { status: 'failed', ids: [] });
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(aborted, true, '採点は中断される');
    assert.deepEqual(unhandled, [], '拒否された promise を放置しない');
    assert.equal(list.length, 0, '選定が失敗した実行は記録を出さない（別に数える）');
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
});

test('shadow: 採点の例外が選定を failed にしない（decide が同期例外を投げても）', async () => {
  const res = await selectEdgeEditionNews({
    candidates: CANDS,
    generate: makeGenerate(['b']),
    decisionGate: { mode: 'shadow', decide: () => { throw new Error('sync boom'); }, report: () => {} },
  });
  assert.deepEqual(res, { status: 'news', ids: ['b'] });
});

test('on: 不合格（r）を選定から外す。プロンプトにも、返却 id の検証（valid）にも含めない', async () => {
  const prompts = [];
  const res = await selectEdgeEditionNews({
    candidates: CANDS,
    generate: makeGenerate(['r', 'b'], prompts), // LLM が除外済みの r を返しても、Stage A/B に渡らない
    decisionGate: { mode: 'on', decide: gateDecide, report: () => {} },
  });
  assert.deepEqual(promptIds(prompts[0], ['a', 'b', 'c', 'r']), ['a', 'b', 'c'], 'r はプロンプトに無い');
  assert.deepEqual(res, { status: 'news', ids: ['b'] }, '除外済みの id は valid に入らず落ちる');

  const onlyExcluded = await selectEdgeEditionNews({
    candidates: CANDS,
    generate: makeGenerate(['r']),
    decisionGate: { mode: 'on', decide: gateDecide, report: () => {} },
  });
  assert.equal(onlyExcluded.status, 'failed', '返された id が全て候補に無ければ failed（従来の挙動）');
});

test('on: 採点が失敗（403・期限超過・一部失敗）したら、絞り込まず全候補を渡す（fail-open）', async () => {
  for (const decide of [
    async () => { throw new DecideError('http', 'x', 403); },
    async ({ input }) => { if (idOf(input) === 'c') throw new DecideError('http', 'x', 500); return table[idOf(input)]; },
    ({ signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new DecideError('aborted', 'x')))),
  ]) {
    const prompts = [];
    const res = await selectEdgeEditionNews({
      candidates: CANDS,
      generate: makeGenerate(['r'], prompts),
      decisionGate: { mode: 'on', decide, deadlineMs: 50, report: () => {} },
    });
    assert.deepEqual(promptIds(prompts[0], ['a', 'b', 'c', 'r']), ['a', 'b', 'c', 'r']);
    assert.deepEqual(res, { status: 'news', ids: ['r'] }, '絞り込まないので r も有効');
  }
});

test('on: 合格ゼロの日は、絞り込まず全候補を渡す（除外が効かない日。API 障害とは別に数える）', async () => {
  const prompts = [];
  const { list, report } = reports();
  const res = await selectEdgeEditionNews({
    candidates: [cand('r')],
    generate: makeGenerate(['r'], prompts),
    decisionGate: { mode: 'on', decide: gateDecide, report },
  });
  assert.deepEqual(promptIds(prompts[0], ['r']), ['r']);
  assert.deepEqual(res, { status: 'news', ids: ['r'] });
  await flushGateReports();
  const stats = JSON.parse(list[0].line.replace('[decision-gate] ', '')).stats;
  assert.equal(stats.zeroPass, true);
  assert.equal(stats.failed, 0);
});

test('on: 一部が合格し、絞り込み後の選定が0件（none）なら、none を返す（呼び出し側は提案に進む。これは仕様）', async () => {
  const res = await selectEdgeEditionNews({
    candidates: CANDS,
    generate: makeGenerate([]),
    decisionGate: { mode: 'on', decide: gateDecide, report: () => {} },
  });
  assert.deepEqual(res, { status: 'none', ids: [] });
});

test('候補が0件なら、どのモードでも採点を始めない（decide 0回）。gate の無い版（physical）は shadow/on でも decide 0回', async () => {
  let calls = 0;
  const decide = async () => { calls++; return answersOf(0.9, 0.1); };
  for (const mode of ['shadow', 'on']) {
    assert.deepEqual(await selectEdgeEditionNews({ candidates: [], generate: makeGenerate([]), decisionGate: { mode, decide } }), { status: 'none', ids: [] });
    await selectEdgeEditionNews({ candidates: CANDS, edition: EDITIONS.physical, generate: makeGenerate(['a']), decisionGate: { mode, decide, report: () => {} } });
  }
  assert.equal(calls, 0);
});

// --- 起動の観測（無効な設定・0件・選定の失敗）---

const withEnv = async (vars, fn) => {
  const saved = {};
  for (const k of Object.keys(vars)) { saved[k] = process.env[k]; if (vars[k] === undefined) delete process.env[k]; else process.env[k] = vars[k]; }
  try { return await fn(); } finally { for (const k of Object.keys(vars)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } }
};

test('起動の観測: 無効な DECISION_GATE_MODE・DECISION_GATE_DEADLINE_MS は警告する（typo で静かに off にならない）。有効なら起動行（モード・件数・期限・並列）を出す', async () => {
  const lines = [];
  const log = (m) => lines.push(m);
  await withEnv({ DECISION_GATE_MODE: 'Shadow', DECISION_GATE_DEADLINE_MS: undefined }, () => selectEdgeEditionNews({ candidates: CANDS, generate: makeGenerate(['a']), decisionGate: { log } }));
  assert.ok(lines.some((l) => /^::warning::\[decision-gate\] DECISION_GATE_MODE="Shadow" は無効な値です/.test(l)), lines.join('|'));

  lines.length = 0;
  await withEnv({ DECISION_GATE_MODE: 'shadow', DECISION_GATE_DEADLINE_MS: 'abc' }, async () => {
    await selectEdgeEditionNews({ candidates: CANDS, generate: makeGenerate(['a']), decisionGate: { log, decide: gateDecide, report: () => {} } });
    await flushGateReports();
  });
  assert.ok(lines.some((l) => /DECISION_GATE_DEADLINE_MS="abc" は無効な値です/.test(l)));
  assert.ok(lines.some((l) => /^\[decision-gate\] 起動: mode=shadow 対象4件 期限45000ms 並列4/.test(l)), lines.join('|'));

  lines.length = 0; // 未設定・off では何も言わない
  await withEnv({ DECISION_GATE_MODE: undefined }, () => selectEdgeEditionNews({ candidates: CANDS, generate: makeGenerate(['a']), decisionGate: { log } }));
  assert.deepEqual(lines, []);
});

test('起動の観測: 候補が0件の日は「採点しない」と1行出す（モードが off でなければ）。選定が失敗した実行は「記録を出しません」と出す', async () => {
  const lines = [];
  const log = (m) => lines.push(m);
  await selectEdgeEditionNews({ candidates: [], generate: makeGenerate([]), decisionGate: { mode: 'shadow', log } });
  assert.ok(lines.some((l) => /^\[decision-gate\] 候補が0件のため、採点しません/.test(l)));
  lines.length = 0;
  await selectEdgeEditionNews({ candidates: [], generate: makeGenerate([]), decisionGate: { mode: 'off', log } });
  assert.deepEqual(lines, []);

  lines.length = 0;
  const res = await selectEdgeEditionNews({
    candidates: CANDS,
    generate: async () => { throw new Error('LLM down'); },
    decisionGate: { mode: 'shadow', decide: gateDecide, log, report: () => {} },
  });
  assert.equal(res.status, 'failed');
  assert.ok(lines.some((l) => /^\[decision-gate\] 選定が失敗したため、記録を出しません/.test(l)));
});

// --- pr-test-analyzer の指摘 ---

test('shadow: 選定が none（採用ゼロ）の日も、採点は中断されず、記録が出る（採用されなかった理由をゲートで説明できるかを見るため）', async () => {
  const { list, report } = reports();
  const res = await selectEdgeEditionNews({ candidates: CANDS, generate: makeGenerate([]), decisionGate: { mode: 'shadow', decide: gateDecide, report } });
  assert.deepEqual(res, { status: 'none', ids: [] });
  await flushGateReports();
  assert.equal(list.length, 1);
  const json = JSON.parse(list[0].line.replace('[decision-gate] ', ''));
  assert.equal(json.stats.valid, 4, '採点は最後まで完了している');
  assert.ok(json.perCandidate.every((c) => c.adopted === false));
});

test('DECISION_GATE_DEADLINE_MS: 環境変数の期限が、選定経由でも効く（ミリ秒。秒ではない）。0・abc・空は既定（45000）に戻る', async () => {
  await withEnv({ DECISION_GATE_DEADLINE_MS: '60', DECISION_GATE_MODE: undefined }, async () => {
    const { list, report } = reports();
    const t0 = Date.now();
    await selectEdgeEditionNews({
      candidates: CANDS,
      generate: makeGenerate(['a']),
      decisionGate: { mode: 'shadow', report, log: () => {}, decide: ({ signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new DecideError('aborted', 'x')))) },
    });
    await flushGateReports();
    const elapsed = Date.now() - t0;
    assert.equal(JSON.parse(list[0].line.replace('[decision-gate] ', '')).stats.timedOut, true);
    assert.ok(elapsed >= 50 && elapsed < 2000, `期限 60ms で打ち切る: ${elapsed}ms`);
  });
  for (const bad of ['0', 'abc', '', '-5']) {
    const lines = [];
    await withEnv({ DECISION_GATE_DEADLINE_MS: bad, DECISION_GATE_MODE: undefined }, async () => {
      await selectEdgeEditionNews({ candidates: CANDS, generate: makeGenerate(['a']), decisionGate: { mode: 'shadow', decide: gateDecide, report: () => {}, log: (m) => lines.push(m) } });
      await flushGateReports();
    });
    assert.ok(lines.some((l) => /起動: mode=shadow 対象4件 期限45000ms/.test(l)), `値 "${bad}" は既定の期限: ${lines.join('|')}`);
  }
});
