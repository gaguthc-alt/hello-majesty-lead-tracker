(function(){
function cpFmt(n){return Number(n||0).toLocaleString('id-ID')}
function cpEsc(v){return typeof esc==='function'?esc(v):String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]))}
function cpPeriod(mode){
 const now=new Date(),y=now.getFullYear(),m=now.getMonth();
 if(mode==='today')return {start:new Date(y,m,now.getDate()),end:new Date(y,m,now.getDate()+1),label:'HARI INI'};
 if(mode==='last_month')return {start:new Date(y,m-1,1),end:new Date(y,m,1),label:'BULAN KEMARIN'};
 return {start:new Date(y,m,1),end:new Date(y,m,now.getDate()+1),label:'BULAN INI'};
}
window.renderContentPerformance=async function(){
 const node=document.getElementById('contentPerformance');
 if(!node)throw new Error('Panel Pencapaian Content Creator tidak ditemukan.');
 node.innerHTML='<h3 style="margin-top:0">🎬 PENCAPAIAN CONTENT CREATOR</h3><div class="small" style="margin-bottom:12px">Jumlah seluruh lead setiap Content Creator dari semua sumber, digabung dalam satu ringkasan.</div><div class="row" style="margin-bottom:12px;flex-wrap:wrap"><button class="secondary" type="button" data-cp-mode="today">Hari Ini</button><button class="secondary" type="button" data-cp-mode="month">Bulan Ini</button><button class="secondary" type="button" data-cp-mode="last_month">Bulan Kemarin</button></div><div id="cpBody"><div class="small">⏳ Memuat...</div></div>';
 const load=async mode=>{
  const body=document.getElementById('cpBody');if(!body)return;
  body.innerHTML='<div class="small">⏳ Memuat pencapaian...</div>';
  try{
   const p=cpPeriod(mode);window.hmContentPerformancePeriod={start:p.start.toISOString(),end:p.end.toISOString(),label:p.label};
   const q=await sb.from('leads').select('lead_id,content_creator,source_platform,source_campaign,source_confidence,created_at').gte('created_at',p.start.toISOString()).lt('created_at',p.end.toISOString()).is('archived_at',null);
   if(q.error)throw q.error;
   const rows=q.data||[];
   const monthStart=p.start.getFullYear()+'-'+String(p.start.getMonth()+1).padStart(2,'0')+'-01';
   // Management/Divisi berhak melihat gabungan seluruh area.
   // Staf biasa tetap wajib memiliki pemetaan organisasi aktif dan hanya
   // melihat Content Creator pada area organisasinya sendiri.
   const activeRoles=typeof getActiveRoles==='function'?getActiveRoles():[];
   // Gunakan helper otorisasi server sebagai sumber kebenaran; label role di client
   // dapat berbeda (mis. BUSINESS LEADER / DIVISI) dan tidak boleh memicu salah-scope.
   let managementCheck=false;
   try{
    const mgmtQ=await sb.rpc('is_management');
    if(mgmtQ.error)throw mgmtQ.error;
    managementCheck=mgmtQ.data===true;
   }catch(e){console.warn('[HM] Management scope check:',e);}
   const roleLabels=activeRoles.map(r=>String(r||'').trim().toUpperCase());
   const isManagement=!!profile?.is_management||managementCheck||
    roleLabels.some(r=>['MANAGEMENT','DIVISI','BUSINESS LEADER','BUSINESS LEADER HELLO MAJESTY'].includes(r));
   let teamQ=sb.from('team_role_directory')
    .select('name,organization_id,scope_type,scope_value')
    .eq('active',true).eq('role','CONTENT CREATOR');
   if(!isManagement){
    const viewerId=profile?.user_id||profile?.id;
    if(!viewerId)throw new Error('Identitas akun belum siap untuk menentukan area laporan.');
    const viewerScopeQ=await sb.from('team_role_directory')
     .select('organization_id,scope_type,scope_value')
     .eq('user_id',viewerId).eq('active',true);
    if(viewerScopeQ.error)throw viewerScopeQ.error;
    const viewerOrgIds=[...new Set((viewerScopeQ.data||[]).map(x=>x.organization_id).filter(Boolean))];
    if(!viewerOrgIds.length)throw new Error('Area akun belum terpetakan. Hubungi Management agar laporan tidak menampilkan data lintas area.');
    teamQ=teamQ.in('organization_id',viewerOrgIds);
   }
   teamQ=await teamQ;
   if(teamQ.error)throw teamQ.error;
   const creatorRows=teamQ.data||[];
   // Keep creator identities exact. Similar display labels are not aliases;
   // never merge Aca, Aca Buzz, and Creator Buzz attribution histories.
   const activeCreators=[...new Set(creatorRows.map(x=>String(x.name||'').trim()).filter(Boolean))];
   const creatorNames=new Set(activeCreators.map(n=>n.toLocaleLowerCase('id')));
   const scopedRows=rows.filter(r=>creatorNames.has(String(r.content_creator||'').trim().toLocaleLowerCase('id')));
   const groups={};
   scopedRows.forEach(r=>{
    // Preserve historical/manual creator attribution even when the lead
    // does not carry the newer TRACKED_LINK confidence marker.
    const tracked=String(r.source_confidence||'').toUpperCase()==='TRACKED_LINK';
    const creator=String(r.content_creator||'').trim()||'—';
    const platform=String(r.source_platform||'').trim().toUpperCase()||(tracked?'LINK CONTENT CREATOR':(creator==='—'?'WHATSAPP':'WHATSAPP'));
    const campaign=String(r.source_campaign||'').trim()||(tracked?'Tanpa kampanye':(creator==='—'?'Tidak diketahui':'Atribusi tersimpan'));
    const key=[creator,platform,campaign].join('|');
    if(!groups[key])groups[key]={creator,platform,campaign,leads:0};
    groups[key].leads++;
   });
   activeCreators.forEach(name=>{
    if(!Object.values(groups).some(x=>x.creator.toLocaleLowerCase('id')===name.toLocaleLowerCase('id'))){
     const key=[name,'—','—'].join('|');
     groups[key]={creator:name,platform:'—',campaign:'—',leads:0};
    }
   });
   const list=Object.values(groups).sort((a,b)=>b.leads-a.leads||a.creator.localeCompare(b.creator,'id'));
   const creatorCards=Object.values(list.reduce((acc,x)=>{
    if(!x.creator||x.creator==='—')return acc;
    const key=x.creator.trim().toLocaleLowerCase('id');
    if(!acc[key])acc[key]={creator:x.creator.trim(),leads:0};
    acc[key].leads+=Number(x.leads||0);
    return acc;
   },{})).sort((a,b)=>b.leads-a.leads||a.creator.localeCompare(b.creator,'id'));
   creatorCards.sort((a,b)=>b.leads-a.leads||a.creator.localeCompare(b.creator,'id'));
   const creatorCount=new Set(list.map(x=>String(x.creator||'').trim().toLocaleLowerCase('id')).filter(x=>x&&x!=='—')).size;
   const total=scopedRows.length;
   const trackedCount=scopedRows.filter(r=>String(r.source_confidence||'').toUpperCase()==='TRACKED_LINK').length;
   const unattributedCount=0;
   const creatorTotals={};
   list.forEach(x=>{if(x.creator&&x.creator!=='—')creatorTotals[x.creator]=(creatorTotals[x.creator]||0)+Number(x.leads||0);});
   const periodEnd=new Date(p.end.getTime()-86400000);
   const dateFmt=d=>d.toLocaleDateString('id-ID',{day:'2-digit',month:'long',year:'numeric'});
   const reportMessage=[
    '🎬 *LAPORAN PENCAPAIAN CONTENT CREATOR*',
    '*HELLO MAJESTY — Built on Trust*',
    '',
    '*Periode:* '+p.label+' ('+dateFmt(p.start)+' – '+dateFmt(periodEnd)+')',
    '*Total lead:* '+cpFmt(total),
    '*Content Creator aktif/tercatat:* '+cpFmt(creatorCount),
    '*Lead dari link terlacak:* '+cpFmt(trackedCount),
    '*Lead WhatsApp / belum teratribusi:* '+cpFmt(unattributedCount),
    '',
    '*PERFORMA TIM CONTENT*',
    ...Object.entries(creatorTotals).sort((a,b)=>b[1]-a[1]).map(([name,count],i)=>(i+1)+'. '+name+' — *'+cpFmt(count)+' lead*'),
    '',
    '*Rincian sumber & kampanye*',
    ...list.filter(x=>x.creator!=='—').map(x=>'• '+x.creator+': '+x.platform+' / '+x.campaign+' — '+cpFmt(x.leads)+' lead'),
    '',
    'Laporan ini dibuat dari data Lead Tracker berdasarkan tanggal lead dibuat.',
    '— HELLO MAJESTY'
   ].join('\n');
   body.innerHTML='<div class="stats"><div class="stat"><div class="small">Total Lead</div><div class="num">'+cpFmt(total)+'</div></div><div class="stat"><div class="small">Content Creator</div><div class="num">'+cpFmt(creatorCount)+'</div></div><div class="stat"><div class="small">Lead dari Link Terlacak</div><div class="num">'+cpFmt(trackedCount)+'</div></div><div class="stat"><div class="small">Lead WhatsApp / Belum Teratribusi</div><div class="num">'+cpFmt(unattributedCount)+'</div></div></div><div class="small" style="margin:12px 0">Periode: <b>'+p.label+'</b> · dihitung dari lead yang dibuat pada periode tersebut.</div>'+
   (creatorCards.length?creatorCards.map(x=>'<div class="lead" style="margin-top:10px"><div class="row" style="justify-content:space-between;align-items:center;gap:8px"><b style="font-size:16px">🎬 '+cpEsc(x.creator)+'</b><span class="badge">'+cpFmt(x.leads)+' lead</span></div></div>').join(''):'<div class="small">Belum ada lead pada periode ini.</div>')+
   (isManagement?'<div style="margin-top:16px"><button id="cpShareWa" type="button" style="width:100%;background:#128c7e;color:#fff;border:0;border-radius:12px;padding:13px 16px;font-weight:700">🟢 Kirim Laporan ke WhatsApp (Management)</button><div class="small" style="margin-top:6px">WhatsApp akan terbuka dengan laporan siap dikirim. Pilih grup atau kontak Management.</div></div>':'');
   const shareButton=document.getElementById('cpShareWa');
   if(shareButton)shareButton.onclick=async()=>{
    try{
     shareButton.disabled=true;shareButton.textContent='⏳ Menyiapkan funnel...';
     const todayP=cpPeriod('today'),monthP=cpPeriod('month');
     const [todayQ,monthQ]=await Promise.all([
      sb.rpc('get_content_creator_whatsapp_funnel',{p_start:todayP.start.toISOString(),p_end:todayP.end.toISOString()}),
      sb.rpc('get_content_creator_whatsapp_funnel',{p_start:monthP.start.toISOString(),p_end:monthP.end.toISOString()})
     ]);
     if(todayQ.error)throw todayQ.error;if(monthQ.error)throw monthQ.error;
     const fmt=cpFmt,dateFmt=d=>d.toLocaleDateString('id-ID',{day:'2-digit',month:'long',year:'numeric'});
     const summarize=data=>{
      const rows=Array.isArray(data)?data:[];
      const keys=['wa_masuk','leads','cs_claim','cs_handover','sales_claim','closing'];
      const totals={};keys.forEach(k=>totals[k]=rows.reduce((s,r)=>s+Number(r[k]||0),0));
      return {rows,totals};
     };
     const section=(heading,p,data,mode)=>{
      const d=summarize(data),t=d.totals;
      const label=mode==='today'?dateFmt(p.start):dateFmt(p.start)+' – '+dateFmt(new Date(p.end.getTime()-86400000));
      const pct=(n,den)=>den?((n/den)*100).toFixed(1).replace('.',',')+'%':'—';
      const active=d.rows.filter(r=>['wa_masuk','leads','cs_claim','cs_handover','sales_claim','closing'].some(k=>Number(r[k]||0)>0))
       .sort((a,b)=>Number(b.leads||0)-Number(a.leads||0)||Number(b.wa_masuk||0)-Number(a.wa_masuk||0)||String(a.content_creator||'').localeCompare(String(b.content_creator||''),'id'));
      const lines=[
       '*'+heading+'*',
       '📅 '+label,'',
       '*HASIL TIM*',
       '📩 WA Masuk: *'+fmt(t.wa_masuk)+'*',
       '👥 Leads: *'+fmt(t.leads)+'*',
       '🤝 Diproses CS: *'+fmt(t.cs_claim)+'*',
       '📤 Diserahkan ke Sales: *'+fmt(t.cs_handover)+'*',
       '🧑‍💼 Diterima Sales: *'+fmt(t.sales_claim)+'*',
       '💰 Berhasil Closing: *'+fmt(t.closing)+'*','',
       '*KINERJA CONTENT CREATOR*'
      ];
      active.forEach((r,i)=>{
       lines.push((i+1)+'. *'+(r.content_creator||'—')+'*');
       lines.push('   WA *'+fmt(r.wa_masuk)+'*  →  Leads *'+fmt(r.leads)+'*');
       lines.push('   CS *'+fmt(r.cs_claim)+'*  →  Handover *'+fmt(r.cs_handover)+'*');
       lines.push('   Sales *'+fmt(r.sales_claim)+'*  →  Closing *'+fmt(r.closing)+'*','');
      });
      if(!active.length)lines.push('Belum ada aktivitas pada periode ini.','');
      lines.push('*KONVERSI TIM*',
       'WA menjadi Leads: *'+pct(t.leads,t.wa_masuk)+'*',
       'Leads diserahkan ke Sales: *'+pct(t.cs_handover,t.leads)+'*',
       'Handover diterima Sales: *'+pct(t.sales_claim,t.cs_handover)+'*',
       'Sales menjadi Closing: *'+pct(t.closing,t.sales_claim)+'*',
       '',
       '_Hanya creator dengan aktivitas yang ditampilkan. Creator tanpa aktivitas tetap tercatat dengan nilai 0 pada menu aplikasi._');
      return lines.join('\\n');
     };
     const combined=[
      '🎬 *LAPORAN FUNNEL CONTENT CREATOR*',
      '*HELLO MAJESTY — Built on Trust*','',
      section('📅 PERFORMA HARI INI',todayP,todayQ.data,'today'),'',
      section('📊 PERFORMA BULAN INI (BERJALAN)',monthP,monthQ.data,'month'),'',
      'Catatan: WA Masuk dihitung dari percakapan inbound unik. Leads dihitung dari lead unik yang dibuat pada periode. CS Claim, Handover, Claim Sales, dan Closing dihitung dari lead unik yang memiliki event tahap tersebut pada periode yang sama. Atribusi mengikuti Content Creator sumber awal.',
      '— HELLO MAJESTY'
     ].join('\n');
     window.location.href='https://wa.me/?text='+encodeURIComponent(combined);
    }catch(err){alert('Gagal menyiapkan laporan funnel: '+(err?.message||err));shareButton.disabled=false;shareButton.textContent='🟢 Kirim Laporan ke WhatsApp (Management)';}
   };
  }catch(e){body.innerHTML='<div style="color:#b42318">Gagal memuat pencapaian: '+cpEsc(e?.message||e)+'</div>'}
 };
 node.querySelectorAll('[data-cp-mode]').forEach(b=>b.onclick=()=>load(b.getAttribute('data-cp-mode')||'month'));
 await load('month');
};
})();