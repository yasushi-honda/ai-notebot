# ハンドオフ履歴（2026-11 〜 2026-12-14）

LATEST.md から移したセッション記録（12-14 以前）。記法は元のまま。

### 12-14 月曜の日次生成の失敗と復旧、取得ソース拡張（2026-12-14）
- **事象**: 07:00・08:00 JST の Scheduler 起動（run 49169552026・49175907893）が `sources=9(要10)` で失敗。手動再実行（run 49196237895）も同じ。AI 版 12-14 が昼まで未公開
- **最初の診断が誤っていた（要訂正の記録）**: 「`Import AI` が鮮度窓（5 日）から外れる」と見て窓を 7 日にする案を実装したが、実フィードで 52 件/9 ソースのまま変わらず取り下げた。**真因は、土日の記事が新着を使い切り、直近 7 日の既出 URL 除外も効くため、月曜は候補が構造的に枯れること**（候補の最大経過日数は 1 日）。窓を広げても増えない。`Import AI` は 11-18 以降アーカイブに一度も採用されておらず、月曜固有の原因ではない
- **PR #113**: 月曜(JST)だけソース数しきい値を 10→8（`scripts/lib/archive-thresholds.mjs`）。件数 50 と他曜日の 10 は維持。**取り下げ方の手順違反**: 試作の破棄（`rm`・`git checkout -- scripts`・ブランチ削除）を 1 コマンドにまとめ、hook 警告を受けた（失ったのは自分の試作のみ）。破壊的 git 操作は単独実行すること
- **再実行の 2 つ目の関門**: #113 後の再実行は収集段階で候補 47〜48 件（閾値 50）で失敗。ローカル収集は 52〜53 件で、月曜は件数も境界にある。45 分後の再実行予約を、ユーザーさんの指示で取りやめて即時実行に切替
- **取得ソース拡張（AI 版）**: #114 The Decoder・MarkTechPost、#115 Claude 公式ブログ RSS（`claude.com/blog/rss.xml`）、#116 YouTube 公式チャンネル 6 本（Anthropic・OpenAI・Google DeepMind・Google for Developers・AI at Meta・NVIDIA）。合計 9 本増。結果: 再実行 run 49199904324 が success、**ソース 18・候補 90 件**、新ソース由来 49 項目、出典検証 26/26
- **#116 のパーサー拡張**: `parseFeed` が `<media:description>`（YouTube の説明欄）を概要の最後の候補として読む。字幕・文字起こしは取得しない（YouTube に他人の動画の字幕を取る公式 API が無く、非公式手段は規約・CI の IP・誤認識・転載の問題がある）
- **codex review の収穫（#116）**: P1「`normalizeUrl()` がクエリを全て落とすため YouTube の全動画が同じ URL・同じ出典 id（`s-774f7412d1`）になる」。再現を確認し修正（`v` を保つ）。P2「`youtu.be` と watch URL が別キー」も修正。P2「HN が公式の動画説明を上書きする」は設計判断が絡むため**未対応（既知の制約）**
- **anthropic.com/news は取れないまま**: 公式 RSS が無い（404）。個人運用の第三者フィード（Olshansk/rss-feeds）は news 293 件・最新 12-10 で取れるが、出典の信頼性の観点で不採用（decision-maker が「公式 blog RSS のみ」を選択）
- **X・Facebook は不可**: Nitter 410・RSSHub 404、Facebook は公開投稿の API なし、Reddit 404。Bluesky は検索 API が 403（認証つきなら可能性あり、未検証）。X の公式 API の料金・無料枠は**未確認のため断定していない**
- **セキュリティ版 12-14 の欠落**: 自動生成が「Stage A: 有効なテーマが 3 件未満（2 件）」で失敗（候補 15 件・公的機関 0 件。AI 版と同じ月曜の枯渇）。手元で `build-security.mjs 2026-12-14 --strict` を再実行し 3 テーマで成功（LLM のテーマ分けは揺れる）。**PR #118** で記事を追加。codex review が計 8 件（P2×4・P3×4）を指摘し全て元データと照合して妥当と判断・修正（Samba を「悪用確認済み」から外す、楽天証券の公表日と補償の条件、PASMO 停止日 12/7、西武の個別通知は順次、出典に無い Cisco・Samba の対策項目を削除）。出典検証 33/33。**公的機関 0 件で民間メディアのみ根拠の記事**。`care-rebuild.yml -f regenerate=false` でデプロイし /security/2026-12-14/ が 200
- **PR #120（セキュリティ版のソース 9→13）**: SANS ISC・SecurityWeek・The Record・ITmedia NEWS セキュリティ。12-14 の条件で実収集すると候補 15→47 件・JVN の項目も入った。`CLAUDE.md` は `AGENTS.md` へのシンボリックリンクのため実体を更新
- **PR #119**: About の「20 以上のソース」→「30 以上」＋公式 YouTube を明記し再デプロイ
- **シェア用コピーの一言要約**: ユーザーさんの「過剰かな？」に対し**見送り**を推奨（ボタンは AI 版のみ・今のコピー文はタイトル＋テーマ見出し＋URL で足りる・LLM 要約は検証との整合が重い）。決定は出ていない
- **教訓**: ①自動生成記事は出典の脚注検証（存在確認）を通っても、日付・条件・言い切りの誤りまでは検出できない（codex review が有効だった） ②「窓を広げる」等の対策は、実データで効果を測ってから実装する ③`sed -i` は symlink に使えない（`CLAUDE.md` の実体は `AGENTS.md`）


