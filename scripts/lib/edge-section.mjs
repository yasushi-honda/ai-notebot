/**
 * 「ローカルAI・フィジカルAI」欄（AIトレンド版の日次記事の末尾）の生成。
 *
 * 3つの結果がある（curate.mjs はどれでも本体の記事を公開する）:
 *   - ニュースモード: 端末系の候補から採用したニュースを、本体と同じ「全文に脚注」の規則で書く
 *   - 提案モード: 採用ニュースが正常に0件だった日に、端末×介護福祉の活用案を提案する
 *   - 欄なし（null）: 補足収集の失敗・旧アーカイブ・選定/生成の失敗。提案モードには流さない
 *
 * 提案モードの設計（出典ゲート citation-gate.mjs は一切変えない）:
 *   - 記事本文（Markdown）に入れるのは、参照カタログの事実を脚注つきで機械描画した文だけ
 *   - AI が書くアイデア（題名・概要・手順・人が確認する箇所・プライバシーの注意）は frontmatter の
 *     edgeProposal に構造化データとして持たせ、サイト側（rehype-edge-proposal.mjs）が
 *     「AIからの提案（出典なし・未検証）」の囲みとして描画する。本文には出典のない文が入らない
 *   - アイデアの自由文には、数字・URL・脚注・端末名やソフト名を書かせない（evaluateProposal）。
 *     端末・ソフトの名前と事実は、カタログから機械的に出す
 */

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { generateText } from './vertex.mjs';
import {
  CITATION_RULES,
  FAITHFULNESS_RULES,
  FORMAT_RULES,
  formatCandidateList,
  normalizeLiteralNewlines,
  normalizeBoldEmphasis,
  evaluateStageBCitations,
  findUncitedListItems,
  generateWithCitationRetry,
  StageBExhaustedError,
} from './digest-curation.mjs';
import { findSimplifiedChinese, findChineseOnlyTerms } from './style-guard.mjs';
import { parseFrontmatter } from './frontmatter.mjs';
import { checkCitations } from './citation-gate.mjs';
import { TimeoutError } from './timeout.mjs';
import { isEdgeItem, pickProposalCombo } from './edge-topics.mjs';

export const EDGE_HEADING = 'ローカルAI・フィジカルAI';

/**
 * 欄を省略したことを、ワークフローの画面で目に付く警告（GitHub Actions のアノテーション）として出す。
 * 欄は任意で本体の公開は止めないため終了コードは 0 のまま。ログを遡らなくても欠けた日と理由が分かるようにする。
 */
export function warnOmitted(reason) {
  console.warn(`::warning title=ローカルAI・フィジカルAI欄を省略::${reason}`);
}

/**
 * 想定内の失敗（時間超過・品質基準を満たせなかった）以外は、コードの不具合の可能性があるため
 * スタックトレースを出す。握って本体を公開する設計は保ち、原因が見える形にするだけ。
 */
export function isExpectedEdgeFailure(err) {
  return err instanceof TimeoutError || err instanceof StageBExhaustedError;
}
export const MAX_EDGE_NEWS = 4;
export const RECENT_PROPOSAL_DAYS = 14;

const FOOTNOTE_PATTERN = /\[\^(s-[0-9a-f]+)\]/g;

export function extractFootnoteIds(markdown) {
  return new Set([...markdown.matchAll(FOOTNOTE_PATTERN)].map((m) => m[1]));
}

/** 本体の記事で既に引用した出典を除き、端末系の候補（補足フィードの項目と、キーワードに当たる本体候補）を返す。 */
export function edgeCandidates(items, usedIds = new Set()) {
  return items
    .filter(
      (i) =>
        i.sourceType !== 'reference' &&
        !usedIds.has(i.id) &&
        (i.sourceType === 'edge' || i.edgeFeed === true || isEdgeItem(i)),
    )
    // 補足フィードにも載っていた本体の項目（edgeFeed）は、本体側の概要が薄いことがある（HN の得票数だけ等）。
    // 選定・本文生成には補足フィード側の概要を使う（アーカイブの項目自体は変えない）
    .map((i) => (i.edgeSummary ? { ...i, summary: i.edgeSummary } : i));
}

const SELECT_SCHEMA = {
  type: 'object',
  properties: {
    selected: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '採用する候補の id（候補一覧に実在するものだけ）' },
          reason: { type: 'string', description: '採用理由（1文）' },
        },
        required: ['id', 'reason'],
      },
    },
  },
  required: ['selected'],
};

