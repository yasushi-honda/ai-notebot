/**
 * フィジカルAI版（毎日の構成案）の記事の組み立て（curate-edge.mjs が、proposalPolicy が 'daily' の版で使う）。
 *
 * 流れ:
 *   1. 構成案を先に作る（独立した時間枠。LLM が失敗・不採用・時間超過なら、台帳から LLM なしで組み立てる）
 *   2. ニュース: 収集が健全で候補があれば、選定 → 本文を生成する。ニュースを出せない日は、理由を付けて
 *      newsStatus: incomplete とし、構成案だけの記事にする（全体を失敗にしない）
 *   3. 記事 = ニュース本文（あれば）＋「組み合わせ案の前提」（台帳の事実を脚注つきで機械描画）。アイデア本体は
 *      frontmatter の proposal に置き、ページが「AIからの提案（出典なし・未検証）」の囲みで描画する
 *
 * ニュースの完了状態 newsStatus（再試行・失敗 Issue・ページの表示の共通の根拠）:
 *   complete   ニュースを正常に処理し、1件以上掲載した
 *   none       収集が健全で、正常に選定した結果、採用ゼロだった
 *   incomplete 取得不足・選定や本文生成の失敗・時間超過で、ニュースを出せなかった（理由は newsReason）
 * 再試行が必要なのは incomplete だけ。
 */

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { generateText } from './vertex.mjs';
import { parseFrontmatter } from './frontmatter.mjs';
import { buildOverviewTable } from './digest-curation.mjs';
import { withTimeout, TimeoutError } from './timeout.mjs';
import { generateProposal, evaluateProposal, partKeysOf, renderProposalFacts } from './edge-section.mjs';
import { balanceByCategory } from './edge-pool.mjs';
import {
  MAX_SELECTED,
  NEWS_HEADING_TABLE,
  PROPOSAL_HEADING,
  selectEdgeEditionNews,
  buildNewsSections,
  citedSections,
} from './edge-article.mjs';

/** 構成案の LLM 生成に使える時間（再生成を含む）。超えたら、台帳から組み立てた構成案に切り替える。 */
export const PROPOSAL_TIMEOUT_MS = 90_000;
/** ニュース（選定〜本文の生成）に使える時間。超えたら newsStatus: incomplete（timeout）で構成案だけの記事にする。 */
export const NEWS_BUDGET_MS = 5 * 60_000;
/** 公開済みのニュースの出典を「既出」とする日数 */
export const PUBLISHED_LOOKBACK_DAYS = 7;

/** LLM を使わない構成案（台帳に書いた固定の文）。LLM の提案と同じ形にする。 */
export function machineIdea(combo) {
  const m = combo.machine;
  return { title: m.title, summary: m.summary, steps: [...m.steps], humanCheck: m.humanCheck, privacyNote: m.privacyNote, check: m.check };
}

/**
 * 構成案を作る。LLM の生成を試み、失敗・不採用・時間超過なら、台帳から組み立てる。台帳に部品が無ければ null。
 * @returns {Promise<null | {combo: object, idea: object, facts: {markdown: string, usedIds: Set<string>, labels: string[]}, origin: 'ai'|'machine'}>}
 */
export async function buildDailyProposal({ archive, dateArg, history, edition, generate = generateText, timeoutMs = PROPOSAL_TIMEOUT_MS }) {
  const references = archive.references ?? [];
  const combo = edition.pickCombo(dateArg, history.comboKeys, new Set(references.map((r) => r.key)));
  const facts = renderProposalFacts(combo, references);
  if (!facts) return null; // 台帳が揃っていない（旧アーカイブ等）

  let idea = null;
  let origin = 'machine';
  try {
    const generated = await withTimeout(
      generateProposal({ combo, references, recentTitles: history.titles, generate, extraForbiddenNames: edition.forbiddenNames ?? null }),
      timeoutMs,
      '構成案の生成',
    );
    if (generated?.idea) {
      idea = generated.idea;
      origin = 'ai';
    }
  } catch (err) {
    const kind = err instanceof TimeoutError ? '時間超過' : '生成失敗';
    console.warn(`::warning::[curate-edge] 構成案の LLM 生成が${kind}のため、台帳から組み立てた構成案にします: ${err.message}`);
  }
  if (!idea) idea = machineIdea(combo);
  return { combo, idea, facts, origin };
}

