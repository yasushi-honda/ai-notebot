/**
 * Vertex AI REST クライアント（テキスト生成・画像生成）。
 * kaifukuhonpo-syllabus/scripts/fetch-news.mjs のパターン（依存パッケージなし・
 * location==='global' 時のホスト切替・role 必須・responseSchema 構造化出力）を踏襲。
 *
 * 認証: GEMINI_ACCESS_TOKEN 環境変数に OAuth アクセストークンを渡す
 *   (CI は WIF、ローカルは `gcloud auth print-access-token` で取得。API キーは使わない)
 */

const DEFAULT_TEXT_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_IMAGE_MODEL = 'gemini-3.1-flash-lite-image'; // Nano Banana 2 Lite。locations/global のみ対応
const DEFAULT_LOCATION = 'global';
const MAX_RETRY = 3;
const INITIAL_DELAY_MS = 10000;

function endpoint(project, location, model) {
  const host = location === 'global' ? 'aiplatform.googleapis.com' : `${location}-aiplatform.googleapis.com`;
  return `https://${host}/v1/projects/${project}/locations/${location}/publishers/google/models/${model}:generateContent`;
}

function requireToken() {
  const token = process.env.GEMINI_ACCESS_TOKEN;
  if (!token) {
    throw new Error(
      'GEMINI_ACCESS_TOKEN が未設定です。`gcloud auth print-access-token --account=hy.unimail.11@gmail.com` の出力を渡してください。',
    );
  }
  return token;
}

function requireProject() {
  const project = process.env.GCP_PROJECT || 'ai-notebot-yh';
  return project;
}

async function callGenerateContent(url, token, body) {
  let delay = INITIAL_DELAY_MS;
  let lastErr;
  for (let attempt = 1; attempt <= MAX_RETRY; attempt++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(60000),
      body: JSON.stringify(body),
    });
    if (res.ok) return res.json();

    const text = await res.text();
    if (res.status === 429 || res.status === 503) {
      lastErr = new Error(`Vertex AI エラー: HTTP ${res.status} ${text.slice(0, 300)}`);
      if (attempt < MAX_RETRY) {
        await new Promise((r) => setTimeout(r, delay));
        delay *= 2;
        continue;
      }
    } else {
      throw new Error(`Vertex AI エラー: HTTP ${res.status} ${text.slice(0, 300)}`);
    }
  }
  throw lastErr;
}

/**
 * テキスト生成。responseSchema を渡すと構造化 JSON 出力を強制できる。
 * @param {object} opts
 * @param {string} opts.prompt
 * @param {object} [opts.responseSchema]
 * @param {number} [opts.temperature]
 * @param {string} [opts.model]
 * @returns {Promise<string>} 生成テキスト（responseSchema 指定時は JSON 文字列）
 */
export async function generateText({ prompt, responseSchema, temperature = 0.3, model }) {
  const token = requireToken();
  const project = requireProject();
  const usedModel = model || process.env.GEMINI_MODEL || DEFAULT_TEXT_MODEL;
  const url = endpoint(project, DEFAULT_LOCATION, usedModel);

  const generationConfig = { temperature };
  if (responseSchema) {
    generationConfig.responseMimeType = 'application/json';
    generationConfig.responseSchema = responseSchema;
  }

  const data = await callGenerateContent(url, token, {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig,
  });

  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text).filter(Boolean).join('');
  if (!text) throw new Error(`Vertex AI の応答形式が想定外です: ${JSON.stringify(data).slice(0, 300)}`);
  return text;
}

/**
 * Google 検索によるグラウンディング付きテキスト生成（介護版記事の出典収集専用）。
 * responseSchema による構造化出力とは併用できない（Vertex AI公式ドキュメントで確認済み:
 * "Search Grounding can't be used with JSON/YAML/XML mode"）ため、responseSchema は受け付けない。
 * 構造化が必要な記事本文の生成は、この関数で収集した検証済み出典だけを材料に
 * generateText（グラウンディングなし）で別途行う（2段階設計。docs/adr/ 参照）。
 *
 * @param {object} opts
 * @param {string} opts.prompt
 * @param {string} [opts.model]
 * @param {number} [opts.temperature] 公式推奨値は1.0（グラウンディング利用時の最適値）
 * @returns {Promise<{
 *   text: string,
 *   groundingChunks: Array<{web?: {uri: string, title: string}}>,
 *   webSearchQueries: string[],
 *   searchEntryPointHtml: string | null,
 * }>}
 */
