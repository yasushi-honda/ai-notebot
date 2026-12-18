import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  PHYSICAL_REFERENCES,
  PHYSICAL_COMBOS,
  PHYSICAL_FORBIDDEN_NAMES,
  PHYSICAL_CONFIRMED_AT,
  buildPhysicalReferences,
  physicalReferenceId,
  pickPhysicalCombo,
} from '../lib/physical-topics.mjs';
import { referenceId } from '../lib/edge-topics.mjs';
import { evaluateProposal } from '../lib/edge-section.mjs';

const refKeys = new Set(PHYSICAL_REFERENCES.map((r) => r.key));

test('台帳: 全項目に key・種別・ラベル・公式ページの URL・事実があり、key は一意', () => {
  assert.equal(new Set(PHYSICAL_REFERENCES.map((r) => r.key)).size, PHYSICAL_REFERENCES.length);
  for (const r of PHYSICAL_REFERENCES) {
    assert.ok(['device', 'runtime'].includes(r.kind), r.key);
    assert.match(r.url, /^https:\/\//, r.key);
    assert.ok(r.label && r.title && r.fact, r.key);
  }
  assert.match(PHYSICAL_CONFIRMED_AT, /^\d{4}-\d{2}-\d{2}$/);
});

test('台帳の事実: 全て1文（途中に「。」を含まない）。脚注は文末に1つ付くため、複数の文だと脚注のない文ができて出典ゲートに落ちる', () => {
  for (const r of PHYSICAL_REFERENCES) {
    assert.ok(!r.fact.includes('。'), `${r.key}: fact の途中に「。」があります`);
    assert.ok(!/\n/.test(r.fact), `${r.key}: fact に改行があります`);
  }
});

test('台帳の id: 脚注の形式 s-<hex> で、ローカルAI版の台帳 id と衝突しない（同じキーでも別の id）', () => {
  const refs = buildPhysicalReferences();
  for (const r of refs) {
    assert.match(r.id, /^s-[0-9a-f]{10}$/);
    assert.equal(r.id, physicalReferenceId(r.key));
    const own = PHYSICAL_REFERENCES.find((x) => x.key === r.key).confirmedAt;
    if (own) assert.match(own, /^\d{4}-\d{2}-\d{2}$/, r.key);
    assert.equal(r.confirmedAt, own ?? PHYSICAL_CONFIRMED_AT);
  }
  assert.equal(new Set(refs.map((r) => r.id)).size, refs.length);
  assert.notEqual(physicalReferenceId('whisper-cpp'), referenceId('whisper-cpp'));
});

test('初版の公開条件: 4系統・7組み合わせ（Atom Voice を含む）以上で、スマートウォッチ（ウェアラブル）と Web カメラが登場する', () => {
  assert.ok(PHYSICAL_COMBOS.length >= 7, `組み合わせは7以上（現在 ${PHYSICAL_COMBOS.length}）`);
  assert.ok(PHYSICAL_COMBOS.some((c) => c.partKeys.includes('m5-atom-voice')), 'M5Stack Atom Voice の構成がある');
  const families = new Set(PHYSICAL_COMBOS.map((c) => c.family));
  assert.ok(families.size >= 4, `系統は4以上（現在 ${[...families].join(',')}）`);
  assert.ok(families.has('wearable'), 'ウェアラブルの構成がある');
  const labels = (c) => c.partKeys.map((k) => PHYSICAL_REFERENCES.find((r) => r.key === k)?.label ?? '').join(' ');
  assert.ok(PHYSICAL_COMBOS.some((c) => /スマートウォッチ/.test(labels(c))), 'スマートウォッチが使われる');
  assert.ok(PHYSICAL_COMBOS.some((c) => /Webカメラ/.test(labels(c))), 'Web カメラが使われる');
});

test('各組み合わせ: 部品は台帳に実在し、データフロー・根拠・プライバシーの種類・固定の構成案を持つ', () => {
  for (const c of PHYSICAL_COMBOS) {
    assert.ok(c.partKeys.length >= 1 && c.partKeys.every((k) => refKeys.has(k)), `${c.key}: 部品が台帳に無い`);
    assert.ok(c.scene && c.evidence, c.key);
    assert.ok(c.flow.input && c.flow.processing && c.flow.transfer, `${c.key}: データフロー`);
    assert.ok(Array.isArray(c.privacyKinds) && c.privacyKinds.length > 0, `${c.key}: 機器が人に触れる構成には、プライバシーの種類が要る`);
    assert.ok(['camera', 'raspberry-pi', 'wearable', 'microcontroller'].includes(c.family), c.key);
    const m = c.machine;
    assert.ok(m.title && m.summary && m.check && m.humanCheck && m.privacyNote, `${c.key}: 固定の構成案`);
    assert.ok(m.steps.length >= 3 && m.steps.length <= 5, `${c.key}: 手順は3〜5個`);
  }
  assert.equal(new Set(PHYSICAL_COMBOS.map((c) => c.key)).size, PHYSICAL_COMBOS.length);
});

test('固定の構成案（LLM なし）は、LLM の提案と同じ検査（evaluateProposal）に、全ての組み合わせで通る', () => {
  for (const c of PHYSICAL_COMBOS) {
    const idea = { title: c.machine.title, summary: c.machine.summary, steps: c.machine.steps, humanCheck: c.machine.humanCheck, privacyNote: c.machine.privacyNote };
    const problems = evaluateProposal(idea, c, { extraForbiddenNames: PHYSICAL_FORBIDDEN_NAMES, skipRecentTitleCheck: true });
    assert.deepEqual(problems, [], `${c.key}: ${problems.join(' / ')}`);
  }
});

test('pickPhysicalCombo: 直近の重複を避け、機器の系統が連続しない。満たせない日は系統→重複の順に緩める', () => {
  const a = pickPhysicalCombo('2026-12-17');
  const b = pickPhysicalCombo('2026-12-18', [a.key]);
  assert.notEqual(b.key, a.key);
  assert.notEqual(b.family, a.family, '直前の日と同じ系統は避ける');
  // 全ての組み合わせが直近にある日は、系統が違うものを選ぶ（重複は許す）
  const all = PHYSICAL_COMBOS.map((c) => c.key);
  const c = pickPhysicalCombo('2026-12-19', all);
  assert.notEqual(c.family, PHYSICAL_COMBOS.find((x) => x.key === all[all.length - 1]).family);
  // 日付循環: 同じ日付・同じ履歴なら同じ結果
  assert.equal(pickPhysicalCombo('2026-12-20', []).key, pickPhysicalCombo('2026-12-20', []).key);
  // 連日の選出で、台帳を一巡したあとも常に何かを選べる
  const history = [];
  for (let d = 0; d < 40; d++) {
    const date = new Date(Date.UTC(2026, 11, 17 + d)).toISOString().slice(0, 10);
    const picked = pickPhysicalCombo(date, history.slice(-14));
    assert.ok(picked && picked.key);
    history.push(picked.key);
  }
});

// --- 提案の検査（プライバシー・データフロー）---

const base = (over = {}) => ({
  title: '手のひらの合図を試す',
  summary: 'マイコンの中だけで、手のひらの合図を見分けられるかを試す小さな実験です。',
  steps: ['架空の場面（ダミーの手）を用意する', '機器を動かして映るか確かめる', '見分けられたかを表にする'],
  humanCheck: '見落としがあることを前提に、必ず人が確認する。',
  privacyNote: '映像は端末内で処理して保存せず、外部へ送らない。映る職員の同意を事前に得る。',
  ...over,
});
const noTransfer = { key: 't', privacyKinds: ['camera'], flow: { input: '映像', processing: '端末の中', transfer: 'none' } };
const opts = { extraForbiddenNames: PHYSICAL_FORBIDDEN_NAMES };

test('提案の検査: 「映像を外部へ送って解析する」手順は、注意書きに「端末内」「同意」を添えても不採用（転送なしの構成）', () => {
  const idea = base({ steps: ['架空の映像を用意する', '撮影した映像を外部のサービスへ送信して解析する', '結果を表にする'] });
  const problems = evaluateProposal(idea, noTransfer, opts);
  assert.ok(problems.some((p) => /外部への送信を意味する語/.test(p)), problems.join(' / '));
});

test('提案の検査: 概要・確認事項に外部送信の語があっても不採用（手順だけを見ない）', () => {
  assert.ok(evaluateProposal(base({ summary: '映像をクラウドへ送って解析する使い方です。' }), noTransfer, opts).some((p) => /外部への送信/.test(p)));
  assert.ok(evaluateProposal(base({ humanCheck: '結果をアップロードして共有し、人が確認する。' }), noTransfer, opts).length > 0);
});

test('提案の検査: 端末内の普通の手順（ローカルサーバー・端末上の API）と「外部へ送らない」の否定は、誤って弾かない（誤検出の測定）', () => {
  const okIdeas = [
    base({ steps: ['架空のデータ（ダミー）を用意する', '小さなコンピューターの中でローカルサーバーを立てて動かす', '端末上の API を呼んで結果を表にする'] }),
    base({ privacyNote: '映像は端末内で処理し、外部へ送りません。映る職員の同意を事前に得る。' }),
    base({ privacyNote: '映像は端末内で処理して、保存も送信もしません。映る職員の同意を事前に得る。' }),
    base({ privacyNote: '映像は端末内で処理して、クラウドへ送信しない。映る職員の同意を事前に得る。' }),
    base({ privacyNote: '映像は端末内で処理し、外部へ送られません。映る職員の同意を事前に得る。' }),
    base({ privacyNote: '映像は端末内で処理し、外部へ送信されません。映る職員の同意を事前に得る。' }),
    base({ privacyNote: '映像は端末内で処理し、外部へ送ることなく扱う。映る職員の同意を事前に得る。' }),
  ];
  for (const idea of okIdeas) assert.deepEqual(evaluateProposal(idea, noTransfer, opts), [], JSON.stringify(idea));
});

test('提案の検査: 許可した転送先がある構成（時計→スマートフォン）では、転送の語を弾かない。ウェアラブルは「端末内」「同意」が必須', () => {
  const wearable = { key: 'w', privacyKinds: ['wearable'], flow: { input: '心拍', processing: '時計とスマートフォン', transfer: '時計からペアのスマートフォンへだけ' } };
  const idea = base({
    steps: ['架空の記録（ダミー）を用意する', '時計の心拍をスマートフォンへ転送する', '推移を文にして見比べる'],
    privacyNote: '心拍は端末内で扱い、時計とペアのスマートフォンの間だけで受け渡す。参加者本人の同意を事前に得る。',
  });
  assert.deepEqual(evaluateProposal(idea, wearable, opts), []);
  assert.ok(evaluateProposal({ ...idea, privacyNote: '心拍はスマートフォンで扱う。' }, wearable, opts).some((p) => /端末内/.test(p) && /同意/.test(p)));
});

test('提案の検査: ウェアラブル・カメラ・マイクの案で、同意を省く記述・実データの指示・名前・数字・断定は、従来どおり不採用', () => {
  const w = { key: 'w', privacyKinds: ['wearable'], flow: { input: '心拍', processing: 'スマートフォン', transfer: 'none' } };
  assert.ok(evaluateProposal(base({ privacyNote: '端末内で扱う。同意は不要。' }), w, opts).length > 0);
  assert.ok(evaluateProposal(base({ steps: ['実際の利用者の心拍を集める', 'ダミーの表にする', '見比べる'] }), w, opts).length > 0);
  assert.ok(evaluateProposal(base({ summary: 'Wear OS の時計で測る使い方です。' }), w, opts).some((p) => /名前/.test(p)));
  assert.ok(evaluateProposal(base({ summary: '3人で試す使い方です。' }), w, opts).some((p) => /数字/.test(p)));
  assert.ok(evaluateProposal(base({ summary: '確実に見分けられる使い方です。' }), w, opts).some((p) => /断定/.test(p)));
});

test('提案の検査: クラウドへ送る構成（Atom Voice）は、転送の語を弾かない。ただし「クラウド」に送られることと「同意」を必ず書かせる', () => {
  const cloud = { key: 'c', privacyKinds: ['mic', 'cloud'], flow: { input: 'マイクの音声', processing: '機器とクラウド', transfer: 'クラウド（つなぐ場合のみ）' } };
  const idea = base({
    steps: ['架空の合図（ダミー）を用意する', '音声をクラウドの音声認識サービスへ送信して文字にする', '結果を元の言葉と見比べる'],
    privacyNote: '音声はクラウドに送られる。本人の同意を事前に得て、職員の架空の言葉だけで試す。',
  });
  assert.deepEqual(evaluateProposal(idea, cloud, opts), []);
  // 「端末内」と書いても、クラウドに送られることを書かなければ不採用（端末内で完結するように読ませない）
  assert.ok(evaluateProposal({ ...idea, privacyNote: '端末内で扱う。本人の同意を事前に得る。' }, cloud, opts).some((p) => /クラウド/.test(p) && /同意/.test(p)));
  assert.ok(evaluateProposal({ ...idea, privacyNote: '音声はクラウドに送られる。' }, cloud, opts).length > 0);
});

test('AI Camera の構成: 台帳の事実（GitHub の公式資料）に基づき、映像を端末の外へ出さない camera 系の組み合わせがある', () => {
  const ref = PHYSICAL_REFERENCES.find((r) => r.key === 'rpi-ai-camera');
  assert.ok(ref, '台帳に rpi-ai-camera がある');
  assert.match(ref.url, /^https:\/\/github\.com\/raspberrypi\/documentation\/blob\/.+ai-camera\.adoc/);
  const combo = PHYSICAL_COMBOS.find((c) => c.key === 'rpi-ai-camera-shelf');
  assert.ok(combo, '組み合わせ rpi-ai-camera-shelf がある');
  assert.equal(combo.family, 'camera');
  assert.ok(combo.partKeys.includes('rpi-ai-camera'));
  assert.equal(combo.flow.transfer, 'none');
  assert.deepEqual(combo.privacyKinds, ['camera']);
  // 人は映さない・録画しない・ケアの判断に使わない（研修案は公式の事実ではなく、未検証の試作として書く）
  const text = JSON.stringify(combo.machine);
  assert.match(combo.machine.privacyNote, /保存せず/);
  assert.match(combo.machine.humanCheck, /判断/);
  assert.ok(!/(利用者の映像|録画して)/.test(text.replace(/利用者の映像は使わない/g, '')), '利用者の映像や録画を前提にしない');
});

test('禁止名: AI Camera の部品名（IMX500・MobileNet・PoseNet）は自由文に書かせない（名前と事実は台帳から出す）', () => {
  for (const name of ['IMX500', 'MobileNet SSD', 'PoseNet']) assert.match(name, PHYSICAL_FORBIDDEN_NAMES);
});

test('StickS3 の構成: クラウド・施設内LAN・VPN の角度の組み合わせがあり、転送先とプライバシーの種類が角度に合っている', () => {
  for (const k of ['m5-sticks3', 'm5-sticks3-xiaozhi', 'm5-sticks3-esp-claw']) {
    const ref = PHYSICAL_REFERENCES.find((r) => r.key === k);
    assert.ok(ref, `台帳に ${k} がある`);
    assert.match(ref.url, /^https:\/\/docs\.m5stack\.com\/en\//);
    assert.equal(ref.confirmedAt, '2026-12-19');
  }
  const s3 = PHYSICAL_COMBOS.filter((c) => c.partKeys.includes('m5-sticks3'));
  assert.ok(s3.length >= 4, `StickS3 の組み合わせは4以上（現在 ${s3.length}）`);
  const by = (k) => PHYSICAL_COMBOS.find((c) => c.key === k);
  for (const k of ['sticks3-voice-cloud', 'sticks3-agent-cloud']) {
    assert.ok(by(k).privacyKinds.includes('cloud'), `${k}: クラウドへ送る構成`);
  }
  for (const k of ['sticks3-lan-parent-stt', 'sticks3-vpn-parent-memo']) {
    assert.ok(!by(k).privacyKinds.includes('cloud'), `${k}: クラウドへは送らない`);
    assert.notEqual(by(k).flow.transfer, 'none', `${k}: 親機への転送先を明記する`);
  }
  assert.match(by('sticks3-vpn-parent-memo').flow.transfer, /VPN/);
});

test('禁止名: StickS3 の名前・ファームウェア名は自由文に書かせない', () => {
  for (const name of ['StickS3', 'M5StickC Plus', 'Xiaozhi', 'ESP-Claw', 'M5Burner', 'UiFlow2']) assert.match(name, PHYSICAL_FORBIDDEN_NAMES);
});

test('親機へだけ渡す構成（host）: 親機への転送は許し、クラウド・外部サービスへ送る手順は不採用。固定の構成案は通る', () => {
  const host = PHYSICAL_COMBOS.find((c) => c.key === 'sticks3-lan-parent-stt');
  assert.ok(host.privacyKinds.includes('host'));
  const idea = {
    title: '施設内の親機で文字にする', summary: '機器の音声を親機へ渡して文字にする試作です。',
    steps: ['架空の文（ダミー）を用意する', '機器の音声を親機へ送る', '結果を見比べる'],
    humanCheck: '必ず人が確認する。', privacyNote: '音声は端末内だけで扱い、施設の外へ出さない。本人の同意を事前に得る。',
  };
  assert.deepEqual(evaluateProposal(idea, host, opts), []);
  assert.ok(evaluateProposal({ ...idea, steps: ['架空の文（ダミー）を用意する', '音声をクラウドの文字起こしサービスへ送る', '見比べる'] }, host, opts).some((p) => /クラウド/.test(p)));
});

test('pickPhysicalCombo: アーカイブの台帳に部品が揃う組み合わせだけを選ぶ（旧アーカイブの再生成）。揃うものが無ければ絞らない', () => {
  const old = new Set(PHYSICAL_REFERENCES.filter((r) => !r.key.startsWith('m5-sticks3')).map((r) => r.key));
  for (let d = 0; d < 20; d++) {
    const date = new Date(Date.UTC(2026, 11, 17 + d)).toISOString().slice(0, 10);
    const c = pickPhysicalCombo(date, [], old);
    assert.ok(c.partKeys.every((k) => old.has(k)), `${date}: ${c.key}`);
  }
  assert.ok(pickPhysicalCombo('2026-12-18', [], new Set()).key);
});

test('host 構成: インターネット上のサイトへのアップロード指示も不採用', () => {
  const host = PHYSICAL_COMBOS.find((c) => c.key === 'sticks3-vpn-parent-memo');
  const idea = { title: '題', summary: '概要です。', steps: ['架空の文（ダミー）を用意する', '音声をインターネット上の文字起こしサイトにアップロードする', '見比べる'], humanCheck: '必ず人が確認する。', privacyNote: '音声は端末内で扱う。本人の同意を事前に得る。' };
  assert.ok(evaluateProposal(idea, host, opts).length > 0);
});
