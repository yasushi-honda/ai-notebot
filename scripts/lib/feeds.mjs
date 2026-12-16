/**
 * RSS/Atom ソース定義テーブル。ソースの追加・削除はこのファイルの編集のみで完結する。
 * 全 URL は 2026-09-10 時点で実疎通確認済み（HTTP 200）。
 *
 * 除外した候補と理由:
 * - anthropic.com の公式ニュース RSS: 提供なし（/rss.xml, /news/rss.xml とも 404）
 *   → 代替として GitHub の Claude Code リリース Atom と、claude.com/blog/rss.xml（2026-12-14 追加）を採用
 * - Meta AI blog RSS (ai.meta.com/blog/rss/): 404（代わりに engineering.fb.com/feed/ を採用）
 * - Mistral AI news feed (mistral.ai/news/feed.xml): 404
 * - VentureBeat AI (venturebeat.com/category/ai/feed/): 2026-09-13時点でVercelのbot対策
 *   （Security Checkpoint）により恒久的に429、フィード自体が実質利用不能と判断し除外
 * - Google Developers Blog (developers.googleblog.com/feeds/posts/default): 2026-09-13時点で
 *   フィード側の仕様変更によりitemにpubDateが含まれなくなった。取得時刻をフォールバックする
 *   案も検討したが、フィードのバックログにある古い記事まで「本日の新着」として鮮度フィルタを
 *   通過してしまう懸念（codex reviewで指摘）があるため、正確性を優先し除外
 * - NVIDIA Developer Blog (developer.nvidia.com/blog/feed/): 2026-10-20 に curl では200・100件取得できたが、
 *   その後の再確認で名前解決に失敗し fetchFeed 経由の取得を検証できなかったため見送り（再検討可）
 * - 2026-10-20 の追加検討で除外: The Batch(404) / Ahead of AI(接続不可) / Microsoft Research(403) /
 *   Qwen Blog・Chip Huyen(更新停止) / heise(AI専用でなくドイツ語混入リスク)
 */

