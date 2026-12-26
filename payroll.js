/* HELLO MAJESTY PAYROLL — commission copy & detail helper | budget-alert-v3 | 2026-10-28 */
(function(){
  'use strict';

  function esc(v){
    return String(v ?? '').replace(/[&<>"']/g, c => ({
      '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
    }[c]));
  }
  function rp(v){return 'Rp'+Math.round(Number(v||0)).toLocaleString('id-ID');}
  function witaMonthKey(value){
    const d=value instanceof Date?value:new Date(value);
    if(!Number.isFinite(d.getTime()))return '';
    return new Date(d.getTime()+8*60*60*1000).toISOString().slice(0,7);
  }
  function monthStart(){
    const d=new Date(Date.now()+8*60*60*1000);
    return window.hmPayrollSelectedMonthStart||d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-01';
  }

  async function loadCommission(){
    if(!window.sb) throw new Error('Koneksi database belum siap.');
    const x=await window.sb.rpc('management_team_commission_report_v4_scoped',{p_month_start:monthStart()});
    if(x.error) throw x.error;
    // Mulai Desember 2026, ringkasan mengikuti organisasi operasional,
    // bukan outlet fisik tempat transaksi/akun anggota tercatat.
    if(monthStart()<'2026-12-01'){
      const p=await window.sb.rpc('management_commission_outlet_profit_v1',{p_month_start:monthStart()});
      if(p.error) throw p.error;
      const pm=new Map((p.data||[]).map(r=>[String(r.outlet||'').trim().toLowerCase(),Number(r.outlet_profit||0)]));
      const oldSet=new Set(['majesty plaza iphone','majesty refill phone','hello majesty']);
      return (Array.isArray(x.data)?x.data:[]).filter(r=>oldSet.has(String(r.outlet||'').trim().toLowerCase())).map(r=>({...r,outlet_profit:pm.get(String(r.outlet||'').trim().toLowerCase())||0}));
    }
    const p=await window.sb.rpc('management_commission_organization_profit_v1',{p_month_start:monthStart()});
    if(p.error) throw p.error;
    const profitMap=new Map((p.data||[]).map(r=>[String(r.organization_name||'').trim().toLowerCase(),Number(r.outlet_profit||0)]));
    const orgForOutlet={
      'majesty plaza iphone':'hello majesty bali',
      'hello majesty bali':'hello majesty bali',
      'majesty refill phone':'hello majesty jatim',
      'hello majesty jatim':'hello majesty jatim'
    };
    // Buzz Creative remains a distinct attribution/member row, but rolls up
    // under Hello Majesty Jatim because it supports the Jatim operation.
    // Its commission is included in Jatim totals; outlet profit is Jatim's
    // operating profit, not a separate Buzz Creative outlet profit.
    // Baris Buzz Creative sudah disediakan oleh RPC sebagai baris atribusi
    // tersendiri (dipindahkan dari Aca), dengan outlet Hello Majesty Jatim.
    // Karena outlet tersebut sudah termasuk orgForOutlet, jangan tambahkan
    // ulang melalui jalur khusus agar komisi Buzz Creative tidak terhitung dua kali.
    const included=new Set(Object.keys(orgForOutlet));
    const fields=['cs_commission','cs_closing_commission','sales_commission','freelance_internal_commission','freelance_commission','hunter_commission','checker_commission','content_creator_commission','facilitator_commission','total_commission'];
    const people=new Map();
    (Array.isArray(x.data)?x.data:[]).filter(r=>included.has(String(r.outlet||'').trim().toLowerCase())).forEach(r=>{
      const original=String(r.outlet||'').trim().toLowerCase();
      const organization=orgForOutlet[original];
      const key=organization+'|'+String(r.name||'').trim().toLowerCase();
      if(!r.name)return;
      const current=people.get(key)||{...r,outlet:organization==='hello majesty bali'?'Hello Majesty Bali':'Hello Majesty Jatim',outlet_profit:profitMap.get(organization)||0};
      fields.forEach(field=>{current[field]=Number(current[field]||0)+(people.has(key)?Number(r[field]||0):0);});
      current.outlet_profit=profitMap.get(organization)||0;
      people.set(key,current);
    });
    const merged=[...people.values()];
    if(monthStart()>='2026-12-01'){
      const cc=await window.sb.rpc('management_content_closing_commission_report_v1',{p_month_start:monthStart()});
      if(cc.error) throw cc.error;
      (cc.data||[]).forEach(r=>{
        const rawOutlet=String(r.outlet||'').trim().toLowerCase();
        const organization=rawOutlet==='majesty plaza iphone'||rawOutlet==='hello majesty bali'?'hello majesty bali':'hello majesty jatim';
        const displayOutlet=organization==='hello majesty bali'?'Hello Majesty Bali':'Hello Majesty Jatim';
        const key=organization+'|'+String(r.name||'').trim().toLowerCase();
        let current=merged.find(x=>(String(x.outlet||'').trim().toLowerCase()===displayOutlet.toLowerCase())&&String(x.name||'').trim().toLowerCase()===String(r.name||'').trim().toLowerCase());
        if(!current){
          current={name:r.name,outlet:displayOutlet,outlet_profit:profitMap.get(organization)||0,cs_commission:0,cs_closing_commission:0,sales_commission:0,freelance_internal_commission:0,hunter_commission:0,checker_commission:0,content_creator_commission:0,facilitator_commission:0,total_commission:0};
          merged.push(current);
        }
        current.content_closing_commission=Number(r.content_closing_commission||0);
        current.total_commission=Number(current.total_commission||0)+Number(r.content_closing_commission||0);
      });
    }
    return merged;
  }

  function buildText(rows){
    const [y,m]=monthStart().split('-').map(Number); const lines=['KOMISI TIM — '+new Date(Date.UTC(y,m-1,1)).toLocaleDateString('id-ID',{month:'long',year:'numeric',timeZone:'UTC'}),''];
    let current='';
    rows.forEach(r=>{
      if(r.outlet!==current){
        current=r.outlet;
        lines.push(current.toUpperCase());
      }
      const handover=Number(r.cs_commission||0);
      lines.push(
        r.name+' | CS Handover '+rp(handover)+
        ' | CS Closing '+rp(r.cs_closing_commission)+
        ' | Sales Closing '+rp(r.sales_commission)+
        ' | Hunter '+rp(r.hunter_commission)+
        ' | Checker '+rp(r.checker_commission)+
        ' | Content Creator '+rp(r.content_creator_commission)+
        ' | Content Closing '+rp(r.content_closing_commission)+
        ' | Fasilitator '+rp(r.facilitator_commission)+
        ' | TOTAL '+rp(r.total_commission)
      );
    });
    return lines.join('\n');
  }

  async function copyCommissionReport(){
    try{
      const rows=await loadCommission();
      const text=buildText(rows);
      await navigator.clipboard.writeText(text);
      const b=document.getElementById('hmCopyCommissionBtn');
      if(b){const old=b.textContent;b.textContent='✅ Tersalin';setTimeout(()=>b.textContent=old,1400);}
      else alert('Laporan komisi berhasil disalin.');
    }catch(e){
      console.error('[HM] copy commission',e);
      alert('Gagal menyalin laporan komisi: '+(e?.message||e));
    }
  }


  function renderCommissionSummary(rows){
    const budgetsForOutlet=outlet=>{
      const isBali=/hello majesty bali|majesty plaza iphone/i.test(String(outlet||''));
      return [
        ['CS Handover',5,'handover'],['CS Closing',5,'closing'],['Sales',10,'sales'],
        ['Freelance Internal',5,'freelance'],['Hunter',isBali?10:5,'hunter'],['Checker',5,'checker'],
        ['Content Creator',10,'content'],['Content Closing',5,'contentClosing'],['Fasilitator',10,'facilitator']
      ];
    };
    const outlets={};
    rows.forEach(r=>{
      const key=r.outlet||'Outlet tidak diketahui';
      const s=outlets[key]||(outlets[key]={profit:0,handover:0,closing:0,sales:0,freelance:0,hunter:0,checker:0,content:0,contentClosing:0,facilitator:0});
      s.profit=Math.max(s.profit,Number(r.outlet_profit||0));
      s.handover+=Number(r.cs_commission||0);
      s.closing+=Number(r.cs_closing_commission||0);
      s.sales+=Number(r.sales_commission||0);
      s.freelance+=Number(r.freelance_internal_commission||r.freelance_commission||0);
      s.hunter+=Number(r.hunter_commission||0);
      s.checker+=Number(r.checker_commission||0);
      s.content+=Number(r.content_creator_commission||0);
      s.contentClosing+=Number(r.content_closing_commission||0);
      s.facilitator+=Number(r.facilitator_commission||0);
    });
    const pct=(amount,profit)=>profit>0?(amount/profit*100).toLocaleString('id-ID',{minimumFractionDigits:2,maximumFractionDigits:2})+'%':'—';
    return '<section class="hm-commission-summary"><h3 style="margin:12px 0">📊 Rekap Komisi & Peringatan Budget</h3>'+
      '<p class="small" style="margin:0 0 10px">Acuan budget adalah indikator peringatan untuk Management, bukan batas pembayaran. Komisi tidak dipotong otomatis.</p>'+
      Object.entries(outlets).map(([outlet,s])=>{
        const budgets=budgetsForOutlet(outlet);
        const totalBudgetPct=budgets.reduce((sum,b)=>sum+Number(b[1]||0),0);
        const total=budgets.reduce((n,b)=>n+s[b[2]],0);
        const detail=budgets.map(([name,budget,key])=>{
          const amount=s[key],ratio=s.profit>0?amount/s.profit*100:null,ratioForBudget=ratio===null?null:Math.round((ratio+Number.EPSILON)*100)/100,over=ratioForBudget!==null&&ratioForBudget>budget;
          return '<tr'+(over?' class="hm-budget-over"':'')+'><td data-label="No">'+(budgets.findIndex(b=>b[2]===key)+1)+'</td><td data-label="Jenis Komisi">'+esc(name)+'</td><td data-label="Nominal" class="hm-cs-amount">'+rp(amount)+'</td><td data-label="% terhadap Laba"><span class="hm-budget-pct'+(over?' is-over':'')+'" style="display:inline-block!important;padding:5px 10px!important;border-radius:20px!important;background:'+(over?'#ffe0e3':'#e8eef5')+'!important;color:'+(over?'#b42332':'#263b55')+'!important;-webkit-text-fill-color:'+(over?'#b42332':'#263b55')+'!important;font-weight:800!important;opacity:1!important">'+pct(amount,s.profit)+'</span></td><td data-label="Acuan Budget">'+budget+'%</td><td data-label="Status"><span class="hm-budget-status '+(over?'is-over':'is-safe')+'" style="display:inline-block!important;padding:6px 10px!important;border-radius:20px!important;background:'+(over?'#fee2e2':'#dcfce7')+'!important;color:'+(over?'#b42332':'#166534')+'!important;-webkit-text-fill-color:'+(over?'#b42332':'#166534')+'!important;font-size:12px!important;font-weight:800!important;opacity:1!important">'+(over?'⚠ Melebihi budget':'✓ Aman')+'</span></td></tr>';
        }).join('');
        const overAny=budgets.some(([,budget,key])=>s.profit>0&&Math.round((s[key]/s.profit*100+Number.EPSILON)*100)/100>budget);
        return '<div style="margin:12px 0;border:1px solid '+(overAny?'#dc2626':'#dbe2ea')+';border-radius:12px;padding:12px">'+
          '<h4 style="margin:0 0 8px">'+esc(outlet)+'</h4>'+
          '<div class="hm-budget-metrics"><div class="metric-profit"><small style="color:#067647!important;-webkit-text-fill-color:#067647!important;opacity:1!important">Total Laba Outlet</small><strong style="color:#064e3b!important;-webkit-text-fill-color:#064e3b!important;opacity:1!important">'+rp(s.profit)+'</strong></div><div class="metric-commission"><small style="color:#175cd3!important;-webkit-text-fill-color:#175cd3!important;opacity:1!important">Total Komisi</small><strong style="color:#123d78!important;-webkit-text-fill-color:#123d78!important;opacity:1!important">'+rp(total)+'</strong></div><div class="metric-ratio"><small style="color:#be123c!important;-webkit-text-fill-color:#be123c!important;opacity:1!important">Komisi terhadap Laba</small><strong style="color:#9f1239!important;-webkit-text-fill-color:#9f1239!important;opacity:1!important">'+pct(total,s.profit)+'</strong></div></div>'+
          (s.profit<=0?'<p class="hm-budget-note">⚠️ Laba outlet nol atau belum tersedia; rasio budget belum dapat dihitung.</p>':'')+
          (overAny?'<p class="hm-budget-alert">⚠️ Ada jenis komisi yang melewati acuan budget. Perlu ditinjau Management; tidak ada pemotongan otomatis.</p>':'')+
          '<div class="hm-budget-table-wrap"><table class="hm-budget-table"><thead><tr><th>No</th><th>Jenis Komisi</th><th>Nominal</th><th>% terhadap Laba</th><th>Acuan Budget</th><th>Status</th></tr></thead><tbody>'+detail+
          '<tr class="hm-budget-total"><td data-label="No"></td><td data-label="Jenis Komisi">Total</td><td data-label="Nominal">'+rp(total)+'</td><td data-label="% terhadap Laba">'+pct(total,s.profit)+'</td><td data-label="Acuan Budget"><b>'+totalBudgetPct+'%</b></td><td data-label="Status">—</td></tr></tbody></table></div></div>';
      }).join('')+'</section>';
  }

  async function renderCommissionDetail(host){
    const rows=await loadCommission();
    const groups={};
    rows.forEach(r=>(groups[r.outlet]??=[]).push(r));
    let html=renderCommissionSummary(rows)+'<div class="hm-team-commission-wrap"><div class="hm-team-commission-scroll"><table class="hm-team-commission-table"><thead><tr>'+
      '<th style="text-align:left;padding:9px">Nama</th>'+
      '<th style="text-align:right;padding:9px">CS Handover</th>'+
      '<th style="text-align:right;padding:9px">CS Closing</th>'+
      '<th style="text-align:right;padding:9px">Sales Closing</th>'+
      '<th style="text-align:right;padding:9px">Freelance Internal</th>'+
      '<th style="text-align:right;padding:9px">Hunter</th>'+
      '<th style="text-align:right;padding:9px">Checker</th>'+
      '<th style="text-align:right;padding:9px">Content Creator</th>'+
      '<th style="text-align:right;padding:9px">Content Closing</th>'+
      '<th style="text-align:right;padding:9px">Fasilitator</th>'+
      '<th style="text-align:right;padding:9px">Total</th>'+
      '<th class="hm-team-detail-head" style="text-align:center;padding:9px">Rincian</th>'+
      '</tr></thead><tbody>';
    Object.entries(groups).forEach(([outlet,list])=>{
      html+='<tr class="hm-team-outlet"><td colspan="12">'+esc(outlet)+'</td></tr>';
      list.forEach(r=>{
        const handover=Number(r.cs_commission||0);
        const name=esc(r.name);
        html+='<tr class="hm-team-person hm-team-person-clickable" data-hm-team-name="'+name+'" tabindex="0" role="button" title="Klik untuk melihat rincian komisi">'+
          '<td>'+name+'<span class="hm-team-click-hint"> · Klik rincian</span></td>'+
          '<td>'+rp(handover)+'</td>'+
          '<td>'+rp(r.cs_closing_commission)+'</td>'+
          '<td>'+rp(r.sales_commission)+'</td>'+
          '<td>'+rp(r.freelance_internal_commission||r.freelance_commission||0)+'</td>'+
          '<td>'+rp(r.hunter_commission)+'</td>'+
          '<td>'+rp(r.checker_commission)+'</td>'+
          '<td>'+rp(r.content_creator_commission)+'</td>'+
          '<td>'+rp(r.content_closing_commission)+'</td>'+
          '<td>'+rp(r.facilitator_commission)+'</td>'+
          '<td class="hm-team-total">'+rp(r.total_commission)+'</td>'+
          '<td class="hm-team-detail-cell"><button type="button" class="hm-team-detail-btn" data-hm-team-detail="'+name+'">Lihat rincian</button></td>'+
        '</tr>';
      });
    });
    html+='</tbody></table></div></div>';
    host.innerHTML=html;
    // Kunci kolom Nama secara konsisten pada browser mobile.
    // CSS sticky tetap menjadi mekanisme utama; transform scroll menjadi fallback
    // agar kolom identitas tidak ikut keluar dari viewport saat tabel digeser.
    const tableWrap=host.querySelector('.hm-team-commission-wrap');
    const tableScroll=host.querySelector('.hm-team-commission-scroll');
    const pinNameColumn=()=>{
      if(!tableScroll)return;
      const offset=tableScroll.scrollLeft||0;
      const cells=tableScroll.querySelectorAll(
        '.hm-team-commission-table thead th:first-child, .hm-team-commission-table tbody tr.hm-team-person td:first-child'
      );
      cells.forEach((cell)=>{
        cell.style.setProperty('position','sticky','important');
        cell.style.setProperty('left','0px','important');
        cell.style.setProperty('z-index',cell.tagName==='TH'?'60':'50','important');
        cell.style.setProperty('transform',offset?'translate3d('+offset+'px,0,0)':'translate3d(0,0,0)','important');
        cell.style.setProperty('min-width','150px','important');
        cell.style.setProperty('width','150px','important');
        cell.style.setProperty('max-width','150px','important');
        cell.style.setProperty('background',cell.tagName==='TH'?'#203b5b':(cell.parentElement.matches(':nth-child(even)')?'#f3f7fb':'#fff'),'important');
        cell.style.setProperty('box-shadow','3px 0 8px rgba(15,23,42,.18)','important');
      });
    };
    if(tableScroll){
      pinNameColumn();
      tableScroll.addEventListener('scroll',pinNameColumn,{passive:true});
    }
    if(tableWrap){
      tableWrap.addEventListener('click',ev=>{
        const button=ev.target.closest('[data-hm-team-detail]');
        const row=ev.target.closest('tr[data-hm-team-name]');
        const name=button?.getAttribute('data-hm-team-detail')||row?.getAttribute('data-hm-team-name');
        if(!name)return;
        ev.preventDefault();
        window._teamCommissionMonthStart=monthStart();
        if(typeof window.openTeamCommissionDetails==='function'){
          window.openTeamCommissionDetails(encodeURIComponent(name));
        }else{
          alert('Fitur rincian belum siap. Muat ulang aplikasi lalu coba kembali.');
        }
      });
      tableWrap.addEventListener('keydown',ev=>{
        if((ev.key==='Enter'||ev.key===' ')&&ev.target.matches('tr[data-hm-team-name]')){
          ev.preventDefault();
          ev.target.click();
        }
      });
    }
    await renderPartnerCommissionPayroll(host, rows);
  }

  async function loadPartnerCommissionRows(){
    const sb=window.sb;if(!sb)throw new Error('Koneksi database belum siap.');
    const q=await sb.rpc('partner_commission_payroll_rows');
    if(q.error)throw q.error;
    return (q.data||[]).filter(x=>x.status!=='REVERSED');
  }
  async function renderPartnerCommissionPayroll(host,teamRows=[]){
    if(!host)return;
    try{
      const rows=await loadPartnerCommissionRows();
      const selected=window.hmPayrollSelectedMonthStart||monthStart();
      const monthRows=rows.filter(x=>witaMonthKey(x.sold_at)===selected.slice(0,7));
      const total=monthRows.reduce((a,x)=>a+Number(x.commission_amount||0),0);
      const section=document.createElement('section');
      section.dataset.hmPartnerCommissionSection='1';section.className='box';section.style.marginTop='16px';
      section.innerHTML='<h3 style="margin-top:0">🤝 Sharing Profit Unit Bisnis</h3><p class="small">Total komisi mitra untuk '+esc(new Date(selected+'T00:00:00').toLocaleDateString('id-ID',{month:'long',year:'numeric'}))+': <b>'+rp(total)+'</b> dari '+monthRows.length+' transaksi valid.</p>';
      host.querySelector('[data-hm-partner-commission-section]')?.remove();host.appendChild(section);
    }catch(e){host.insertAdjacentHTML('beforeend','<div class="box" style="margin-top:14px"><h3>🤝 Sharing Profit Unit Bisnis</h3><p class="small">Data mitra belum dapat dimuat: '+esc(e?.message||'Kesalahan query')+'</p></div>');}
  }
  async function renderPartnerCommissionCoordination(){ return; }
  window.hmOpenPartnerCommissionDetails=async function(){
    document.getElementById('hmPartnerCommissionModal')?.remove();
    const overlay=document.createElement('div');
    overlay.id='hmPartnerCommissionModal';
    overlay.style.cssText='position:fixed;inset:0;z-index:60000;background:rgba(2,6,23,.78);display:flex;align-items:center;justify-content:center;padding:12px';
    const panel=document.createElement('div');
    panel.style.cssText='width:min(900px,100%);max-height:92vh;overflow:auto;background:#f1f5f9;color:#172033;border-radius:18px;padding:18px;box-shadow:0 20px 60px #0008';
    panel.innerHTML='<div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><h2 style="margin:0">🤝 Sharing Profit Unit Bisnis</h2><button type="button" id="hmPartnerCommissionClose" style="padding:10px 14px;border-radius:10px">Tutup ✕</button></div><p>Rekap sharing profit berdasarkan persentase kesepakatan masing-masing stockist dan laba aktual transaksi. Setiap mitra hanya dapat melihat data milik unit bisnisnya sendiri.</p><div id="hmPartnerCommissionContent">Memuat rekap bulanan...</div>';
    const contrast=document.createElement('style');
    contrast.textContent='#hmPartnerCommissionModal,#hmPartnerCommissionModal h2,#hmPartnerCommissionModal h3,#hmPartnerCommissionModal h4,#hmPartnerCommissionModal p,#hmPartnerCommissionModal b,#hmPartnerCommissionModal span,#hmPartnerCommissionModal div{color:#172033!important;-webkit-text-fill-color:#172033!important;opacity:1!important}#hmPartnerCommissionModal button{color:#fff!important;-webkit-text-fill-color:#fff!important}#hmPartnerCommissionModal select{background:#fff;color:#172033;border:1px solid #cbd5e1;border-radius:9px;padding:10px;width:100%;margin:8px 0 12px}#hmPartnerCommissionModal .hm-partner-summary{background:#fff;border:1px solid #d8e0ea;border-radius:12px;padding:12px;margin:8px 0}#hmPartnerCommissionModal .hm-partner-detail{background:#fff;border:1px solid #d8e0ea;border-radius:12px;padding:13px;margin:9px 0}#hmPartnerCommissionModal .hm-partner-muted{color:#475569!important;font-size:13px}';
    panel.appendChild(contrast);overlay.appendChild(panel);document.body.appendChild(overlay);
    panel.querySelector('#hmPartnerCommissionClose').onclick=()=>overlay.remove();
    overlay.addEventListener('click',e=>{if(e.target===overlay)overlay.remove();});
    const content=panel.querySelector('#hmPartnerCommissionContent');
    try{
      const rows=await loadPartnerCommissionRows();
      const profile=window.profile||{};
      const role=String(profile.role||'').toUpperCase().replace(/_/g,' ');
      const isManagement=profile.is_management===true||['MANAGEMENT','BUSINESS LEADER'].includes(role);
      const partnerNames=[...new Set(rows.map(x=>x.partner_name))];
      const months=[...new Set(rows.map(x=>witaMonthKey(x.sold_at)).filter(x=>/^\d{4}-\d{2}$/.test(x)))].sort().reverse();
      const currentMonth=witaMonthKey(new Date());
      if(!months.length){content.innerHTML='<p>Belum ada transaksi komisi yang valid.</p>';return;}
      const initialMonth=months.includes(currentMonth)?currentMonth:months[0];
      const monthLabel=m=>{const [y,mo]=m.split('-');return new Date(Number(y),Number(mo)-1,1).toLocaleDateString('id-ID',{month:'long',year:'numeric'});};
      const outlets=[...new Set(rows.map(x=>String(x.outlet||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'id'));
      const renderReport=()=>{
        const month=content.querySelector('#hmPartnerCommissionMonth').value;
        const outlet=content.querySelector('#hmPartnerCommissionOutlet').value;
        const filtered=rows.filter(x=>witaMonthKey(x.sold_at)===month&&(!outlet||String(x.outlet||'').trim()===outlet));
        const total=filtered.reduce((a,x)=>a+Number(x.commission_amount||0),0);
        const totalProfit=filtered.reduce((a,x)=>a+Number(x.profit_basis||0),0);
        const summaryNames=isManagement?['Majesty Cell','Majesty Gadget','Majesty Store'].filter(n=>filtered.some(x=>x.partner_name===n)):[...new Set(filtered.map(x=>x.partner_name))];
        const summary=summaryNames.map(name=>{const list=filtered.filter(x=>x.partner_name===name),amount=list.reduce((a,x)=>a+Number(x.commission_amount||0),0),profit=list.reduce((a,x)=>a+Number(x.profit_basis||0),0);return '<div class="hm-partner-summary"><b>'+esc(name)+'</b><div>'+list.length+' transaksi • Laba '+rp(profit)+' • Sharing: <b>'+rp(amount)+'</b></div></div>';}).join('');
        const detail=filtered.map(x=>{const product=[x.product_name,x.product_variant,x.color,x.condition||x.grade,(x.battery_health!=null?'BH '+x.battery_health+'%':'')].filter(Boolean).join(' — ');return '<div class="hm-partner-detail"><b>'+esc(x.partner_name)+'</b><div class="hm-partner-muted">'+esc(x.outlet)+' • '+new Date(x.sold_at).toLocaleDateString('id-ID')+'</div><div style="margin:7px 0">'+esc(product||'Produk')+'</div><div>Harga modal: <b>'+rp(x.cost)+'</b> • Harga jual: <b>'+rp(x.sale_price)+'</b></div><div>Laba aktual: <b>'+rp(x.profit_basis)+'</b></div><div>Sharing profit ('+((Number(x.commission_rate||0)*100).toLocaleString('id-ID'))+'%): <b>'+rp(x.commission_amount)+'</b></div></div>';}).join('');
        const old=content.querySelector('[data-month-content]');if(old)old.remove();
        const settlementPanel=content.querySelector('[data-hm-profit-settlement-wrap]');
        if(!filtered.length){
          if(settlementPanel)settlementPanel.hidden=true;
          return;
        }
        if(settlementPanel)settlementPanel.hidden=false;
        const section=document.createElement('div');section.dataset.monthContent='1';
        section.innerHTML='<div class="hm-partner-summary"><b>Sharing Profit '+esc(monthLabel(month))+(outlet?' • '+esc(outlet):' • Semua outlet')+'</b><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:10px;margin-top:10px"><div><small>Total laba aktual</small><h3 style="margin:4px 0">'+rp(totalProfit)+'</h3></div><div><small>Hak sharing mitra (10%)</small><h2 style="margin:4px 0">'+rp(total)+'</h2></div></div><div>'+filtered.length+' transaksi valid</div></div>'+summary+'<h3>Rincian transaksi</h3>'+detail;
        content.appendChild(section);
      };
      content.innerHTML='<label for="hmPartnerCommissionMonth"><b>Filter bulan transaksi</b></label><select id="hmPartnerCommissionMonth">'+months.map(m=>'<option value="'+m+'" '+(m===initialMonth?'selected':'')+'>'+esc(monthLabel(m))+'</option>').join('')+'</select><label for="hmPartnerCommissionOutlet"><b>Filter unit outlet</b></label><select id="hmPartnerCommissionOutlet"><option value="">Semua outlet</option>'+outlets.map(o=>'<option value="'+esc(o)+'">'+esc(o)+'</option>').join('')+'</select>';
      content.querySelector('#hmPartnerCommissionMonth').addEventListener('change',renderReport);
      content.querySelector('#hmPartnerCommissionOutlet').addEventListener('change',renderReport);
      renderReport();

      const settlementWrap=document.createElement('section');
      settlementWrap.className='hm-partner-summary';
      settlementWrap.dataset.hmProfitSettlementWrap='1';
      settlementWrap.hidden=!rows.some(x=>witaMonthKey(x.sold_at)===content.querySelector('#hmPartnerCommissionMonth').value&&(!content.querySelector('#hmPartnerCommissionOutlet').value||String(x.outlet||'').trim()===content.querySelector('#hmPartnerCommissionOutlet').value));
      settlementWrap.innerHTML='<h3 style="margin-top:0">Settlement Sharing Profit</h3><p class="hm-partner-muted">Settlement dihitung dan dibayarkan terpisah untuk setiap stockist, berdasarkan persentase perjanjian dan transaksi milik stockist tersebut.</p><div id="hmProfitSettlementList">Memuat riwayat settlement...</div>';
      content.appendChild(settlementWrap);
      const isStockist=role==='MITRA STOCKIST';
      const canCreate=isManagement;
      const partnerSelect=document.createElement('select');
      partnerSelect.id='hmProfitPartner';
      partnerSelect.style.cssText='width:100%;padding:10px;border:1px solid #cbd5e1;border-radius:9px;margin:8px 0;background:#fff;color:#172033';
      const outletSelect=content.querySelector('#hmPartnerCommissionOutlet');
      function currentProfitPartner(){
        if(isStockist)return String(profile.outlet||'').trim();
        return partnerSelect.value;
      }
      function rebuildPartnerOptions(){
        const outlet=outletSelect?.value||'';
        const names=[...new Set(rows.filter(x=>!outlet||x.outlet===outlet).map(x=>x.partner_name).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'id'));
        partnerSelect.innerHTML=names.map(n=>'<option value="'+esc(n)+'">'+esc(n)+'</option>').join('');
      }
      if(canCreate){
        rebuildPartnerOptions();
        const selectorLabel=document.createElement('label');selectorLabel.textContent='Pilih stockist penerima sharing profit';selectorLabel.style.fontWeight='700';
        settlementWrap.insertBefore(selectorLabel,settlementWrap.querySelector('#hmProfitSettlementList'));
        settlementWrap.insertBefore(partnerSelect,settlementWrap.querySelector('#hmProfitSettlementList'));
        outletSelect?.addEventListener('change',()=>{rebuildPartnerOptions();refreshProfitSettlements().catch(e=>alert(e.message));});
        partnerSelect.addEventListener('change',()=>refreshProfitSettlements().catch(e=>alert(e.message)));
      }
      async function refreshProfitSettlements(){
        const target=settlementWrap.querySelector('#hmProfitSettlementList');
        const outlet=outletSelect?.value||'';
        const partner=currentProfitPartner();
        let query=window.sb.from('partner_settlements').select('id,partner_name,outlet,amount,status,settlement_date,period_start,period_end,note,transfer_reference').eq('settlement_type','PROFIT_SHARING').order('created_at',{ascending:false}).limit(100);
        if(outlet)query=query.eq('outlet',outlet);
        if(partner)query=query.eq('partner_name',partner);
        const q=await query;
        if(q.error)throw q.error;
        const list=q.data||[];
        target.innerHTML=(canCreate?'<button type="button" id="hmCreateProfitSettlement" style="padding:10px 14px;border:0;border-radius:9px;background:#175cd3;color:white;font-weight:700">Ajukan settlement untuk stockist ini</button>':'')+
          (list.length?list.map(x=>{const st=String(x.status||'').toUpperCase();const period=x.period_start?new Date(x.period_start+'T00:00:00').toLocaleDateString('id-ID',{month:'long',year:'numeric'}):'Periode tidak diketahui';let action='';
            if(isStockist&&st==='AWAITING_PARTNER_CONFIRMATION')action='<button type="button" data-profit-confirm="'+x.id+'" style="padding:8px 10px">Setujui nominal</button> <button type="button" data-profit-reject="'+x.id+'" style="padding:8px 10px">Minta koreksi</button>';
            else if(canCreate&&st==='DRAFT')action='<button type="button" data-profit-request="'+x.id+'" style="padding:8px 10px">Minta konfirmasi</button>';
            else if(canCreate&&st==='PARTNER_CONFIRMED')action='<button type="button" data-profit-transfer="'+x.id+'" style="padding:8px 10px">Catat transfer</button>';
            else if(isStockist&&st==='TRANSFER_SENT')action='<button type="button" data-profit-received="'+x.id+'" style="padding:8px 10px">Konfirmasi diterima</button>';
            return '<div class="hm-partner-detail"><b>'+esc(period)+' • '+esc(x.partner_name)+'</b><div class="hm-partner-muted">'+esc(x.outlet)+'</div><div>Nominal: <b>'+rp(x.amount)+'</b> • Status: <b>'+esc(st)+'</b></div>'+(x.transfer_reference?'<div>Referensi: '+esc(x.transfer_reference)+'</div>':'')+(x.note?'<div class="hm-partner-muted">'+esc(x.note)+'</div>':'')+'<div style="margin-top:8px">'+action+'</div></div>';
          }).join(''):'');
        const create=target.querySelector('#hmCreateProfitSettlement');
        if(create)create.onclick=async()=>{try{create.disabled=true;const month=content.querySelector('#hmPartnerCommissionMonth').value+'-01';const selectedPartner=currentProfitPartner();const selectedOutlet=outletSelect?.value||'';if(!selectedPartner||!selectedOutlet)throw new Error('Selecione outlet dan stockist terlebih dahulu');const res=await window.sb.rpc('create_partner_profit_settlement',{p_partner_name:selectedPartner,p_outlet:selectedOutlet,p_period_start:month,p_settlement_date:new Date().toISOString().slice(0,10),p_note:'Sharing Profit - '+selectedPartner+' - '+selectedOutlet});if(res.error)throw res.error;alert('Pengajuan '+selectedPartner+' dibuat: '+rp(res.data?.amount||0));await refreshProfitSettlements();}catch(e){alert(e.message||'Gagal membuat settlement');create.disabled=false;}};
        target.querySelectorAll('[data-profit-request]').forEach(b=>b.onclick=async()=>{try{b.disabled=true;const r=await window.sb.rpc('request_partner_settlement_confirmation',{p_settlement_id:b.dataset.profitRequest});if(r.error)throw r.error;await refreshProfitSettlements();}catch(e){alert(e.message);b.disabled=false;}});
        target.querySelectorAll('[data-profit-confirm],[data-profit-reject]').forEach(b=>b.onclick=async()=>{const yes=b.hasAttribute('data-profit-confirm');const note=prompt(yes?'Catatan persetujuan (opsional)':'Alasan meminta koreksi');if(!yes&&!note)return;try{b.disabled=true;const r=await window.sb.rpc('confirm_partner_settlement_obligation',{p_settlement_id:yes?b.dataset.profitConfirm:b.dataset.profitReject,p_confirm:yes,p_note:note||null});if(r.error)throw r.error;await refreshProfitSettlements();}catch(e){alert(e.message);b.disabled=false;}});
        target.querySelectorAll('[data-profit-transfer]').forEach(b=>b.onclick=async()=>{const ref=prompt('Masukkan referensi transfer (wajib)');if(!ref)return;const note=prompt('Catatan transfer (opsional)')||'';try{b.disabled=true;const r=await window.sb.rpc('record_partner_settlement_transfer',{p_settlement_id:b.dataset.profitTransfer,p_reference:ref,p_proof_note:note});if(r.error)throw r.error;await refreshProfitSettlements();}catch(e){alert(e.message);b.disabled=false;}});
        target.querySelectorAll('[data-profit-received]').forEach(b=>b.onclick=async()=>{const note=prompt('Catatan penerimaan (opsional)')||'';try{b.disabled=true;const r=await window.sb.rpc('confirm_partner_settlement_received',{p_settlement_id:b.dataset.profitReceived,p_received:true,p_note:note});if(r.error)throw r.error;await refreshProfitSettlements();}catch(e){alert(e.message);b.disabled=false;}});
      }
      await refreshProfitSettlements();
    }catch(e){content.textContent='Gagal memuat rekap bulanan: '+(e?.message||'Kesalahan query');}
  };
  const css=document.createElement('style');
  css.textContent='.hm-commission-summary{display:block!important;width:100%!important;min-width:0!important;color:#172b45!important}.hm-commission-summary h3{color:#14243b!important;line-height:1.35!important}.hm-commission-summary>p.small{color:#334155!important;line-height:1.5!important}.hm-budget-metrics{display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:10px!important;margin:12px 0 14px!important;width:100%!important}.hm-budget-metrics>div{display:block!important;min-width:0!important;padding:13px 14px!important;border-radius:13px!important;border:1px solid #d5dfeb!important;box-sizing:border-box!important}.hm-budget-metrics small{display:block!important;color:#334155!important;font-size:13px!important;font-weight:700!important;line-height:1.4!important;margin:0 0 6px!important;opacity:1!important}.hm-budget-metrics strong{display:block!important;color:#152b45!important;font-size:clamp(15px,2vw,21px)!important;line-height:1.35!important;overflow-wrap:anywhere!important;opacity:1!important}.hm-budget-metrics .metric-profit{background:#ecfdf3!important;border-color:#a7f3c4!important}.hm-budget-metrics .metric-profit small{color:#067647!important}.hm-budget-metrics .metric-profit strong{color:#064e3b!important}.hm-budget-metrics .metric-commission{background:#eff6ff!important;border-color:#bfdbfe!important}.hm-budget-metrics .metric-commission small{color:#175cd3!important}.hm-budget-metrics .metric-commission strong{color:#123d78!important}.hm-budget-metrics .metric-ratio{background:#fff1f2!important;border-color:#fecdd3!important}.hm-budget-metrics .metric-ratio small{color:#be123c!important}.hm-budget-metrics .metric-ratio strong{color:#9f1239!important}.hm-budget-alert{display:block!important;background:#fff0f0!important;color:#991b1b!important;border:1px solid #fecaca!important;border-radius:12px!important;padding:13px 15px!important;font-weight:700!important;line-height:1.5!important;opacity:1!important}.hm-budget-note{background:#fff7ed!important;color:#9a3412!important;border:1px solid #fed7aa!important;border-radius:10px!important;padding:10px!important}.hm-budget-table-wrap{display:block!important;width:100%!important;max-width:100%!important;overflow-x:auto!important;border:1px solid #dbe3ed!important;border-radius:12px!important;box-sizing:border-box!important}.hm-budget-table{display:table!important;width:100%!important;min-width:760px!important;table-layout:auto!important;border-collapse:separate!important;border-spacing:0!important;background:#fff!important;color:#172b45!important;font-size:13px!important}.hm-budget-table thead{display:table-header-group!important}.hm-budget-table tbody{display:table-row-group!important}.hm-budget-table tr{display:table-row!important}.hm-budget-table th{display:table-cell!important;background:#203b5b!important;color:#fff!important;text-align:left!important;padding:12px 10px!important;white-space:nowrap!important;font-weight:700!important;opacity:1!important}.hm-budget-table td{display:table-cell!important;padding:10px!important;border-bottom:1px solid #e2e8f0!important;vertical-align:middle!important;overflow-wrap:anywhere!important;color:#203047!important;background:transparent!important;opacity:1!important}.hm-budget-table tbody tr:nth-child(even){background:#f8fafc!important}.hm-budget-table .hm-budget-over{background:#fff0f0!important}.hm-budget-table .hm-budget-over td{color:#991b1b!important;background:transparent!important}.hm-budget-pct{display:inline-block!important;min-width:56px!important;text-align:center!important;padding:5px 9px!important;border-radius:20px!important;background:#e8eef5!important;color:#263b55!important;font-weight:800!important;opacity:1!important}.hm-budget-pct.is-over{background:#ffe0e3!important;color:#b42332!important}.hm-budget-status{display:inline-flex!important;justify-content:center!important;align-items:center!important;padding:6px 10px!important;border-radius:20px!important;font-weight:800!important;font-size:12px!important;line-height:1.3!important;white-space:nowrap!important;opacity:1!important;background-clip:padding-box!important}.hm-budget-status.is-safe{background:#dcfce7!important;color:#166534!important}.hm-budget-status.is-over{background:#fee2e2!important;color:#b42332!important}.hm-budget-table .hm-budget-total,.hm-budget-total{background:#203b5b!important;color:#fff!important;font-weight:800!important}.hm-budget-table .hm-budget-total td{background:#203b5b!important;color:#fff!important;border-bottom:0!important}@media(max-width:700px){.hm-budget-metrics{grid-template-columns:repeat(2,minmax(0,1fr))!important}.hm-budget-metrics>div:last-child{grid-column:1/-1!important}.hm-budget-table-wrap{overflow-x:auto!important;border:1px solid #dbe3ed!important}.hm-budget-table{display:table!important;width:100%!important;min-width:760px!important;table-layout:auto!important;border-collapse:separate!important;background:#fff!important}.hm-budget-table thead{display:table-header-group!important}.hm-budget-table tbody{display:table-row-group!important}.hm-budget-table tbody tr{display:table-row!important;padding:0!important;margin:0!important;border:0!important;border-radius:0!important;background:transparent!important}.hm-budget-table tbody tr:nth-child(even){background:#f8fafc!important}.hm-budget-table tbody tr.hm-budget-over{background:#fff1f2!important}.hm-budget-table td{display:table-cell!important;padding:8px 7px!important;border-bottom:1px solid #e2e8f0!important;text-align:left!important;white-space:nowrap!important;font-size:12px!important;color:#203047!important}.hm-budget-table td:before{display:none!important;content:none!important}.hm-budget-table td:first-child{display:table-cell!important;grid-column:auto!important;border-bottom:1px solid #e2e8f0!important;margin:0!important;padding:8px 7px!important;font-size:12px!important;color:#203047!important}.hm-budget-table .hm-budget-total td{color:#fff!important;background:#203b5b!important}}';

  css.textContent += '.hm-team-commission-wrap{display:block!important;width:100%!important;max-width:100%!important;overflow-x:auto!important;overscroll-behavior-x:contain!important;border:1px solid #cbd5e1!important;border-radius:13px!important;background:#fff!important;margin-top:14px!important;box-sizing:border-box!important}.hm-team-commission-table{display:table!important;width:100%!important;min-width:980px!important;table-layout:auto!important;border-collapse:separate!important;border-spacing:0!important;background:#fff!important;color:#24364b!important;font-size:13px!important}.hm-team-commission-table thead{display:table-header-group!important}.hm-team-commission-table tbody{display:table-row-group!important}.hm-team-commission-table tr{display:table-row!important;background:#fff!important}.hm-team-commission-table th{display:table-cell!important;background:#203b5b!important;color:#fff!important;padding:12px 10px!important;text-align:right!important;white-space:nowrap!important;font-weight:800!important;border:0!important;opacity:1!important}.hm-team-commission-table th:first-child{text-align:left!important}.hm-team-commission-table td{display:table-cell!important;background:#fff!important;color:#24364b!important;padding:10px!important;text-align:right!important;white-space:nowrap!important;border:0!important;border-bottom:1px solid #e2e8f0!important;opacity:1!important}.hm-team-commission-table td:first-child{text-align:left!important;font-weight:600!important}.hm-team-commission-table .hm-team-person:nth-child(odd) td{background:#f8fafc!important}.hm-team-commission-table .hm-team-outlet td{background:#eaf1f8!important;color:#173453!important;text-align:left!important;font-weight:800!important;border-bottom:1px solid #d5dfeb!important}.hm-team-commission-table .hm-team-total{font-weight:800!important;color:#173453!important}.hm-team-commission-table tr:hover td{background:#eff6ff!important}@media(max-width:700px){.hm-team-commission-wrap{overflow-x:auto!important;max-width:100%!important}.hm-team-commission-table{min-width:980px!important;font-size:12px!important}.hm-team-commission-table th,.hm-team-commission-table td{padding:9px 8px!important}}.hm-team-commission-wrap{overflow-x:auto!important;max-width:100%!important}.hm-team-commission-table{min-width:1250px!important;width:1250px!important}.hm-team-commission-table th:last-child,.hm-team-commission-table td:last-child{position:sticky!important;right:0!important;min-width:125px!important;width:125px!important;background:#fff!important;z-index:8!important;box-shadow:-4px 0 8px rgba(15,23,42,.12)!important}.hm-team-commission-table thead th:last-child{background:#203b5b!important;color:#fff!important;z-index:12!important}.hm-team-commission-table tbody tr.hm-team-outlet td{position:static!important}.hm-team-commission-table .hm-team-detail-cell{text-align:center!important}.hm-team-commission-table .hm-team-detail-btn{display:block!important;width:100%!important;min-width:112px!important;padding:9px 7px!important;border:0!important;border-radius:8px!important;background:#173b35!important;color:#fff!important;font-weight:800!important;font-size:12px!important;cursor:pointer!important}.hm-team-commission-table .hm-team-person-clickable{cursor:pointer!important}.hm-team-commission-table thead th:first-child,.hm-team-commission-table tbody tr:not(.hm-team-outlet) td:first-child{position:sticky!important;left:0!important;min-width:150px!important;width:150px!important;max-width:150px!important;text-align:left!important;z-index:9!important;background:#fff!important;box-shadow:3px 0 7px rgba(15,23,42,.10)!important}.hm-team-commission-table thead th:first-child{background:#203b5b!important;color:#fff!important;z-index:15!important}.hm-team-commission-table tbody tr.hm-team-person:nth-child(odd) td:first-child{background:#f8fafc!important}.hm-team-commission-table tbody tr.hm-team-person:hover td:first-child{background:#eff6ff!important}.hm-team-commission-table tbody tr.hm-team-outlet td:first-child{position:static!important;left:auto!important;box-shadow:none!important}.hm-team-commission-table tbody tr.hm-team-outlet td{position:static!important}.hm-team-commission-table .hm-team-person-clickable:hover td{background:#eaf2fb!important}.hm-team-commission-table .hm-team-click-hint{font-size:10px!important;color:#64748b!important;font-weight:600!important;white-space:nowrap!important}.hm-team-commission-table .hm-team-outlet td{border-bottom:1px solid #cbd9e8!important}';
  css.textContent += '#hmPayrollBox .hm-team-commission-wrap{border:1px solid #cbd5e1!important;border-radius:16px!important;box-shadow:0 5px 16px rgba(15,23,42,.08)!important;background:#fff!important}#hmPayrollBox table.hm-team-commission-table{background:#fff!important;color:#24364b!important}#hmPayrollBox table.hm-team-commission-table thead tr th{background:#203b5b!important;color:#fff!important;-webkit-text-fill-color:#fff!important;opacity:1!important}#hmPayrollBox table.hm-team-commission-table tbody tr.hm-team-person td{background:#fff!important;color:#24364b!important;-webkit-text-fill-color:#24364b!important;opacity:1!important;font-weight:500!important}#hmPayrollBox table.hm-team-commission-table tbody tr.hm-team-person:nth-of-type(even) td{background:#f3f7fb!important;color:#24364b!important;-webkit-text-fill-color:#24364b!important;opacity:1!important}#hmPayrollBox table.hm-team-commission-table tbody tr.hm-team-person:hover td{background:#eaf2fb!important;color:#173453!important;-webkit-text-fill-color:#173453!important}#hmPayrollBox table.hm-team-commission-table tbody tr.hm-team-outlet td{background:#e2ecf7!important;color:#173453!important;-webkit-text-fill-color:#173453!important;opacity:1!important;font-weight:800!important;padding:12px 10px!important;border-bottom:1px solid #cbd9e8!important}#hmPayrollBox table.hm-team-commission-table tbody td,#hmPayrollBox table.hm-team-commission-table tbody td *{text-shadow:none!important;filter:none!important}#hmPayrollBox table.hm-team-commission-table tbody td:first-child{font-weight:700!important}#hmPayrollBox table.hm-team-commission-table tbody td.hm-team-total{background:#203b5b!important;color:#fff!important;-webkit-text-fill-color:#fff!important;font-weight:800!important}@media(max-width:700px){#hmPayrollBox table.hm-team-commission-table{min-width:1050px!important}}';
  // Freeze the Name column inside the actual horizontal scroller on mobile.
  css.textContent += '.hm-team-commission-wrap{overflow:visible!important;max-width:100%!important}.hm-team-commission-scroll{display:block!important;width:100%!important;max-width:100%!important;min-width:0!important;overflow-x:auto!important;overflow-y:hidden!important;position:relative!important;isolation:isolate!important;overscroll-behavior-x:contain!important;-webkit-overflow-scrolling:touch!important;touch-action:pan-x!important}.hm-team-commission-table{border-collapse:separate!important;border-spacing:0!important;min-width:1250px!important;width:1250px!important}.hm-team-commission-table thead th:first-child{position:sticky!important;left:0!important;width:150px!important;min-width:150px!important;max-width:150px!important;background:#203b5b!important;color:#fff!important;z-index:40!important;box-shadow:3px 0 7px rgba(15,23,42,.16)!important}.hm-team-commission-table tbody tr.hm-team-person td:first-child{position:sticky!important;left:0!important;width:150px!important;min-width:150px!important;max-width:150px!important;background:#fff!important;color:#24364b!important;z-index:30!important;box-shadow:3px 0 7px rgba(15,23,42,.16)!important}.hm-team-commission-table tbody tr.hm-team-person:nth-child(odd) td:first-child{background:#f8fafc!important}.hm-team-commission-table tbody tr.hm-team-person:hover td:first-child{background:#eaf2fb!important}.hm-team-commission-table tbody tr.hm-team-outlet td{position:static!important}';
  document.head.appendChild(css);

  async function enhance(){
    const box=document.getElementById('hmPayrollBox');
    if(!box || box.dataset.hmCommissionEnhanced==='1') return;
    const headings=[...box.querySelectorAll('h3')];
    const heading=headings.find(x=>x.textContent.includes('Komisi Tim'));
    if(!heading) return;
    box.dataset.hmCommissionEnhanced='1';

    const section=heading.closest('.box')||heading.parentElement;
    if(!section)return;

    const actions=document.createElement('div');
    actions.className='row';
    actions.style.margin='0 0 10px';
    actions.innerHTML='<button id="hmPayrollThisMonth" class="primary" type="button">📅 Bulan Ini</button><button id="hmPayrollLastMonth" class="secondary" type="button">↶ Bulan Kemarin</button><button id="hmCopyCommissionBtn" class="secondary" type="button">📋 Copy Laporan Komisi</button>';
    actions.querySelector('#hmCopyCommissionBtn').onclick=copyCommissionReport;
    heading.parentElement.insertBefore(actions,heading.nextSibling);

    const tables=section.querySelectorAll('table');
    const old=tables[0];
    const host=document.createElement('div');
    host.style.marginTop='10px';
    if(old) old.replaceWith(host);
    else section.appendChild(host);
    const setPeriod=(offset)=>{
      const now=new Date(Date.now()+8*60*60*1000);
      const d=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()+offset,1));
      window.hmPayrollSelectedMonthStart=d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-01';
      const current=offset===0;
      const a=actions.querySelector('#hmPayrollThisMonth'),b=actions.querySelector('#hmPayrollLastMonth');
      if(a){a.className=current?'primary':'secondary';a.setAttribute('aria-pressed',String(current));}
      if(b){b.className=current?'secondary':'primary';b.setAttribute('aria-pressed',String(!current));}
      renderCommissionDetail(host).catch(e=>{host.innerHTML='<div class="small">Gagal memuat rincian komisi: '+esc(e?.message||e)+'</div>';});
    };
    actions.querySelector('#hmPayrollThisMonth').onclick=()=>setPeriod(0);
    actions.querySelector('#hmPayrollLastMonth').onclick=()=>setPeriod(-1);
    const initial=monthStart();
    const nowKey=(()=>{const d=new Date(Date.now()+8*60*60*1000);return d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-01';})();
    const initialOffset=initial===nowKey?0:-1;
    const a=actions.querySelector('#hmPayrollThisMonth'),b=actions.querySelector('#hmPayrollLastMonth');
    if(a&&b){a.className=initialOffset===0?'primary':'secondary';b.className=initialOffset===-1?'primary':'secondary';}
    try{await renderCommissionDetail(host);}
    catch(e){host.innerHTML='<div class="small">Gagal memuat rincian komisi: '+esc(e?.message||e)+'</div>';}
  }

  const obs=new MutationObserver(()=>{enhance().catch(e=>console.warn('[HM] commission UI',e));renderPartnerCommissionCoordination().catch(()=>{});});
  obs.observe(document.documentElement,{childList:true,subtree:true});
  setInterval(()=>{enhance().catch(()=>{});renderPartnerCommissionCoordination().catch(()=>{});},1000);

  window.hmCopyCommissionReport=copyCommissionReport;
  window.hmOpenPayroll = window.hmOpenPayroll || function(){
    const panel=document.getElementById('hmMenuPanel'),body=document.getElementById('hmMenuPanelBody'),title=document.getElementById('hmMenuPanelTitle');
    if(panel&&body){
      if(title)title.textContent='💼 Payroll';
      body.innerHTML='<div class="box"><h2 style="margin-top:0">💼 Payroll</h2><div class="small">Pusat pengelolaan gaji Hello Majesty.</div></div>';
      panel.classList.remove('hidden');
    }
  };
})();