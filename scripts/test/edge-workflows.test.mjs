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
  assert.match(step(yaml, 'Build edge digest article'), /build-edge\.mjs "\$TARGET_DATE" "--edition=\$EDITION" --strict/);
  const commit = step(yaml, 'Commit archive and article');
  // 版ごとの2ファイル（EDITION は edge / physical の選択入力）。当日の2ファイルだけを add する
  assert.match(commit, /data\/raw-\$\{EDITION\}\/\$\{TARGET_DATE\}\.json/);
  assert.match(commit, /site\/src\/content\/\$\{EDITION\}\/\$\{TARGET_DATE\}\.md/);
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


// --- フィジカルAI版（physical）---

test('daily.yml: physical_exists は、記事があって newsStatus が complete / none のときだけ true（incomplete の日は後続の枠で更新する）', async () => {
  const yaml = await read('daily.yml');
  const skip = step(yaml, 'Skip if already generated');
  assert.match(skip, /physical_exists=true/);
  assert.match(skip, /grep -Eq '\^newsStatus: "\(complete\|none\)"'/);
  // 記事ファイルの存在だけでは true にしない（grep の条件と && で結ぶ）
  assert.match(skip, /\[ -f "site\/src\/content\/physical\/\$\{TODAY\}\.md" \] && grep/);
  assert.match(step(yaml, 'Authenticate to Google Cloud (WIF)'), /physical_exists != 'true'/);
});

test('daily.yml: フィジカルAI版のビルドは physical_exists で判定し、continue-on-error を付けず、他の版と別の上限を持つ', async () => {
  const yaml = await read('daily.yml');
  const build = step(yaml, 'Build physical digest article（失敗しても他の版の生成・公開は止めない）');
  assert.match(build, /physical_exists != 'true'/);
  assert.match(build, /timeout-minutes: 12/);
  assert.match(build, /node scripts\/build-edge\.mjs --edition=physical/);
  assert.ok(!/continue-on-error:\s*true/.test(build));
});

test('daily.yml: フィジカルAI版の失敗 Issue は generate で起票するが閉じない。ニュースの状態を deploy に渡し、デプロイ成功後にだけ、complete / none で閉じる', async () => {
  const yaml = await read('daily.yml');
  const track = step(yaml, 'Track physical digest news state');
  assert.match(track, /id: physical_state/);
  assert.match(track, /continue-on-error:\s*true/);
  assert.match(track, /gh issue create/);
  assert.ok(!/gh issue close/.test(track), 'generate では閉じない（デプロイの成功前に閉じない）');
  assert.match(yaml, /physical_state: \$\{\{ steps\.physical_state\.outputs\.state \}\}/);
  const close = step(yaml, 'Close physical digest failure issue if resolved');
  assert.match(close, /physical_state == 'complete' \|\| needs\.generate\.outputs\.physical_state == 'none'/);
  assert.ok(!/physical_state == 'incomplete'/.test(close) && !/physical_state == 'missing'/.test(close));
  assert.match(close, /gh issue close/);
  // 閉じるステップは deploy ジョブの中で、デプロイの後に置く（deploy 成功後）
  assert.ok(yaml.indexOf('Close physical digest failure issue if resolved') > yaml.indexOf('uses: actions/deploy-pages@v4'));
  const deployJob = yaml.slice(yaml.indexOf('\n  deploy:'));
  assert.match(deployJob, /issues: write/);
});

test('daily.yml: フィジカルAI版のパスをコミットに含め、ジョブ全体の timeout-minutes を持つ（ステップ単位の上限の合計より大きい）', async () => {
  const yaml = await read('daily.yml');
  assert.match(step(yaml, 'Commit archive, article and images'), /data\/raw-physical site\/src\/content\/physical/);
  const m = yaml.match(/\n  generate:\n    runs-on: ubuntu-latest\n    [^\n]*\n    timeout-minutes: (\d+)/);
  assert.ok(m && Number(m[1]) >= 12 * 3, 'ジョブ全体の上限が、各版のステップの上限の合計以上');
});

