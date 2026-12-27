/**
 * 特性テスト用の fetch スタブ（`node --import <このファイル>` で preload する）。
 * collect.mjs / curate.mjs 等を実ネットワーク・実 Vertex AI なしで end-to-end 実行し、
 * 共通化リファクタの前後で出力（アーカイブ JSON・記事 Markdown・LLM へ送ったプロンプト）が
 * 完全に同一であることを固定するために使う。応答は入力から決定的に作る。
 *
 * - RSS: scripts/lib/feeds.mjs の各フィード URL に、決定的な RSS 2.0 を返す（STUB_RSS_DATE を基準日に使う）。
 *   それ以外の URL（HN・arXiv・GitHub 等）は 404 を返し、API 収集器の失敗経路を通す。
 * - Vertex AI: プロンプトの内容から Stage A / Stage B の応答を作る。
 *     Stage B は「見出し『…』」のテーマ名で振る舞いを変える。
 *       テーマ名に「再生成」を含む: 初回は脚注のない文を返し（再生成ループを通す）、修正指示付きの2回目で正常に返す
 *       テーマ名に「除外」を含む: 常に脚注のない文を返す（再生成を使い切ってテーマが除外される）
 * - ローカルAI・フィジカルAI欄（AI 版）: 候補一覧つきの選定プロンプトと「## 提案の条件」の提案プロンプトに応答する。
 *     STUB_EDGE=news（既定: 先頭2件を採用）/ none（0件→提案モード）/ failed（存在しない id だけ）/
 *     hang（選定の応答を返さず、タイマーでプロセスを生かし続ける＝時間超過の経路）
 * - 独立版（ローカルAI・フィジカルAI）: STUB_EDGE_EDITION=1 のときだけ、EDGE_EDITION_FEEDS の URL にも決定的な RSS を返す
 *   （AI版の旧補足収集が同じ URL を使うため、既定では返さず AI版の golden を変えない）。
 *   Stage A（テーマ分け）・Stage B（本文）の応答: STUB_EDGE_TITLE=evil（見出しに悪意のある記法）/ STUB_EDGE_B=bad（本文が常に不合格）/ cite_first（先頭の出典だけを引用）
 * - STUB_LOG に、Vertex AI へ送ったリクエスト（prompt と temperature）を JSON Lines で追記する。
 */
import { appendFileSync } from 'node:fs';
import { RSS_FEEDS, SECURITY_FEEDS_FOR_STUB, EDGE_EDITION_FEEDS_FOR_STUB, PHYSICAL_FEEDS_FOR_STUB } from './stub-feeds.mjs';

const realFetch = globalThis.fetch;

function rssXml(feedIndex) {
  const base = new Date(`${process.env.STUB_RSS_DATE}T00:00:00Z`).getTime();
  const items = [];
  for (let i = 0; i < 10; i++) {
    const date = new Date(base + (12 - i) * 3600 * 1000).toUTCString(); // 基準日 12:00Z から1時間ずつ古く
    // 重複排除の経路: フィード0と1の i=0 は同じ URL
    const url = i === 0 && feedIndex <= 1 ? 'https://example.test/shared' : `https://example.test/f${feedIndex}/i${i}`;
    items.push(`<item><title>feed${feedIndex} item${i}</title><link>${url}</link><pubDate>${date}</pubDate><description>feed${feedIndex} ${feedIndex >= 100 ? '脆弱性に関する' : ''}要約${i}</description></item>`);
  }
  // 鮮度フィルタの経路: 古すぎる項目
  items.push(`<item><title>feed${feedIndex} old</title><link>https://example.test/f${feedIndex}/old</link><pubDate>Mon, 01 Jan 2096 00:00:00 GMT</pubDate><description>古い</description></item>`);
  return `<?xml version="1.0"?><rss version="2.0"><channel>${items.join('')}</channel></rss>`;
}

function jsonResponse(obj) {
  return { ok: true, status: 200, json: async () => obj, text: async () => JSON.stringify(obj) };
}