export async function generateGroundedText({ prompt, model, temperature = 1.0 }) {
  const token = requireToken();
  const project = requireProject();
  const usedModel = model || process.env.GEMINI_MODEL || DEFAULT_TEXT_MODEL;
  const url = endpoint(project, DEFAULT_LOCATION, usedModel);

  const data = await callGenerateContent(url, token, {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    tools: [{ googleSearch: {} }],
    generationConfig: { temperature },
  });

  const candidate = data.candidates?.[0];
  const text = candidate?.content?.parts?.map((p) => p.text).filter(Boolean).join('');
  if (!text) throw new Error(`Vertex AI の応答形式が想定外です: ${JSON.stringify(data).slice(0, 300)}`);

  const metadata = candidate.groundingMetadata ?? {};
  return {
    text,
    groundingChunks: metadata.groundingChunks ?? [],
    webSearchQueries: metadata.webSearchQueries ?? [],
    searchEntryPointHtml: metadata.searchEntryPoint?.renderedContent ?? null,
  };
}

const PDF_EXTRACT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    title: { type: 'STRING' },
    excerpt: { type: 'STRING' },
  },
  required: ['title', 'excerpt'],
};

/**
 * PDFバイナリをGeminiに直接渡し、タイトルと本文要約を抽出する。
 * 公的機関（厚労省等）の一次情報がPDF形式であることが多く、HTMLパーサでは本文を抽出できず
 * source-resolver.mjs の到達性検証で除外されてしまう問題への対応。新規PDFパーサ依存
 * パッケージを追加しない方針（CLAUDE.md）のため、既存のVertex AI呼び出し基盤に
 * マルチモーダル入力（inlineData, mimeType: application/pdf）として渡す
 * （2026-09時点でVertex AI公式ドキュメントで確認済みの方式）。
 * @param {object} opts
 * @param {Buffer} opts.pdfBytes
 * @param {string} [opts.model]
 * @returns {Promise<{title: string, excerpt: string}>}
 */
export async function extractPdfText({ pdfBytes, model }) {
  const token = requireToken();
  const project = requireProject();
  const usedModel = model || process.env.GEMINI_MODEL || DEFAULT_TEXT_MODEL;
  const url = endpoint(project, DEFAULT_LOCATION, usedModel);

  const prompt = [
    '以下のPDF文書を読み取り、タイトルと本文要約をJSONで出力してください。',
    '- title: PDFの表題（表題が無ければ内容から適切な見出しを1行で）',
    '- excerpt: PDFに実際に書かれている内容のみに基づく日本語の要約（400字程度）',
    '- PDFに書かれていない内容を推測・創作しないこと（正確性を最優先する）',
  ].join('\n');

  const data = await callGenerateContent(url, token, {
    contents: [
      {
        role: 'user',
        parts: [
          { inlineData: { mimeType: 'application/pdf', data: pdfBytes.toString('base64') } },
          { text: prompt },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json',
      responseSchema: PDF_EXTRACT_SCHEMA,
    },
  });

  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text).filter(Boolean).join('');
  if (!text) throw new Error(`Vertex AI の応答形式が想定外です: ${JSON.stringify(data).slice(0, 300)}`);

  const parsed = JSON.parse(text);
  if (!parsed.title || !parsed.excerpt) {
    throw new Error(`PDF抽出結果にtitle/excerptが含まれません: ${text.slice(0, 300)}`);
  }
  return { title: parsed.title, excerpt: parsed.excerpt };
}

/**
 * 画像生成。gemini-3.1-flash-lite-image は locations/global のみ対応。
 * @param {object} opts
 * @param {string} opts.prompt
 * @param {'1:1'|'16:9'|'9:16'|'3:4'|'4:3'} [opts.aspectRatio]
 * @param {string} [opts.model]
 * @returns {Promise<{bytes: Buffer, mimeType: string}>}
 */
export async function generateImage({ prompt, aspectRatio = '16:9', model }) {
  const token = requireToken();
  const project = requireProject();
  const usedModel = model || process.env.IMAGE_MODEL || DEFAULT_IMAGE_MODEL;
  const url = endpoint(project, DEFAULT_LOCATION, usedModel);

  const data = await callGenerateContent(url, token, {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      responseModalities: ['TEXT', 'IMAGE'],
      imageConfig: { aspectRatio },
    },
  });

  const parts = data.candidates?.[0]?.content?.parts ?? [];
  const imagePart = parts.find((p) => p.inlineData);
  if (!imagePart) throw new Error(`画像データが返されませんでした（ポリシー違反の可能性）: ${JSON.stringify(data).slice(0, 300)}`);

  return {
    bytes: Buffer.from(imagePart.inlineData.data, 'base64'),
    mimeType: imagePart.inlineData.mimeType || 'image/jpeg',
  };
}

