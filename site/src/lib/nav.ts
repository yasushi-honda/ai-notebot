/**
 * ヘッダーのナビゲーション項目。版（セクション）を増やすときはここに1行足す。
 * tone は版ごとのアクセント色（global.css の `.nav-link[data-tone=...]` が色を割り当てる）。
 * 追加する版は、global.css に同じ tone の色定義も足すこと。
 */
export const NAV_LINKS = [
  { href: 'archive/', label: 'アーカイブ', tone: 'verify' },
  { href: 'weekly/', label: '週刊まとめ', tone: 'verify' },
  { href: 'care/', label: '介護AIハック', tone: 'care' },
  { href: 'security/', label: 'セキュリティ', tone: 'security' },
  { href: 'edge/', label: 'ローカルAI', tone: 'edge' },
  { href: 'physical/', label: 'フィジカルAI', tone: 'physical' },
  { href: 'about/', label: 'About', tone: 'neutral' },
] as const;
