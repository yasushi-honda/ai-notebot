# ハンドオフ（最新）

- セッション: 2026-12-28（セキュリティ版の欠刊を解消し、コラムと週刊まとめの手口解説を追加。PR #164・#165・#166 をマージし本番反映）
- 更新日: 2026-12-28

## セッション概要

### 欠刊の解消（PR #164）
- 12-28（月）のセキュリティ版は、過去7日の既出を除くと候補が8件で、下限10件に届かず欠刊になった（Issue #163）
- 下限を 10→5 に緩めて当日中に公開（5テーマ、対策7件）。#163 は自動で CLOSED

### ニュースを作れない日のコラム（PR #165）
- 出るのは、候補4件以下か収集・生成の失敗の日だけ（ユーザーさんの決定。定期掲載はしない）
- LLM を使わない。台帳 `scripts/lib/security-column-topics.mjs`（IPA・警察庁の本文を読んで確認し、各文に引用 `quote`）と、直近7日の対策の再掲（2テーマ）
- 後の定時枠でニュースを作れたら置き換える。失敗 Issue はコラムの日も起票し、ニュースのデプロイ後に閉じる
- コラムも出ない場合: Google Cloud の認証か、先に走る AIトレンド版の生成が失敗したとき

### 週刊まとめの手口解説（PR #166）
- 2027-01-03 公開号から、末尾に手口を1件（6話題を順に。7週目で一巡）。参照は `data/raw-weekly/<週の開始日>.json`
- 節の組み立てに失敗すると、節だけ省いて公開する（警告ログのみ。Issue は立たず、後続の定時実行はスキップする）

### 教訓
- IPA の相談窓口の休止期間は、注意喚起（12/29〜1/3）と窓口ページ（12/28 17時〜1/4 10時）で違った。窓口ページを採った
- 引用が原文にあることと、掲載文が引用の範囲内であることは別。被害後の対処が途中で切れていた指摘は、evaluator が原文の前後を読んで見つけた
- `TaskStop` は codex-companion の内部ジョブを止めない（`cancel <id>` が必要）

## ドキュメント整合性

| 項目 | 状態 | 備考 |
|---|---|---|
| ADR | ✅ | `adr-2026-10-29-security-digest.md` §10（コラム）、`adr-2026-09-14-weekly-digest.md` 追記（手口解説） |
| CLAUDE.md（実体は AGENTS.md）↔ 実装 | ✅ | コラムと手口解説を反映済み |

## 品質ゲート

| 項目 | 状態 |
|---|---|
| テスト | ✅ `node --test scripts/**/*.test.mjs` 744件 pass（#166 の時点） |
| レビュー | ✅ codex review（#164 1回、#165・#166 各2回）、evaluator（#165・#166）、silent-failure-hunter（#165） |
| 本番反映 | ✅ `care-rebuild.yml -f regenerate=false` success。12-28 の記事と About を確認 |
| 未確認 | コラムと手口解説の本番表示（まだ出る日が来ていない） |

## 同根再発スキャン（§4.6）と対症療法判定（§4.7）

- **同根あり**: 「直近の記事で使い切った後の候補不足」は、11-01・11-09（セキュリティ版）、11-23・11-30・12-14（AI版・セキュリティ版）に続く再発
- **真因（実測）**: 12-28 は収集期間の記事 120 件のうち、過去7日の既出除外で 9 件まで減った。窓を広げても増えない
- **§4.7**: 基準1（下限の緩和は症状の遮断）と基準3（30日以内に同症状の修正 #120）に該当。外部要因は WebSearch で見つからず
- **判断**: 下限の緩和は暫定。欠刊を防ぐ構造側の手当てはコラム（#165）。次に出るとしたら、年末年始（12-29〜01-03）でテーマが3つ作れない日で、その場合はコラムになるはず

## 次のアクション（3分割・SKILL.md §2.5）

### 即着手タスク
即着手タスクなし。

### 条件待ち（明示trigger付き）

