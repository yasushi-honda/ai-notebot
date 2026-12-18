/**
 * フィジカルAI版（/physical/）の固定データ。ローカルAI版の lib/edge-topics.mjs と同じ考え方で、
 * 機器・ソフト・サービスの事実を、公式ページで確認した文として持つ（LLM には製品の仕様や対応可否を書かせない）。
 *
 * - PHYSICAL_REFERENCES: 参照カタログ（台帳）。各 `fact` は、公式ページで読んで確認した事実だけを書く。
 *   確認日は PHYSICAL_CONFIRMED_AT（項目に confirmedAt があれば、その項目だけそちら）。fact を直すときは確認日も同時に直すこと。
 * - PHYSICAL_COMBOS: 毎日の「組み合わせ案」。機器・センサー・AI の実行環境（partKeys）と場面、データフロー
 *   （入力・処理する場所・転送先）、根拠（evidence）、LLM を使わずに描画する固定の構成案（machine）を持つ。
 *   **公式資料で組み合わせを確認できたものだけ**を入れる。確認できないもの（例: M5Stack Atom の音声 AI は、
 *   公式ページがクラウドへの接続を前提にしているため、端末内で完結する構成案には入れない）は台帳にも入れない。
 *
 * M5Stack Atom Voice は、公式ページが音声認識（STT）サービスの統合と、クラウドへの接続を説明しているため、
 * 「クラウドへの送信を許す」構成として入れる（データフローの転送先にクラウドを明記し、同意とクラウドの扱いを必須にする）。
 *
 * 台帳の件数と組み合わせの数・系統は、scripts/test/physical-topics.test.mjs が公開条件として検査する
 * （4系統・6組み合わせ以上、ウェアラブルと Web カメラを含む）。
 */

import { createHash } from 'node:crypto';

export const PHYSICAL_CONFIRMED_AT = '2026-12-16';

