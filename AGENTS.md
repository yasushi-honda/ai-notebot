# ai-notebot

毎日 AI 関連のニュース・ハック・話題を収集し、出典を脚注で紐付けた日本語ブログ記事を自動生成・公開するプロジェクト。

## アーキテクチャ

```
collect.mjs (RSS/HN/arXiv/GitHub) → data/raw/YYYY-MM-DD.json
    ↓
curate.mjs (Vertex AI gemini-3.5-flash-lite) → site/src/content/posts/YYYY-MM-DD.md
    ↓
validate-citations.mjs (脚注が data/raw に解決するか機械検証。1件でも未解決なら exit 1)
    ↓
images.mjs (Vertex AI gemini-3.1-flash-lite-image で hero.jpg 1枚) → site/public/images/YYYY-MM-DD/
    ↓
Astro build → dist/ → GitHub Pages
```

`data/raw/*.json` が唯一のファクト源。記事本文の全主張は `[^s-<id>]` 形式の脚注でこの JSON の
エントリに紐付く。未解決の脚注が1件でもあればビルドを失敗させ、ハルシネーションを含む記事を
公開しない設計（詳細: `docs/adr/`）。

### 週刊AIトレンドまとめ（別枠パイプライン、AIトレンド版のみ対象）

```
weekly.yml（毎週日曜08:30/09:30/10:30 JSTの3回cron、daily.ymlとconcurrency.group=daily-digestを共用。
  11時を過ぎると遅すぎるとの運用要件により2026-09-27に11:07単発から前倒し・複数化。詳細:
  docs/adr/adr-2026-09-14-schedule-reliability.md）
  curate-weekly.mjs（対象週=公開日の前日から遡って直近7日分。cronは日曜のみ発火するため
    通常は前日曜〜土曜になるが、weeklyWindow()自体は曜日非依存。手動実行で日曜以外を
    指定するとweekStartも日曜以外になり警告が出る）の site/src/content/posts/<date>.md の
    frontmatter sourceIds だけを候補プールにする。data/raw全件は見ない）
    → site/src/content/weekly/<weekStart>.md（スラッグは公開日ではなく週の開始日）
  validate-citations.mjs --type=weekly（weeklyWindow()で対象7日を再計算しvalidIdsをunion）
```

末尾には、セキュリティの「手口の解説」を台帳（`lib/security-column-topics.mjs`）から機械で1件足す（2027-01-03 公開号から。参照は `data/raw-weekly/`）。

実在する日次記事が5日未満の週は生成を中止する（安全側フェイルセーフ）。hero画像は新規生成
せず、その週で実際に生成済みのhero.jpgを1枚OGP用に使い回す。詳細:
`docs/adr/adr-2026-09-14-weekly-digest.md`。

### 介護版「今日のAI活用ハック」（別枠パイプライン）

```
build-care.mjs（オーケストレータ。失敗しても本体の生成・公開は止めず、常に exit 0）
  ├─ collect-care.mjs (Vertex AI Google検索グラウンディング → 介護DXテーマを調査・出典を
  │    到達性検証) → data/raw-care/YYYY-MM-DD.json
  ├─ curate-care.mjs (グラウンディングなし・responseSchemaのみ。data/raw-care だけを材料に
  │    構造化生成 + style-guardでAIっぽい表現を検査)
  │    → site/src/content/care/YYYY-MM-DD.md
  └─ validate-citations.mjs --type=care（AIトレンド版と共有のゲート。テーブル免除なし）
    ↓
Astro build → dist/ → GitHub Pages（/care/YYYY-MM-DD/）
```

Google検索グラウンディングと `responseSchema` 構造化出力は同一リクエストで併用できない
（Vertex AI公式仕様）ため2段階に分離している。詳細: `docs/adr/adr-2026-09-11-care-hack-grounded-research.md`。

### セキュリティ版「毎日のセキュリティニュース」（別枠パイプライン）

```
build-security.mjs（オーケストレータ。失敗・時間超過しても本体の生成・公開は止めず、常に exit 0。復元失敗のみ exit 1）
  ├─ collect-security.mjs (RSS 13本 → 要約が短い項目は元ページ本文で補強) → data/raw-security/YYYY-MM-DD.json
  ├─ curate-security.mjs (AI版と同じ Stage A/B。Stage B が本文＋対策＋用語を構造化して返し、検証して組み立てる)
  │    → site/src/content/security/YYYY-MM-DD.md（frontmatter の glossary が用語集ページの元データ）
  └─ validate-citations.mjs --type=security（AI版と共有のゲート。テーブル免除は「今日のトピック」のみ）
    ↓
Astro build → /security/YYYY-MM-DD/ と /security/glossary/（全記事の用語を五十音順に集約）
```