test('edge-rebuild.yml: edition 入力（edge / physical）を受け、保存先・コミット・Issue の題名が版で切り替わる', async () => {
  const yaml = await read('edge-rebuild.yml');
  assert.match(yaml, /edition:\n {8}description:[^\n]*\n {8}required: false\n {8}type: choice\n {8}options: \[edge, physical\]\n {8}default: edge/);
  assert.match(step(yaml, 'Commit archive and article'), /data\/raw-\$\{EDITION\}\/\$\{TARGET_DATE\}\.json" "site\/src\/content\/\$\{EDITION\}\/\$\{TARGET_DATE\}\.md/);
  assert.match(step(yaml, 'Check article exists'), /フィジカルAI版生成失敗/);
  assert.match(step(yaml, 'Close edge digest failure issue if resolved'), /ISSUE_TITLE/);
});

test('edge-rebuild.yml: physical の手動再生成は、ニュースを確定できなかった記事（incomplete）をコミット・デプロイせずに失敗させる。解決済みの判定は newsStatus', async () => {
  const yaml = await read('edge-rebuild.yml');
  const req = step(yaml, 'Require resolved news (physical)');
  assert.match(req, /inputs\.edition == 'physical'/);
  assert.match(req, /exit 1/);
  // コミットより前に置く（失敗ならコミット・デプロイに進まない）
  assert.ok(yaml.indexOf('Require resolved news (physical)') < yaml.indexOf('- name: Commit archive and article'));
  assert.match(step(yaml, 'Check article exists'), /grep -Eq '\^newsStatus: "\(complete\|none\)"'/);
});


// --- Decision 2 ゲート（採点）---

test('採点ゲート: daily.yml と edge-rebuild.yml の edge ビルドは DECISION_GATE_MODE: shadow を明示し、2か所で揃っている（on にしない。切り替えは PR 2）', async () => {
  const daily = step(await read('daily.yml'), 'Build edge digest article（失敗しても他の版の生成・公開は止めない）');
  const rebuild = step(await read('edge-rebuild.yml'), 'Build edge digest article');
  for (const [name, text] of [['daily.yml', daily], ['edge-rebuild.yml', rebuild]]) {
    assert.match(text, /DECISION_GATE_MODE:\s*shadow\b/, `${name}: shadow を明示`);
    assert.ok(!/DECISION_GATE_MODE:\s*(on|"on"|'on')\s*$/m.test(text), `${name}: on にしない`);
  }
  // 他の版のビルドステップには付けない（edge 以外にゲートの設定を漏らさない）
  const care = step(await read('daily.yml'), 'Build care hack article（失敗しても本体の生成・公開は止めない）');
  assert.ok(!/DECISION_GATE_MODE/.test(care));
});

test('decision-gate-check.yml: 手動実行（workflow_dispatch）だけで、WIF で認証して check-decision-gate.mjs を実行する。公開・コミット・Issue 操作を持たない', async () => {
  const yaml = await read('decision-gate-check.yml');
  assert.match(yaml, /on:\s*\n\s+workflow_dispatch:/);
  assert.ok(!/schedule:|push:|pull_request/.test(yaml), '手動実行以外で起動しない');
  assert.match(yaml, /id-token:\s*write/);
  assert.match(yaml, /contents:\s*read/);
  assert.match(yaml, /google-github-actions\/auth@v3/);
  assert.match(yaml, /service_account:\s*ai-notebot-ci@ai-notebot-yh\.iam\.gserviceaccount\.com/);
  assert.match(yaml, /node scripts\/check-decision-gate\.mjs/);
  assert.match(yaml, /GEMINI_ACCESS_TOKEN:\s*\$\{\{ steps\.auth\.outputs\.access_token \}\}/);
  assert.ok(!/git (push|commit|add)|gh (issue|pr|workflow)|pages:\s*write|contents:\s*write|deploy-pages|upload-pages/.test(yaml), '公開処理・書き込みを持たない');
});

