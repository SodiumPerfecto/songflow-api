export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  if (req.method === "OPTIONS") return res.status(200).end();

  const q = String(req.query.q || "");
  if (!q) return res.status(400).json({ items: [] });

  const parseDur = s => {
    const p = String(s).split(":").map(Number);
    if (p.length === 3) return p[0] * 3600 + p[1] * 60 + p[2];
    if (p.length === 2) return p[0] * 60 + p[1];
    return -1;
  };

  try {
    const html = await (await fetch(
      "https://www.youtube.com/results?search_query=" + encodeURIComponent(q),
      { headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36", "Accept-Language": "en-US,en;q=0.9" } }
    )).text();

    const m = html.match(/ytInitialData\s*=\s*(\{.*\});\s*<\/script>/s);
    const items = [];
    if (m) {
      const data = JSON.parse(m[1]);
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
    }
    res.status(200).json({ items: items.slice(0, 12) });
  } catch (e) {
    res.status(500).json({ items: [] });
  }
}
