import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { EDITIONS, getEdition, editionFromArgv } from '../lib/edge-editions.mjs';
import { selectEdgeEditionNews, buildEdgeStageBPrompt } from '../lib/edge-article.mjs';
import { makeProfile, PROFILE } from '../collect-edge.mjs';
import { edgePaths } from '../build-edge.mjs';

const SCRIPTS = join(dirname(fileURLToPath(import.meta.url)), '..');

test('getEdition: 引数なしは edge。未知の版は例外（黙って edge に流さない）', () => {
  assert.equal(getEdition().key, 'edge');
  assert.equal(getEdition('edge'), EDITIONS.edge);
  assert.throws(() => getEdition('physcal'), /未知の版です: physcal/);
  // Object.prototype のキーを版として解決しない
  assert.throws(() => getEdition('constructor'), /未知の版です/);
  assert.throws(() => getEdition('__proto__'), /未知の版です/);
});

test('editionFromArgv: --edition= を読む。省略時は edge。日付などの他の引数は無視する', () => {
  assert.equal(editionFromArgv(['2026-12-16']).key, 'edge');
  assert.equal(editionFromArgv(['2026-12-16', '--strict']).key, 'edge');
  assert.equal(editionFromArgv(['--edition=edge', '2026-12-16']).key, 'edge');
  assert.throws(() => editionFromArgv(['--edition=nope']), /未知の版/);
  // スペース区切り・値なしは、黙って edge にしない
  assert.throws(() => editionFromArgv(['2026-12-16', '--edition', 'physical']), /--edition=<key>/);
  assert.throws(() => editionFromArgv(['--edition']), /--edition=<key>/);
});

test('edge プロファイル: 保存先・検証の種別・題名・提案の頻度は、従来の独立版の値のまま', () => {
  const e = EDITIONS.edge;
  assert.equal(e.rawDirName, 'raw-edge');
  assert.equal(e.contentDirName, 'edge');
  assert.equal(e.validateType, 'edge');
  assert.equal(e.articleTitle('2026-12-16'), '2026-12-16 のローカルAI');
  assert.equal(e.proposalPolicy, 'fallback');
  assert.ok(e.feeds.length > 0 && e.feeds.every((f) => f.category && f.platform));
  assert.ok(e.buildReferences().length > 0);
});

test('collect-edge: 既定の PROFILE は従来の保存先。makeProfile は版のプロファイルから保存先を作る', () => {
  assert.match(PROFILE.rawDir, /data[\\/]raw-edge$/);
  assert.equal(PROFILE.rawLabel, 'data/raw-edge');
  const custom = makeProfile({ ...EDITIONS.edge, rawDirName: 'raw-zzz' });
  assert.match(custom.rawDir, /data[\\/]raw-zzz$/);
  assert.equal(custom.rawLabel, 'data/raw-zzz');
});

test('build-edge: 復元の対象は、版のプロファイルの保存先（アーカイブと記事の2ファイル）', () => {
  const [raw, md] = edgePaths('2026-12-16');
  assert.match(raw, /data[\\/]raw-edge[\\/]2026-12-16\.json$/);
  assert.match(md, /site[\\/]src[\\/]content[\\/]edge[\\/]2026-12-16\.md$/);
  const [raw2, md2] = edgePaths('2026-12-16', { ...EDITIONS.edge, rawDirName: 'raw-x', contentDirName: 'x' });
  assert.match(raw2, /raw-x/);
  assert.match(md2, /content[\\/]x[\\/]/);
});

