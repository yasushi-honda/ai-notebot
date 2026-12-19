#!/usr/bin/env node
/**
 * 独立版「毎日のローカルAI・フィジカルAI」の記事生成スクリプト。data/raw-edge/<date>.json を入力に、
 * site/src/content/edge/<date>.md を書き出す。
 *
 *   収集が健全でない（feedStatus.healthy が true でない）→ 失敗（記事なし。「ニュースが無い」と誤認して提案しない）
 *   選定が失敗 / 本文生成が品質基準を満たせない        → 失敗（提案には流さない）
 *   選定で1件以上を採用                                → ニュース記事（Stage A/B。全文に脚注）
 *   選定が正常に0件                                    → 提案記事（事実は脚注つきの機械描画、アイデアは frontmatter）
 *
 * 失敗時は exit 1。build-edge.mjs が実行前の状態に復元する（既存の記事は壊れない）。出典ゲートは変更していない。
 *
 * 使い方: GEMINI_ACCESS_TOKEN=... node scripts/curate-edge.mjs [YYYY-MM-DD]
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

import { todayJst } from './lib/date.mjs';
import { parseFrontmatter } from './lib/frontmatter.mjs';
import { generateText } from './lib/vertex.mjs';
import { exitSoon } from './lib/timeout.mjs';
import { flushGateReports, discardGateReports } from './lib/decision-gate.mjs';
import { buildDailyArticle, loadPublishedPool } from './lib/physical-article.mjs';
import { buildOverviewTable, buildFootnoteDefs, slugifyTags } from './lib/digest-curation.mjs';
import { referenceToItem } from './lib/edge-topics.mjs';
import { editionFromArgv } from './lib/edge-editions.mjs';
import { generateProposal, loadRecentEdgeHistory, isExpectedEdgeFailure } from './lib/edge-section.mjs';
import {
  MAX_SELECTED,
  NEWS_HEADING_TABLE,
  PROPOSAL_HEADING,
  selectEdgeEditionNews,
  buildNewsSections,
  collectUsedIds,
  citedSections,
  validateEdgeFrontmatter,
  renderEdgeFrontmatter,
} from './lib/edge-article.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const POOL_SIZE = 40; // 選定に渡す候補の上限（トークン節約。日付の新しい順）

/** Actions のアノテーション（運営者が見える）として警告を出す */
const warn = (message) => console.warn(`::warning::[curate-edge] ${message}`);

function fail(message) {
  warn(message);
  console.error(message);
  // 選定が成功した後の失敗なら、採点を中断し、記録を出さない旨を出す（shadow の観測の日数が静かに欠けない）
  discardGateReports('選定は成功したが、記事の生成が失敗した');
  process.exit(1);
}