/**
 * 端末系の候補から、欄に載せるニュースを0〜MAX_EDGE_NEWS件選ぶ。
 * 戻りの status: 'news'（1件以上）/ 'none'（候補が無い、または正常に0件を選んだ）/
 * 'failed'（応答が壊れている、存在しない id しか無い）。failed は提案モードに流さない。
 */
export async function selectEdgeNews({ candidates, mainTitles = [], generate = generateText }) {
  if (candidates.length === 0) return { status: 'none', ids: [] };

  const prompt = [
    'あなたはAI業界の動向を横断的に見る日本語テックブログの編集者です。',
    '以下は、ローカルAI（端末内での推論）とフィジカルAI（ロボットなど実世界で動くAI）の話題の候補です。',
    `読者に伝える価値のあるニュースを 0〜${MAX_EDGE_NEWS} 件選び、候補の id と採用理由を返してください。`,
    '',
    '## 採用条件（全て満たすものだけ）',
    '- ローカルAI または フィジカルAI が記事の主題である（端末名やロボットという語が出るだけでは採用しない）',
    '- 読者に伝えるべき新機能・変更・活用事例が、候補の概要から確認できる',
    '- 軽微なバージョン更新、AIが主題でない工作記事、告知だけの記事は採用しない',
    '- 本日の本編で扱った話題（下の一覧）と同じ発表の再掲は採用しない',
    '- 条件を満たす候補が無ければ、selected は空配列にする（無理に選ばない）',
    '',
    '## 本日の本編で扱った見出し',
    mainTitles.length > 0 ? mainTitles.map((t) => `- ${t}`).join('\n') : '- （なし）',
    '',
    '## ローカルAI・フィジカルAI候補一覧',
    formatCandidateList(candidates),
  ].join('\n');

  let parsed;
  try {
    parsed = JSON.parse(await generate({ prompt, responseSchema: SELECT_SCHEMA, temperature: 0.2 }));
  } catch (err) {
    console.warn(`  ⚠ ローカルAI欄: ニュースの選定に失敗しました: ${err.message}`);
    return { status: 'failed', ids: [] };
  }
  if (!Array.isArray(parsed?.selected)) {
    console.warn('  ⚠ ローカルAI欄: 選定の応答に selected（配列）がありませんでした');
    return { status: 'failed', ids: [] };
  }
  if (parsed.selected.length === 0) return { status: 'none', ids: [] };

  const valid = new Set(candidates.map((c) => c.id));
  const ids = [...new Set(parsed.selected.map((s) => s?.id).filter((id) => valid.has(id)))].slice(0, MAX_EDGE_NEWS);
  if (ids.length === 0) {
    console.warn('  ⚠ ローカルAI欄: 選定された id が全て候補に存在しませんでした');
    return { status: 'failed', ids: [] };
  }
  return { status: 'news', ids };
}

const NEWS_SCHEMA = {
  type: 'object',
  properties: {
    bodyMarkdown: {
      type: 'string',
      description:
        'この欄の本文（Markdown、400〜800字、2〜4個の短い段落。段落の間は本物の空行を1行）。' +
        '全ての文の文末に [^s-<id>] 形式の脚注を付け、与えられたid以外は使わない。見出し(#)・引用(>)は含めない。',
    },
  },
  required: ['bodyMarkdown'],
};

