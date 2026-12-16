import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

for (const method of ['log', 'warn', 'error']) mock.method(console, method, () => {});

import {
  EDGE_HEADING,
  edgeCandidates,
  selectEdgeNews,
  evaluateNewsBody,
  evaluateProposal,
  renderProposalFacts,
  loadRecentEdgeHistory,
  buildEdgeSection,
  assembleWithEdgeGate,
} from '../lib/edge-section.mjs';
import { buildReferences, PROPOSAL_COMBOS } from '../lib/edge-topics.mjs';
import { checkCitations } from '../lib/citation-gate.mjs';

const item = (n, extra = {}) => ({
  id: `s-e${String(n).padStart(9, '0')}`,
  source: 'Edge',
  sourceType: 'edge',
  title: `エッジ${n}`,
  url: `https://edge.test/${n}`,
  publishedAt: '2099-03-10T00:00:00.000Z',
  summary: `エッジ${n}の概要`,
  ...extra,
});
const json = (obj) => async () => JSON.stringify(obj);

// --- edgeCandidates ---

test('edgeCandidates: edge と、キーワードに当たる本体候補を拾い、引用済み・参照・無関係なものは除く', () => {
  const items = [
    item(1),
    item(2, { sourceType: 'media', title: 'Ollama の新機能' }),
    item(3, { sourceType: 'media', title: '無関係な話' }),
    item(4),
    item(5, { sourceType: 'reference', title: 'Ollama 参照' }),
  ];
  const out = edgeCandidates(items, new Set([item(4).id]));
  assert.deepEqual(out.map((i) => i.id), [item(1).id, item(2).id]);
});

// --- selectEdgeNews ---

test('selectEdgeNews: 候補が無ければ LLM を呼ばず none', async () => {
  const generate = mock.fn(async () => '{}');
  const r = await selectEdgeNews({ candidates: [], generate });
  assert.equal(r.status, 'none');
  assert.equal(generate.mock.callCount(), 0);
});

test('selectEdgeNews: 採用あり→news（実在する id だけ、重複排除、上限4件）', async () => {
  const candidates = [1, 2, 3, 4, 5, 6].map((n) => item(n));
  const selected = [...candidates.map((c) => ({ id: c.id, reason: 'r' })), { id: candidates[0].id, reason: '重複' }, { id: 's-ffffffffff', reason: '実在しない' }];
  const r = await selectEdgeNews({ candidates, generate: json({ selected }) });
  assert.equal(r.status, 'news');
  assert.equal(r.ids.length, 4);
  assert.ok(!r.ids.includes('s-ffffffffff'));
});

test('selectEdgeNews: 候補があっても正常に0件を選んだ場合は none（提案モードへ進める）', async () => {
  const r = await selectEdgeNews({ candidates: [item(1)], generate: json({ selected: [] }) });
  assert.equal(r.status, 'none');
});

test('selectEdgeNews: 存在しない id しか無い・形式が壊れている・例外は failed（提案モードに流さない）', async () => {
  const candidates = [item(1)];
  assert.equal((await selectEdgeNews({ candidates, generate: json({ selected: [{ id: 's-ffffffffff', reason: 'x' }] }) })).status, 'failed');
  assert.equal((await selectEdgeNews({ candidates, generate: json({ nothing: 1 }) })).status, 'failed');
  assert.equal((await selectEdgeNews({ candidates, generate: async () => 'JSONではない' })).status, 'failed');
  assert.equal(
    (await selectEdgeNews({ candidates, generate: async () => { throw new Error('API 障害'); } })).status,
    'failed',
  );
});

// --- evaluateNewsBody ---

