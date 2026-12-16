#!/usr/bin/env node
/**
 * 独立版「毎日のローカルAI・フィジカルAI」のオーケストレータ。collect-edge → curate-edge →
 * validate-citations(--type=edge) を順に実行する。どこかで失敗（または時間超過）しても、既定では exit 0 で終わる
 * （他の版の生成・公開を止めないため）。サイレント失敗にはせず、::warning:: アノテーションで理由を出す。
 * 失敗時は実行前の状態（その日のアーカイブと記事のペア）に復元する。仕組みはセキュリティ版（build-security.mjs）と共通。
 *
 * `--strict` を付けると失敗時に exit 1（独立版だけを再生成する edge-rebuild.yml 向け）。
 * 復元自体が失敗した場合は、公開済みデータが欠損しうるため strict でなくても exit 1
 * （ワークフローは、この終了コードでビルド・コミットを止める。continue-on-error を付けないこと）。
 *
 * 使い方: GEMINI_ACCESS_TOKEN=... node scripts/build-edge.mjs [YYYY-MM-DD] [--strict]
 */

import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

import { todayJst } from './lib/date.mjs';
import { runPipeline } from './lib/orchestrate.mjs';
import { EDITIONS, editionFromArgv } from './lib/edge-editions.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// 収集（要約の補強を含む）＋選定＋記事生成（最大4テーマ×最大3回の再生成）＋検証の合計
const TIME_BUDGET_MS = 8 * 60 * 1000;
// フィジカルAI版は、構成案（90秒）とニュース（5分）の枠を別に持つため、収集・検証を含めて余裕を持たせる（ステップの timeout は12分）
const PHYSICAL_TIME_BUDGET_MS = 10.5 * 60 * 1000;

/** 復元の対象。その日のアーカイブと記事を必ず同じスナップショットとして扱う */
export function edgePaths(dateArg, edition = EDITIONS.edge) {
  return [
    join(ROOT, 'data', edition.rawDirName, `${dateArg}.json`),
    join(ROOT, 'site', 'src', 'content', edition.contentDirName, `${dateArg}.md`),
  ];
}

async function main() {
  const args = process.argv.slice(2);
  const strict = args.includes('--strict');
  let edition;
  try {
    edition = editionFromArgv(args);
  } catch (err) {
    // 版の指定ミスは、他の版を止めないための「失敗しても exit 0」の対象にしない（黙って何もしない状態を避ける）
    console.error(err.message);
    process.exit(1);
  }
  const dateArg = args.find((a) => !a.startsWith('--')) ?? todayJst();
  const failExitCode = strict ? 1 : 0;

  console.log(`独立版（${edition.label}）の記事生成を開始します（対象日: ${dateArg}）`);

  const script = (name) => join(ROOT, 'scripts', name);
  const skip = `本日の${edition.skipLabel}の更新はスキップします（対象日: ${dateArg}）。`;
  const result = await runPipeline({
    label: 'build-edge',
    cwd: ROOT,
    paths: edgePaths(dateArg, edition),
    backupPrefix: 'ai-notebot-edge-backup-',
    timeoutMs: edition.proposalPolicy === 'daily' ? PHYSICAL_TIME_BUDGET_MS : TIME_BUDGET_MS,
    steps: [
      { args: [script('collect-edge.mjs'), dateArg, `--edition=${edition.key}`], failMessage: `収集に失敗しました。${skip}` },
      { args: [script('curate-edge.mjs'), dateArg, `--edition=${edition.key}`], failMessage: `記事生成に失敗しました。${skip}` },
      { args: [script('validate-citations.mjs'), dateArg, `--type=${edition.validateType}`], failMessage: `出典検証に失敗しました。${skip}` },
    ],
  });
  if (!result.ok) process.exit(result.restoreFailed ? 1 : failExitCode);

  console.log(`独立版（${edition.label}）の記事生成が完了しました（対象日: ${dateArg}）`);
  process.exit(0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((err) => {
    console.warn(`::warning::[build-edge] 予期しないエラーが発生しました: ${err.message}`);
    process.exit(process.argv.includes('--strict') ? 1 : 0);
  });
}
