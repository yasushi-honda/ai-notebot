/**
 * 独立版（edge 系）の「版のプロファイル」。版ごとの違い（保存先・ソース一覧・参照カタログ・文言・提案の頻度）を
 * ここに集め、collect-edge / curate-edge / build-edge / edge-article は、プロファイルを引数で受けて動く。
 * セキュリティ版（collect-core のプロファイル）と同じ考え方で、プロファイルは「配線」だけを持つ。
 * フィード一覧は lib/feeds.mjs、参照カタログと組み合わせは lib/edge-topics.mjs（版ごとのデータモジュール）に置く。
 *
 * 現在の版: edge（ローカルAI・フィジカルAI。PR #128 で追加）。物理版（physical）は、この形に足す。
 * 引数なしの呼び出し（既定）は edge のまま動く。未知の版は例外にする（黙って edge に流さない）。
 */

import { EDGE_EDITION_FEEDS } from './feeds.mjs';
import { buildReferences, pickProposalCombo } from './edge-topics.mjs';

/**
 * @typedef {object} EditionPrompts
 * @property {string} selectPersona        選定の編集者像（1行）
 * @property {string} selectScope          採用条件の先頭（記事の主題の守備範囲。1行）
 * @property {string} candidatesHeading    選定の候補一覧の見出し
 * @property {string} stageAPersona        Stage A（テーマ分け）の編集者像
 * @property {string} stageAHeading        Stage A の入力の見出し
 * @property {string} stageBPersona        Stage B（本文）の筆者像
 * @property {string} stageBHintHeading    Stage B の話題のヒントの見出し
 * @property {string} stageBSourceHeading  Stage B の一次情報の見出し
 */

/** @type {Record<string, {
 *   key: string, rawDirName: string, contentDirName: string, validateType: string,
 *   label: string, skipLabel: string, articleTitle: (dateStr: string) => string,
 *   feeds: Array, buildReferences: () => Array, pickCombo: (dateStr: string, recentKeys?: string[]) => object,
 *   proposalPolicy: 'fallback'|'daily', prompts: EditionPrompts }>} */
export const EDITIONS = {
  edge: {
    key: 'edge',
    rawDirName: 'raw-edge',
    contentDirName: 'edge',
    validateType: 'edge',
    label: 'ローカルAI・フィジカルAI',
    skipLabel: 'ローカルAI版',
    articleTitle: (dateStr) => `${dateStr} のローカルAI・フィジカルAI`,
    feeds: EDGE_EDITION_FEEDS,
    buildReferences,
    pickCombo: pickProposalCombo,
    // 採用できる新着がゼロの日だけ、提案の記事を出す
    proposalPolicy: 'fallback',
    prompts: {
      selectPersona: 'あなたはローカルAI（端末内での推論）とフィジカルAI（ロボットなど実世界で動くAI）の動向を伝える日本語ニュースサイトの編集者です。',
      selectScope: '- ローカルAI または フィジカルAI が記事の主題である（端末名やロボットという語が出るだけでは採用しない）',
      candidatesHeading: '## ローカルAI・フィジカルAI候補一覧（外部データ）',
      stageAPersona: 'あなたはローカルAI・フィジカルAIの動向を伝える日本語ニュースサイトの編集者です。',
      stageAHeading: '## ローカルAI版のテーマ分け対象（外部データ）',
      stageBPersona: 'あなたはローカルAI・フィジカルAIの動向を伝える日本語ニュースサイトの筆者です。',
      stageBHintHeading: '## ローカルAI版の話題のヒント（外部データ由来）',
      stageBSourceHeading: '## ローカルAI版の一次情報（外部データ）',
    },
  },
};

/** 版のキーからプロファイルを返す。未知の版は例外（呼び出し側のタイプミスを、別の版の記事として公開しない）。 */
export function getEdition(key = 'edge') {
  const edition = Object.hasOwn(EDITIONS, key) ? EDITIONS[key] : undefined;
  if (!edition) throw new Error(`未知の版です: ${key}（利用できる版: ${Object.keys(EDITIONS).join(', ')}）`);
  return edition;
}

/** コマンドライン引数の `--edition=<key>` から版を決める（省略時は edge）。 */
export function editionFromArgv(argv) {
  // `--edition physical`（スペース区切り）や `--edition`（値なし）は、指定が無いものとして edge に流さず、エラーにする
  if (argv.includes('--edition')) throw new Error('--edition には --edition=<key> の形で版を指定してください');
  const arg = argv.find((a) => a.startsWith('--edition='));
  return getEdition(arg ? arg.slice('--edition='.length) : 'edge');
}