test('evaluateNewsBody: 閉じていないコードフェンス・脚注の定義行・生の HTML は不合格（後ろの脚注定義や公開ページを壊すため）', () => {
  const ids = new Set(['s-aaaaaaaaaa']);
  const ok = '導入です[^s-aaaaaaaaaa]。';
  assert.ok(evaluateNewsBody(`${ok}\n\n\`\`\`\n続きです[^s-aaaaaaaaaa]。`, ids).some((p) => p.includes('コードブロック')));
  assert.ok(evaluateNewsBody(`${ok}\n\n~~~\n続きです[^s-aaaaaaaaaa]。`, ids).some((p) => p.includes('コードブロック')));
  assert.ok(evaluateNewsBody(`${ok}\n\n[^s-aaaaaaaaaa]: 偽の定義`, ids).some((p) => p.includes('脚注の定義')));
  assert.ok(evaluateNewsBody('導入です<img src=x onerror=alert(1)>[^s-aaaaaaaaaa]。', ids).some((p) => p.includes('HTML')));
  assert.ok(evaluateNewsBody('導入です<script>alert(1)</script>[^s-aaaaaaaaaa]。', ids).some((p) => p.includes('HTML')));
  // エスケープされた脚注・インデントされた段落（コードブロック）は、脚注として数えられるのに文字のまま描画される
  assert.ok(evaluateNewsBody('導入です\\[^s-aaaaaaaaaa\\]。', ids).some((p) => p.includes('エスケープ')));
  assert.ok(evaluateNewsBody('導入です[^s-aaaaaaaaaa]。\n\n    インデントした段落です[^s-aaaaaaaaaa]。', ids).some((p) => p.includes('インデント')));
  assert.ok(evaluateNewsBody('導入です[^s-aaaaaaaaaa]。\n\n\t段落です[^s-aaaaaaaaaa]。', ids).some((p) => p.includes('インデント')));
  // Markdown のリンク・URL・参照式リンクの定義（javascript: を含む）は不合格
  assert.ok(evaluateNewsBody('[詳細](javascript:alert(1))です[^s-aaaaaaaaaa]。', ids).some((p) => p.includes('リンク')));
  assert.ok(evaluateNewsBody('[詳細](https://evil.example)です[^s-aaaaaaaaaa]。', ids).some((p) => p.includes('リンク')));
  assert.ok(evaluateNewsBody('https://evil.example を見てください[^s-aaaaaaaaaa]。', ids).some((p) => p.includes('リンク')));
  assert.ok(evaluateNewsBody(`${ok}\n\n[x]: javascript:alert(1)`, ids).some((p) => p.includes('リンク')));
  assert.ok(evaluateNewsBody('[詳細][1]です[^s-aaaaaaaaaa]。\n\n[1]: data:text/html,x', ids).some((p) => p.includes('リンク')));
  // 構文を正規表現で追わず、脚注以外の角括弧を禁止する: リスト内の定義・インデント・参照式・画像でも通らない
  assert.ok(evaluateNewsBody(`${ok}\n\n- [x]: javascript:alert(1)`, ids).some((p) => p.includes('リンク')));
  assert.ok(evaluateNewsBody(`${ok}\n\n  1. [x]: data:text/html,x`, ids).some((p) => p.includes('リンク')));
  assert.ok(evaluateNewsBody('![画像](x.png)です[^s-aaaaaaaaaa]。', ids).some((p) => p.includes('リンク')));
  assert.ok(evaluateNewsBody('[詳細][ref]です[^s-aaaaaaaaaa]。', ids).some((p) => p.includes('リンク')));
  assert.ok(evaluateNewsBody('www.evil.example を見てください[^s-aaaaaaaaaa]。', ids).some((p) => p.includes('リンク')));
  assert.ok(evaluateNewsBody('[詳細](javascript&colon;alert(1))です[^s-aaaaaaaaaa]。', ids).some((p) => p.includes('リンク')));
  // 通常の文（丸括弧・全角括弧・複数の脚注）は通る
  assert.deepEqual(evaluateNewsBody('新機能（ベータ版）を公開した (preview)[^s-aaaaaaaaaa][^s-aaaaaaaaaa]。', ids), []);
  // 単独行の <strong>（HTML ブロックになり、後続の脚注が文字のまま出る）は不合格。閉じた対だけ許可
  assert.ok(evaluateNewsBody('<strong>\n導入です[^s-aaaaaaaaaa]。', ids).some((p) => p.includes('HTML')));
  assert.ok(evaluateNewsBody('導入です<strong>[^s-aaaaaaaaaa]。', ids).some((p) => p.includes('HTML')));
  assert.ok(evaluateNewsBody('<strong>語</strong>と<strong>別の語</strong>の説明です[^s-aaaaaaaaaa]。', ids).length === 0);
  // 本文の後処理が付ける <strong> は許可する
  assert.deepEqual(evaluateNewsBody('<strong>語</strong>の説明です[^s-aaaaaaaaaa]。', ids), []);
});

