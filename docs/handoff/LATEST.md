# ハンドオフ（最新）

- セッション: 2026-12-18（フィジカルAI版に Raspberry Pi AI Camera の構成を追加。PR #141 をマージし本番反映済み）。前回: 2026-12-16（フィジカルAI版の追加・ローカルAI版の絞り込み・サイト全体の読みやすさ改善。PR #129〜#139）
- 更新日: 2026-12-18

## セッション概要

### 12-18 Raspberry Pi AI Camera の追加（PR #141、2026-12-18）
- **確認（12-16 ハンドオフの④）**: 12-17・12-18 のフィジカルAI版は両日とも `newsStatus: complete`、ローカルAI版は 12 フィード全て `ok`・`healthy: true`（収集は 12-17 が 47 件、12-18 が 28 件）、フィジカルAI版も 32 エントリ全て `ok`。AIトレンド版の旧欄（`edgeSection`）は付いていない。確認先は `origin/main`（読み取りのみ）
- **PR #141**: ユーザーさんが見つけた一次資料（Raspberry Pi 公式の GitHub `ai-camera.adoc`）を台帳に追加した。物体検出（MobileNet SSD）の処理がすべて AI Camera 上で動くことを、raw の adoc を取得して照合した（枠と信頼度を返す／ラズパイ側で大きな後処理は不要）。公式サイト（raspberrypi.com）の同じページは curl に 403 を返すため、GitHub の adoc を出典にした
  - 台帳 `rpi-ai-camera`（確認日は項目ごとの `confirmedAt: 2026-12-18`）と、組み合わせ `rpi-ai-camera-shelf`（camera 系・転送なし。職員研修で机の上の小物を置いたり外したりして検出を見せる案。人は映さず・録画せず・ケアの判断に使わない）を追加。研修での使い方は公式の記述ではなく**未検証の案**と根拠欄に明記
  - 部品名（IMX500・MobileNet・PoseNet・AI Camera）を禁止名に追加（記事の自由文には書かせず、名前と事実は台帳から出す）。台帳は計 8 組み合わせ
  - 出典チェックと GitHub の URL: 検証は URL に到達できるかではなく、脚注の id が `references` にあるかだけを見る。id は URL からクエリ・フラグメントを落として採番するため、`#object-detection` を付けても同じ id になる。台帳には既に GitHub の URL が 2 件あった
- **本番反映**: マージ後に `care-rebuild.yml -f regenerate=false`（run 50209717869）が success。既存の記事は変わらず、新しい組み合わせが出るのは選ばれた日の定時生成から
- **codex review**: 2 ファイル・100 行未満のため対象外。手動チェックと全単体テスト 642 件 pass（新規 2 件は Red→Green）
- **教訓**: ユーザーさんの「出典チェックが GitHub の URL を読めるか」という懸念は、検証の仕組み（脚注 id の照合）を読んで先に解消できた。台帳の事実は人が一次資料で確認する前提なので、機械で読めるかは登録の条件にならない

### 12-16 独立版の整理と読みやすさ改善（PR #129〜#139、2026-12-16）
- **独立版**: #128 でローカルAI・フィジカルAI版（/edge/）を公開済みの状態から、#129 AIトレンド記事末尾の旧欄の生成を停止、#131 版のプロファイル化（`scripts/lib/edge-editions.mjs`）、#132 **フィジカルAI版（/physical/）を追加**（台帳 `lib/physical-topics.mjs`・毎日の構成案・`newsStatus` complete/none/incomplete・`daily.yml`/`edge-rebuild.yml` の対応）、#133 **ローカルAI版をローカルAIだけに絞った**（機器系フィードを外し、広い公式ブログはローカルAIに関係しそうな項目だけを候補にする。既存 12-16 記事の題名も改めた）。12-16 のフィジカルAI版は `edge-rebuild.yml -f edition=physical` で生成し、ゲート exit 0・`newsStatus: complete`・HTTP 200 を確認
- **ヘッダー**（#130）: 版ごとの色・現在地つきのタブ表現
- **読みやすさ**（ユーザーさんの「毎日読むのだから」という指摘）: #134 About をカード・手順・折りたたみに構造化、#135 概要表の見出し「出典数」の途中改行を直し日本語の改行を文節で行う（`word-break: auto-phrase` ほか。表だけ通常の改行）、#137 記事の見出しを帯＋左の太い線＋通し番号にし版ごとの色（#136 は土台ブランチの削除で自動的に閉じたため #137 に載せ直した）、#138 アーカイブ・週刊・ローカルAI・フィジカルAIの一覧をカード/行に、#139 介護・セキュリティの一覧もカードに。本番反映は各段階で `care-rebuild.yml -f regenerate=false`。ユーザーさんが「OK」と確認済み
- **codex review の収穫**: フィジカルAI版は Wear OS のクラウド経由の開示（P1）・取得失敗日の `none` 確定を防ぐ・プライバシー検査の強化など。一覧は「常時見えるリンクの合図」「週刊・介護の説明は全文」。いずれも反映済み
- **教訓**: ①PR の土台ブランチを `--delete-branch` で削除すると、その上に積んだ PR は自動で閉じる（base を main に付け替えてから） ②`word-break: auto-phrase` は表の列の最小幅を広げスマホ幅ではみ出す。見出しは `overflow-wrap: anywhere` を併用 ③全ページの走査は、実測で絞り込む検出器でないとノイズが多い（インライン要素の複数矩形を誤検出した）
- **未対応・次の候補（いずれもユーザーさんの指示待ち）**: ①ホーム・タグページの一覧は従来の罫線の形式 ②記事の生成側で段落を短く・太字を減らす（段階3。golden が変わる。実データで効果を測ってから） ③edge の「解析不能なフィードを取得失敗として扱う」変更を ADR に明記 ④12-17 の定時実行後の確認（AIトレンドに旧欄が付かない・ローカルAI版が新フィードで生成される・フィジカルAI版が自動生成される） ⑤edge/physical の記事の境界ケース（機器の側が主題かモデルの側が主題か）を両版の採用で照合

