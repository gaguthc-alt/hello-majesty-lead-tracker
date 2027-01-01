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
      // Laba Bali dan Jatim dibaca langsung dari Accurate.
      // Bali memakai akun margin Plaza (410105); Jatim menjumlahkan empat akun margin konsinyasi.
      const dateKey=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
      const startDate=dateKey(start);
      const endDate=dateKey(new Date(end.getFullYear(),end.getMonth(),end.getDate()-1));
      const outlets=[
        {card:'Hello Majesty Bali',sources:[
          {outlet:'Majesty Plaza iPhone',accurateAccountNo:'410105'}
        ]},
        {card:'Hello Majesty Jatim',sources:[
          {outlet:'Majesty Refill Phone',accurateAccountNo:'410201'},
          {outlet:'Majesty Space',accurateAccountNo:'410301'},
          {outlet:'Majesty Cell',accurateAccountNo:'410302'},
          {outlet:'Majesty Store',accurateAccountNo:'410303'}
        ]}
      ];
      const fmtDate=value=>{const parts=value.split('-');return parts[2]+'/'+parts[1]+'/'+parts[0];};
      const accurateResult=await sb.functions.invoke('accurate-sync',{body:{
        action:'get_accurate_pl_account_amount',
        from_date:fmtDate(startDate),
        to_date:fmtDate(endDate)
      }});
      if(accurateResult.error)throw accurateResult.error;
      const accurateData=accurateResult.data;
      if(accurateData?.ok!==true)throw new Error(accurateData?.accurate_error||accurateData?.error||'Data laba rugi Accurate tidak tersedia.');
      const plRows=Array.isArray(accurateData.response?.d)?accurateData.response.d:[];
      if(!plRows.length)throw new Error('Accurate tidak mengirim rincian akun laba rugi untuk periode '+startDate+' s/d '+endDate+'.');
      const readAccurateSources=card=>{
        const region=outlets.find(x=>x.card===card);
        if(!region)throw new Error('Konfigurasi akun Accurate untuk '+card+' tidak ditemukan.');
        return region.sources.map(source=>{
          const row=plRows.find(x=>String(x?.accountNo||'').trim()===source.accurateAccountNo&&!x.isParent);
          if(!row)throw new Error('Akun Accurate '+source.accurateAccountNo+' ('+source.outlet+') tidak ditemukan pada laporan laba rugi.');
          const amount=Number(row.amount);
          if(!Number.isFinite(amount))throw new Error('Nominal akun Accurate '+source.accurateAccountNo+' tidak valid.');
          return {outlet:source.outlet,accurateAccountNo:source.accurateAccountNo,profit:amount};
        });
      };
      const baliValues=readAccurateSources('Hello Majesty Bali');
      const jatimValues=readAccurateSources('Hello Majesty Jatim');
      const baliProfit=baliValues.reduce((sum,row)=>sum+row.profit,0);
      const jatimProfit=jatimValues.reduce((sum,row)=>sum+row.profit,0);
      console.info('[HM] Target Area profit sources',{period:{startDate,endDate},bali:baliValues,profitBali:baliProfit,jatim:jatimValues,profitJatim:jatimProfit,source:accurateData.source});
      map['Hello Majesty Bali']={...(map['Hello Majesty Bali']||{units:0,omzet:0}),profit:baliProfit};
      map['Hello Majesty Jatim']={...(map['Hello Majesty Jatim']||{units:0,omzet:0}),profit:jatimProfit};
    }
    return map;
  }

  function outletCard(o,s){
    const closingTarget=Number(o.closing_target||0),closingActual=Number(s.units||0);
    const profitTarget=Number(o.nominal_target||0),profitActual=Number(s.profit||0);
    const waTarget=Number(o.wa_target||0),waActual=Number(o.wa_actual||0);
    const handoverTarget=Number(o.qualified_target||0),handoverActual=Number(o.handover_actual||0);
    const metrics=[
      {label:'📲 LEADS',actual:waActual,target:waTarget,percent:pct(waActual,waTarget)},
      {label:'🤝 Handover',actual:handoverActual,target:handoverTarget,percent:pct(handoverActual,handoverTarget)},
      {label:'🏆 Closing',actual:closingActual,target:closingTarget,percent:pct(closingActual,closingTarget)},
      {label:'📈 Target Laba',actual:profitActual,target:profitTarget,percent:pct(profitActual,profitTarget),money:true}
    ];
    const allAchieved=metrics.every(m=>m.target>0&&m.percent>=100);
    const checks=metrics.map(m=>m.label.replace(/^.*?\s/,'')+' '+(m.target>0&&m.percent>=100?'✓':'✗')).join(' · ');
    const rewardName=escP(o.bonus_label||'Reward Target Area');
    const rewardAmount=Number(o.bonus_amount||0);
    const stat=m=>'<div class="stat"><div class="small">'+m.label+'</div><div class="num">'+(m.money?'Rp'+fmt(m.actual):fmt(m.actual)+' / '+fmt(m.target))+'</div><div class="small">'+(m.money?'Target Rp'+fmt(m.target)+' · ':'')+m.percent+'%</div></div>';
    return '<div class="lead" style="padding:18px">'+
      '<b style="display:block;font-size:20px;margin-bottom:14px">'+escP(o.outlet||'-').toUpperCase()+'</b>'+
      '<div class="stats" style="grid-template-columns:repeat(2,minmax(0,1fr));gap:12px">'+metrics.map(stat).join('')+'</div>'+
      '<div class="box" style="margin-top:14px;background:'+(allAchieved?'#ecfdf3':'#fffbeb')+';border:1px solid '+(allAchieved?'#16a36a':'#d6a23b')+'">'+
        '<b style="font-size:18px">'+(allAchieved?'🎉 REWARD TERCAPAI':'⏳ REWARD BELUM TERCAPAI')+'</b>'+
        '<div class="small" style="margin-top:8px">Syarat: seluruh target wajib mencapai minimal 100%.</div>'+
        '<div style="margin-top:8px">'+checks+'</div>'+
        '<hr style="border:0;border-top:1px solid '+(allAchieved?'#9adbb9':'#ead38a')+';margin:12px 0">'+
        '<div class="small">🎁 Reward: '+rewardName+'</div>'+
        '<div style="font-size:26px;font-weight:850;margin-top:5px">Rp'+fmt(rewardAmount)+'</div>'+
        '<div class="small" style="margin-top:5px">'+(allAchieved?'Reward berhak diterima karena seluruh target tercapai.':'Reward belum dapat diterima sebelum seluruh target tercapai.')+'</div>'+
      '</div>'+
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
    const cacheKey=[profile?.user_id||profile?.id||profile?.name||'user',profile?.outlet||'',(typeof getActiveRoles==='function'?getActiveRoles():[]).join(','),start,end].join('|');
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
    const organizationForOutlet=name=>{const n=String(name||'').trim().toLowerCase();if(n==='majesty plaza iphone'||n==='hello majesty bali')return 'Hello Majesty Bali';if(['majesty refill phone','majesty space','majesty cell','majesty store','majesty gadget','hello majesty jatim'].includes(n))return 'Hello Majesty Jatim';return String(name||'-').trim()||'-';};
    // Semua outlet operasional dihitung pada organisasi area; Central Stock tidak memiliki outlet organisasi dan tidak masuk laporan.
    let rows=(x.data||[]).map(r=>({...r,outlet:organizationForOutlet(r.outlet)}));
    // Non-management users hanya melihat performa outlet/divisinya sendiri; jangan tampilkan tim Refill lintas outlet.
    const canViewAll=!!(profile?.is_management || window.isDeveloper || (typeof getActiveRoles==='function'&&getActiveRoles().some(r=>String(r).includes('DEVELOPER'))));
    // RPC scoped sudah membatasi outlet berdasarkan profil utama + penugasan lintas unit.
    // Jangan filter ulang berdasarkan outlet utama, karena satu orang dapat memiliki role berbeda di unit tugas lain.
    const activePerfRoles=typeof getActiveRoles==='function'?getActiveRoles().map(r=>String(r).trim().toUpperCase()):[];
    const sourceScoped=activePerfRoles.includes('CONTENT CREATOR'); // Facilitator dengan scope AREA melihat seluruh tim area, termasuk auxiliary dan walk-in.
    const auxResult=sourceScoped?{data:[],error:null}:await sb.rpc('team_performance_auxiliary_by_area',{p_start:start,p_end:end});
    if(auxResult.error)throw auxResult.error;
    const auxiliaryRows=(auxResult.data||[]).map(r=>({...r,outlet:organizationForOutlet(r.outlet)}));
    const hunterRows=auxiliaryRows.filter(r=>Number(r.hunter_closing||0)>0)
      .flatMap(r=>Array.from({length:Number(r.hunter_closing||0)},()=>({employee_name:r.employee_name,outlet:r.outlet})));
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
    // KPI Leads hanya menghitung Lead yang sudah didaftarkan CS ke Lead Tracker.
    // Percakapan WhatsApp yang belum didaftarkan tidak masuk KPI Leads.
    const closingResult=sourceScoped?{data:[],error:null}:await sb.rpc('team_closing_breakdown_by_outlet_scoped',{p_start:start,p_end:end});
    if(closingResult.error)throw closingResult.error;
    const extra=new Map();
    if(sourceScoped)result.forEach(r=>{r.leads=Number(r.claim_cs||0);r.total_closing=Number(r.sales_closing||0);r.lead_closing=Number(r.sales_closing||0);r.walkin_closing=0;r.unlinked_closing=0;});
    const getExtra=(name,outlet)=>{const k=String(name||'-').trim().toLowerCase()+'|'+String(outlet||'-').trim().toLowerCase();if(!extra.has(k))extra.set(k,{leads:0,lead_closing:0,walkin_closing:0,unlinked_closing:0,total_closing:0});return extra.get(k);};
    auxiliaryRows.forEach(r=>{
      if(Number(r.leads||0)>0)getExtra(r.employee_name,r.outlet).leads=Number(r.leads||0);
    });
    (closingResult.data||[]).forEach(r=>{const x=getExtra(r.employee_name,organizationForOutlet(r.outlet));x.lead_closing=Number(r.lead_closing||0);x.walkin_closing=Number(r.walkin_closing||0);x.unlinked_closing=Number(r.unlinked_closing||0);x.total_closing=Number(r.total_closing||0);});
    const byKey=new Map(result.map(r=>[String(r.employee_name||'-').trim().toLowerCase()+'|'+String(r.outlet||'-').trim().toLowerCase(),r]));
    extra.forEach((v,k)=>{const r=byKey.get(k);if(r)Object.assign(r,v);else{const [employee_name,outlet]=k.split('|');const row={employee_name,outlet,claim_cs:0,handover:0,claim_sales:0,cs_closing:0,sales_closing:0,hunter_closing:0,...v};result.push(row);}});
    // Hasil akhir sudah dikelompokkan per orang dan organisasi area.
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
      // Server RPC enforces role and AREA scope; profile.outlet must not narrow a Fasilitator's area view.
      // Business Leader receives the management-wide view.
      const canViewAll=!!(profile?.is_management || window.isDeveloper || (typeof getActiveRoles==='function'&&getActiveRoles().some(r=>['DEVELOPER','DEVELOPER APLIKASI','BUSINESS LEADER','MANAGEMENT'].includes(String(r).trim().toUpperCase()))));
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
    body.innerHTML='<div class="small">⏳ Memuat performa...</div>';
    try{
      const viewerRoles=typeof getActiveRoles==='function'?getActiveRoles().map(r=>String(r).trim().toUpperCase()):[];
      const isManagementViewer=!!profile?.is_management||viewerRoles.some(r=>['MANAGEMENT','BUSINESS LEADER','DEVELOPER','DEVELOPER APLIKASI'].includes(r));
      const isFacilitatorViewer=viewerRoles.includes('FASILITATOR')&&!isManagementViewer;
      if(isManagementViewer){
        const bounds=mode==='today'?localDayBounds():{start:monthStart(mode).toISOString(),end:monthEnd(mode).toISOString()};
        const [report,assignments]=await Promise.all([
          sb.rpc('hm_facilitator_content_funnel_detail_v1',{p_start:bounds.start,p_end:bounds.end,p_creator:null}),
          sb.rpc('hm_management_facilitator_assignments_v1')
        ]);
        if(report.error)throw report.error;
        if(assignments.error)throw assignments.error;
        const detail=report.data||[];
        const links=assignments.data||[];
        const groups=new Map();
        links.forEach(x=>{
          const id=x.facilitator_user_id,facilitator=x.facilitator_name||'Fasilitator';
          if(!groups.has(id))groups.set(id,{id,name:facilitator,creators:new Set()});
          groups.get(id).creators.add(String(x.content_creator_name||'').trim());
        });
        const stages=['WA BELUM MENJADI LEAD','LEAD TERDAFTAR','CLAIM CS','HANDOVER','CLAIM SALES','CLOSING'];
        const stageMatch={
          'WA BELUM MENJADI LEAD':r=>!r.lead_id,
          'LEAD TERDAFTAR':r=>!!r.lead_id,
          'CLAIM CS':r=>!!(r.cs_claim_by||r.wa_claim_by),
          'HANDOVER':r=>!!r.handover_by,
          'CLAIM SALES':r=>!!r.sales_claim_by,
          'CLOSING':r=>!!r.closing_at
        };
        const count=(name,status)=>detail.filter(r=>String(r.creator_name||'').trim().toLowerCase()===name.toLowerCase()&&stageMatch[status](r)).length;
        let html='<style>.perf-source-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}.perf-source-grid>div{background:#f8fafc;border-radius:10px;padding:10px;text-align:center}.perf-source-grid span{display:block;font-size:11px;color:#64748b}.perf-source-grid b{display:block;font-size:19px;margin-top:3px}@media(max-width:700px){.perf-source-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}</style>';
        html+='<div class="box"><div class="row" style="justify-content:space-between"><b>🧭 MONITORING SELURUH FASILITATOR</b><span class="small">'+escP(monthLabel(mode))+'</span></div><div class="small" style="margin-top:6px">Management dapat melihat seluruh Fasilitator, sumber Content Creator yang ditugaskan, dan keterlibatan tim pada setiap tahap.</div></div>';
        [...groups.values()].sort((a,b)=>a.name.localeCompare(b.name)).forEach(group=>{
          html+='<div class="lead" style="margin-top:12px"><b style="font-size:18px">🧑‍💼 '+escP(group.name)+'</b>';
          [...group.creators].sort((a,b)=>a.localeCompare(b)).forEach(name=>{
            const rows=detail.filter(r=>String(r.creator_name||'').trim().toLowerCase()===name.toLowerCase());
            html+='<div class="lead perf-person-card" style="margin-top:9px"><b style="font-size:16px">🎬 '+escP(name)+'</b><div class="perf-source-grid" style="margin-top:9px">';
            stages.forEach(status=>{html+='<div><span>'+escP(status)+'</span><b>'+fmt(count(name,status))+'</b></div>';});
            html+='</div><div style="margin-top:12px;padding-top:9px;border-top:1px solid #e2e8f0"><b style="font-size:13px">👥 KETERLIBATAN TIM</b><div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:7px">';
            [['CS CLAIM',r=>r.cs_claim_by||r.wa_claim_by],['HANDOVER',r=>r.handover_by],['SALES CLAIM',r=>r.sales_claim_by],['CLOSING',r=>r.closing_by]].forEach(([role,getActor])=>{
              const actors=new Map();rows.forEach(r=>{const actor=String(getActor(r)||'').trim();if(actor&&actor!=='-'&&actor.toLowerCase()!=='null')actors.set(actor,(actors.get(actor)||0)+1);});
              const names=[...actors.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([actor,total])=>escP(actor)+' ('+fmt(total)+')');
              html+='<div style="background:#f8fafc;border-radius:9px;padding:9px"><span style="display:block;font-size:11px;color:#64748b">'+role+'</span><div style="font-size:13px;font-weight:600;margin-top:4px">'+(names.length?names.join(', '):'Belum ada aktivitas')+'</div></div>';
            });
            html+='</div></div></div>';
          });
          html+='</div>';
        });
        if(!groups.size)html+='<div class="lead">Belum ada penugasan Fasilitator aktif.</div>';
        body.innerHTML=html;
        lastPerformanceRows=[];
        return;
      }
      if(isFacilitatorViewer){
        const bounds=mode==='today'?localDayBounds():{start:monthStart(mode).toISOString(),end:monthEnd(mode).toISOString()};
        const result=await sb.rpc('hm_facilitator_content_funnel_detail_v1',{p_start:bounds.start,p_end:bounds.end,p_creator:null});
        if(result.error)throw result.error;
        const detail=result.data||[];
        const creators=[...new Set(detail.map(r=>String(r.creator_name||'').trim()).filter(Boolean))].sort();
        const stages=['WA BELUM MENJADI LEAD','LEAD TERDAFTAR','CLAIM CS','HANDOVER','CLAIM SALES','CLOSING'];
        // KPI are independent indicators, not mutually exclusive funnel buckets.
        // A conversation can be claimed by CS and still not have a registered Lead.
        const stageMatch={
          'WA BELUM MENJADI LEAD':r=>!r.lead_id,
          'LEAD TERDAFTAR':r=>!!r.lead_id,
          'CLAIM CS':r=>!!r.cs_claim_by,
          'HANDOVER':r=>!!r.handover_by,
          'CLAIM SALES':r=>!!r.sales_claim_by,
          'CLOSING':r=>!!r.closing_at
        };
        const count=(name,status)=>detail.filter(r=>String(r.creator_name||'').trim()===name&&stageMatch[status](r)).length;
        let html='<style>.perf-source-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}.perf-source-grid>div{background:#f8fafc;border-radius:10px;padding:10px;text-align:center}.perf-source-grid span{display:block;font-size:11px;color:#64748b}.perf-source-grid b{display:block;font-size:19px;margin-top:3px}@media(max-width:700px){.perf-source-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}</style>';
        html+='<div class="box"><div class="row" style="justify-content:space-between"><b>🎯 PENGAWALAN FUNNEL SUMBER CONTENT CREATOR</b><span class="small">'+escP(monthLabel(mode))+'</span></div><div class="small" style="margin-top:6px">Menampilkan hanya sumber Content Creator yang ditugaskan kepada Anda. Pantau pergerakan dari WA masuk hingga closing.</div></div>';
        creators.forEach(name=>{
          html+='<div class="lead perf-person-card" style="margin-top:10px"><b style="font-size:17px">🎬 '+escP(name)+'</b><div class="perf-source-grid" style="margin-top:10px">';
          stages.forEach(status=>{html+='<div><span>'+escP(status)+'</span><b>'+fmt(count(name,status))+'</b></div>';});
          html+='</div>';
          const roleDefs=[
            ['CS CLAIM',r=>r.cs_claim_by||r.wa_claim_by],
            ['HANDOVER',r=>r.handover_by],
            ['SALES CLAIM',r=>r.sales_claim_by],
            ['CLOSING',r=>r.closing_by]
          ];
          html+='<div style="margin-top:12px;padding-top:10px;border-top:1px solid #e2e8f0"><b style="font-size:13px">👥 KETERLIBATAN TIM</b><div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:8px">';
          roleDefs.forEach(([role,getActor])=>{
            const actors=new Map();
            detail.filter(r=>String(r.creator_name||'').trim()===name).forEach(r=>{
              const actor=String(getActor(r)||'').trim();
              if(actor&&actor!=='-'&&actor.toLowerCase()!=='null')actors.set(actor,(actors.get(actor)||0)+1);
            });
            const names=[...actors.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([actor,total])=>escP(actor)+' ('+fmt(total)+')');
            html+='<div style="background:#f8fafc;border-radius:9px;padding:9px"><span style="display:block;font-size:11px;color:#64748b">'+role+'</span><div style="font-size:13px;font-weight:600;margin-top:4px">'+(names.length?names.join(', '):'Belum ada aktivitas')+'</div></div>';
          });
          html+='</div></div></div>';
        });
        if(!creators.length)html+='<div class="lead" style="margin-top:10px">Belum ada aktivitas dari sumber Content Creator yang ditugaskan pada periode ini.</div>';
        body.innerHTML=html;
        lastPerformanceRows=[];
        return;
      }
      const rows=await getFunnel(mode);
      lastPerformanceRows=rows;
      let html='<style>.perf-list{display:block}.perf-person-card{border:1px solid #e5e7eb;background:#fff}.perf-grid{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px}.perf-grid>div{background:#f8fafc;border-radius:10px;padding:10px;text-align:center}.perf-grid span{display:block;font-size:11px;color:#64748b}.perf-grid b{display:block;font-size:19px;margin-top:3px}@media(max-width:900px){.perf-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}</style>';
      html+='<div class="box"><div class="row" style="justify-content:space-between"><b>📊 PERFORMA LEAD MASING-MASING ORANG</b><span class="small">'+escP(monthLabel(mode))+'</span></div><div class="small" style="margin-top:5px">Alur KPI: Leads terdaftar CS → Handover → Closing Lead / Walk-in. Claim CS dan Claim Sales tetap ditampilkan sebagai aktivitas proses. CS Closing tetap dihitung untuk komisi, tetapi tidak ditampilkan sebagai KPI performa.</div></div>';
      html+='<div class="perf-list">';
      rows.forEach(r=>{
        html+='<div class="lead perf-person-card" style="margin-top:10px">'+
          '<div class="row" style="justify-content:space-between;align-items:center"><b style="font-size:17px">'+escP(r.employee_name)+'</b></div>'+
          '<div class="perf-grid" style="margin-top:10px">'+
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
    }catch(e){console.error('[HM] Team lead performance',e);body.innerHTML='<div class="lead"><b>Gagal memuat Laporan Performa</b><div class="small" style="margin-top:6px;color:#b91c1c">'+escP(e?.message||e)+'</div><button class="secondary" type="button" style="margin-top:10px" onclick="window.perfShow(window.perfMyMode||\'month\')">↻ Coba Lagi</button></div>';}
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
    box.innerHTML='<h3 style="margin-top:0">📊 LAPORAN PERFORMA</h3>'+
      '<div class="small" style="margin-bottom:10px">Funnel per orang: Leads → Handover → Closing.</div>'+
      '<div class="row" style="flex-wrap:wrap">'+
        '<button class="secondary" id="perfMonth">📊 Bulan Ini</button>'+
        '<button class="secondary" id="perfLastMonth">↩️ Bulan Kemarin</button>'+
        '<button class="secondary" id="perfTechnician" type="button">🛠️ Performa Teknisi</button>'+
        '<button class="secondary" id="perfCreatorFunnel" type="button" onclick="window.perfCreatorFunnel()">🧭 Funnel Content Creator</button>'+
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
  window.perfCreatorFunnel=async function(){
    const body=document.getElementById('perfBody'); if(!body)return;
    const mode=window.perfMyMode||'month';
    const bounds=mode==='today'?localDayBounds():{start:monthStart(mode).toISOString(),end:monthEnd(mode).toISOString()};
    body.innerHTML='<div class="small">⏳ Menelusuri perjalanan WA sampai closing...</div>';
    try{
      const x=await sb.rpc('hm_facilitator_content_funnel_detail_v1',{p_start:bounds.start,p_end:bounds.end,p_creator:null});
      if(x.error)throw x.error;
      const rows=x.data||[];
      const creators=[...new Set(rows.map(r=>String(r.creator_name||'').trim()).filter(Boolean))].sort();
      const stages=['WA BELUM MENJADI LEAD','LEAD TERDAFTAR','CLAIM CS','HANDOVER','CLAIM SALES','CLOSING'];
      const countStage=s=>rows.filter(r=>r.funnel_status===s).length;
      let html='<div class="row" style="justify-content:space-between;align-items:center"><button class="secondary" type="button" onclick="window.perfShow(window.perfMyMode||\'month\')">← Kembali</button><b>🧭 FUNNEL CONTENT CREATOR</b></div>';
      html+='<style>.creator-funnel-metrics{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;margin-top:12px}.creator-funnel-metrics>div{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:12px;min-width:0}.creator-funnel-metrics span{display:block;font-size:12px;color:#475569;line-height:1.35}.creator-funnel-metrics b{display:block;font-size:22px;color:#0f172a;margin-top:5px}.creator-summary-card{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:13px;margin-top:10px}.creator-summary-card h4{margin:0 0 10px;font-size:16px}.creator-history-card{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:12px;margin-top:9px}.creator-history-line{font-size:13px;line-height:1.55;color:#334155;margin-top:5px;overflow-wrap:anywhere}@media(min-width:700px){.creator-funnel-metrics{grid-template-columns:repeat(4,minmax(0,1fr))}}</style>';
      html+='<div class="box" style="margin-top:10px"><div class="small" style="line-height:1.6">Perjalanan WA masuk pada periode '+escP(mode==='today'?'hari ini':monthLabel(mode))+'. Setiap percakapan ditelusuri ke lead, petugas CS, Sales, dan transaksi closing.</div><div class="creator-funnel-metrics">';
      const totalMetrics=[['📲 WA Masuk',rows.length],['⏳ WA Belum di-Claim CS',rows.filter(r=>!r.cs_claim_by&&!r.wa_claim_by).length],['🟠 WA Belum Menjadi Lead',rows.filter(r=>!r.lead_id).length],['🗂️ Lead Terdaftar',rows.filter(r=>!!r.lead_id).length],['👥 Sudah di-Claim CS',rows.filter(r=>!!(r.cs_claim_by||r.wa_claim_by)).length],['🤝 Handover',rows.filter(r=>!!r.handover_by).length],['📥 Claim Sales',rows.filter(r=>!!r.sales_claim_by).length],['🏆 Closing',rows.filter(r=>!!r.closing_at).length]];
      totalMetrics.forEach(([label,value])=>html+='<div><span>'+label+'</span><b>'+fmt(value)+'</b></div>');
      html+='</div></div>';
      html+='<div class="box"><b>📊 Ringkasan per Sumber Content Creator</b>';
      creators.forEach(name=>{
        const a=rows.filter(r=>String(r.creator_name||'').trim()===name);
        const vals=[['WA Masuk',a.length],['Belum di-Claim CS',a.filter(r=>!r.cs_claim_by&&!r.wa_claim_by).length],['Belum Menjadi Lead',a.filter(r=>!r.lead_id).length],['Lead Terdaftar',a.filter(r=>!!r.lead_id).length],['Sudah di-Claim CS',a.filter(r=>!!(r.cs_claim_by||r.wa_claim_by)).length],['Handover',a.filter(r=>!!r.handover_by).length],['Claim Sales',a.filter(r=>!!r.sales_claim_by).length],['Closing',a.filter(r=>!!r.closing_at).length]];
        html+='<div class="creator-summary-card"><h4>🎬 '+escP(name)+'</h4><div class="creator-funnel-metrics" style="margin-top:0">';
        vals.forEach(([label,value])=>html+='<div><span>'+label+'</span><b>'+fmt(value)+'</b></div>');
        html+='</div></div>';
      });
      html+='</div><div class="box"><b>🔎 Riwayat setiap percakapan</b>';
      rows.forEach(r=>{
        html+='<div class="creator-history-card"><div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap"><b>'+escP(r.customer_name||'Pelanggan')+'</b><span class="badge">'+escP(r.funnel_status)+'</span></div>'+
          '<div class="creator-history-line">🎬 Sumber: '+escP(r.creator_name||'-')+' · Area: '+escP(r.area_name||'-')+'</div>'+
          '<div class="creator-history-line">📅 Waktu WA: '+escP(r.wa_at?new Date(r.wa_at).toLocaleString('id-ID'):'-')+'</div>'+
          '<div class="creator-history-line">👥 CS Claim: '+escP(r.cs_claim_by||r.wa_claim_by||'Belum')+'</div>'+
          '<div class="creator-history-line">🤝 Handover: '+escP(r.handover_by||'Belum')+'</div>'+
          '<div class="creator-history-line">📥 Sales Claim: '+escP(r.sales_claim_by||'Belum')+'</div>'+
          '<div class="creator-history-line">🏆 Closing: '+escP(r.closing_by||'Belum')+'</div>'+
          '<div class="creator-history-line">🗂️ Lead: '+escP(r.lead_id||'Belum terdaftar')+' · Nominal: '+(r.sale_amount!=null?'Rp'+fmt(r.sale_amount):'-')+'</div></div>';
      });
      if(!rows.length)html+='<div class="small" style="margin-top:8px">Belum ada percakapan bersumber Content Creator pada periode ini.</div>';
      html+='</div>';
      body.innerHTML=html;
    }catch(e){
      console.error('[HM] Creator funnel detail',e);
      body.innerHTML='<div class="lead"><b>Gagal memuat funnel Content Creator</b><div class="small" style="margin-top:6px;color:#b91c1c">'+escP(e?.message||e)+'</div><button class="secondary" style="margin-top:8px" onclick="window.perfCreatorFunnel()">↻ Coba lagi</button></div>';
    }
  };
  window.perfShare=async function(){
    const shareButton=document.getElementById('perfShare');
    const originalLabel=shareButton?.textContent||'📲 Share ke WhatsApp';
    if(shareButton){shareButton.disabled=true;shareButton.textContent='⏳ Menyiapkan laporan...';}
    try{
    const activeRoles=typeof getActiveRoles==='function'?getActiveRoles().map(r=>String(r).trim().toUpperCase()):[];
    const isManagementViewer=!!profile?.is_management||activeRoles.some(r=>['MANAGEMENT','BUSINESS LEADER','DEVELOPER','DEVELOPER APLIKASI'].includes(r));
    const isFacilitator=!isManagementViewer&&activeRoles.includes('FASILITATOR');
    if(isFacilitator){
      const day=localDayBounds();
      const monthBounds={start:monthStart('month').toISOString(),end:monthEnd('month').toISOString()};
      const [dayResult,monthResult]=await Promise.all([
        sb.rpc('hm_facilitator_content_funnel_detail_v1',{p_start:day.start,p_end:day.end,p_creator:null}),
        sb.rpc('hm_facilitator_content_funnel_detail_v1',{p_start:monthBounds.start,p_end:monthBounds.end,p_creator:null})
      ]);
      if(dayResult.error)throw dayResult.error;
      if(monthResult.error)throw monthResult.error;
      const summarize=rows=>{
        const byCreator=new Map();
        (rows||[]).forEach(r=>{
          const creator=String(r.creator_name||'Tanpa nama').trim();
          if(!byCreator.has(creator))byCreator.set(creator,{creator,wa:0,leads:0,csClaims:0,handovers:0,salesClaims:0,closings:0,cs:new Map(),sales:new Map()});
          const x=byCreator.get(creator);x.wa++;
          if(r.lead_id)x.leads++;
          if(r.cs_claim_by){x.csClaims++;x.cs.set(String(r.cs_claim_by),(x.cs.get(String(r.cs_claim_by))||0)+1);}
          if(r.handover_by)x.handovers++;
          if(r.sales_claim_by){x.salesClaims++;x.sales.set(String(r.sales_claim_by),(x.sales.get(String(r.sales_claim_by))||0)+1);}
          if(r.closing_at)x.closings++;
        });
        return [...byCreator.values()].sort((a,b)=>a.creator.localeCompare(b.creator,'id'));
      };
      const dayCreators=summarize(dayResult.data),monthCreators=summarize(monthResult.data);
      const lines=(items)=>items.length?items.map(x=>{
        const people=(m)=>[...m.entries()].sort((a,b)=>b[1]-a[1]).map(([n,v])=>n+' '+fmt(v)).join(', ')||'—';
        return '🎬 *'+x.creator+'*'+NL+'📲 WA Masuk: '+fmt(x.wa)+' | Leads: '+fmt(x.leads)+NL+
          '👥 Claim CS: '+fmt(x.csClaims)+' ('+people(x.cs)+')'+NL+
          '🤝 Handover: '+fmt(x.handovers)+NL+
          '📥 Claim Sales: '+fmt(x.salesClaims)+' ('+people(x.sales)+')'+NL+
          '🏆 Closing: '+fmt(x.closings);
      }).join(NL+NL):'Belum ada aktivitas pada periode ini.';
      const facilitatorMessage='📊 *LAPORAN PENGAWALAN LEADS — FASILITATOR*'+NL+
        '📅 '+new Date().toLocaleDateString('id-ID')+NL+
        '━━━━━━━━━━━━━━'+NL+'🗓️ *HARI INI*'+NL+lines(dayCreators)+NL+NL+
        '📅 *BULAN BERJALAN — '+monthLabel('month').toUpperCase()+'*'+NL+lines(monthCreators)+NL+
        '━━━━━━━━━━━━━━'+NL+'*Hello Majesty*'+NL+'*Built on Trust*';
      window.location.assign('https://wa.me/?text='+encodeURIComponent(facilitatorMessage));
      return;
    }
    // Siapkan laporan terlebih dahulu, lalu navigasikan tab aktif langsung ke WhatsApp.
    // Menggunakan tab about:blank sering meninggalkan halaman kosong pada browser mobile/iOS.
    // Jalankan laporan bulanan dan harian berurutan agar tombol Share tidak memicu dua rangkaian query berat bersamaan.
    const monthRows=await getFunnel('month');
    const todayRows=await getFunnel('today');
    const normalize=source=>source.map(r=>({
      name:String(r.employee_name||'-'),outlet:String(r.outlet||r.outlet_name||'-'),
      leads:Number(r.leads||0),leadClosing:Number(r.lead_closing||0),walkin:Number(r.walkin_closing||0),claim:Number(r.claim_cs||0),handover:Number(r.handover||0),claimSales:Number(r.claim_sales||0),
      cs:Number(r.cs_closing||0),sales:Number(r.total_closing||r.sales_closing||0),hunter:Number(r.hunter_closing||0)
    }));
    const month=normalize(monthRows),today=normalize(todayRows),NL=String.fromCharCode(10);
    const dateKey=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
    const todayDate=new Date(),todayStart=new Date(todayDate.getFullYear(),todayDate.getMonth(),todayDate.getDate()),todayEnd=new Date(todayDate.getFullYear(),todayDate.getMonth(),todayDate.getDate()+1);
    const monthDate=monthStart('month'),monthEndDate=monthEnd('month');
    const [creatorTodayResult,creatorMonthResult]=await Promise.all([
      sb.rpc('hm_content_creator_attribution_team_period_v1',{p_start:dateKey(todayStart),p_end:dateKey(todayEnd)}),
      sb.rpc('hm_content_creator_attribution_team_period_v1',{p_start:dateKey(monthDate),p_end:dateKey(monthEndDate)})
    ]);
    if(creatorTodayResult.error)throw creatorTodayResult.error;
    if(creatorMonthResult.error)throw creatorMonthResult.error;
    const creatorToday=creatorTodayResult.data||[],creatorMonth=creatorMonthResult.data||[];
    const creatorActive=r=>Number(r.wa_count||0)+Number(r.lead_count||0)+Number(r.handover_count||0)+Number(r.claim_sales_count||0)+Number(r.closing_count||0)>0;
    const creatorLines=rows=>{
      const activeRows=rows.filter(creatorActive).sort((a,b)=>Number(b.closing_count||0)-Number(a.closing_count||0)||Number(b.lead_count||0)-Number(a.lead_count||0)||String(a.creator_name||'').localeCompare(String(b.creator_name||''),'id'));
      if(!activeRows.length)return 'Belum ada aktivitas dari sumber Content Creator.'+NL;
      return activeRows.map(r=>{
        const wa=Number(r.wa_count||0),leads=Number(r.lead_count||0),handover=Number(r.handover_count||0),claimSales=Number(r.claim_sales_count||0),closing=Number(r.closing_count||0);
        const ratio=(n,d)=>d>0?Math.round(n/d*100)+'%':'—';
        return '🎬 *'+String(r.creator_name||'Tanpa nama')+'*'+NL+
          '📲 WA Masuk: '+fmt(wa)+NL+
          '👥 Leads: '+fmt(leads)+(wa?' ('+ratio(leads,wa)+' dari WA)':'')+NL+
          '🤝 Handover: '+fmt(handover)+(leads?' ('+ratio(handover,leads)+' dari Leads)':'')+NL+
          '📥 Claim Sales: '+fmt(claimSales)+NL+
          '🏆 Closing: '+fmt(closing)+(claimSales?' ('+ratio(closing,claimSales)+' dari Claim Sales)':'');
      }).join(NL+NL)+NL;
    };
    const blank=()=>({leads:0,leadClosing:0,walkin:0,claim:0,handover:0,claimSales:0,cs:0,sales:0,hunter:0});
    const sum=rs=>rs.reduce((a,r)=>{['leads','leadClosing','walkin','claim','handover','claimSales','cs','sales','hunter'].forEach(k=>a[k]+=Number(r[k]||0));return a;},blank());
    const active=r=>r.leads||r.claim||r.handover||r.claimSales||r.leadClosing||r.walkin||r.cs||r.sales||r.hunter;
    const outletNames=[...new Set([...today,...month].map(r=>r.outlet).filter(x=>x&&x!=='-'))];
    const metrics=t=>{
      const lines=[];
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
      const activeRows=rs.filter(active).sort((a,b)=>(b.leads+b.claim+b.handover+b.claimSales+b.leadClosing+b.walkin+b.sales+b.hunter)-(a.leads+a.claim+a.handover+a.claimSales+a.leadClosing+a.walkin+a.sales+a.hunter));
      if(!activeRows.length)return 'Belum ada aktivitas'+NL;
      return activeRows.map(r=>{
        const lines=['👤 *'+r.name+'*'];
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
    // Akun Facilitator Ifa membagikan laporan berdasarkan atribusi sumber Content Creator Tyo saja.
    // Jangan sertakan performa Claim CS lintas area atau sumber creator lain pada share pribadi Ifa.
    const accountName=String(profile?.name||profile?.full_name||profile?.employee_name||'').trim().toLowerCase();
    const isIfaFacilitator=accountName==='ifa' && activeRoles.includes('FASILITATOR');
    if(isIfaFacilitator){
      const onlyTyo=rows=>(rows||[]).filter(r=>String(r.creator_name||'').trim().toLowerCase()==='tyo');
      const tyoToday=onlyTyo(creatorToday),tyoMonth=onlyTyo(creatorMonth);
      const message='📊 *LAPORAN PERFORMA — SUMBER CONTENT CREATOR TYO*'+NL+
        '📅 Tanggal: *'+new Date().toLocaleDateString('id-ID')+'*'+NL+
        '📈 Akumulasi: *'+monthLabel('month')+'*'+NL+
        '━━━━━━━━━━━━━━'+NL+
        '🎬 *1. FUNNEL SUMBER CONTENT CREATOR TYO*'+NL+NL+
        '🗓️ *PERFORMA HARI INI*'+NL+creatorLines(tyoToday)+NL+
        '📅 *AKUMULASI BULAN BERJALAN*'+NL+creatorLines(tyoMonth)+NL+
        '━━━━━━━━━━━━━━'+NL+'*Hello Majesty*'+NL+'*Management System*'+NL+'*Built on Trust*';
      window.location.assign('https://wa.me/?text='+encodeURIComponent(message));
      return;
    }
    let message='📊 *LAPORAN PERFORMA — HELLO MAJESTY*'+NL+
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
      '━━━━━━━━━━━━━━'+NL+'🎬 *3. FUNNEL PER SUMBER CONTENT CREATOR*'+NL+NL+
      '🗓️ *PERFORMA HARI INI*'+NL+creatorLines(creatorToday)+NL+
      '📅 *AKUMULASI BULAN BERJALAN*'+NL+creatorLines(creatorMonth)+NL+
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
    const allowed=!!profile?.active || !!profile?.user_id || !!window.currentUser || roles.length>0;
    if(!allowed){alert('Silakan login dengan akun anggota tim Hello Majesty yang aktif.');return;}
    // Buka melalui mekanisme panel inline yang sama dengan Laporan Performa.
    // Menu utama memakai hmMenuPanel; membuka #performance langsung di workspace
    // membuat panel putih kosong pada mobile.
    if(typeof window.hmOpenPerformanceInline!=='function')throw new Error('Panel performa inline belum siap dimuat.');
    await window.hmOpenPerformanceInline();
    let host=document.getElementById('performance');
    if(!host)throw new Error('Panel performa belum tersedia.');
    host.classList.remove('hidden');
    host.innerHTML='<h3 style="margin-top:0">🏆 RANKING INDIVIDU</h3><div class="small">Ranking hanya untuk Content Creator, CS, dan Sales. Fasilitator belum dimasukkan ke peringkat. Sumber Content Creator berasal dari data bisnis pada funnel Content Performance.</div><div class="row" style="margin:12px 0;gap:7px"><select id="hmRankRegion" style="flex:1;min-width:130px"><option value="ALL" selected>Gabungan</option><option value="JATIM">HELLO MAJESTY JATIM</option><option value="BALI">HELLO MAJESTY BALI</option></select><select id="hmRankMetric" style="flex:1;min-width:130px"><option value="cs_score">CS • Score</option><option value="total_closing">Sales • Closing</option><option value="content_ai_score">Content Creator • Score Final</option></select><select id="hmRankPeriod" style="flex:1;min-width:130px"><option value="month">Bulan Ini</option><option value="last_month">Bulan Kemarin</option></select></div><div id="hmRankBody"><div class="small">Memuat ranking…</div></div>';
    const region=document.getElementById('hmRankRegion'),metric=document.getElementById('hmRankMetric'),period=document.getElementById('hmRankPeriod'),body=document.getElementById('hmRankBody');
    const renderRank=async()=>{
      body.innerHTML='<div class="small">⏳ Memuat ranking…</div>';
      try{
        const key=metric.value, selected=region.value;
        let sorted=[],label='';
        if(key==='content_ai_score'){
          const selectedMonth=monthStart(period.value),monthKey=selectedMonth.getFullYear()+'-'+String(selectedMonth.getMonth()+1).padStart(2,'0')+'-'+String(selectedMonth.getDate()).padStart(2,'0'),monthEnd=new Date(selectedMonth.getFullYear(),selectedMonth.getMonth()+1,1);
          const [{data:aiRows,error:ae},{data:posts,error:pe},{data:businessRows,error:be}]=await Promise.all([sb.rpc('hm_content_creator_quality_leaderboard_v1',{p_month:monthKey}),sb.from('content_posts').select('content_id,content_creator,posted_at,outlet').eq('active',true).gte('posted_at',selectedMonth.toISOString()).lt('posted_at',monthEnd.toISOString()),sb.rpc('hm_content_creator_attribution_team_period_v1',{p_start:monthKey,p_end:monthEnd.getFullYear()+'-'+String(monthEnd.getMonth()+1).padStart(2,'0')+'-'+String(monthEnd.getDate()).padStart(2,'0')})]);
          if(ae)throw ae;if(pe)throw pe;if(be)throw be;
          const ids=(posts||[]).map(x=>x.content_id);let reviews=[];
          if(ids.length){const q=await sb.from('content_post_qc_reviews').select('content_id,rating').in('content_id',ids);if(q.error)throw q.error;reviews=q.data||[];}
          const norm=v=>String(v||'').trim().toLowerCase(),people=new Map(),ensure=name=>{const k=norm(name);if(!k)return null;if(!people.has(k))people.set(k,{name:String(name).trim(),ai:0,aiCount:0,qc:0,qcCount:0,closing:0,leads:0,handover:0});return people.get(k);};
          // Area creator ditentukan dari outlet konten yang dilaporkan, bukan outlet transaksi closing.
          const creatorAreas=new Map();
          (posts||[]).forEach(p=>{const k=norm(p.content_creator);if(!k)return;const area=String(p.outlet||'').trim().toUpperCase();if(!creatorAreas.has(k))creatorAreas.set(k,new Set());creatorAreas.get(k).add(area);});
          const isJatim=o=>/JATIM|JAWA TIMUR/.test(String(o||'').toUpperCase());
          const isBali=o=>/BALI/.test(String(o||'').toUpperCase());
          const allowed=name=>{if(selected==='ALL')return true;const areas=creatorAreas.get(norm(name));if(!areas||!areas.size)return false;return [...areas].some(o=>selected==='JATIM'?isJatim(o):isBali(o));};
          (aiRows||[]).filter(x=>allowed(x.creator_name)).forEach(x=>{const z=ensure(x.creator_name);if(z){z.ai=Number(x.total_ai_score||0);z.aiCount=Number(x.analyzed_count||0);}});
          const postMap=new Map((posts||[]).map(p=>[p.content_id,norm(p.content_creator)]));
          reviews.forEach(x=>{const z=people.get(postMap.get(x.content_id));if(z&&x.rating!==null&&x.rating!==undefined){z.qc+=Number(x.rating);z.qcCount++;}});
          // Gunakan satu patokan Closing tertinggi dari seluruh area agar skor creator
          // tetap sama ketika pengguna berpindah antara Gabungan, Jatim, dan Bali.
          const maxClosing=Math.max(0,...(businessRows||[]).map(x=>Number(x.closing_count||0)));
          (businessRows||[]).filter(x=>allowed(x.creator_name)).forEach(x=>{const z=ensure(x.creator_name);if(z){z.closing=Number(x.closing_count||0);z.leads=Number(x.lead_count||0);z.handover=Number(x.handover_count||0);}});
          sorted=[...people.values()].map(x=>{const ai=x.aiCount?x.ai/x.aiCount:0,qc=x.qcCount?x.qc/x.qcCount/5*100:0,business=maxClosing?x.closing/maxClosing*100:0;return{...x,value:ai*.30+qc*.20+business*.50,aiScore:ai,qcScore:qc};}).filter(x=>x.aiCount>0||x.qcCount>0||x.closing>0||x.leads>0||x.handover>0).sort((a,b)=>b.value-a.value||b.closing-a.closing||a.name.localeCompare(b.name,'id'));
          label='Skor Final Content Creator';
        }else if(key==='cs_score'){
          const start=monthStart(period.value).toISOString(),end=monthEnd(period.value).toISOString();
          const q=await sb.rpc('hm_lead_quality_history_portal_rows');
          if(q.error)throw q.error;
          const isJatim=o=>String(o||'').trim().toUpperCase()==='HELLO MAJESTY JATIM';
          const isBali=o=>String(o||'').trim().toUpperCase()==='HELLO MAJESTY BALI';
          const from=new Date(start).getTime(),to=new Date(end).getTime();
          const scored=(Array.isArray(q.data)?q.data:[]).filter(r=>{
            if(r.total_score===null||r.total_score===undefined)return false;
            const stamp=new Date(r.scored_at||r.created_at||0).getTime();
            const outletOK=selected==='ALL'||(selected==='JATIM'?isJatim(r.outlet):isBali(r.outlet));
            return outletOK&&Number.isFinite(stamp)&&stamp>=from&&stamp<to;
          });
          const people=new Map();
          scored.forEach(r=>{
            const name=String(r.cs_name||r.cs_claimed_by||r.cs||'').trim();if(!name||name==='-')return;
            const old=people.get(name)||{name,value:0};old.value+=Number(r.total_score||0);people.set(name,old);
          });
          sorted=[...people.values()].filter(r=>r.value>0).sort((a,b)=>b.value-a.value||a.name.localeCompare(b.name,'id'));
          label='Total Score CS dari Portal';
        }else{
          const rows=await getFunnel(period.value);
          const isJatim=o=>String(o||'').trim().toUpperCase()==='HELLO MAJESTY JATIM';
          const isBali=o=>String(o||'').trim().toUpperCase()==='HELLO MAJESTY BALI';
          const filtered=rows.filter(r=>selected==='ALL'||(selected==='JATIM'?isJatim(r.outlet):isBali(r.outlet)));
          const people=new Map();
          filtered.forEach(r=>{
            const name=String(r.employee_name||'').trim();if(!name||name==='-')return;
            const value=Number(r.total_closing||0);
            const old=people.get(name)||{name,value:0};old.value+=value;people.set(name,old);
          });
          sorted=[...people.values()].filter(r=>r.value>0).sort((a,b)=>b.value-a.value||a.name.localeCompare(b.name,'id'));
          label='Closing Sales';
        }
        body.innerHTML='<div class="small" style="margin:4px 0 10px">'+escP(key==='content_ai_score'?'Sumber: Ranking Final Content Creator (AI + QC + Hasil Bisnis) · semua area':region.options[region.selectedIndex].text)+' • '+escP(period.value==='month'?monthLabel('month'):monthLabel('last_month'))+' • Urut berdasarkan '+label+'</div>'+
          (sorted.length?sorted.map((r,i)=>'<div class="lead" style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin:7px 0"><div><b>'+(i+1)+'. '+escP(r.name)+'</b><div class="small">'+(key==='content_ai_score'?'Skor AI '+Math.round(r.aiScore||0)+' · QC '+(r.qcCount?Math.round(r.qcScore):'Belum dinilai')+' · '+fmt(r.aiCount)+' video dianalisis':(i===0?'Peringkat tertinggi':'Kontribusi '+label.toLowerCase()))+'</div></div><div style="font-size:22px;font-weight:850">'+(key==='content_ai_score'?Math.round(r.value):fmt(r.value))+'</div></div>').join(''):'<div class="lead">Belum ada aktivitas pada periode ini.</div>')+
          '<div class="small" style="margin-top:10px">Ranking Content Creator mengambil hasil RANKING FINAL CONTENT CREATOR dari Portal Content Creator (gabungan Skor AI, Penilaian QC, dan Hasil Bisnis), bukan total Score AI mentah. CS menggunakan Total Score dari Portal CS dan Sales menggunakan Closing. Walk-in dan Fasilitator tidak dimasukkan.</div>';
      }catch(e){body.innerHTML='<div class="lead"><b>Ranking gagal dimuat</b><div class="small">'+escP(e?.message||e)+'</div></div>';}
    };
    [region,metric,period].forEach(el=>el.addEventListener('change',renderRank));
    await renderRank();
    host.scrollIntoView({behavior:'smooth',block:'start'});
  };

  window.perfShow=render;
  window.perfPerson=showPerson;
})();