/** @type {Array<{source: string, category: 'vendor'|'media'|'japanese'|'official', urls: string[]}>} */
export const RSS_FEEDS = [
  // --- vendor: 公式ブログ・リリース ---
  { source: 'OpenAI', category: 'vendor', urls: ['https://openai.com/news/rss.xml'] },
  { source: 'Google AI', category: 'vendor', urls: ['https://blog.google/technology/ai/rss/'] },
  { source: 'Google Cloud Blog', category: 'vendor', urls: ['https://cloudblog.withgoogle.com/rss/'] },
  { source: 'Hugging Face Blog', category: 'vendor', urls: ['https://huggingface.co/blog/feed.xml'] },
  // Anthropic は公式 RSS 未提供のため、Claude Code のリリースノートを代替一次ソースとする
  { source: 'Claude Code (Anthropic)', category: 'vendor', urls: ['https://github.com/anthropics/claude-code/releases.atom'] },
  // Claude 公式ブログ（製品・活用記事）。2026-12-14 に fetchFeed 経由で疎通確認（50件、最新 12-11）。
  // anthropic.com/news・/research の公式 RSS は未提供のまま（個人運用の第三者フィードは出典の信頼性の観点で不採用）
  { source: 'Claude Blog (Anthropic)', category: 'vendor', urls: ['https://claude.com/blog/rss.xml'] },
  { source: 'Meta Engineering', category: 'vendor', urls: ['https://engineering.fb.com/feed/'] },
  { source: 'AWS Machine Learning Blog', category: 'vendor', urls: ['https://aws.amazon.com/blogs/machine-learning/feed/'] },

  // --- media: 技術メディア ---
  { source: 'TechCrunch AI', category: 'media', urls: ['https://techcrunch.com/category/artificial-intelligence/feed/'] },
  { source: 'The Verge AI', category: 'media', urls: ['https://www.theverge.com/rss/ai-artificial-intelligence/index.xml'] },
  { source: 'Ars Technica', category: 'media', urls: ['https://feeds.arstechnica.com/arstechnica/technology-lab'] },
  { source: 'MIT Technology Review AI', category: 'media', urls: ['https://www.technologyreview.com/topic/artificial-intelligence/feed'] },
  { source: 'Lobsters (ai tag)', category: 'media', urls: ['https://lobste.rs/t/ai.rss'] },
  // 独立系ブログ・ニュースレター（実際に試した知見や分析。2026-10-20 実疎通確認・直近1週間内に更新あり）
  { source: 'Simon Willison', category: 'media', urls: ['https://simonwillison.net/atom/everything/'] },
  { source: 'Latent Space', category: 'media', urls: ['https://www.latent.space/feed'] },
  { source: 'Interconnects', category: 'media', urls: ['https://www.interconnects.ai/feed'] },
  { source: 'Import AI', category: 'media', urls: ['https://importai.substack.com/feed'] },
  // AI 専門メディア。土日・月曜朝も更新があり、月曜の候補枯渇（2026-12-14 に sources=9・候補47件で停止）を和らげる。
  // 2026-12-14 に fetchFeed 経由で疎通確認（直近の記事は 12-13、全件が直近28日内）。
  { source: 'The Decoder', category: 'media', urls: ['https://the-decoder.com/feed/'] },
  { source: 'MarkTechPost', category: 'media', urls: ['https://www.marktechpost.com/feed/'] },

  // --- YouTube 公式チャンネル（製品発表の動画）---
  // 説明欄は <media:description>（parseFeed が読む）。2026-12-14 に fetchFeed 経由で疎通確認。
  // 認証不要の公式 RSS。説明欄が空のチャンネルは要約が空になるため、追加前に説明欄の有無を確認すること。
  { source: 'Anthropic (YouTube)', category: 'vendor', urls: ['https://www.youtube.com/feeds/videos.xml?channel_id=UCrDwWp7EBBv4NwvScIpBDOA'] },
  { source: 'OpenAI (YouTube)', category: 'vendor', urls: ['https://www.youtube.com/feeds/videos.xml?channel_id=UCXZCJLdBC09xxGZ6gcdrc6A'] },
  { source: 'Google DeepMind (YouTube)', category: 'vendor', urls: ['https://www.youtube.com/feeds/videos.xml?channel_id=UCP7jMXSY2xbc3KCAE0MHQ-A'] },
  { source: 'Google for Developers (YouTube)', category: 'vendor', urls: ['https://www.youtube.com/feeds/videos.xml?channel_id=UC_x5XG1OV2P6uZZ5FSM9Ttw'] },
  { source: 'AI at Meta (YouTube)', category: 'vendor', urls: ['https://www.youtube.com/feeds/videos.xml?channel_id=UC04FyDIvYXNecpbG8gyOw4A'] },
  { source: 'NVIDIA (YouTube)', category: 'vendor', urls: ['https://www.youtube.com/feeds/videos.xml?channel_id=UCL-g3eGJi1omSDSz48AML-g'] },

  // --- japanese: 日本語ソース ---
  { source: 'Zenn (AI トピック)', category: 'japanese', urls: ['https://zenn.dev/topics/ai/feed'] },
  { source: 'Qiita (AI タグ)', category: 'japanese', urls: ['https://qiita.com/tags/ai/feed'] },
  { source: 'ITmedia AI+', category: 'japanese', urls: ['https://rss.itmedia.co.jp/rss/2.0/aiplus.xml'] },
  { source: 'はてなブックマーク (IT)', category: 'japanese', urls: ['https://b.hatena.ne.jp/hotentry/it.rss'] },
];

/**
 * 独立版「毎日のローカルAI・フィジカルAI」（collect-edge.mjs）のソース。AIトレンド版の RSS_FEEDS とは別枠で管理する。
 * 除外した候補（2026-12-16 時点）: The Robot Report・ロボスタ・M5Stack ニュースは fetchFeed 経由でゼロ件、llama.cpp のリリースはビルド番号だけで
 * ノイズ、NVIDIA Developer Blog は AI 全般で主題に絞れず、Hackaday は AI が主題でない記事が大半。
 * 2026-12-16 に fetchFeed 経由で疎通確認（Zenn 各20件・直近7日内に全件、Qiita 各4件、公式・メディア3本）。
 *
 * category: 'official'（公式）/ 'media'（メディア）/ 'community'（個人の実践記事）。収集の健全性判定と、
 *   記事での扱い（実践記事は筆者の報告として帰属を残す）に使う。
 * platform: 同じサービスのフィードが複数取れただけで「取得できた」と判定しないための区分。
 *
 * 除外した候補と理由: llama.cpp のリリース（ほぼ毎日ビルド番号だけ）・NVIDIA Developer Blog（AI全般で主題に絞れない）・
 * Hackaday（更新が少なくAI以外が大半）・The Robot Report / ロボスタ / ロボスタ Watch（fetchFeed 経由でゼロ件）。
 */
