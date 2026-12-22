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
    /player\/v1\/(\d{15,})/i
  ];
  for (const pattern of patterns) {
    const match = s.match(pattern);
    if (match?.[1]) return match[1];
  }
  return null;
}

function json(data: unknown, headers: HeadersInit, status = 200) {
  return new Response(JSON.stringify(data), { status, headers });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const headers = { ...cors, "Content-Type": "application/json" };
  try {
    if (req.method !== "POST") return json({ error: "Method not allowed" }, headers, 405);
    if (!req.headers.get("Authorization")) return json({ error: "Unauthorized" }, headers, 401);

    const body = await req.json();
    const raw = String(body?.url || "").trim();
    if (!raw || raw.length > 2048) return json({ error: "Link TikTok tidak valid." }, headers, 400);

    let parsed: URL;
    try { parsed = new URL(raw); } catch {
      return json({ error: "Format URL tidak valid." }, headers, 400);
    }
    const allowedHost = (host: string) => host === "tiktok.com" || host.endsWith(".tiktok.com");
    if (parsed.protocol !== "https:" || !allowedHost(parsed.hostname.toLowerCase())) {
      return json({ error: "Untuk saat ini viewer hanya mendukung link TikTok HTTPS." }, headers, 400);
    }

    // Important: a full TikTok video URL already contains the video ID.
    // Do not make successful viewer resolution depend on TikTok oEmbed availability.
    const directId = extractVideoId(parsed.toString());
    if (directId) {
      return json({
        ok: true,
        status: "VIEWER_READY",
        video_id: directId,
        embed_url: "https://www.tiktok.com/player/v1/" + directId,
        title: null,
        author_name: null,
        thumbnail_url: null,
        resolved_url: parsed.toString(),
        message: "ID video dikenali langsung dari URL. Preview belum berarti video sudah dianalisis AI."
      }, headers);
    }

    // For short links, try following TikTok's redirect first.
    let resolvedUrl = parsed.toString();
    try {
      const redirectResponse = await fetch(resolvedUrl, {
        method: "GET",
        redirect: "follow",
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; HelloMajestyContentViewer/1.0)",
          "Range": "bytes=0-1023"
        },
        signal: AbortSignal.timeout(10000)
      });
      const finalUrl = new URL(redirectResponse.url || resolvedUrl);
      if (allowedHost(finalUrl.hostname.toLowerCase())) resolvedUrl = finalUrl.toString();
      await redirectResponse.body?.cancel();
    } catch (_e) {}

    const redirectedId = extractVideoId(resolvedUrl);
    if (redirectedId) {
      return json({
        ok: true,
        status: "VIEWER_READY",
        video_id: redirectedId,
        embed_url: "https://www.tiktok.com/player/v1/" + redirectedId,
        resolved_url: resolvedUrl,
        message: "ID video ditemukan dari redirect link TikTok."
      }, headers);
    }

    const endpoint = new URL("https://www.tiktok.com/oembed");
    endpoint.searchParams.set("url", resolvedUrl);
    const response = await fetch(endpoint.toString(), {
      headers: {
        "Accept": "application/json",
        "User-Agent": "Mozilla/5.0 (compatible; HelloMajestyContentViewer/1.0)"
      },
      signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) {
      return json({
        ok: false,
        status: "UNAVAILABLE",
        message: "TikTok belum memberikan metadata atau redirect ID untuk link pendek ini. Video tetap bisa dibuka melalui TikTok."
      }, headers);
    }
    const data = await response.json();
    const id = extractVideoId(data?.html) || extractVideoId(data?.thumbnail_url);
    return json({
      ok: Boolean(id),
      status: id ? "VIEWER_READY" : "METADATA_ONLY",
      video_id: id,
      embed_url: id ? "https://www.tiktok.com/player/v1/" + id : null,
      title: data?.title || null,
      author_name: data?.author_name || null,
      thumbnail_url: data?.thumbnail_url || null,
      resolved_url: resolvedUrl,
      message: id
        ? "Preview viewer tersedia. Ini belum berarti video sudah dianalisis AI."
        : "Metadata tersedia, tetapi ID video untuk viewer belum dapat dipastikan."
    }, headers);
  } catch (_error) {
    return json({
      ok: false,
      status: "UNAVAILABLE",
      message: "Pemeriksaan viewer TikTok gagal atau dibatasi. Gunakan tautan TikTok untuk membuka video."
    }, headers);
  }
});