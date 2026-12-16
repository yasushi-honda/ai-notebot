/**
 * 「ローカルAI・フィジカルAI」欄（AIトレンド版）の固定データ。
 *
 * - EDGE_REFERENCES: 端末・ランタイムの参照カタログ。各項目の `fact` は公式ページで確認した事実だけを書く。
 *   LLM には端末のスペックや対応可否を書かせず、記事にはこの文を脚注つきで機械的に描画する
 *   （セキュリティ版の固定用語辞書 lib/security-glossary.mjs と同じ考え方）。
 *   確認日（confirmedAt）は、各 fact を公式ページで読み直した日。更新するときは fact と同時に直すこと。
 * - PROPOSAL_COMBOS: ニュースが無い日の提案に使う「端末 × ランタイム × 介護福祉の場面」。日付から選ぶ。
 * - isEdgeItem: 本体の収集候補のうち、ローカルAI・フィジカルAIに関係しそうなものを拾う粗い判定。
 *
 * 初版は、公式ページで事実を確認できた4件だけにしている（網羅は求めない）。
 * Raspberry Pi の公式ページは curl を 403 で弾くため、2026-12-16 時点では確認できず含めていない。
 * Raspberry Pi は、whisper.cpp の公式 README が対応環境として挙げている事実の側で扱う。
 */

import { createHash } from 'node:crypto';

export const EDGE_CONFIRMED_AT = '2026-12-16';

/** @type {Array<{key: string, kind: 'device'|'runtime', label: string, title: string, url: string, fact: string}>} */
export const EDGE_REFERENCES = [
  {
    key: 'm5-cores3',
    kind: 'device',
    label: 'M5Stack CoreS3',
    title: 'M5Stack CoreS3 製品ドキュメント',
    url: 'https://docs.m5stack.com/en/core/CoreS3',
    fact:
      'ESP32-S3（デュアルコア・240MHz）を搭載し、16MBのFlashと8MBのPSRAM、2.0インチのタッチパネル、' +
      '前面の0.3メガピクセルのカメラ（GC0308）を備えた開発キットです',
  },
  {
    key: 'ollama',
    kind: 'runtime',
    label: 'Ollama',
    title: 'Ollama（GitHub）',
    url: 'https://github.com/ollama/ollama',
    fact: 'Gemma・Qwen・gpt-ossなどのモデルを手元の機器で動かすためのツールで、macOS・Windows・Linux向けのインストール手順が公開されています',
  },
  {
    key: 'whisper-cpp',
    kind: 'runtime',
    label: 'whisper.cpp',
    title: 'whisper.cpp（GitHub）',
    url: 'https://github.com/ggml-org/whisper.cpp',
    fact:
      'OpenAIの音声認識モデルWhisperをC/C++で実装したもので、対応環境にRaspberry Pi・iOS・Androidが挙げられており、' +
      'iPhone 13で完全オフラインのまま端末内で動かす例が紹介されています',
  },
  {
    key: 'android-gemini-nano',
    kind: 'runtime',
    label: 'Gemini Nano（Android）',
    title: 'Gemini Nano（Android Developers）',
    url: 'https://developer.android.com/ai/gemini-nano',
    fact: 'Androidのシステムサービス（AICore）上で動く端末内のモデルで、ネットワーク接続なしに、データをクラウドへ送らずに生成AIの機能を使えるとされています',
  },
];

/**
 * 参照カタログの id。脚注の形式 `s-<hex>` に合わせつつ、収集した出典（id は URL の sha1）とは衝突しない
 * 名前空間にする。カタログの URL（例: github.com/ollama/ollama）は GitHub Trending などで実際に収集される
 * ことがあり、URL から採番すると本体の出典と同じ id になって、脚注定義や週刊版の候補が取り違えられる。
 */
export function referenceId(key) {
  return 's-' + createHash('sha1').update(`edge-reference:${key}`).digest('hex').slice(0, 10);
}

/** 参照カタログを、アーカイブの `references` に保存する形にする。 */
export function buildReferences() {
  return EDGE_REFERENCES.map((r) => ({
    id: referenceId(r.key),
    key: r.key,
    kind: r.kind,
    label: r.label,
    source: '公式情報',
    title: r.title,
    url: r.url,
    confirmedAt: EDGE_CONFIRMED_AT,
    fact: r.fact,
  }));
}