// --- Decisions API（Gemini Decision 2。採用判定のゲート用） ---

/**
 * decide の失敗。kind: 'http'（status つき）/ 'timeout'（呼び出しごとのタイムアウト）/ 'aborted'（呼び出し側の signal で中断）/ 'network'。
 */
export class DecideError extends Error {
  constructor(kind, message, status) {
    super(message);
    this.name = 'DecideError';
    this.kind = kind;
    this.status = status;
  }
}

const DECISION_MODEL = 'gemini-decision-2';
const DECIDE_TIMEOUT_MS = 15000;
const DECIDE_RETRY_WAIT_MS = 1000;

/** signal で中断できる待ち */
function abortableSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DecideError('aborted', '中断されました'));
    const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
    const onAbort = () => { clearTimeout(timer); reject(new DecideError('aborted', '中断されました')); };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Decisions API（Preview。Vertex AI の global エンドポイント）に、共有の入力と名前つきの質問を送り、質問ごとの確率を得る。
 * 認証は generateText と同じ IAM トークン（GEMINI_ACCESS_TOKEN）。出力トークンは0。
 *
 * generateContent の再試行（待ち 10→20 秒）は流用しない。採点は全体の期限（数十秒）の中で動くため、
 * 429・503 だけ、最大1回、短い待ちで再試行する。呼び出しごとのタイムアウトと、呼び出し側の signal
 * （全体の期限・選定の失敗）の両方で中断でき、再試行の待ちも中断できる。
 *
 * @param {object} opts
 * @param {string} opts.input 共有の入力（text）
 * @param {Record<string, {type: string, instructions: string, criteria?: object}>} opts.questions
 * @param {AbortSignal} [opts.signal]
 * @returns {Promise<Record<string, any>>} answers（質問キー → { noul | choice | score, confidence }）
 * @throws {DecideError}
 */
export async function decide({ input, questions, signal, model = DECISION_MODEL, timeoutMs = DECIDE_TIMEOUT_MS, retryWaitMs = DECIDE_RETRY_WAIT_MS, fetchImpl = fetch }) {
  const token = requireToken();
  const project = requireProject();
  const url = `https://aiplatform.googleapis.com/v1beta1/projects/${project}/locations/global/decisions`;
  const body = JSON.stringify({ model, input, questions });

  for (let attempt = 1; attempt <= 2; attempt++) {
    const callSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs);
    let res;
    try {
      res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        signal: callSignal,
        body,
      });
    } catch (err) {
      if (signal?.aborted) throw new DecideError('aborted', '中断されました');
      if (err?.name === 'TimeoutError') throw new DecideError('timeout', `Decisions API が ${Math.round(timeoutMs / 1000)} 秒以内に応答しませんでした`);
      throw new DecideError('network', `Decisions API への接続に失敗しました: ${err?.message ?? err}`);
    }
    if (res.ok) {
      try {
        const data = await res.json();
        return data?.answers ?? {};
      } catch (err) {
        // 本文の受信の途中で止まった場合も、呼び出し側の中断・呼び出しごとの期限として扱う（接続の失敗と区別する）
        if (signal?.aborted) throw new DecideError('aborted', '中断されました');
        if (err?.name === 'TimeoutError' || callSignal.reason?.name === 'TimeoutError') throw new DecideError('timeout', `Decisions API の応答の受信が ${Math.round(timeoutMs / 1000)} 秒以内に終わりませんでした`);
        throw new DecideError('network', `Decisions API の応答を読めません: ${err?.message ?? err}`);
      }
    }
    const text = await res.text().catch(() => '');
    if ((res.status === 429 || res.status === 503) && attempt === 1) {
      await abortableSleep(retryWaitMs, signal);
      continue;
    }
    throw new DecideError('http', `Decisions API エラー: HTTP ${res.status} ${text.slice(0, 200)}`, res.status);
  }
  throw new DecideError('network', 'Decisions API の呼び出しに失敗しました'); // 到達しない（型のため）
}