### 12-15 介護版の生成失敗と題材の拡張（Issue #122、PR #123・#124・#125、2026-12-15）
- **事象**: 07:00 JST の run 49403474952 で `build-care` が失敗（Issue #122 が自動起票）。5 回の生成すべてが品質ゲート「汎用 AI ツールへの言及が 1 系統のみ（2 系統必須）」で落ちた。出典の収集は成功（10 件が到達性検証を通過）。deploy は success（`build-care` は失敗しても本体を止めない設計）
- **ユーザーさんの指示**: AI エージェント・コーディングエージェントも題材に入れ、広範囲の内容でもよい（難易度は既存の `すぐできる / 準備が必要 / 要検討` を使う）
- **PR #123（題材の拡張）**: ゲートの系統に「コーディングエージェント」（Claude Code・Codex・Gemini CLI・Cursor）を追加。`Claude Code`⊃`Claude`、`Gemini CLI`⊃`Gemini` は除外語で二重計上を防ぐ。GitHub Copilot は Copilot 系統のまま（エージェントモードの言及だけ安全装置の対象）。コーディングエージェント題材は難易度「すぐできる」を拒否し、例文のコードブロック内に「実在の利用者情報は入力せずダミーデータ」の注意書きを要求。`getCursor()` のような識別子の一部は数えない。codex review を 2 回（medium、7 件を全て反映）
- **PR #123 後も失敗（2 回目）**: 再収集した 13 件の出典でも 5 回とも同じゲートで落ちた。出典の偏りではなかった。**この時点で全体再実行を止めて原因を調べた**
- **PR #124（指示文の具体化）**: ゲートは「## 手順」「## 使えるプロンプト例」の 2 節だけを数えるが、再試行の指示文がそれを伝えていなかった。対象節・例・総称は数えないことを明記。最終失敗時に両節の先頭 400 字を `[診断]` ログへ出す。ローカルでは試行 3 で通ったが、CI の 3 回目の再生成は失敗（診断ログ: 手順が Gemini Notebook だけで書かれていた）
- **PR #125（根本対策）**: 事後の修正指示では収束しないと判断し、`TOOL_PAIRS`（別系統の 2 ツールの組 8 つ）と `pickToolPair(date)` を追加。日付から決定的に選び、初回プロンプトの執筆ルールに「【必須】手順で A と B を使う」を入れた。ゲートの要件は維持。ローカルで 12-15（Gemini+スプレッドシート）は試行 3、12-17（ChatGPT+Claude Code）は試行 4 で通過し、落ちた理由は 2 系統ゲートではなかった
- **復旧**: PR #125 のマージ後、`care-rebuild.yml -f date=2026-12-15 -f regenerate=true`（run 49414659095）が success。試行 2 で通過。公開ページ `/care/2026-12-15/` は HTTP 200。Issue #122 は自動で CLOSED
- **教訓**: ①ゲートに落ちた理由を「次回プロンプトへ積む」だけでは、モデルが守れない条件は収束しない。条件は初回プロンプトで決定的に指定する ②同じ原因で CI が 2 回続けて落ちたら全体再実行を止め、診断ログを足して原因を読む ③検査が見る範囲（節）は指示文にも書く ④ローカルの 1 回の成功は収束の証拠にならない（試行 3 で通っても CI では落ちた）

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

## ドキュメント整合性

| 項目 | 状態 | 備考 |
|------|------|------|
| ADR | ⏭ | 今回は設計判断なし（プロンプトとゲートの語の追加のみ） |
| CLAUDE.md ↔ 実装 | ✅ | 構成の記述に影響なし |
| 完了ステータス一致 | ✅ | PR #93 マージ済み。#92 クローズ済み |

## Git状態

| 項目 | 状態 |
|------|------|
| 未コミット変更 | なし（本ハンドオフ PR を除く） |
| CI/CD | ✅ 12-15: PR #123・#124・#125 の `test` success、`care-rebuild.yml` run 49414659095 と 08:00 の daily run 49414682394 success。（12-14）12-14 の再実行 run 49199904324 success（AI 版 18 ソース・90 件）。PR #113〜#120 の CI は success。`care-rebuild.yml`（regenerate=false）の run 49202661109・49203088415 success |

## 品質ゲート