/** ニュースモードの本文の問題点（出典チェックに加え、提案ブロックを偽装できる引用行を禁止する）。 */
export function evaluateNewsBody(bodyMarkdown, validIds) {
  const problems = evaluateStageBCitations(bodyMarkdown, validIds);
  if (/^\s*>/m.test(bodyMarkdown)) problems.push('引用（> で始まる行）は使わないでください');
  // 欄は脚注定義の直前に置かれる。閉じていないコードフェンスや、モデルが書いた脚注定義があると、
  // 後ろに付く脚注定義（本体の出典を含む）が壊れる。本文には書かせない
  if (/^\s*(`{3,}|~{3,})/m.test(bodyMarkdown)) problems.push('コードブロック（``` や ~~~）は使わないでください');
  if (/^\s*\[\^[^\]]*\]:/m.test(bodyMarkdown)) problems.push('脚注の定義行（[^id]: …）は書かないでください。脚注の定義は自動で付きます');
  // 脚注の記号をバックスラッシュでエスケープしたり、段落を4文字以上インデントしてコードブロックにすると、検査（出典ゲートを
  // 含む）は脚注として数えるが、Astro は文字のまま描画する（読者に使えるリンクが出ないのに「検証済み」になる）
  if (/\\[\[\]]/.test(bodyMarkdown)) problems.push('角括弧のバックスラッシュによるエスケープは使わないでください');
  if (/^(?: {4,}|\t)\S/m.test(bodyMarkdown)) problems.push('行頭を4文字以上（またはタブで）インデントしないでください（コードブロックになり、脚注が文字のまま出る）');
  // 太字は本文の後処理で <strong>語</strong> に変換される（同一行内で閉じた対）。許可するのはその形だけで、
  // 単独の <strong> など、それ以外の HTML は書かせない（行頭の単独タグは HTML ブロックになり、
  // 以降の行が生の HTML として扱われて、脚注が文字のまま公開される）
  if (/<\/?[a-zA-Z!]/.test(bodyMarkdown.replace(/<strong>[^<>\n]+<\/strong>/g, ''))) {
    problems.push('HTML タグは使わないでください（太字は **語** で書く）');
  }
  // 出典のタイトル・概要は外部フィード由来の信頼できない文字列で、モデルがそれを写して本文にリンクを作りうる。
  // Astro は Markdown のリンクをそのまま出力する（javascript: も含む）。リンク・画像・参照式リンクの定義は
  // いずれも `[` と `]` を使うので、正規表現で構文を追いかけず許可リスト方式にする: 脚注 [^s-…] を除いた
  // 本文に `[` `]` を一切書かせない（リスト内の定義や入れ子でも成立しない）。URL の自動リンク
  // （http(s)・www）と javascript: / data: も書かせない。出典へのリンクは、自動で付く脚注定義だけに限る
  const withoutFootnoteRefs = bodyMarkdown.replace(/\[\^s-[0-9a-f]+\]/g, '');
  if (/[[\]]/.test(withoutFootnoteRefs) || /https?:|www\.|javascript:|data:/i.test(bodyMarkdown)) {
    problems.push('リンク・URL・角括弧は書かないでください（出典は脚注で示す。[語](URL)・https://・[ ] は使わない）');
  }
  if (/^\s*#/m.test(bodyMarkdown)) problems.push('見出し（# で始まる行）は含めないでください');
  const uncitedItems = findUncitedListItems(bodyMarkdown);
  if (uncitedItems.length > 0) {
    problems.push(`箇条書きの行末に脚注がありません: ${uncitedItems.map((l) => l.slice(0, 60)).join(' | ')}`);
  }
  return problems;
}

async function generateNewsBody({ ids, itemsById, generate }) {
  const items = ids.map((id) => itemsById.get(id)).filter(Boolean);
  const validIds = new Set(ids);
  const theme = { title: EDGE_HEADING };
  const buildPrompt = (extra) =>
    [
      'あなたはAI業界の動向を横断的に見る日本語テックブログの筆者です。',
      `見出し「${EDGE_HEADING}」（ローカルAI・フィジカルAIの新着）について、以下の一次情報だけを根拠に本文を書いてください。`,
      '',
      '## 執筆ルール',
      '- 400〜800字。Markdown本文のみ（見出し記号・引用記号は含めない）',
      '- 2〜4個の短い段落に分け、段落と段落の間は空行を1行入れる',
      ...CITATION_RULES,
      ...FAITHFULNESS_RULES,
      '- ノンエンジニアにも伝わる平易な日本語。専門用語は短く補足する',
      ...FORMAT_RULES,
      extra.length > 0 ? `\n## 重要な修正指示（前回の生成の問題点。必ず修正すること）\n${extra.map((n) => `- ${n}`).join('\n')}` : '',
      '',
      '## 参照可能な一次情報',
      formatCandidateList(items),
    ].join('\n');

  return generateWithCitationRetry({
    theme,
    buildPrompt,
    schema: NEWS_SCHEMA,
    generate,
    postprocess: (r) => ({ ...r, bodyMarkdown: normalizeBoldEmphasis(normalizeLiteralNewlines(r.bodyMarkdown)) }),
    evaluate: (r) => evaluateNewsBody(r.bodyMarkdown, validIds),
  });
}

// --- 提案モード ---

const PROPOSAL_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: '提案の題名（日本語、25字前後）' },
    summary: { type: 'string', description: 'どんな場面で何を助けるか（日本語、80〜160字）' },
    steps: {
      type: 'array',
      items: { type: 'string' },
      description: '架空のデータで安全に試せる手順（3〜5個。1個は1文）',
    },
    humanCheck: { type: 'string', description: '人が必ず確認する箇所（1〜2文）' },
    privacyNote: { type: 'string', description: 'プライバシー・同意についての注意（1〜2文）' },
  },
  required: ['title', 'summary', 'steps', 'humanCheck', 'privacyNote'],
};

