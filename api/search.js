const CACHE = new Map();
const TTL = 10 * 60 * 1000;

function parseDur(s) {
  const p = String(s).split(":").map(Number);
  if (p.length === 3) return p[0] * 3600 + p[1] * 60 + p[2];
  if (p.length === 2) return p[0] * 60 + p[1];
  return -1;
}
function collect(data) {
  const items = [];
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
    for (const k in o) walk(o[k]);
  };
  walk(data);
  return items;
}
async function timed(url, opts, ms) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try { return await fetch(url, Object.assign({}, opts, { signal: c.signal })); }
  finally { clearTimeout(t); }
}
async function viaInnerTube(q) {
  const r = await timed("https://www.youtube.com/youtubei/v1/search?prettyPrint=false&key=AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ context: { client: { clientName: "WEB", clientVersion: "2.20250101.00.00", hl: "en", gl: "US" } }, query: q })
  }, 8000);
  if (!r.ok) throw new Error("innertube " + r.status);
  return collect(await r.json());
}
async function viaHtml(q) {
  const r = await timed("https://www.youtube.com/results?search_query=" + encodeURIComponent(q), {
    headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36", "Accept-Language": "en-US,en;q=0.9" }
  }, 8000);
  if (!r.ok) throw new Error("html " + r.status);
  const html = await r.text();
  const m = html.match(/ytInitialData\s*=\s*(\{.*\});\s*<\/script>/s);
  if (!m) throw new Error("no data");
  return collect(JSON.parse(m[1]));
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  if (req.method === "OPTIONS") return res.status(200).end();
  const q = String(req.query.q || "").trim();
  if (!q) return res.status(400).json({ items: [] });

  const hit = CACHE.get(q.toLowerCase());
  if (hit && Date.now() - hit.ts < TTL) return res.status(200).json({ items: hit.items });

  let items = [];
  for (const fn of [viaInnerTube, viaInnerTube, viaHtml, viaHtml]) {
    try { items = await fn(q); if (items.length) break; } catch {}
  }
  items = items.slice(0, 12);
  if (items.length) {
    CACHE.set(q.toLowerCase(), { ts: Date.now(), items });
    if (CACHE.size > 200) CACHE.delete(CACHE.keys().next().value);
  }
  res.status(200).json({ items });
}