### 12-11 ヒーロー画像に古い年が描かれる問題（PR #109、2026-12-11）
- **事象**: 12-11 記事のヒーロー画像の見出し帯に「2024年：AIトレンド総まとめ」と描かれた（ユーザーさん指摘）
- **原因**: `curate.mjs` の `heroImagePrompt` に日付・年が一切無く、画像モデル（gemini-3.1-flash-lite-image）が学習データ由来の年を補った。複数テーマ列挙型プロンプトは見出し付きインフォグラフィックを描くため、見出し帯に年が出る
- **修正**: プロンプトに「画像内に年・日付の数字を入れない」を追加。12-11 の frontmatter と `hero.jpg` を再生成し、再デプロイ（`care-rebuild.yml` regenerate=false）。配信画像のハッシュ一致は確認済み
- **CI の失敗と対応**: `scripts/test/fixtures/golden/curate-post.md` がプロンプト文言を固定しており `test` が 1 件失敗。期待値を更新して 435 件 PASS
- **codex review（medium、1 回）**: P3 が 1 件。最初に再生成した画像に英語ラベル（`Fera Security` 等）が混入していた。3 回再生成して英語のない画像を採用
- **残課題**: モデルが「日本語のみ」の指示を守らず英語ラベルが混じることがある（既存の挙動、今回は未対処）。明日以降の記事で出たら「文字を入れない」方針への切替を検討する

### 条件待ち 15・16 の実測（2026-12-11）
- **15（retry ジョブ）**: 問題なし。`daily-digest-dispatch-retry` は ENABLED（`0 8 * * *` JST）で毎日起動し、11-24 以降の `daily.yml` は 11-30 月曜朝の 2 回を除き全て success
- **16（週末窓 #102）**: 効果は未確定。日曜 11-29 は土曜に生成済みでスキップのため件数なし。月曜 11-30 は 07:00 が 49→46 件、08:00 が 47→47 件でいずれも閾値 50 未満で failure、12:18 JST の GitHub cron（77 件）で公開が昼まで遅れた。12-07（月）は 53 件で朝に成功。以前の 42〜61 件の範囲内で「増えた」とは言えず、11-30 は一過性の可能性が高い。窓・閾値は現時点で変更しない方針を AI が提案した（decision-maker の明示承認は未取得）。12-14・12-21 の月曜の件数を次回 catchup で確認し、2 回続けて 50 件未満なら再相談