| 項目 | 状態 |
|------|------|
| codex review（12-15） | #123: 2 回（medium）。1 回目 4 件（P1 実データ注意書き・P2 難易度の検証・P2 Copilot の二重計上・P3 識別子の誤検出）、2 回目 3 件（実データ禁止の厳格化・注意書きの排他・Copilot エージェントモード）を全て反映。上限に達したため修正後の再レビューは未実施（テスト 454 件で確認）。#124・#125: small のため手動チェックリスト＋ローカル実生成 |
| codex review（12-14） | #113: findings 0。#114・#115: 0。#116: P1 1 件（動画 ID 欠落）＋P2 2 件、うち P1 と youtu.be を修正、HN 上書きは未対応（2 回で上限）。#118: 8 件（記事の事実精度）を全て照合して修正。#119・#120: small のため手動チェック＋実収集の確認 |
| codex review（11-23 以前） | PR #104: 1 回（medium、findings 0 件）＋ pr-review-toolkit（sonnet、read-only）findings 0 件。PR #105: 5 行のため手動チェックリストのみ。PR #101: 1 回（medium、P2 が 1 件。検証のうえ見送り、PR に記録）。PR #102: 1 行のため手動チェックリストのみ。PR #95: 1 回（medium、findings 0 件。「Gemini Notebook を Notebook と Gemini の両方に数えない判定は正しい」、curate-care 126 件 pass）。PR #93: 1 回（medium、findings 0 件。「プロンプトとツール判定の拡張に一貫性があり、実害のある回帰なし」、curate-care 125 件 pass） |
| テスト | ✅ `node --test scripts/test/*.test.mjs` 457 件 pass（main 上、12-15 時点）。（12-14 は 443 件）。YouTube の URL 正規化・`media:description`・月曜しきい値のテストを追加 |
| 実データ確認 | ✅ 11-23 の再実行で 3 版が公開。再収集・週末窓・retry ジョブの本番での効果は未実測（条件待ち 15・16）。✅ 11-14 の再生成後、公開ページに旧名の表記なし（出典リンクを除く）。新名が実際の記事に出るかは未確認（出る日に確認） |

## 同根再発スキャン（§4.6）と対症療法判定（§4.7）

- **2026-12-18 セッション**: 修正 PR（`fix:`）なし（#141 は `feat:`）。§4.6 候補 0 件、§4.7 該当なし

- **2026-12-15 セッション**: 同根候補 **1 件**（介護版の品質ゲート連鎖）。PR #123→#124→#125 は同じ「2 系統ゲートに落ちる」症状への 3 連続の修正で、前 2 つは対症療法だった。真因は「モデル（flash-lite）が守れない条件を、失敗後の指示でしか伝えていなかった」こと。仮説: ①他のゲート（フェンス閉じ忘れ・脚注漏れ）も同じ構造で、同日に別の理由で落ちる ②題材が単一ツールで完結する日ほど落ちやすい ③出典側の偏り（今回は否定）。次に出るとしたら、コーディングエージェントを含む組の日にダミーデータ注意書きの検査が落ち続ける経路。**§4.7**: 基準 1（#123・#124 はゲートの拡張・指示の追加で症状の遮断）・基準 3（#122 は同症状の修正）に該当。#125 で初回指定に設計転換し、ローカルで 2 日分を実測。ただし CI での収束率は未測定（条件待ち 20）
- **2026-12-14 セッション**: 「月曜の候補枯渇」が **AI 版（11-23・11-30・12-14）とセキュリティ版（11-09・12-14）で繰り返し発生**（同根候補 5 件）。真因は、土日の記事が新着を使い切り、直近 7 日の既出 URL 除外も効くため月曜に新着が構造的に枯れること。#102 の週末窓（5 日）は効かず、7 日に広げても増えない（実測）。対策は鮮度窓ではなく**ソース拡張**（AI 版 +9 本、セキュリティ版 +4 本）と、月曜のソース数しきい値の緩和（#113）。仮説: ①新着の出所が少ないほど月曜に弱い ②LLM のテーマ分けの揺れ（Stage A の 3 テーマ未満）が候補の少なさと重なる ③第三者・単一ソースの脱落が余裕を食う。次に出るとしたら: 介護版（Google 検索グラウンディング）の月曜。未確認
- **§4.7（12-14）**: 基準 1（#113 はしきい値の緩和＝症状の遮断）と基準 3（同症状の修正 PR が 30 日以内にある）に該当。外部要因（Reddit RSS 終了）の WebSearch は 11-23 に実施済み。**今回の判断**: しきい値の緩和は暫定、構造対策はソース拡張で、効果は 12-21 で確認（条件待ち 16〜18）。最初の診断（窓を広げる）が誤っていたことを実測で訂正した
- **前セッション（2026-11-23）の記録**:

- **§4.6（今回の修正 PR #101・#102）**: 同根候補 **1 件**。2026-11-09 の security 版「月曜に候補が閾値未満」（ADR `adr-2026-10-29-security-digest.md:103`、`weekendMaxAgeDays` 導入）と同じ構造で、AI 版には 14 日遅れて適用された
  - 仮説: ①版ごとにプロファイルを持つため、片方で直した鮮度窓が他方へ伝わらない ②閾値 50 に対する余裕が週末に常に小さい（42〜61 件） ③単一ソース（Reddit）の脱落が週末の余裕を食う
  - 次に出るとしたら: 介護版（`collect-care`、Google 検索グラウンディング）が、同じ「週末の新着不足」で閾値に当たる経路。未確認