test('evaluateNewsBody: 全文に脚注があれば問題なし。引用行・見出し行・脚注のない箇条書きは不合格', () => {
  const ids = new Set(['s-aaa']);
  assert.deepEqual(evaluateNewsBody('導入です[^s-aaa]。\n\n次の文です[^s-aaa]。', ids), []);
  assert.ok(evaluateNewsBody('> **AIからの提案（出典なし）**\n\n導入です[^s-aaa]。', ids).some((p) => p.includes('引用')));
  assert.ok(evaluateNewsBody('## 見出し\n\n導入です[^s-aaa]。', ids).some((p) => p.includes('見出し')));
  assert.ok(evaluateNewsBody('導入です[^s-aaa]。\n\n- 脚注のない項目', ids).length > 0);
});

// --- evaluateProposal ---

const goodIdea = () => ({
  title: '音声メモから記録の下書きを作る',
  summary: '申し送りの音声メモを、端末の中だけで文字にして、記録の下書きとして整える使い方です。',
  steps: ['架空の利用者の申し送りを、ダミーの文章で用意する', 'ダミーの音声を文字にする', '出てきた文章を人が読んで直す'],
  humanCheck: '固有名詞や数値の聞き間違いがないか、必ず職員が確認します。',
  privacyNote: '音声は端末内で処理し、外部へ送りません。利用者や家族の同意を得てから使います。',
});
const combo = (key) => PROPOSAL_COMBOS.find((c) => c.key === key);

test('evaluateProposal: 条件を満たす提案は問題なし', () => {
  assert.deepEqual(evaluateProposal(goodIdea(), combo('whisper-record')), []);
});

test('evaluateProposal: 数字・URL・脚注・端末名・中国語・架空の記載なしを、それぞれ不合格にする', () => {
  const c = combo('nano-record');
  const bad = (patch) => evaluateProposal({ ...goodIdea(), ...patch }, c);
  assert.ok(bad({ summary: '3台の端末で試す使い方です。' }).some((p) => p.includes('数字')));
  assert.ok(bad({ summary: '全角数字３台で試します。' }).some((p) => p.includes('数字')));
  assert.ok(bad({ summary: 'https://example.com を見る使い方です。' }).some((p) => p.includes('URL')));
  assert.ok(bad({ summary: '出典つきの説明です[^s-aaa]。' }).some((p) => p.includes('脚注')));
  assert.ok(bad({ title: 'Ollamaで下書きを作る' }).some((p) => p.includes('名前')));
  assert.ok(bad({ summary: 'Raspberry Pi で動かす使い方です。' }).some((p) => p.includes('名前')));
  assert.ok(bad({ summary: '这个功能可以帮助护理人员。' }).some((p) => p.includes('中国語')));
  assert.ok(
    bad({ steps: ['利用者の記録を用意する', '文字にする', '人が読んで直す'] }).some((p) => p.includes('架空')),
  );
});

