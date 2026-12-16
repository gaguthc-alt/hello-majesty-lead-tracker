/* HELLO MAJESTY — Lead Quality workspace, rubric v3 */
(function(){
 'use strict';
 const $=id=>document.getElementById(id);
 const db=()=>window.sb;
 const roleSet=()=>{try{return new Set((typeof getActiveRoles==='function'?getActiveRoles():[]).map(x=>String(x).toUpperCase()))}catch(_){return new Set()}};
 const isManagement=()=>{const p=window.profile||{};const r=roleSet();return !!p.is_management||r.has('MANAGEMENT')};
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
  const status=$('hmLqStatus');if(status)status.textContent='Rubrik v6 · '+rows.length+' penilaian tersimpan · periode Desember 2026';
  const stats=$('hmLqStats');if(stats)stats.innerHTML='<div class="stats"><div class="stat"><div class="small">Lead dinilai</div><div class="num">'+rows.length+'</div></div><div class="stat"><div class="small">Rata-rata skor</div><div class="num">'+(rows.length?(rows.reduce((a,x)=>a+Number(x.total_score||0),0)/rows.length).toFixed(1):'—')+'</div></div></div>';
  const board=$('hmLqBoard');
  if(board){
   if(mg){
    const sums={};rows.forEach(x=>{const k=x.cs_name||'Tidak diketahui';if(!sums[k])sums[k]={name:k,count:0,points:0};sums[k].count++;sums[k].points+=Number(x.total_score||0)});
    const rank=Object.values(sums).sort((a,b)=>b.points-a.points||b.count-a.count);
    board.innerHTML='<h3>🏆 Papan Peringkat CS · Total Akumulasi Poin</h3><div class="small">Peringkat memakai jumlah seluruh skor, bukan nilai rata-rata.</div>'+(rank.length?rank.map((x,i)=>'<div class="lead"><b>#'+(i+1)+' '+String(x.name).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))+'</b><div class="row" style="justify-content:space-between"><span>'+x.count+' lead dinilai</span><b>'+moneyNum(x.points)+' poin</b></div></div>').join(''):'<div class="small">Belum ada skor.</div>');
   }else board.innerHTML='';
  }
  let visible=rows;
  if(!mg&&!roles.has('FASILITATOR')){
   const my=String(p.name||'').trim().toLowerCase();visible=rows.filter(x=>String(x.cs_name||'').trim().toLowerCase()===my);
  }
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const host=$('hmLqRows');
  if(host)host.innerHTML='<h3>Riwayat Penilaian</h3>'+(visible.length?visible.map(x=>'<details class="lead"><summary><b>'+esc(x.lead_id||'-')+'</b> · '+esc(x.cs_name||'-')+' · <b>'+Number(x.total_score||0)+'/100 ('+esc(x.grade||'-')+')</b><div class="small">'+new Date(x.scored_at).toLocaleString('id-ID')+' · Keyakinan '+esc(x.confidence||'-')+'</div></summary><div class="small" style="margin-top:10px"><b>Subskor</b><pre style="white-space:pre-wrap">'+esc(JSON.stringify(x.subscores||{},null,2))+'</pre><b>Yang sudah baik</b><pre style="white-space:pre-wrap">'+esc(JSON.stringify(x.good_work||[],null,2))+'</pre><b>Yang perlu diperbaiki</b><pre style="white-space:pre-wrap">'+esc(JSON.stringify(x.gaps||[],null,2))+'</pre><b>Pertanyaan yang belum digali</b><pre style="white-space:pre-wrap">'+esc(JSON.stringify(x.questions_not_explored||[],null,2))+'</pre><b>Rekomendasi coaching</b><pre style="white-space:pre-wrap">'+esc(JSON.stringify(x.coaching_recommendation||[],null,2))+'</pre></div>'+(mg?'<button type="button" class="hmLqRescore" data-lead-id="'+esc(x.lead_id||'')+'" style="margin-top:8px">↻ Evaluasi ulang dengan Rubrik v6</button>':'')+'</details>').join(''):'<div class="small">Belum ada penilaian yang dapat ditampilkan untuk akun ini.</div>');
  if(mg){
   host?.querySelectorAll('.hmLqRescore').forEach(btn=>btn.addEventListener('click',async()=>{
    const leadId=btn.getAttribute('data-lead-id');if(!leadId)return;
    btn.disabled=true;btn.textContent='Menilai ulang…';
    try{
     const result=await d.functions.invoke('hello-majesty-lead-quality',{body:{lead_id:leadId,force_rescore:true}});
     if(result.error){let detail=result.error.message||String(result.error);try{if(result.error.context)detail=(await result.error.context.text())||detail}catch(_){}throw new Error(detail)}
     alert('Evaluasi ulang selesai untuk '+leadId+'. Skor terbaru: '+result.data?.score?.total_score+'/100 · Grade '+result.data?.score?.grade);
     await loadPanel();
    }catch(e){alert('Evaluasi ulang gagal: '+(e.message||e));btn.disabled=false;btn.textContent='↻ Evaluasi ulang dengan Rubrik v6'}
   }));
   const actions=document.createElement('div');actions.className='box';actions.innerHTML='<b>Proses Penilaian Batch</b><p class="small">Rubrik v6: menilai mutu kerja CS secara proporsional, bukan tugas Sales. Pertanyaan tidak wajib checklist; fokus mendengar, merespons, menggali secukupnya, dan handover. Maksimal 5 lead per proses. Skor lama diarsipkan saat evaluasi ulang. Hanya Management.</p><button id="hmLqBatch" class="success" type="button">▶ Jalankan Batch Penilaian</button><div id="hmLqBatchStatus" class="small" style="margin-top:8px"></div>';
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
 // Deliberately do not mount anything into #roleHome. The quality workspace
 // is exposed only through the dedicated Customer Service Portal.
 window.hmOpenLeadQualityWorkspace=openPanel;
})();