- **§4.7 対症療法判定**: 基準 1（#101 は retry）と基準 3（同症状の修正 PR が 30 日以内にある）に該当。**WebSearch を実施**: Reddit の RSS は 11-13 終了と報じられ（TechCrunch 2026-09-30）、外部要因として説明がつく。基準 4（単体テストのみ）にも該当し、本番での効果は未確認
  - 判定: 週末窓（#102）は構造対策だが未実測。retry（#101 の再収集部分）は新着不足には効かないと自己訂正済みで、実効があるのは 08:00 の再起動。よって「対症療法は残る、根は外部要因（Reddit 終了）と週末の新着不足」として扱う
- **#105 は #101 の回帰**: 同じセッション内の連鎖。対策の副作用（待機が実時間でテストに効く）を #101 の時点で見落とした。テストの実行時間は PR 前に計測する（今回は CI の所要時間の変化で確認）
- 前回までの「official 0 件で収集が落ちる」候補（#50・#56・#92）は今回のセッションでは触れていないため据え置き

## 次のアクション（3分割・SKILL.md §2.5）

### 即着手タスク
即着手タスクなし（残りは日時・decision-maker の確認待ち）。

### 条件待ち（明示trigger付き）

| # | 項目 | trigger（充足条件） | 充足時のタスク | 充足確認方法 |
|---|------|------------------|--------------|------------|
| 1 | **介護版の確認の残り（新名が本文に出る日の確認、公的機関の引用が 1 件にとどまる傾向）**（11-15〜11-20 は確認済み: 上記） | Notebook 系を扱う記事が出た日、または 11-21 以降の daily で引用 1 件が続く時 | read-only で新しい介護版の記事に Gemini Notebook 等が出たか（旧名が残っていないか）、`data/raw-care/` の official 件数が 1 件のままか、`generate` が失敗していないかを確認。1 件が続く・失敗が再発するなら、追加検索の上限を 3 回にする案か許可リストの拡張を decision-maker に提示 | `grep -l 'Gemini Notebook' site/src/content/care/*.md`（旧名 `NotebookLM` が本文に残っていないかも確認）、`grep -c '"tier": *"official"' data/raw-care/<date>.json` |
| 2 | **新ガード（中国語の熟語検出）の本番動作確認**（前回の 1 を継続） | 2026-11-12 以降の daily の後（11-12・11-13 は実行済み） | read-only で run ログに `本文に中国語` の再生成の記録があるか、新しい記事に未翻訳の中国語が残っていないかを確認。誤検出で再生成が空回りしていれば `CHINESE_ONLY_TERMS` を見直す提案（write は指示後） | `gh run view <id> --log \| grep '本文に中国語'`、`grep -rn '開箱' site/src/content` |
| 3 | **対策の空率の測定と、公式補助取得の要否判断** | セキュリティ版の記事が 5 日分以上そろっている（満たした）。決裁者の指示または次の点検機会 | read-only で記事ごとの対策件数・`::warning::`・要約補強の成功率・除外テーマ数を集計し、別モデルで出典忠実性を再監査。空率が高ければ plan mode で設計提案 | `site/src/content/security/*.md` の `### すぐできる対策` を集計 |
| 4 | **用語辞書の定義文の人による確認** | decision-maker が辞書（46語）を確認、または確認を依頼 | 誤りがあれば `security-glossary.mjs` を修正（write は指示後） | `scripts/lib/security-glossary.mjs` の `SECURITY_TERMS` |
| 5 | **セキュリティ版の祝日・週末の収集確認**（11-23 分は実施済み: 公的機関の項目が 0 件で、一次情報を含まない記事になった。`collect-security` の警告） | 次に週末・祝日明けの daily が出た後 | read-only で公的機関の項目数を集計し、0 件が続くなら decision-maker に窓の拡大か重複排除窓の見直し（却下候補 13）を提示 | `data/raw-security/<date>.json` をソース別に集計 |
| 6 | AI 版 `curate.mjs` の本文に生 HTML・リンクの拒否を入れる | decision-maker からの修正指示 | セキュリティ版の `findUnsafeMarkup` を AI 版の Stage B の `evaluate` にも適用する（介護版には既にある）。本文は外部フィードに影響されるため同じ経路で露出している。修正（write）なので起点は decision-maker | `grep -n findUnsafeMarkup scripts/curate.mjs`（現状ヒットなし） |
| 7 | Stage B のテーマ除外の実環境確認（前回から継続） | daily の run ログに「除外したテーマ」が頻発した時 | 10/24 の run で 1 件（脚注欠落 3 試行連続 NG）を確認済み。頻発するなら脚注指示の見直し | `gh run view <id> --log \| grep '除外したテーマ'`（リポジトリ内で実行） |
| 8 | NVIDIA Developer Blog の追加（前回から継続） | `developer.nvidia.com` の名前解決が安定して通ること | `fetchFeed` 経由で取得・直近 3 日の新着を確認し、問題なければ `feeds.mjs` に 1 行追加 | `node -e` で `fetchFeed` を呼ぶ（`scripts/lib/rss.mjs`） |
| 9 | ~~Reddit の扱いの決定~~ → **解決済み（2026-11-24、PR #104 で収集対象から削除）**。復活させる場合は Reddit の公式 API（OAuth）の新規受付状況が未確認のため、一次情報を確認してから decision-maker が判断 | — | — | — |
| 10 | アラートメールの受信確認（前回から継続） | decision-maker が `hy.unimail.11@gmail.com` の受信箱を確認（AI 代行不可） | 届いていなければ通知チャネルを調査 | decision-maker 本人が確認 |
| 11 | GA4 データ反映の再確認（前回から継続） | decision-maker 本人の Google ログインでの確認（AI 代行不可） | analytics.google.com で DebugView / リアルタイムレポートを確認 | decision-maker 本人が確認 |
| 12 | 「福祉用具」targetServices が生成記事で選ばれるか（前回から継続） | 次回以降の daily.yml / care-rebuild.yml の自然な実行（確率的） | `site/src/content/care/` の新規記事に出現するか確認。長期間出現しなければ `collect-care.mjs` のテーマ指示を見直す | `grep -l '福祉用具' site/src/content/care/*.md` |
| 13 | `content.config.ts` の themes フィールド影響分析（前回から継続） | decision-maker からの実行指示 | `/impact-analysis` 実行（read-only） | 明示指示の有無 |
| 14 | care-rebuild.yml の FETCH_HEAD 方式への統一（前回から継続） | 次に care-rebuild.yml の YAML 自体を編集する用事、または明示指示 | Sync ステップを `git fetch origin main && git reset --hard FETCH_HEAD` に統一 | `grep -n "git reset" .github/workflows/care-rebuild.yml` |
| 15 | ~~11-24 08:00 の retry ジョブの起動確認~~ → **完了（2026-12-11、問題なし）** | 2026-11-24 08:00 JST の後 | read-only で `daily-digest-dispatch-retry` の起動と、`daily.yml` の run（`skip_if_exists` で生成を飛ばし、デプロイは走る想定）が success かを確認。失敗なら Workflows のログを調査 | `gcloud scheduler jobs describe daily-digest-dispatch-retry --location asia-northeast1 --project ai-notebot-yh --account hy.unimail.11@gmail.com`、`gh run list --workflow=daily.yml` |
| 16 | **週末窓（#102）の効果確認（継続・12-14 で更新）** | 12-21（月）の daily の後。12-14 は #102 の窓でも sources=9・候補 47 件で失敗（窓を 7 日に広げても増えないことを実測。真因は土日で新着を使い切る月曜の構造的枯渇） | read-only で 12-21 の件数・ソース数を確認。新ソース（#114〜#116）で 12-14 は 18 ソース・90 件だった | `gh run view <id> --log \| grep -E 'ソース成功数\|重複排除\|sources='` |
| 17 | **セキュリティ版の月曜対策（#120、9→13 ソース）の効果確認** | 12-21（月）の自動生成の後 | テーマ 3 件以上・出典検証 100% で出たかを確認。失敗なら Stage A の `MIN_THEMES` や月曜窓の見直しを decision-maker に相談 | `ls site/src/content/security/2026-12-21.md`、run ログの `Stage A 完了` |
| 18 | **月曜ソース数しきい値の緩和（#113）を戻すか残すか** | 12-21 の AI 版の結果 | 12-14 は緩和なしでも 18 ソースで通っていたため、戻す案を decision-maker に判断材料として出す（write は指示後） | `scripts/lib/archive-thresholds.mjs` |
| 19 | 公式ページ本文による要約の補強（YouTube 説明欄が薄い場合） | 数日分の記事で YouTube 由来項目の質を見て decision-maker が必要と判断 | セキュリティ版の「短い要約を元ページ本文で補強」する仕組みをトレンド版にも広げる別 PR（新規機能のため plan mode） | 記事の YouTube 由来の文の裏付け |
| 20 | **介護版の日替わり 2 系統指定（#125）の収束確認と、コーディングエージェントを含む組の初出の目視確認** | 12-16 以降の daily が数日分そろった後。`TOOL_PAIRS` に Claude Code を含む組（`ChatGPT+Claude Code`・`Gemini+Claude Code`）の日が出た時 | read-only で `[診断]` ログと試行回数（`gh run view <id> --log \| grep -E '試行\|品質チェックNG'`）を集計。コーディングエージェント日の記事は、難易度が「準備が必要」以上か・例文に「実在の利用者情報は入力せずダミーデータ」があるか・実データを渡す手順がないかを目視。5 回では収束しない日が続けば decision-maker に提示 | `site/src/content/care/*.md` の `difficulty` と `## 使えるプロンプト例` |
| 21 | **新しい組み合わせ `rpi-ai-camera-shelf` の初出の確認**（PR #141） | 日付と直近の履歴で選ばれる日（いつかは決まらない）の定時生成の後 | read-only で `site/src/content/physical/<日付>.md` の「提案の前提」に AI Camera の脚注が付き、`validate-citations.mjs <日付> --type=physical` が通ることを確認。落ちたら台帳の fact か禁止名の検査を見直す | `grep -l "rpi-ai-camera\|AI Camera" site/src/content/physical/*.md`、run ログの `出典検証` |