### 11-23 日次の収集失敗と再発防止（PR #101・#102、2026-11-23）
- **事象**: 11-23 07:00 JST の Scheduler 起動（run 45075192012）が、候補 42 件（閾値 50）で `exit 1`。`data/raw` は更新されず、保険の GitHub cron も 09:45 時点で履歴になかった。失敗通知の Issue は起票されない
- **復旧**: `gh workflow run daily.yml -f skip_if_exists=true` を 1 回（run 45090768946、約 2.5 時間後）。候補は 50 件ちょうどで通過し、AI 版・介護版・セキュリティ版の 11-23 が公開された
- **原因の整理（実測）**: ①日曜夜〜月曜朝は新着が少ない（候補数: 11-16 月=52、11-22=61、11-23 失敗時=42、再実行=50。平日は 100 件前後） ②**Reddit が 11-18 から 0 件**（11-17 までは毎日 8 件。CI でも手元でも `LocalLLaMA`=404・他 2 つ=429）。11-16（月）は Reddit の 8 件を含めて 52 件で、無ければ閾値割れだった
- **Reddit の外部要因**: TechCrunch（2026-09-30）によれば Reddit は **RSS を 11-13 に終了**し、コミュニティ外のフィードに代替はないと述べた（記事中の引用: RSS は "common surface for large-scale scraping and automated abuse"）。壊れた時期と整合するが、Reddit の一次投稿（r/modnews 等）は未読。復旧の見込みは低いとみられる
- **PR #101**: `collect-core.mjs` に `shortfallRetries`（既定 0、AI 版のみ 1 回・180 秒待機）を追加。`setup.sh` に `daily-digest-dispatch-retry`（毎日 08:00 JST、`skip_if_exists=true`）を追加し、`setup.sh deploy` で GCP に反映済み（3 ジョブ ENABLED を確認）。**訂正**: 180 秒待つ再収集は、新着不足（時間経過で解消するタイプ）にはほぼ効かない。効くのは 08:00 の再起動のほう
- **PR #102**: AI 版にも `weekendMaxAgeDays: 5`（土日月 JST）を設定。security 版が 2026-11-09 に同じ理由で導入済みの値。閾値は下げていない。トレードオフ: 日曜・月曜の記事に最大 5 日前の話題が入りうる
- **codex review（PR #101、medium、1 回）**: P2 が 1 件。「08:00 の再起動は生成済みの日でも再デプロイが走る（`deploy` ジョブが無条件）」。事実だが、既存の保険 cron も同じ挙動のため見送り（PR に記録）。PR #102 は 1 行のため手動チェックリストのみ
- **PR #104（Reddit を収集対象から外す）**: decision-maker が「外す」を選択（先の「様子見」を再判断）。`collect.mjs`・`collectors.mjs`・`feeds.mjs`・golden・about ページ・`AGENTS.md`（`CLAUDE.md` の実体）から削除。過去記事の Reddit 引用と過去 ADR は履歴として残す。codex review（medium）と pr-review-toolkit（sonnet、read-only）はいずれも findings 0 件
- **PR #105（#101 が作った回帰の修正）**: #101 の 180 秒待機が、全フィード 404 の特性テスト（子プロセスで `collect.mjs` を実行）で実時間として効き、テストが 180 秒、CI `test` が約 40 秒から約 3 分 40 秒に延びていた。`COLLECT_SHORTFALL_RETRY_DELAY_MS` で上書き可能にし、テストで 0 を渡す（本番は未設定で 180 秒）。修正後は CI `test` 48 秒、全単体テスト約 14 秒。サブエージェントがこの遅さを「ハング」と報告したのがきっかけで、実測で原因を特定した
- **効果は未実測**: 週末窓の効果は次の日曜・月曜、retry ジョブは 11-24 08:00 の起動で確認する

### 前回セッション（2026-11-20）: 11-20 記事の誤字「露正」の修正（PR #98）
- **報告**: decision-maker が `/posts/2026-11-20/` に「露正」という変な語があると指摘
- **原因**: 出典（TechCrunch、`exposing private data`）の要約に該当語はなく、記事生成 LLM の誤変換（正しくは「露出」）。`style-guard.mjs` の `CHINESE_ONLY_TERMS` は中国語の熟語だけを検出するため、この種の誤字は検査対象外
- **対応**: `site/src/content/posts/2026-11-20.md:48` の 1 語を修正。`validate-citations.mjs 2026-11-20` は unresolved 0。`care-rebuild.yml -f regenerate=false`（run 44661464616）が success。公開 URL で「露正」0 件・「データの露出」1 件を確認
- **見送り**: 誤字を機械検出する仕組みは decision-maker が「記事のみ修正」を選択し未実施。同種の誤字が再発したら検討

