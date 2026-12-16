/**
 * AIトレンド版の記事だけ、frontmatter の edgeProposal（ローカルAI・フィジカルAI欄の「AIからの提案」）を、
 * 脚注セクションの直前に「AIからの提案（出典なし・未検証）」の囲みとして描画する rehype プラグイン。
 *
 * 提案のアイデア本体は記事本文（Markdown）に書かない: 出典ゲート（scripts/lib/citation-gate.mjs）は
 * 本文の全ての文に脚注を要求するため、出典のない文を本文に入れるとゲートを緩めることになる。
 * 代わりに構造化データとして frontmatter に持たせ、描画時にここで差し込む（出典のない文は、本文ではなく
 * 明示的に区別された囲みの中だけに現れる）。
 *
 * - 値は全て hast のテキストノードとして入れる（HTML 文字列を組み立てない。frontmatter の文字列が
 *   マークアップとして解釈されることはない）
 * - 形が合わない edgeProposal は何も描画しない（Astro のスキーマ検証とは別の、描画側の防御）
 * - 対象は posts（AIトレンド版）のみ。パスに /content/posts/ を含む記事で、edgeProposal があるときだけ
 */

const NOTE =
  'この提案は、AIが上の確認済みの事実をもとに考えたアイデアで、出典はなく、内容は検証していません。' +
  '実際の利用者の情報を使う前に、事業所のルールを確認し、本人・家族の同意を得てください。';

const isText = (v) => typeof v === 'string' && v.trim().length > 0;
const text = (value) => ({ type: 'text', value });
const el = (tagName, className, children) => ({
  type: 'element',
  tagName,
  properties: className ? { className: Array.isArray(className) ? className : [className] } : {},
  children,
});
const isFootnotes = (node) => node.type === 'element' && node.tagName === 'section' && node.properties && 'dataFootnotes' in node.properties;

/** frontmatter の edgeProposal が描画できる形か（描画側の防御） */
export function isValidProposal(p) {
  return (
    p !== null &&
    typeof p === 'object' &&
    isText(p.title) &&
    isText(p.summary) &&
    isText(p.humanCheck) &&
    isText(p.privacyNote) &&
    Array.isArray(p.steps) &&
    p.steps.length > 0 &&
    p.steps.every(isText) &&
    (p.tools === undefined || (Array.isArray(p.tools) && p.tools.every(isText))) &&
    (p.scene === undefined || isText(p.scene))
  );
}

export function isPostsArticle(file) {
  return String(file?.path ?? '').replace(/\\/g, '/').includes('/content/posts/');
}

export function buildProposalNode(p) {
  const meta = [];
  if (Array.isArray(p.tools) && p.tools.length > 0) meta.push(`使うもの：${p.tools.join('、')}`);
  if (isText(p.scene)) meta.push(`場面：${p.scene}`);
  return el('aside', 'edge-proposal', [
    el('p', 'edge-proposal-kicker', [text('AIからの提案（出典なし・未検証）')]),
    el('h3', null, [text(p.title)]),
    el('p', null, [text(p.summary)]),
    ...(meta.length > 0 ? [el('p', 'edge-proposal-meta', [text(meta.join('　'))])] : []),
    el('h4', null, [text('架空のデータで試す手順')]),
    el('ol', null, p.steps.map((s) => el('li', null, [text(s)]))),
    el('p', null, [el('strong', null, [text('人が確認すること')]), text(`：${p.humanCheck}`)]),
    el('p', null, [el('strong', null, [text('プライバシーと同意')]), text(`：${p.privacyNote}`)]),
    el('p', 'edge-proposal-note', [text(NOTE)]),
  ]);
}

export function insertProposal(tree, proposal) {
  const node = buildProposalNode(proposal);
  const index = tree.children.findIndex(isFootnotes);
  if (index >= 0) tree.children.splice(index, 0, node);
  else tree.children.push(node);
}

export default function rehypeEdgeProposal() {
  return (tree, file) => {
    if (!isPostsArticle(file)) return;
    const proposal = file?.data?.astro?.frontmatter?.edgeProposal;
    if (isValidProposal(proposal)) insertProposal(tree, proposal);
  };
}