> 上表の 3〜14 は前回までの 2〜13 を番号だけ繰り下げた継続項目（5・9 は 11-23 に更新）。15・16 は 12-11 に追加（16 は 12-14 に更新）。17〜19 は 12-14 に追加。1 は前回の継続、2 は前回の 1 の継続。

### 却下候補（記録のみ）

| # | 項目 | 検討経緯 | 着手しない理由 | 参照条件 |
|---|------|---------|--------------|---------|
| 1 | 数値・バージョン・日付の機械照合ゲート（案 A） | 過去 42 日・数値を含む 235 文で試算 | 不一致 27 件はすべて誤検出で、実質の数値誤りは 0 件。10/29 のセキュリティ記事の監査でも数値は全て一致 | decision-maker からの明示指示、または別モデル監査で数値誤りが実際に出た時 |
| 2 | 別モデルによる裏付け判定を生成時のゲートに組み込む（案 B） | 意味の忠実性の監査で有効性は示唆された | #67 の効果は確認済みで必要性は下がった。コストと再生成の増加を伴う | decision-maker が指示した時 |
| 3 | 英語・欧州言語の語句の写し込み検出（案 C） | 簡体字検出の延長で検討 | 製品名・固有名詞の例外が多く誤検出が見込まれる。実害の報告がない | decision-maker からの明示指示時のみ |
| 4 | 公式の対策節・用語解説を補助資料として別途収集する工程（codex 提案） | セキュリティ版で対策が空になりやすい対策として検討（用語は固定辞書で解消済み） | 初版では軽量版（抜粋を 1500 字に拡大し対策節優先）で始め、実データで空率を測る判断（decision-maker 確認済み）。条件待ち 2 の結果で判断 | 条件待ち 2 で空率が高いと分かり、decision-maker が指示した時 |
| 5 | 更新された注意喚起（同一 URL）の再採用 | JPCERT の注意喚起は同じ URL に追記される（codex 指摘） | 既存の既出 URL 除外をそのまま使う。更新の取りこぼしが実際に分かった時点で追加する | 取りこぼしが確認された時、または decision-maker の指示 |
| 6 | 除外したテーマの出典を、翌日以降の既出 URL 扱いから外す | silent-failure-hunter 指摘（AI 版と同じ設計だがセキュリティ版は影響が大きい） | `::warning::` で見える。重要情報の取りこぼしが実際に起きてから | 取りこぼしが確認された時 |
| 7 | 週刊まとめへのセキュリティ版の組み込み、`curate-weekly.mjs` の Stage A/B 重複の解消、Cloud Scheduler の変更 | セキュリティ版の範囲検討 | 要望は「毎日」で週刊は別パイプライン。重複の解消は週刊の挙動変更リスク。Scheduler は `daily.yml` 内のステップ追加で足りた | decision-maker からの明示指示時のみ |
| 8 | `rehype-sanitize` の導入 | stored XSS の対策案として提示された | 既存の版の表示（`<strong>`・介護版の要素）に影響しうる。入力側の拒否・無害化で塞いだ | 入力側の対策で漏れが見つかった時 |
| 9 | 追加ソース候補: Krebs on Security（直近 3 日新着なし）、Wired AI、Hamel Husain、One Useful Thing、Google DeepMind、Mistral、heise（ドイツ語） | 海外ソース・セキュリティソースの拡充検討 | 更新が少ない、AI 専用でない、ドイツ語混入のリスク | decision-maker からの明示指示時のみ |
| 10 | anthropic.com の公式ニュース RSS | 2026-12-14 に再確認（`/rss.xml`・`/news/rss.xml` とも 404）。Claude 公式ブログ RSS（`claude.com/blog/rss.xml`）は #115 で追加済み。第三者の Olshansk/rss-feeds は news 293 件・最新 12-10 で取れる | 公式提供なし。個人運用の第三者フィードは出典の信頼性の観点で不採用（decision-maker が「公式 blog RSS のみ」を選択） | 公式が RSS を提供した時、または decision-maker が第三者フィードを許容した時 |
| 11 | Stage B の試行回数の増加（3 → 5 回）、`setup.sh deploy` の全体再適用、「当日記事が無い」ことの外部検知監視、インストールトークンの明示的な revoke、curate-care の品質ゲート再設計、福祉用具の貸与・販売の分離分類、workArea フィルタ / 関連記事リンク / 介護版カテゴリ偏り是正 / GA4 Data API 自動取得 / GA4 プロパティ再作成 / YouTube 動画コーナー / `source-tier.mjs` official ホワイトリスト拡張 / `/posts/[date]/` 詳細ページ h1 定型文（前回から継続） | 前回までの検討 | いずれも ROI 低、または decision-maker 起点の指示がない | decision-maker からの明示指示時のみ |