test('evaluateProposal: steps の個数の境界（2個は不合格、3個・5個は合格、6個は不合格）と空文字', () => {
  const c = combo('nano-record');
  const steps = (n) => Array.from({ length: n }, (_, i) => (i === 0 ? 'ダミーの文章を用意する' : `手順${'ア'.repeat(i)}`));
  assert.notDeepEqual(evaluateProposal({ ...goodIdea(), steps: steps(2) }, c), []);
  assert.deepEqual(evaluateProposal({ ...goodIdea(), steps: steps(3) }, c), []);
  assert.deepEqual(evaluateProposal({ ...goodIdea(), steps: steps(5) }, c), []);
  assert.notDeepEqual(evaluateProposal({ ...goodIdea(), steps: steps(6) }, c), []);
  assert.notDeepEqual(evaluateProposal({ ...goodIdea(), steps: ['ダミー', '', 'ダミー'] }, c), []);
  assert.notDeepEqual(evaluateProposal({ ...goodIdea(), title: '  ' }, c), []);
  assert.notDeepEqual(evaluateProposal(null, c), []);
});

test('evaluateProposal: カメラ・マイクを使う案は privacyNote に「端末内」と「同意」の両方が必要', () => {
  const camera = { key: 'synthetic-camera', usesCamera: true, usesMic: false }; // 現在の組み合わせにカメラ案は無いため、条件だけを検証する
  const mic = combo('whisper-record');
  assert.equal(mic.usesMic, true);
  assert.deepEqual(evaluateProposal(goodIdea(), camera), []);
  assert.ok(evaluateProposal({ ...goodIdea(), privacyNote: '利用者や家族の同意を得て使います。' }, camera).some((p) => p.includes('端末内')));
  assert.ok(evaluateProposal({ ...goodIdea(), privacyNote: '映像は端末内だけで扱います。' }, camera).some((p) => p.includes('同意')));
  assert.ok(evaluateProposal({ ...goodIdea(), privacyNote: '個人情報は入力しません。' }, mic).some((p) => p.includes('端末内')), 'マイクを使う案にも要求する');
  // カメラ・マイクを使わない案では要求しない
  assert.deepEqual(evaluateProposal({ ...goodIdea(), privacyNote: '個人情報は入力しません。' }, combo('nano-record')), []);
});

test('evaluateProposal: 性能・可否の断定、主要サービス名、同意を不要とする記述を不合格にする', () => {
  const c = combo('nano-record');
  const bad = (patch) => evaluateProposal({ ...goodIdea(), ...patch }, c);
  assert.ok(bad({ summary: '食事量を自動で判定する使い方です。' }).some((p) => p.includes('断定')));
  assert.ok(bad({ summary: '転倒を検知できる使い方です。' }).some((p) => p.includes('断定')));
  assert.ok(bad({ summary: 'ChatGPTの代わりに使います。' }).some((p) => p.includes('名前')));
  assert.ok(bad({ privacyNote: '端末内で処理します。同意は不要です。' }).some((p) => p.includes('同意')));
  // iOS は単語として禁止するが、他の語の一部には反応しない
  assert.deepEqual(evaluateProposal({ ...goodIdea(), summary: 'radiosのような言葉を含む説明ですが、記録の下書きを整える使い方です。' }, c), []);
});

test('evaluateProposal: 手順の途中で実際の利用者・実データを使わせる指示や、同意を省く記述は、他に「架空」があっても不合格', () => {
  const c = combo('whisper-record');
  const withStep = (step) => ({ ...goodIdea(), steps: [...goodIdea().steps, step] });
  assert.ok(evaluateProposal(withStep('慣れたら実際の利用者の申し送りを録音する'), c).some((p) => p.includes('実際の利用者')));
  assert.ok(evaluateProposal(withStep('実データで精度を確かめる'), c).some((p) => p.includes('実データ')));
  assert.ok(evaluateProposal(withStep('本人の音声をそのまま使う'), c).some((p) => p.includes('本人の音声')));
  assert.ok(evaluateProposal({ ...goodIdea(), steps: ['ダミーの文章を用意する', '同意を得ずに録音する', '直す'] }, c).some((p) => p.includes('同意')));
  assert.ok(evaluateProposal({ ...goodIdea(), summary: '同意は不要で、すぐ使える使い方です。' }, c).some((p) => p.includes('同意')));
  // 「実際の利用者」は、人が確認する箇所などの注意書きには書いてよい（手順だけを検査する）
  assert.deepEqual(evaluateProposal({ ...goodIdea(), humanCheck: '実際の利用者の好みに合うかを、職員が確認します。' }, c), []);
});