### 介護版 11-15〜11-20 の read-only 確認（前回の条件待ち 1）
- **Gemini Notebook**: 出たのは 11-15 のみ（本文は「Gemini Notebook（旧NotebookLM）」、旧名は出典タイトルのみ）。11-16〜11-20 は Notebook の言及なし。改称対応に壊れた兆候はない。新名が本文に出る別の日の確認は引き続き未了
- **公的機関ドメイン（`.go.jp` 等で代用集計、収集→引用）**: 11-15 2→2 / 11-16 1→1 / 11-17 2→2 / 11-18 2→1 / 11-19 2→1 / 11-20 4→1。毎日 1 件以上あり 0 件の日はない。11-18 以降は引用が 1 件にとどまる（3 日続いたが傾向とは言えず様子見）

### 前回セッション（2026-11-14）

#### 介護版の NotebookLM → Gemini Notebook 改称対応（PR #95、2026-11-14）
- **報告**: decision-maker が `/care/2026-11-14/` の表記が旧名 NotebookLM だと指摘。前日の PR #93 で旧名のまま追加していたのが原因
- **事実確認**: NotebookLM は 2026-07-16 に「Gemini Notebook」へ改称（Google Workspace Updates ブログの記事 URL `notebooklm-now-gemini-notebook` と複数報道。公式ブログ本文は curl で取得できず、検索結果の要約で確認）。表示への反映は順次
- **変更**: `collect-care.mjs`・`curate-care.mjs` のプロンプトを「Gemini Notebook（旧NotebookLM）」に更新し、執筆ルールに「本文は新名で書く・出典が旧名のときだけ初出に（旧NotebookLM）」を追加。`GENERIC_TOOL_FAMILIES` は `'Gemini Notebook': ['Gemini Notebook','NotebookLM']` に統合し、「Gemini Notebook」の「Gemini」だけで Gemini 系統を満たさないよう除去して判定。回帰テスト 1 件追加
- **11-14 の再生成**: `care-rebuild.yml -f date=2026-11-14 -f regenerate=true`（run 43558370690）が success。再収集でテーマが変わり（新人研修の教材準備 → GeminiとClaudeの業務効率化）、記事に NotebookLM／Gemini Notebook はどちらも出ない。元の記事は残っていない
- **未確認**: 新名「Gemini Notebook」が実際の記事に出る場面（出る日に確認）
- **マージ手順の注意**: 最初のマージ試行は CI 未完了（mergeStateStatus=UNSTABLE）でゲートが拒否。`gh pr checks` で完了を待ち CLEAN になってから通った

### 介護版 11-13 の欠落と復旧（#92）
- **報告**: decision-maker が `/care/` に 11-13 分が無いことを指摘
- **原因**: 07:00 JST の収集で official（公的機関ドメイン）が 0 件。追加検索 2 回でも見つからず検証に落ち、`build-care.mjs` が設計どおり exit 0 で終わった（AI版・セキュリティ版は公開済み）。到達性検証済みの非公式ソースは 12 件あった
- **復旧**: `care-rebuild.yml -f date=2026-11-13 -f regenerate=true`（run 43335251643）が success。`care/2026-11-13.md` が main に入り、公開ページは HTTP 200。#92 はクローズ済み
- **頻度の集計（read-only）**: 介護版の生成失敗 Issue は #50（9-28）・#56（9-29）・#92（11-13）の 3 件。生成済みは 65 日分で、記事ごとの official 件数は 1 件が 26 日・2 件が 23 日・3 件以上が 16 日。1 件だけで通る日が約 4 割ある
- **対策の判断**: decision-maker は「何もしない・明朝以降の結果を見る」を選択（追加検索の上限を 3 回にする案と許可リストを広げる案は未採用）

### 介護版のAIツール拡張（PR #93）
- **要望**: decision-maker から「NotebookLM をもっと使う、ほかのAIツールも入れていってよい」
- **変更**: `collect-care.mjs` の調査プロンプトと `curate-care.mjs` の執筆プロンプトに NotebookLM・Copilot・Perplexity を追加。本文ゲートの系統判定（`GENERIC_TOOL_FAMILIES`）にも NotebookLM・Copilot・Perplexity を独立した系統として追加し、回帰テスト 1 件を足した
- **反映**: コードの変更なので、本番には次回の介護版の収集（毎朝 07:00 JST）から効く。即時反映は `care-rebuild.yml -f regenerate=false`（未実施）
- 補足: NotebookLM や Gemini の公式ヘルプは `support.google.com`（許可リストにある）なので、これらのテーマなら official を取りやすいはず（未検証）