function stageAResponse(prompt) {
  const ids = [...prompt.matchAll(/^(s-[0-9a-f]+) \[/gm)].map((m) => m[1]);
  const titles = prompt.includes('セキュリティ')
    ? ['テーマ甲', 'テーマ乙不正', 'テーマ丙']
    : ['テーマ甲', 'テーマ乙再生成', 'テーマ丙', 'テーマ丁除外'];
  return {
    themes: titles.map((title, k) => ({
      title,
      angle: `${title}の観点`,
      sourceIds: [...ids.slice(k * 2, k * 2 + 3), 's-ffffffffff'], // 実在しない id も混ぜ、絞り込みの経路を通す
    })),
  };
}

/**
 * セキュリティ版の Stage B（actions / terms 付き）。プロンプトの <source> タグから出典 id とタイトルを読み、
 * 実在する語（タイトルに含まれる「脆弱性」）を用語として返す。テーマ名で振る舞いを変える:
 *   「不正」を含む: 存在しない id を引用する対策と、出典に無い用語を混ぜる（検証で除外される経路）
 */
function securityStageBResponse(prompt) {
  const title = prompt.match(/見出し「(.+?)」/)?.[1] ?? '';
  const ids = [...prompt.matchAll(/<source id="(s-[0-9a-f]+)">/g)].map((m) => m[1]);
  const cite = ids.map((id) => `[^${id}]`).join('');
  const body = `${title}では脆弱性が報告されています${cite}。\n\n影響を受ける可能性があります${cite}。`;
  const actions = [{ who: '該当製品の利用者', what: '最新版へ更新してください', condition: '旧版を使っている場合', sourceIds: [ids[0]] }];
  const terms = [{ term: '脆弱性', reading: 'ぜいじゃくせい', definition: 'システムの弱点のこと', sourceIds: [ids[0]] }];
  if (title.includes('不正')) {
    actions.push({ who: '管理者', what: '設定を見直してください', condition: '', sourceIds: ['s-ffffffffff'] });
    terms.push({ term: '出典に無い語', reading: 'しゅってんにないご', definition: '作り話', sourceIds: [ids[0]] });
  }
  // 要点の見出し1文。「不正」のテーマは存在しない id を引用させ、ポイントから除外される経路を通す
  const headline = title.includes('不正')
    ? { headline: `${title}の要点`, headlineSourceIds: ['s-ffffffffff'] }
    : { headline: `${title}で脆弱性が報告された`, headlineSourceIds: [ids[0]] };
  return { bodyMarkdown: body, ...headline, actions, terms };
}

/** ローカルAI・フィジカルAI欄の選定。STUB_EDGE で採用の有無を切り替える */
function edgeIds(prompt) {
  // 通常の候補一覧（`s-xxx [出典] 題名`）と、隔離形式（`<source id="s-xxx">`）の両方から id を読む
  return [...prompt.matchAll(/^(s-[0-9a-f]+) \[|<source id="(s-[0-9a-f]+)">/gm)].map((m) => m[1] ?? m[2]);
}

/** 独立版の Stage A（テーマ分け）。STUB_EDGE_TITLE=evil で、見出しに悪意のある記法を返す */
function edgeStageAResponse(prompt) {
  const ids = edgeIds(prompt);
  const evil = process.env.STUB_EDGE_TITLE === 'evil';
  return {
    themes: [
      { title: evil ? '[注意](javascript:alert(1))\n## 偽の見出し' : 'テーマ甲', angle: 'テーマ甲の観点', sourceIds: ids.slice(0, 2) },
      { title: 'テーマ乙', angle: 'テーマ乙の観点', sourceIds: [...ids.slice(2, 4), 's-ffffffffff'] },
    ],
  };
}

/** 独立版の Stage B（本文）。STUB_EDGE_B=bad なら、常に脚注のない文を返す */
function edgeStageBResponse(prompt) {
  const ids = edgeIds(prompt);
  const cite = ids.map((id) => `[^${id}]`).join('');
  if (process.env.STUB_EDGE_B === 'bad') return { bodyMarkdown: '脚注のない文です。' };
  // cite_first: 与えられた出典のうち、先頭の1件だけを引用する（Stage A が割り当てた出典の数と、実際の引用数がずれる）
  if (process.env.STUB_EDGE_B === 'cite_first') return { bodyMarkdown: `導入です[^${ids[0]}]。\n\n次の文です[^${ids[0]}]。` };
  return { bodyMarkdown: `導入です${cite}。\n\n**重要語**について説明します${cite}。` };
}

function edgeSelectResponse(prompt) {
  const ids = edgeIds(prompt);
  const mode = process.env.STUB_EDGE ?? 'news';
  if (mode === 'none') return { selected: [] };
  if (mode === 'failed') return { selected: [{ id: 's-ffffffffff', reason: '実在しない' }] };
  return { selected: ids.slice(0, 2).map((id) => ({ id, reason: '採用' })) };
}

function edgeProposalResponse() {
  if (process.env.STUB_PROPOSAL === 'bad') {
    return { title: '映像を解析する', summary: '撮影した映像を外部のクラウドへ送信して3回解析する使い方です。', steps: ['架空の映像を用意する', '映像をクラウドへ送信する', '結果を人が読む'], humanCheck: '必ず職員が確認します。', privacyNote: '端末内で扱い、利用者の同意を得てから使います。' };
  }
  return {
    title: '音声メモから記録の下書きを作る',
    summary: '申し送りの音声メモを、端末の中だけで文字にして、記録の下書きとして整える使い方です。',
    steps: ['架空の利用者の申し送りを、ダミーの文章で用意する', 'ダミーの音声を文字にする', '出てきた文章を人が読んで直す'],
    humanCheck: '固有名詞や数値の聞き間違いがないか、必ず職員が確認します。',
    privacyNote: '音声は端末内で処理し、クラウドへ送りません。利用者や家族の同意を得てから使います。', // どの組み合わせ（端末内・クラウドを許す構成）でも採用される内容
  };
}

/** 週刊まとめ（STUB_WEEKLY=1）: 4テーマすべてが通る応答。日次版の応答（テーマを1つ必ず落とす）は変えない */
function weeklyStageAResponse(prompt) {
  const ids = [...prompt.matchAll(/^(s-[0-9a-f]+) \[/gm)].map((m) => m[1]);
  return { themes: ['週の甲', '週の乙', '週の丙', '週の丁'].map((title, i) => ({ title, angle: `${title}の観点`, sourceIds: [ids[i % ids.length]] })) };
}

function stageBResponse(prompt) {
  const title = prompt.match(/見出し「(.+?)」/)?.[1] ?? '';
  const ids = [...prompt.matchAll(/^(s-[0-9a-f]+) \[/gm)].map((m) => m[1]);
  const cite = ids.map((id) => `[^${id}]`).join('');
  const retryNote = prompt.includes('重要な修正指示');
  const good = `${title}の導入です${cite}。\n\n**重要語**について説明します${cite}。\n\n- 項目の説明です${cite}。`;
  const bad = `${title}の導入です${cite}。\n\n脚注のない文です。`;
  if (title.includes('除外')) return { bodyMarkdown: bad };
  if (title.includes('再生成') && !retryNote) return { bodyMarkdown: bad };
  return { bodyMarkdown: good };
}

/**
 * Decisions API（採点ゲート。POST .../decisions）の応答。STUB_DECISIONS で切り替える:
 *   pass（既定: 全候補が local=0.9・device=0.1 で合格）/ reject（local=0.1・device=0.9 で全件不合格）/
 *   403（HTTP 403）/ hang（返さず、タイマーでプロセスを生かし続ける＝期限・強制終了の経路）
 * 呼び出しは STUB_DECISION_LOG に JSON Lines で追記する（generateContent の STUB_LOG とは別）。
 */
async function decisionsResponse(init) {
  const body = JSON.parse(init.body);
  if (process.env.STUB_DECISION_LOG) appendFileSync(process.env.STUB_DECISION_LOG, JSON.stringify({ model: body.model, questions: Object.keys(body.questions) }) + '\n');
  const mode = process.env.STUB_DECISIONS ?? 'pass';
  if (mode === 'hang') {
    setInterval(() => {}, 1000);
    return new Promise(() => {});
  }
  if (mode === '403') return { ok: false, status: 403, text: async () => 'PERMISSION_DENIED', json: async () => ({}) };
  const [local, device] = mode === 'reject' ? [0.1, 0.9] : [0.9, 0.1];
  return jsonResponse({ answers: { local: { type: 'noul', noul: local, confidence: 0.9 }, device: { type: 'noul', noul: device, confidence: 0.9 } }, usage: { total_output_tokens: 0 } });
}

globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes('aiplatform.googleapis.com') && u.endsWith('/decisions')) return decisionsResponse(init);
  if (u.includes('aiplatform.googleapis.com')) {
    const body = JSON.parse(init.body);
    const prompt = body.contents[0].parts[0].text;
    if (process.env.STUB_LOG) {
      appendFileSync(process.env.STUB_LOG, JSON.stringify({ prompt, temperature: body.generationConfig.temperature }) + '\n');
    }
    // STUB_PROPOSAL: bad = 構成案を、どの組み合わせでも常に不採用になる内容（数字と外部送信の語）で返す／hang = 返さない（時間超過の再現）
    if (process.env.STUB_PROPOSAL === 'hang' && prompt.includes('## 提案の条件')) {
      setInterval(() => {}, 1000);
      return new Promise(() => {});
    }
    if (process.env.STUB_EDGE === 'hang' && (prompt.includes('## ローカルAI・フィジカルAI候補一覧') || prompt.includes('## ローカルAI候補一覧') || prompt.includes('## フィジカルAI候補一覧'))) {
      setInterval(() => {}, 1000); // 打ち切られた処理が Node プロセスを生かし続ける状況を再現する
      return new Promise(() => {});
    }
    const payload = prompt.includes('## すぐできる対策（actions）のルール')
      ? securityStageBResponse(prompt)
      : prompt.includes('## ローカルAI版のテーマ分け対象') || prompt.includes('## フィジカルAI版のテーマ分け対象')
        ? edgeStageAResponse(prompt)
      : prompt.includes('## ローカルAI版の一次情報') || prompt.includes('## フィジカルAI版の一次情報')
        ? edgeStageBResponse(prompt)
      : prompt.includes('## ローカルAI・フィジカルAI候補一覧') || prompt.includes('## ローカルAI候補一覧') || prompt.includes('## フィジカルAI候補一覧')
        ? edgeSelectResponse(prompt)
        : prompt.includes('## 提案の条件')
          ? edgeProposalResponse()
          : prompt.includes('## 参照可能な一次情報')
            ? stageBResponse(prompt)
            : process.env.STUB_WEEKLY === '1'
              ? weeklyStageAResponse(prompt)
              : stageAResponse(prompt);
    return jsonResponse({ candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }] });
  }
  const feedIndex = RSS_FEEDS.findIndex((f) => f.urls.includes(u));
  if (feedIndex >= 0 && process.env.STUB_RSS_DATE) {
    const xml = rssXml(feedIndex);
    return { ok: true, status: 200, text: async () => xml };
  }
  const edition = process.env.STUB_EDGE_EDITION === '1' ? EDGE_EDITION_FEEDS_FOR_STUB.findIndex((f) => f.urls.includes(u)) : -1;
  if (edition >= 0 && process.env.STUB_RSS_DATE) {
    const xml = rssXml(200 + edition);
    return { ok: true, status: 200, text: async () => xml };
  }
  const physical = process.env.STUB_PHYSICAL_EDITION === '1' ? PHYSICAL_FEEDS_FOR_STUB.findIndex((f) => f.urls.includes(u)) : -1;
  if (physical >= 0 && process.env.STUB_RSS_DATE) {
    const xml = rssXml(300 + physical);
    return { ok: true, status: 200, text: async () => xml };
  }
  const extra = SECURITY_FEEDS_FOR_STUB.findIndex((f) => f.urls.includes(u));
  if (extra >= 0 && process.env.STUB_RSS_DATE) {
    const xml = rssXml(100 + extra);
    return { ok: true, status: 200, text: async () => xml };
  }
  return { ok: false, status: 404, text: async () => '', json: async () => ({}) };
};

export { realFetch };