test('edgeCandidates: 補足フィードにも載っていた本体の項目（edgeFeed）はキーワードに当たらなくても候補になり、補足側の概要を使う', () => {
  const main = item(1, { sourceType: 'hn', title: '一般的な見出し', summary: '得票 120', edgeFeed: true, edgeSummary: 'ローカルで動くモデルの詳しい概要' });
  const plain = item(2, { sourceType: 'hn', title: '一般的な見出し', summary: '得票 5' });
  const out = edgeCandidates([main, plain]);
  assert.deepEqual(out.map((i) => i.id), [main.id]);
  assert.equal(out[0].summary, 'ローカルで動くモデルの詳しい概要');
  assert.equal(main.summary, '得票 120', 'アーカイブの項目自体は書き換えない');
});

test('evaluateProposal: 直近と同じ題名は不合格', () => {
  const idea = goodIdea();
  assert.ok(evaluateProposal(idea, combo('whisper-record'), { recentTitles: [idea.title] }).some((p) => p.includes('直近')));
});

// --- renderProposalFacts ---

test('renderProposalFacts: 機械描画した事実の欄は、出典ゲート（既存のまま）を通る', () => {
  const refs = buildReferences();
  for (const c of PROPOSAL_COMBOS) {
    const facts = renderProposalFacts(c, refs);
    const markdown = `---\ntitle: x\n---\n## ${EDGE_HEADING}\n\n${facts.markdown}\n`;
    const result = checkCitations({ markdown, validIds: new Set(refs.map((r) => r.id)), exemptTableHeading: '今日のトピック' });
    assert.equal(result.ok, true, `${c.key}: ${JSON.stringify(result.uncited)}`);
    assert.equal(result.backingRate, 100);
  }
});

test('renderProposalFacts: カタログが揃っていなければ null（旧アーカイブで例外にしない）', () => {
  assert.equal(renderProposalFacts(combo('ollama-shift'), []), null);
});

// --- loadRecentEdgeHistory ---

