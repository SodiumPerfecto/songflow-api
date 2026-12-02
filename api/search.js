const CACHE = new Map();
const TTL = 10 * 60 * 1000;

const parseDur = s => {
  const p = String(s).split(":").map(Number);
  if (p.length === 3) return p[0] * 3600 + p[1] * 60 + p[2];
  if (p.length === 2) return p[0] * 60 + p[1];
  return -1;
};
const unesc = t => { try { return JSON.parse('"' + t + '"'); } catch { return t; } };

function walk(o, items) {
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
  for (const k in o) walk(o[k], items);
}

function parseJson(html) {
  const m = html.match(/ytInitialData\s*=\s*(\{.*\});\s*<\/script>/s);
  if (!m) return [];
  try {
    const items = [];
    walk(JSON.parse(m[1]), items);
    return items;
  } catch { return []; }
}

function parseRegex(html) {
  const items = [];
  const re = /"videoRenderer":\{"videoId":"([\w-]{11})"/g;
  let mm;
  while ((mm = re.exec(html)) && items.length < 12) {
    const win = html.slice(mm.index, mm.index + 3000);
    const t = win.match(/"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)+)"/);
    const a = win.match(/"ownerText":\{"runs":\[\{"text":"((?:[^"\\]|\\.)+)"/);
    const d = win.match(/"simpleText":"(\d+:\d+(?::\d+)?)"/);
    const th = win.match(/"thumbnails":\[\{"url":"((?:[^"\\]|\\.)+)"/);
    items.push({
      videoId: mm[1],
      title: t ? unesc(t[1]) : "",
      artist: a ? unesc(a[1]) : "",
      dur: d ? parseDur(d[1]) : -1,
      cover: th ? unesc(th[1]) : ""
    });
  }
  return items;
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  if (req.method === "OPTIONS") return res.status(200).end();

  const q = String(req.query.q || "").trim();
  if (!q) return res.status(400).json({ items: [] });

  const cached = CACHE.get(q);
  if (cached && Date.now() - cached.ts < TTL) {
    return res.status(200).json({ items: cached.items, cache: true });
  }

  const HEADERS = [
    { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36", "Accept-Language": "en-US,en;q=0.9" },
    { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15", "Accept-Language": "en-US,en;q=0.9" }
  ];

  let items = [];
  for (const h of HEADERS) {
    try {
      const r = await fetch("https://www.youtube.com/results?search_query=" + encodeURIComponent(q), { headers: h });
      if (!r.ok) continue;
      const html = await r.text();
      items = parseJson(html);
      if (!items.length) items = parseRegex(html);
      if (items.length) break;
    } catch {}
  }

  if (items.length) {
    items = items.slice(0, 12);
    CACHE.set(q, { items, ts: Date.now() });
    if (CACHE.size > 200) CACHE.delete(CACHE.keys().next().value);
  }
  res.status(200).json({ items });
}
