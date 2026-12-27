#!/usr/bin/env node
/**
 * セキュリティ版コラムを作る。ニュース記事を作れない日に build-security.mjs が呼ぶ。LLM・ネットワークは使わない。
 *
 * 使い方:
 *   node scripts/column-security.mjs [YYYY-MM-DD] --preview=<dir>  # 指定先にだけ出力（手元の確認用。<dir> の見本も過去記事として読む）
 *   node scripts/column-security.mjs [YYYY-MM-DD] --write          # リポジトリに書き出す（build-security.mjs 用。出典検証と復元はそちら）
 */

import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

import { todayJst } from './lib/date.mjs';
import { parseFrontmatter } from './lib/frontmatter.mjs';
import { checkCitations } from './lib/citation-gate.mjs';
import { validateSecurityFrontmatter } from './lib/security-article.mjs';
import { buildColumn, findColumnProblems } from './lib/security-column.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RAW_DIR = join(ROOT, 'data', 'raw-security');
const POSTS_DIR = join(ROOT, 'site', 'src', 'content', 'security');

/** 記事と同じ日のアーカイブの組を読む。読めない日は使わない。 */
async function loadArticles(postsDir, rawDir) {
  let files;
  try {
    files = await readdir(postsDir);
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err; // 過去記事を読めないまま、履歴もおさらいも無いコラムを成功扱いにしない
  }
  const out = [];
  for (const f of files) {
    const date = f.match(/^(\d{4}-\d{2}-\d{2})\.md$/)?.[1];
    if (!date) continue;
    try {
      const markdown = await readFile(join(postsDir, f), 'utf8');
      const archive = JSON.parse(await readFile(join(rawDir, `${date}.json`), 'utf8'));
      const { columnTopics } = parseFrontmatter(markdown).frontmatter;
      out.push({ date, markdown, columnTopics, items: [...(archive.items ?? []), ...(archive.references ?? [])] });
    } catch (err) {
      console.warn(`::warning::[column-security] ${date} の記事を読めないので使いません: ${err.message}`);
    }
  }
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const dateArg = args.find((a) => !a.startsWith('--')) ?? todayJst();
  const preview = args.find((a) => a.startsWith('--preview='))?.slice('--preview='.length);
  const write = args.includes('--write');
  if (Boolean(preview) === write) {
    console.error('--preview=<dir> か --write のどちらか一方を指定してください');
    process.exit(1);
  }

  if (write) {
    // 手で実行しても、公開済みのニュースの記事とアーカイブを上書きしない
    const existing = await readFile(join(POSTS_DIR, `${dateArg}.md`), 'utf8').catch((err) => {
      if (err.code === 'ENOENT') return null;
      throw err; // 読めないだけの記事を「無い」とみなして上書きしない
    });
    if (existing !== null && parseFrontmatter(existing).frontmatter.kind !== 'column') {
      console.error(`${dateArg} には記事があるため、コラムで上書きしません`);
      process.exit(1);
    }
  }

  const pastArticles = await loadArticles(POSTS_DIR, RAW_DIR);
  if (preview) pastArticles.push(...(await loadArticles(resolve(preview), resolve(preview))));
  const { frontmatter, markdown, archive } = buildColumn({ dateStr: dateArg, pastArticles });

  const validIds = new Set(archive.references.map((r) => r.id));
  const gate = checkCitations({ markdown, validIds });
  const problems = [
    ...validateSecurityFrontmatter(frontmatter),
    ...findColumnProblems(markdown),
    ...gate.uncited.map((t) => `脚注のない文: ${t.slice(0, 80)}`),
    ...gate.unresolved.map((id) => `未解決の脚注: ${id}`),
  ];
  if (problems.length > 0) {
    console.error(`コラムを公開できません:\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }

  const rawDir = preview ? resolve(preview) : RAW_DIR;
  const postsDir = preview ? resolve(preview) : POSTS_DIR;
  await mkdir(rawDir, { recursive: true });
  await mkdir(postsDir, { recursive: true });
  await writeFile(join(rawDir, `${dateArg}.json`), JSON.stringify(archive, null, 2) + '\n', 'utf8');
  await writeFile(join(postsDir, `${dateArg}.md`), markdown, 'utf8');
  console.log(`コラムを書き出しました: ${join(postsDir, `${dateArg}.md`)}（出典${archive.references.length}件）`);
}

main().catch((err) => {
  console.error('コラムの生成が失敗しました:', err);
  process.exit(1);
});