/** @type {Array<{source: string, category: 'official'|'media'|'community', platform: string, urls: string[]}>} */
export const EDGE_EDITION_FEEDS = [
  // --- official / media: 端末の中でAIモデルを動かす話（機器・センサー・ロボットはフィジカルAI版が扱う）---
  { source: 'Ollama (GitHub Releases)', category: 'official', platform: 'github', urls: ['https://github.com/ollama/ollama/releases.atom'] },
  { source: 'llama.cpp (GitHub Releases)', category: 'official', platform: 'github', urls: ['https://github.com/ggml-org/llama.cpp/releases.atom'] },
  { source: 'Hugging Face blog', category: 'official', platform: 'huggingface', urls: ['https://huggingface.co/blog/feed.xml'] },
  { source: 'Apple Machine Learning Research', category: 'official', platform: 'apple', urls: ['https://machinelearning.apple.com/rss.xml'] },
  { source: 'Android Developers Blog', category: 'official', platform: 'android', urls: ['https://android-developers.googleblog.com/feeds/posts/default'] },
  // --- community ---
  { source: 'Zenn（ローカルLLM）', category: 'community', platform: 'zenn', urls: ['https://zenn.dev/topics/ローカルllm/feed'] },
  { source: 'Zenn（Ollama）', category: 'community', platform: 'zenn', urls: ['https://zenn.dev/topics/ollama/feed'] },
  { source: 'Zenn（llama.cpp）', category: 'community', platform: 'zenn', urls: ['https://zenn.dev/topics/llamacpp/feed'] },
  { source: 'Zenn（LM Studio）', category: 'community', platform: 'zenn', urls: ['https://zenn.dev/topics/lmstudio/feed'] },
  { source: 'Qiita（ローカルLLM）', category: 'community', platform: 'qiita', urls: ['https://qiita.com/tags/ローカルLLM/feed'] },
  { source: 'Qiita（Ollama）', category: 'community', platform: 'qiita', urls: ['https://qiita.com/tags/ollama/feed'] },
  { source: 'Qiita（llama.cpp）', category: 'community', platform: 'qiita', urls: ['https://qiita.com/tags/llama.cpp/feed'] },
  { source: 'Qiita（LM Studio）', category: 'community', platform: 'qiita', urls: ['https://qiita.com/tags/lmstudio/feed'] },
];

/**
 * フィジカルAI版（collect-edge.mjs --edition=physical）のソース。機器・センサー・ウェアラブル・カメラ・ロボットを使うAIの
 * ニュースと実践記事。2026-12-16 に fetchFeed 経由で疎通・更新頻度を確認し、通ったものだけを採用した。
 *
 * category: 'official'（公式）/ 'media'（メディア）/ 'community'（個人の実践記事）。platform は、同じサービスのフィードが
 * 複数取れただけで「取得できた」と判定しないための区分（edge-health.mjs）。
 *
 * 除外した候補: The Robot Report・Robohub・ロボスタ・Hackster.io 本体・SparkFun・Edge Impulse（ゼロ件）、
 * arXiv cs.RO（毎日100件超の英語論文で、候補が論文に偏る。初版では入れない）、Adafruit blog（販促の製品紹介が大半）。
 * スマートフォン・スマートウォッチ・Web カメラの公式・メディアのニュースは少ない（Android Developers Blog が Wear OS を含む）。
 */