/** 自由文に書かせない端末・ソフト・事業者の名前（名前と事実はカタログから機械的に出す）。 */
const FORBIDDEN_NAMES =
  /M5Stack|CoreS3|ESP32|Ollama|whisper|Raspberry|ラズベリー|Gemini|Android|アンドロイド|iPhone|\biOS\b|OpenAI|Llama|GPT|Jetson|Qwen|Gemma|ChatGPT|Claude|Copilot|Pixel|Alexa|Siri|Google|NVIDIA/i;

/** 性能・可否の断定になりやすい表現。提案は「試せるか確かめる」立場で書かせる */
const ASSERTIVE = /確実|絶対|間違いなく|自動で|自動的に|検知でき|判定でき|診断でき|認識でき|100%/;

/**
 * 提案（LLM の構造化出力）の問題点を返す純関数。空配列なら採用できる。
 * @param {object} idea title/summary/steps/humanCheck/privacyNote
 * @param {{usesCamera: boolean, usesMic: boolean}} combo
 * @param {{recentTitles?: string[]}} [opts]
 */
export function evaluateProposal(idea, combo, { recentTitles = [], extraForbiddenNames = null, skipRecentTitleCheck = false } = {}) {
  const problems = [];
  const isText = (v) => typeof v === 'string' && v.trim().length > 0;
  for (const key of ['title', 'summary', 'humanCheck', 'privacyNote']) {
    if (!isText(idea?.[key])) problems.push(`${key} が空です`);
  }
  const steps = Array.isArray(idea?.steps) ? idea.steps : [];
  if (steps.length < 3 || steps.length > 5 || !steps.every(isText)) {
    problems.push('steps は空でない文字列を3〜5個にしてください');
  }
  if (problems.length > 0) return problems;

  const text = [idea.title, idea.summary, ...steps, idea.humanCheck, idea.privacyNote].join('\n');
  if (/[0-9０-９]/.test(text)) problems.push('数字（算用数字・全角数字）を含めないでください。性能・価格・台数などの数値は書かない');
  if (/https?:\/\/|www\./i.test(text)) problems.push('URL を含めないでください');
  if (/\[\^/.test(text)) problems.push('脚注（[^…]）を含めないでください');
  const chinese = [...findSimplifiedChinese(text), ...findChineseOnlyTerms(text)];
  if (chinese.length > 0) problems.push(`中国語（${chinese.join('、')}）が混入しています`);
  const names = text.match(FORBIDDEN_NAMES) ?? (extraForbiddenNames ? text.match(extraForbiddenNames) : null);
  if (names) problems.push(`端末・ソフトの名前（${names[0]}）を書かないでください。「この端末」「このソフト」と呼ぶ`);
  const assertive = text.match(ASSERTIVE);
  if (assertive) problems.push(`性能・可否を断定する表現（${assertive[0]}）は使わないでください。「試して確かめる」立場で書く`);
  // 同意の矛盾は、画面に出る全ての項目で検査する（privacyNote だけでなく、手順や概要で同意を不要とする記述も）
  if (/同意(は|が)?(不要|いらない|必要ない)|同意(を|は)?(得ず|得ない|取らず)|同意なし/.test(text)) {
    problems.push('同意を不要とする・省く記述は書かないでください');
  }
  // 手順は「架空のデータで試す手順」として公開される。1か所でも架空と書けば通る、という抜け道を塞ぐため、
  // 実際の利用者・実データを使う指示を、手順の中で検査する
  const realData = steps.join('\n').match(
    /実際の(利用者|入居者|ご利用者|患者|家族|データ|記録|音声|映像)|本物の(利用者|データ|音声|記録)|実在の|実データ|本人の(音声|映像|情報|データ)|現場の(利用者|データ|音声)/,
  );
  if (realData) problems.push(`手順に実際の利用者・実データを使う指示（${realData[0]}）があります。手順は全て架空のデータで試す形にしてください`);
  if (!/架空|ダミー|仮のデータ/.test(steps.join('\n'))) {
    problems.push('手順は、実際の利用者の情報を使わず、架空のデータで試す形にし、「架空」または「ダミー」と明記してください');
  }
  if (combo.usesCamera || combo.usesMic) {
    if (!/端末内/.test(idea.privacyNote) || !/同意/.test(idea.privacyNote)) {
      problems.push('カメラ・マイクを使う案なので、privacyNote に「端末内」で完結させることと、本人・家族の「同意」を必ず書いてください');
    }
  }
  // フィジカルAI版: 映像・音声・ウェアラブル（生体・位置）を扱う案は、「端末内」と「同意」を必ず書く
  const kinds = Array.isArray(combo.privacyKinds) ? combo.privacyKinds : [];
  if (kinds.includes('cloud')) {
    // クラウドへの送信を許す構成: 端末内で完結しないので、「端末内」ではなく、クラウドに送られることと同意を書かせる
    if (!/クラウド/.test(idea.privacyNote) || !/同意/.test(idea.privacyNote)) {
      problems.push('データがクラウドに送られうる案なので、privacyNote に「クラウド」に送られることと、本人の「同意」を必ず書いてください');
    }
    if (/(クラウド|外部)[^。]{0,8}(送らず|送らない|送りません|送信しない|送信しません|送信せず)|端末内で(完結|処理)/.test(idea.privacyNote)) {
      problems.push('クラウドに送られうる構成なのに、privacyNote が「送らない」「端末内で完結」と書いています。送られうることを正直に書いてください');
    }
  } else if (kinds.length > 0 && (!/端末内/.test(idea.privacyNote) || !/同意/.test(idea.privacyNote))) {
    problems.push(`${kinds.join('・')}を扱う案なので、privacyNote に「端末内」で扱うことと、本人の「同意」を必ず書いてください`);
  }
  // データフローが「転送なし」の構成では、外部への送信を意味する語を、全ての項目で不採用にする。
  // 「外部へ送らない」のような否定は、注意書きとして必要なので許す（否定を除いたあとに残る語を見る）。
  // 端末内の語（ローカルサーバー、端末上の API）は、送信を意味しないので弾かない
  const noTransfer = combo.flow && combo.flow.transfer === 'none';
  const wearableLocal = kinds.includes('wearable') && !kinds.includes('cloud');
  if (noTransfer || wearableLocal) {
    const stripped = text.replace(/(暗号化された上で)?(提供元(が運用する|の))?クラウドを経由しうる/g, '').replace(
      /((?:(?:外部(?:の?(?:サービス|サーバー))?|クラウド|サーバー|インターネット)(?:や|・|、)?)+(?:へ|に|上に)?(?:は)?)?(送らない|送らず|送りません|送られない|送られません|送られず|送ることなく|送信しない|送信せず|送信しません|送信されない|送信されません|送信は行わない|送信は行いません|アップロードしない|アップロードせず|アップロードしません|送信はしない|送信はしません|保存も送信もしない|保存も送信もしません|保存や送信はしない|保存や送信はしません)/g,
      '',
    );
    // 転送なしの構成は送る系の語も不採用にする。時計→スマホだけの構成（wearable）は、クラウド系の語を不採用にする
    const pattern = noTransfer
      ? /送信|アップロード|クラウド|外部.{0,6}(サーバー|サービス)|外部(へ|に)(送|出)|インターネット(へ|に)(送|出)|(送る|送って|送れ)/
      : /送信|アップロード|クラウド|外部.{0,6}(サーバー|サービス)/;
    const sending = stripped.match(pattern);
    if (sending) problems.push(`データを外部へ送らない構成なのに、外部への送信を意味する語（${sending[0]}）があります。端末の中だけで完結する手順にしてください`);
  }
  // 決めた親機へだけ渡す構成（host）: 親機への転送の語は許すが、クラウド・外部サービスへ送る指示は不採用にする
  if (kinds.includes('host') && !kinds.includes('cloud')) {
    const hostText = text.replace(/(クラウド|外部(?:の?(?:サービス|サーバー))?)[^。\n]{0,8}(送らない|送らず|送りません|送られない|送られません|送信しない|送信せず|送信しません|アップロードしない|アップロードしません)/g, '');
    const cloudSend = hostText.match(/クラウド|外部.{0,6}(サーバー|サービス|サイト)|インターネット|アップロード|オンラインの|第三者|文字起こしサイト|Webサイト|ウェブサイト/);
    if (cloudSend) problems.push(`親機へだけ渡す構成なのに、クラウド・外部サービスを指す語（${cloudSend[0]}）があります。親機の中だけで完結する手順にしてください`);
  }
  if (!skipRecentTitleCheck && recentTitles.includes(idea.title.trim())) problems.push('直近の提案と同じ題名です。別の切り口にしてください');
  return problems;
}

/** 提案の前提となる事実を、カタログの文から脚注つきで機械描画する（LLM は関与しない）。 */
/** 組み合わせの部品の key。ローカルAI版は deviceKey / runtimeKey、フィジカルAI版は partKeys（複数）。 */
export function partKeysOf(combo) {
  return Array.isArray(combo.partKeys) ? combo.partKeys : [combo.deviceKey, combo.runtimeKey].filter(Boolean);
}

export function renderProposalFacts(combo, references) {
  const byKey = new Map(references.map((r) => [r.key, r]));
  const refs = partKeysOf(combo).map((k) => byKey.get(k));
  if (refs.some((r) => !r)) return null; // 旧アーカイブ等でカタログが揃っていない
  const lines = refs.map((r) => `- ${r.label}：${r.fact}[^${r.id}]。`);
  return { markdown: lines.join('\n'), usedIds: new Set(refs.map((r) => r.id)), labels: refs.map((r) => r.label) };
}

function buildProposalPrompt(combo, factRefs, extra) {
  return [
    'あなたは介護・福祉の現場に詳しい日本語テックブログの編集者です。',
    '次の「端末とAIの組み合わせ」と「場面」について、現場の職員が安全に試せる活用案を1つ提案してください。',
    '',
    '## 提案の条件',
    `- 場面: ${combo.scene}`,
    '- 端末・ソフトの名前（製品名・事業者名・モデル名）は一切書かない。「この端末」「このソフト」と呼ぶ',
    '- 数字・URL・脚注は書かない。性能・価格・対応可否の断定もしない（それらは別に、確認済みの事実として掲載される）。「〜できる」と言い切らず、試して確かめる立場で書く',
    '- 手順は、実際の利用者の情報を使わず、架空のデータ（ダミー）で試す形にし、手順の中に「架空」または「ダミー」と書く',
    '- AIの出力は下書きであり、人が必ず確認する前提で書く',
    // データの流れ（フィジカルAI版）。手順は、この範囲の中だけで組み立てる
    ...(combo.flow
      ? [
          `- データの流れ: 入力は「${combo.flow.input}」、処理する場所は「${combo.flow.processing}」、転送先は「${combo.flow.transfer === 'none' ? '無し（外部へ送らない）' : combo.flow.transfer}」。手順は、この範囲の中だけで組み立てる`,
        ]
      : []),
    // フィジカルAI版: 検査で不採用になりやすい点を、先に伝える（実データの測定で、プライバシーの注意書きの書き忘れと、断定語・送信の語が多かった）
    ...(combo.flow
      ? [
          ...((combo.privacyKinds ?? []).includes('cloud')
            ? ['- privacyNote には、データが「クラウド」に送られうることと、本人の「同意」を必ず書く']
            : (combo.privacyKinds ?? []).length > 0
              ? ['- privacyNote には、「端末内」で扱うことと、本人の「同意」を必ず書く']
              : []),
          '- 次の語は使わない: 自動で・自動的に・認識でき・検知でき・判定でき・診断でき・確実・絶対・100%。「〜を試して確かめる」「〜かを見る」と書く',
          '- 手順には「実際の利用者」「実データ」といった語を書かない（職員が作る架空の例だけを使う）',
          ...(combo.flow.transfer === 'none'
            ? ['- 外部への送信を意味する語（送信・アップロード・クラウド・外部サービス）は、手順・概要・確認事項に書かない。外部へ送らないことは、privacyNote に「外部へ送らない」とだけ書く']
            : []),
        ]
      : []),
    ...(combo.usesCamera || combo.usesMic
      ? ['- 利用者の映像や音声に触れる案なので、privacyNote に「端末内」で完結させること（外部に送らない）と、本人・家族の「同意」を必ず書く']
      : []),
    '- 本文は自然な日本語のみ。専門用語は短く補足する',
    extra.length > 0 ? `\n## 重要な修正指示（前回の生成の問題点。必ず修正すること）\n${extra.map((n) => `- ${n}`).join('\n')}` : '',
    '',
    '## 前提（参考。本文に写さない）',
    ...factRefs.map((r) => `- ${r.label}: ${r.fact}`),
  ].join('\n');
}

export async function generateProposal({ combo, references, recentTitles, generate, extraForbiddenNames = null }) {
  const facts = renderProposalFacts(combo, references);
  if (!facts) return null;
  const byKey = new Map(references.map((r) => [r.key, r]));
  const factRefs = partKeysOf(combo).map((k) => byKey.get(k));

  const idea = await generateWithCitationRetry({
    theme: { title: '提案' },
    buildPrompt: (extra) => buildProposalPrompt(combo, factRefs, extra),
    schema: PROPOSAL_SCHEMA,
    generate,
    temperature: 0.7,
    postprocess: (r) => r,
    evaluate: (r) => evaluateProposal(r, combo, { recentTitles, extraForbiddenNames }),
  });
  return { idea, facts };
}

/**
 * 直近 days 日の記事から、提案の履歴（組み合わせの key と題名）を読む。
 * edgeProposal は frontmatter に1行 JSON で入っているため、軽量パーサ parseFrontmatter で読める。
 */
export async function loadRecentEdgeHistory({ postsDir, dateStr, days = RECENT_PROPOSAL_DAYS, proposalKey = 'edgeProposal' }) {
  const comboKeys = [];
  const titles = [];
  let files;
  try {
    files = await readdir(postsDir);
  } catch (err) {
    // ディレクトリが無いのは想定内（初回等）。それ以外は、履歴が空になって提案の重複回避が効かなくなるため警告する
    if (err.code !== 'ENOENT') console.warn(`  ⚠ ローカルAI欄: 提案の履歴を読めません（重複回避が効きません）: ${err.message}`);
    return { comboKeys, titles };
  }
  const target = new Date(`${dateStr}T00:00:00Z`).getTime();
  for (const f of files.sort()) {
    const m = f.match(/^(\d{4}-\d{2}-\d{2})\.md$/);
    if (!m) continue;
    const t = new Date(`${m[1]}T00:00:00Z`).getTime();
    if (!(t < target && t >= target - days * 86_400_000)) continue;
    try {
      const { frontmatter } = parseFrontmatter(await readFile(join(postsDir, f), 'utf8'));
      const p = frontmatter[proposalKey];
      // frontmatter パーサは JSON が壊れていると例外ではなく文字列を返す。履歴から黙って落とさず警告する
      if (p !== undefined && (p === null || typeof p !== 'object')) {
        console.warn(`  ⚠ ローカルAI欄: ${f} の ${proposalKey} を読めません（履歴に使いません）`);
      }
      if (p && typeof p === 'object') {
        if (typeof p.comboKey === 'string') comboKeys.push(p.comboKey);
        if (typeof p.title === 'string') titles.push(p.title);
      }
    } catch (err) {
      console.warn(`  ⚠ ローカルAI欄: ${f} を読めません（履歴に使いません）: ${err.message}`);
    }
  }
  return { comboKeys, titles };
}

/**
 * 欄を作る。null は「欄なし」（本体の記事はそのまま公開する）。
 *
 * @param {object} opts
 * @param {object} opts.archive data/raw/<date>.json（references・edgeStatus を持つ）
 * @param {Map<string, object>} opts.itemsById 収集アーカイブの項目（参照カタログは含めない）
 * @param {Set<string>} opts.usedIds 本体の記事が既に引用した出典 id
 * @param {string[]} opts.mainTitles 本体のテーマ見出し
 * @param {string} opts.dateStr
 * @param {{comboKeys: string[], titles: string[]}} opts.history 直近の提案履歴
 * @returns {Promise<null | {mode: 'news'|'proposal', title: string, markdown: string, usedIds: Set<string>, proposal: object|null}>}
 */
export async function buildEdgeSection({ archive, itemsById, usedIds, mainTitles, dateStr, history, generate = generateText }) {
  if (archive.edgeStatus !== 'ok' || !Array.isArray(archive.references)) {
    console.log(`ローカルAI・フィジカルAI欄: 補足収集の状態が ${archive.edgeStatus ?? '（なし）'} のため欄を作りません`);
    if (archive.edgeStatus === 'failed') warnOmitted('補足収集が失敗していたため、欄を作りませんでした');
    return null;
  }

  const candidates = edgeCandidates([...itemsById.values()], usedIds);
  const candidateById = new Map(candidates.map((c) => [c.id, c]));
  const selection = await selectEdgeNews({ candidates, mainTitles, generate });
  if (selection.status === 'failed') {
    warnOmitted('ニュースの選定に失敗しました（提案モードには流しません）');
    return null;
  }

  try {
    if (selection.status === 'news') {
      const { bodyMarkdown } = await generateNewsBody({ ids: selection.ids, itemsById: candidateById, generate });
      console.log(`ローカルAI・フィジカルAI欄: ニュースモード（${selection.ids.length}件）`);
      return {
        mode: 'news',
        title: `採用ニュース${selection.ids.length}件`,
        markdown: `## ${EDGE_HEADING}\n\n${bodyMarkdown}`,
        usedIds: extractFootnoteIds(bodyMarkdown),
        proposal: null,
      };
    }

    const combo = pickProposalCombo(dateStr, history.comboKeys);
    const generated = await generateProposal({ combo, references: archive.references, recentTitles: history.titles, generate });
    if (!generated) {
      console.warn('  ⚠ ローカルAI欄: 参照カタログが揃っていないため提案を作りません');
      warnOmitted('参照カタログが揃っていないため、提案を作りませんでした');
      return null;
    }
    const { idea, facts } = generated;
    console.log(`ローカルAI・フィジカルAI欄: 提案モード（${combo.key}）`);
    return {
      mode: 'proposal',
      title: idea.title.trim(),
      markdown: `## ${EDGE_HEADING}\n\n${facts.markdown}`,
      usedIds: facts.usedIds,
      proposal: {
        comboKey: combo.key,
        tools: facts.labels,
        scene: combo.scene,
        title: idea.title.trim(),
        summary: idea.summary.trim(),
        steps: idea.steps.map((s) => s.trim()),
        humanCheck: idea.humanCheck.trim(),
        privacyNote: idea.privacyNote.trim(),
      },
    };
  } catch (err) {
    // 再生成を使い切った（StageBExhaustedError）場合も、API 障害等も、欄だけを省略して本体は公開する
    const kind = err instanceof StageBExhaustedError ? '品質基準を満たせませんでした' : err.message;
    if (!isExpectedEdgeFailure(err)) console.error(`  ✗ 想定外のエラー（コードの不具合の可能性）:\n${err.stack ?? err}`);
    console.warn(`  ⚠ ローカルAI・フィジカルAI欄を省略します: ${kind}`);
    warnOmitted(kind);
    return null;
  }
}

/**
 * 欄を足した記事全体を、公開前ゲート（validate-citations.mjs）と同じ検査にかける。欄が原因で不合格なら、
 * 欄を外して本体だけの記事にする（どの失敗でも本体は公開する）。
 *
 * @param {object} opts
 * @param {(edge: object|null) => {markdown: string, used: Set<string>, totalChars: number}} opts.assemble 記事の組み立て
 * @param {object|null} opts.edge buildEdgeSection の結果（null なら欄なし）
 * @param {Set<string>} opts.validIds 引用できる id（収集アーカイブの items と references）
 * @returns {{markdown: string, used: Set<string>, totalChars: number, edge: object|null}}
 */
export function assembleWithEdgeGate({ assemble, edge, validIds }) {
  const result = assemble(edge);
  if (!edge) return { ...result, edge: null };
  const check = checkCitations({ markdown: result.markdown, validIds, exemptTableHeading: '今日のトピック' });
  if (check.ok) return { ...result, edge };
  console.warn(
    `⚠ ローカルAI・フィジカルAI欄を足すと出典検証に通らないため、欄を省略します: ` +
      `unresolved=${check.unresolved.join(',') || 'なし'} malformed=${check.malformed.join(',') || 'なし'} uncited=${check.uncited.length}件`,
  );
  warnOmitted('欄を足すと出典検証に通らなかったため、欄を外しました');
  return { ...assemble(null), edge: null };
}
