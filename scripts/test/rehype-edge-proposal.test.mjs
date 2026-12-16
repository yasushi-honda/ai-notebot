import { test } from 'node:test';
import assert from 'node:assert/strict';
import rehypeEdgeProposal, { isValidProposal, isPostsArticle, buildProposalNode } from '../../site/src/lib/rehype-edge-proposal.mjs';

const text = (value) => ({ type: 'text', value });
const el = (tagName, children = [], properties = {}) => ({ type: 'element', tagName, properties, children });

const proposal = () => ({
  comboKey: 'whisper-record',
  tools: ['whisper.cpp'],
  scene: '申し送りの音声メモを文字にする',
  title: '音声メモから記録の下書きを作る',
  summary: '端末の中だけで文字にします。',
  steps: ['ダミーの文章を用意する', 'ダミーの音声を文字にする', '人が読んで直す'],
  humanCheck: '聞き間違いがないか確認します。',
  privacyNote: '端末内で処理し、同意を得て使います。',
});

function tree() {
  return {
    type: 'root',
    children: [
      el('h2', [text('ローカルAI・フィジカルAI')]),
      el('ul', [el('li', [text('事実')])]),
      el('section', [el('h2', [text('この記事の出典')])], { dataFootnotes: true }),
    ],
  };
}
const file = (path, edgeProposal) => ({ path, data: { astro: { frontmatter: { edgeProposal } } } });
const postPath = '/repo/site/src/content/posts/2099-01-01.md';
const classes = (n) => n.properties?.className ?? [];

test('posts の記事で edgeProposal があれば、脚注セクションの直前に囲みを1つ差し込む', () => {
  const t = tree();
  rehypeEdgeProposal()(t, file(postPath, proposal()));
  assert.equal(t.children.length, 4);
  assert.deepEqual(classes(t.children[2]), ['edge-proposal']);
  assert.equal(t.children[3].tagName, 'section', '脚注セクションは最後のまま');
  assert.equal(t.children.filter((n) => classes(n).includes('edge-proposal')).length, 1);
});

test('脚注セクションが無い記事では、末尾に差し込む', () => {
  const t = { type: 'root', children: [el('p', [text('本文')])] };
  rehypeEdgeProposal()(t, file(postPath, proposal()));
  assert.deepEqual(classes(t.children.at(-1)), ['edge-proposal']);
});

test('edgeProposal が無い記事・posts 以外（週刊・セキュリティ・介護）の記事は変更しない', () => {
  const none = tree();
  rehypeEdgeProposal()(none, file(postPath, undefined));
  assert.equal(none.children.length, 3);
  for (const dir of ['weekly', 'security', 'care']) {
    const t = tree();
    rehypeEdgeProposal()(t, file(`/repo/site/src/content/${dir}/2099-01-01.md`, proposal()));
    assert.equal(t.children.length, 3, `${dir} は対象外`);
  }
});

test('形が合わない edgeProposal は何も描画しない（steps 空・文字列でない値・null）', () => {
  for (const bad of [{ ...proposal(), steps: [] }, { ...proposal(), title: '' }, { ...proposal(), summary: 5 }, { ...proposal(), steps: ['a', ''] }, null, 'x']) {
    const t = tree();
    rehypeEdgeProposal()(t, file(postPath, bad));
    assert.equal(t.children.length, 3);
  }
});

test('値は全てテキストノードで入り、HTML として解釈される要素にならない（外部由来の文字列を想定）', () => {
  const evil = { ...proposal(), title: '<img src=x onerror=alert(1)>', summary: '<script>alert(1)</script>' };
  const node = buildProposalNode(evil);
  const walk = (n, acc = []) => {
    acc.push(n);
    for (const c of n.children ?? []) walk(c, acc);
    return acc;
  };
  const all = walk(node);
  assert.ok(!all.some((n) => n.type === 'raw'), 'raw ノードを使わない');
  assert.ok(!all.some((n) => n.type === 'element' && (n.tagName === 'img' || n.tagName === 'script')));
  assert.ok(all.some((n) => n.type === 'text' && n.value === evil.title));
});

test('囲みの先頭に「AIからの提案（出典なし・未検証）」の表示と、末尾に未検証の注意が入る', () => {
  const node = buildProposalNode(proposal());
  const first = node.children[0];
  assert.equal(first.children[0].value, 'AIからの提案（出典なし・未検証）');
  assert.ok(classes(node.children.at(-1)).includes('edge-proposal-note'));
});

test('isValidProposal / isPostsArticle の境界', () => {
  assert.equal(isValidProposal(proposal()), true);
  assert.equal(isValidProposal({ ...proposal(), tools: undefined, scene: undefined }), true);
  assert.equal(isValidProposal({ ...proposal(), tools: [1] }), false);
  assert.equal(isPostsArticle({ path: 'C:\\repo\\site\\src\\content\\posts\\2099-01-01.md' }), true);
  assert.equal(isPostsArticle({}), false);
});