| # | 項目 | trigger（充足条件） | 充足時のタスク | 充足確認方法 |
|---|------|------------------|--------------|------------|
| 23 | **手口解説の初回掲載の確認**（#166） | 2027-01-03 10:30 JST の後 | 節が末尾に付き、`data/raw-weekly/` がコミットされたかを確認。無ければ run の `::warning::[curate-weekly]` を読み、ユーザーさんに報告（手動の作り直しはニュース本文も変わる） | `git pull` のあと `grep -c '手口を知る' site/src/content/weekly/2026-12-27.md`、`ls data/raw-weekly` |
| 24 | **コラムの初回表示の確認**（#165） | `kind: "column"` の記事が出た日 | 本番の表示と、失敗 Issue の起票・クローズを確認 | `grep -l '^kind: "column"' site/src/content/security/*.md` |
| 25 | 台帳の見直し | 大型連休の前（2027年4月中旬）か、ユーザーさんの指示 | 出典ページを開き直し、`quote` と `confirmedAt` を更新（年末年始の窓口休止の文は 2027-01-04 で自動的に出なくなる） | `scripts/lib/security-column-topics.mjs` |
| 18 | 月曜ソース数しきい値の緩和（#113）を戻すか | ユーザーさんの判断（12-21・12-28 は AI版 sources=14 で緩和は不要だった） | 指示があれば `scripts/lib/archive-thresholds.mjs` を修正 | 月曜の run の `sources=` |
| 26 | 採点ゲート（Decision 2）を on にするか | 本番の shadow 実行が条件（7回以上・150候補以上・全件成功6回以上・境界例の人手ラベル20件以上で誤り0）を満たし、ユーザーさんが判断 | PR 2 で `DECISION_GATE_MODE=on`。詳細: `docs/adr/adr-2026-12-19-decision-gate.md` | CI の `[decision-gate]` ログを集計 |
| 1 | **介護版の確認の残り（新名が本文に出る日の確認、公的機関の引用が 1 件にとどまる傾向）**（11-15〜11-20 は確認済み: 上記） | Notebook 系を扱う記事が出た日、または 11-21 以降の daily で引用 1 件が続く時 | read-only で新しい介護版の記事に Gemini Notebook 等が出たか（旧名が残っていないか）、`data/raw-care/` の official 件数が 1 件のままか、`generate` が失敗していないかを確認。1 件が続く・失敗が再発するなら、追加検索の上限を 3 回にする案か許可リストの拡張を decision-maker に提示 | `grep -l 'Gemini Notebook' site/src/content/care/*.md`（旧名 `NotebookLM` が本文に残っていないかも確認）、`grep -c '"tier": *"official"' data/raw-care/<date>.json` |
| 2 | **新ガード（中国語の熟語検出）の本番動作確認**（前回の 1 を継続） | 2026-11-12 以降の daily の後（11-12・11-13 は実行済み） | read-only で run ログに `本文に中国語` の再生成の記録があるか、新しい記事に未翻訳の中国語が残っていないかを確認。誤検出で再生成が空回りしていれば `CHINESE_ONLY_TERMS` を見直す提案（write は指示後） | `gh run view <id> --log \| grep '本文に中国語'`、`grep -rn '開箱' site/src/content` |
| 3 | **対策の空率の測定と、公式補助取得の要否判断** | セキュリティ版の記事が 5 日分以上そろっている（満たした）。決裁者の指示または次の点検機会 | read-only で記事ごとの対策件数・`::warning::`・要約補強の成功率・除外テーマ数を集計し、別モデルで出典忠実性を再監査。空率が高ければ plan mode で設計提案 | `site/src/content/security/*.md` の `### すぐできる対策` を集計 |
| 4 | **用語辞書の定義文の人による確認** | decision-maker が辞書（46語）を確認、または確認を依頼 | 誤りがあれば `security-glossary.mjs` を修正（write は指示後） | `scripts/lib/security-glossary.mjs` の `SECURITY_TERMS` |
| 5 | **セキュリティ版の祝日・週末の収集確認**（11-23 分は実施済み: 公的機関の項目が 0 件で、一次情報を含まない記事になった。`collect-security` の警告） | 次に週末・祝日明けの daily が出た後 | read-only で公的機関の項目数を集計し、0 件が続くなら decision-maker に窓の拡大か重複排除窓の見直し（却下候補 13）を提示 | `data/raw-security/<date>.json` をソース別に集計 |
| 6 | AI 版 `curate.mjs` の本文に生 HTML・リンクの拒否を入れる | decision-maker からの修正指示 | セキュリティ版の `findUnsafeMarkup` を AI 版の Stage B の `evaluate` にも適用する（介護版には既にある）。本文は外部フィードに影響されるため同じ経路で露出している。修正（write）なので起点は decision-maker | `grep -n findUnsafeMarkup scripts/curate.mjs`（現状ヒットなし） |
| 7 | Stage B のテーマ除外の実環境確認（前回から継続） | daily の run ログに「除外したテーマ」が頻発した時 | 10/24 の run で 1 件（脚注欠落 3 試行連続 NG）を確認済み。頻発するなら脚注指示の見直し | `gh run view <id> --log \| grep '除外したテーマ'`（リポジトリ内で実行） |
| 8 | NVIDIA Developer Blog の追加（前回から継続） | `developer.nvidia.com` の名前解決が安定して通ること | `fetchFeed` 経由で取得・直近 3 日の新着を確認し、問題なければ `feeds.mjs` に 1 行追加 | `node -e` で `fetchFeed` を呼ぶ（`scripts/lib/rss.mjs`） |
| 10 | アラートメールの受信確認（前回から継続） | decision-maker が `hy.unimail.11@gmail.com` の受信箱を確認（AI 代行不可） | 届いていなければ通知チャネルを調査 | decision-maker 本人が確認 |
| 11 | GA4 データ反映の再確認（前回から継続） | decision-maker 本人の Google ログインでの確認（AI 代行不可） | analytics.google.com で DebugView / リアルタイムレポートを確認 | decision-maker 本人が確認 |
| 12 | 「福祉用具」targetServices が生成記事で選ばれるか（前回から継続） | 次回以降の daily.yml / care-rebuild.yml の自然な実行（確率的） | `site/src/content/care/` の新規記事に出現するか確認。長期間出現しなければ `collect-care.mjs` のテーマ指示を見直す | `grep -l '福祉用具' site/src/content/care/*.md` |
| 13 | `content.config.ts` の themes フィールド影響分析（前回から継続） | decision-maker からの実行指示 | `/impact-analysis` 実行（read-only） | 明示指示の有無 |
| 14 | care-rebuild.yml の FETCH_HEAD 方式への統一（前回から継続） | 次に care-rebuild.yml の YAML 自体を編集する用事、または明示指示 | Sync ステップを `git fetch origin main && git reset --hard FETCH_HEAD` に統一 | `grep -n "git reset" .github/workflows/care-rebuild.yml` |
| 18 | **月曜ソース数しきい値の緩和（#113）を戻すか残すか** | 12-21 の AI 版の結果 | 12-14 は緩和なしでも 18 ソースで通っていたため、戻す案を decision-maker に判断材料として出す（write は指示後） | `scripts/lib/archive-thresholds.mjs` |
| 19 | 公式ページ本文による要約の補強（YouTube 説明欄が薄い場合） | 数日分の記事で YouTube 由来項目の質を見て decision-maker が必要と判断 | セキュリティ版の「短い要約を元ページ本文で補強」する仕組みをトレンド版にも広げる別 PR（新規機能のため plan mode） | 記事の YouTube 由来の文の裏付け |
| 20 | **介護版の日替わり 2 系統指定（#125）の収束確認と、コーディングエージェントを含む組の初出の目視確認** | 12-16 以降の daily が数日分そろった後。`TOOL_PAIRS` に Claude Code を含む組（`ChatGPT+Claude Code`・`Gemini+Claude Code`）の日が出た時 | read-only で `[診断]` ログと試行回数（`gh run view <id> --log \| grep -E '試行\|品質チェックNG'`）を集計。コーディングエージェント日の記事は、難易度が「準備が必要」以上か・例文に「実在の利用者情報は入力せずダミーデータ」があるか・実データを渡す手順がないかを目視。5 回では収束しない日が続けば decision-maker に提示 | `site/src/content/care/*.md` の `difficulty` と `## 使えるプロンプト例` |
| 22 | **M5StickS3 の組み合わせ 4 件の初出の確認**（PR #143） | 各組み合わせが選ばれた日の定時生成の後（12-19 は `sticks3-lan-parent-stt` の見込み） | read-only で `site/src/content/physical/<日付>.md` の「提案の前提」に StickS3 の脚注が付き、`validate-citations.mjs <日付> --type=physical` が通ることを確認。LAN・VPN の案は「データの流れ」に親機が出て、クラウドの語が混ざっていないか目視。落ちたら台帳の fact か `host` 検査を見直す | `grep -l "StickS3" site/src/content/physical/*.md`、run ログの `出典検証` |

