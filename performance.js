(function(){
  function fmt(n){return Number(n||0).toLocaleString('id-ID');}
  function nominal(n){
    n=Number(n||0);
    if(Math.abs(n)>=1000000000)return (n/1000000000).toFixed(1).replace('.0','')+'M';
    if(Math.abs(n)>=1000000)return (n/1000000).toFixed(1).replace('.0','')+'jt';
    if(Math.abs(n)>=1000)return (n/1000).toFixed(0)+'rb';
    return fmt(n);
  }
  function pct(a,t){return Number(t)>0?Math.round(Number(a||0)/Number(t)*100):0;}
  function escP(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
  function monthStart(mode){
    const d=new Date();
    if(mode==='last_month')d.setMonth(d.getMonth()-1);
    return new Date(d.getFullYear(),d.getMonth(),1);
  }
  function monthEnd(mode){
    const d=monthStart(mode);
    return new Date(d.getFullYear(),d.getMonth()+1,1);
  }
  function monthLabel(mode){
    return monthStart(mode).toLocaleDateString('id-ID',{month:'long',year:'numeric'});
  }

  async function getTargets(mode){
    if(mode==='month'){
      const x=await sb.rpc('dashboard_target_summary');
      if(x.error)throw x.error;
      return x.data||{};
    }
    const ms=monthStart(mode).toISOString().slice(0,10);
    const x=await sb.from('monthly_outlet_targets').select('*').eq('month_start',ms);
    if(x.error)throw x.error;
    return {outlets:x.data||[],management:true};
  }

  // Sumber tunggal KPI Closing: transaksi penjualan yang sudah sah.
  // Ini otomatis mencakup penjualan Lead maupun Walk-In setelah menjadi sales transaction.
  async function getSales(mode){
    const start=monthStart(mode);
    const end=monthEnd(mode);
    const startIso=start.toISOString();
    const endIso=end.toISOString();
    const canViewProfit=!!profile?.is_management;
    const result=await sb.rpc('management_performance_sales',{p_start:startIso,p_end:endIso});
    if(result.error)throw result.error;
    const rows=result.data||[];
    const map={};
    rows.forEach(r=>{
      const k=r.outlet||'-';
      if(!map[k])map[k]={units:0,omzet:0,profit:0};
      map[k].units++;
      map[k].omzet+=Number(r.sale_price||0)-Number(r.discount||0);
    });
    if(canViewProfit){
      // Realisasi laba mengikuti jurnal Accurate (posted), bukan gross_profit transaksi Lead Tracker.
      // Hello Majesty sejak Desember 2026 menarik jurnal outlet Majesty Refill Phone.
      const dateKey=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
      const startDate=dateKey(start);
      const endDate=dateKey(new Date(end.getFullYear(),end.getMonth(),end.getDate()-1));
      const outlets=[{card:'Majesty Plaza iPhone',source:'Majesty Plaza iPhone'}];
      if(new Date(start)>=new Date('2026-12-01T00:00:00+08:00')){
        outlets.push({card:'Majesty Refill Phone',source:'Majesty Refill Phone'});
      }else{
        outlets.push({card:'Majesty Refill Phone',source:'Majesty Refill Phone'});
      }
      const totals=await Promise.all(outlets.map(async item=>{
        const x=await sb.rpc('profit_loss_totals',{p_start_date:startDate,p_end_date:endDate,p_outlet:item.source});
        if(x.error)throw x.error;
        return {card:item.card,profit:Number(x.data?.[0]?.net_profit||0)};
      }));
      totals.forEach(x=>{
        if(!map[x.card])map[x.card]={units:0,omzet:0,profit:0};
        map[x.card].profit=x.profit;
      });
    }
    return map;
  }

  function outletCard(o,s){
    const closingTarget=Number(o.closing_target||0);
    const closingActual=Number(s.units||0);
    const profitTarget=Number(o.nominal_target||0);
    const profitActual=Number(s.profit||0);
    const unitPct=pct(closingActual,closingTarget);
    const profitPct=pct(profitActual,profitTarget);
    const waTarget=Number(o.wa_target||0),waActual=Number(o.wa_actual||0);
    const qTarget=Number(o.qualified_target||0),qActual=Number(o.qualified_actual||0);
    return '<div class="lead">'+
      '<div class="row" style="justify-content:space-between;align-items:center">'+
        '<b style="font-size:16px">'+(o.target_scope==='REGION'?'🌐 Wilayah / Tim: ':'🏪 Outlet: ')+escP(o.outlet||'-')+'</b>'+
        '<span class="badge">'+unitPct+'% Unit</span>'+
      '</div>'+
      '<div class="stats" style="margin-top:9px">'+
        '<div class="stat"><div class="small">📲 WA</div><div class="num">'+fmt(waActual)+' / '+fmt(waTarget)+'</div><div class="small">'+pct(waActual,waTarget)+'%</div></div>'+
        '<div class="stat"><div class="small">🔍 Qualified</div><div class="num">'+fmt(qActual)+' / '+fmt(qTarget)+'</div><div class="small">'+pct(qActual,qTarget)+'%</div></div>'+
        '<div class="stat"><div class="small">🏆 Closing</div><div class="num">'+fmt(closingActual)+' / '+fmt(closingTarget)+'</div><div class="small">'+unitPct+'%</div></div>'+
      '</div>'+
      (profile?.is_management?'<div class="box" style="margin:8px 0 0;background:#f8fafc">'+
        '<div class="row" style="justify-content:space-between"><b>📈 Profit / Laba</b><b>Rp'+fmt(profitActual)+'</b></div>'+
        '<div class="small" style="margin-top:4px">Target Profit Rp'+fmt(profitTarget)+' • Pencapaian '+profitPct+'%</div>'+
        '<div class="small" style="margin-top:3px">Omzet: Rp'+fmt(s.omzet||0)+' • tidak digunakan untuk KPI nominal</div>'+
      '</div>':'')+
      '<div class="small" style="margin-top:7px">🎁 '+escP(o.bonus_label||'Bonus belum diatur')+(Number(o.bonus_amount||0)?' • Rp'+fmt(o.bonus_amount):'')+'</div>'+
    '</div>';
  }

  function localDayBounds(){
    const now=new Date();
    return {start:new Date(now.getFullYear(),now.getMonth(),now.getDate()).toISOString(),end:new Date(now.getFullYear(),now.getMonth(),now.getDate()+1).toISOString()};
  }
  async function getFunnel(mode){
    const bounds=mode==='today'?localDayBounds():{start:monthStart(mode).toISOString(),end:monthEnd(mode).toISOString()};
    const start=bounds.start, end=bounds.end;
    // Cache singkat untuk mencegah RPC + query hunter berulang saat laporan dibuka/dirender berdekatan.
    // Cache dipisah per user, outlet, role, dan rentang tanggal; hanya hasil sukses yang disimpan.
    const cacheKey=[profile?.user_id||profile?.id||profile?.name||'user',profile?.outlet||'',profile?.role||'',(typeof getActiveRoles==='function'?getActiveRoles():[]).join(','),start,end].join('|');
    const cache=window.__hmTeamPerformanceCache;
    if(cache&&cache.key===cacheKey&&cache.expiresAt>Date.now()&&Array.isArray(cache.rows))return cache.rows;
    let x=null,lastError=null;
    for(let attempt=0;attempt<3;attempt++){
      try{
        x=await sb.rpc('team_lead_performance_report_by_outlet_scoped',{p_start:start,p_end:end});
        if(x.error)throw x.error;
        break;
      }catch(err){
        lastError=err;
        const transient=err instanceof TypeError || /Failed to fetch|NetworkError|Load failed/i.test(String(err?.message||err));
        if(!transient||attempt===2)throw err;
        await new Promise(resolve=>setTimeout(resolve,700*(attempt+1)));
      }
    }
    if(!x)throw lastError||new Error('Laporan gagal dimuat.');
    const isStockistOutlet=name=>/^(majesty cell|majesty gadget|majesty store)$/i.test(String(name||'').trim());
    const organizationForOutlet=name=>{const n=String(name||'').trim().toLowerCase();if(n==='majesty plaza iphone'||n==='hello majesty bali')return 'Hello Majesty Bali';if(['majesty refill phone','majesty space','hello majesty','hello majesty jatim','jatim'].includes(n))return 'Hello Majesty Jatim';return String(name||'-').trim()||'-';};
    // Stockist adalah pemilik/sumber stok, bukan outlet operasional funnel lead dan closing.
    // Jangan tampilkan Majesty Cell, Majesty Gadget, atau Majesty Store pada laporan performa tim.
    let rows=(x.data||[]).filter(r=>!isStockistOutlet(r.outlet));
    // Non-management users hanya melihat performa outlet/divisinya sendiri; jangan tampilkan tim Refill lintas outlet.
    const canViewAll=!!(profile?.is_management || window.isDeveloper || String(profile?.role||'').toUpperCase().includes('DEVELOPER'));
    // RPC scoped sudah membatasi outlet berdasarkan profil utama + penugasan lintas unit.
    // Jangan filter ulang berdasarkan outlet utama, karena satu orang dapat memiliki role berbeda di unit tugas lain.
    const allowedOutlets=new Set(rows.map(r=>String(r.outlet||'').trim().toLowerCase()).filter(Boolean));
    const h=await sb.from('lead_events').select('employee_name,outlet').eq('event_type','BUYBACK_CLOSING').gte('event_at',start).lt('event_at',end);
    if(h.error)throw h.error;
    let hunterRows=(h.data||[]).filter(r=>!isStockistOutlet(r.outlet)).map(r=>({...r,outlet:organizationForOutlet(r.outlet)}));
    if(!canViewAll){ hunterRows=hunterRows.filter(r=>allowedOutlets.has(String(r.outlet||'').trim().toLowerCase())); }
    // Pengajuan langsung tanpa Lead: hitung sebagai Hunter Closing dari stok yang diajukan.
    // Jika akses baca stock_units dibatasi oleh RLS, laporan utama tetap berjalan.
    try{
      const direct=await sb.from('stock_units').select('hunter_user_id,outlet').eq('source_type','HUNTER').eq('received_source_note','Customer Buyback / Walk-In tanpa Lead').gte('created_at',start).lt('created_at',end);
      if(!direct.error&&(direct.data||[]).length){
        const ids=[...new Set(direct.data.map(x=>x.hunter_user_id).filter(Boolean))];
        const prof=ids.length?await sb.from('team_profiles').select('user_id,name').in('user_id',ids):{data:[]};
        const names=new Map((prof.data||[]).map(p=>[String(p.user_id),p.name]));
        direct.data.forEach(x=>hunterRows.push({employee_name:names.get(String(x.hunter_user_id))||'-',outlet:organizationForOutlet(x.outlet)}));
      }
    }catch(ex){console.warn('[HM] Direct buyback performance unavailable',ex);}
    const hm={}; hunterRows.forEach(e=>{const k=String(e.employee_name||'')+'|'+String(e.outlet||'');hm[k]=(hm[k]||0)+1;});
    const merged=rows.map(r=>({...r,hunter_closing:Number(hm[String(r.employee_name||'')+'|'+String(r.outlet||'')]||0)}));
    const known=new Set(merged.map(r=>String(r.employee_name||'')+'|'+String(r.outlet||'')));
    hunterRows.forEach(e=>{
      const key=String(e.employee_name||'')+'|'+String(e.outlet||'');
      if(!known.has(key)){merged.push({employee_name:e.employee_name||'-',outlet:e.outlet||'-',claim_cs:0,handover:0,cs_closing:0,sales_closing:0,hunter_closing:Number(hm[key]||0)});known.add(key);}
    });
    // Normalisasi identitas performa: Agnes Pradita = Agnes.
    // Atmadita tidak dihitung sebagai performa tim operasional.
    // Gabungkan nama Agnes Pradita ke Agnes sebelum agregasi/render.
    const normalized=merged.map(r=>{
      const n=String(r.employee_name||'').trim().toLowerCase();
      return n==='agnes pradita'?{...r,employee_name:'Agnes'}:r;
    }).filter(r=>String(r.employee_name||'').trim().toLowerCase()!=='atmadita');
    const byPerson=new Map();
    normalized.forEach(r=>{
      const key=String(r.employee_name||'').trim().toLowerCase()+'|'+String(r.outlet||'').trim().toLowerCase();
      if(!byPerson.has(key))byPerson.set(key,{...r});
      else{
        const x=byPerson.get(key);
        ['claim_cs','handover','claim_sales','cs_closing','sales_closing','hunter_closing'].forEach(k=>x[k]=Number(x[k]||0)+Number(r[k]||0));
      }
    });
    let result=[...byPerson.values()];
    // WA Masuk dihitung dari percakapan baru berdasarkan nomor bisnis penerima,
    // terpisah dari Lead yang disimpan CS. Rizky + Aca -> Hello Majesty; Tyo -> Plaza.
    // Periode menggunakan first_inbound_at agar pesan berulang tidak dihitung sebagai pelanggan baru.
    const [leadRows,conversationRows,closingResult]=await Promise.all([
      sb.from('leads').select('lead_id,cs,outlet,created_at').not('lead_id','is',null),
      sb.from('chat_conversations').select('customer_phone,whatsapp_account_owner,whatsapp_business_phone,first_inbound_at').gte('first_inbound_at',start).lt('first_inbound_at',end),
      sb.rpc('team_closing_breakdown_by_outlet_scoped',{p_start:start,p_end:end})
    ]);
    if(leadRows.error)throw leadRows.error;
    if(conversationRows.error)throw conversationRows.error;
    if(closingResult.error)throw closingResult.error;
    const extra=new Map();
    const getExtra=(name,outlet)=>{const k=String(name||'-').trim().toLowerCase()+'|'+String(outlet||'-').trim().toLowerCase();if(!extra.has(k))extra.set(k,{wa_masuk:0,leads:0,lead_closing:0,walkin_closing:0,unlinked_closing:0,total_closing:0});return extra.get(k);};
    const outletForLead=l=>organizationForOutlet(l.outlet);
    // Satu baris chat_conversations = satu siklus pelanggan.
    // Resolver webhook membuat baris baru hanya setelah jeda inbound >= 7 hari.
    // Jangan deduplikasi nomor pelanggan: nomor yang sama dapat memulai siklus
    // baru lebih dari sekali dalam periode laporan.
    (conversationRows.data||[]).forEach(c=>{
      const phone=String(c.whatsapp_business_phone||'').replace(/\D/g,'');
      let outlet='';
      const mergedFromDec=new Date(start)>=new Date('2026-12-01T00:00:00+08:00');
      if(phone==='628133183161'||phone==='6285177624664')outlet='Hello Majesty Jatim';
      else if(phone==='6281330002646')outlet='Hello Majesty Bali';
      else return;
      const owner=String(c.whatsapp_account_owner||'').trim()||'-';
      getExtra(owner,outlet).wa_masuk++;
    });
    (leadRows.data||[]).filter(l=>new Date(l.created_at)>=new Date(start)&&new Date(l.created_at)<new Date(end)).forEach(l=>getExtra(l.cs,outletForLead(l)).leads++);
    (closingResult.data||[]).forEach(r=>{const x=getExtra(r.employee_name,r.outlet);x.lead_closing=Number(r.lead_closing||0);x.walkin_closing=Number(r.walkin_closing||0);x.unlinked_closing=Number(r.unlinked_closing||0);x.total_closing=Number(r.total_closing||0);});
    const byKey=new Map(result.map(r=>[String(r.employee_name||'-').trim().toLowerCase()+'|'+String(r.outlet||'-').trim().toLowerCase(),r]));
    extra.forEach((v,k)=>{const r=byKey.get(k);if(r)Object.assign(r,v);else{const [employee_name,outlet]=k.split('|');const row={employee_name,outlet,claim_cs:0,handover:0,claim_sales:0,cs_closing:0,sales_closing:0,hunter_closing:0,...v};result.push(row);}});
    result=result.filter(r=>!isStockistOutlet(r.outlet));
    window.__hmTeamPerformanceCache={key:cacheKey,expiresAt:Date.now()+30000,rows:result};
    return result;
  }
  async function showPerson(name,role,mode){
    const body=document.getElementById('perfBody'); if(!body)return;
    body.innerHTML='<div class="small">⏳ Memuat detail '+escP(name)+'...</div>';
    try{
      const x=await sb.rpc('team_lead_funnel_detail_scoped',{p_employee:name,p_role:role,p_start:monthStart(mode).toISOString(),p_end:monthEnd(mode).toISOString()});
      if(x.error)throw x.error; const rows=x.data||[], counts={};
      rows.forEach(r=>counts[r.event_type]=(counts[r.event_type]||0)+1);
      let html='<div class="row" style="justify-content:space-between;align-items:center"><button class="secondary" type="button" onclick="window.perfShow(window.perfMyMode||\'month\')">← Kembali</button><b>👤 '+escP(name)+' • '+escP(role)+'</b></div>';
      html+='<div class="box" style="margin-top:10px"><b>📌 Aktivitas</b><div class="stats" style="margin-top:8px">';
      Object.entries(counts).forEach(([k,v])=>html+='<div class="stat"><div class="small">'+escP(k)+'</div><div class="num">'+fmt(v)+'</div></div>');
      html+='</div></div><div class="box"><b>📋 Detail Lead</b>';
      rows.slice(0,100).forEach(r=>html+='<div class="lead" style="margin-top:7px"><div class="row" style="justify-content:space-between"><b>'+escP(r.event_type)+'</b><span class="small">'+new Date(r.event_at).toLocaleString('id-ID')+'</span></div><div class="small" style="margin-top:4px">Lead: '+escP(r.lead_id||'-')+(r.customer?' • '+escP(r.customer):'')+'</div><div class="small">'+escP(r.product||'-')+'</div></div>');
      if(!rows.length)html+='<div class="small" style="margin-top:7px">Belum ada aktivitas.</div>';
      html+='</div>'; body.innerHTML=html;
    }catch(e){body.innerHTML='<div class="lead"><b>Gagal memuat detail</b><div class="small" style="margin-top:6px;color:#b91c1c">'+escP(e?.message||e)+'</div></div>';}
  }
  async function renderTechnician(mode){
    const body=document.getElementById('perfBody'); if(!body)return;
    body.innerHTML='<div class="small">⏳ Memuat laporan teknisi...</div>';
    try{
      const bounds=mode==='today'?localDayBounds():{start:monthStart(mode).toISOString(),end:monthEnd(mode).toISOString()};
      const x=await sb.rpc('technician_performance_summary',{p_start:bounds.start,p_end:bounds.end});
      if(x.error)throw x.error;
      let rows=x.data||[];
      const canViewAll=!!(profile?.is_management || window.isDeveloper || String(profile?.role||'').toUpperCase().includes('DEVELOPER'));
      const ownOutlet=String(profile?.outlet||'').trim().toLowerCase();
      if(!canViewAll && ownOutlet)rows=rows.filter(r=>String(r.outlet_name||'').trim().toLowerCase()===ownOutlet);
      let html='<div class="box"><div class="row" style="justify-content:space-between;align-items:center"><b>🛠️ PERFORMA TEKNISI</b><span class="small">'+escP(mode==='today'?'Hari ini':monthLabel(mode))+'</span></div><div class="small" style="margin-top:5px">Tiket servis dilaporkan terpisah dari KPI Sales.</div></div><div class="perf-list">';
      rows.forEach(r=>{html+='<div class="lead perf-person-card" style="margin-top:10px"><div class="row" style="justify-content:space-between;align-items:center"><b style="font-size:17px">🧰 '+escP(r.technician_name||'-')+'</b><span class="badge">'+escP(r.outlet_name||'-')+'</span></div><div class="perf-grid" style="margin-top:10px"><div><span>🧾 Tiket Ditugaskan</span><b>'+fmt(r.tickets_assigned)+'</b></div><div><span>✅ Selesai</span><b>'+fmt(r.tickets_completed)+'</b></div><div><span>🔒 Closing</span><b>'+fmt(r.tickets_closing)+'</b></div><div><span>⏳ Menunggu PIC</span><b>'+fmt(r.tickets_waiting)+'</b></div><div><span>🔧 Dalam Proses</span><b>'+fmt(r.tickets_in_progress)+'</b></div></div></div>';});
      if(!rows.length)html+='<div class="lead">Belum ada tiket servis pada periode ini.</div>';
      html+='</div><div style="margin-top:10px"><button class="secondary" type="button" onclick="window.perfShow(window.perfMyMode||\'month\')">← Kembali ke Performa Sales/Lead</button></div>';
      body.innerHTML=html;
    }catch(e){console.error('[HM] Technician performance',e);body.innerHTML='<div class="lead"><b>Gagal memuat laporan teknisi</b><div class="small" style="margin-top:6px;color:#b91c1c">'+escP(e?.message||e)+'</div><button class="secondary" type="button" style="margin-top:10px" onclick="window.perfTechnician(window.perfMyMode||\'month\')">↻ Coba Lagi</button></div>';}
  }
  let lastPerformanceRows=[];
  async function render(mode){
    const body=document.getElementById('perfBody'); if(!body)return;
    body.innerHTML='<div class="small">⏳ Memuat performa lead tim...</div>';
    try{
      const rows=await getFunnel(mode);
      lastPerformanceRows=rows;
      let html='<style>.perf-list{display:block}.perf-person-card{border:1px solid #e5e7eb;background:#fff}.perf-grid{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px}.perf-grid>div{background:#f8fafc;border-radius:10px;padding:10px;text-align:center}.perf-grid span{display:block;font-size:11px;color:#64748b}.perf-grid b{display:block;font-size:19px;margin-top:3px}@media(max-width:900px){.perf-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}</style>';
      html+='<div class="box"><div class="row" style="justify-content:space-between"><b>📊 PERFORMA LEAD MASING-MASING ORANG</b><span class="small">'+escP(monthLabel(mode))+'</span></div><div class="small" style="margin-top:5px">Alur: WA Masuk → Claim CS → Leads → Handover → Claim Sales → Closing Lead / Walk-in. CS Closing tetap dihitung untuk komisi, tetapi tidak ditampilkan sebagai KPI performa.</div></div>';
      html+='<div class="perf-list">';
      rows.forEach(r=>{
        html+='<div class="lead perf-person-card" style="margin-top:10px">'+
          '<div class="row" style="justify-content:space-between;align-items:center"><b style="font-size:17px">'+escP(r.employee_name)+'</b></div>'+
          '<div class="perf-grid" style="margin-top:10px">'+
          '<div><span>📲 WA Masuk</span><b>'+fmt(Number(r.wa_masuk||0))+'</b></div>'+
          '<div><span>👥 Claim CS</span><b>'+fmt(Number(r.claim_cs||0))+'</b></div>'+
          '<div><span>🗂️ Leads</span><b>'+fmt(Number(r.leads||0))+'</b></div>'+
          '<div><span>🤝 Handover</span><b>'+fmt(Number(r.handover||0))+'</b></div>'+
          '<div><span>📥 Claim Sales</span><b>'+fmt(Number(r.claim_sales||0))+'</b></div>'+
          '<div><span>🏆 Lead Closing</span><b>'+fmt(Number(r.lead_closing||0))+'</b></div>'+
          '<div><span>🚶 Walk-in Closing</span><b>'+fmt(Number(r.walkin_closing||0))+'</b></div>'+
          '<div><span>✅ Total Closing</span><b>'+fmt(Number(r.total_closing||r.sales_closing||0))+'</b></div>'+
          '<div><span>🏹 Hunter Closing</span><b>'+fmt(Number(r.hunter_closing||0))+'</b></div>'+
          '</div></div>';
      });
      if(!rows.length)html+='<div class="lead">Belum ada aktivitas lead pada periode ini.</div>';
      html+='</div>';
      body.innerHTML=html;
    }catch(e){console.error('[HM] Team lead performance',e);body.innerHTML='<div class="lead"><b>Gagal memuat Laporan Performa Tim</b><div class="small" style="margin-top:6px;color:#b91c1c">'+escP(e?.message||e)+'</div><button class="secondary" type="button" style="margin-top:10px" onclick="window.perfShow(window.perfMyMode||\'month\')">↻ Coba Lagi</button></div>';}
  }

  window.openPerformance=async function(){
    let box=document.getElementById('performance');
    if(!box){
      box=document.createElement('div');
      box.id='performance';
      box.className='box';
      const ws=document.getElementById('workspace');
      if(ws)ws.prepend(box);
    }
    box.classList.remove('hidden');
    box.innerHTML='<h3 style="margin-top:0">📊 LAPORAN PERFORMA TIM</h3>'+
      '<div class="small" style="margin-bottom:10px">Funnel lead per orang: WA/Lead yang ditangani → Qualified → Handover → Closing.</div>'+
      '<div class="row" style="flex-wrap:wrap">'+
        '<button class="secondary" id="perfMonth">📊 Bulan Ini</button>'+
        '<button class="secondary" id="perfLastMonth">↩️ Bulan Kemarin</button>'+
        '<button class="secondary" id="perfTechnician" type="button">🛠️ Performa Teknisi</button>'+
        '<button class="success" id="perfShare" type="button" onclick="window.perfShare()">📲 Share ke WhatsApp</button>'+
      '</div>' +
      '<div id="perfBody" style="margin-top:10px"></div>';
    document.getElementById('perfMonth').onclick=function(){window.perfMyMode='month';render('month');};
    document.getElementById('perfLastMonth').onclick=function(){window.perfMyMode='last_month';render('last_month');};
    document.getElementById('perfTechnician').onclick=function(){renderTechnician(window.perfMyMode||'month');};
    window.perfTechnician=renderTechnician;
    window.perfMyMode='month';
    await render('month');
  };
  window.perfShare=async function(){
    const shareButton=document.getElementById('perfShare');
    const originalLabel=shareButton?.textContent||'📲 Share ke WhatsApp';
    if(shareButton){shareButton.disabled=true;shareButton.textContent='⏳ Menyiapkan laporan...';}
    try{
    // Siapkan laporan terlebih dahulu, lalu navigasikan tab aktif langsung ke WhatsApp.
    // Menggunakan tab about:blank sering meninggalkan halaman kosong pada browser mobile/iOS.
    // Jalankan laporan bulanan dan harian berurutan agar tombol Share tidak memicu dua rangkaian query berat bersamaan.
    const monthRows=await getFunnel('month');
    const todayRows=await getFunnel('today');
    const normalize=source=>source.map(r=>({
      name:String(r.employee_name||'-'),outlet:String(r.outlet||r.outlet_name||'-'),
      wa:Number(r.wa_masuk||0),leads:Number(r.leads||0),leadClosing:Number(r.lead_closing||0),walkin:Number(r.walkin_closing||0),claim:Number(r.claim_cs||0),handover:Number(r.handover||0),claimSales:Number(r.claim_sales||0),
      cs:Number(r.cs_closing||0),sales:Number(r.total_closing||r.sales_closing||0),hunter:Number(r.hunter_closing||0)
    }));
    const month=normalize(monthRows),today=normalize(todayRows),NL=String.fromCharCode(10);
    const blank=()=>({wa:0,leads:0,leadClosing:0,walkin:0,claim:0,handover:0,claimSales:0,cs:0,sales:0,hunter:0});
    const sum=rs=>rs.reduce((a,r)=>{['wa','leads','leadClosing','walkin','claim','handover','claimSales','cs','sales','hunter'].forEach(k=>a[k]+=Number(r[k]||0));return a;},blank());
    const active=r=>r.wa||r.leads||r.claim||r.handover||r.claimSales||r.cs||r.sales||r.hunter;
    const outletNames=[...new Set([...today,...month].map(r=>r.outlet).filter(x=>x&&x!=='-'))];
    const metrics=t=>{
      const lines=[];
      if(t.wa)lines.push('📲 WA Masuk: '+fmt(t.wa));
      if(t.claim)lines.push('👥 Claim CS: '+fmt(t.claim));
      if(t.leads)lines.push('🗂️ Leads: '+fmt(t.leads));
      if(t.handover)lines.push('🤝 Handover: '+fmt(t.handover));
      if(t.claimSales)lines.push('📥 Claim Sales: '+fmt(t.claimSales));
      if(t.leadClosing)lines.push('🏆 Lead Closing: '+fmt(t.leadClosing));
      if(t.walkin)lines.push('🚶 Walk-in Closing: '+fmt(t.walkin));
      if(t.sales)lines.push('✅ Total Closing: '+fmt(t.sales));
      if(t.hunter)lines.push('🏹 Hunter: '+fmt(t.hunter));
      return (lines.length?lines.join(NL):'Belum ada aktivitas')+NL;
    };
    const personLines=rs=>{
      const activeRows=rs.filter(active).sort((a,b)=>(b.wa+b.claim+b.leads+b.handover+b.claimSales+b.leadClosing+b.walkin+b.sales+b.hunter)-(a.wa+a.claim+a.leads+a.handover+a.claimSales+a.leadClosing+a.walkin+a.sales+a.hunter));
      if(!activeRows.length)return 'Belum ada aktivitas'+NL;
      return activeRows.map(r=>{
        const lines=['👤 *'+r.name+'*'];
        if(r.wa)lines.push('📲 WA Masuk: '+fmt(r.wa));
        if(r.claim)lines.push('👥 Claim CS: '+fmt(r.claim));
        if(r.leads)lines.push('🗂️ Leads: '+fmt(r.leads));
        if(r.handover)lines.push('🤝 Handover: '+fmt(r.handover));
        if(r.claimSales)lines.push('📥 Claim Sales: '+fmt(r.claimSales));
        if(r.leadClosing)lines.push('🏆 Lead Closing: '+fmt(r.leadClosing));
        if(r.walkin)lines.push('🚶 Walk-in Closing: '+fmt(r.walkin));
        if(r.sales)lines.push('✅ Total Closing: '+fmt(r.sales));
        if(r.hunter)lines.push('🏹 Hunter: '+fmt(r.hunter));
        return lines.join(NL);
      }).join(NL+NL)+NL;
    };
    let message='📊 *LAPORAN PERFORMA TIM — HELLO MAJESTY*'+NL+
      '📅 Tanggal: *'+new Date().toLocaleDateString('id-ID')+'*'+NL+
      '📈 Akumulasi: *'+monthLabel('month')+'*'+NL+
      '━━━━━━━━━━━━━━'+NL+'🗓️ *1. PERFORMA HARI INI*'+NL+NL;
    outletNames.forEach(outlet=>{
      const rs=today.filter(r=>r.outlet===outlet);
      if(!rs.some(active))return;
      message+='🏪 *'+outlet.toUpperCase()+'*'+NL+metrics(sum(rs))+NL+'👥 *RINCIAN PER ORANG*'+NL+personLines(rs)+NL;
    });
    if(!today.some(active))message+='Belum ada aktivitas hari ini.'+NL+NL;
    message+='━━━━━━━━━━━━━━'+NL+'📅 *2. AKUMULASI BULAN BERJALAN*'+NL+NL;
    outletNames.forEach(outlet=>{
      const rs=month.filter(r=>r.outlet===outlet);
      if(!rs.some(active))return;
      message+='🏪 *'+outlet.toUpperCase()+'*'+NL+metrics(sum(rs))+NL+'👥 *RINCIAN PER ORANG*'+NL+personLines(rs)+NL;
    });
    message+='📊 *TOTAL SEMUA OUTLET — BULAN INI*'+NL+metrics(sum(month))+NL+
      '━━━━━━━━━━━━━━'+NL+'*Hello Majesty*'+NL+'*Management System*'+NL+'*Built on Trust*';
    const waUrl='https://wa.me/?text='+encodeURIComponent(message);
    window.location.assign(waUrl);
    }catch(err){
      console.error('[HM] Share performance report failed',err);
      const body=document.getElementById('perfBody');
      if(body)body.innerHTML='<div class="lead"><b>Gagal menyiapkan laporan WhatsApp</b><div class="small" style="margin-top:6px;color:#b91c1c">'+escP(err?.message||err||'Koneksi ke database gagal')+'</div><button class="secondary" type="button" style="margin-top:10px" onclick="window.perfShow(window.perfMyMode||\'month\')">↻ Coba Lagi</button></div>';
    }finally{
      if(shareButton){shareButton.disabled=false;shareButton.textContent=originalLabel;}
    }
  };

  window.hmOpenIndividualRanking=async function(){
    const roles=typeof getActiveRoles==='function'?getActiveRoles():[];
    const rawRole=String(profile?.role||'').trim().toUpperCase().replace(/_/g,' ');
    const allowed=!!profile?.is_management||roles.includes('MANAGEMENT')||roles.includes('FASILITATOR')||rawRole==='FASILITATOR'||rawRole.includes('MANAGEMENT');
    if(!allowed){alert('Ranking Individu hanya tersedia untuk Management dan Facilitator.');return;}
    // Buka melalui mekanisme panel inline yang sama dengan Laporan Performa Tim.
    // Menu utama memakai hmMenuPanel; membuka #performance langsung di workspace
    // membuat panel putih kosong pada mobile.
    if(typeof window.hmOpenPerformanceInline!=='function')throw new Error('Panel performa inline belum siap dimuat.');
    await window.hmOpenPerformanceInline();
    let host=document.getElementById('performance');
    if(!host)throw new Error('Panel performa belum tersedia.');
    host.classList.remove('hidden');
    host.innerHTML='<h3 style="margin-top:0">🏆 RANKING INDIVIDU</h3><div class="small">Peringkat berdasarkan kontribusi aktual pada periode berjalan. Data historis tidak diubah.</div><div class="row" style="margin:12px 0;gap:7px"><select id="hmRankRegion" style="flex:1;min-width:130px"><option value="JATIM">HELLO MAJESTY JATIM</option><option value="BALI">HELLO MAJESTY BALI</option><option value="ALL">Gabungan</option></select><select id="hmRankMetric" style="flex:1;min-width:130px"><option value="handover">CS • Handover</option><option value="total_closing">Sales • Total Closing</option><option value="walkin_closing">Walk-in Closing</option></select><select id="hmRankPeriod" style="flex:1;min-width:130px"><option value="month">Bulan Ini</option><option value="last_month">Bulan Kemarin</option></select></div><div id="hmRankBody"><div class="small">Memuat ranking…</div></div>';
    const region=document.getElementById('hmRankRegion'),metric=document.getElementById('hmRankMetric'),period=document.getElementById('hmRankPeriod'),body=document.getElementById('hmRankBody');
    const renderRank=async()=>{
      body.innerHTML='<div class="small">⏳ Memuat ranking…</div>';
      try{
        const rows=await getFunnel(period.value);
        const selected=region.value, key=metric.value;
        const isJatim=o=>String(o||'').trim().toUpperCase()==='HELLO MAJESTY JATIM';
        const isBali=o=>String(o||'').trim().toUpperCase()==='HELLO MAJESTY BALI';
        const filtered=rows.filter(r=>selected==='ALL'||(selected==='JATIM'?isJatim(r.outlet):isBali(r.outlet)));
        const people=new Map();
        filtered.forEach(r=>{
          const name=String(r.employee_name||'').trim();if(!name||name==='-')return;
          const roleKey=key==='handover'?'handover':key==='walkin_closing'?'walkin_closing':'total_closing';
          const value=Number(r[roleKey]||0);
          const old=people.get(name)||{name,value:0};
          old.value+=value;people.set(name,old);
        });
        const sorted=[...people.values()].filter(r=>r.value>0).sort((a,b)=>b.value-a.value||a.name.localeCompare(b.name,'id'));
        const label=key==='handover'?'Handover berhasil':key==='walkin_closing'?'Walk-in Closing':'Total Closing';
        body.innerHTML='<div class="small" style="margin:4px 0 10px">'+escP(region.options[region.selectedIndex].text)+' • '+escP(period.value==='month'?monthLabel('month'):monthLabel('last_month'))+' • Urut berdasarkan '+label+'</div>'+
          (sorted.length?sorted.map((r,i)=>'<div class="lead" style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin:7px 0"><div><b>'+(i+1)+'. '+escP(r.name)+'</b><div class="small">'+(i===0&&r.value>0?'Peringkat tertinggi':'Kontribusi '+label.toLowerCase())+'</div></div><div style="font-size:22px;font-weight:850">'+fmt(r.value)+'</div></div>').join(''):'<div class="lead">Belum ada aktivitas pada periode ini.</div>')+
          '<div class="small" style="margin-top:10px">Catatan: Walk-in ditampilkan terpisah dari Closing Lead. Data Bali hanya dibaca untuk laporan; tidak ada perubahan pada tim, izin, atribusi, atau operasional Bali.</div>';
      }catch(e){body.innerHTML='<div class="lead"><b>Ranking gagal dimuat</b><div class="small">'+escP(e?.message||e)+'</div></div>';}
    };
    [region,metric,period].forEach(el=>el.addEventListener('change',renderRank));
    await renderRank();
    host.scrollIntoView({behavior:'smooth',block:'start'});
  };

  window.perfShow=render;
  window.perfPerson=showPerson;
})();