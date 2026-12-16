import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

for (const method of ['log', 'warn', 'error']) mock.method(console, method, () => {});

import { collectEdge } from '../lib/edge-collect.mjs';
import { makeId } from '../lib/source-id.mjs';

const rssFor = (entries) =>
  `<?xml version="1.0"?><rss version="2.0"><channel>${entries
    .map((e) => `<item><title>${e.title}</title><link>${e.url}</link><pubDate>${e.date}</pubDate><description>d</description></item>`)
    .join('')}</channel></rss>`;

const realFetch = globalThis.fetch;
function stubFetch(map) {
  globalThis.fetch = async (url) => {
    const body = map[String(url)];
    if (body === undefined) return { ok: false, status: 404, text: async () => '' };
    return { ok: true, status: 200, text: async () => body };
  };
}

const feeds = [
  { source: 'E1', category: 'vendor', urls: ['https://feed.test/e1'] },
  { source: 'E2', category: 'media', urls: ['https://feed.test/e2'] },
];
const targetDate = new Date('2099-03-10T00:00:00Z'); // 火曜
const profile = (rawDir) => ({ rawDir, maxAgeDays: 3, dedupLookbackDays: 7 });
const fresh = 'Tue, 10 Mar 2099 02:00:00 GMT';

test('collectEdge: 新着を sourceType edge で返し、references と edgeStatus ok を付ける', async () => {
  const rawDir = await mkdtemp(join(tmpdir(), 'edge-collect-'));
  try {
    stubFetch({ 'https://feed.test/e1': rssFor([{ title: 'ローカルAIの話', url: 'https://edge.test/a', date: fresh }]) });
    const r = await collectEdge({ targetDate, candidates: [], profile: profile(rawDir), feeds });
    assert.equal(r.payload.edgeStatus, 'ok', 'E2 が落ちても E1 が取れれば ok');
    assert.ok(r.payload.references.length > 0);
    assert.equal(r.items.length, 1);
    assert.equal(r.items[0].sourceType, 'edge');
    assert.equal(r.items[0].id, makeId('https://edge.test/a'));
  } finally {
    globalThis.fetch = realFetch;
    await rm(rawDir, { recursive: true, force: true });
  }
});

test('collectEdge: 本体の候補と URL が重なる項目は落とす（正規化後の同一 URL を含む）', async () => {
  const rawDir = await mkdtemp(join(tmpdir(), 'edge-collect-'));
  try {
    stubFetch({
      'https://feed.test/e1': rssFor([
        { title: '重複', url: 'https://edge.test/dup?utm_source=x', date: fresh },
        { title: '固有', url: 'https://edge.test/unique', date: fresh },
      ]),
    });
    const candidates = [{ url: 'https://edge.test/dup', summary: '得票 120' }];
    const r = await collectEdge({ targetDate, candidates, profile: profile(rawDir), feeds });
    assert.deepEqual(r.items.map((i) => i.title), ['固有'], '重複は補足の項目として追加しない（同じ id を二重にしない）');
    // 本体の項目には、補足フィードにも載っていた印と、補足側の概要だけを付ける（本体の summary は変えない）
    assert.equal(candidates[0].edgeFeed, true);
    assert.equal(candidates[0].edgeSummary, 'd');
    assert.equal(candidates[0].summary, '得票 120');
  } finally {
    globalThis.fetch = realFetch;
    await rm(rawDir, { recursive: true, force: true });
  }
});

test('collectEdge: 全フィードが取得できなければ edgeStatus failed（references は付ける）', async () => {
  const rawDir = await mkdtemp(join(tmpdir(), 'edge-collect-'));
  try {
    stubFetch({});
    const r = await collectEdge({ targetDate, candidates: [], profile: profile(rawDir), feeds });
    assert.equal(r.payload.edgeStatus, 'failed');
    assert.equal(r.items.length, 0);
    assert.ok(r.payload.references.length > 0);
  } finally {
    globalThis.fetch = realFetch;
    await rm(rawDir, { recursive: true, force: true });
  }
});

test('collectEdge: 1ソース3件の上限と、古い記事の除外を本体と同じ規則で適用する', async () => {
  const rawDir = await mkdtemp(join(tmpdir(), 'edge-collect-'));
  try {
    const entries = [1, 2, 3, 4].map((n) => ({ title: `n${n}`, url: `https://edge.test/n${n}`, date: fresh }));
    entries.push({ title: 'old', url: 'https://edge.test/old', date: 'Mon, 01 Mar 2099 00:00:00 GMT' });
    stubFetch({ 'https://feed.test/e1': rssFor(entries) });
    const r = await collectEdge({ targetDate, candidates: [], profile: profile(rawDir), feeds });
    assert.equal(r.items.length, 3);
    assert.ok(!r.items.some((i) => i.title === 'old'));
  } finally {
    globalThis.fetch = realFetch;
    await rm(rawDir, { recursive: true, force: true });
  }
});
