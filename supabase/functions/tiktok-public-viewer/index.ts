import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const headers = { ...cors, "Content-Type": "application/json" };
  try {
    if (req.method !== "POST") return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers });
    if (!req.headers.get("Authorization")) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers });
    const body = await req.json();
    const raw = String(body?.url || "").trim();
    if (!raw || raw.length > 2048) return new Response(JSON.stringify({ error: "Link TikTok tidak valid." }), { status: 400, headers });
    let parsed: URL;
    try { parsed = new URL(raw); } catch { return new Response(JSON.stringify({ error: "Format URL tidak valid." }), { status: 400, headers }); }
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol !== "https:" || !(host === "tiktok.com" || host.endsWith(".tiktok.com"))) {
      return new Response(JSON.stringify({ error: "Untuk saat ini viewer hanya mendukung link TikTok HTTPS." }), { status: 400, headers });
    }
    const endpoint = new URL("https://www.tiktok.com/oembed");
    endpoint.searchParams.set("url", parsed.toString());
    const response = await fetch(endpoint.toString(), {
      headers: { "Accept": "application/json", "User-Agent": "Mozilla/5.0 (compatible; HelloMajestyContentViewer/1.0)" },
      signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) return new Response(JSON.stringify({
      ok: false, status: "UNAVAILABLE",
      message: "TikTok belum memberikan metadata untuk link ini. Video tetap bisa dibuka melalui TikTok."
    }), { headers });
    const data = await response.json();
    const html = String(data?.html || "");
    const id = html.match(/\/video\/(\d+)/)?.[1] || String(data?.thumbnail_url || "").match(/\/([0-9]{15,})\//)?.[1] || null;
    return new Response(JSON.stringify({
      ok: Boolean(id), status: id ? "VIEWER_READY" : "METADATA_ONLY",
      video_id: id, embed_url: id ? "https://www.tiktok.com/player/v1/" + id : null,
      title: data?.title || null, author_name: data?.author_name || null,
      thumbnail_url: data?.thumbnail_url || null,
      message: id ? "Preview viewer tersedia. Ini belum berarti video sudah dianalisis AI." :
        "Metadata tersedia, tetapi ID video untuk viewer belum dapat dipastikan."
    }), { headers });
  } catch (_error) {
    return new Response(JSON.stringify({
      ok: false, status: "UNAVAILABLE",
      message: "Pemeriksaan viewer TikTok gagal atau dibatasi. Gunakan tautan TikTok untuk membuka video."
    }), { headers });
  }
});