/** @type {Array<{key: string, kind: 'device'|'runtime', label: string, title: string, url: string, fact: string, confirmedAt?: string}>} */
export const PHYSICAL_REFERENCES = [
  {
    key: 'rpi-usb-webcam',
    kind: 'device',
    label: 'Raspberry Pi と USB Webカメラ',
    title: 'Raspberry Pi ドキュメント: USB Webカメラを使う',
    url: 'https://www.raspberrypi.com/documentation/computers/camera_software.html',
    fact:
      '多くのRaspberry Piにはカメラモジュール用のポートがありますが、写真や動画の記録には、USB Webカメラで足りる場合も多いと' +
      '公式ドキュメントが説明し、USB Webカメラの使い方（fswebcamパッケージの導入など）を載せています',
  },
  {
    key: 'rpi-ai-camera',
    kind: 'device',
    label: 'Raspberry Pi AI Camera（IMX500）',
    title: 'Raspberry Pi ドキュメント: AI Camera の物体検出（GitHub）',
    url: 'https://github.com/raspberrypi/documentation/blob/master/documentation/asciidoc/accessories/camera/ai-camera.adoc',
    // この項目だけ個別の確認日（台帳全体の PHYSICAL_CONFIRMED_AT より後に追加したため）
    confirmedAt: '2026-12-18',
    fact:
      'AI Camera（IMX500）にMobileNet SSDを載せると、検出した物体の枠と信頼度を出す基本的な物体検出が、' +
      'Raspberry Pi側で大きな後処理を必要とせず、すべてAI Camera上で動くと公式ドキュメントが説明しています',
  },
  {
    key: 'mediapipe-pi-sample',
    kind: 'runtime',
    label: 'MediaPipe（Raspberry Pi 向けの物体検出サンプル）',
    title: 'MediaPipe 物体検出サンプル（Raspberry Pi 向け、GitHub）',
    url: 'https://github.com/google-ai-edge/mediapipe-samples/tree/main/examples/object_detection/raspberry_pi',
    fact:
      'Raspberry Pi上でPythonとMediaPipeを使い、Pi Cameraから流れる映像で物体をリアルタイムに検出して枠を描くサンプルで、' +
      'USBカメラをつないでも動くと書かれています',
  },
  {
    key: 'mediapipe-object-detector',
    kind: 'runtime',
    label: 'MediaPipe 物体検出',
    title: 'MediaPipe 物体検出（Google AI Edge）',
    url: 'https://ai.google.dev/edge/mediapipe/solutions/vision/object_detector',
    fact: '80のCOCOカテゴリの範囲で、複数の物体を検出して位置を枠で示す機能として説明されています',
  },
  {
    key: 'whisper-cpp',
    kind: 'runtime',
    label: 'whisper.cpp',
    title: 'whisper.cpp（GitHub）',
    url: 'https://github.com/ggml-org/whisper.cpp',
    fact:
      'OpenAIの音声認識モデルWhisperをC/C++で実装したもので、対応環境にRaspberry Piが挙げられており、' +
      'マイクの音声を短い間隔で区切って続けて文字起こしするstreamの例があります',
  },
  {
    key: 'wearos-health-services',
    kind: 'device',
    label: 'Wear OS のスマートウォッチ（Health Services）',
    title: 'Health Services on Wear OS（Android Developers）',
    url: 'https://developer.android.com/health-and-fitness/guides/health-services',
    fact:
      'Wear OSの時計で、健康・運動に関わるセンサーを用途に合わせて設定し、データを集めて、心拍・距離・カロリー・標高・階数・速度・ペースなどの' +
      '指標を計算し、アプリがその値を直接受け取れる仕組みとして説明されています',
  },
  {
    key: 'wearos-data-layer',
    kind: 'runtime',
    label: 'Wear OS の Data Layer API',
    title: 'Data Layer API の概要（Android Developers）',
    url: 'https://developer.android.com/training/wearables/data/overview',
    fact:
      'Wear OSの時計と、つながった手持ちの端末（多くはスマートフォン）の間でデータを同期・転送する通信路で、' +
      'Wear OSの時計とAndroid端末の組み合わせで使え、iPhoneとの組み合わせでは使えないと書かれています',
  },
  {
    key: 'android-gemini-nano',
    kind: 'runtime',
    label: 'Gemini Nano（Android）',
    title: 'Gemini Nano（Android Developers）',
    url: 'https://developer.android.com/ai/gemini-nano',
    fact: 'Androidのシステムサービス（AICore）上で動く端末内のモデルで、ネットワーク接続なしに、データをクラウドへ送らずに生成AIの機能を使えるとされています',
  },
  {
    key: 'm5-cores3',
    kind: 'device',
    label: 'M5Stack CoreS3',
    title: 'M5Stack CoreS3 製品ドキュメント',
    url: 'https://docs.m5stack.com/en/core/CoreS3',
    fact:
      'ESP32-S3（デュアルコア・240MHz）に、カメラ（GC0308・0.3メガピクセル）、デュアルマイク、6軸のIMUを備え、' +
      'Arduino IDEでプログラムする手順が公開されている開発キットです',
  },
  {
    key: 'm5-atom-voice',
    kind: 'device',
    label: 'M5Stack Atom Voice',
    title: 'M5Stack Atom Voice 製品ドキュメント',
    url: 'https://docs.m5stack.com/en/atom/atomecho',
    fact:
      'ESP32を搭載した、手のひらに収まる大きさのプログラムできるスマートスピーカーで、マイクとスピーカーを内蔵し、音声認識（STT）サービスを統合しており、' +
      '専用のファームウェアを書き込んで使い、自分のコードでAWSやGoogleなどのクラウドにつなぐこともでき、Arduino IDEで開発する手順が公開されています',
  },
  {
    key: 'litert-micro',
    kind: 'runtime',
    label: 'LiteRT for Microcontrollers',
    title: 'LiteRT for Microcontrollers（Google AI Edge）',
    url: 'https://ai.google.dev/edge/litert/microcontrollers/overview',
    fact:
      '数キロバイトほどのメモリしかないマイコンで機械学習モデルを動かすためのもので、ESP32などにも移植され、' +
      'Arduinoのライブラリとして使え、対応ボードにはEspressif ESP32-DevKitCなどが挙げられています',
  },
  {
    key: 'm5-sticks3',
    kind: 'device',
    label: 'M5Stack StickS3',
    title: 'M5Stack StickS3 製品ドキュメント',
    url: 'https://docs.m5stack.com/en/core/StickS3',
    confirmedAt: '2026-12-19',
    fact:
      'ESP32-S3（デュアルコア・240MHz、8MBのフラッシュと8MBのPSRAM）に、2.4GHzのWi-Fi、1.14インチの液晶、6軸のIMU、ボタン、マイクとスピーカー、' +
      '赤外線の送受信、250mAhのバッテリーを備え、Arduino・UiFlow2・ESP-IDF・PlatformIOで開発できる、約48×24mmの小型コントローラーと公式ドキュメントが説明しています',
  },
  {
    key: 'm5-sticks3-xiaozhi',
    kind: 'runtime',
    label: 'StickS3 の音声アシスタント（Xiaozhi）',
    title: 'StickS3 Xiaozhi Voice Assistant（M5Stack ドキュメント）',
    url: 'https://docs.m5stack.com/en/guide/sticks3/xiaozhi_voice_assistant',
    confirmedAt: '2026-12-19',
    fact:
      'M5Burnerで音声アシスタントのファームウェアをStickS3に書き込み、Wi-Fiを設定して、Xiaozhi AIの管理画面にアカウントを登録し、' +
      '機器の確認コードを入力して機器を紐付け、呼びかけの言葉で会話を始める手順が公式ガイドに載っています',
  },
  {
    key: 'm5-sticks3-esp-claw',
    kind: 'runtime',
    label: 'StickS3 の ESP-Claw（AI エージェントのファームウェア）',
    title: 'StickS3 ESP-Claw Firmware Flashing（M5Stack ドキュメント）',
    url: 'https://docs.m5stack.com/en/guide/sticks3/esp_claw',
    confirmedAt: '2026-12-19',
    fact:
      'M5BurnerでESP-ClawのファームウェアをStickS3に書き込み、機器の設定画面でWi-Fiとモデル提供元のAPIキーを入力し、チャットアプリから指示を送れるようにして、' +
      'AIとのやり取り・ハードウェアのプログラム・自動化制御に使う手順が公式ガイドに載っています',
  },
];

