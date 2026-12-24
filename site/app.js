const $ = (id) => document.getElementById(id);
const READ_KEY = 'readArticles';
const TAB_KEY = 'selectedTopic';

// 保存領域が使えないときも、表示だけは続けられるようにする
const load = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};
const save = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 保存できなくても続行 */ }
};

let news = null;
let selected = load(TAB_KEY, null);
const read = new Set(load(READ_KEY, []));

const hm = new Intl.DateTimeFormat('ja-JP', { hour: 'numeric', minute: '2-digit' });
const md = new Intl.DateTimeFormat('ja-JP', { month: 'numeric', day: 'numeric' });
const today = new Intl.DateTimeFormat('ja-JP', { month: 'long', day: 'numeric', weekday: 'short' });

function timeLabel(iso) {
  const time = new Date(iso);
  const now = new Date();
  if (time.toDateString() === now.toDateString()) return hm.format(time);
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (time.toDateString() === yesterday.toDateString()) return `昨日 ${hm.format(time)}`;
  return `${md.format(time)} ${hm.format(time)}`;
}

function showNotice(text) {
  $('notice').textContent = text;
  $('notice').hidden = !text;
}

function renderTabs() {
  $('tabs').replaceChildren(...news.topics.map((topic) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.role = 'tab';
    button.id = `tab-${topic.id}`;
    button.textContent = topic.name;
    button.setAttribute('aria-controls', 'panel');
    button.addEventListener('click', () => select(topic.id));
    return button;
  }));
}

function select(id) {
  selected = id;
  save(TAB_KEY, id);
  renderList();
  // タブより下まで読んでいたら、一覧の先頭に戻す
  const top = document.querySelector('header').offsetHeight;
  if (window.scrollY > top) window.scrollTo(0, top);
}

function renderList() {
  const topic = news.topics.find((t) => t.id === selected) ?? news.topics[0];
  for (const tab of $('tabs').children) {
    const active = tab.id === `tab-${topic.id}`;
    tab.setAttribute('aria-selected', String(active));
    if (active) {
      const bar = $('tabs');
      bar.scrollLeft = tab.offsetLeft - (bar.clientWidth - tab.offsetWidth) / 2;
    }
  }
  $('panel').setAttribute('aria-labelledby', `tab-${topic.id}`);

  const hours = topic.updatedAt ? (Date.now() - new Date(topic.updatedAt)) / 3_600_000 : Infinity;
  if (!topic.articles.length) showNotice('この分野の新しい記事は見つかりませんでした。');
  else if (hours > 30) showNotice(`この分野は${timeLabel(topic.updatedAt)}から更新されていません。`);
  else showNotice('');

  $('list').replaceChildren(...topic.articles.map((article) => {
    const li = document.createElement('li');
    li.classList.toggle('read', read.has(article.id));
    const a = document.createElement('a');
    a.href = article.link;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    const title = document.createElement('span');
    title.className = 'title';
    title.textContent = article.title;
    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.textContent = [article.source, timeLabel(article.publishedAt)].filter(Boolean).join('・');
    a.append(title, meta);
    a.addEventListener('click', () => {
      read.add(article.id);
      save(READ_KEY, [...read].slice(-1000));
      li.classList.add('read');
    });
    li.append(a);
    return li;
  }));
}

async function refresh() {
  $('date').textContent = today.format(new Date());
  try {
    const res = await fetch('data/news.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const latest = await res.json();
    if (latest.updatedAt === news?.updatedAt) return;
    news = latest;
    $('updated').textContent = `${timeLabel(news.updatedAt)} 更新`;
    renderTabs();
    renderList();
  } catch (error) {
    console.error(error);
    if (!news) showNotice('ニュースを読み込めませんでした。電波のよい場所で開き直してください。');
  }
}

refresh();
// ホーム画面のアプリは開いたまま残るので、戻ってきたときに新しい記事を確認する
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') refresh();
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);
