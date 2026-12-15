import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const allowedOrigins = new Set(["https://hello-majesty-lead-tracker.pages.dev","https://app.hello-majesty.com"]);
let requestCors: Record<string,string> = {};
function corsFor(req: Request) {
  const origin = req.headers.get("Origin") || "";
  return {
    "Access-Control-Allow-Origin": allowedOrigins.has(origin) ? origin : "https://hello-majesty-lead-tracker.pages.dev",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...requestCors, "Content-Type": "application/json; charset=utf-8" },
  });
}

function classifySendFailure(providerData: Record<string, any>) {
  const raw = JSON.stringify(providerData || {}).toLowerCase();
  const code = String(providerData?.error?.code || providerData?.code || providerData?.error_code || "").toLowerCase();
  const windowExpired = code.includes("windowclosed") || code.includes("window_closed") ||
    code.includes("outside_window") || (code.includes("24") && code.includes("window")) ||
    raw.includes("24-hour window") || raw.includes("24 hour window") ||
    raw.includes("windowclosed") || raw.includes("customer service window") ||
    raw.includes("outside the 24");
  if (windowExpired) return {
    code: "WHATSAPP_24H_WINDOW_EXPIRED",
    error: "Pesan tidak dapat dikirim karena batas waktu layanan WhatsApp 24 jam telah berakhir.",
    guidance: "Gunakan template WhatsApp yang telah disetujui untuk menghubungi pelanggan kembali. Setelah pelanggan membalas, percakapan dapat dilanjutkan seperti biasa.",
    action: "USE_APPROVED_TEMPLATE",
  };
  return {
    code: String(providerData?.error?.code || providerData?.code || "PROVIDER_SEND_REJECTED"),
    error: String(providerData?.error?.message || providerData?.message || "Pesan ditolak oleh penyedia WhatsApp."),
    guidance: "Periksa koneksi dan konfigurasi nomor. Jika masalah berlanjut, hubungi Management.",
    action: "CHECK_PROVIDER_ERROR",
  };
}

function normalizePhone(value: unknown): string {
  let phone = typeof value === "string" ? value.replace(/\D/g, "") : "";
  if (phone.startsWith("0")) phone = "62" + phone.slice(1);
  return phone;
}