/**
 * @typedef {object} PhysicalCombo
 * @property {string} key
 * @property {'camera'|'raspberry-pi'|'wearable'|'microcontroller'} family  機器の系統（連続しない選出に使う）
 * @property {string[]} partKeys           PHYSICAL_REFERENCES の key（機器・センサー・AI の実行環境）
 * @property {string} scene                介護福祉の場面（人が書いた固定の文）
 * @property {{input: string, processing: string, transfer: 'none'|string}} flow  データの入力・処理する場所・転送先
 * @property {string[]} privacyKinds       'camera'|'mic'|'wearable'|'location'
 * @property {string} evidence             組み合わせの根拠（どの資料のどの記述か）
 * @property {{title: string, summary: string, steps: string[], check: string, humanCheck: string, privacyNote: string}} machine  LLM を使わない構成案
 */

/** @type {PhysicalCombo[]} */
export const PHYSICAL_COMBOS = [
  {
    key: 'rpi-webcam-room',
    family: 'camera',
    partKeys: ['rpi-usb-webcam', 'mediapipe-pi-sample', 'mediapipe-object-detector'],
    scene: '共有スペース（デイルームなど）の机や椅子のまわりに人がいるかを、映像を外に出さずに確かめる',
    flow: { input: 'USB Webカメラの映像', processing: '小さなコンピューターの中（映像は保存しない）', transfer: 'none' },
    privacyKinds: ['camera'],
    evidence:
      'Raspberry Pi 公式ドキュメントが USB Webカメラの使い方を載せ、MediaPipe の公式サンプルが Raspberry Pi 上の物体検出で、' +
      'USBカメラをつないでも動くと書いている（どちらも 2026-12-16 に確認）',
    machine: {
      title: '映像を外に出さずに、共有スペースの人の有無を確かめる',
      summary:
        '小さなコンピューターに、Webカメラをつなぎ、物体検出の例を動かして、机や椅子のまわりに人が映っているかを画面上の枠で確かめる試作です。' +
        '映像はその場の画面に出すだけで、保存も送信もしない前提で試します。',
      steps: [
        'まず、利用者のいない時間に、職員が同意したうえで、ダミーの人形や椅子を使って試す場面を用意する',
        'Webカメラを小さなコンピューターにつなぎ、公式の手順どおりにカメラが映ることを確かめる',
        '物体検出の例を動かし、架空の場面（人形と椅子）の前で、枠が付くかを確かめる',
        '枠が付かない・間違えて付く場面を書き出し、どんな条件で見落とすかを職員で話し合う',
      ],
      check: '画面の枠と、人が目で見た結果を並べ、一致しない場面を一覧にする',
      humanCheck: '見守りの判断に使わず、枠が付かない場面があることを前提に、必ず人が目で確認する。',
      privacyNote: '映像は端末内で処理して保存せず、外部へ送らない。利用者や職員が映る場合は、事前に本人・家族の同意を得る。',
    },
  },
  {
    key: 'rpi-webcam-shelf',
    family: 'camera',
    partKeys: ['rpi-usb-webcam', 'mediapipe-pi-sample', 'mediapipe-object-detector'],
    scene: '備品棚の前に、決まった物が置かれているかを、映像を外に出さずに確かめる',
    flow: { input: 'USB Webカメラの映像', processing: '小さなコンピューターの中（映像は保存しない）', transfer: 'none' },
    privacyKinds: ['camera'],
    evidence:
      'Raspberry Pi 公式ドキュメントが USB Webカメラの使い方を載せ、MediaPipe の公式サンプルが Raspberry Pi 上の物体検出で、' +
      'USBカメラをつないでも動くと書いている。検出できる物は公式の説明で80のカテゴリの範囲（2026-12-16 に確認）',
    machine: {
      title: '備品棚の前の物の有無を、映像を外に出さずに確かめる',
      summary:
        '小さなコンピューターにWebカメラをつなぎ、物体検出の例で、棚の前に置いた物に枠が付くかを確かめる試作です。' +
        '検出できる物の種類には限りがあるため、まず試したい物が検出の対象かを調べるところから始めます。',
      steps: [
        'まず、検出したい備品が、公式が示す検出できる物の種類に入っているかを確認する',
        'Webカメラを小さなコンピューターにつなぎ、棚に見立てた机で、ダミーの物を置いて映るか確かめる',
        '物体検出の例を動かし、架空の置き方（置く・外す）で、枠が付いたり消えたりするかを記録する',
        '見落としや誤りが多い置き方を一覧にして、実際の運用に使えるかを職員で話し合う',
      ],
      check: '置く・外すを繰り返した回数と、枠が付いた回数を表にして比べる',
      humanCheck: '備品の管理の判断に使う前に、見落としがあることを前提に、必ず人が棚を確認する。',
      privacyNote: '映像は端末内で処理して保存せず、外部へ送らない。職員が映る場合は、事前に本人の同意を得る。',
    },
  },
  {
    key: 'rpi-ai-camera-shelf',
    family: 'camera',
    partKeys: ['rpi-ai-camera'],
    scene: '職員研修で、机の上の小物を置いたり外したりして、カメラの中だけで物体検出が動く様子を見せる（人は映さず、録画もせず、ケアの判断には使わない）',
    flow: { input: 'AI Cameraの映像（机の上の小物だけ）', processing: 'カメラの中（映像は保存しない）', transfer: 'none' },
    privacyKinds: ['camera'],
    evidence:
      'Raspberry Pi 公式ドキュメント（GitHub の ai-camera.adoc）が、AI Camera に物体検出のモデルを載せると、枠と信頼度を出す物体検出の処理がすべてカメラの上で動くと説明している（2026-12-18 に確認）。' +
      '研修での使い方は、公式の記述ではなく、この版の未検証の案である',
    machine: {
      title: 'カメラの中だけで動く物体検出を、机の上の小物で見せる',
      summary:
        '映像を外へ送らずに、カメラの中で物体検出が動くことを、机の上の小物を置いたり外したりして職員研修で見せる試作です。' +
        '人は映さず、録画もせず、見守りやケアの判断には使いません。',
      steps: [
        'まず、利用者のいない時間に、人が映らない向きでカメラを机に据え、背景には小物以外を入れない',
        '公式の手順どおりに物体検出の例を動かし、画面に枠が出ることを確かめる',
        '机の上の小物（架空のもの）を置いたり外したりして、枠が付いたり消えたりする様子を職員で見る',
        '検出できなかった小物や、間違えて付いた枠を書き出し、映像を外へ出さずに何ができて何ができないかを話し合う',
      ],
      check: '小物を置いた回数と、枠が付いた回数を並べ、見落としの場面を一覧にする',
      humanCheck: '研修での見せ方にとどめ、ケアの判断や見守りには使わず、見落としがあることを前提に、必ず人が目で確認する。',
      privacyNote: '映像は端末内で処理して保存せず、外部へ送らない。人が映らない向きで使い、職員が映る場合は、事前に本人の同意を得る。',
    },
  },
  {
    key: 'rpi-whisper-memo',
    family: 'raspberry-pi',
    partKeys: ['whisper-cpp'],
    scene: '職員が口頭で話した申し送りを、小さなコンピューターの中だけで文字に起こして、下書きにする',
    flow: { input: 'マイクの音声', processing: '小さなコンピューターの中（音声は保存しない）', transfer: 'none' },
    privacyKinds: ['mic'],
    evidence:
      'whisper.cpp の公式 README が、対応環境に Raspberry Pi を挙げ、マイクの音声を続けて文字起こしする stream の例を載せている（2026-12-16 に確認）',
    machine: {
      title: '申し送りの音声を、小さなコンピューターの中だけで下書きにする',
      summary:
        '小さなコンピューターにマイクをつなぎ、音声の文字起こしの例を動かして、話した内容が文字になるかを確かめる試作です。' +
        '音声は端末の中だけで処理し、保存や送信はしない前提で試します。',
      steps: [
        'まず、職員が同意したうえで、ダミーの申し送り文（架空の内容）を用意する',
        'マイクを小さなコンピューターにつなぎ、公式の手順どおりに文字起こしの例が動くことを確かめる',
        '用意したダミーの文を読み上げ、文字になった結果を元の文と見比べる',
        '聞き取れなかった語や言い換えを一覧にして、固有名詞や専門用語が崩れやすいかを確かめる',
      ],
      check: '元のダミーの文と文字起こしの結果を並べ、違う語の数と種類を数える',
      humanCheck: '文字起こしの結果は下書きとして扱い、記録に使う前に、必ず人が元の内容と照らして直す。',
      privacyNote: '音声は端末内で処理して保存せず、外部へ送らない。話す人や、話に出る人の同意を事前に得る。',
    },
  },
  {
    key: 'watch-heart-review',
    family: 'wearable',
    partKeys: ['wearos-health-services', 'wearos-data-layer', 'android-gemini-nano'],
    scene: '研修や体験会で、同意した参加者の安静時の心拍の推移を、時計からスマートフォンに集めて、振り返りの文にする',
    flow: { input: '時計の心拍', processing: '時計とスマートフォンの中', transfer: '時計からペアのスマートフォンへ（Bluetooth が使えないときは、提供元が運用するクラウドを経由しうる）' },
    privacyKinds: ['wearable'],
    evidence:
      'Health Services（Wear OS）が心拍などを集めてアプリに渡し、Data Layer API が Wear OS の時計とペアの Android 端末の間でデータを同期する。' +
      'スマートフォン側は Android で、Gemini Nano が端末内で動く（いずれも公式ドキュメント、2026-12-16 に確認）',
    machine: {
      title: '時計の心拍の推移を、スマートフォンの中で振り返りの文にする',
      summary:
        '時計で測った心拍を、ペアのスマートフォンに集め、端末内の生成AIで、推移を短い文にまとめる試作です。' +
        '数値と文章の両方を並べ、文章が数値と食い違っていないかを人が確かめます。',
      steps: [
        'まず、体験会の参加者が同意し、架空の名前（番号）だけで記録する約束を決める',
        '時計とスマートフォンをペアにし、時計の心拍がスマートフォンに届くことを、職員同士で確かめる',
        'まず、実際の測定は使わず、作り話の心拍の数値（安静時は低め、少し動いた後は高め、といった数パターン）を手で用意して、文章にする流れを確かめる。実機の時計での測定は、同意を得たうえで別に試す',
        '推移を端末内の生成AIで短い文にし、元の数値と見比べて、食い違いがないかを確かめる',
      ],
      check: '文章の中の増える・減るといった表現が、元の数値の推移と合っているかを一つずつ見る',
      humanCheck: '健康状態の判断や診断には使わず、文章は振り返りの下書きとして、必ず人が数値と照らして確認する。',
      privacyNote: '心拍は健康に関わる情報なので、端末内で扱い、時計とペアのスマートフォンの間で受け渡す（Bluetooth が使えないときは、暗号化された上で提供元のクラウドを経由しうる）。参加者本人の同意を事前に得る。',
    },
  },
  {
    key: 'watch-walk-log',
    family: 'wearable',
    partKeys: ['wearos-health-services', 'wearos-data-layer', 'android-gemini-nano'],
    scene: '散歩レクリエーションで、同意した参加者の歩いた距離やペースを、時計からスマートフォンに集めて、活動記録の文にする',
    flow: { input: '時計の距離・ペース', processing: '時計とスマートフォンの中', transfer: '時計からペアのスマートフォンへ（Bluetooth が使えないときは、提供元が運用するクラウドを経由しうる）' },
    privacyKinds: ['wearable'],
    evidence:
      'Health Services が距離・速度・ペースなどの指標を計算してアプリに渡し、Data Layer API が時計とペアの Android 端末の間でデータを同期する。' +
      'スマートフォン側は Android で、Gemini Nano が端末内で動く（いずれも公式ドキュメント、2026-12-16 に確認）',
    machine: {
      title: '散歩の記録を、スマートフォンの中で活動記録の文にする',
      summary:
        '時計で測った歩いた距離やペースを、ペアのスマートフォンに集め、端末内の生成AIで、活動記録の下書きにまとめる試作です。' +
        '場所の情報は集めず、距離とペースだけを扱う前提で試します。',
      steps: [
        'まず、参加者が同意し、架空の名前（番号）だけで記録する約束と、場所は記録しない約束を決める',
        '時計とスマートフォンをペアにし、距離とペースがスマートフォンに届くことを、職員同士で確かめる',
        'まず、実際の測定は使わず、作り話の距離とペースの数値（短い距離でゆっくり、長い距離で速め、といった数パターン）を手で用意して、文章にする流れを確かめる。実機の時計での測定は、同意を得たうえで別に試す',
        '記録を端末内の生成AIで短い文にし、元の数値と見比べて、言い過ぎや食い違いがないかを確かめる',
      ],
      check: '文章中の距離やペースの表現が、元の数値と合っているかを一つずつ見る',
      humanCheck: '運動量の評価や健康の判断には使わず、文章は活動記録の下書きとして、必ず人が数値と照らして確認する。',
      privacyNote: '歩行の記録は個人に関わる情報なので、端末内で扱い、場所は集めず、時計とペアのスマートフォンの間で受け渡す（Bluetooth が使えないときは、暗号化された上で提供元のクラウドを経由しうる）。参加者本人の同意を事前に得る。',
    },
  },
  {
    key: 'atom-voice-stt',
    family: 'microcontroller',
    partKeys: ['m5-atom-voice'],
    scene: '声に出した短い合図を、小さな機器の音声認識の機能で文字にできるかを試す（クラウドの音声認識サービスにつなぐ場合は、音声がそのサービスに送られる）',
    flow: { input: 'マイクの音声', processing: '機器の音声認識の機能（クラウドの音声認識サービスにつなぐ場合は、そのサービスでも処理される）', transfer: 'クラウド（つなぐ場合のみ。接続先は利用者が決める）' },
    privacyKinds: ['mic', 'cloud'],
    evidence:
      'Atom Voice の公式ドキュメントが、マイクとスピーカーの内蔵、音声認識（STT）サービスの統合、AWS や Google などのクラウドに自分のコードでつなげることを説明している。' +
      'クラウドにつなぐと音声が外部に送られるため、データフローの転送先にクラウドを明記する（2026-12-16 に確認）',
    machine: {
      title: '声での合図を、小さな機器の音声認識で試す',
      summary:
        '声に出した短い合図を、手のひらサイズの機器のマイクで拾い、音声認識の機能で文字にできるかを試す小さな実験です。' +
        'クラウドの音声認識サービスにつなぐ場合は、音声がそのサービスに送られるため、扱いを決めてから試します。',
      steps: [
        'まず、職員が同意したうえで、ダミーの短い合図（架空の言葉）を用意する',
        '機器に公式の手順で専用の設定を書き込み、マイクで拾った声が文字になることを確かめる',
        '用意したダミーの合図を読み上げ、文字になった結果を元の言葉と見比べる',
        '聞き取れなかった言葉と、つないだサービスに送られる音声の範囲を一覧にして、職員で話し合う',
      ],
      check: 'ダミーの合図と文字になった結果を並べ、違う言葉の数と種類を数える',
      humanCheck: '声による操作や記録の判断には使わず、聞き違いがあることを前提に、必ず人が結果を確認する。',
      privacyNote: 'つなぐ音声認識サービスによっては、音声がクラウドに送られる。本人の同意を事前に得て、利用者の音声は使わず、職員の架空の言葉だけで試す。',
    },
  },
  {
    key: 'cores3-mcu-sign',
    family: 'microcontroller',
    partKeys: ['m5-cores3', 'litert-micro'],
    scene: '卓上の小さな機器で、手のひらを見せる合図を見分けられるかを、マイコンの中だけで試す',
    flow: { input: '機器のカメラの映像', processing: 'マイコンの中（映像は保存しない）', transfer: 'none' },
    privacyKinds: ['camera'],
    evidence:
      'LiteRT for Microcontrollers は ESP32 に移植され Arduino のライブラリとして使える。CoreS3 は ESP32-S3 を搭載し Arduino IDE の手順がある。' +
      '共通点は ESP32 系と Arduino の環境で、CoreS3 そのものは LiteRT の対応ボードの一覧にはないため、動くかは試して確かめる必要がある（2026-12-16 に確認）',
    machine: {
      title: 'マイコンの中だけで、手のひらの合図を見分けられるか試す',
      summary:
        '手のひらサイズのマイコン機器のカメラで、手のひらを見せたかどうかを、小さなモデルで見分けられるかを試す小さな実験です。' +
        '動くかどうかを確かめること自体が目的で、現場の見守りには使いません。',
      steps: [
        'まず、職員が同意したうえで、職員の手を使って試す場面を用意する（利用者の映像は使わない）',
        'マイコン機器を公式の開発環境で動かし、カメラの映像が小さな画面に出ることを確かめる',
        '公式の手順にある小さな分類の例を、手のひらの有無に置き換えられるかを、ダミーの写真で確かめる',
        '見分けられた場面と見落とした場面を一覧にして、この機器で続ける価値があるかを職員で話し合う',
      ],
      check: '手のひらを見せた回数と、見分けられた回数を表にして比べる',
      humanCheck: '合図の検知は試作の段階で、見落としがあることを前提に、現場の呼び出しの代わりには使わない。',
      privacyNote: '映像は端末内で処理して保存せず、外部へ送らない。映る職員の同意を事前に得る。',
    },
  },
  // --- StickS3（小型コントローラー）を、角度を変えて使う案。公式が確認できるのは機器の仕様と手順だけで、使い方はこの版の未検証の案 ---
  {
    key: 'sticks3-voice-cloud',
    family: 'microcontroller',
    partKeys: ['m5-sticks3', 'm5-sticks3-xiaozhi'],
    scene: '職員研修で、手のひらに載る機器に声で話しかけて、音声アシスタントがどんな応答をするかを体験する（クラウドのサービスにつなぐため、話す内容は架空の質問だけにする）',
    flow: { input: 'マイクの音声', processing: '機器とクラウドの音声アシスタントのサービス', transfer: 'クラウド（機器を管理画面に登録して使う。接続先は提供元のサービス）' },
    privacyKinds: ['mic', 'cloud'],
    evidence:
      'StickS3 の公式ドキュメントが、マイクとスピーカー、2.4GHz の Wi-Fi を備え、AI の音声アシスタントを用途に挙げている。公式ガイドが、音声アシスタントのファームウェアを書き込み、' +
      'Wi-Fi を設定して、提供元の管理画面にアカウントを登録して使う手順を載せている（2026-12-19 に確認）。研修での使い方は、公式の記述ではなく、この版の未検証の案である',
    machine: {
      title: '手のひらサイズの機器の音声アシスタントを、架空の質問で体験する',
      summary:
        '手のひらに載る機器に、公式の手順で音声アシスタントのファームウェアを書き込み、声で話しかけて応答を体験する研修の試作です。' +
        '提供元のクラウドのサービスにつなぐため、話しかけるのは架空の質問だけにし、サービスの規約と音声の扱いを先に確かめます。',
      steps: [
        'まず、職員が同意したうえで、架空の質問（ダミー。天気や雑談など、個人の情報を含まない内容）を数個用意する',
        'つなぐサービスに送られる音声の範囲と保管の扱いを、規約と事業所のルールで先に確かめて一覧にし、職員で話し合う',
        '機器に公式の手順でファームウェアを書き込み、事業所のルールで許された無線の接続先に機器をつなぐ',
        '用意した架空の質問を話しかけ、応答までの待ち時間と、聞き違いの場面を書き出す',
      ],
      check: '架空の質問ごとに、聞き違いの有無と応答までの待ち時間を表にして比べる',
      humanCheck: '業務の記録や利用者への案内には使わず、応答には聞き違いや誤りがあることを前提に、必ず人が内容を確認する。',
      privacyNote: '音声はクラウドのサービスに送られる。本人の同意を事前に得て、利用者や個人に関わる話は使わず、職員の架空の質問だけで試す。',
    },
  },
  {
    key: 'sticks3-agent-cloud',
    family: 'microcontroller',
    partKeys: ['m5-sticks3', 'm5-sticks3-esp-claw'],
    scene: '職員研修で、チャットから小さな機器に指示を送って、AI とのやり取りで機器の表示や動作を変える流れを見せる（クラウドのモデルにつなぐため、指示は架空の内容だけにする）',
    flow: { input: 'チャットの文章（架空の指示）', processing: '機器とクラウドの生成AIのサービス', transfer: 'クラウド（モデル提供元と、チャットのサービス。接続先は利用者が決める）' },
    privacyKinds: ['cloud'],
    evidence:
      '公式ガイドが、AI エージェントのファームウェアを書き込み、機器の設定画面で Wi-Fi とモデル提供元の API キーを入力し、チャットアプリから指示を送れるようにして、' +
      'AI とのやり取り・ハードウェアのプログラム・自動化制御に使う手順を載せている（2026-12-19 に確認）。研修での使い方は、公式の記述ではなく、この版の未検証の案である',
    machine: {
      title: 'チャットで指示して、小さな機器の動きを変える流れを見せる',
      summary:
        '手のひらに載る機器にAIのエージェントのファームウェアを書き込み、チャットから架空の指示を送って、機器の表示が変わる流れを研修で見せる試作です。' +
        'モデル提供元の鍵が機器に入るため、鍵の保管と、送られる内容の範囲を先に決めてから試します。',
      steps: [
        'まず、職員が同意したうえで、架空の指示（ダミー。画面の文字を変える、など個人の情報を含まない内容）を数個用意する',
        '機器に公式の手順でファームウェアを書き込み、研修用に用意した試験用の鍵（本番用とは別）を設定する',
        '用意した架空の指示をチャットから送り、機器が指示どおりに変わるか、意図と違う動きをしないかを見る',
        '指示に含めてはいけない内容と、鍵の保管・失効の方法を一覧にして、職員で話し合う',
      ],
      check: '架空の指示ごとに、期待した動きと実際の動きを並べて、食い違いの場面を一覧にする',
      humanCheck: '機器の動きは意図と違うことがある前提で、利用者の生活や業務の機器を動かす用途には使わず、必ず人が結果を確認する。',
      privacyNote: '指示の文章はクラウドのサービスに送られる。本人の同意を事前に得て、個人に関わる内容は書かず、職員の架空の指示だけで試す。',
    },
  },
  {
    key: 'sticks3-lan-parent-stt',
    family: 'microcontroller',
    partKeys: ['m5-sticks3', 'whisper-cpp'],
    scene: '職員が話した申し送りの音声を、手のひらサイズの機器で拾い、同じ施設の中の小さなコンピューター（親機）で文字に起こして、下書きにする（施設の外へは出さない）',
    flow: { input: 'マイクの音声', processing: '機器と、同じ施設のネットワークの中の親機（音声は保存しない）', transfer: '施設内のネットワークの中の親機へだけ（施設の外へは出さない）' },
    privacyKinds: ['mic', 'host'],
    evidence:
      'StickS3 の公式ドキュメントが、マイクと 2.4GHz の Wi-Fi を備え、Arduino で開発できると説明している。whisper.cpp の公式 README が、対応環境に Raspberry Pi を挙げ、' +
      'マイクの音声を続けて文字起こしする stream の例を載せている（2026-12-16・12-19 に確認）。機器から親機へ音声をつなぐ構成は、公式の記述ではなく、この版の未検証の案である',
    machine: {
      title: '手元の小さな機器の音声を、施設内の親機で文字にして下書きにする',
      summary:
        '手のひらサイズの機器のマイクで拾った音声を、同じ施設のネットワークの中にある小さなコンピューターへ渡し、文字起こしの例で下書きにする試作です。' +
        '機器は音声を集める役、親機は文字にする役と分け、音声は施設の外へ出さず、保存もしない前提で試します。',
      steps: [
        'まず、職員が同意したうえで、ダミーの申し送り文（架空の内容）を用意し、施設内だけの試験用のネットワークを決める',
        '親機で文字起こしの例を動かす。例は親機の音声入力を読むので、機器の音声を親機の音声入力として渡す橋渡し（公式の手順にはない自作の部分）を用意し、短い架空の言葉で届くことを確かめる',
        '用意したダミーの文を機器に向けて読み上げ、親機で文字になった結果を元の文と見比べる',
        '聞き取れなかった語と、音声が通る経路（機器から親機まで）を一覧にして、外から見られない設定かを職員で確かめる',
      ],
      check: '元のダミーの文と文字起こしの結果を並べ、違う語の数と種類を数える',
      humanCheck: '文字起こしの結果は下書きとして扱い、記録に使う前に、必ず人が元の内容と照らして直す。',
      privacyNote: '音声は施設の外へ出さず、機器と親機の端末内だけで扱い、保存しない。話す人や、話に出る人の同意を事前に得る。',
    },
  },
  {
    key: 'sticks3-vpn-parent-memo',
    family: 'microcontroller',
    partKeys: ['m5-sticks3', 'whisper-cpp'],
    scene: '外出先（訪問先を想定した研修の場）で、手のひらサイズの機器で拾った音声を、暗号化した専用の通信路で事業所の親機へ渡し、文字に起こして下書きにする',
    flow: { input: 'マイクの音声', processing: '機器と、事業所の親機（音声は保存しない）', transfer: '暗号化した専用の通信路（VPN）の中を通って、事業所の親機へだけ' },
    privacyKinds: ['mic', 'host'],
    evidence:
      'StickS3 の公式ドキュメントが、マイクと 2.4GHz の Wi-Fi を備えると説明し、whisper.cpp の公式 README が、対応環境に Raspberry Pi を挙げ、マイクの音声を続けて文字起こしする stream の例を載せている' +
      '（2026-12-16・12-19 に確認）。外出先から VPN で親機につなぐ構成は、公式の記述ではなく、この版の未検証の案である',
    machine: {
      title: '外出先の機器の音声を、暗号化した通信路で親機に渡して下書きにする',
      summary:
        '外出先を想定した場で、手のひらサイズの機器のマイクで拾った音声を、暗号化した専用の通信路を通して事業所の親機へ渡し、文字起こしの例で下書きにする試作です。' +
        '通信路の設定が崩れると音声が外へ漏れうるため、まず架空の音声で、つなぎ方と接続先の制限を確かめます。',
      steps: [
        'まず、職員が同意したうえで、ダミーの申し送り文（架空の内容）を用意し、接続先を事業所の親機だけに絞る約束を決める',
        '親機で文字起こしの例を動かす。例は親機の音声入力を読むので、機器の音声を親機の音声入力として渡す橋渡し（公式の手順にはない自作の部分）を用意し、外出先を想定した別の無線の接続先から、専用の通信路経由で届くことを、架空の短い言葉で確かめる',
        '用意したダミーの文を機器に向けて読み上げ、親機で文字になった結果を元の文と見比べる',
        '通信路が切れたときに機器が音声を溜めない・送らない動きになるかを確かめ、結果を一覧にして職員で話し合う',
      ],
      check: '通信路をつないだ状態と切った状態で、ダミーの文の文字起こしの結果と、音声が親機以外へ出ていないかを並べて確かめる',
      humanCheck: '文字起こしの結果は下書きとして扱い、記録に使う前に、必ず人が元の内容と照らして直す。通信路の設定は、詳しい人が確認してから使う。',
      privacyNote: '音声は暗号化した通信路の中だけで事業所の親機へ渡し、機器と親機の端末内で扱い、保存しない。話す人や、話に出る人の同意を事前に得る。',
    },
  },
];