/** @type {Array<{source: string, category: 'official'|'media'|'community', platform: string, urls: string[]}>} */
export const PHYSICAL_FEEDS = [
  // --- official / media ---
  { source: 'Raspberry Pi News', category: 'official', platform: 'raspberrypi', urls: ['https://www.raspberrypi.com/news/feed/'] },
  { source: 'Arduino blog', category: 'official', platform: 'arduino', urls: ['https://blog.arduino.cc/feed/'] },
  { source: 'Seeed Studio blog', category: 'official', platform: 'seeed', urls: ['https://www.seeedstudio.com/blog/feed/'] },
  { source: 'M5Stack news', category: 'official', platform: 'm5stack', urls: ['https://m5stack.com/blogs/news.atom'] },
  { source: 'Android Developers Blog', category: 'official', platform: 'android', urls: ['https://android-developers.googleblog.com/feeds/posts/default'] },
  { source: 'CNX Software', category: 'media', platform: 'cnx', urls: ['https://www.cnx-software.com/feed/'] },
  { source: 'Hackster news', category: 'media', platform: 'hackster', urls: ['https://www.hackster.io/news.atom'] },
  { source: 'IEEE Spectrum Robotics', category: 'media', platform: 'ieee', urls: ['https://spectrum.ieee.org/feeds/topic/robotics.rss'] },
  { source: 'TechCrunch Robotics', category: 'media', platform: 'techcrunch', urls: ['https://techcrunch.com/category/robotics/feed/'] },
  // --- community: Zenn ---
  { source: 'Zenn（M5Stack）', category: 'community', platform: 'zenn', urls: ['https://zenn.dev/topics/m5stack/feed'] },
  { source: 'Zenn（ESP32）', category: 'community', platform: 'zenn', urls: ['https://zenn.dev/topics/esp32/feed'] },
  { source: 'Zenn（Arduino）', category: 'community', platform: 'zenn', urls: ['https://zenn.dev/topics/arduino/feed'] },
  { source: 'Zenn（IoT）', category: 'community', platform: 'zenn', urls: ['https://zenn.dev/topics/iot/feed'] },
  { source: 'Zenn（ロボット）', category: 'community', platform: 'zenn', urls: ['https://zenn.dev/topics/ロボット/feed'] },
  { source: 'Zenn（ROS）', category: 'community', platform: 'zenn', urls: ['https://zenn.dev/topics/ros/feed'] },
  { source: 'Zenn（LeRobot）', category: 'community', platform: 'zenn', urls: ['https://zenn.dev/topics/lerobot/feed'] },
  { source: 'Zenn（センサー）', category: 'community', platform: 'zenn', urls: ['https://zenn.dev/topics/センサー/feed'] },
  { source: 'Zenn（Raspberry Pi）', category: 'community', platform: 'zenn', urls: ['https://zenn.dev/topics/raspberrypi/feed'] },
  { source: 'Zenn（Wear OS）', category: 'community', platform: 'zenn', urls: ['https://zenn.dev/topics/wearos/feed'] },
  { source: 'Zenn（スマートウォッチ）', category: 'community', platform: 'zenn', urls: ['https://zenn.dev/topics/スマートウォッチ/feed'] },
  { source: 'Zenn（MediaPipe）', category: 'community', platform: 'zenn', urls: ['https://zenn.dev/topics/mediapipe/feed'] },
  { source: 'Zenn（OpenCV）', category: 'community', platform: 'zenn', urls: ['https://zenn.dev/topics/opencv/feed'] },
  // --- community: Qiita ---
  { source: 'Qiita（M5Stack）', category: 'community', platform: 'qiita', urls: ['https://qiita.com/tags/m5stack/feed'] },
  { source: 'Qiita（ESP32）', category: 'community', platform: 'qiita', urls: ['https://qiita.com/tags/esp32/feed'] },
  { source: 'Qiita（Arduino）', category: 'community', platform: 'qiita', urls: ['https://qiita.com/tags/arduino/feed'] },
  { source: 'Qiita（IoT）', category: 'community', platform: 'qiita', urls: ['https://qiita.com/tags/iot/feed'] },
  { source: 'Qiita（Raspberry Pi）', category: 'community', platform: 'qiita', urls: ['https://qiita.com/tags/raspberrypi/feed'] },
  { source: 'Qiita（ロボット）', category: 'community', platform: 'qiita', urls: ['https://qiita.com/tags/ロボット/feed'] },
  { source: 'Qiita（ROS2）', category: 'community', platform: 'qiita', urls: ['https://qiita.com/tags/ros2/feed'] },
  { source: 'Qiita（ウェアラブル）', category: 'community', platform: 'qiita', urls: ['https://qiita.com/tags/ウェアラブル/feed'] },
  { source: 'Qiita（OpenCV）', category: 'community', platform: 'qiita', urls: ['https://qiita.com/tags/opencv/feed'] },
  { source: 'Qiita（MediaPipe）', category: 'community', platform: 'qiita', urls: ['https://qiita.com/tags/mediapipe/feed'] },
];

