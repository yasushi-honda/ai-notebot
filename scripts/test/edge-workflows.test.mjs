/**
 * 独立版のワークフロー設定の回帰テスト（YAML パーサを持たないため、構造を文字列で検査する）。
 * 実機の run では確認しにくい、「独立版だけが未生成の日の再試行」と「復元失敗でビルド・コミットしない」を固定する。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (name) => readFile(join(ROOT, '.github', 'workflows', name), 'utf8');

/** `- name: <name>` から次のステップ（`      - name:` / `      - uses:`）の直前までを取り出す */
function step(yaml, name) {
  const start = yaml.indexOf(`- name: ${name}`);
  assert.ok(start >= 0, `ステップが見つかりません: ${name}`);
  const rest = yaml.slice(start + 1);
  const next = rest.search(/\n {6}- (name|uses):/);
  return yaml.slice(start, next < 0 ? undefined : start + 1 + next);
}

test('daily.yml: edge_exists を判定し、WIF 認証の if にも含める（独立版だけが未生成の日にトークンを得る）', async () => {
  const yaml = await read('daily.yml');
  assert.match(step(yaml, 'Skip if already generated'), /edge_exists=true/);
  assert.match(step(yaml, 'Authenticate to Google Cloud \\(WIF\\)'.replace(/\\/g, '')), /edge_exists != 'true'/);
});

test('daily.yml: 独立版のビルドは edge_exists で判定し、continue-on-error を付けない（復元失敗でビルド・コミットしない）', async () => {
  const yaml = await read('daily.yml');
  const build = step(yaml, 'Build edge digest article（失敗しても他の版の生成・公開は止めない）');
  assert.match(build, /edge_exists != 'true'/);
  assert.match(build, /timeout-minutes: 12/);
  assert.match(build, /node scripts\/build-edge\.mjs/);
  assert.ok(!/continue-on-error:\s*true/.test(build), '復元に失敗して exit 1 になったジョブを続行させない');
});

test('daily.yml: 失敗 Issue の起票は continue-on-error、コミットは存在確認つきで独立版のパスを含む', async () => {
  const yaml = await read('daily.yml');
  assert.match(step(yaml, 'Track edge digest generation failure'), /continue-on-error:\s*true/);
  const commit = step(yaml, 'Commit archive, article and images');
  assert.match(commit, /if \[ -e "\$p" \]; then git add "\$p"; fi/);
  assert.match(commit, /data\/raw-edge/);
  assert.match(commit, /site\/src\/content\/edge/);
});

test('daily.yml: 他の版のステップの条件は変えていない', async () => {
  const yaml = await read('daily.yml');
  assert.match(step(yaml, 'Collect sources'), /posts_exists != 'true'/);
  assert.match(step(yaml, 'Build care hack article（失敗しても本体の生成・公開は止めない）'), /care_exists != 'true'/);
  assert.match(step(yaml, 'Build security digest article（失敗しても本体の生成・公開は止めない）'), /security_exists != 'true'/);
});

test('edge-rebuild.yml: 共有キュー（daily-digest・queue: max）、最新 main への同期（FETCH_HEAD）、--strict、コミットは2ファイルに限定', async () => {
  const yaml = await read('edge-rebuild.yml');
  assert.match(yaml, /group: daily-digest/);
  assert.match(yaml, /cancel-in-progress: false/);
  assert.match(yaml, /queue: max/);
  assert.match(step(yaml, 'Sync to latest main'), /git reset --hard FETCH_HEAD/);
  assert.match(step(yaml, 'Build edge digest article'), /build-edge\.mjs "\$TARGET_DATE" --strict/);
  const commit = step(yaml, 'Commit archive and article');
  assert.match(commit, /data\/raw-edge\/\$\{TARGET_DATE\}\.json/);
  assert.match(commit, /site\/src\/content\/edge\/\$\{TARGET_DATE\}\.md/);
  assert.ok(!/git add (-A|\.)/.test(commit), '他の版・他の日付を巻き込まない');
});

test('edge-rebuild.yml: 日付は存在する暦日か検査してから使う。push が拒否されたら最新 main からの再実行を促して失敗する', async () => {
  const yaml = await read('edge-rebuild.yml');
  assert.match(step(yaml, 'Resolve target date'), /date -u -d "\$TARGET_DATE" \+%F/);
  assert.match(step(yaml, 'Commit archive and article'), /push が拒否されました/);
});

test('daily.yml: 独立版だけが消費者の日は、認証の失敗で他の版の公開を止めない（continue-on-error の条件）', async () => {
  const yaml = await read('daily.yml');
  const auth = step(yaml, 'Authenticate to Google Cloud (WIF)');
  assert.match(auth, /continue-on-error: \$\{\{ steps\.check_existing\.outputs\.posts_exists == 'true' && steps\.check_existing\.outputs\.care_exists == 'true' && steps\.check_existing\.outputs\.security_exists == 'true' \}\}/);
});

test('edge-rebuild.yml: 失敗 Issue はデプロイ成功後（deploy ジョブ）に閉じる。generate ジョブでは閉じない', async () => {
  const yaml = await read('edge-rebuild.yml');
  const deployIdx = yaml.indexOf('\n  deploy:');
  assert.ok(deployIdx > 0);
  const generatePart = yaml.slice(0, deployIdx);
  const deployPart = yaml.slice(deployIdx);
  assert.ok(!/gh issue close/.test(generatePart), 'generate ジョブで Issue を閉じない');
  assert.match(deployPart, /gh issue close/);
  assert.match(step(deployPart, 'Close edge digest failure issue if resolved'), /continue-on-error: true/);
  assert.match(deployPart, /issues: write/);
  assert.ok(deployPart.indexOf('Deploy to GitHub Pages') < deployPart.indexOf('Close edge digest failure issue if resolved'));
});

test('edge-rebuild.yml: main 以外のブランチからの手動実行は受け付けない。未来の日付は拒否する', async () => {
  const yaml = await read('edge-rebuild.yml');
  assert.match(yaml, /generate:\n(?: {4}#.*\n)+ {4}if: \$\{\{ github\.ref == 'refs\/heads\/main' \}\}/);
  const resolve = step(yaml, 'Resolve target date');
  assert.match(resolve, /"\$TARGET_DATE" > "\$\(TZ=Asia\/Tokyo date \+%F\)"/);
  assert.match(resolve, /未来の日付は指定できません/);
});
