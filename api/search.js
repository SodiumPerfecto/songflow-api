const CACHE = new Map();
const TTL = 10 * 60 * 1000;
const TARGET = 30;               // сколько треков отдаём за один поиск
const MAX_PAGES = 2;             // сколько страниц YouTube склеиваем

const CONTEXT = { client: { clientName: "WEB", clientVersion: "2.20250101.00.00", hl: "en", gl: "US" } };

function parseDur(s) {
  const p = String(s).split(":").map(Number);
  if (p.length === 3) return p[0] * 3600 + p[1] * 60 + p[2];
  if (p.length === 2) return p[0] * 60 + p[1];
  return -1;
}

// собирает videoRenderer'ы и токен следующей страницы из любого ответа YouTube
function extract(json) {
  const items = [];
  let token = null;
  const walk = o => {
    if (!o || typeof o !== "object") return;
    if (o.videoRenderer) {
      const v = o.videoRenderer;
      const thumbs = v.thumbnail?.thumbnails || [];
      items.push({
        videoId: v.videoId,
        title: v.title?.runs?.[0]?.text || "",
        artist: v.ownerText?.runs?.[0]?.text || "",
        dur: parseDur(v.lengthText?.simpleText || ""),
        cover: thumbs.length ? thumbs[thumbs.length - 1].url : ""
      });
    }
    if (o.continuationItemRenderer) {
      token = o.continuationItemRenderer.continuationCommand?.token
           || o.continuationItemRenderer.token || token;
    }
    for (const k in o) walk(o[k]);
  };
  walk(json);
  return { items, token };
}

async function timed(url, opts, ms) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try { return await fetch(url, Object.assign({}, opts, { signal: c.signal })); }
  finally { clearTimeout(t); }
}

async function innertube(body) {
  const r = await timed(
    "https://www.youtube.com/youtubei/v1/search?prettyPrint=false&key=AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8",
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ context: { client: CONTEXT }, ...body }) },
    8000
  );
  if (!r.ok) throw new Error("innertube " + r.status);
  return r.json();
}

async function viaInnerTube(q) {
  let { items, token } = extract(await innertube({ query: q }));
  let pages = 0;
  while (items.length < TARGET && token && pages < MAX_PAGES) {
    const next = extract(await innertube({ continuation: token }));
    if (!next.items.length) break;
    items = items.concat(next.items);
    token = next.token;
    pages++;
  }
  return items;
}

async function viaHtml(q) {
  const r = await timed(
    "https://www.youtube.com/results?search_query=" + encodeURIComponent(q),
    { headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36", "Accept-Language": "en-US,en;q=0.9" } },
    8000
  );
  if (!r.ok) throw new Error("html " + r.status);
  const html = await r.text();
  const m = html.match(/ytInitialData\s*=\s*(\{.*\});\s*<\/script>/s);
  if (!m) throw new Error("no data");
  return extract(JSON.parse(m[1])).items;
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  if (req.method === "OPTIONS") return res.status(200).end();
  const q = String(req.query.q || "").trim();
  if (!q) return res.status(400).json({ items: [] });

  const key = q.toLowerCase();
  const hit = CACHE.get(key);
  if (hit && Date.now() - hit.ts < TTL) return res.status(200).json({ items: hit.items });

  let items = [];
  for (const fn of [viaInnerTube, viaInnerTube, viaHtml]) {
    try { items = await fn(q); if (items.length) break; } catch {}
  }
  items = items.slice(0, TARGET);
  if (items.length) {
    CACHE.set(key, { ts: Date.now(), items });
    if (CACHE.size > 200) CACHE.delete(CACHE.keys().next().value);
  }
  res.status(200).json({ items });
}