/** arXiv の対象カテゴリ */
export const ARXIV_CATEGORIES = ['cs.AI', 'cs.CL', 'cs.LG'];

/**
 * Hacker News Algolia 検索クエリ（話題性の高いものだけを候補にするため points 下限を設ける）。
 * search_by_date（新着順）は投稿直後で票が伸びていないことが多いため、
 * minPoints は低めに設定し hitsPerPage で母数を確保する。
 */
export const HN_QUERY = { query: 'AI', minPoints: 5, hitsPerPage: 40 };

/** GitHub Trending の代替: Search API で直近アップデートの多い AI 関連リポジトリを拾う */
export const GITHUB_TOPICS = ['ai', 'llm'];

/**
 * セキュリティ版（collect-security.mjs）のソース。AI 版の RSS_FEEDS とは別枠で管理する。
 * 全 URL は 2026-10-29 に既存の fetchFeed 経由で取得確認済み（9本で直近3日に約166件）。
 * category は sourceType としてアーカイブに入る。'official' は CERT・公的機関の一次情報。
 *
 * 除外した候補と理由（2026-10-29 時点）:
 * - Krebs on Security: 直近3日の新着なし（更新頻度が低い。再検討可）
 * - NISC・ITmedia セキュリティ: RSS の item が0件
 * - CISA KEV の JSON: RSS ではなく約1.8MB。CISA Advisories（RSS）で足りる
 * IPA は直近3日の新着が1件・要約なしと少ないが、公的機関の一次情報なので残す（要約は本文取得で補う）。
 */
/** @type {Array<{source: string, category: 'vendor'|'media'|'japanese'|'official', urls: string[]}>} */
export const SECURITY_FEEDS = [
  // --- official: CERT・公的機関 ---
  { source: 'JPCERT/CC', category: 'official', urls: ['https://www.jpcert.or.jp/rss/jpcert-all.rdf'] },
  { source: 'IPA 重要なセキュリティ情報', category: 'official', urls: ['https://www.ipa.go.jp/security/alert-rss.rdf'] },
  { source: 'JVN', category: 'official', urls: ['https://jvn.jp/rss/jvn.rdf'] },
  { source: 'CISA Advisories', category: 'official', urls: ['https://www.cisa.gov/cybersecurity-advisories/all.xml'] },

  // --- japanese: 日本語のセキュリティニュース ---
  { source: 'Security NEXT', category: 'japanese', urls: ['https://www.security-next.com/feed'] },
  { source: 'ScanNetSecurity', category: 'japanese', urls: ['https://scan.netsecurity.ne.jp/rss/index.rdf'] },
  { source: 'piyolog', category: 'japanese', urls: ['https://piyolog.hatenadiary.jp/rss'] },

  // --- media: 海外のセキュリティニュース ---
  { source: 'BleepingComputer', category: 'media', urls: ['https://www.bleepingcomputer.com/feed/'] },
  { source: 'The Hacker News', category: 'media', urls: ['https://feeds.feedburner.com/TheHackersNews'] },
  // 月曜の候補枯渇対策（2026-12-14 に候補15件・公的機関0件でテーマ2件となり自動生成が失敗）。
  // 2026-12-14 に fetchFeed 経由で疎通確認。いずれも直近の記事が 12-11〜12-14 で、週末・月曜も更新がある。
  // 公的機関（official）ではないため、一次情報の欠如は解消しない点に注意。
  { source: 'SANS ISC', category: 'media', urls: ['https://isc.sans.edu/rssfeed_full.xml'] },
  { source: 'SecurityWeek', category: 'media', urls: ['https://www.securityweek.com/feed/'] },
  { source: 'The Record', category: 'media', urls: ['https://therecord.media/feed'] },
  { source: 'ITmedia NEWS セキュリティ', category: 'japanese', urls: ['https://rss.itmedia.co.jp/rss/2.0/ait_security.xml'] },
];
