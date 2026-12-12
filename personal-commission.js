/* Hello Majesty — Komisi Saya (scope pribadi Content Creator/Fasilitator). */
(function(){
  if(window.__hmPersonalCommissionInstalled)return;
  window.__hmPersonalCommissionInstalled=true;
  const money=v=>'Rp '+Number(v||0).toLocaleString('id-ID',{maximumFractionDigits:2});
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const currentMonth=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-01';};
  async function mount(){
    const home=document.getElementById('roleHome'),profile=window.profile;
    if(!home||!profile||home.querySelector('#hmPersonalCommission'))return;
    const card=document.createElement('section');
    card.id='hmPersonalCommission';card.className='box';card.style.cssText='margin:14px 0;border:1px solid #cbd5e1;border-radius:16px;padding:14px;background:#fff;color:#17202a';
    card.innerHTML='<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap"><div><h3 style="margin:0">💰 Komisi Saya</h3><div class="small">Rincian komisi pribadi Content Creator / Fasilitator</div></div><button type="button" class="primary" id="hmPersonalCommissionLoad">Muat Komisi</button></div><div style="margin-top:10px"><label class="small" for="hmPersonalCommissionMonth">Periode</label><input id="hmPersonalCommissionMonth" type="month" value="${currentMonth().slice(0,7)}" style="max-width:190px"></div><div id="hmPersonalCommissionBody" style="margin-top:12px"></div>';
    home.prepend(card);
    const btn=card.querySelector('#hmPersonalCommissionLoad'),body=card.querySelector('#hmPersonalCommissionBody'),month=card.querySelector('#hmPersonalCommissionMonth');
    async function load(){
      btn.disabled=true;btn.textContent='Memuat...';body.innerHTML='<div class="small">Mengambil komisi pribadi...</div>';
      try{
        const sb=window.sb;if(!sb)throw new Error('Koneksi database belum siap.');
        const start=(month.value||currentMonth().slice(0,7))+'-01';
        const res=await sb.rpc('my_commission_report',{p_month_start:start});
        if(res.error)throw res.error;
        const rows=Array.isArray(res.data)?res.data:[];
        if(!rows.length){body.innerHTML='<div class="small">Belum ada komisi tercatat pada periode ini.</div>';return;}
        const cols=[['Content Creator','content_creator_commission'],['Fasilitator','facilitator_commission'],['CS Handover','cs_commission'],['CS Closing','cs_closing_commission'],['Sales','sales_commission'],['Hunter','hunter_commission'],['Freelance Internal','freelance_internal_commission']];
        body.innerHTML=rows.map(r=>'<div style="border:1px solid #e5e7eb;border-radius:12px;padding:12px;margin-top:8px"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><b>'+esc(r.name)+'</b><b>'+money(r.total_commission)+'</b></div><div class="small" style="margin-top:4px">'+esc(r.outlet||'')+'</div>'+cols.filter(c=>Number(r[c[1]]||0)!==0).map(c=>'<div style="display:flex;justify-content:space-between;gap:8px;margin-top:6px"><span>'+esc(c[0])+'</span><b>'+money(r[c[1]])+'</b></div>').join('')+'</div>').join('');
      }catch(e){body.innerHTML='<div class="small" style="color:#b42318">'+esc(e.message||'Komisi belum dapat dimuat.')+'</div>';}
      finally{btn.disabled=false;btn.textContent='Refresh Komisi';}
    }
    btn.addEventListener('click',load);
    await load();
  }
  let running=false;
  const start=()=>{const observer=new MutationObserver(()=>{if(running)return;if(window.profile&&document.getElementById('roleHome')){running=true;mount().catch(e=>console.warn('[HM Komisi Saya]',e)).finally(()=>running=false);}});if(document.body)observer.observe(document.body,{childList:true,subtree:true});mount().catch(()=>{});};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();