> 解決済み: 9（Reddit 削除）・15（retry ジョブ）・16・17（12-21 月曜は AI版・セキュリティ版とも通過。12-28 の欠刊は上記）・21（AI Camera は 12-22 の記事に出典つきで掲載）。22 は StickS3 の記事が出ていることまで確認し、LAN・VPN 案の目視は未確認。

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
| 12 | 用語辞書の拡張・「新着の用語」絞り込み・用語ごとの出現記事一覧 | 用語集ページの発展として検討（AI が発想した候補） | 起点は decision-maker 領分。語数が増えて困る実害が出ていない | decision-maker からの明示指示時のみ |
| 13 | 重複排除の窓（7日）を縮めて公的機関の再掲を許す | 11-08・11-09 の公的機関 0 件の対策として検討（AI が発想） | 再掲が増え記事の新鮮さが落ちる。火曜以降に自然解消する見込み | 公的機関 0 件が火〜金にも繰り返された時、または decision-maker の指示 |
| 14 | `CHINESE_ONLY_TERMS` を過去記事の原題から広げる（候補抽出＋誤検出チェック） | 再発防止の次の一手として選択肢に提示した（AI 発想）。decision-maker は選ばなかった | 起点は decision-maker 領分。実害が出ていない語を先回りで足すと誤検出で再生成が空回りするリスクがある | リスト外の中国語の熟語が実際に本文へ残った時、または decision-maker の指示 |
| 15 | HN が公式の動画説明を上書きする件（#116 codex P2） | 同じ動画を HN が後から拾うと、重複排除で新しい方（HN）が残り、動画の説明欄が失われる | 起きるのは同じ動画を HN が拾った場合だけ。重複排除の優先順位という設計判断が絡む | 実際に説明欄が失われた記事が見つかった時 |
| 16 | `Import AI` が CI でだけ取得失敗 | 手元の `fetchFeed` では 20 件取得できる。CI では「取得失敗またはゼロ件」（GitHub Actions の実行元 IP が弾かれている可能性。CI からの実測は未実施） | 週刊で得られるのは週 1 件、閾値に余裕があり実害なし。次に `feeds.mjs` を触る時に「CI では取得不可（2026-12-14 時点）」を 1 行コメントとして同梱する程度 | 週刊の価値が必要になった時 |
| 17 | シェア用コピーへの一言要約 | ユーザーさんの「過剰かな？」に対し見送りを推奨。ボタンは AI 版のみ・今のコピー文（タイトル＋テーマ見出し＋URL）で足りる | LLM 要約は新しい AI 生成文となり検証と矛盾しうる。需要が未確認 | decision-maker から起点指示があった時（既存の「今日のポイント」先頭項目を機械的に使う案から） |
| 18 | X（Twitter）・Facebook・Bluesky・Mastodon の取得 | 2026-12-14 に疎通確認: Nitter 410・RSSHub 404・Reddit 404・Bluesky 検索 API 403。Facebook は公開投稿の API が実質なし。X の公式 API の料金・無料枠は**未確認**（断定していない）。YouTube は #116 で採用 | X・Facebook は現実的でない。Bluesky は認証つき調査が必要。SNS の短文は出典としての裏付けが弱い | decision-maker の起点指示があった時（X は最新の公式料金を確認してから） |
| 19 | anthropic.com/news の sitemap からの取得 | `sitemap.xml` に `/news/` の URL と更新日付はある | タイトル・概要が取れず、記事の材料にならない | 公式 RSS が出た時 |