> ⚠️ 「優先順にすすめて」等の包括指示では上記却下候補は一切参照しない。条件待ちは trigger 充足を確認してから昇格する。
| 12 | 用語辞書の拡張・「新着の用語」絞り込み・用語ごとの出現記事一覧 | 用語集ページの発展として検討（AI が発想した候補） | 起点は decision-maker 領分。語数が増えて困る実害が出ていない | decision-maker からの明示指示時のみ |

> ⚠️ 「優先順にすすめて」等の包括指示では上記却下候補は一切参照しない。条件待ちは trigger 充足を確認してから昇格する。

| 13 | 重複排除の窓（7日）を縮めて公的機関の再掲を許す | 11-08・11-09 の公的機関 0 件の対策として検討（AI が発想） | 再掲が増え記事の新鮮さが落ちる。火曜以降に自然解消する見込み | 公的機関 0 件が火〜金にも繰り返された時、または decision-maker の指示 |
| 14 | `CHINESE_ONLY_TERMS` を過去記事の原題から広げる（候補抽出＋誤検出チェック） | 再発防止の次の一手として選択肢に提示した（AI 発想）。decision-maker は選ばなかった | 起点は decision-maker 領分。実害が出ていない語を先回りで足すと誤検出で再生成が空回りするリスクがある | リスト外の中国語の熟語が実際に本文へ残った時、または decision-maker の指示 |
| 15 | HN が公式の動画説明を上書きする件（#116 codex P2） | 同じ動画を HN が後から拾うと、重複排除で新しい方（HN）が残り、動画の説明欄が失われる | 起きるのは同じ動画を HN が拾った場合だけ。重複排除の優先順位という設計判断が絡む | 実際に説明欄が失われた記事が見つかった時 |
| 16 | `Import AI` が CI でだけ取得失敗 | 手元の `fetchFeed` では 20 件取得できる。CI では「取得失敗またはゼロ件」（GitHub Actions の実行元 IP が弾かれている可能性。CI からの実測は未実施） | 週刊で得られるのは週 1 件、閾値に余裕があり実害なし。次に `feeds.mjs` を触る時に「CI では取得不可（2026-12-14 時点）」を 1 行コメントとして同梱する程度 | 週刊の価値が必要になった時 |
| 17 | シェア用コピーへの一言要約 | ユーザーさんの「過剰かな？」に対し見送りを推奨。ボタンは AI 版のみ・今のコピー文（タイトル＋テーマ見出し＋URL）で足りる | LLM 要約は新しい AI 生成文となり検証と矛盾しうる。需要が未確認 | decision-maker から起点指示があった時（既存の「今日のポイント」先頭項目を機械的に使う案から） |
| 18 | X（Twitter）・Facebook・Bluesky・Mastodon の取得 | 2026-12-14 に疎通確認: Nitter 410・RSSHub 404・Reddit 404・Bluesky 検索 API 403。Facebook は公開投稿の API が実質なし。X の公式 API の料金・無料枠は**未確認**（断定していない）。YouTube は #116 で採用 | X・Facebook は現実的でない。Bluesky は認証つき調査が必要。SNS の短文は出典としての裏付けが弱い | decision-maker の起点指示があった時（X は最新の公式料金を確認してから） |
| 19 | anthropic.com/news の sitemap からの取得 | `sitemap.xml` に `/news/` の URL と更新日付はある | タイトル・概要が取れず、記事の材料にならない | 公式 RSS が出た時 |