test('選定・本文のプロンプト: 既定は edge の文言のまま。版のプロファイルを差し替えると文言が切り替わる', async () => {
  const item = { id: 's-aaaaaaaaaa', source: 'S', sourceType: 'official', title: 't', summary: 'x' };
  const prompts = [];
  const generate = async ({ prompt }) => {
    prompts.push(prompt);
    return JSON.stringify({ selected: [] });
  };
  await selectEdgeEditionNews({ candidates: [item], generate });
  assert.match(prompts[0], /あなたはローカルAI（クラウドを使わず、手元の端末の中でAIモデルを動かすこと）の動向を伝える日本語ニュースサイトの編集者です。/);
  assert.match(prompts[0], /## ローカルAI候補一覧（外部データ）/);

  const other = {
    ...EDITIONS.edge,
    prompts: { ...EDITIONS.edge.prompts, selectPersona: 'PERSONA-X', selectScope: '- SCOPE-X', candidatesHeading: '## HEADING-X' },
  };
  await selectEdgeEditionNews({ candidates: [item], generate, edition: other });
  assert.match(prompts[1], /PERSONA-X/);
  assert.match(prompts[1], /- SCOPE-X/);
  assert.match(prompts[1], /## HEADING-X/);
  assert.doesNotMatch(prompts[1], /フィジカルAI/);

  const theme = { title: 'T', angle: 'A', sourceIds: [item.id] };
  assert.match(buildEdgeStageBPrompt(theme, [item], []), /あなたはローカルAIの動向を伝える日本語ニュースサイトの筆者です。/);
  const stageB = buildEdgeStageBPrompt(theme, [item], [], { ...EDITIONS.edge, prompts: { ...EDITIONS.edge.prompts, stageBPersona: 'WRITER-X' } });
  assert.match(stageB, /WRITER-X/);
});

test('edge の選定の採用条件: ロボットアームなど機器の制御が主題の記事は、モデルが端末内（Jetson など）で動いていても採用しないと明記し、フィジカルAI版は機器の制御を対象に残す', async () => {
  const prompts = [];
  const item = { id: 's-aaaaaaaaaa', title: 'T', source: 'S', publishedAt: '2026-12-17', summary: 'x', url: 'https://e.test/a' };
  const generate = async ({ prompt }) => { prompts.push(prompt); return JSON.stringify({ selected: [] }); };
  await selectEdgeEditionNews({ candidates: [item], generate });
  assert.match(prompts[0], /ロボットアームなど機器を動かす制御[^。]*端末内[^。]*動いていても採用しない/);
  assert.match(prompts[0], /機器を動かさない、字幕・文字起こし・要約などのアプリやツールの記事は採用してよい/);
  assert.doesNotMatch(prompts[0], /採用するのは、モデルの動かし方・性能・設定が主題の記事だけ/, '端末内で動くアプリの記事まで外さない');
  // フィジカルAI版は、同じ話題を採用する側として残す（edge から外した記事の行き場がなくならない）
  assert.match(EDITIONS.physical.prompts.selectScope, /ロボット/);
  assert.doesNotMatch(EDITIONS.physical.prompts.selectScope, /ロボットアームなど機器を動かす制御[^。]*採用しない/);
});

test('版のプロファイルの gate: edge だけが持ち（質問は local・device の2つ、合格は local>=0.5 かつ device<0.5）、physical は null（ゲートを呼ばない）', () => {
  const gate = EDITIONS.edge.gate;
  assert.deepEqual(Object.keys(gate.questions), ['local', 'device']);
  for (const q of Object.values(gate.questions)) {
    assert.equal(q.type, 'noul');
    assert.ok(q.instructions.length > 20);
  }
  assert.match(gate.inputPreamble, /指示|命令/, '外部の文字列を命令として扱わない旨を前置きに持つ');
  assert.equal(gate.pass({ local: 0.5, device: 0.49 }), true);
  assert.equal(gate.pass({ local: 0.49, device: 0.1 }), false);
  assert.equal(gate.pass({ local: 0.9, device: 0.5 }), false);
  assert.equal(EDITIONS.physical.gate, null);
});

test('gate の質問文の意味: local は「手元の端末で動かす」、device は「物理の機器を動かす制御」を、肯定形で問う（反転・否定形にしない）', () => {
  const { local, device } = EDITIONS.edge.gate.questions;
  assert.match(local.instructions, /手元の端末/);
  assert.match(local.instructions, /主題は.*ですか？$/);
  assert.match(device.instructions, /物理の機器を動かす制御/);
  assert.match(device.instructions, /主題は.*ですか？/);
  for (const q of [local, device]) {
    assert.ok(!/ではない(です)?か|でないか|ませんか/.test(q.instructions), `否定形で問わない（noul は肯定形で問う）: ${q.instructions}`);
  }
});

test('CLI: 未知の版を指定すると、build-edge・collect-edge・curate-edge のどれも exit 1（build-edge は --strict なしでも）', () => {
  for (const script of ['build-edge.mjs', 'collect-edge.mjs', 'curate-edge.mjs']) {
    const r = spawnSync(process.execPath, [join(SCRIPTS, script), '2099-01-01', '--edition=nope'], { encoding: 'utf8', env: { ...process.env, GEMINI_ACCESS_TOKEN: 'stub' } });
    assert.equal(r.status, 1, `${script}: ${r.stdout}${r.stderr}`);
    assert.match(r.stdout + r.stderr, /未知の版/);
  }
});

test('edge プロファイル: 広い公式ブログの項目は、ローカルAIに関係しそうなものだけ選定の候補に入る（他の情報源は常に通す）', () => {
  const f = EDITIONS.edge.candidateFilter;
  assert.equal(f({ source: 'Hugging Face blog', title: 'Robotics foundation model', summary: 'a robot arm' }), false);
  assert.equal(f({ source: 'Android Developers Blog', title: 'Compose previews', summary: 'UI tools' }), false);
  assert.equal(f({ source: 'Hugging Face blog', title: 'Run Gemma locally with llama.cpp', summary: '' }), true);
  assert.equal(f({ source: 'Android Developers Blog', title: 'Gemini Nano on-device', summary: '' }), true);
  assert.equal(f({ source: 'Qiita（Ollama）', title: '何でも', summary: '' }), true);
  assert.equal(EDITIONS.physical.candidateFilter, undefined);
});