> ⚠️ 「優先順にすすめて」等の包括指示では却下候補を参照しない。条件待ちは trigger 充足を確認してから昇格する。
> 追加の却下候補（今回）: 手口解説の節が省かれたときの Issue 起票、手口の話題の追加（いずれもユーザーさんに選択肢として示し、今回は選ばれなかった）。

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
- （12-28）コラムの手元確認は `node scripts/column-security.mjs <日付> --preview=<dir>`。`--write` は `build-security.mjs` 用
- （12-28）サイトを別コピーでビルドするときは、`node_modules` をリンクではなく実体コピー（`cp -cR`）にする
- （12-28）12-15〜12-19 のセッションの詳細は [archive/2026-12-history.md](archive/2026-12-history.md)

## 残留プロセス

✅ 残留 Node プロセスなし（マシン全体チェック）。確認用のローカルサーバーは停止済み。

## Issue Net 変化

- Close 数: 1 件（#163。自動起票され、記事の生成成功で自動 CLOSED）
- 起票数: 0 件（AI が起票した Issue はなし）
- Net: +1 件

## 最終結論

✅ **セッション終了可** — #164・#165・#166 はマージ・本番反映済み。open Issue 0 件。即着手 0 件。

- OPEN PR: 本ハンドオフ PR のみ
- 次に見る日: 2027-01-03 の週刊まとめ（条件待ち 23）
- §4.6: 同根あり（候補不足の再発）。構造側の手当てはコラム。§4.7: 基準1・3 に該当、外部要因なし
