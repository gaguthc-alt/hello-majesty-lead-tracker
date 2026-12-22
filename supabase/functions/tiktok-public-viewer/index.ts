import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

function extractVideoId(value: unknown): string | null {
  const s = String(value ?? "");
  const patterns = [
    /\/video\/(\d{15,})/i,
    /video_id[=:/"\\s]+(\d{15,})/i,
    /data-video-id=["'](\d{15,})["']/i,
    /player\/v1\/(\d{15,})/i,
    /\/([0-9]{15,})(?:[/?#&"']|$)/
  ];
  for (const pattern of patterns) {
    const match = s.match(pattern);
    if (match?.[1]) return match[1];
  }
  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const headers = { ...cors, "Content-Type": "application/json" };
  try {
    if (req.method !== "POST") {
      return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers });
    }
    if (!req.headers.get("Authorization")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers });
    }
    const body = await req.json();
    const raw = String(body?.url || "").trim();
    if (!raw || raw.length > 2048) {
      return new Response(JSON.stringify({ error: "Link TikTok tidak valid." }), { status: 400, headers });
    }
    let parsed: URL;
    try { parsed = new URL(raw); } catch {
      return new Response(JSON.stringify({ error: "Format URL tidak valid." }), { status: 400, headers });
    }
    const allowedHost = (host: string) => host === "tiktok.com" || host.endsWith(".tiktok.com");
    if (parsed.protocol !== "https:" || !allowedHost(parsed.hostname.toLowerCase())) {
      return new Response(JSON.stringify({ error: "Untuk saat ini viewer hanya mendukung link TikTok HTTPS." }), { status: 400, headers });
    }

    // Resolve short links such as vt.tiktok.com before asking oEmbed.
    let resolvedUrl = parsed.toString();
    try {
      const redirectResponse = await fetch(resolvedUrl, {
        method: "GET",
        redirect: "follow",
        headers: { "User-Agent": "Mozilla/5.0 (compatible; HelloMajestyContentViewer/1.0)", "Range": "bytes=0-1023" },
        signal: AbortSignal.timeout(10000)
      });
      const finalUrl = new URL(redirectResponse.url || resolvedUrl);
      if (allowedHost(finalUrl.hostname.toLowerCase())) resolvedUrl = finalUrl.toString();
      await redirectResponse.body?.cancel();
    } catch (_e) {
      // oEmbed may still resolve the original short URL.
    }

    const endpoint = new URL("https://www.tiktok.com/oembed");
    endpoint.searchParams.set("url", resolvedUrl);
    const response = await fetch(endpoint.toString(), {
      headers: { "Accept": "application/json", "User-Agent": "Mozilla/5.0 (compatible; HelloMajestyContentViewer/1.0)" },
      signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) {
      return new Response(JSON.stringify({
        ok: false, status: "UNAVAILABLE",
        message: "TikTok belum memberikan metadata untuk link ini. Video tetap bisa dibuka melalui TikTok."
      }), { status: 200, headers });
    }
    const data = await response.json();
    const html = String(data?.html || "");
    const id = extractVideoId(resolvedUrl) ||
      extractVideoId(data?.author_url) ||
      extractVideoId(html) ||
      extractVideoId(data?.thumbnail_url);
    return new Response(JSON.stringify({
      ok: Boolean(id),
      status: id ? "VIEWER_READY" : "METADATA_ONLY",
      video_id: id,
      embed_url: id ? "https://www.tiktok.com/player/v1/" + id : null,
      title: data?.title || null,
      author_name: data?.author_name || null,
      thumbnail_url: data?.thumbnail_url || null,
      resolved_url: resolvedUrl,
      message: id ? "Preview viewer tersedia. Ini belum berarti video sudah dianalisis AI." :
        "Metadata tersedia, tetapi TikTok tidak memberikan ID video yang dapat dipakai untuk viewer."
    }), { headers });
  } catch (_error) {
    return new Response(JSON.stringify({
      ok: false, status: "UNAVAILABLE",
      message: "Pemeriksaan viewer TikTok gagal atau dibatasi. Gunakan tautan TikTok untuk membuka video."
    }), { status: 200, headers });
  }
});