ニュース記事を作れない日（候補4件以下・収集や生成の失敗）は、`build-security.mjs` が**コラム**（`column-security.mjs`、LLM なし）を同じ URL に出し、
後の定時枠でニュースを作れたら置き換える。台帳 `lib/security-column-topics.mjs` の文は、公式ページの本文を読んで確認し、根拠の引用を `quote` に残すこと。
詳細: `docs/adr/adr-2026-10-29-security-digest.md` §10。

収集・記事生成・オーケストレーションは AI版・介護版と共通部品（`scripts/lib/collect-core.mjs` / `digest-curation.mjs` /
`orchestrate.mjs`）を使い、版ごとにプロファイルだけを持つ。対策は出典に書かれた読者向けの行動だけ。用語は固定辞書（`lib/security-glossary.mjs`）の語のうち記事本文に
出てきたものを、その文の脚注つきで載せる（LLM に定義を書かせない）。詳細: `docs/adr/adr-2026-10-29-security-digest.md`。

### ローカルAI版「毎日のローカルAI」（別枠パイプライン。2026-12-16 にフィジカルAI版を分離し、ローカルAIだけに絞った）

```
build-edge.mjs（オーケストレータ。失敗・時間超過しても他の版は止めず、常に exit 0。復元失敗のみ exit 1）
  ├─ collect-edge.mjs (公式・メディア＋Zenn/Qiita の RSS 12本 → 要約を補強。Hugging Face・Apple ML・Android の広い公式ブログはローカルAIに関係しそうな項目だけを候補にする) → data/raw-edge/YYYY-MM-DD.json
  │    （参照カタログ references とフィードごとの取得状態 feedStatus も保存。収集が健全でない日は失敗）
  ├─ curate-edge.mjs
  │    ├─ ニュース記事: 選定（最大12件）→ Stage A（1〜4テーマ）→ Stage B。全文に脚注
  │    └─ 提案記事: 選定が正常に0件の日。事実は references から脚注つきで機械描画、アイデアは frontmatter の proposal
  │    → site/src/content/edge/YYYY-MM-DD.md
  └─ validate-citations.mjs --type=edge（AI版と共有のゲート。変更していない）
    ↓
Astro build → /edge/YYYY-MM-DD/（proposal はページのテンプレートが「AIからの提案（出典なし・未検証）」の囲みで描画）
```

「ニュースが無い」と「取得できなかった」を取り違えないため、取得の健全性（3本以上・2サービス以上・公式/メディア2本以上・対象日の始まりまで遡れるフィードが過半数）を
満たさない日は、提案にも流さず記事を作らない。外部の文字列は全段で隔離して渡す。独立版だけを再生成するときは
`gh workflow run edge-rebuild.yml -f date=YYYY-MM-DD`（他の版は変更されない）。
詳細: `docs/adr/adr-2026-12-16-edge-edition.md`。

採用判定の前段に、Decision 2（`gemini-decision-2`、Preview）の採点ゲートを置ける（`lib/decision-gate.mjs`。質問・合格条件は `edge-editions.mjs` の `gate`、edge のみ。physical は `null`）。
環境変数 `DECISION_GATE_MODE`: `off`（既定。未設定・無効値も off）/ `shadow`（採点して記録するだけ。記事は変えない。CI の edge ビルドはこれを明示）/ `on`（不合格を選定から外す。別 PR で切り替え）。
失敗・期限超過（45 秒。`DECISION_GATE_DEADLINE_MS`）・合格ゼロでは、絞り込まず全候補を選定に渡す。権限の確認は `gh workflow run decision-gate-check.yml`（公開処理なし）。
詳細: `docs/adr/adr-2026-12-19-decision-gate.md`。

独立版のコードは「版のプロファイル」（`scripts/lib/edge-editions.mjs`）で共用する。`collect-edge.mjs`・`curate-edge.mjs`・`build-edge.mjs` は
`--edition=<key>`（既定 `edge`。未知の版は exit 1）を受け、保存先・フィード・参照カタログ・選定と本文の文言・題名をプロファイルから読む。
サイトの `/edge/` ページは共有部品（`components/EditionIndex.astro`・`EditionArticle.astro`）から描画する。

