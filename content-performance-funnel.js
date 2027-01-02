(function(){
 const fmt=n=>Number(n||0).toLocaleString('id-ID');
 const pct=(n,d)=>d?((n/d)*100).toFixed(1).replace('.',',')+'%':'—';
 const escF=v=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
 const base=window.renderContentPerformance;
 if(typeof base!=='function'||base.__funnelWrapped)return;
 const wrapped=async function(){
  await base.apply(this,arguments);
  const root=document.getElementById('cpBody');if(!root)return;
  document.getElementById('cpFunnel')?.remove();
  const box=document.createElement('section');box.id='cpFunnel';
  box.style.cssText='margin-top:18px;padding:14px;border:1px solid #dbe3ee;border-radius:16px;background:#fff';
  box.innerHTML='<h3 style="margin:0 0 6px">📊 CONTENT PERFORMANCE FUNNEL</h3><div class="small">Setiap tahap dihitung berdasarkan Lead ID unik dan atribusi Content Creator sumber awal.</div><div class="small" id="cpfStatus" style="margin:10px 0">⏳ Menghitung funnel...</div><div id="cpfSummary"></div><div id="cpfRows"></div><div class="small" style="margin-top:12px;color:#64748b">WA Masuk = percakapan WhatsApp inbound unik. Leads = Lead Tracker unik yang dibuat pada periode. Tahap CS, Handover, Sales, dan Closing = Lead unik dengan event tahap terkait pada periode tersebut. Satu Lead hanya dihitung satu kali per tahap.</div>';
  root.appendChild(box);
  try{
   const period=window.hmContentPerformancePeriod;
   if(!period?.start||!period?.end)throw new Error('Periode laporan belum tersedia. Muat ulang menu.');
   const q=await sb.rpc('get_content_creator_whatsapp_funnel',{p_start:period.start,p_end:period.end});
   if(q.error)throw q.error;
   const rows=Array.isArray(q.data)?q.data:[];
   const keys=['wa_masuk','leads','cs_claim','cs_handover','sales_claim','closing'];
   const totals={};keys.forEach(k=>totals[k]=rows.reduce((s,r)=>s+Number(r[k]||0),0));
   const cards=[
    ['WA Masuk',totals.wa_masuk],['Claim CS',totals.cs_claim],['Leads',totals.leads],
    ['Handover CS',totals.cs_handover],['Claim Sales',totals.sales_claim],['Closing',totals.closing]
   ];
   document.getElementById('cpfSummary').innerHTML='<div class="stats">'+cards.map(([label,n])=>'<div class="stat"><div class="small">'+label+'</div><div class="num">'+fmt(n)+'</div></div>').join('')+'</div>'+
    '<div class="small" style="margin:10px 0"><b>Konversi Tim:</b> WA → Claim CS '+pct(totals.cs_claim,totals.wa_masuk)+' · Claim CS → Leads '+pct(totals.leads,totals.cs_claim)+' · Leads → Handover '+pct(totals.cs_handover,totals.leads)+' · Handover → Claim Sales '+pct(totals.sales_claim,totals.cs_handover)+' · Claim Sales → Closing '+pct(totals.closing,totals.sales_claim)+'</div>';
   const th=['Content Creator','WA Masuk','Claim CS','Leads','Handover CS','Claim Sales','Closing'];
   const table='<div style="overflow:auto"><table style="width:100%;border-collapse:collapse;font-size:12px;min-width:700px"><thead><tr>'+th.map(x=>'<th style="padding:9px 7px;text-align:left;border-bottom:1px solid #dbe3ee">'+x+'</th>').join('')+'</tr></thead><tbody>'+
    rows.sort((a,b)=>Number(b.leads||0)-Number(a.leads||0)||String(a.content_creator||'').localeCompare(String(b.content_creator||''),'id')).map(r=>'<tr>'+[
     '<td style="padding:9px 7px;border-bottom:1px solid #edf1f6;font-weight:700">'+escF(r.content_creator)+'</td>',
     ...['wa_masuk','cs_claim','leads','cs_handover','sales_claim','closing'].map(k=>'<td style="padding:9px 7px;border-bottom:1px solid #edf1f6">'+fmt(r[k])+'</td>')
    ].join('')+'</tr>').join('')+'</tbody></table></div>';
   document.getElementById('cpfRows').innerHTML=table;
   const anomalies=[];if(totals.cs_claim>totals.wa_masuk)anomalies.push('Claim CS melebihi WA Masuk');if(totals.leads>totals.cs_claim)anomalies.push('Leads melebihi Claim CS');if(totals.cs_handover>totals.leads)anomalies.push('Handover melebihi Leads');if(totals.sales_claim>totals.cs_handover)anomalies.push('Claim Sales melebihi Handover');if(totals.closing>totals.sales_claim)anomalies.push('Closing melebihi Claim Sales');document.getElementById('cpfStatus').innerHTML='Periode '+escF(period.label)+' · '+fmt(rows.length)+' Content Creator dalam cakupan area akun.'+(anomalies.length?' <span style="color:#b91c1c;font-weight:700">⚠ Audit: '+escF(anomalies.join('; '))+'. Periksa atribusi/event Lead ID.</span>':' <span style="color:#15803d;font-weight:700">✓ Urutan funnel valid.</span>');
  }catch(e){const s=document.getElementById('cpfStatus');if(s)s.innerHTML='<span style="color:#b91c1c">Funnel gagal dimuat: '+escF(e?.message||e)+'</span>';}
 };
 wrapped.__funnelWrapped=true;window.renderContentPerformance=wrapped;
})();