/* HELLO MAJESTY — Lead Quality workspace, rubric v3 */
(function(){
 'use strict';
 const KEY='hmLeadQualityWorkspaceV1';
 const $=id=>document.getElementById(id);
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const db=()=>window.sb;
 const roleSet=()=>{try{return new Set((typeof getActiveRoles==='function'?getActiveRoles():[]).map(x=>String(x).toUpperCase()))}catch(_){return new Set()}};
 const canSee=()=>{const p=window.profile||{};const r=roleSet();return !!p.is_management||r.has('MANAGEMENT')||r.has('FASILITATOR')||r.has('CS')||r.has('CUSTOMER SERVICE')};
 const isManagement=()=>{const p=window.profile||{};const r=roleSet();return !!p.is_management||r.has('MANAGEMENT')};
 function addMenu(){
  const host=$('roleHome'); if(!host||!canSee()||$('hmLeadQualityMenu'))return;
  const card=document.createElement('section');card.id='hmLeadQualityMenu';card.className='role-home-menu';card.style.cssText='margin:12px 0;padding:14px;border:1px solid #d0d5dd;border-radius:16px;background:#fff;color:#17202a';
  card.innerHTML='<div class="role-home-menu-title">⭐ Kualitas Lead CS</div><div class="small" style="margin-bottom:10px">Penilaian percakapan sampai waktu handover ke Sales · Rubrik v3</div><button type="button" id="hmOpenLeadQuality" style="width:100%;text-align:left">📋 Riwayat Lead & Papan Peringkat</button>';
  host.appendChild(card);
  $('hmOpenLeadQuality').addEventListener('click',openPanel);
 }
 function panel(html){
  const modal=$('modal'),title=$('mt'),body=$('mb');
  if(!modal||!title||!body)throw new Error('Panel aplikasi belum tersedia.');
  title.textContent='⭐ Kualitas Lead CS';body.innerHTML=html;modal.classList.remove('hidden');
 }
 function moneyNum(n){return Number(n||0).toLocaleString('id-ID')}
 async function openPanel(){
  const d=db();if(!d)return alert('Koneksi database belum siap.');
  panel('<div id="hmLqStatus" class="small">Memuat riwayat penilaian…</div><div id="hmLqStats"></div><div id="hmLqBoard"></div><div id="hmLqRows"></div>');
  try{await loadPanel()}catch(e){const s=$('hmLqStatus');if(s)s.textContent='Gagal memuat: '+(e.message||e)}
 }
 async function loadPanel(){
  const d=db(),mg=isManagement(),p=window.profile||{},roles=roleSet();
  const q=await d.from('lead_quality_scores').select('lead_uuid,lead_id,cs_name,total_score,grade,subscores,good_work,gaps,questions_not_explored,coaching_recommendation,confidence,scope_note,scored_at').gte('scored_at','2026-12-01T00:00:00+08:00').lt('scored_at','2027-01-01T00:00:00+08:00').order('scored_at',{ascending:false}).limit(1000);
  if(q.error)throw q.error;
  const rows=q.data||[];
  const status=$('hmLqStatus');if(status)status.textContent='Rubrik v3 · '+rows.length+' penilaian tersimpan · periode Desember 2026';
  const stats=$('hmLqStats');if(stats)stats.innerHTML='<div class="stats"><div class="stat"><div class="small">Lead dinilai</div><div class="num">'+rows.length+'</div></div><div class="stat"><div class="small">Rata-rata skor</div><div class="num">'+(rows.length?(rows.reduce((a,x)=>a+Number(x.total_score||0),0)/rows.length).toFixed(1):'—')+'</div></div></div>';
  const board=$('hmLqBoard');
  if(board){
   if(mg){
    const sums={};rows.forEach(x=>{const k=x.cs_name||'Tidak diketahui';if(!sums[k])sums[k]={name:k,count:0,points:0};sums[k].count++;sums[k].points+=Number(x.total_score||0)});
    const rank=Object.values(sums).sort((a,b)=>b.points-a.points||b.count-a.count);
    board.innerHTML='<h3>🏆 Papan Peringkat CS · Total Akumulasi Poin</h3><div class="small">Peringkat memakai jumlah seluruh skor, bukan nilai rata-rata.</div>'+(rank.length?rank.map((x,i)=>'<div class="lead"><b>#'+(i+1)+' '+esc(x.name)+'</b><div class="row" style="justify-content:space-between"><span>'+x.count+' lead dinilai</span><b>'+moneyNum(x.points)+' poin</b></div></div>').join(''):'<div class="small">Belum ada skor.</div>');
   }else board.innerHTML='';
  }
  let visible=rows;
  if(!mg&&!roles.has('FASILITATOR')){
   const my=String(p.name||'').trim().toLowerCase();visible=rows.filter(x=>String(x.cs_name||'').trim().toLowerCase()===my);
  }
  const host=$('hmLqRows');
  if(host)host.innerHTML='<h3>Riwayat Penilaian</h3>'+(visible.length?visible.map(x=>'<details class="lead"><summary><b>'+esc(x.lead_id||'-')+'</b> · '+esc(x.cs_name||'-')+' · <b>'+Number(x.total_score||0)+'/100 ('+esc(x.grade||'-')+')</b><div class="small">'+new Date(x.scored_at).toLocaleString('id-ID')+' · Keyakinan '+esc(x.confidence||'-')+'</div></summary><div class="small" style="margin-top:10px"><b>Subskor</b><pre style="white-space:pre-wrap">'+esc(JSON.stringify(x.subscores||{},null,2))+'</pre><b>Yang sudah baik</b><pre style="white-space:pre-wrap">'+esc(JSON.stringify(x.good_work||[],null,2))+'</pre><b>Yang perlu diperbaiki</b><pre style="white-space:pre-wrap">'+esc(JSON.stringify(x.gaps||[],null,2))+'</pre><b>Pertanyaan yang belum digali</b><pre style="white-space:pre-wrap">'+esc(JSON.stringify(x.questions_not_explored||[],null,2))+'</pre><b>Rekomendasi coaching</b><pre style="white-space:pre-wrap">'+esc(JSON.stringify(x.coaching_recommendation||[],null,2))+'</pre></div></details>').join(''):'<div class="small">Belum ada penilaian yang dapat ditampilkan untuk akun ini.</div>');
  if(mg){
   const actions=document.createElement('div');actions.className='box';actions.innerHTML='<b>Proses Penilaian Batch</b><p class="small">Menilai maksimal 5 lead per proses. Tidak menimpa skor yang sudah ada. Hanya Management.</p><button id="hmLqBatch" class="success" type="button">▶ Jalankan Batch Penilaian</button><div id="hmLqBatchStatus" class="small" style="margin-top:8px"></div>';
   host?.prepend(actions);
   $('hmLqBatch').addEventListener('click',runBatch);
  }
 }
 async function runBatch(){
  const b=$('hmLqBatch'),s=$('hmLqBatchStatus');if(b)b.disabled=true;if(s)s.textContent='Memproses maksimal 5 lead…';
  try{
   const d=db();const r=await d.functions.invoke('hello-majesty-lead-quality-batch',{body:{}});
   if(r.error){let detail=r.error.message||String(r.error);try{if(r.error.context)detail=(await r.error.context.text())||detail}catch(_){}throw new Error(detail)}
   const data=r.data||{};if(s)s.textContent='Batch selesai. '+JSON.stringify(data);
   await loadPanel();
  }catch(e){if(s)s.textContent='Batch gagal: '+(e.message||e)}
  finally{if(b)b.disabled=false}
 }
 function boot(){
  addMenu();
  const host=$('roleHome');if(host)new MutationObserver(addMenu).observe(host,{childList:true,subtree:false});
  setTimeout(addMenu,1500);
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);else boot();
 window.hmOpenLeadQualityWorkspace=openPanel;
})();