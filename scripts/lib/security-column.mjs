/**
 * セキュリティ版コラムの組み立て（純関数）。台帳（security-column-topics.mjs）と過去記事の対策だけから作り、LLM は使わない。
 * 同じ対象日・台帳・過去記事なら同じ記事になる。出典の検証は validate-citations.mjs（--type=security）がそのまま行う。
 */

import { COLUMN_CONFIRMED_AT, COLUMN_REFERENCES, COLUMN_SEASONS, COLUMN_TOPICS } from './security-column-topics.mjs';
import { findUnsafeMarkup, sanitizeThemeTitle, termLine } from './security-article.mjs';
import { buildFootnoteDefs, findUncitedListItems } from './digest-curation.mjs';
import { parseFrontmatter } from './frontmatter.mjs';
import { makeId } from './source-id.mjs';

export const RECAP_DAYS = 7;
export const MAX_RECAP_THEMES = 2;
const SITE_BASE = '/ai-notebot';
const DAY_MS = 24 * 60 * 60 * 1000;
const SKIP_SECTIONS = new Set(['今日のポイント', '今日のトピック', '今日の用語']);
const ACTION_LINE = /^- .+(\[\^s-[0-9a-f]+\])+。$/;
const FOOTNOTE_REF = /\[\^(s-[0-9a-f]+)\](?!:)/g;

const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
const withinRecentDays = (date, dateStr) => {
  const diff = daysBetween(date, dateStr);
  return diff > 0 && diff <= RECAP_DAYS;
};

export function seasonFor(dateStr) {
  const md = dateStr.slice(5);
  return COLUMN_SEASONS.find(({ from, to }) => (from <= to ? md >= from && md <= to : md >= from || md <= to)) ?? null;
}

export function validSentences(sentences, dateStr) {
  return sentences.filter((e) => (!e.validFrom || dateStr >= e.validFrom) && (!e.validUntil || dateStr <= e.validUntil));
}

/** 未使用の話題を台帳の順で。全部使っていれば、最後に使った日が最も古いもの。 */
export function pickTopic(pastColumns) {
  const lastUsed = new Map();
  for (const { date, columnTopics } of pastColumns) {
    for (const key of columnTopics ?? []) if (!(lastUsed.get(key) >= date)) lastUsed.set(key, date);
  }
  return (
    COLUMN_TOPICS.find((t) => !lastUsed.has(t.key)) ??
    [...COLUMN_TOPICS].sort((a, b) => lastUsed.get(a.key).localeCompare(lastUsed.get(b.key)))[0]
  );
}

