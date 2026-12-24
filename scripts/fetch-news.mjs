// topics.json の分野ごとにニュースを集め、site/data/news.json に書き出す
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const outFile = new URL('site/data/news.json', root);

const decode = (s) => s
  .replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1')
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
  .trim();

const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
  return m ? decode(m[1]) : '';
};

export function parseRss(xml) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].flatMap(([, item]) => {
    const source = tag(item, 'source');
    const link = tag(item, 'link');
    const time = new Date(tag(item, 'pubDate'));
    let title = tag(item, 'title');
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3)).trim();
    if (!title || !/^https?:\/\//.test(link) || Number.isNaN(time.getTime())) return [];
    const id = createHash('sha1').update(link).digest('hex').slice(0, 12);
    return [{ id, title, source, link, publishedAt: time.toISOString() }];
  });
}

// 見出しを2文字ずつに分けて、どれくらい重なるかで同じ記事かを判定する
const pairs = (title) => {
  const t = title.normalize('NFKC').toLowerCase()
    .replace(/\([^)]*\)|【[^】]*】/g, '').replace(/[^\p{L}\p{N}]/gu, '');
  return new Set(Array.from({ length: Math.max(t.length - 1, 0) }, (_, i) => t.slice(i, i + 2)));
};
export function isSimilar(a, b) {
  const x = pairs(a), y = pairs(b);
  if (!x.size || !y.size) return a === b;
  const shared = [...x].filter((p) => y.has(p)).length;
  return (2 * shared) / (x.size + y.size) >= 0.6;
}

export function pickArticles(items, { max, maxPerSource, exclude, since }) {
  const picked = [];
  const perSource = new Map();
  for (const item of items) {
    if (picked.length >= max) break;
    if (new Date(item.publishedAt) < since) continue;
    if (exclude.some((word) => item.title.includes(word))) continue;
    if ((perSource.get(item.source) ?? 0) >= maxPerSource) continue;
    if (picked.some((p) => isSimilar(p.title, item.title))) continue;
    perSource.set(item.source, (perSource.get(item.source) ?? 0) + 1);
    picked.push(item);
  }
  return picked.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}

async function fetchFeed(query, days) {
  const url = new URL('https://news.google.com/rss/search');
  url.search = new URLSearchParams({ q: `${query} when:${days}d`, hl: 'ja', gl: 'JP', ceid: 'JP:ja' });
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const xml = await res.text();
      if (!xml.includes('<rss')) throw new Error('RSSではない応答');
      return parseRss(xml);
    } catch (error) {
      if (attempt >= 3) throw error;
      await new Promise((r) => setTimeout(r, attempt * 3000));
    }
  }
}

async function main() {
  const config = JSON.parse(await readFile(new URL('topics.json', root), 'utf8'));
  const previous = await readFile(outFile, 'utf8').then(JSON.parse).catch(() => ({ topics: [] }));
  const now = new Date();
  let succeeded = 0;
  const topics = [];

  for (const topic of config.topics) {
    try {
      const lists = [];
      for (const query of topic.search) lists.push(await fetchFeed(query, topic.days));
      // 複数の検索結果を、上位から交互に混ぜる
      const longest = Math.max(...lists.map((l) => l.length));
      const mixed = Array.from({ length: longest }, (_, i) => lists.map((l) => l[i])).flat().filter(Boolean);
      const articles = pickArticles(mixed, {
        max: config.maxPerTopic,
        maxPerSource: config.maxPerSource,
        exclude: [...config.exclude, ...(topic.exclude ?? [])],
        since: new Date(now.getTime() - topic.days * 86_400_000),
      });
      succeeded++;
      topics.push({ id: topic.id, name: topic.name, updatedAt: now.toISOString(), articles });
      console.log(`${topic.name}: ${articles.length}件`);
    } catch (error) {
      // 失敗した分野は前回の記事を残す
      const old = previous.topics.find((t) => t.id === topic.id);
      topics.push({ id: topic.id, name: topic.name, updatedAt: old?.updatedAt ?? null, articles: old?.articles ?? [] });
      console.error(`${topic.name}: 取得失敗 (${error.message})`);
    }
  }

  if (!succeeded) throw new Error('すべての分野で取得に失敗しました');
  await mkdir(new URL('./', outFile), { recursive: true });
  await writeFile(outFile, JSON.stringify({ updatedAt: now.toISOString(), topics }, null, 1) + '\n');
}

if (import.meta.main) await main();
