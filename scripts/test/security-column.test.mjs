import { test } from 'node:test';
import assert from 'node:assert/strict';

import { COLUMN_REFERENCES, COLUMN_SEASONS, COLUMN_TOPICS } from '../lib/security-column-topics.mjs';
import { buildColumn, collectRecap, findColumnProblems, pickTopic, seasonFor, validSentences } from '../lib/security-column.mjs';
import { checkCitations } from '../lib/citation-gate.mjs';
import { assembleThemeMarkdown, validateSecurityFrontmatter } from '../lib/security-article.mjs';

const validIdsOf = (archive) => new Set([...archive.items, ...archive.references].map((i) => i.id));
function assertPublishable(column, label) {
  const validIds = validIdsOf(column.archive);
  const r = checkCitations({ markdown: column.markdown, validIds });
  assert.deepEqual(r.uncited, [], label);
  assert.deepEqual(r.unresolved, [], label);
  assert.deepEqual(r.malformed, [], label);
  assert.equal(r.backingRate, 100, label);
  assert.deepEqual(findColumnProblems(column.markdown), [], label);
  assert.deepEqual(validateSecurityFrontmatter(column.frontmatter), [], label);
}

const newsArticle = (date, themes) => ({
  date,
  items: themes.flatMap((t) => t.ids.map((id) => ({ id, title: `出典 ${id}`, url: `https://e.test/${id}`, source: 'テスト', publishedAt: `${date}T00:00:00Z` }))),
  markdown: [
    '---', `date: "${date}"`, '---',
    '## 今日のポイント', '', '### 今日まずやること', '', `- ポイントの再掲[^${themes[0].ids[0]}]。`, '',
    ...themes.flatMap((t) => [`## ${t.title}`, '', `本文[^${t.ids[0]}]。`, '', '### すぐできる対策', '', ...t.actions.map((a) => `- ${a}[^${t.ids[0]}]。`), '']),
    '## 今日の用語', '', `- <strong>用語</strong>（ようご）：定義[^${themes[0].ids[0]}]。`, '',
    `[^${themes[0].ids[0]}]: [出典](https://e.test/x) — テスト（${date}）`,
  ].join('\n'),
});