test('loadRecentEdgeHistory: 直近14日（当日を除く）の edgeProposal の comboKey と題名を読む', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'edge-history-'));
  try {
    const post = (proposal) =>
      `---\ntitle: "t"\nedgeProposal: ${JSON.stringify(proposal)}\n---\n本文\n`;
    await writeFile(join(dir, '2099-03-09.md'), post({ comboKey: 'a', title: '昨日の提案' }));
    await writeFile(join(dir, '2099-02-24.md'), post({ comboKey: 'b', title: '窓の先頭（14日前）' }));
    await writeFile(join(dir, '2099-02-23.md'), post({ comboKey: 'c', title: '15日前' }));
    await writeFile(join(dir, '2099-03-10.md'), post({ comboKey: 'd', title: '当日' }));
    await writeFile(join(dir, '2099-03-08.md'), '---\ntitle: "提案なしの日"\n---\n本文\n');
    const h = await loadRecentEdgeHistory({ postsDir: dir, dateStr: '2099-03-10' });
    assert.deepEqual(h.comboKeys.sort(), ['a', 'b']);
    assert.deepEqual(h.titles.sort(), ['昨日の提案', '窓の先頭（14日前）'].sort());
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('loadRecentEdgeHistory: ディレクトリが無ければ空', async () => {
  const h = await loadRecentEdgeHistory({ postsDir: join(tmpdir(), 'no-such-edge-dir'), dateStr: '2099-03-10' });
  assert.deepEqual(h, { comboKeys: [], titles: [] });
});

// --- buildEdgeSection（3経路） ---

function scenario({ items = [], edgeStatus = 'ok', references = buildReferences() } = {}) {
  const itemsById = new Map(items.map((i) => [i.id, i]));
  return { archive: { edgeStatus, references, items }, itemsById };
}
const baseOpts = { usedIds: new Set(), mainTitles: ['本編の話'], dateStr: '2099-03-10', history: { comboKeys: [], titles: [] } };

/** プロンプトの種類で応答を振り分けるスタブ LLM */
function stubLlm({ select, news, proposal }) {
  return async ({ prompt }) => {
    if (prompt.includes('## ローカルAI・フィジカルAI候補一覧')) return JSON.stringify(select);
    if (prompt.includes('## 参照可能な一次情報')) {
      const ids = [...prompt.matchAll(/^(s-[0-9a-f]+) \[/gm)].map((m) => m[1]);
      return JSON.stringify({ bodyMarkdown: news ? news(ids) : '' });
    }
    return JSON.stringify(proposal);
  };
}

test('buildEdgeSection: ニュースモード（採用あり）。本文は全文に脚注があり、提案は付かない', async () => {
  const { archive, itemsById } = scenario({ items: [item(1), item(2)] });
  const generate = stubLlm({
    select: { selected: [{ id: item(1).id, reason: 'r' }] },
    news: (ids) => `導入です${ids.map((i) => `[^${i}]`).join('')}。\n\n詳細です${ids.map((i) => `[^${i}]`).join('')}。`,
  });
  const r = await buildEdgeSection({ ...baseOpts, archive, itemsById, generate });
  assert.equal(r.mode, 'news');
  assert.equal(r.proposal, null);
  assert.ok(r.markdown.startsWith(`## ${EDGE_HEADING}\n\n`));
  assert.deepEqual([...r.usedIds], [item(1).id]);
});

test('buildEdgeSection: 提案モード（候補はあるが採用ゼロ）。事実は脚注つき、アイデアは proposal に入り本文には入らない', async () => {
  const { archive, itemsById } = scenario({ items: [item(1)] });
  const generate = stubLlm({ select: { selected: [] }, proposal: goodIdea() });
  const r = await buildEdgeSection({ ...baseOpts, archive, itemsById, generate });
  assert.equal(r.mode, 'proposal');
  assert.ok(!r.markdown.includes(goodIdea().summary), 'アイデアの文は記事本文に入れない');
  assert.ok(r.markdown.includes('[^s-'));
  assert.equal(r.proposal.title, goodIdea().title);
  assert.ok(PROPOSAL_COMBOS.some((c) => c.key === r.proposal.comboKey));
  assert.ok(r.proposal.tools.length >= 1);
  const refIds = new Set(archive.references.map((x) => x.id));
  assert.ok([...r.usedIds].every((id) => refIds.has(id)));
});

test('buildEdgeSection: 提案モード（端末系の候補が1件も無い日）でも提案する', async () => {
  const { archive, itemsById } = scenario({ items: [] });
  const generate = stubLlm({ proposal: goodIdea() });
  const r = await buildEdgeSection({ ...baseOpts, archive, itemsById, generate });
  assert.equal(r.mode, 'proposal');
});

test('buildEdgeSection: 欄なし — 選定が failed のとき、提案モードに流さず null', async () => {
  const { archive, itemsById } = scenario({ items: [item(1)] });
  const generate = stubLlm({ select: { selected: [{ id: 's-ffffffffff', reason: 'x' }] }, proposal: goodIdea() });
  assert.equal(await buildEdgeSection({ ...baseOpts, archive, itemsById, generate }), null);
});

test('buildEdgeSection: 欄なし — edgeStatus が failed・references が無い旧アーカイブ・LLM の例外・提案が品質基準を満たさない', async () => {
  const generate = stubLlm({ select: { selected: [] }, proposal: goodIdea() });
  const failed = scenario({ items: [item(1)], edgeStatus: 'failed' });
  assert.equal(await buildEdgeSection({ ...baseOpts, ...failed, generate }), null);

  const legacy = scenario({ items: [item(1)] });
  delete legacy.archive.references;
  delete legacy.archive.edgeStatus;
  assert.equal(await buildEdgeSection({ ...baseOpts, ...legacy, generate }), null);

  const ok = scenario({ items: [item(1)] });
  const throwing = async () => {
    throw new Error('API 障害');
  };
  assert.equal(await buildEdgeSection({ ...baseOpts, ...ok, generate: throwing }), null);

  const alwaysBad = stubLlm({ select: { selected: [] }, proposal: { ...goodIdea(), summary: '3台で試す。' } });
  assert.equal(await buildEdgeSection({ ...baseOpts, ...ok, generate: alwaysBad }), null);
});

test('buildEdgeSection: 提案の組み合わせは直近の履歴を避ける', async () => {
  const { archive, itemsById } = scenario({ items: [] });
  const generate = stubLlm({ proposal: goodIdea() });
  const first = await buildEdgeSection({ ...baseOpts, archive, itemsById, generate });
  const second = await buildEdgeSection({
    ...baseOpts,
    archive,
    itemsById,
    generate,
    history: { comboKeys: [first.proposal.comboKey], titles: [] },
  });
  assert.notEqual(second.proposal.comboKey, first.proposal.comboKey);
});

// --- assembleWithEdgeGate（欄を足すと出典検証に通らないとき、欄を外して本体だけにする） ---

function gateFixture() {
  const validIds = new Set(['s-aaaaaaaaaa', 's-bbbbbbbbbb']);
  const edge = (markdown, usedIds) => ({ mode: 'news', title: 't', markdown, usedIds: new Set(usedIds), proposal: null });
  const assemble = (e) => {
    const used = new Set(['s-aaaaaaaaaa', ...(e?.usedIds ?? [])]);
    const markdown = ['---', 'title: x', ...(e ? ['edgeSection: {"mode":"news"}'] : []), '---', '', '## 今日のトピック', '', '| a |', '|---|', '| b |', '', '## 本体', '', '本体の文です[^s-aaaaaaaaaa]。', ...(e ? ['', e.markdown] : []), ''].join('\n');
    return { markdown, used, totalChars: markdown.length };
  };
  return { validIds, edge, assemble };
}

test('assembleWithEdgeGate: 欄が出典検証に通れば、欄つきの記事をそのまま返す', () => {
  const { validIds, edge, assemble } = gateFixture();
  const e = edge('## ローカルAI・フィジカルAI\n\n欄の文です[^s-bbbbbbbbbb]。', ['s-bbbbbbbbbb']);
  const r = assembleWithEdgeGate({ assemble, edge: e, validIds });
  assert.equal(r.edge, e);
  assert.ok(r.markdown.includes('ローカルAI・フィジカルAI'));
  assert.ok(r.used.has('s-bbbbbbbbbb'));
});

test('assembleWithEdgeGate: 欄に未解決の脚注があれば欄を外す（見出し・frontmatter・欄の id が全て消え、本体は残る）', () => {
  const { validIds, edge, assemble } = gateFixture();
  const e = edge('## ローカルAI・フィジカルAI\n\n欄の文です[^s-ghostghost]。', ['s-ghostghost']);
  const r = assembleWithEdgeGate({ assemble, edge: e, validIds });
  assert.equal(r.edge, null);
  assert.ok(!r.markdown.includes('ローカルAI・フィジカルAI'));
  assert.ok(!r.markdown.includes('edgeSection:'));
  assert.ok(!r.used.has('s-ghostghost'));
  assert.ok(r.markdown.includes('本体の文です'));
});

test('assembleWithEdgeGate: 欄に脚注のない文があっても欄を外す。欄なし（null）はそのまま通る', () => {
  const { validIds, edge, assemble } = gateFixture();
  const uncited = edge('## ローカルAI・フィジカルAI\n\n脚注のない文です。', []);
  const r = assembleWithEdgeGate({ assemble, edge: uncited, validIds });
  assert.equal(r.edge, null);
  assert.ok(!r.markdown.includes('脚注のない文'));
  const none = assembleWithEdgeGate({ assemble, edge: null, validIds });
  assert.equal(none.edge, null);
  assert.ok(none.markdown.includes('本体の文です'));
});

test('buildEdgeSection: 選定が news でも本文生成が品質基準を満たせなければ、提案モードに流さず null（欄なし）', async () => {
  const { archive, itemsById } = scenario({ items: [item(1)] });
  const generate = stubLlm({
    select: { selected: [{ id: item(1).id, reason: 'r' }] },
    news: () => '脚注のない文です。', // 3回とも不合格
    proposal: goodIdea(),
  });
  assert.equal(await buildEdgeSection({ ...baseOpts, archive, itemsById, generate }), null);
});

// --- 失敗の見え方（原因の区別・警告） ---

import { StageBExhaustedError } from '../lib/digest-curation.mjs';
import { TimeoutError } from '../lib/timeout.mjs';
import { isExpectedEdgeFailure, warnOmitted } from '../lib/edge-section.mjs';

test('isExpectedEdgeFailure: 時間超過と品質基準を満たせなかった場合だけ想定内。それ以外（TypeError 等）は想定外', () => {
  assert.equal(isExpectedEdgeFailure(new TimeoutError('t')), true);
  assert.equal(isExpectedEdgeFailure(new StageBExhaustedError('s')), true);
  assert.equal(isExpectedEdgeFailure(new TypeError('x is undefined')), false);
  assert.equal(isExpectedEdgeFailure(new Error('API 障害')), false);
});

test('buildEdgeSection: 想定外のエラーはスタックトレースを console.error に出して欄を省略する。想定内（品質基準）は出さない', async () => {
  const { archive, itemsById } = scenario({ items: [] });
  const errorCalls = () => console.error.mock.calls.length;

  const before = errorCalls();
  const throwing = async () => {
    throw new TypeError('想定外のバグ');
  };
  assert.equal(await buildEdgeSection({ ...baseOpts, archive, itemsById, generate: throwing }), null);
  assert.ok(errorCalls() > before, '想定外のエラーは console.error にスタックを出す');
  assert.match(String(console.error.mock.calls.at(-1).arguments[0]), /TypeError: 想定外のバグ/);

  const mid = errorCalls();
  const alwaysBad = stubLlm({ select: { selected: [] }, proposal: { ...goodIdea(), summary: '3台で試す。' } });
  assert.equal(await buildEdgeSection({ ...baseOpts, archive, itemsById, generate: alwaysBad }), null);
  assert.equal(errorCalls(), mid, '品質基準を満たせなかった（想定内）は console.error を使わない');
});

test('warnOmitted / 欄を省略する経路: GitHub Actions のアノテーション（::warning）を出す', async () => {
  const warnCalls = () => console.warn.mock.calls.map((c) => String(c.arguments[0]));
  const before = warnCalls().length;
  warnOmitted('テスト');
  assert.match(warnCalls().at(-1), /^::warning title=ローカルAI・フィジカルAI欄を省略::テスト$/);

  const { archive, itemsById } = scenario({ items: [item(1)] });
  const generate = stubLlm({ select: { selected: [{ id: 's-ffffffffff', reason: 'x' }] } });
  await buildEdgeSection({ ...baseOpts, archive, itemsById, generate });
  assert.ok(warnCalls().slice(before).some((m) => m.startsWith('::warning') && m.includes('選定に失敗')), '選定の失敗も理由つきで警告する');
});

test('loadRecentEdgeHistory: edgeProposal が壊れた記事は警告して履歴から外し、他の記事の履歴は読む', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'edge-history-bad-'));
  try {
    await writeFile(join(dir, '2099-03-09.md'), '---\ntitle: "t"\nedgeProposal: {壊れた json\n---\n本文\n');
    await writeFile(join(dir, '2099-03-08.md'), `---\ntitle: "t"\nedgeProposal: ${JSON.stringify({ comboKey: 'ok', title: '読める提案' })}\n---\n本文\n`);
    const before = console.warn.mock.calls.length;
    const h = await loadRecentEdgeHistory({ postsDir: dir, dateStr: '2099-03-10' });
    assert.deepEqual(h.comboKeys, ['ok']);
    assert.ok(console.warn.mock.calls.slice(before).some((c) => String(c.arguments[0]).includes('2099-03-09.md')));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