/** 構成案を、frontmatter の proposal の形にする。 */
export function proposalForFrontmatter({ combo, idea, facts, origin }) {
  return {
    comboKey: combo.key,
    tools: facts.labels,
    scene: combo.scene,
    title: idea.title.trim(),
    summary: idea.summary.trim(),
    steps: idea.steps.map((s) => s.trim()),
    humanCheck: idea.humanCheck.trim(),
    privacyNote: idea.privacyNote.trim(),
    origin,
    evidence: combo.evidence,
    privacyKinds: [...combo.privacyKinds],
    flow: { ...combo.flow, transfer: combo.flow.transfer === 'none' ? '無し（外部へ送らない）' : combo.flow.transfer },
    // LLM が書いた確認方法は無いため、台帳の固定の文を使う（機械組み立てのときの手順に対応する確認方法）
    check: idea.check ?? combo.machine.check,
  };
}

/**
 * 公開済みのニュースの出典 id（直近 days 日の記事の sourceIds）。physical の既出判定に使う。
 * アーカイブに残した全候補ではなく、載せた出典だけを既出とする（障害日に拾って載せなかった候補が、復旧後も選定の対象になる）。
 */
export async function loadPublishedSourceIds({ postsDir, dateStr, days = PUBLISHED_LOOKBACK_DAYS }) {
  const ids = new Set();
  let files;
  try {
    files = await readdir(postsDir);
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn(`  ⚠ 公開済みの出典を読めません（既出の除外が効きません）: ${err.message}`);
    return ids;
  }
  const target = Date.parse(`${dateStr}T00:00:00Z`);
  for (const f of files) {
    const m = f.match(/^(\d{4}-\d{2}-\d{2})\.md$/);
    if (!m) continue;
    const t = Date.parse(`${m[1]}T00:00:00Z`);
    if (!(t < target && t >= target - days * 86_400_000)) continue;
    try {
      const { frontmatter } = parseFrontmatter(await readFile(join(postsDir, f), 'utf8'));
      if (Array.isArray(frontmatter.sourceIds)) for (const id of frontmatter.sourceIds) if (typeof id === 'string') ids.add(id);
    } catch (err) {
      console.warn(`  ⚠ ${f} を読めません（既出の除外に使いません）: ${err.message}`);
    }
  }
  return ids;
}

/** 転載の照合に使うタイトルの最短の長さ。これより短いと、別の記事のタイトルと偶然一致しうるため使わない。 */
const MIN_DEDUP_TITLE_LENGTH = 12;

/**
 * 転載（別サイトへの再投稿。URL も ID も違うが同じタイトル）を同一の記事として照合するための正規化。
 * 全角半角・大文字小文字を揃え（NFKC）、空白と記号を除く（C++ と C のように意味を分ける `+` `#` は残す）。短すぎるタイトルは照合に使わないので空文字を返す。
 */