/** 提案記事: 本文は参照カタログの事実（脚注つき・機械描画）だけ。アイデアは frontmatter の proposal に置く */
async function buildProposalArticle({ archive, dateArg, history, generate, edition }) {
  const combo = edition.pickCombo(dateArg, history.comboKeys);
  const generated = await generateProposal({ combo, references: archive.references ?? [], recentTitles: history.titles, generate });
  if (!generated) fail('参照カタログが揃っていないため、提案を作れません。');
  const { idea, facts } = generated;
  const body = `## ${PROPOSAL_HEADING}\n\n${facts.markdown}`;
  return {
    mode: 'proposal',
    bodyParts: [body],
    themes: [],
    // AI が考えた題名・概要は、ラベル付きの囲みの外（説明文・一覧・共有時のプレビュー）に出さない。
    // 説明文には、カタログ（人が書いた固定の文）の場面だけを使う
    description: `AIからの提案（出典なし・未検証）：${combo.scene}`,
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
}

/**
 * 毎日構成案を出す版（physical）。ニュースを出せない日も、構成案だけの記事（newsStatus: incomplete）を書く。
 * 既存の記事が newsStatus complete / none のときに、incomplete の結果で上書きしない（失敗にして build-edge が復元する）。
 */
async function runDaily({ archive, edition, dateArg, POSTS_DIR }) {
  const references = Array.isArray(archive.references) ? archive.references : [];
  const items = await loadPublishedPool({ archive, edition, postsDir: POSTS_DIR, dateStr: dateArg });
  const itemsById = new Map(items.map((i) => [i.id, i]));
  const footnoteItemsById = new Map([...itemsById, ...references.map((r) => [r.id, referenceToItem(r)])]);
  const history = await loadRecentEdgeHistory({ postsDir: POSTS_DIR, dateStr: dateArg, proposalKey: 'proposal' });

  let article;
  try {
    // テストが実時間で待たないよう、環境変数で時間枠を上書きできる（本番は未設定）
    const proposalTimeoutMs = Number(process.env.EDGE_PROPOSAL_TIMEOUT_MS) > 0 ? Number(process.env.EDGE_PROPOSAL_TIMEOUT_MS) : undefined;
    const newsBudgetMs = Number(process.env.EDGE_NEWS_BUDGET_MS) > 0 ? Number(process.env.EDGE_NEWS_BUDGET_MS) : undefined;
    article = await buildDailyArticle({ archive, dateArg, history, edition, items, generate: generateText, proposalTimeoutMs, newsBudgetMs });
  } catch (err) {
    if (!isExpectedEdgeFailure(err)) console.error(`✗ 想定外のエラー（コードの不具合の可能性）:\n${err.stack ?? err}`);
    fail(`記事の生成に失敗しました（${err.message}）。`);
  }
  if (!article) fail('参照カタログが揃っていないため、構成案を作れません。');

  const usedIds = collectUsedIds(article.bodyParts);
  const feedIssues = (archive.feedStatus?.feeds ?? []).filter((f) => f.status === 'failed' || f.status === 'unparseable').map((f) => f.source);
  const frontmatterData = {
    title: edition.articleTitle(dateArg),
    date: dateArg,
    description: article.description,
    tags: slugifyTags(article.themes),
    themeTitles: article.themes.map((t) => t.title),
    themes: article.themes.map((t) => ({ title: t.title, sourceCount: t.sourceIds.length })),
    sourceIds: [...usedIds],
    mode: article.mode,
    newsStatus: article.newsStatus,
    ...(article.newsReason ? { newsReason: article.newsReason } : {}),
    ...(feedIssues.length > 0 ? { feedIssues } : {}),
    proposal: article.proposal,
    stats: { candidates: items.length, selected: article.selectedCount },
  };
  const schemaProblems = validateEdgeFrontmatter(frontmatterData, edition);
  if (schemaProblems.length > 0) fail(`frontmatter がサイトのスキーマに適合しません: ${schemaProblems.join(' / ')}`);

  const markdown =
    renderEdgeFrontmatter(frontmatterData) + article.bodyParts.join('\n\n') + '\n\n' + buildFootnoteDefs(usedIds, footnoteItemsById) + '\n';

  // 確定したニュース（complete / none）の記事を、ニュースを出せなかった結果（incomplete）で上書きしない。
  // 失敗にして終了すると、build-edge が、その日のアーカイブと記事を実行前の状態に戻す
  const outPath = join(POSTS_DIR, `${dateArg}.md`);
  if (article.newsStatus === 'incomplete') {
    const existing = await readFile(outPath, 'utf8').catch((e) => {
      if (e?.code === 'ENOENT') return null;
      return fail(`既存の記事 ${dateArg}.md を読めません（${e?.message}）。上書きしません。`);
    });
    if (existing) {
      const status = parseFrontmatter(existing).frontmatter.newsStatus;
      if (status === 'complete' || status === 'none') {
        fail(`${dateArg} には、ニュースが確定した記事（newsStatus: ${status}）があります。ニュースを出せなかった結果（${article.newsReason}）で上書きしません。`);
      }
    }
  }

  await mkdir(POSTS_DIR, { recursive: true });
  await writeFile(outPath, markdown, 'utf8');
  console.log(
    `site/src/content/${edition.contentDirName}/${dateArg}.md を書き出しました（${article.mode} / newsStatus: ${article.newsStatus}${article.newsReason ? `（${article.newsReason}）` : ''} / 候補${items.length}件・採用${article.selectedCount}件 / 構成案: ${article.proposal.origin} / 脚注${usedIds.size}件）`,
  );
  // タイムアウトで打ち切った LLM 呼び出しが残っていても、書き終えた成果物の後で待たずに終了する
  exitSoon();
}

async function main() {
  const args = process.argv.slice(2);
  const edition = editionFromArgv(args);
  const dateArg = args.find((a) => !a.startsWith('--')) ?? todayJst();
  const RAW_DIR = join(ROOT, 'data', edition.rawDirName);
  const POSTS_DIR = join(ROOT, 'site', 'src', 'content', edition.contentDirName);
  const rawPath = join(RAW_DIR, `${dateArg}.json`);

  let archive;
  try {
    archive = JSON.parse(await readFile(rawPath, 'utf8'));
  } catch (err) {
    fail(`アーカイブが読めません: ${rawPath}\n  ${err.message}`);
  }

  if (edition.proposalPolicy === 'daily') {
    await runDaily({ archive, edition, dateArg, POSTS_DIR });
    return;
  }

  // 収集が健全でない日は、「ニュースが無い」のか「取得できなかった」のか分からない。提案に流さず失敗にする
  if (archive.feedStatus?.healthy !== true) {
    fail(`収集の健全性を確認できないため、記事を作りません（${archive.feedStatus?.reason ?? 'feedStatus がありません'}）。`);
  }

  const references = Array.isArray(archive.references) ? archive.references : [];
  const items = (archive.items ?? [])
    .filter((i) => i.sourceType !== 'reference')
    .filter((i) => (edition.candidateFilter ? edition.candidateFilter(i) : true))
    .sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt)))
    .slice(0, POOL_SIZE);
  const itemsById = new Map(items.map((i) => [i.id, i]));
  // 脚注定義・検証用: 収集した出典と、参照カタログ（公式情報）を同じ形に揃える
  const footnoteItemsById = new Map([...itemsById, ...references.map((r) => [r.id, referenceToItem(r)])]);

  console.log(`選定: ${items.length}件の候補からニュースを選びます（最大${MAX_SELECTED}件）...`);
  const selection = await selectEdgeEditionNews({ candidates: items, edition });
  if (selection.status === 'failed') fail('ニュースの選定に失敗したため、記事を作りません（提案には流しません）。');

  let article;
  try {
    if (selection.status === 'news') {
      const selectedItems = selection.ids.map((id) => itemsById.get(id));
      console.log(`ニュースモード: ${selectedItems.length}件を採用しました`);
      const { sections: offered } = await buildNewsSections({ selectedItems, itemsById, edition });
      // Stage A が割り当てた出典のうち、本文で実際に引用されたものだけを数える（概要表と出典数を脚注に合わせる）
      const sections = citedSections(offered);
      // メタデータは、出典チェックを通ったセクションから作る（Stage A の見出しが無害化後に重複し、片方だけが
      // 除外されたとき、タイトルで除外すると両方が消えて説明文が空になる）
      const themes = sections.map((s) => ({ title: s.title, angle: s.angle, sourceIds: s.sourceIds }));
      const bodyParts = [buildOverviewTable(sections, itemsById).replace('## 今日のトピック', `## ${NEWS_HEADING_TABLE}`), ...sections.map((s) => `## ${s.title}\n\n${s.bodyMarkdown}`)];
      article = { mode: 'news', bodyParts, themes, description: themes.map((t) => t.title).join(' / '), proposal: undefined };
    } else {
      console.log('提案モード: 今回採用できる新着がゼロのため、活用案を提案します');
      const history = await loadRecentEdgeHistory({ postsDir: POSTS_DIR, dateStr: dateArg, proposalKey: 'proposal' });
      article = await buildProposalArticle({ archive, dateArg, history, generate: generateText, edition });
    }
  } catch (err) {
    // 想定内（品質基準を満たせない・時間超過）以外はスタックトレースを出す。どちらも提案には流さず失敗にする
    if (!isExpectedEdgeFailure(err)) console.error(`✗ 想定外のエラー（コードの不具合の可能性）:\n${err.stack ?? err}`);
    fail(`記事の生成に失敗しました（${err.message}）。提案には流しません。`);
  }

  const usedIds = collectUsedIds(article.bodyParts);
  const frontmatterData = {
    title: edition.articleTitle(dateArg),
    date: dateArg,
    description: article.description,
    tags: slugifyTags(article.themes),
    themeTitles: article.themes.map((t) => t.title),
    themes: article.themes.map((t) => ({ title: t.title, sourceCount: t.sourceIds.length })),
    sourceIds: [...usedIds],
    mode: article.mode,
    ...(article.proposal ? { proposal: article.proposal } : {}),
    // 提案の頻度を運用で判断するための記録（候補の件数と、採用した件数）
    stats: { candidates: items.length, selected: selection.ids.length },
  };
  const schemaProblems = validateEdgeFrontmatter(frontmatterData);
  if (schemaProblems.length > 0) fail(`frontmatter がサイトのスキーマに適合しません: ${schemaProblems.join(' / ')}`);

  const markdown =
    renderEdgeFrontmatter(frontmatterData) + article.bodyParts.join('\n\n') + '\n\n' + buildFootnoteDefs(usedIds, footnoteItemsById) + '\n';

  // 公開済みのニュース記事を、提案記事で上書きしない。日が経って（対象日の新着がフィードから落ちて）再実行すると、
  // 候補が0件になって提案モードに変わる。材料が減っただけで記事の種類が変わるのは、既存の記事を失うことになる
  const outPath = join(POSTS_DIR, `${dateArg}.md`);
  if (article.mode === 'proposal') {
    const existing = await readFile(outPath, 'utf8').catch((e) => {
      if (e?.code === 'ENOENT') return null;
      return fail(`既存の記事 ${dateArg}.md を読めません（${e?.message}）。提案記事で上書きしません。`);
    });
    // 既存ファイルがあるのに frontmatter の mode が読めない（壊れている・形式が違う）場合も、上書きせず止める
    if (existing && parseFrontmatter(existing).frontmatter.mode !== 'proposal') {
      fail(`${dateArg} には公開済みのニュース記事があります。提案記事で上書きしません（再実行で新着が取得できなくなった可能性があります）。`);
    }
  }

  await mkdir(POSTS_DIR, { recursive: true });
  await writeFile(outPath, markdown, 'utf8');
  console.log(
    `site/src/content/${edition.contentDirName}/${dateArg}.md を書き出しました（${article.mode} / 候補${items.length}件・採用${selection.ids.length}件 / 脚注${usedIds.size}件）`,
  );
  // 採点（Decision 2 ゲート。shadow は採点を待たずに選定を返す）の記録を回収する。記事は書き終えているので、公開を待たせない
  // （待つのは最大5秒。間に合わなければ採点を中断して記録を出す。記録は補助で、8分の予算の残りを食って公開を巻き込まない）
  await flushGateReports();
  // 打ち切った採点（Decision 2 ゲート）の fetch やタイマーが残っていても、書き終えた成果物の後で待たずに終了する
  // （残るとプロセスが終わらず、build-edge の 8 分の予算を食う。physical の経路にある exitSoon と同じ）
  exitSoon();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((err) => {
    console.error('独立版（edge 系）の記事生成が失敗しました:', err);
    discardGateReports('選定は成功したが、記事の生成が失敗した');
    process.exit(1);
  });
}