Deno.serve(async (req: Request) => {
  requestCors = corsFor(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: requestCors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const sambunganKey = Deno.env.get("SAMBUNGAN_API_KEY");
  const apiCoIdKey = Deno.env.get("API_CO_ID_API_KEY");

  if (!supabaseUrl || !serviceKey) return json({ error: "Server belum terkonfigurasi." }, 503);

  const authorization = req.headers.get("Authorization") || "";
  const token = authorization.toLowerCase().startsWith("bearer ")
    ? authorization.slice(7).trim()
    : "";
  if (!token) return json({ error: "Sesi login tidak ditemukan. Silakan login ulang." }, 401);

  // Validate the caller's JWT with Supabase Auth before using service-role access.
  const userResponse = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${token}` },
  });
  if (!userResponse.ok) return json({ error: "Sesi login tidak valid atau sudah berakhir." }, 401);
  const user = await userResponse.json();
  if (!user?.id) return json({ error: "Pengguna tidak terverifikasi." }, 401);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Format permintaan tidak valid." }, 400);
  }

  const conversationId = String(body.conversation_id || "").trim();
  const action = String(body.action || "send_text").trim().toLowerCase();
  const message = String(body.message || "").trim();
  const template = body.template && typeof body.template === "object" ? body.template as Record<string, any> : null;
  if (!conversationId) return json({ error: "Percakapan belum dipilih." }, 400);
  if (action === "send_text" && message.length > 1000) return json({ error: "Pesan maksimal 1.000 karakter." }, 400);
  if (!["send_text", "list_templates", "send_template"].includes(action)) return json({ error: "Aksi tidak dikenal." }, 400);
  if (action === "send_template" && (!template || !String(template.name || "").trim() || !String(template.language?.code || "").trim())) {
    return json({ error: "Pilih template WhatsApp yang disetujui terlebih dahulu." }, 400);
  }

  const restHeaders = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    "Content-Type": "application/json",
  };
  const rest = (path: string, init: RequestInit = {}) =>
    fetch(`${supabaseUrl}/rest/v1${path}`, {
      ...init,
      headers: { ...restHeaders, ...(init.headers || {}) },
    });

  const conversationResponse = await rest(
    `/chat_conversations?select=id,lead_id,last_inbound_at,claimed_by,sales_claimed_by,whatsapp_account_id,whatsapp_account_name,whatsapp_business_phone&id=eq.${encodeURIComponent(conversationId)}`,
  );
  if (!conversationResponse.ok) return json({ error: "Tidak dapat memeriksa percakapan." }, 503);
  const conversations = await conversationResponse.json();
  const conversation = Array.isArray(conversations) ? conversations[0] : null;
  if (!conversation) return json({ error: "Percakapan tidak ditemukan." }, 404);

  // Customer phone numbers are stored separately and never returned to team clients.
  const privateContactResponse = await rest(
    `/chat_private_contacts?select=customer_phone&conversation_id=eq.${encodeURIComponent(conversationId)}&limit=1`,
  );
  if (!privateContactResponse.ok) return json({ error: "Tidak dapat membaca kontak pelanggan dari penyimpanan privat." }, 503);
  const privateContacts = await privateContactResponse.json();
  const privateContact = Array.isArray(privateContacts) ? privateContacts[0] : null;
  if (!privateContact?.customer_phone) return json({ error: "Nomor WhatsApp pelanggan belum tersedia dari integrasi." }, 409);


  // Resolve the provider from the registered WhatsApp account. Never infer it
  // from the UI label or fall back to another provider's primary number.
  const accountResponse = await rest(
    `/whatsapp_business_accounts?select=provider,provider_account_id,display_name,outlet_name,business_phone&provider_account_id=eq.${encodeURIComponent(String(conversation.whatsapp_account_id || ""))}&active=eq.true&limit=1`,
  );
  if (!accountResponse.ok) return json({ error: "Tidak dapat memeriksa provider nomor WhatsApp." }, 503);
  const accountRows = await accountResponse.json();
  const account = Array.isArray(accountRows) ? accountRows[0] : null;
  if (!account) return json({ error: "Akun WhatsApp percakapan tidak terdaftar atau tidak aktif." }, 409);
  const provider = String(account.provider || "").trim().toLowerCase();
  if (provider !== "sambungan" && provider !== "api.co.id") {
    return json({ error: "Provider WhatsApp percakapan tidak didukung.", provider }, 409);
  }
  if (provider === "sambungan" && !sambunganKey) {
    return json({ error: "API Sambungan belum dipasang di server (SAMBUNGAN_API_KEY)." }, 503);
  }
  if (provider === "api.co.id" && !apiCoIdKey) {
    return json({ error: "API key API.co.id belum dipasang di server (API_CO_ID_API_KEY)." }, 503);
  }

  // Management may reply to any visible Lead Chat without changing its CS/Sales ownership.
  // This authorization is checked server-side from the authenticated user's team profile.
  const profileResponse = await rest(
    `/team_profiles?select=is_management,role,name,active&user_id=eq.${encodeURIComponent(user.id)}`,
  );
  if (!profileResponse.ok) return json({ error: "Tidak dapat memverifikasi hak akses akun." }, 503);
  const profileRows = await profileResponse.json();
  const callerProfile = Array.isArray(profileRows) ? profileRows[0] : null;
  if (!callerProfile || callerProfile.active === false) return json({ error: "Profil tim tidak ditemukan atau tidak aktif." }, 403);
  // Canonical authorization source: all active role assignments are additive;
  // the profile's primary role/outlet is display compatibility only.
  const assignmentResponse = await rest(
    `/team_role_assignments?select=role,scope_type,scope_value,organization_id&user_id=eq.${encodeURIComponent(user.id)}&active=eq.true`,
  );
  if (!assignmentResponse.ok) return json({ error: "Tidak dapat memverifikasi penugasan role." }, 503);
  const assignmentRows = await assignmentResponse.json();
  const assignments = Array.isArray(assignmentRows) ? assignmentRows : [];
  const activeRoles = assignments.map((a: any) => String(a.role || "").trim().toUpperCase().replace(/[_-]+/g, " "));
  const isManagement = callerProfile.is_management === true
    || activeRoles.some((r: string) => ["MANAGEMENT", "BUSINESS LEADER", "DIVISI", "DEVELOPER", "DEVELOPER APLIKASI"].includes(r));
  // Resolve technician assignment independently from Sales/CS claim ownership.
  // A service PIC may reply even while another teammate remains the Sales PIC.
  let isAssignedTechnician = false;
  if (callerProfile.active !== false && conversation.lead_id && callerProfile.name) {
    const leadResponse = await rest(
      `/leads?select=id,need_type,service_pic,outlet&id=eq.${encodeURIComponent(String(conversation.lead_id))}&limit=1`,
    );
    if (!leadResponse.ok) return json({ error: "Tidak dapat memverifikasi penugasan SERVICE." }, 503);
    const leadRows = await leadResponse.json();
    const serviceLead = Array.isArray(leadRows) ? leadRows[0] : null;
    if (serviceLead
      && String(serviceLead.need_type || "").trim().toUpperCase() === "SERVICE"
      && String(serviceLead.service_pic || "").trim().toLowerCase() === String(callerProfile.name).trim().toLowerCase()) {
      const outletName = String(serviceLead.outlet || "").trim();
      const outletResponse = await rest(
        `/outlets?select=organization_id&active=eq.true&or=(name.eq.${encodeURIComponent(outletName)},internal_label.eq.${encodeURIComponent(outletName)})&limit=1`,
      );
      if (!outletResponse.ok) return json({ error: "Tidak dapat memverifikasi area outlet SERVICE." }, 503);
      const outletRows = await outletResponse.json();
      const serviceOrganizationId = Array.isArray(outletRows) ? outletRows[0]?.organization_id : null;
      isAssignedTechnician = !!serviceOrganizationId && assignments.some((a: any) => {
        const role = String(a.role || "").trim().toUpperCase().replace(/[_-]+/g, " ");
        return ["TEKNISI", "TECHNICIAN"].includes(role)
          && String(a.scope_type || "").trim().toUpperCase() === "AREA"
          && String(a.organization_id || "") === String(serviceOrganizationId);
      });
    }
  }
  // Management remains read/write only where already permitted. For service leads,
  // the assigned technician takes the TECHNICIAN sender identity so service work
  // cannot be mistaken for a Sales closing. Purchase leads retain normal Sales/CS identity.
  let senderType = isManagement ? "MANAGEMENT"
    : isAssignedTechnician ? "TECHNICIAN"
    : conversation.sales_claimed_by === user.id ? "SALES"
    : conversation.claimed_by === user.id && !conversation.sales_claimed_by ? "CS" : null;
  if (!senderType) return json({ error: "Chat ini bukan tanggung jawab Anda." }, 403);

  if (action === "list_templates") {
    try {
      const base = provider === "api.co.id"
        ? "https://chat.api.co.id/api/v1/public/templates"
        : "https://api.sambungan.com/api/v1/public/templates";
      const url = new URL(base);
      url.searchParams.set("status", "APPROVED");
      url.searchParams.set("limit", "100");
      if (conversation.whatsapp_account_id) url.searchParams.set("whatsapp_phone_number_id", String(conversation.whatsapp_account_id));
      const response = await fetch(url, { headers: { Authorization: `Bearer ${provider === "api.co.id" ? apiCoIdKey : sambunganKey}`, Accept: "application/json" } });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || payload?.success === false) {
        console.error("WHATSAPP_TEMPLATE_LIST_FAILED", JSON.stringify({ provider, status: response.status, payload }));
        return json({ error: "Daftar template approved belum dapat dimuat dari provider." }, 502);
      }
      const templates = Array.isArray(payload.data) ? payload.data.filter((item: any) => String(item.status || "").toUpperCase() === "APPROVED") : [];
      return json({ success: true, provider, templates });
    } catch (error) {
      console.error("WHATSAPP_TEMPLATE_LIST_ERROR", String(error));
      return json({ error: "Tidak dapat memuat template WhatsApp." }, 502);
    }
  }

  // WhatsApp Window Manager: no polling or scheduled jobs. Use the last inbound
  // timestamp already stored by the provider webhooks; API.co.id also exposes a
  // live window-status endpoint. The provider remains the final send-time authority.
  const phone = normalizePhone(privateContact.customer_phone);
  if (!phone || phone.length < 8) return json({ error: "Nomor WhatsApp pelanggan tidak valid." }, 400);

  const lastInboundAt = conversation.last_inbound_at ? Date.parse(String(conversation.last_inbound_at)) : NaN;
  const safetyMs = 2 * 60 * 1000; // small buffer for webhook delivery/clock skew
  const locallyActive = Number.isFinite(lastInboundAt) &&
    (Date.now() + safetyMs) < (lastInboundAt + 24 * 60 * 60 * 1000);

  if (action !== "send_template" && provider === "api.co.id") {
    // API.co.id documents this endpoint as the live source for the customer window.
    // Fail closed if the status cannot be verified: never attempt free-form blindly.
    try {
      const statusResponse = await fetch(
        `https://chat.api.co.id/api/v1/public/customers/${encodeURIComponent(phone)}/window-status`,
        { method: "GET", headers: { Authorization: `Bearer ${apiCoIdKey}`, Accept: "application/json" } },
      );
      const statusPayload = await statusResponse.json().catch(() => ({}));
      if (!statusResponse.ok || statusPayload?.success === false) {
        console.error("API_CO_ID_WINDOW_STATUS_FAILED", JSON.stringify({
          status: statusResponse.status, conversation_id: conversationId,
          response: statusPayload
        }));
        return json({
          success: false,
          code: "WHATSAPP_WINDOW_STATUS_UNAVAILABLE",
          error: "Status jendela WhatsApp belum dapat diverifikasi dari API.co.id. Pesan belum dikirim.",
          guidance: "Muat ulang percakapan atau coba beberapa saat lagi. Jangan mengirim ulang sebelum status jelas.",
          action: "RETRY_WINDOW_CHECK",
        }, 503);
      }
      const windowData = statusPayload?.data?.whatsapp || statusPayload?.data || {};
      const providerActive = windowData?.is_window_active === true ||
        windowData?.can_send_freeform === true ||
        String(windowData?.status || "").toLowerCase() === "active";
      if (!providerActive) {
        return json({
          success: false,
          code: "WHATSAPP_24H_WINDOW_EXPIRED",
          error: "Jendela layanan WhatsApp 24 jam sudah berakhir atau belum pernah dibuka.",
          guidance: "Gunakan template WhatsApp yang sudah disetujui Meta. Pesan bebas belum dikirim.",
          action: "USE_APPROVED_TEMPLATE",
          window_expires_at: windowData?.window_expires_at || windowData?.windowExpiresAt || null,
          last_inbound_at: windowData?.last_inbound_message_at || windowData?.lastInboundAt || conversation.last_inbound_at || null,
        }, 409);
      }
    } catch (error) {
      console.error("API_CO_ID_WINDOW_STATUS_ERROR", String(error));
      return json({
        success: false,
        code: "WHATSAPP_WINDOW_STATUS_UNAVAILABLE",
        error: "Tidak dapat memeriksa jendela WhatsApp API.co.id. Pesan belum dikirim.",
        guidance: "Periksa koneksi provider lalu coba kembali.",
        action: "RETRY_WINDOW_CHECK",
      }, 503);
    }
  } else if (action !== "send_template" && !locallyActive) {
    return json({
      success: false,
      code: "WHATSAPP_24H_WINDOW_EXPIRED",
      error: "Jendela layanan WhatsApp 24 jam sudah berakhir atau belum pernah dibuka.",
      guidance: "Gunakan template WhatsApp yang sudah disetujui Meta. Pesan bebas belum dikirim.",
      action: "USE_APPROVED_TEMPLATE",
      last_inbound_at: conversation.last_inbound_at || null,
      window_expires_at: Number.isFinite(lastInboundAt)
        ? new Date(lastInboundAt + 24 * 60 * 60 * 1000).toISOString()
        : null,
    }, 409);
  }

  // Resolve sender number with the matching provider only.
  let phoneNumberId: string | null = null;
  if (provider === "api.co.id") {
    phoneNumberId = String(account.provider_account_id || "").trim();
    if (!phoneNumberId) return json({ error: "ID nomor WhatsApp API.co.id belum terdaftar." }, 409);
  } else {
    try {
      const numbersResponse = await fetch("https://api.sambungan.com/api/v1/public/phone-numbers", {
        method: "GET",
        headers: { Authorization: `Bearer ${sambunganKey}`, Accept: "application/json" },
      });
      const numbersData = await numbersResponse.json().catch(() => ({}));
      if (!numbersResponse.ok || numbersData.success === false) {
        console.error("SAMBUNGAN_PHONE_NUMBERS_LOOKUP_FAILED", JSON.stringify({
          status: numbersResponse.status, response: numbersData
        }));
        return json({ error: "Tidak dapat membaca daftar nomor pengirim Sambungan. Coba lagi atau hubungi pengelola." }, 502);
      }
      const numbers = Array.isArray(numbersData.data) ? numbersData.data : [];
      const accountKey = String(conversation.whatsapp_account_id || "").trim();
      const businessPhone = normalizePhone(conversation.whatsapp_business_phone || account.business_phone || "");
      const matched = numbers.find((item: Record<string, unknown>) => {
        const ids = [item.whatsapp_phone_number_id, item.id, item.phone_number_id]
          .filter(Boolean).map((value) => String(value).trim());
        const display = normalizePhone(item.display_phone_number || "");
        return (accountKey && ids.includes(accountKey)) || (businessPhone && display === businessPhone);
      });
      if (matched) phoneNumberId = String(matched.whatsapp_phone_number_id || matched.id || matched.phone_number_id || "");
      if (!phoneNumberId) {
        console.error("SAMBUNGAN_PHONE_NUMBER_MAPPING_MISSING", JSON.stringify({
          conversation_id: conversationId,
          whatsapp_account_id: conversation.whatsapp_account_id || null,
          whatsapp_business_phone: conversation.whatsapp_business_phone || null
        }));
        return json({
          error: "Nomor WhatsApp pengirim untuk percakapan ini belum cocok dengan daftar nomor Sambungan. Pesan tidak dikirim agar tidak salah nomor.",
          code: "WHATSAPP_SENDER_MAPPING_MISSING"
        }, 409);
      }
    } catch (error) {
      console.error("SAMBUNGAN_PHONE_NUMBERS_LOOKUP_ERROR", String(error));
      return json({ error: "Gagal memeriksa nomor pengirim Sambungan." }, 502);
    }
  }

  let mediaUrls = Array.isArray(body.media_urls)
    ? [...new Set(body.media_urls.map((value) => String(value || "").trim()).filter(Boolean))].slice(0, 5)
    : [];
  const mediaItems = Array.isArray(body.media_items)
    ? body.media_items.slice(0, 5).map((item: any) => ({
        media_url: String(item?.media_url || "").trim(),
        message_type: String(item?.message_type || "").trim().toLowerCase(),
      }))
    : [];
  const stockId = String(body.stock_id || "").trim();
  // Server-side fallback prevents a lost WebView/sessionStorage handoff from sending text only.
  if (stockId && !mediaUrls.length) {
    const stockResponse = await rest(`/stock_units?select=id,photo_1,photo_2,photo_3,photo_4,photo_5&id=eq.${encodeURIComponent(stockId)}`);
    if (!stockResponse.ok) return json({ error: "Tidak dapat membaca foto stok." }, 503);
    const stockRows = await stockResponse.json();
    const stock = Array.isArray(stockRows) ? stockRows[0] : null;
    if (!stock) return json({ error: "Data stok tidak ditemukan." }, 404);
    mediaUrls = [stock.photo_1, stock.photo_2, stock.photo_3, stock.photo_4, stock.photo_5]
      .filter((value) => typeof value === "string" && value.startsWith("https://"))
      .slice(0, 5);
  }
  if (stockId && !mediaUrls.length) {
    return json({ error: "Stok ini belum memiliki foto yang dapat dikirim. Pesan tidak dikirim sebagai teks saja." }, 409);
  }
  const allowedPhotoPrefix = `${supabaseUrl}/storage/v1/object/public/stock-photos/`;
  if (mediaUrls.some((url) => !url.startsWith(allowedPhotoPrefix) || !url.startsWith("https://"))) {
    return json({ error: "Foto stok tidak valid atau bukan berasal dari penyimpanan foto Hello Majesty." }, 400);
  }
  const allowedChatMediaPrefix = `${supabaseUrl}/storage/v1/object/public/chat-media/${user.id}/${conversationId}/`;
  if (mediaItems.some((item: any) =>
    !["image", "video"].includes(item.message_type) ||
    !item.media_url.startsWith("https://") ||
    !item.media_url.startsWith(allowedChatMediaPrefix)
  )) {
    return json({ error: "Media chat tidak valid atau bukan unggahan akun dan percakapan ini." }, 400);
  }
  const outboundMedia = [
    ...mediaUrls.map((url) => ({ media_url: url, message_type: "image" })),
    ...mediaItems,
  ];
  if (outboundMedia.length > 5) {
    return json({ error: "Maksimal 5 media dalam satu pengiriman." }, 400);
  }
  if (action === "send_text" && !message && !outboundMedia.length) {
    return json({ error: "Tulis pesan atau lampirkan media terlebih dahulu." }, 400);
  }

  const sentItems: Array<{ id: string | null; status: string; media_url: string | null; message_type: string; message: string }> = [];
  const sendPayload = async (payload: Record<string, unknown>) => {
    const baseUrl = provider === "api.co.id"
      ? "https://chat.api.co.id/api/v1/public/messages/send"
      : "https://api.sambungan.com/api/v1/public/messages/send";
    const apiKey = provider === "api.co.id" ? apiCoIdKey : sambunganKey;
    const response = await fetch(baseUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({}));
    return { response, data };
  };

  if (action === "send_template") {
    let providerResponse: Response;
    let providerData: Record<string, any>;
    try {
      const sent = await sendPayload({
        phone_number: phone,
        whatsapp_phone_number_id: phoneNumberId,
        channel: "whatsapp",
        message_type: "template",
        template,
      });
      providerResponse = sent.response;
      providerData = sent.data;
    } catch {
      return json({ error: "Tidak dapat terhubung ke provider untuk mengirim template." }, 502);
    }
    if (!providerResponse.ok || providerData.success === false) {
      console.error("WHATSAPP_TEMPLATE_SEND_REJECTED", JSON.stringify({ provider, status: providerResponse.status, response: providerData, conversation_id: conversationId }));
      return json({
        success: false,
        code: String(providerData?.error?.code || providerData?.code || "WHATSAPP_TEMPLATE_SEND_REJECTED"),
        error: String(providerData?.error?.message || providerData?.message || "Template ditolak oleh provider."),
        guidance: "Pastikan template berstatus APPROVED dan variabelnya sesuai dengan template Meta.",
        action: "CHECK_TEMPLATE",
      }, providerResponse.status >= 500 ? 502 : 400);
    }
    const result = providerData.data || {};
    const templateLabel = "Template WhatsApp: " + String(template?.name || "approved");
    sentItems.push({
      id: result.message_id || result.id || null,
      status: String(result.status || "SENT").toUpperCase(),
      media_url: null,
      message_type: "template",
      message: String(body.template_preview || templateLabel).slice(0, 1000),
    });
  } else if (outboundMedia.length) {
    for (let i = 0; i < outboundMedia.length; i++) {
      const media = outboundMedia[i];
      const caption = i === 0 ? message : "";
      let providerResponse: Response;
      let providerData: Record<string, any>;
      try {
        const sent = await sendPayload({
          phone_number: phone,
          whatsapp_phone_number_id: phoneNumberId,
          channel: "whatsapp",
          message_type: media.message_type,
          media_url: media.media_url,
          ...(caption ? { caption } : {}),
        });
        providerResponse = sent.response;
        providerData = sent.data;
      } catch {
        if (!sentItems.length) return json({ error: "Tidak dapat terhubung ke provider saat mengirim media." }, 502);
        break;
      }
      if (!providerResponse.ok || providerData.success === false) {
        console.error("SAMBUNGAN_MEDIA_SEND_REJECTED", JSON.stringify({
          provider_status: providerResponse.status, provider_response: providerData,
          conversation_id: conversationId, media_index: i, media_type: media.message_type
        }));
        if (!sentItems.length) {
          const failure = classifySendFailure(providerData);
          return json({
            success: false, ...failure,
            provider: provider === "api.co.id" ? "API.co.id" : "Sambungan",
            provider_status: providerResponse.status,
            conversation_id: conversationId,
            timestamp: new Date().toISOString(),
          }, failure.code === "WHATSAPP_24H_WINDOW_EXPIRED" ? 409 : providerResponse.status >= 500 ? 502 : 400);
        }
        break;
      }
      const result = providerData.data || {};
      sentItems.push({
        id: result.message_id || result.id || null,
        status: String(result.status || "SENT").toUpperCase(),
        media_url: media.media_url,
        message_type: media.message_type,
        message: caption,
      });
    }
  } else {
    let providerResponse: Response;
    let providerData: Record<string, any>;
    try {
      const sent = await sendPayload({
        phone_number: phone,
        whatsapp_phone_number_id: phoneNumberId,
        channel: "whatsapp",
        message_type: "text",
        content: message,
      });
      providerResponse = sent.response;
      providerData = sent.data;
    } catch {
      return json({ error: "Tidak dapat terhubung ke Sambungan. Coba lagi beberapa saat." }, 502);
    }
    if (!providerResponse.ok || providerData.success === false) {
      console.error("SAMBUNGAN_SEND_REJECTED", JSON.stringify({
        provider_status: providerResponse.status, provider_response: providerData, conversation_id: conversationId
      }));
      const failure = classifySendFailure(providerData);
      return json({
        success: false, ...failure,
        provider: provider === "api.co.id" ? "API.co.id" : "Sambungan",
        provider_status: providerResponse.status,
        conversation_id: conversationId,
        timestamp: new Date().toISOString(),
      }, failure.code === "WHATSAPP_24H_WINDOW_EXPIRED" ? 409 : providerResponse.status >= 500 ? 502 : providerResponse.status);
    }
    const result = providerData.data || {};
    sentItems.push({
      id: result.message_id || result.id || null,
      status: String(result.status || "SENT").toUpperCase(),
      media_url: null,
      message_type: "text",
      message,
    });
  }

  const now = new Date().toISOString();
  let savedAll = true;
  for (const item of sentItems) {
    const saved = await rest("/chat_messages", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        conversation_id: conversationId,
        sender_type: senderType,
        sender_user_id: user.id,
        message: item.message,
        provider_message_id: item.id,
        direction: "OUTBOUND",
        message_type: item.message_type,
        delivery_status: item.status,
        media_url: item.media_url,
        metadata: { provider, channel: "whatsapp", sent_via: "hello_majesty_inbox", sender_role: senderType },
      }),
    });
    if (!saved.ok) savedAll = false;
  }
  const mediaSent = sentItems.filter((item) => ["image", "video"].includes(item.message_type)).length;
  const mediaTotal = outboundMedia.length;
  const partialWarning = mediaTotal > sentItems.length
    ? `Sebagian media terkirim (${mediaSent} dari ${mediaTotal}). Jangan kirim ulang media yang sudah terkirim; periksa riwayat chat.`
    : (!savedAll ? "Pesan diterima provider. Riwayat lokal sedang disinkronkan oleh webhook." : null);
  await rest(`/chat_conversations?id=eq.${encodeURIComponent(conversationId)}`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ updated_at: now }),
  });
  // Preserve CS first-response KPI; Sales replies close the current response SLA cycle.
  if (senderType === "CS") {
    await rest(`/chat_conversations?id=eq.${encodeURIComponent(conversationId)}&first_response_at=is.null`, {
      method: "PATCH", headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ first_response_at: now }),
    });
  } else if (senderType === "SALES") {
    await rest(`/chat_conversations?id=eq.${encodeURIComponent(conversationId)}&sales_claimed_by=eq.${encodeURIComponent(user.id)}`, {
      method: "PATCH", headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ sales_response_state: "RESPONDED", sales_sla_warning_at: null, sales_sla_overdue_at: null, sales_sla_released_at: null, updated_at: now }),
    });
  }

  return json({
    success: true,
    message_id: sentItems[0]?.id || null,
    status: sentItems[0]?.status || "SENT",
    media_sent: mediaSent,
    media_total: mediaTotal,
    warning: partialWarning,
    timestamp: now,
  }, savedAll ? 200 : 202);
});