/** ニュース記事のテーマ節から「すぐできる対策」の行を取り出す。 */
function themeActions(markdown) {
  const themes = [];
  let theme = null;
  let inActions = false;
  for (const line of parseFrontmatter(markdown).body.split('\n')) {
    const h2 = line.match(/^## (.+)$/);
    if (h2) {
      theme = SKIP_SECTIONS.has(h2[1].trim()) ? null : { title: h2[1].trim(), lines: [] };
      if (theme) themes.push(theme);
      inActions = false;
    } else if (/^### /.test(line)) inActions = line.trim() === '### すぐできる対策';
    else if (theme && inActions && line.startsWith('- ')) theme.lines.push(line.trim());
  }
  return themes.filter((t) => t.lines.length > 0);
}

const idsOf = (lines) => [...new Set(lines.flatMap((l) => [...l.matchAll(FOOTNOTE_REF)].map((m) => m[1])))];

/**
 * 直近のニュースの対策を、新しい記事から最大 MAX_RECAP_THEMES テーマ。同じ出典か同じ行を持つテーマは1回だけ。
 * 1行でも載せられない行（形式・危険な記法・出典がアーカイブに無い）があるテーマは、手順が欠けないようテーマごと落とす。
 * @param {Array<{date: string, markdown: string, items: Array}>} pastArticles
 */
export function collectRecap(pastArticles, dateStr) {
  const out = [];
  const seen = new Set();
  const news = pastArticles
    .filter((a) => withinRecentDays(a.date, dateStr) && parseFrontmatter(a.markdown).frontmatter.kind !== 'column')
    .sort((a, b) => b.date.localeCompare(a.date));
  for (const article of news) {
    const byId = new Map(article.items.map((i) => [i.id, i]));
    for (const theme of themeActions(article.markdown)) {
      if (out.length >= MAX_RECAP_THEMES) return out;
      const usable = theme.lines.every((l) => ACTION_LINE.test(l) && findUnsafeMarkup(l).length === 0 && idsOf([l]).every((id) => byId.has(id)));
      if (!usable) {
        console.warn(`::warning::[column-security] ${article.date}「${theme.title}」の対策は形式か出典を確認できないため、おさらいに載せません`);
        continue;
      }
      const ids = idsOf(theme.lines);
      const keys = [...ids, ...theme.lines.map((l) => l.replace(FOOTNOTE_REF, ''))];
      if (keys.some((k) => seen.has(k))) continue;
      // 載せたテーマの分だけ既出にする（落としたテーマが、別のテーマの枠を塞がないように）
      for (const k of keys) seen.add(k);
      out.push({ title: theme.title, date: article.date, lines: theme.lines, items: ids.map((id) => byId.get(id)) });
    }
  }
  return out;
}

/** 共有の出典ゲートが通してしまう形（脚注のない箇条書き・定義のない脚注）を見つける。 */
export function findColumnProblems(markdown) {
  const { body } = parseFrontmatter(markdown);
  const prose = body.replace(/^\[\^s-[0-9a-f]+\]:.*$/gm, '');
  const problems = findUncitedListItems(prose).map((l) => `脚注のない箇条書き: ${l}`);
  const defined = new Set([...body.matchAll(/^\[\^(s-[0-9a-f]+)\]:/gm)].map((m) => m[1]));
  for (const id of new Set([...prose.matchAll(FOOTNOTE_REF)].map((m) => m[1]))) {
    if (!defined.has(id)) problems.push(`定義のない脚注: ${id}`);
  }
  return problems;
}

const refItem = (key) => {
  const r = COLUMN_REFERENCES[key];
  return { id: makeId(r.url), sourceType: 'reference', ...r, confirmedAt: COLUMN_CONFIRMED_AT };
};

/**
 * @param {object} opts
 * @param {string} opts.dateStr YYYY-MM-DD
 * @param {Array<{date: string, markdown: string, items: Array, columnTopics?: string[]}>} opts.pastArticles 対象日より前の記事
 */
export function buildColumn({ dateStr, pastArticles }) {
  const past = pastArticles.filter((a) => a.date < dateStr);
  const columns = past.filter((a) => a.columnTopics?.length > 0);
  const items = new Map();
  const cite = (e) => {
    const item = refItem(e.ref);
    items.set(item.id, item);
    return `[^${item.id}]`;
  };
  const paragraph = (list) => list.map((e) => `${e.text}${cite(e)}。`).join('');
  const actionList = (list) => ['### すぐできる対策', '', ...list.map((e) => `- ${e.text}${cite(e)}。`)].join('\n');

  const parts = [];
  const used = [];
  const season = seasonFor(dateStr);
  const seasonShown = columns.some((a) => withinRecentDays(a.date, dateStr) && a.columnTopics.includes(season?.key));
  if (season && !seasonShown) {
    parts.push(`## 季節の備え：${season.name}`, paragraph(validSentences(season.sentences, dateStr)), actionList(validSentences(season.actions, dateStr)));
    used.push(season.key);
  }

  const topic = pickTopic(columns);
  used.push(topic.key);
  parts.push(
    `## 手口を知る：${topic.name}`,
    `#### ${topic.casesHeading ?? 'こんな相談が寄せられています'}`,
    paragraph(topic.cases),
    `#### ${topic.question}`,
    paragraph(topic.answers),
    actionList(topic.actions),
  );

  const recap = collectRecap(past, dateStr);
  if (recap.length > 0) {
    parts.push('## 今週の対策おさらい');
    for (const t of recap) {
      for (const item of t.items) items.set(item.id, item);
      parts.push(`#### ${sanitizeThemeTitle(t.title)}（${t.date} 時点の案内・[元の記事](${SITE_BASE}/security/${t.date}/)）`, t.lines.join('\n'));
    }
  }

  if (topic.terms.length > 0) {
    const lines = topic.terms.map((t) => {
      const item = refItem(t.ref);
      items.set(item.id, item);
      return termLine({ ...t, sourceIds: [item.id] });
    });
    parts.push('## 今日の用語', lines.join('\n'));
  }

  const body = parts.join('\n\n');
  const usedIds = new Set([...body.matchAll(FOOTNOTE_REF)].map((m) => m[1]));
  const frontmatter = {
    title: `${dateStr} のセキュリティコラム：${topic.name}`,
    date: dateStr,
    description: [season && used.includes(season.key) ? `季節の備え：${season.name}` : null, `手口を知る：${topic.name}`, recap.length > 0 ? '今週の対策おさらい' : null]
      .filter(Boolean)
      .join(' / '),
    tags: ['セキュリティコラム'],
    themeTitles: [],
    themes: [],
    sourceIds: [...usedIds],
    glossary: [],
    kind: 'column',
    columnTopics: used,
  };
  const head = ['---', ...Object.entries(frontmatter).map(([k, v]) => `${k}: ${JSON.stringify(v)}`), '---', ''].join('\n');
  const markdown = `${head}${body}\n\n${buildFootnoteDefs(usedIds, items)}\n`;
  const archive = { date: dateStr, collectedAt: new Date().toISOString(), items: [], references: [...items.values()].filter((i) => usedIds.has(i.id)) };
  return { frontmatter, markdown, archive };
}