### フィジカルAI版「毎日のフィジカルAI」（別枠パイプライン）

```
build-edge.mjs --edition=physical（オーケストレータ。失敗・時間超過しても他の版は止めず、常に exit 0。復元失敗のみ exit 1）
  ├─ collect-edge.mjs --edition=physical (公式・メディア9本＋Zenn/Qiita のタグ → 候補の枠 → 要約を補強) → data/raw-physical/YYYY-MM-DD.json
  │    （参照カタログ references と、フィードごとの取得状態 feedStatus を保存。公式・メディアの取得失敗では欠刊しない）
  ├─ curate-edge.mjs --edition=physical
  │    ├─ 構成案を先に生成（90秒。LLM の失敗・不採用・時間超過は、台帳から LLM なしで組み立てる）
  │    ├─ ニュース: 収集が健全なら選定 → Stage A/B。出せない日は構成案だけの記事（newsStatus: incomplete・理由 newsReason）
  │    └─ 記事 = ニュース本文 → 「提案の前提（確認済みの事実）」（台帳を脚注つきで機械描画）。アイデアは frontmatter の proposal
  │    → site/src/content/physical/YYYY-MM-DD.md
  └─ validate-citations.mjs --type=physical（AI版と共有のゲート。変更していない）
    ↓
Astro build → /physical/YYYY-MM-DD/（本文の後に「AIからの提案（出典なし・未検証）」の囲み）
```

構成案は**毎日**出す（edge は、採用できるニュースが無い日だけ）。台帳は `lib/physical-topics.mjs`（公式ページで確認した事実と、組み合わせの根拠・データの流れ）。
ニュースの完了状態 `newsStatus`（complete / none / incomplete）で、再試行（`daily.yml` の `physical_exists`）・失敗 Issue・ページの表示を揃える。
独立版だけを再生成するときは `gh workflow run edge-rebuild.yml -f date=YYYY-MM-DD -f edition=physical`（`incomplete` の記事は、成功として公開しない）。
詳細: `docs/adr/adr-2026-12-17-physical-edition.md`。

### 旧「ローカルAI・フィジカルAI」欄（AIトレンド版の日次記事の末尾。2026-12-17 以降は生成を停止）

独立版（`/edge/`）に置き換えたため、`collect.mjs` は補足収集（edge 項目・参照カタログ）を行わず、`curate.mjs` は欄を生成しない。
**過去に公開された記事の欄の表示は残す**ため、次は互換のために残している: posts の `edgeSection`/`edgeProposal` スキーマ、
`site/src/lib/rehype-edge-proposal.mjs` と `astro.config.mjs` の登録・CSS、`curate.mjs` の `mainItems`（旧アーカイブの
`sourceType: 'edge'` を Stage A に混ぜない）、`verify-archive.mjs` の edge 除外、`loadRecentUrls` の `excludeSourceTypes`、
`validate-citations.mjs` の `references` 合流、週刊版の参照除外。`lib/edge-section.mjs` は独立版と共有している。
詳細: `docs/adr/adr-2026-12-16-edge-ai-section.md`（置き換え: `adr-2026-12-16-edge-edition.md`）。

## GCP / GitHub

- GCP プロジェクト: `ai-notebot-yh`（アカウント `hy.unimail.11@gmail.com`）
- テキストモデル: `gemini-3.5-flash-lite`（`GEMINI_MODEL` env で変更可）
- 画像モデル: `gemini-3.1-flash-lite-image`（`locations/global` 固定。`IMAGE_MODEL` env で変更可）
- 認証: CI は WIF（`google-github-actions/auth@v3`）、API キー・SA JSON は一切使わない
- GitHub: `yasushi-honda/ai-notebot`（Public）、公開先は GitHub Pages
- アクセス解析: Google Analytics 4（プロパティ「ai-notebot」、測定 ID `G-WX6W8ER2LG`、アカウント `hy.unimail.11@gmail.com`）を `site/src/layouts/BaseLayout.astro` に導入済み

### 起動経路（schedule 欠落対策）

```
Cloud Scheduler (daily 07:00 / weekly 日曜08:20 JST) → Cloud Workflows `github-dispatch`
  → GitHub App のインストールトークン（KMS 署名の JWT で毎回発行、1時間で失効）で GitHub API
  → daily.yml / weekly.yml の workflow_dispatch（skip_if_exists=true）
GitHub の cron（保険）は従来どおり残す。冪等性ガードで二重生成しない。
```