/**
 * 提案の組み合わせ。deviceKey / runtimeKey は EDGE_REFERENCES の key。
 * usesCamera / usesMic は、利用者の映像・音声に触れる案かどうか（プライバシーの注意を必須にする）。
 * 実行できる組み合わせだけを並べる。AI の実行環境（ランタイム）が公式資料で確認できないものは入れない。
 * M5Stack CoreS3 は、カメラ付きの開発キットという事実しか確認できておらず、組み合わせられる AI の
 * 実行環境を公式資料で確認できていないため、カタログには残すが提案の組み合わせには入れていない
 * （入れると、AI の無いカメラ案か、読者が再現できない AI の手順になる）。
 * Raspberry Pi・Webカメラ・フィジカルAI（ロボット）も同じ理由で、公式資料で組み合わせを確認できてから足す。
 */
export const PROPOSAL_COMBOS = [
  { key: 'whisper-record', runtimeKey: 'whisper-cpp', deviceKey: null, scene: '申し送りや面談の音声メモを、端末内で文字に起こして記録の下書きにする', usesCamera: false, usesMic: true },
  { key: 'whisper-training', runtimeKey: 'whisper-cpp', deviceKey: null, scene: '職員研修の発言を、端末内で文字に起こして振り返り資料の下書きにする', usesCamera: false, usesMic: true },
  { key: 'nano-record', runtimeKey: 'android-gemini-nano', deviceKey: null, scene: 'スマートフォンの中だけで、介護記録の言い回しを整える', usesCamera: false, usesMic: false },
  { key: 'nano-family', runtimeKey: 'android-gemini-nano', deviceKey: null, scene: 'スマートフォンの中だけで、家族への連絡文の下書きを作る', usesCamera: false, usesMic: false },
  { key: 'ollama-care-plan', runtimeKey: 'ollama', deviceKey: null, scene: '事業所のパソコンの中だけで、ケアプランの文案の下書きを作る', usesCamera: false, usesMic: false },
  { key: 'ollama-shift', runtimeKey: 'ollama', deviceKey: null, scene: '事業所のパソコンの中だけで、シフト調整の連絡文や論点の整理をする', usesCamera: false, usesMic: false },
  { key: 'ollama-recreation', runtimeKey: 'ollama', deviceKey: null, scene: '事業所のパソコンの中だけで、レクリエーションの企画案を出す', usesCamera: false, usesMic: false },
];

/**
 * 日付から提案の組み合わせを選ぶ（毎日同じ案にならないよう循環させる）。
 * 直近に使った組み合わせ（recentKeys）は、他に選べる限り避ける。
 */
export function pickProposalCombo(dateStr, recentKeys = []) {
  const days = Math.floor(Date.parse(`${dateStr}T00:00:00Z`) / 86_400_000);
  const n = PROPOSAL_COMBOS.length;
  const start = ((days % n) + n) % n;
  const recent = new Set(recentKeys);
  for (let k = 0; k < n; k++) {
    const combo = PROPOSAL_COMBOS[(start + k) % n];
    if (!recent.has(combo.key)) return combo;
  }
  return PROPOSAL_COMBOS[start];
}

const EDGE_PATTERN = new RegExp(
  [
    'ローカルLLM',
    'ローカルAI',
    'オンデバイス',
    'on-?device',
    'edge ai',
    'エッジAI',
    'ollama',
    'llama\\.cpp',
    'raspberry pi',
    'jetson',
    'ロボット',
    'robot',
    'humanoid',
    'ヒューマノイド',
    'physical ai',
    'フィジカルAI',
    'embodied',
  ].join('|'),
  'i',
);

/** 本体の候補（またはフィード項目）が、ローカルAI・フィジカルAIに関係しそうか（粗い判定。最終判断は LLM が行う）。 */
export function isEdgeItem(item) {
  return EDGE_PATTERN.test(`${item.title ?? ''} ${item.summary ?? ''}`);
}

/** アーカイブの references を、脚注定義・検証に使う item の形にする。 */
export function referenceToItem(ref) {
  return {
    id: ref.id,
    source: ref.source,
    sourceType: 'reference',
    title: ref.title,
    url: ref.url,
    publishedAt: `${ref.confirmedAt}T00:00:00.000Z`,
    confirmedAt: ref.confirmedAt,
    summary: ref.fact,
  };
}