/**
 * 参照カタログの id。脚注の形式 `s-<hex>` に合わせつつ、収集した出典（id は URL の sha1）・ローカルAI版の台帳とは
 * 衝突しない名前空間にする（同じ URL を別の版で使っても、脚注 id が取り違えられない）。
 */
export function physicalReferenceId(key) {
  return 's-' + createHash('sha1').update(`physical-reference:${key}`).digest('hex').slice(0, 10);
}

/** 参照カタログを、アーカイブの `references` に保存する形にする。 */
export function buildPhysicalReferences() {
  return PHYSICAL_REFERENCES.map((r) => ({
    id: physicalReferenceId(r.key),
    key: r.key,
    kind: r.kind,
    label: r.label,
    source: '公式情報',
    title: r.title,
    url: r.url,
    confirmedAt: r.confirmedAt ?? PHYSICAL_CONFIRMED_AT,
    fact: r.fact,
  }));
}

/**
 * 日付から組み合わせを選ぶ。優先順位: 直近14日の重複回避 ＞ 機器の系統が連続しない ＞ 日付循環。
 * 組み合わせが少なく満たせない日は、後ろの条件から緩める（系統の連続を許し、それも無理なら重複を許す）。
 * recentKeys は古い順（直前の日が最後）。
 */
export function pickPhysicalCombo(dateStr, recentKeys = [], availableRefKeys = null) {
  const days = Math.floor(Date.parse(`${dateStr}T00:00:00Z`) / 86_400_000);
  const n = PHYSICAL_COMBOS.length;
  const start = ((days % n) + n) % n;
  const byKey = new Map(PHYSICAL_COMBOS.map((c) => [c.key, c]));
  const recent = new Set(recentKeys);
  const lastFamily = byKey.get(recentKeys[recentKeys.length - 1])?.family;
  const candidates = Array.from({ length: n }, (_, k) => PHYSICAL_COMBOS[(start + k) % n]);
  // アーカイブの台帳に部品が揃っている組み合わせだけを選ぶ（過去の日を、保存済みアーカイブから再生成できるようにする）。揃うものが無ければ絞らない
  const supported = availableRefKeys ? candidates.filter((c) => c.partKeys.every((k) => availableRefKeys.has(k))) : candidates;
  if (supported.length > 0) candidates.splice(0, candidates.length, ...supported);
  return (
    candidates.find((c) => !recent.has(c.key) && c.family !== lastFamily) ??
    candidates.find((c) => !recent.has(c.key)) ??
    candidates.find((c) => c.family !== lastFamily) ??
    candidates[0]
  );
}

/**
 * 自由文（LLM の提案・固定の構成案）に書かせない、物理版の機器・ソフトの名前。名前と事実は台帳から機械的に出す。
 * 既存の禁止語（evaluateProposal の FORBIDDEN_NAMES）に、この版の台帳の名前を足す。
 */
export const PHYSICAL_FORBIDDEN_NAMES =
  /Wear\s?OS|Health\s?Services|Data\s?Layer|MediaPipe|LiteRT|TensorFlow|COCO|fswebcam|Arduino|whisper\.cpp|M5Stack|CoreS3|ESP-?32|OpenCV|Fitbit|Apple\s?Watch|Galaxy|Samsung|Python|USB|IMX\s?500|MobileNet|PoseNet|AI\s?Camera|StickS3|M5Stick|Xiaozhi|ESP-?Claw|M5Burner|UiFlow|PlatformIO/i;