/** ステップの `env:` マッピング（子のキー: 値の行）だけを取り出す。`env:` の次の、より浅いインデントの行（run: など）で終わる。 */
function envMapping(stepText) {
  const lines = stepText.split('\n');
  const start = lines.findIndex((l) => /^\s+env:\s*$/.test(l));
  assert.ok(start >= 0, 'env: がある');
  const envIndent = lines[start].match(/^ */)[0].length;
  const out = {};
  for (const l of lines.slice(start + 1)) {
    if (l.trim() === '' || l.trim().startsWith('#')) continue;
    const indent = l.match(/^ */)[0].length;
    if (indent <= envIndent) break; // env の外（次のキー・次のステップ）
    const m = l.trim().match(/^([A-Za-z_][A-Za-z0-9_]*):\s*(.*)$/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

test('envMapping: env: の外（run: の後ろの複数行など）の行は、env のキーに数えない', () => {
  const text = `      - name: x
        run: node a.mjs
        env:
          A: "1"
          # コメント
          B: shadow
        timeout-minutes: 5
          DECISION_GATE_MODE: shadow`;
  assert.deepEqual(envMapping(text), { A: '"1"', B: 'shadow' });
});

test('採点ゲート: DECISION_GATE_MODE: shadow は、ステップの env マッピングの中にあり（GCP_PROJECT と同じ階層）、DECISION_GATE_DEADLINE_MS を混ぜない', async () => {
  const daily = step(await read('daily.yml'), 'Build edge digest article（失敗しても他の版の生成・公開は止めない）');
  const rebuild = step(await read('edge-rebuild.yml'), 'Build edge digest article');
  for (const [name, text] of [['daily.yml', daily], ['edge-rebuild.yml', rebuild]]) {
    const env = envMapping(text);
    assert.equal(env.DECISION_GATE_MODE, 'shadow', `${name}: env の中で shadow`);
    assert.equal(env.GCP_PROJECT, 'ai-notebot-yh', `${name}: 同じ env マッピング`);
    assert.ok(!('DECISION_GATE_DEADLINE_MS' in env) && !/DECISION_GATE_DEADLINE_MS/.test(text), `${name}: 本番に期限の上書きを混ぜない`);
  }
});

test('decision-gate-check.yml: checkout・setup-node・WIF（token_format: access_token）・GCP_PROJECT（無いと requireProject が失敗する）を持つ', async () => {
  const yaml = await read('decision-gate-check.yml');
  assert.match(yaml, /actions\/checkout@v4/);
  assert.match(yaml, /actions\/setup-node@v4/);
  assert.match(yaml, /token_format:\s*access_token/);
  assert.match(yaml, /workload_identity_provider:\s*projects\/297750025000\/locations\/global\/workloadIdentityPools\/github\/providers\/github-actions/);
  const run = step(yaml, 'Score one fixed candidate with Decision 2');
  assert.match(run, /GCP_PROJECT:\s*ai-notebot-yh/);
  assert.match(run, /GEMINI_ACCESS_TOKEN:/);
});

test('daily.yml: セキュリティ版はコラムだけでは生成済みにせず、失敗 Issue はニュースのデプロイ後に閉じる', async () => {
  const yaml = await read('daily.yml');
  assert.match(step(yaml, 'Skip if already generated'), /! grep -q '\^kind: "column"' "site\/src\/content\/security\//);
  const track = step(yaml, 'Track security digest generation failure');
  assert.match(track, /--state all/);
  assert.ok(!/gh issue close/.test(track), '生成ジョブでは閉じない');
  const deploy = yaml.slice(yaml.indexOf('\n  deploy:'));
  assert.match(step(deploy, 'Close security digest failure issue if resolved'), /security_state == 'news'/);
});
