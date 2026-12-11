(function(){
 const fmt=n=>Number(n||0).toLocaleString('id-ID');
 const escF=v=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
 const base=window.renderContentPerformance;
 if(typeof base!=='function'||base.__funnelWrapped)return;
 const wrapped=async function(){
  await base.apply(this,arguments);
  const root=document.getElementById('cpBody');if(!root)return;
  const box=document.createElement('section');box.id='cpFunnel';box.style.cssText='margin-top:18px;padding:14px;border:1px solid #dbe3ee;border-radius:16px;background:#fff';
  box.innerHTML='<h3 style="margin:0 0 6px">📊 CONTENT PERFORMANCE FUNNEL</h3><div class="small">Melacak perjalanan lead per Content Creator berdasarkan ID lead yang sama.</div><div class="small" id="cpfStatus" style="margin:10px 0">⏳ Menghitung funnel...</div><div id="cpfRows"></div><div class="small" style="margin-top:12px;color:#64748b">Leads dihitung dari Lead yang sudah didaftarkan CS ke Lead Tracker. Closing operasional dihitung dari event SALES_CLOSING. Omzet dan laba belum ditampilkan karena memerlukan akses laporan transaksi khusus Management.</div>';
  root.appendChild(box);
  try{
   const now=new Date();const p={start:new Date(now.getFullYear(),now.getMonth(),1),end:new Date(now.getFullYear(),now.getMonth(),now.getDate()+1)};
   // Management boleh melihat gabungan area; staf wajib dibatasi pada organisasi aktifnya.
   const activeRoles=typeof getActiveRoles==='function'?getActiveRoles():[];
   let managementCheck=false;
   try{const mgmtQ=await sb.rpc('is_management');if(mgmtQ.error)throw mgmtQ.error;managementCheck=mgmtQ.data===true;}
   catch(e){console.warn('[HM] Funnel management scope check:',e);}
   // Samakan pengenalan role dengan dashboard utama: role DIVISI/Management
   // dapat tersimpan di profile atau assignment aktif, bukan hanya getActiveRoles().
   const normalizeRole=r=>String(r||'').trim().toUpperCase().replace(/[_-]+/g,' ').replace(/\s+/g,' ');
   const assignedRoles=Array.isArray(window.hmRoleAssignments)?window.hmRoleAssignments.filter(x=>x&&x.active!==false).map(x=>x.role):[];
   const roleLabels=[...activeRoles,...(Array.isArray(window.hmRoles)?window.hmRoles:[]),...assignedRoles,profile?.role]
    .map(normalizeRole).filter(Boolean);
   const privilegedLabels=['MANAGEMENT','DIVISI','BUSINESS LEADER','BUSINESS LEADER HELLO MAJESTY'];
   const isManagement=!!profile?.is_management||managementCheck||roleLabels.some(r=>privilegedLabels.includes(r));
   let creatorQ=sb.from('team_role_directory').select('name').eq('active',true).eq('role','CONTENT CREATOR');
   if(!isManagement){
    const viewerId=profile?.user_id||profile?.id;
    if(!viewerId)throw new Error('Identitas akun belum siap untuk menentukan area laporan.');
    const viewerScopeQ=await sb.from('team_role_directory').select('organization_id').eq('user_id',viewerId).eq('active',true);
    if(viewerScopeQ.error)throw viewerScopeQ.error;
    const orgIds=[...new Set((viewerScopeQ.data||[]).map(x=>x.organization_id).filter(Boolean))];
    if(!orgIds.length)throw new Error('Area akun belum terpetakan.');
    creatorQ=creatorQ.in('organization_id',orgIds);
   }
   creatorQ=await creatorQ;
   if(creatorQ.error)throw creatorQ.error;
   const creatorNames=new Set((creatorQ.data||[]).map(x=>String(x.name||'').trim().toLocaleLowerCase('id')).filter(Boolean));
   const [leadQ,chatQ]=await Promise.all([
    sb.from('leads').select('id,lead_id,content_creator,created_at,need_type,cs_claimed_by,claimed_at,sales_handover_at,sales_handover_by,sales_claimed_at,sales_claimed_by,service_claimed_at,service_claimed_by,status_lead,sales_result,hasil').gte('created_at',p.start.toISOString()).lt('created_at',p.end.toISOString()).is('archived_at',null),
    sb.rpc('get_content_creator_whatsapp_funnel',{p_start:p.start.toISOString(),p_end:p.end.toISOString()})
   ]);
   if(leadQ.error)throw leadQ.error;if(chatQ.error)throw chatQ.error;
   const leads=(leadQ.data||[]).filter(x=>creatorNames.has(String(x.content_creator||'').trim().toLocaleLowerCase('id')));
   const chats=chatQ.data||[];
   const ids=leads.map(x=>x.lead_id).filter(Boolean);
   const monthStart=p.start.getFullYear()+'-'+String(p.start.getMonth()+1).padStart(2,'0')+'-01';
   const [evQ,msgQ,adjQ]=await Promise.all([
    ids.length?sb.from('lead_events').select('lead_id,event_type,event_at').in('lead_id',ids):Promise.resolve({data:[],error:null}),
    ids.length?sb.from('whatsapp_messages').select('lead_id,direction,created_at').eq('direction','INBOUND').in('lead_id',ids):Promise.resolve({data:[],error:null}),
    sb.rpc('get_content_funnel_manual_adjustments',{p_month_start:monthStart})
   ]);
   if(evQ.error)throw evQ.error;if(msgQ.error)throw msgQ.error;if(adjQ.error)throw adjQ.error;
   const groups={};
   leads.forEach(l=>{const name=String(l.content_creator||'').trim()||'Belum teratribusi';const k=name.toLocaleLowerCase('id');if(!groups[k])groups[k]={name,waMasuk:0,leadIds:new Set(),wa:new Set(),claim:new Set(),handover:new Set(),salesClaim:new Set(),closing:new Set()};groups[k].leadIds.add(l.lead_id);if(l.cs_claimed_by||l.claimed_at)groups[k].claim.add(l.lead_id);if((l.sales_claimed_at&&new Date(l.sales_claimed_at)>=p.start&&new Date(l.sales_claimed_at)<p.end&&l.sales_claimed_by&&l.cs_claimed_by)||(String(l.need_type||'').toUpperCase()==='SERVICE'&&l.service_claimed_at&&new Date(l.service_claimed_at)>=p.start&&new Date(l.service_claimed_at)<p.end&&l.service_claimed_by&&l.cs_claimed_by))groups[k].handover.add(l.lead_id);if(l.sales_claimed_at||l.sales_claimed_by)groups[k].salesClaim.add(l.lead_id);});
   chats.forEach(c=>{const name=String(c.content_creator||'').trim();const k=name.toLocaleLowerCase('id');if(!creatorNames.has(k))return;if(!groups[k])groups[k]={name,waMasuk:0,leadIds:new Set(),wa:new Set(),claim:new Set(),handover:new Set(),salesClaim:new Set(),closing:new Set()};groups[k].waMasuk=Number(c.wa_masuk||0);groups[k].closingCountFromRpc=Number(c.closing||0);});
   const owner={};Object.entries(groups).forEach(([k,g])=>g.leadIds.forEach(id=>owner[id]=k));
   (msgQ.data||[]).forEach(m=>{const g=groups[owner[m.lead_id]];if(g)g.wa.add(m.lead_id);});
   (evQ.data||[]).forEach(e=>{const g=groups[owner[e.lead_id]];if(!g)return;const t=String(e.event_type||'').toUpperCase();if(t==='SALES_CLOSING')g.closing.add(e.lead_id);});
    // Penyesuaian historis Claim CS tidak menambah KPI Leads karena bukan Lead terdaftar.
   (adjQ.data||[]).filter(a=>creatorNames.has(String(a.employee_name||'').trim().toLocaleLowerCase('id'))).forEach(a=>{
    const n=Math.max(0,Number(a.amount)||0);if(!n)return;
    const name=String(a.employee_name||'').trim();if(!name)return;
    const k=name.toLocaleLowerCase('id');
    if(!groups[k])groups[k]={name,waMasuk:0,leadIds:new Set(),wa:new Set(),claim:new Set(),handover:new Set(),salesClaim:new Set(),closing:new Set()};
    const g=groups[k];
    if(a.metric==='wa_masuk')g.waMasuk+=n;
    for(let i=1;i<=n;i++){
     const syntheticId='HIST:'+k+':'+i;
      if(a.metric==='claim_cs')g.claim.add(syntheticId);
    }
   });
   const rows=Object.values(groups).filter(g=>Number(g.waMasuk||0)>0||g.leadIds.size>0||g.claim.size>0||g.handover.size>0||g.salesClaim.size>0||g.closing.size>0||Number(g.closingCountFromRpc||0)>0).sort((a,b)=>b.leadIds.size-a.leadIds.size);
   const th=['Content Creator','WA Masuk','Leads','CS Claim','Handover','Sales Claim','Closing'];
   const table='<div style="overflow:auto"><table style="width:100%;border-collapse:collapse;font-size:12px;min-width:690px"><thead><tr>'+th.map(x=>'<th style="padding:9px 7px;text-align:left;border-bottom:1px solid #dbe3ee">'+x+'</th>').join('')+'</tr></thead><tbody>'+rows.map(g=>'<tr><td style="padding:9px 7px;border-bottom:1px solid #edf1f6;font-weight:700">'+escF(g.name)+'</td><td style="padding:9px 7px;border-bottom:1px solid #edf1f6;font-weight:700">'+fmt(g.waMasuk)+'</td><td style="padding:9px 7px;border-bottom:1px solid #edf1f6">'+fmt(g.leadIds.size)+'</td><td style="padding:9px 7px;border-bottom:1px solid #edf1f6">'+fmt(g.claim.size)+'</td><td style="padding:9px 7px;border-bottom:1px solid #edf1f6">'+fmt(g.handover.size)+'</td><td style="padding:9px 7px;border-bottom:1px solid #edf1f6">'+fmt(g.salesClaim.size)+'</td><td style="padding:9px 7px;border-bottom:1px solid #edf1f6">'+fmt(Math.max(g.closing.size,Number(g.closingCountFromRpc||0)))+'</td></tr>').join('')+'</tbody></table></div>';
   document.getElementById('cpfRows').innerHTML=table;
   document.getElementById('cpfStatus').textContent=fmt(chats.length)+' WA Masuk · '+fmt(leads.length)+' Leads terdaftar dalam periode. WA Masuk dihitung dari percakapan inbound berdasarkan Content Creator pemilik akun WhatsApp; Leads dihitung terpisah dari Lead Tracker.';

  }catch(e){const s=document.getElementById('cpfStatus');if(s)s.innerHTML='<span style="color:#b91c1c">Funnel gagal dimuat: '+escF(e?.message||e)+'</span>';}
 };
 wrapped.__funnelWrapped=true;window.renderContentPerformance=wrapped;
})();