### 再開可能性判定
✅ **再開可能** - 即着手なし。条件待ち 16〜18（12-21 月曜の AI 版・セキュリティ版の結果）が最優先の trigger。1（介護版の Gemini Notebook 出現日の確認）などは継続。

## 申し送り

- （12-15）`care-rebuild.yml` は `regenerate=true` で再収集から作り直す。同じ原因で落ちたら全体再実行を繰り返さず、`gh run view <id> --log \| grep -E '試行\|品質チェックNG\|診断'` で理由を読む。介護版は最終失敗時に両節の先頭 400 字を `[診断]` として出す
- （12-15）介護版をローカルで試すときは `GEMINI_ACCESS_TOKEN=$(gcloud auth print-access-token --account=hy.unimail.11@gmail.com) node scripts/build-care.mjs <日付>`。`data/raw-care/<日付>.json` と `site/src/content/care/<日付>.md` が未追跡で残るので、確認後に消す（CI の再生成と衝突する）
- （12-15）`gh pr merge` の前に `| tail` 等をつなぐと `pr-merge-gate` が拒否する（再確認）。単独で実行する
- （12-15）`codex review` は 1 ブランチ 2 回で、修正後の再確認に使い切ることがある。指摘の修正はテストと手動で確認する

- （12-14）`CLAUDE.md` は `AGENTS.md` へのシンボリックリンク。`sed -i` は symlink に使えず失敗する（`&&` 連結だと後続が止まる）。実体の `AGENTS.md` を編集する
- （12-14）フィードを `feeds.mjs` に足すと、固定 RSS の割当がずれて `scripts/test/fixtures/golden/collect-*` が変わる。意図した変化なら `UPDATE_GOLDEN=1 node --test scripts/test/digest-characterization.test.mjs` で更新し、差分が件数・並びだけであることを確認する
- （12-14）セキュリティ版だけを再生成する CI ワークフローは無い。手元で `GEMINI_ACCESS_TOKEN=$(gcloud auth print-access-token --account=hy.unimail.11@gmail.com) CLOUDSDK_ACTIVE_CONFIG_NAME=ai-notebot node scripts/build-security.mjs <日付> --strict` を実行し、記事・アーカイブを PR で入れ、`care-rebuild.yml -f regenerate=false` でデプロイする。LLM のテーマ分けは実行ごとに揺れる。**公開前に記事の事実関係を元データと照合する**（脚注検証は存在確認のみで、日付・条件の誤りは検出できない）
- （12-14）`collect-security.mjs` は `data/raw-security/<日付>.json` を上書きする。コミット済みの日付で効果を試すときは、先にファイルを退避して復元する
- （12-14）`gh pr merge` は単独コマンドのみ通る。`| tail` やセミコロン連結は `pr-merge-gate` が拒否する
- （12-14）セキュリティ版の公的機関（JPCERT/CC・IPA・JVN・CISA）は土日・月曜朝はほぼ更新がなく、記事が民間メディアだけを根拠にする日がある