GCP 側のリソース（SA・KMS 署名鍵・Workflows・Schedulerジョブ・失敗通知アラート）は
`infra/scheduler/setup.sh` で冪等に再現できる。GitHub App の作成と秘密鍵の KMS インポートは
`infra/scheduler/bootstrap-github-app.mjs`（一度きり。長期の秘密情報（PAT 等）は GCP に置かない）。詳細: `docs/adr/adr-2026-10-06-cloud-scheduler-dispatch.md`。

## コマンド

```bash
node scripts/collect.mjs                    # 収集 → data/raw/<today>.json
node scripts/verify-archive.mjs <date>       # 収集結果の検証
node scripts/curate.mjs <date>               # 記事生成
node scripts/validate-citations.mjs <date>   # 出典検証（未解決0件を強制）
node scripts/images.mjs <date>               # 画像生成
node scripts/build-care.mjs <date>           # 介護版オーケストレータ（collect-care→curate-care→gate）
node scripts/validate-citations.mjs <date> --type=care  # 介護版の出典検証を単独実行
node scripts/curate-weekly.mjs <publishDate>              # 週刊まとめ生成（対象は前日から遡って7日間）
node scripts/validate-citations.mjs <publishDate> --type=weekly  # 週刊まとめの出典検証を単独実行
node scripts/build-security.mjs <date>       # セキュリティ版オーケストレータ（collect-security→curate-security→gate）
node scripts/validate-citations.mjs <date> --type=security  # セキュリティ版の出典検証を単独実行
node scripts/column-security.mjs <date> --preview=<dir>  # セキュリティ版コラムの確認（リポジトリには書かない）
cd site && npm run build                     # 静的サイトビルド
node --test scripts/**/*.test.mjs            # 単体テスト

# 介護版だけを独立して手動再生成・デプロイ（daily.ymlはAIトレンド版と一括実行するため使えない場合。詳細: docs/adr/adr-2026-09-12-care-rebuild-independent-workflow.md）
gh workflow run care-rebuild.yml -f date=YYYY-MM-DD -f regenerate=true   # 再収集からやり直す
gh workflow run care-rebuild.yml -f regenerate=false                     # 既存コミット済み内容のままサイト全体を再ビルド・デプロイのみ

# 週刊まとめを手動実行（通常は毎週日曜08:30/09:30/10:30 JSTに自動実行。詳細: docs/adr/adr-2026-09-14-weekly-digest.md）
gh workflow run weekly.yml -f date=YYYY-MM-DD   # 指定公開日（省略時は当日JST）で対象週を再生成
```

## 開発時の注意

- `scripts/` は Node 22+ 標準 fetch のみで動く設計（依存パッケージなし）。新規パッケージ追加は避ける。
- `data/raw/*.json` は git にコミットする（アーカイブの実体）。`site/public/images/` も同様。
- ローカル実行前に `direnv allow`（`.envrc` が `CLOUDSDK_ACTIVE_CONFIG_NAME=ai-notebot` を設定）。
- `GEMINI_ACCESS_TOKEN=$(gcloud auth print-access-token --account=hy.unimail.11@gmail.com)` を都度取得。
- GitHub Pages への自動デプロイは `daily.yml` のみがトリガー。起動経路は2系統ある: ①主: GCP Cloud Scheduler（毎日 07:00 JST）→ Cloud Workflows → `workflow_dispatch`（`skip_if_exists=true`、生成済みならスキップ）、②保険: GitHub の cron（07:07 / 08:07 / 09:07 JST。GitHub Actions の schedule は遅延・欠落するため保険扱い。GitHub Actions公式が毎時00分は高負荷で遅延しやすいと明記しているため数分ずらしている）。週刊まとめも同様（Scheduler 日曜 08:20 JST + GitHub cron 3回）。認証は GitHub App + Cloud KMS のため PAT の更新作業は無い。詳細・鍵ローテーション手順: `docs/adr/adr-2026-10-06-cloud-scheduler-dispatch.md`、リソースの作成手順: `infra/scheduler/setup.sh`。`ci.yml` は PR 時の型チェック・ビルド確認のみで、`main` への push（PR マージ含む）単体では自動デプロイされない。コード変更だけを今すぐ本番反映したい場合は `gh workflow run care-rebuild.yml -f regenerate=false`（再収集なし・サイト全体を再ビルドしてデプロイのみ）を使う。