export function normalizeTitleForDedup(title) {
  if (typeof title !== 'string') return '';
  const normalized = title.normalize('NFKC').toLowerCase().replace(/(?![+#])[\s\p{P}\p{S}]/gu, '');
  return normalized.length >= MIN_DEDUP_TITLE_LENGTH ? normalized : '';
}

/**
 * 公開済みのニュースの出典タイトル（直近 days 日の記事の脚注から、ニュース本文で引用した出典のものを集めて正規化したもの）。
 * 出典 ID は URL から作るため、同じ記事の転載（Qiita と Zenn など）は別の ID になる。タイトルで照合して重複採用を防ぐ。
 */
export async function loadPublishedTitles({ postsDir, dateStr, days = PUBLISHED_LOOKBACK_DAYS }) {
  const titles = new Set();
  let files;
  try {
    files = await readdir(postsDir);
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn(`  ⚠ 公開済みの出典を読めません（転載の除外が効きません）: ${err.message}`);
    return titles;
  }
  const target = Date.parse(`${dateStr}T00:00:00Z`);
  for (const f of files) {
    const m = f.match(/^(\d{4}-\d{2}-\d{2})\.md$/);
    if (!m) continue;
    const t = Date.parse(`${m[1]}T00:00:00Z`);
    if (!(t < target && t >= target - days * 86_400_000)) continue;
    try {
      const text = await readFile(join(postsDir, f), 'utf8');
      const { frontmatter } = parseFrontmatter(text);
      const fmIds = new Set(Array.isArray(frontmatter.sourceIds) ? frontmatter.sourceIds : []);
      // ニュース本文（「提案の前提」の節より前）で引用された出典だけを対象にする。台帳（提案の前提）だけで引用した出典は、
      // ニュースとして載せていないので、同じタイトルの新着を除かない
      // 見出しは行全体で照合する（「## 提案の前提（確認済みの事実）を検証する」のようなニュースの見出しで本文を切らない）
      const headingAt = text.split('\n').findIndex((l) => l.trimEnd() === `## ${PROPOSAL_HEADING}`);
      const newsPart = headingAt >= 0 ? text.split('\n').slice(0, headingAt).join('\n') : text;
      const ids = new Set([...newsPart.matchAll(/\[\^(s-[A-Za-z0-9]+)\](?!:)/g)].map((m) => m[1]).filter((id) => fmIds.has(id)));
      for (const line of text.split('\n')) {
        const fm = line.match(/^\[\^(s-[A-Za-z0-9]+)\]:\s*\[(.+)\]\(https?:\/\/[^)\s]*\)/);
        if (!fm || !ids.has(fm[1])) continue;
        const key = normalizeTitleForDedup(fm[2]);
        if (key) titles.add(key);
      }
    } catch (err) {
      console.warn(`  ⚠ ${f} を読めません（転載の除外に使いません）: ${err.message}`);
    }
  }
  return titles;
}

/** 収集が不健全だった日の、記事側の理由コード（newsReason）。フィード単位の状態と、収集の判定コードから決める。 */
export function newsReasonFromFeedStatus(feedStatus) {
  const feeds = feedStatus?.feeds ?? [];
  const code = feedStatus?.code ?? 'below-threshold';
  if (code === 'not-covering') return 'not-covering';
  if (feeds.some((f) => f.status === 'unparseable')) return 'unparseable';
  if (code === 'below-threshold' && feeds.some((f) => f.status === 'failed')) return 'feeds-failed';
  return code === 'feeds-failed' ? 'feeds-failed' : 'below-threshold';
}

/**
 * ニュース（選定〜本文）。収集が不健全なら、LLM を呼ばずに incomplete にする。
 * @returns {Promise<{status: 'complete'|'none'|'incomplete', reason?: string, sections?: Array, themes?: Array, selectedCount?: number}>}
 */
export async function buildNews({ archive, items, edition, generate = generateText, budgetMs = NEWS_BUDGET_MS, selectNews = selectEdgeEditionNews, buildSections = buildNewsSections }) {
  if (archive.feedStatus?.healthy !== true) {
    return { status: 'incomplete', reason: newsReasonFromFeedStatus(archive.feedStatus) };
  }
  // 公式・メディアのフィードが取得できていない日は、「ニュースが無い」と確定しない（後の枠で再試行できるよう incomplete にする）
  const feedsFailed = (archive.feedStatus?.feeds ?? []).some(
    (f) => (f.status === 'failed' || f.status === 'unparseable') && (f.category === 'official' || f.category === 'media'),
  );
  const noneResult = () => (feedsFailed ? { status: 'incomplete', reason: 'feeds-failed' } : { status: 'none' });
  if (items.length === 0) return noneResult();
  const itemsById = new Map(items.map((i) => [i.id, i]));
  try {
    return await withTimeout(
      (async () => {
        console.log(`選定: ${items.length}件の候補からニュースを選びます（最大${MAX_SELECTED}件）...`);
        const selection = await selectNews({ candidates: items, edition, generate });
        if (selection.status === 'failed') return { status: 'incomplete', reason: 'generation-failed' };
        if (selection.status === 'none') return noneResult();
        const selectedItems = selection.ids.map((id) => itemsById.get(id));
        console.log(`ニュースモード: ${selectedItems.length}件を採用しました`);
        const { sections: offered } = await buildSections({ selectedItems, itemsById, edition, generate });
        // Stage A が割り当てた出典のうち、本文で実際に引用されたものだけを数える
        const sections = citedSections(offered);
        if (sections.length === 0) return { status: 'incomplete', reason: 'generation-failed' };
        const themes = sections.map((s) => ({ title: s.title, angle: s.angle, sourceIds: s.sourceIds }));
        return { status: 'complete', sections, themes, selectedCount: selectedItems.length };
      })(),
      budgetMs,
      'ニュースの生成',
    );
  } catch (err) {
    const reason = err instanceof TimeoutError ? 'timeout' : 'generation-failed';
    console.warn(`::warning::[curate-edge] ニュースを出せませんでした（${reason}）: ${err.message}`);
    return { status: 'incomplete', reason };
  }
}

/** 公開済みの出典の転載（タイトルが一致）か。 */
export function isRepost(item, publishedTitles) {
  const key = normalizeTitleForDedup(item.title);
  return key !== '' && publishedTitles.has(key);
}

/** 記事に使う候補: 公開済みの出典を除き、種別を考慮した枠で絞る（収集の要約補強と同じ関数）。 */
export function poolForNews(archiveItems, publishedIds, edition, publishedTitles = new Set()) {
  const fresh = archiveItems.filter((i) => i.sourceType !== 'reference' && !publishedIds.has(i.id) && !isRepost(i, publishedTitles));
  return balanceByCategory(fresh, edition.poolSize ?? 40);
}

/**
 * 記事生成側の候補: 公開済みの出典 ID と、転載（公開済みの出典と同じタイトル）を除いた、記事に使う候補。
 * 記事ディレクトリを読み、poolForNews に渡すところまでを1か所にまとめる（渡し忘れで既出除外が静かに無効になるのを防ぎ、テストで検証できるようにする）。
 */
export async function loadPublishedPool({ archive, edition, postsDir, dateStr }) {
  const publishedIds = await loadPublishedSourceIds({ postsDir, dateStr });
  const publishedTitles = await loadPublishedTitles({ postsDir, dateStr });
  return poolForNews(archive.items ?? [], publishedIds, edition, publishedTitles);
}

/**
 * 記事の中身を組み立てる（ファイルには書かない）。
 * @returns {Promise<null | {mode: 'news'|'proposal', newsStatus: string, newsReason?: string, bodyParts: string[], themes: Array, description: string, proposal: object, selectedCount: number, usedFactIds: Set<string>}>}
 */
export async function buildDailyArticle({ archive, dateArg, history, edition, items, generate = generateText, proposalTimeoutMs, newsBudgetMs, selectNews, buildSections }) {
  // 構成案を先に作る（ニュースの生成が時間を使い切っても、構成案は確保されている）
  const daily = await buildDailyProposal({ archive, dateArg, history, edition, generate, timeoutMs: proposalTimeoutMs });
  if (!daily) return null;

  const news = await buildNews({ archive, items, edition, generate, budgetMs: newsBudgetMs, selectNews, buildSections });

  const factsBody = `## ${PROPOSAL_HEADING}\n\n${daily.facts.markdown}`;
  const bodyParts = [];
  let themes = [];
  let mode = 'proposal';
  if (news.status === 'complete') {
    const itemsById = new Map(items.map((i) => [i.id, i]));
    bodyParts.push(
      buildOverviewTable(news.sections, itemsById).replace('## 今日のトピック', `## ${NEWS_HEADING_TABLE}`),
      ...news.sections.map((s) => `## ${s.title}\n\n${s.bodyMarkdown}`),
    );
    themes = news.themes;
    mode = 'news';
  }
  bodyParts.push(factsBody);

  const proposal = proposalForFrontmatter(daily);
  const description =
    mode === 'news' ? themes.map((t) => t.title).join(' / ') : `AIからの提案（出典なし・未検証）：${daily.combo.scene}`;
  return {
    mode,
    newsStatus: news.status,
    newsReason: news.status === 'incomplete' ? news.reason : undefined,
    bodyParts,
    themes,
    description,
    proposal,
    selectedCount: news.selectedCount ?? 0,
  };
}

export { evaluateProposal, partKeysOf };