test('台帳: 参照 key が実在し、掲載文に句点・リンク・HTML が無く、各文に原文の引用がある', () => {
  for (const g of [...COLUMN_SEASONS, ...COLUMN_TOPICS]) {
    for (const e of [...(g.cases ?? []), ...(g.sentences ?? []), ...(g.answers ?? []), ...g.actions, ...(g.terms ?? [])]) {
      const text = e.text ?? e.definition;
      assert.ok(COLUMN_REFERENCES[e.ref], `${g.key}: 参照 ${e.ref}`);
      assert.ok(e.quote.length > 0, `${g.key}: quote`);
      assert.ok(!/[。！？<>[\]|`]|https?:/.test(text), `${g.key}: ${text}`);
    }
  }
  assert.ok(COLUMN_TOPICS.length >= 6);
});

test('seasonFor: 期間の両端を含み、年をまたぐ', () => {
  const key = (d) => seasonFor(d)?.key ?? null;
  assert.equal(key('2026-12-21'), null);
  assert.equal(key('2026-12-22'), 'season-newyear');
  assert.equal(key('2027-01-03'), 'season-newyear');
  assert.equal(key('2027-01-04'), null);
  assert.equal(key('2027-04-25'), 'season-gw');
  assert.equal(key('2027-08-16'), 'season-summer');
  assert.equal(key('2027-08-17'), null);
});

test('validSentences: 年に依存する文は期間内だけ残り、次の年は依存しない文が残る', () => {
  const s = seasonFor('2026-12-29').sentences;
  assert.equal(validSentences(s, '2026-12-29').length, s.length);
  assert.equal(validSentences(s, '2027-01-03').length, s.length);
  const later = validSentences(s, '2027-12-29');
  assert.ok(later.length > 0 && later.length < s.length);
  assert.ok(later.every((e) => !e.validUntil));
});

test('pickTopic: 未使用は台帳の順、全部使ったら最も昔に使ったもの', () => {
  assert.equal(pickTopic([]).key, COLUMN_TOPICS[0].key);
  assert.equal(pickTopic([{ date: '2026-12-01', columnTopics: [COLUMN_TOPICS[0].key] }]).key, COLUMN_TOPICS[1].key);
  const all = COLUMN_TOPICS.map((t, i) => ({ date: `2026-11-${String(20 - i).padStart(2, '0')}`, columnTopics: [t.key] }));
  assert.equal(pickTopic(all).key, COLUMN_TOPICS.at(-1).key);
});

test('collectRecap: 新しい順に最大2テーマ。ポイントの再掲・コラム・7日より前・重複は載せない', () => {
  const column = newsArticle('2026-12-27', [{ title: 'コラムの節', ids: ['s-cccccccccc'], actions: ['コラムの対策をしてください'] }]);
  column.markdown = column.markdown.replace('date: "2026-12-27"', 'date: "2026-12-27"\nkind: "column"');
  const recap = collectRecap(
    [
      newsArticle('2026-12-20', [{ title: '古い', ids: ['s-0000000000'], actions: ['古い対策をしてください'] }]),
      newsArticle('2026-12-26', [
        { title: '同じ出典の別名', ids: ['s-aaaaaaaaaa'], actions: ['別の言い回しで更新してください'] },
        { title: 'テーマB', ids: ['s-bbbbbbbbbb'], actions: ['B を更新してください', 'B を再起動してください'] },
        { title: 'テーマD', ids: ['s-dddddddddd'], actions: ['D を更新してください'] },
        { title: 'テーマE', ids: ['s-eeeeeeeeee'], actions: ['E を更新してください'] },
      ]),
      column,
      newsArticle('2026-12-28', [{ title: 'テーマA', ids: ['s-aaaaaaaaaa'], actions: ['A を更新してください'] }]),
    ],
    '2026-12-29',
  );
  assert.deepEqual(recap.map((t) => t.title), ['テーマA', 'テーマB']);
  assert.equal(recap[1].lines.length, 2);
});

test('collectRecap: 出典がアーカイブに無い行・危険な記法を含むテーマは、テーマごと落とす', () => {
  const a = newsArticle('2026-12-28', [
    { title: '出典欠落', ids: ['s-1111111111'], actions: ['更新してください'] },
    { title: '危険', ids: ['s-2222222222'], actions: ['<img src=x>を開いてください'] },
    { title: '正常', ids: ['s-3333333333'], actions: ['正常に更新してください'] },
  ]);
  a.items = a.items.filter((i) => i.id !== 's-1111111111');
  assert.deepEqual(collectRecap([a], '2026-12-29').map((t) => t.title), ['正常']);
});

test('buildColumn: 全話題×季節の内外で、裏取り100%・定義欠落なし。過去記事が無くても作れる', () => {
  for (const date of ['2026-12-29', '2027-05-01', '2027-08-10', '2027-06-15', '2027-12-29']) {
    COLUMN_TOPICS.forEach((topic, i) => {
      const history = COLUMN_TOPICS.slice(0, i).map((t, j) => ({ date: `2026-10-${String(j + 1).padStart(2, '0')}`, columnTopics: [t.key], markdown: '---\nkind: "column"\n---\n', items: [] }));
      const column = buildColumn({ dateStr: date, pastArticles: history });
      assert.ok(column.frontmatter.columnTopics.includes(topic.key), `${date} ${topic.key}`);
      assertPublishable(column, `${date} ${topic.key}`);
    });
  }
});

test('buildColumn: 記事の形（kind・題名・空の用語集・おさらいの見出しに日付と元記事リンク）', () => {
  const past = [newsArticle('2026-12-28', [{ title: 'テーマA', ids: ['s-aaaaaaaaaa'], actions: ['A を更新してください'] }])];
  const column = buildColumn({ dateStr: '2026-12-29', pastArticles: past });
  assert.equal(column.frontmatter.kind, 'column');
  assert.deepEqual(column.frontmatter.glossary, []);
  assert.match(column.frontmatter.title, /^2026-12-29 のセキュリティコラム：/);
  assert.match(column.markdown, /^#### テーマA（2026-12-28 時点の案内・\[元の記事\]\(\/ai-notebot\/security\/2026-12-28\/\)）$/m);
  assert.deepEqual(column.archive.items, []);
  assert.ok(column.archive.references.some((r) => r.id === 's-aaaaaaaaaa'));
  assertPublishable(column, 'recap');
});

test('buildColumn: 季節の備えは直近7日に載せていれば省く', () => {
  const recent = [{ date: '2026-12-28', columnTopics: ['season-newyear'], markdown: '---\nkind: "column"\n---\n', items: [] }];
  assert.match(buildColumn({ dateStr: '2026-12-29', pastArticles: [] }).markdown, /^## 季節の備え：年末年始$/m);
  assert.doesNotMatch(buildColumn({ dateStr: '2026-12-29', pastArticles: recent }).markdown, /## 季節の備え/);
});

test('findColumnProblems: 脚注のない箇条書きと、定義のない脚注を見つける', () => {
  assert.ok(findColumnProblems('- 脚注なし\n- 脚注あり[^s-aaaaaaaaaa]。\n\n[^s-aaaaaaaaaa]: x').length > 0);
  assert.ok(findColumnProblems('本文[^s-bbbbbbbbbb]。').length > 0);
});

test('collectRecap: 落としたテーマの出典は既出にしない。7日前は含み8日前と当日は除く。形式外の行は落とす', () => {
  const t = (title, ids, actions) => ({ title, ids, actions });
  const two = newsArticle('2026-12-28', [t('A', ['s-aaaaaaaaaa'], ['A を更新してください']), t('AB', ['s-aaaaaaaaaa'], ['AB を更新してください']), t('B', ['s-bbbbbbbbbb'], ['B を更新してください'])]);
  two.markdown = two.markdown.replace('- AB を更新してください[^s-aaaaaaaaaa]。', '- AB を更新してください[^s-aaaaaaaaaa]。\n- 続き[^s-bbbbbbbbbb]。');
  two.items.push({ id: 's-bbbbbbbbbb' });
  assert.deepEqual(collectRecap([two], '2026-12-29').map((x) => x.title), ['A', 'B']);
  const one = (date) => newsArticle(date, [t(date, ['s-1234567890'], ['更新してください'])]);
  assert.equal(collectRecap([one('2026-12-22')], '2026-12-29').length, 1);
  assert.equal(collectRecap([one('2026-12-21')], '2026-12-29').length, 0);
  assert.equal(collectRecap([one('2026-12-29')], '2026-12-29').length, 0);
  const broken = one('2026-12-28');
  broken.markdown = broken.markdown.replace('- 更新してください[^s-1234567890]。', '- 更新してください[^s-1234567890]。続けて再起動');
  assert.equal(collectRecap([broken], '2026-12-29').length, 0);
});

test('台帳: 相談事例ではない話題に「相談」の見出しを付けない。被害後の対処まで載せる', () => {
  const past = (n) => COLUMN_TOPICS.slice(0, n).map((x, j) => ({ date: `2026-10-0${j + 1}`, columnTopics: [x.key], markdown: '---\nkind: "column"\n---\n', items: [] }));
  const body = (key) => buildColumn({ dateStr: '2027-06-15', pastArticles: past(COLUMN_TOPICS.findIndex((x) => x.key === key)) }).markdown;
  assert.doesNotMatch(body('bec'), /こんな相談/);
  assert.match(body('fake-delivery-sms'), /初期化/);
  assert.match(body('fake-delivery-sms'), /パスワードを変更/);
  assert.match(body('support-fraud'), /個人のパソコンが遠隔操作された場合は[^\n]*システムの復元/);
  assert.match(body('support-fraud'), /会社や組織のパソコンが遠隔操作された場合は、すぐには復元や初期化をせず/);
  assert.match(body('support-fraud'), /電話をかけていなければ/);
});

test('collectRecap: ニュース記事の組み立て関数の出力から対策を取り出せる（形式がずれたら気づく）', () => {
  const action = { who: '管理者', what: '更新してください', condition: '旧版の場合', sourceIds: ['s-aaaaaaaaaa'] };
  const markdown = `---\ndate: "2026-12-28"\n---\n## テーマ\n\n${assembleThemeMarkdown('本文[^s-aaaaaaaaaa]。', [action])}\n`;
  const recap = collectRecap([{ date: '2026-12-28', markdown, items: [{ id: 's-aaaaaaaaaa' }] }], '2026-12-29');
  assert.equal(recap.length, 1);
  assert.equal(recap[0].lines.length, 1);
});