- このシェルの gcloud 既定アカウントは別案件のもの（direnv が Bash サブシェルに効かない）。手動の gcloud は必ず `--project ai-notebot-yh --account hy.unimail.11@gmail.com` を付ける（`setup.sh` は明示済み）
- `setup.sh deploy` の完了メッセージ「Schedulerジョブ2本」は実際は 3 本（表示のみの不整合、次に触るときに直す）
- `gh pr merge` は CI（`test`）が実行中だと `pr-merge-gate` が拒否した（ダイアログで自由記述の回答になった）。`gh pr checks <番号> --watch` で完了を待ってから単独で実行する
- `gh pr merge` は単独コマンドでないと `pr-merge-gate` が拒否する（パイプ `| tail` も不可）。マージ前に最新コミットの CI（`gh pr checks`）を確認する
- 手動の `daily.yml`（入力なし）は AI 版・介護版・セキュリティ版をすべて作り直す。1 つの版だけ作り直したいときは、ローカルで `GEMINI_ACCESS_TOKEN=$(gcloud auth print-access-token --account=hy.unimail.11@gmail.com)` を渡して `node scripts/curate-security.mjs <date>`（収集済みの JSON を使う）→ `validate-citations.mjs <date> --type=security` → PR、が最小の範囲。反映は `care-rebuild.yml -f regenerate=false`
- BSD `sed -i` は日本語を含む置換で `unescaped newline` エラーになることがある。Edit ツールか Python で置換する（`&&` 連結だと後続が実行されずに気付きにくい）
- Playwright のスクリーンショット・保存先は `.playwright-mcp/` かリポジトリ配下に限られる（スクラッチパッドは不可）。ローカルのプレビューは `npx astro preview --port N`、終了時は `npx astro preview stop`
- `codex review` の 1 ブランチ上限 2 回を超える場合は AskUserQuestion で承認を得た後に限り `CODEX_REVIEW_APPROVED=1` を付けて再実行できる（自己判断での付与は不可）
- 公的機関のフィードは JPCERT/CC と JVN が同じ URL（`jvn.jp/vu/...`）を共有するため、片方で使用済みになると他方も既出扱いになる

- 中国語混入の検出は 2 層: 字単位 `findSimplifiedChinese`（簡体字）と語単位 `findChineseOnlyTerms`（日本語の字形に直された中国語の熟語）。脚注の出典タイトルは原題のまま載せるため検出対象外（呼び出し側が本文だけを渡す）
- 公開サイトへ本文の変更だけを反映するときは `gh workflow run care-rebuild.yml -f regenerate=false`（`main` への push だけでは自動デプロイされない）

## 残留プロセス

✅ 残留 Node プロセスなし（マシン全体チェック）。

## Issue Net 変化
- （12-18）Close 0 件 / 起票 0 件 / Net 0 件（AI が起票した Issue はなし。open Issue は 0 件）
- Close 数: 1 件（#122。自動起票された失敗通知で、12-15 の再生成成功により自動で CLOSED。こちらで閉じる操作はしていない）
- 起票数: 0 件（#122 は CI の自動起票）
- Net: +1 件（実質。AI が起票した Issue はなし）


## 最終結論

✅ **セッション終了可** — PR #141 マージ済み・本番デプロイ済み（run 50209717869 success）。executor 領分の作業はゼロ。

- OPEN PR: 本ハンドオフ PR のみ / open Issue: 0 件 / Git clean / 即着手 = 0、条件待ち = 20（21 を追加）
- 次の確認は、新しい組み合わせ `rpi-ai-camera-shelf` が選ばれた日の出典検証（条件待ち 21）と、12-21（月）の AI 版・セキュリティ版（条件待ち 16〜18）
- §4.6 同根再発スキャン: 候補 0 件（修正 PR なし）。§4.7: 該当なし
- 残留プロセスなし

---
（以下は 12-15 時点の最終結論。履歴として残す）

✅ **セッション終了可** — 介護版 12-15 は公開済み（`/care/2026-12-15/` HTTP 200）。題材の拡張と、日替わり 2 系統指定を反映済み（PR #123・#124・#125 マージ）。executor 領分の作業はゼロ。

- OPEN PR: 本ハンドオフ PR のみ / open Issue: 0 件 / Git clean / 即着手 = 0、条件待ち = 19（9・15 は解決済み、20 を追加）
- 次の確認は 12-16 以降の介護版の収束（条件待ち 20）と、12-21（月）の AI 版・セキュリティ版（条件待ち 16〜18）
- §4.6 同根再発スキャン: 候補 1 件（介護版の品質ゲート連鎖 #123→#124→#125）。#125 で設計転換、CI での収束率は未測定。§4.7: 基準 1・3 に該当、収束は条件待ち 20 で確認
- 残留プロセスなし
