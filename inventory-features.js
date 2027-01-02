/* HELLO MAJESTY — Inventory operational modules */
(function(){
  const escx=v=>typeof window.esc==='function'?window.esc(v):String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  const money=v=>'Rp'+Number(v||0).toLocaleString('id-ID');
  const activeRoles=()=>{const raw=[...(Array.isArray(window.hmRoles)?window.hmRoles:[]),...(typeof window.getActiveRoles==='function'?window.getActiveRoles():[])];return [...new Set(raw.map(x=>String(x||'').trim().toUpperCase().replace(/[_-]+/g,' ')).filter(Boolean))];};
  const role=()=>activeRoles()[0]||'';
  function can(){const rs=activeRoles();const assignedAdmin=(Array.isArray(window.hmRoleAssignments)?window.hmRoleAssignments:[]).some(a=>a&&a.active!==false&&String(a.role||'').trim().toUpperCase().replace(/[_-]+/g,' ').startsWith('ADMIN '));return !!window.profile?.is_management||assignedAdmin||rs.some(r=>['DEVELOPER','DEVELOPER APLIKASI','FASILITATOR','ADMIN FINANCE','ADMIN FINANCE MAJESTY CELL','MITRA STOCKIST'].includes(r)||r.startsWith('ADMIN '));}
  async function canMoveStock(){
    if(!!window.profile?.is_management)return true;
    const rs=activeRoles();
    const assigned=(Array.isArray(window.hmRoleAssignments)?window.hmRoleAssignments:[]).some(a=>a&&a.active!==false&&String(a.role||'').trim().toUpperCase().replace(/[_-]+/g,' ').startsWith('ADMIN ')&&['OUTLET','STOCKIST','GLOBAL'].includes(String(a.scope_type||'').trim().toUpperCase()));
    return assigned||rs.some(r=>r.startsWith('ADMIN '));
  }
  function canSeeFullImei(){const rs=activeRoles();return !!window.profile?.is_management||rs.includes('MANAGEMENT')||rs.includes('FASILITATOR');}
  function displayImei(imei){const value=String(imei||'');if(!value)return '-';return canSeeFullImei()?value:'••••'+value.slice(-4);}
  const PARTNER_STOCKIST_LOCATIONS=['MAJESTY CELL','MAJESTY GADGET','MAJESTY STORE'];
  let mutationLocations=[];
  const isPartnerLocation=value=>PARTNER_STOCKIST_LOCATIONS.includes(String(value||'').trim().toUpperCase());
  const mutationDestinations=from=>mutationLocations.filter(x=>x.trim().toUpperCase()!==String(from||'').trim().toUpperCase()&&(!isPartnerLocation(from)||!isPartnerLocation(x)));
  function panel(title,html){
    const p=document.getElementById('hmMenuPanel'),b=document.getElementById('hmMenuPanelBody'),t=document.getElementById('hmMenuPanelTitle');
    if(!p||!b) throw new Error('Panel Menu Utama belum siap.');
    if(t)t.textContent=title;
    b.innerHTML=html;
    // Menu sebelumnya dapat menutup panel dengan inline display:none.
    // Menghapus class hidden saja tidak cukup untuk menampilkannya kembali.
    p.style.removeProperty('display');
    p.classList.remove('hidden');
    p.style.zIndex='1200';
    requestAnimationFrame(()=>p.scrollIntoView({behavior:'smooth',block:'start'}));
  }
  async function products(ids){
    const u=[...new Set(ids.filter(Boolean))];
    if(!u.length)return {};
    const r=await sb.from('product_master').select('id,product,variant,category').in('id',u);
    if(r.error)throw r.error;
    return Object.fromEntries((r.data||[]).map(x=>[x.id,x]));
  }
  window.hmOpenInventoryFeature=async function(feature){
    try{
      if(feature==='mutasi')return await openMutasi();
      if(feature==='persetujuan-mutasi')return await openPersetujuanMutasi();
      if(feature==='riwayat')return await openRiwayat();
      if(feature==='penyesuaian')return await openPenyesuaian();
      if(feature==='opname')return await openOpname();
      panel('📦 Inventory','<div class="box">Modul inventory tidak dikenal.</div>');
    }catch(e){
      console.error('[HM] inventory feature',e);
      panel('⚠️ Inventory','<div class="box"><b>Gagal membuka modul.</b><div class="small" style="margin-top:6px">'+escx(e?.message||e)+'</div></div>');
    }
  };

  async function openMutasi(){
    if(!(await canMoveStock()))return alert('Mutasi stok hanya dapat diajukan oleh Admin lokasi asal atau tujuan.');
    const r=await sb.from('stock_units').select('outlet').not('outlet','is',null);
    if(r.error)throw r.error;
    mutationLocations=[...new Set(['Central Stock','Majesty Plaza iPhone','Majesty Refill Phone','Majesty Space','Majesty Cell','Majesty Gadget','Majesty Store',...(r.data||[]).map(x=>String(x.outlet||'').trim()).filter(x=>x&&x.toLowerCase()!=='hello majesty')])].filter(Boolean).sort((x,y)=>x.localeCompare(y,'id'));
    const options=mutationLocations.map(x=>'<option value="'+escx(x)+'">'+escx(x)+'</option>').join('');
    const ownershipField=window.profile?.is_management?'<label>Jenis Mutasi</label><select id="hmMutasiType"><option value="LOCATION_ONLY">Pindah lokasi saja — pemilik tetap</option><option value="OWNERSHIP_TRANSFER">Pengalihan kepemilikan — buat settlement</option></select>':'';
    const html='<div class="small" style="margin-bottom:10px">Admin lokasi asal maupun tujuan boleh mengajukan mutasi. Mutasi dari Mitra Stockist hanya dapat menuju Central Stock atau outlet internal; mutasi antar-Mitra Stockist tidak diperbolehkan. Mutasi lokasi tidak mengubah pemilik/stockist barang.</div>'+
      '<div class="box"><label>Lokasi Asal</label><select id="hmMutasiFrom" onchange="hmUpdateMutasiDestinations();hmReloadMutasi()"><option value="">— pilih lokasi asal —</option>'+options+'</select><label>Lokasi Tujuan</label><select id="hmMutasiDefault" onchange="hmReloadMutasi()"><option value="">— pilih lokasi tujuan —</option></select>'+ownershipField+'<div id="hmMutasiSourceHint" class="small" style="margin-top:7px"></div></div>'+
      '<div id="hmMutasiList"><div class="box">Pilih lokasi asal dan tujuan terlebih dahulu.</div></div>';
    panel('🔄 Mutasi Stok',html);
  }

  window.hmUpdateMutasiDestinations=function(){
    const from=document.getElementById('hmMutasiFrom')?.value||'';
    const target=document.getElementById('hmMutasiDefault');
    if(!target)return;
    const choices=mutationDestinations(from);
    target.innerHTML='<option value="">— pilih lokasi tujuan —</option>'+choices.map(x=>'<option value="'+escx(x)+'">'+escx(x)+'</option>').join('');
    const hint=document.getElementById('hmMutasiSourceHint');
    if(hint&&isPartnerLocation(from))hint.textContent='Sumber '+from+': tujuan Mitra Stockist lain disembunyikan. Pilih Central Stock atau outlet internal.';
  };

  window.hmReloadMutasi=async function(){
    const list=document.getElementById('hmMutasiList'),hint=document.getElementById('hmMutasiSourceHint');
    if(!list)return;
    if(!(await canMoveStock())){list.innerHTML='<div class="box">Akses mutasi stok tidak diizinkan.</div>';return;}
    const from=document.getElementById('hmMutasiFrom')?.value||'';
    const to=document.getElementById('hmMutasiDefault')?.value||'';
    if(!from){if(hint)hint.textContent='';list.innerHTML='<div class="box">Pilih lokasi asal terlebih dahulu.</div>';return;}
    if(!to){list.innerHTML='<div class="box">Pilih lokasi tujuan. '+(isPartnerLocation(from)?'Tujuan Mitra Stockist lain tidak tersedia untuk sumber ini.':'')+'</div>';return;}
    if(from===to){if(hint)hint.textContent='';list.innerHTML='<div class="box">Lokasi asal dan tujuan harus berbeda.</div>';return;}
    if(isPartnerLocation(from)&&isPartnerLocation(to)){if(hint)hint.textContent='';list.innerHTML='<div class="box">⛔ Mutasi antar-Mitra Stockist tidak diperbolehkan.</div>';return;}
    if(hint)hint.textContent='Stok READY dari '+from+' akan dipindahkan ke '+to+'.';
    const stockQuery=sb.from('stock_units').select('id,product_id,outlet,color,imei_1,asking_price,battery_health,status,source_type,partner_name,ownership_entity').eq('status','READY').eq('outlet',from);const r=await stockQuery.order('created_at',{ascending:false});
    if(r.error){list.innerHTML='<div class="box"><b>Gagal memuat stok.</b><div class="small">'+escx(r.error.message)+'</div></div>';return;}
    const pm=await products((r.data||[]).map(x=>x.product_id));
    list.innerHTML=(r.data||[]).length?(r.data||[]).map((s,i)=>{const p=pm[s.product_id]||{};const isStockist=['STOCKIST','MAJESTY_CELL','MAJESTY_GADGET','MAJESTY_STORE'].includes(String(s.source_type||'').trim().toUpperCase());const stockistDest=['MAJESTY CELL','MAJESTY GADGET','MAJESTY STORE'].includes(to.trim().toUpperCase());const owner=String(s.partner_name||s.ownership_entity||'').trim().toUpperCase();const blocked=isStockist&&stockistDest&&(!owner||owner!==to.trim().toUpperCase());return '<div class="lead"><b>'+String(i+1).padStart(2,'0')+'. '+escx(p.product||'Produk')+(p.variant?' — '+escx(p.variant):'')+'</b><div class="small">'+escx(from)+' → '+escx(to)+' • '+escx(s.color||'-')+(s.battery_health!=null?' • BH '+escx(s.battery_health)+'%':'')+' • '+escx(s.imei_1?'IMEI ••••'+String(s.imei_1).slice(-4):'IMEI -')+'</div><div class="small">Kepemilikan: '+escx(String(s.source_type||'MANAGEMENT')==='STOCKIST'?'Stockist — '+(s.partner_name||'Mitra belum diketahui'):'Internal')+'</div><div style="margin-top:5px">Harga jual: <b>'+money(s.asking_price)+'</b></div>'+(blocked?'<div class="small" style="margin-top:8px;color:#b45309;font-weight:700">⛔ Tidak dapat dimutasi: stok Mitra Stockist tidak boleh dipindahkan ke Mitra Stockist lain.</div>':'<button class="success" style="margin-top:8px" onclick="hmDoMutasi(\''+s.id+'\')">🔄 Mutasikan ke '+escx(to)+'</button>')+'</div>';}).join(''):'<div class="box"><b>Tidak ada Stock READY di '+escx(from)+' untuk dimutasi.</b></div>';
  };
  window.hmDoMutasi=async function(id){
    if(!(await canMoveStock()))return alert('Akses mutasi stok tidak diizinkan.');
    const from=document.getElementById('hmMutasiFrom')?.value||'';
    const to=document.getElementById('hmMutasiDefault')?.value||'';
    if(!from||!to||from===to)return;
    const btn=[...document.querySelectorAll('#hmMenuPanelBody button')].find(b=>String(b.getAttribute('onclick')||'').includes("hmDoMutasi('"+id+"'"));
    if(btn?.disabled)return;
    const transferType=window.profile?.is_management?(document.getElementById('hmMutasiType')?.value||'LOCATION_ONLY'):'LOCATION_ONLY';
    if(transferType==='OWNERSHIP_TRANSFER'&&!confirm('Alihkan kepemilikan stok kepada '+to+'? Setelah disetujui, sistem akan membuat kewajiban settlement modal kepada pemilik sebelumnya.'))return;
    if(btn){btn.disabled=true;btn.textContent='⏳ Memproses mutasi...';}
    const waWindow=window.open('about:blank','_blank');
    let stage='memeriksa data stok';
    try{
      const stockCheck=await sb.from('stock_units').select('id,product_id,source_type,partner_name,ownership_entity,supplier,imei_1,imei_2,cost,asking_price,color,grade,battery_health').eq('id',id).maybeSingle();
      if(stockCheck.error)throw stockCheck.error;
      if(!stockCheck.data)throw new Error('Data stok tidak ditemukan.');
      const isStockist=['STOCKIST','MAJESTY_CELL','MAJESTY_GADGET','MAJESTY_STORE'].includes(String(stockCheck.data.source_type||'').trim().toUpperCase());
      const ownerCheck=String(stockCheck.data.partner_name||stockCheck.data.ownership_entity||'').trim().toUpperCase();if((isPartnerLocation(from)||isStockist)&&isPartnerLocation(to)&&(!ownerCheck||ownerCheck!==to.trim().toUpperCase()))throw new Error('Mutasi dari Mitra Stockist ke Mitra Stockist lain tidak diperbolehkan. Pilih lokasi milik stockist yang sama, Central Stock, atau outlet internal.');
      stage='mengirim permintaan ke server';
      const r=await sb.rpc('hm_request_stock_transfer',{p_stock_unit_id:id,p_to_outlet:to.trim(),p_transfer_type:transferType});
      if(r.error)throw r.error;
      const stock=stockCheck.data;
      stage='menyiapkan notifikasi';
      // Mutasi sudah berhasil dicatat oleh RPC. Lookup nama produk hanya pelengkap pesan WA;
      // kegagalan lookup tidak boleh membatalkan/menampilkan mutasi sebagai gagal.
      let product={};
      try{
        const pm=await products([stock.product_id]);
        product=pm[stock.product_id]||{};
      }catch(lookupError){
        console.warn('Mutasi berhasil; lookup detail produk untuk pesan WA gagal:',lookupError);
      }
      const source=stock.partner_name||stock.ownership_entity||stock.supplier||'Management';
      const requester=window.profile?.name||window.profile?.full_name||'Admin';
      const link='https://app.hello-majesty.com/?open=inventory-approvals&transfer_id='+encodeURIComponent(r.data?.transfer_id||'');
      const msg='🔔 *PENGAJUAN PERSETUJUAN MUTASI STOK*\\n*Tujuan persetujuan: ADMIN '+to.trim().toUpperCase()+'*\\n\\n'+
        'Penginput: '+requester+'\\n'+
        'Produk: '+(product.product||'Produk')+(product.variant?' — '+product.variant:'')+(stock.color?' — '+stock.color:'')+'\\n'+
        'IMEI: '+(stock.imei_1||'-')+'\\n'+
        'IMEI 2/EID: '+(stock.imei_2||'-')+'\\n'+
        'Modal: '+money(stock.cost)+'\\n'+
        'Lokasi asal: '+from+'\\n'+
        'Outlet tujuan: '+to+'\\n'+
        'Kepemilikan: '+(transferType==='OWNERSHIP_TRANSFER'?'Dialihkan ke '+to:'Tetap '+source)+'\\n'+
        'Nomor pengajuan: '+(r.data?.transfer_no||'-')+'\\n'+
        'Status: *MENUNGGU PERSETUJUAN*\\n\\n'+
        '🔗 *LINK PERSETUJUAN MUTASI STOK*\\n'+link+'\\n\\n'+
        'Mohon Admin '+to.trim().toUpperCase()+' membuka tautan di atas untuk memeriksa dan memproses pengajuan Mutasi Stok.';
      if(waWindow)waWindow.location.href='https://wa.me/?text='+encodeURIComponent(msg);
      else alert('Pengajuan mutasi terkirim. Browser memblokir pembukaan WhatsApp; izinkan pop-up lalu kirim pesan persetujuan secara manual.');
      alert((transferType==='OWNERSHIP_TRANSFER'?'Permintaan pengalihan kepemilikan':'Permintaan mutasi lokasi')+' terkirim dan menunggu persetujuan Admin lokasi asal: '+(r.data?.transfer_no||'OK'));
      await window.hmReloadMutasi();
    }catch(e){
      if(waWindow)waWindow.close();
      alert('Mutasi gagal saat '+stage+': '+(e?.message||e));
      if(btn){btn.disabled=false;btn.textContent='🔄 Mutasikan ke '+to;}
    }
  };


  async function openPersetujuanMutasi(){
    if(!(await canMoveStock()))return alert('Persetujuan mutasi hanya tersedia bagi Admin lokasi asal stok atau Management.');
    const r=await sb.rpc('hm_list_pending_stock_transfers');
    if(r.error)throw r.error;
    const rows=Array.isArray(r.data)?r.data:[];
    const html=rows.length?rows.map(t=>{
      const items=Array.isArray(t.items)?t.items:[];
      const itemHtml=items.map((x,i)=>'<div class="small" style="padding:5px 0;border-top:1px solid #eee">'+(i+1)+'. <b>'+escx(x.product||'Produk')+(x.variant?' — '+escx(x.variant):'')+'</b> • '+escx(x.color||'-')+' • IMEI ••••'+escx(String(x.imei_1||'').slice(-4))+'</div>').join('');
      const ownership=t.transfer_type==='OWNERSHIP_TRANSFER';
      return '<div class="lead" style="margin-bottom:12px"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><b>🔄 '+escx(t.transfer_no||t.id)+'</b><span class="badge">MENUNGGU PERSETUJUAN</span></div><div style="margin:7px 0"><b>'+escx(t.from_outlet||'-')+' → '+escx(t.to_outlet||'-')+'</b></div><div class="small">Pemohon: '+escx(t.requester_name||'Tim')+' • '+(t.requested_at?new Date(t.requested_at).toLocaleString('id-ID'):'-')+'</div><div class="small">Jenis: '+(ownership?'Pengalihan kepemilikan':'Pindah lokasi — pemilik tetap')+'</div>'+(ownership?'<div class="small">Pemilik: '+escx(t.ownership_from||'-')+' → '+escx(t.ownership_to||'-')+'</div>':'')+'<div style="margin-top:8px"><b>'+items.length+' unit diajukan</b>'+itemHtml+'</div><div class="row" style="margin-top:10px"><button class="success" onclick="hmDecideStockTransfer(\''+t.id+'\',true)">✓ Setujui Mutasi</button><button class="danger" onclick="hmDecideStockTransfer(\''+t.id+'\',false)">✕ Tolak</button></div></div>';
    }).join(''):'<div class="box"><b>Tidak ada mutasi yang menunggu persetujuan.</b></div>';
    panel('✅ Persetujuan Mutasi Stok',html);
  }
  window.hmDecideStockTransfer=async function(id,approve){
    if(!(await canMoveStock()))return alert('Hanya Admin lokasi asal stok atau Management yang dapat menyetujui mutasi.');
    const msg=approve?'Setujui mutasi ini? Lokasi stok akan dipindahkan ke outlet tujuan.':'Tolak mutasi ini? Stok akan tetap di lokasi asal.';
    if(!confirm(msg))return;
    const buttons=[...document.querySelectorAll('#hmMenuPanelBody button')].filter(x=>(x.getAttribute('onclick')||'').includes("hmDecideStockTransfer('"+id+"'"));
    buttons.forEach(x=>{x.disabled=true;x.textContent='⏳ Memproses...';});
    try{
      const r=await sb.rpc('hm_approve_stock_transfer',{p_transfer_id:id,p_approve:approve});
      if(r.error)throw r.error;
      alert(approve?'Mutasi stok disetujui.':'Permintaan mutasi ditolak.');
      await openPersetujuanMutasi();
    }catch(e){
      alert('Gagal memproses persetujuan: '+(e?.message||e));
      buttons.forEach((x,i)=>{x.disabled=false;x.textContent=i===0?'✓ Setujui Mutasi':'✕ Tolak';});
    }
  };

  async function openRiwayat(){
    if(!can())return alert('Anda tidak memiliki akses Riwayat Stok.');
    const r=await sb.from('stock_movements').select('id,stock_unit_id,movement_type,from_status,to_status,actor_user_id,note,created_at').order('created_at',{ascending:false}).limit(100);
    if(r.error)throw r.error;
    const ids=(r.data||[]).map(x=>x.stock_unit_id), us=[...new Set((r.data||[]).map(x=>x.actor_user_id).filter(Boolean))];
    const [pm,users]=await Promise.all([products(await stockProductIds(ids)),loadUsers(us)]);
    const stocks=await loadStocks(ids);
    panel('📋 Riwayat Stok',(r.data||[]).length?(r.data||[]).map((m,i)=>{const s=stocks[m.stock_unit_id]||{},p=pm[s.product_id]||{},u=users[m.actor_user_id]||{},src=s.partner_name||s.supplier||'';return '<div class="lead"><b>'+String(i+1).padStart(2,'0')+'. '+escx(p.product||'Produk')+(p.variant?' — '+escx(p.variant):'')+(s.color?' — '+escx(s.color):'')+'</b><div class="small">'+new Date(m.created_at).toLocaleString('id-ID')+' • '+escx(m.movement_type||'-')+'</div><div>IMEI 1: <b>'+escx(displayImei(s.imei_1))+'</b></div><div>Outlet tujuan/lokasi: <b>'+escx(s.outlet||'Belum ditentukan')+'</b></div>'+(src?'<div class="small">Sumber/Stockist: '+escx(src)+'</div>':'')+'<div>Status saat riwayat dicatat: '+escx(m.from_status||'-')+' → <b>'+escx(m.to_status||'-')+'</b></div><div>Status stok sekarang: <b>'+escx(s.status||'Tidak diketahui')+'</b></div><div class="small">Dicatat oleh: '+escx(u.name||'-')+(m.note?' • '+escx(m.note):'')+'</div></div>';}).join(''):'<div class="box"><b>Belum ada riwayat pergerakan stok.</b></div>');
  }
  async function stockProductIds(ids){const s=await loadStocks(ids);return Object.values(s).map(x=>x.product_id).filter(Boolean);}
  async function loadStocks(ids){const u=[...new Set(ids.filter(Boolean))];if(!u.length)return {};const r=await sb.from('stock_units').select('id,product_id,outlet,color,imei_1,status,partner_name,supplier,source_type').in('id',u);if(r.error)throw r.error;return Object.fromEntries((r.data||[]).map(x=>[x.id,x]));}
  async function loadUsers(ids){if(!ids.length)return {};const r=await sb.from('team_profiles').select('user_id,name,role').in('user_id',ids);if(r.error)return {};return Object.fromEntries((r.data||[]).map(x=>[x.user_id,x]));}

  async function openPenyesuaian(){
    if(!can())return alert('Anda tidak memiliki akses Penyesuaian Stok.');
    const r=await sb.from('stock_units').select('id,product_id,outlet,color,imei_1,status,battery_health').neq('status','SOLD').order('outlet').order('updated_at',{ascending:false}).limit(150);
    if(r.error)throw r.error;
    const pm=await products((r.data||[]).map(x=>x.product_id));
    panel('⚠️ Penyesuaian Stok',(r.data||[]).length?(r.data||[]).map((s,i)=>{const p=pm[s.product_id]||{};return '<div class="lead"><b>'+String(i+1).padStart(2,'0')+'. '+escx(p.product||'Produk')+(p.variant?' — '+escx(p.variant):'')+'</b><div class="small">'+escx(s.outlet||'-')+' • '+escx(s.color||'-')+' • Status: <b>'+escx(s.status)+'</b></div><div class="row" style="margin-top:8px"><select id="hmAdjStatus-'+s.id+'" style="flex:1;min-width:180px"><option value="READY">READY</option><option value="RESERVED">RESERVED</option><option value="SERVICE">SERVICE</option><option value="RETURN">RETURN</option><option value="MISSING">MISSING</option><option value="REJECTED">REJECTED</option></select><button class="success" onclick="hmApplyAdjustment(\''+s.id+'\')">Simpan Penyesuaian</button></div></div>';}).join(''):'<div class="box"><b>Tidak ada stock yang bisa disesuaikan.</b></div>');
  }
  window.hmApplyAdjustment=async function(id){
    const status=document.getElementById('hmAdjStatus-'+id)?.value;
    const note=prompt('Alasan penyesuaian stok (wajib):')||'';
    if(!note.trim())return;
    const btn=[...document.querySelectorAll('#hmMenuPanelBody button')].find(b=>String(b.getAttribute('onclick')||'').includes("hmApplyAdjustment('"+id+"'"));
    if(btn?.disabled)return;
    if(btn){btn.disabled=true;btn.textContent='⏳ Menyimpan...';}
    try{
      const r=await sb.rpc('adjust_stock_unit',{p_stock_unit_id:id,p_new_status:status,p_note:note.trim()});
      if(r.error)throw r.error;
      alert('Penyesuaian stok berhasil disimpan.');
      await openPenyesuaian();
    }catch(e){
      alert('Penyesuaian gagal: '+(e?.message||e));
      if(btn){btn.disabled=false;btn.textContent='Simpan Penyesuaian';}
    }
  };

  async function openOpname(){
    if(!can())return alert('Anda tidak memiliki akses Stock Opname.');
    const outlets=await getOutlets();
    const open=await sb.from('stock_opnames').select('id,opname_no,outlet,status,notes,created_at').in('status',['OPEN','IN_PROGRESS']).order('created_at',{ascending:false}).limit(10);
    if(open.error)throw open.error;
    let html='<div class="box"><b>Buat Stock Opname Baru</b><label>Outlet</label><select id="hmOpOutlet"><option value="">— pilih outlet —</option>'+outlets.map(o=>'<option>'+escx(o)+'</option>').join('')+'</select><label>Catatan</label><input id="hmOpNote" placeholder="Opsional"><button class="success" style="margin-top:8px" onclick="hmCreateOpname()">＋ Buat Opname</button></div>';
    html+=(open.data||[]).map(x=>'<div class="lead"><div class="row" style="justify-content:space-between"><b>🔎 '+escx(x.opname_no)+'</b><span class="badge">'+escx(x.status)+'</span></div><div class="small">'+escx(x.outlet)+' • '+new Date(x.created_at).toLocaleString('id-ID')+'</div><button class="secondary" style="margin-top:8px" onclick="hmOpenOpname(\''+x.id+'\')">Buka Opname</button></div>').join('');
    panel('🔎 Stock Opname',html||'<div class="box">Belum ada opname.</div>');
  }
  async function getOutlets(){const [r,m]=await Promise.all([sb.from('stock_units').select('outlet').not('outlet','is',null),sb.from('outlets').select('name').eq('active',true)]);if(r.error)throw r.error;if(m.error)throw m.error;return [...new Set(['Central Stock',...(m.data||[]).map(x=>String(x.name||'').trim()),...(r.data||[]).map(x=>String(x.outlet||'').trim()).filter(Boolean)])].filter(Boolean).sort();}
  window.hmCreateOpname=async function(){
    const outlet=document.getElementById('hmOpOutlet')?.value||'',note=document.getElementById('hmOpNote')?.value||null;
    if(!outlet)return alert('Pilih outlet terlebih dahulu.');
    const r=await sb.rpc('create_stock_opname',{p_outlet:outlet,p_notes:note});
    if(r.error)return alert('Gagal membuat Stock Opname: '+r.error.message);
    alert('Stock Opname dibuat: '+(r.data?.opname_no||'OK'));
    await hmOpenOpname(r.data?.opname_id);
  };
  window.hmOpenOpname=async function(id){
    const r=await sb.from('stock_opnames').select('id,opname_no,outlet,status,notes,created_at').eq('id',id).single();
    if(r.error)throw r.error;
    const it=await sb.from('stock_opname_items').select('stock_unit_id,system_status,counted_present,counted_status,notes').eq('opname_id',id).order('created_at');
    if(it.error)throw it.error;
    const ids=(it.data||[]).map(x=>x.stock_unit_id),stocks=await loadStocks(ids),pm=await products(Object.values(stocks).map(x=>x.product_id));
    const done=(it.data||[]).filter(x=>x.counted_present!==null).length;
    const html='<div class="box"><b>'+escx(r.data.opname_no)+'</b><div class="small">'+escx(r.data.outlet)+' • '+done+'/'+(it.data||[]).length+' item diperiksa</div>'+(r.data.status==='POSTED'?'<div style="margin-top:8px">🟢 Sudah diposting.</div><button class="success" style="margin-top:8px" onclick="hmShareOpname(\''+id+'\')">📲 Share Hasil ke WhatsApp</button>':'<button class="success" style="margin-top:8px" onclick="hmPostOpname(\''+id+'\')">✓ POST Stock Opname</button>')+'</div>'+
      ((it.data||[]).map((x,i)=>{const s=stocks[x.stock_unit_id]||{},p=pm[s.product_id]||{};return '<div class="lead"><b>'+String(i+1).padStart(2,'0')+'. '+escx(p.product||'Produk')+(p.variant?' — '+escx(p.variant):'')+'</b><div class="small">'+escx(s.color||'-')+' • Sistem: <b>'+escx(x.system_status)+'</b></div><div class="row" style="margin-top:8px"><button class="success" onclick="hmCountOpname(\''+id+'\',\''+x.stock_unit_id+'\',true)">✓ Barang Ada</button><button class="danger" onclick="hmCountOpname(\''+id+'\',\''+x.stock_unit_id+'\',false)">✕ Tidak Ada</button></div><div class="small" style="margin-top:5px">Hasil: '+(x.counted_present?'ADA':'BELUM DIHITUNG')+'</div></div>';}).join('')||'<div class="box">Tidak ada stock untuk outlet ini.</div>');
    panel('🔎 '+r.data.opname_no,html);
  };
  window.hmCountOpname=async function(opnameId,stockId,present){
    const note=present?null:(prompt('Catatan barang tidak ditemukan:')||'');
    if(!present&&!String(note||'').trim())return;
    const buttons=[...document.querySelectorAll('#hmMenuPanelBody button')].filter(b=>String(b.getAttribute('onclick')||'').includes("hmCountOpname('"+opnameId+"','"+stockId+"'"));
    if(buttons.some(b=>b.disabled))return;
    buttons.forEach(b=>{b.disabled=true;b.textContent='⏳ Menyimpan...';});
    try{
      const r=await sb.rpc('record_stock_opname_count',{p_opname_id:opnameId,p_stock_unit_id:stockId,p_counted_present:present,p_counted_status:null,p_note:note||null});
      if(r.error)throw r.error;
      await hmOpenOpname(opnameId);
    }catch(e){
      alert('Gagal menyimpan hitungan: '+(e?.message||e));
      buttons.forEach((b,i)=>{b.disabled=false;b.textContent=i===0?'✓ Barang Ada':'✕ Tidak Ada';});
    }
  };
  window.hmShareOpname=async function(id){
    try{
      const h=await sb.from('stock_opnames').select('id,opname_no,outlet,status,created_at').eq('id',id).single();
      if(h.error)throw h.error;
      const it=await sb.from('stock_opname_items').select('stock_unit_id,system_status,counted_present,notes').eq('opname_id',id).order('created_at');
      if(it.error)throw it.error;
      const ids=(it.data||[]).map(x=>x.stock_unit_id),stocks=await loadStocks(ids),pm=await products(Object.values(stocks).map(x=>x.product_id));
      const total=(it.data||[]).length,ada=(it.data||[]).filter(x=>x.counted_present===true).length,tidakAda=(it.data||[]).filter(x=>x.counted_present===false).length,belum=(it.data||[]).filter(x=>x.counted_present===null).length;
      const lines=(it.data||[]).filter(x=>x.counted_present===false).map((x,i)=>{
        const s=stocks[x.stock_unit_id]||{},p=pm[s.product_id]||{};
        return (i+1)+'. '+(p.product||'Produk')+(p.variant?' — '+p.variant:'')+' | '+(s.color||'-')+' | '+(s.imei_1?'IMEI ••••'+String(s.imei_1).slice(-4):'IMEI -')+(x.notes?' | '+x.notes:'');
      });
      const d=new Date(h.data.created_at).toLocaleDateString('id-ID',{day:'2-digit',month:'2-digit',year:'numeric'});
      let msg='📋 HASIL STOCK OPNAME\n\nOutlet: '+h.data.outlet+'\nNo. Opname: '+h.data.opname_no+'\nTanggal: '+d+'\n\nTotal diperiksa: '+total+' unit\n✅ Barang ada: '+ada+' unit\n❌ Tidak ditemukan: '+tidakAda+' unit'+(belum?'\n⏳ Belum dihitung: '+belum+' unit':'');
      if(lines.length)msg+='\n\n❌ DETAIL TIDAK DITEMUKAN\n'+lines.join('\n');
      msg+='\n\nStatus: '+h.data.status+'\n\n— HELLO MAJESTY';
      window.open('https://wa.me/?text='+encodeURIComponent(msg),'_blank');
    }catch(e){
      console.error('[HM] share opname',e);
      alert('Gagal menyiapkan laporan WhatsApp: '+(e?.message||e));
    }
  };
  window.hmPostOpname=async function(id){
    if(!confirm('POST Stock Opname? Setelah diposting, hasil akan menjadi penyesuaian stok.'))return;
    const btn=[...document.querySelectorAll('#hmMenuPanelBody button')].find(b=>String(b.getAttribute('onclick')||'').includes("hmPostOpname('"+id+"'"));
    if(btn?.disabled)return;
    if(btn){btn.disabled=true;btn.textContent='⏳ Memposting...';}
    try{
      const r=await sb.rpc('post_stock_opname',{p_opname_id:id,p_actor_user_id:window.profile?.user_id||null});
      if(r.error)throw r.error;
      alert('Stock Opname berhasil diposting. Penyesuaian: '+Number(r.data?.adjusted||0)+' unit.');
      await hmOpenOpname(id);
    }catch(e){
      alert('POST Stock Opname gagal: '+(e?.message||e));
      if(btn){btn.disabled=false;btn.textContent='✓ POST Stock Opname';}
    }
  };
})();