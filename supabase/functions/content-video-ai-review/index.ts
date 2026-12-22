import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const auth = req.headers.get("Authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "");
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const openaiKey = Deno.env.get("OPENAI_API_KEY")!;
  if (!token || !serviceKey || !anonKey || !openaiKey) {
    return json({ error: "Konfigurasi autentikasi atau API belum lengkap." }, 503);
  }

  const userResp = await fetch(supabaseUrl + "/auth/v1/user", {
    headers: { apikey: anonKey, Authorization: "Bearer " + token }
  });
  if (!userResp.ok) return json({ error: "Sesi login tidak valid. Silakan login ulang." }, 401);
  const user = await userResp.json();

  let contentId = "";
  let objectPath = "";
  let openAiFileId = "";
  try {
    const body = await req.json();
    contentId = String(body?.content_id || "");
    const requestedPath = String(body?.object_path || "");
    const filename = String(body?.filename || "content-video.mp4");
    if (!/^[0-9a-f-]{36}$/i.test(contentId)) return json({ error: "ID konten tidak valid." }, 400);
    if (!requestedPath.startsWith(user.id + "/" + contentId + "/") || requestedPath.includes("..")) {
      return json({ error: "Lokasi file tidak sesuai dengan akun yang login." }, 403);
    }

    const postResp = await fetch(supabaseUrl + "/rest/v1/content_posts?content_id=eq." + contentId + "&select=content_id", {
      headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey }
    });
    objectPath = requestedPath;
    const posts = await postResp.json();
    if (!postResp.ok || !Array.isArray(posts) || !posts.length) return json({ error: "Laporan konten tidak ditemukan." }, 404);

    await fetch(supabaseUrl + "/rest/v1/content_ai_reviews?on_conflict=content_id", {
      method: "POST",
      headers: {
        apikey: serviceKey, Authorization: "Bearer " + serviceKey,
        "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal"
      },
      body: JSON.stringify({ content_id: contentId, status: "PROCESSING", analyzed_by: user.id, video_filename: filename, updated_at: new Date().toISOString() })
    });

    const mediaResp = await fetch(supabaseUrl + "/storage/v1/object/content-ai-videos/" + objectPath.split("/").map(encodeURIComponent).join("/"), {
      headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey }
    });
    if (!mediaResp.ok) throw new Error("File video tidak dapat dibaca dari penyimpanan.");
    const mediaBlob = await mediaResp.blob();
    if (mediaBlob.size > 100 * 1024 * 1024) throw new Error("Ukuran video melebihi batas 100 MB.");

    const form = new FormData();
    form.append("purpose", "user_data");
    form.append("file", mediaBlob, filename);
    const uploadResp = await fetch("https://api.openai.com/v1/files", {
      method: "POST", headers: { Authorization: "Bearer " + openaiKey }, body: form
    });
    const uploaded = await uploadResp.json();
    if (!uploadResp.ok) throw new Error(uploaded?.error?.message || "Upload video ke OpenAI gagal.");
    openAiFileId = uploaded.id;

    const rubric = `Kamu adalah evaluator kualitas konten video untuk HELLO MAJESTY — Built on Trust.
Analisis isi video dan audionya secara langsung. Jangan menilai dari judul atau asumsi. Jika aspek tidak terlihat/terdengar, tandai "tidak_dapat_dinilai" dan jangan mengarang.
Berikan JSON valid saja dengan struktur:
{
 "score": integer 0-100,
 "grade": "A"|"B"|"C"|"D"|"E",
 "breakdown": {
  "hook_3_detik": {"score":0-100,"evidence":"..."},
  "pesan_produk": {"score":0-100,"evidence":"..."},
  "visual": {"score":0-100,"evidence":"..."},
  "audio": {"score":0-100,"evidence":"..."},
  "kreativitas": {"score":0-100,"evidence":"..."},
  "branding_hello_majesty": {"score":0-100,"evidence":"..."},
  "cta_whatsapp": {"score":0-100,"evidence":"..."}
 },
 "strengths":["..."],
 "improvements":["..."],
 "summary":"..."
}
Bobot: hook 20%, pesan produk 20%, visual 15%, audio 10%, kreativitas 10%, branding 10%, CTA WhatsApp 15%.
Grade: A 90-100; B 80-89; C 70-79; D 60-69; E di bawah 60.
Nilai harus mencerminkan bukti yang benar-benar ditemukan. Jangan menghukum CTA jika tujuan konten bukan penjualan langsung; jelaskan keterbatasan. Periksa apakah klaim produk jelas dan tidak menyesatkan. Beri saran praktis dan spesifik. AI hanya memberi rekomendasi; QC manusia menentukan keputusan akhir.`;

    const responseResp = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { Authorization: "Bearer " + openaiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-6.3-astra",
        tools: [{ type: "video_read", execution: "server" }],
        input: [{
          role: "user",
          content: [
            { type: "input_video_reference", execution: "server", file_id: openAiFileId },
            { type: "input_text", text: rubric }
          ]
        }],
        store: false
      })
    });
    const result = await responseResp.json();
    if (!responseResp.ok) throw new Error(result?.error?.message || "Analisis video AI gagal.");
    const outputText = result?.output_text || (result?.output || []).flatMap((x: any) => x?.content || []).map((x: any) => x?.text || "").filter(Boolean).join("\n");
    const match = outputText.match(/\{[\s\S]*\}/);
    if (!match) throw new Error("AI belum mengembalikan format penilaian terstruktur.");
    const parsed = JSON.parse(match[0]);
    const score = Math.max(0, Math.min(100, Math.round(Number(parsed.score))));
    const grade = score >= 90 ? "A" : score >= 80 ? "B" : score >= 70 ? "C" : score >= 60 ? "D" : "E";
    const record = {
      content_id: contentId, status: "COMPLETED", score, grade,
      breakdown: parsed.breakdown || {}, strengths: (parsed.strengths || []).join("\n"),
      improvements: (parsed.improvements || []).join("\n"),
      summary: String(parsed.summary || ""), model: "gpt-6.3-astra",
      video_filename: filename, analyzed_by: user.id,
      raw_result: parsed, updated_at: new Date().toISOString()
    };
    const saveResp = await fetch(supabaseUrl + "/rest/v1/content_ai_reviews?on_conflict=content_id", {
      method: "POST",
      headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify(record)
    });
    if (!saveResp.ok) throw new Error("Hasil AI dibuat, tetapi gagal disimpan ke database.");
    return json({ ok: true, review: record });
  } catch (e) {
    if (contentId) {
      await fetch(supabaseUrl + "/rest/v1/content_ai_reviews?on_conflict=content_id", {
        method: "POST",
        headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ content_id: contentId, status: "FAILED", summary: String((e as Error)?.message || e), updated_at: new Date().toISOString() })
      });
    }
    return json({ error: String((e as Error)?.message || e) }, 500);
  } finally {
    if (openAiFileId) {
      await fetch("https://api.openai.com/v1/files/" + openAiFileId, {
        method: "DELETE", headers: { Authorization: "Bearer " + openaiKey }
      }).catch(() => {});
    }
    if (objectPath) {
      await fetch(supabaseUrl + "/storage/v1/object/content-ai-videos", {
        method: "DELETE",
        headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey, "Content-Type": "application/json" },
        body: JSON.stringify({ prefixes: [objectPath] })
      }).catch(() => {});
    }
  }
});