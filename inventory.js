window.hmLoadActiveRoleAssignments=async function(){const uid=String(window.profile?.user_id||'');if(!uid||!window.sb)return [];const r=await window.sb.from('team_role_assignments').select('role,scope_type,scope_value,active').eq('user_id',uid).eq('active',true);if(r.error)throw r.error;const assignments=Array.isArray(r.data)?r.data:[];window.hmRoleAssignments=assignments;const assignedRoles=assignments.map(x=>String(x.role||'').trim().toUpperCase().replace(/[_-]+/g,' ').replace(/\s+/g,' ')).filter(Boolean);window.hmRoles=assignedRoles;const allowed=await window.sb.rpc('get_inventory_receive_allowed_outlets');if(!allowed.error){window.hmInventoryReceiveAllowedOutlets=(allowed.data||[]).map(x=>String(x.outlet||'').trim()).filter(Boolean);window.hmInventoryCanOutletAdmin=window.hmInventoryReceiveAllowedOutlets.length>0;}return assignments;};
function hmInventoryActiveRoles(){const assignments=Array.isArray(window.hmRoleAssignments)?window.hmRoleAssignments.filter(x=>x&&x.active!==false).map(x=>x.role):[];const raw=[...(Array.isArray(window.hmRoles)?window.hmRoles:[]),...(typeof window.getActiveRoles==='function'?window.getActiveRoles():[]),...assignments];return [...new Set(raw.map(x=>String(x||'').trim().toUpperCase().replace(/[_-]+/g,' ').replace(/\s+/g,' ')).filter(Boolean))];}
function hmInventoryHasRole(r){return hmInventoryActiveRoles().includes(String(r||'').trim().toUpperCase().replace(/[_-]+/g,' ').replace(/\s+/g,' '));}
function hmInventoryHasAnyRole(...rs){return rs.some(hmInventoryHasRole);}
function hmInventoryStockistScope(){const norm=v=>String(v||'').trim().replace(/\s+/g,' ').toUpperCase();const a=(Array.isArray(window.hmRoleAssignments)?window.hmRoleAssignments:[]).find(x=>String(x.role||'').trim().toUpperCase().replace(/[_-]+/g,' ')==='MITRA STOCKIST'&&['STOCKIST','OUTLET'].includes(String(x.scope_type||'').trim().toUpperCase())&&x.active!==false);return a?.scope_value||'';}
function hmInventoryIsStockistPartner(partner){const norm=v=>String(v||'').trim().replace(/\s+/g,' ').toUpperCase();return hmInventoryActiveRoles().some(r=>r.startsWith('ADMIN STOCKIST ')&&norm(r.slice(14))===norm(partner))||(hmInventoryHasRole('MITRA STOCKIST')&&norm(hmInventoryStockistScope())===norm(partner));}
function hasContentCreatorAccess(){return !!profile?.is_management||hmInventoryActiveRoles().includes('CONTENT CREATOR')||!!inventoryCanContentCreator;}
function isOwnedStockistUnit(s){
 const norm=v=>String(v||'').trim().replace(/\s+/g,' ').toUpperCase();
 return String(s?.source_type||'').trim().toUpperCase()==='STOCKIST'&&hmInventoryIsStockistPartner(s?.partner_name);
}
function canEditStockPhotos(s){return hasContentCreatorAccess()||!!profile?.is_management||isOwnedStockistUnit(s);}
/* HM_INVENTORY_STABLE_20260930_ANDROID_SECOND_3 */
/* Hello Majesty Inventory & Hunter */
let inventoryProducts=[], inventoryStock=[], inventoryView='stock';
let inventoryDashboardLock=false;
let hunterDashboard=[]; let inventoryCanFacilitator=false; let inventoryCanOutletAdmin=false; let inventoryCanContentCreator=false; let inventoryCanHunter=false; let inventoryCanGadgetAccess=false; let inventoryCanApproveTransferInbox=false; let inventoryReceiveAllowedOutlets=[];
function canViewFullImei(){
 const roles=hmInventoryActiveRoles();
 return !!profile?.is_management || inventoryCanFacilitator || inventoryCanOutletAdmin || roles.includes('FASILITATOR');
}
function maskImei(v){
 const x=String(v||'').trim();
 if(!x)return '-';
 if(x.length<=4)return '••••';
 return '••••••••'+x.slice(-4);
}


async function loadInventoryData(){
  try{await window.hmLoadActiveRoleAssignments?.();}catch(e){console.warn('[HM] Role assignments could not be refreshed:',e);}
  inventoryCanFacilitator=false;
  inventoryCanOutletAdmin=false;
  inventoryCanHunter=false;
  inventoryCanGadgetAccess=false;
  inventoryCanApproveTransferInbox=false;
  inventoryReceiveAllowedOutlets=[];
  const activeInventoryRoles=hmInventoryActiveRoles();
  const hmDeveloper=activeInventoryRoles.includes('DEVELOPER APLIKASI')||activeInventoryRoles.includes('DEVELOPER');
  const hmDivisi=activeInventoryRoles.includes('DIVISI');
  inventoryCanFacilitator=activeInventoryRoles.includes('FASILITATOR')||hmDivisi;
  inventoryCanContentCreator=!!profile?.is_management || activeInventoryRoles.includes('CONTENT CREATOR');
  const isDeveloper=hmDeveloper;
  // Semua role aktif diperlakukan setara; jangan bergantung pada variabel hmRole tunggal.
  const isPartner=activeInventoryRoles.includes('MITRA STOCKIST')||activeInventoryRoles.some(r=>r.startsWith('ADMIN STOCKIST '));

  // Permission checks are independent. Run them together instead of serial network round-trips.
  const permissionJobs=[];
  if(profile?.user_id){
    permissionJobs.push(sb.rpc('hm_can_manage_inventory').then(r=>{if(!r.error)inventoryCanApproveTransferInbox=!!r.data;}));
    permissionJobs.push(sb.rpc('has_stock_partner_access',{p_partner_name:'MAJESTY GADGET',p_permission:'APPROVE_STOCK_IN'}).then(r=>{if(!r.error)inventoryCanGadgetAccess=!!r.data;}));
    permissionJobs.push(sb.rpc('get_inventory_receive_allowed_outlets').then(r=>{if(!r.error){inventoryReceiveAllowedOutlets=(r.data||[]).map(x=>String(x.outlet||'').trim()).filter(Boolean);inventoryCanOutletAdmin=inventoryReceiveAllowedOutlets.length>0;}}));
    if(!profile?.is_management&&!inventoryCanFacilitator&&!hmDeveloper){
      permissionJobs.push(sb.rpc('has_facilitator_inventory_access').then(r=>{if(!r.error)inventoryCanFacilitator=!!r.data;}));
    }
    // Content Creator authorization comes only from active canonical role assignments.
    // activeInventoryRoles is populated from team_role_assignments at login; never fall back to team_permissions.
    if(!profile?.is_management){
      permissionJobs.push(sb.rpc('has_hunter_inventory_access').then(r=>{if(!r.error)inventoryCanHunter=!!r.data;}));
    }
  }
  window.hmCanFacilitator=inventoryCanFacilitator;
  window.hmCanContentCreator=inventoryCanContentCreator;

  await Promise.all(permissionJobs);
  const hasSalesInventoryRole=activeInventoryRoles.includes('SALES')||activeInventoryRoles.includes('SALES CORE');
  // Sales selalu memakai katalog stok area. RLS stock_units_area_ready_visibility dan
  // stock_units_area_team_select tetap membatasi hasil pada organisasi area yang ditugaskan.
  // Jangan arahkan Sales multi-role ke stock_facilitator hanya karena flag akses legacy.
  // Multi-role: Fasilitator yang juga Admin Stockist harus melihat kedua pool stok.
  // Setiap view tetap dilindungi RLS; hasil digabung berdasarkan unit ID agar tidak duplikat.
  const canMergeFacilitatorAndStockist=isPartner&&inventoryCanFacilitator&&!profile?.is_management&&!isDeveloper;
  let stockRows=[];
  if(canMergeFacilitatorAndStockist){
    const [facilitatorResult,stockistResult]=await Promise.all([
      sb.from('stock_facilitator').select('*').order('status').order('received_at',{ascending:false}),
      sb.from('stockist_inventory').select('*').order('status').order('received_at',{ascending:false})
    ]);
    if(facilitatorResult.error&&stockistResult.error)throw facilitatorResult.error;
    if(facilitatorResult.error)console.warn('[HM] Pool stok Fasilitator tidak dapat dimuat:',facilitatorResult.error);
    if(stockistResult.error)console.warn('[HM] Pool stok Stockist tidak dapat dimuat:',stockistResult.error);
    const uniqueRows=new Map();
    for(const row of [...(facilitatorResult.data||[]),...(stockistResult.data||[])])if(row?.id)uniqueRows.set(String(row.id),row);
    stockRows=[...uniqueRows.values()].sort((a,b)=>String(a.status||'').localeCompare(String(b.status||''))||String(b.received_at||'').localeCompare(String(a.received_at||'')));
  }else{
    const stockView=(profile?.is_management||isDeveloper)?'stock_management':(isPartner?'stockist_inventory':(hasSalesInventoryRole?'stock_catalog':(inventoryCanFacilitator?'stock_facilitator':'stock_catalog')));
    const s=await sb.from(stockView).select('*').order('status').order('received_at',{ascending:false});
    if(s.error)throw s.error;
    stockRows=s.data||[];
  }
  inventoryStock=stockRows;

  // Ambil metadata stok terpisah, tetapi batasi foto pada 30 unit READY pertama.
  const ids=inventoryStock.map(x=>x.id).filter(Boolean);
  const readyPhotoIds=inventoryStock.filter(x=>x.status==='READY').slice(0,30).map(x=>x.id).filter(Boolean);
  const isJatimAreaTeam=Array.isArray(window.hmRoleAssignments)&&window.hmRoleAssignments.some(a=>a&&a.active!==false&&String(a.scope_type||'').trim().toUpperCase()==='AREA'&&String(a.scope_value||'').trim().toUpperCase()==='HELLO MAJESTY JATIM');
  const needsCost=!!profile?.is_management||isDeveloper||inventoryCanFacilitator||isJatimAreaTeam||activeInventoryRoles.some(r=>['ADMIN FINANCE','ADMIN FINANCE MAJESTY CELL','FREELANCE INTERNAL'].includes(r));
  const [costs,photos]=await Promise.all([
    needsCost&&ids.length?sb.from('stock_units').select('id,cost').in('id',ids):Promise.resolve(null),
    ids.length?sb.from('stock_units').select('id,source_type,partner_name').in('id',ids):Promise.resolve(null)
  ]);
  const photoRows=readyPhotoIds.length?await sb.from('stock_units').select('id,photo_1').in('id',readyPhotoIds):{data:[],error:null};
  if(costs&&!costs.error){
    const byId=Object.fromEntries((costs.data||[]).map(x=>[x.id,x.cost]));
    inventoryStock=inventoryStock.map(x=>({...x,cost:byId[x.id]??x.cost??null}));
  }
  if(photos&&!photos.error){
    const byId=Object.fromEntries((photos.data||[]).map(x=>[x.id,x]));
    inventoryStock=inventoryStock.map(x=>({...x,...(byId[x.id]||{})}));
  }else if(photos?.error){
    console.warn('[HM] Metadata stock tidak dapat dimuat:',photos.error);
  }
  if(photoRows&&!photoRows.error){
    const byId=Object.fromEntries((photoRows.data||[]).map(x=>[x.id,x]));
    inventoryStock=inventoryStock.map(x=>({...x,...(byId[x.id]||{})}));
  }else if(photoRows?.error)console.warn('[HM] Foto READY tidak dapat dimuat:',photoRows.error);
}
function canViewInventoryDashboard(){return !!profile?.is_management||!!inventoryCanOutletAdmin;}

async function loadWalkinApprovalCount(){
 const roles=hmInventoryActiveRoles(),isAdmin=roles.some(r=>r.startsWith('ADMIN ')),can=!!profile?.is_management||isAdmin;
 const btn=document.getElementById('walkinApprovalBtn');
 if(!can||!btn)return;
 const [w,s]=await Promise.all([
   sb.from('walkin_sale_approvals').select('id',{count:'exact',head:true}).eq('status','PENDING'),
   sb.from('stock_sale_approvals').select('id',{count:'exact',head:true}).eq('status','PENDING')
 ]);
 const count=(w.count||0)+(s.count||0);
 if(!w.error&&!s.error)btn.textContent='🚶 Persetujuan Walk-In'+(count?' ('+count+')':'');
}
window.openWalkinApprovals=async function(targetStockUnitId=''){
 // Refresh role dan outlet scope agar Admin langsung mendapat antrean outlet yang menjadi tanggung jawabnya.
 try{
   await window.hmLoadActiveRoleAssignments?.();
   const allowed=await sb.rpc('get_inventory_receive_allowed_outlets');
   if(!allowed.error){
     inventoryReceiveAllowedOutlets=(allowed.data||[]).map(x=>String(x.outlet||'').trim()).filter(Boolean);
     inventoryCanOutletAdmin=inventoryReceiveAllowedOutlets.length>0;
     const stockistCellAdmin=hmInventoryActiveRoles().some(r=>['ADMIN STOCKIST MAJESTY CELL','ADMIN MAJESTY CELL'].includes(String(r||'').trim().toUpperCase()));
     if(stockistCellAdmin&&!inventoryReceiveAllowedOutlets.some(x=>String(x||'').trim().toUpperCase()==='MAJESTY CELL'))inventoryReceiveAllowedOutlets.push('Majesty Cell');
   }
 }catch(e){console.warn('[HM] Refresh cakupan Admin Walk-In gagal:',e);}
 // Walk-In selalu memakai satu panel inline; jangan buka modal lama bersamaan.
 const legacyModal=document.getElementById('modal');
 if(legacyModal)legacyModal.classList.add('hidden');
 const walkinPanel=document.getElementById('hmMenuPanel');
 const walkinBody=document.getElementById('hmMenuPanelBody');
 if(walkinPanel)walkinPanel.classList.remove('hidden');
 if(walkinBody)walkinBody.innerHTML='<div class="box" style="text-align:center">⏳ Memuat Persetujuan Walk-In...</div>';
 const roles=hmInventoryActiveRoles();
 const isAdmin=roles.some(r=>r.startsWith('ADMIN '));
 const can=!!profile?.is_management||isAdmin;
 if(!can)return alert('Persetujuan Walk-In hanya untuk Management atau Admin outlet.');
 const reviewerOutlets=(!profile?.is_management&&isAdmin)
   ? (Array.isArray(inventoryReceiveAllowedOutlets)?inventoryReceiveAllowedOutlets:[]).map(x=>String(x||'').trim().toUpperCase()).filter(Boolean)
   : [];
 const reviewerOutletSet=new Set(reviewerOutlets);

 const [w,sale]=await Promise.all([
   sb.from('walkin_sale_approvals').select('id,stock_unit_id,requested_by,requested_at,sale_price,status,sales_user_ids').eq('status','PENDING').order('requested_at',{ascending:false}),
   sb.from('stock_sale_approvals').select('id,stock_unit_id,requested_by,requested_at,sale_price,status,customer_phone,closing_capacity,team_member_ids').eq('status','PENDING').order('requested_at',{ascending:false})
 ]);
 if(w.error)return showWalkinApprovalError(w.error);
 if(sale.error)return showWalkinApprovalError(sale.error);

 const allRows=[
   ...(w.data||[]).map(x=>({...x,approval_kind:'WALKIN'})),
   ...(sale.data||[]).map(x=>({...x,approval_kind:'STOCK'}))
 ].sort((a,b)=>new Date(b.requested_at)-new Date(a.requested_at));

 const ids=allRows.map(x=>x.stock_unit_id).filter(Boolean);
 const s=ids.length?await sb.from('stock_units').select('id,product_id,outlet,color,imei_1,cost,asking_price,status').in('id',ids):{data:[]};
 if(s.error)return showWalkinApprovalError(s.error);
 const stocks=s.data||[];
 const allowedStockIds=new Set(
   reviewerOutletSet.size
     ? stocks.filter(x=>reviewerOutletSet.has(String(x.outlet||'').trim().toUpperCase())&&String(x.status||'').trim().toUpperCase()==='READY').map(x=>x.id)
     : (profile?.is_management?stocks.map(x=>x.id):[])
 );
 const rows=allRows.filter(x=>profile?.is_management||allowedStockIds.has(x.stock_unit_id));
 const pids=[...new Set(stocks.map(x=>x.product_id).filter(Boolean))];
 const pr=pids.length?await sb.from('product_master').select('id,product,variant').in('id',pids):{data:[]};
 const products=Object.fromEntries((pr.data||[]).map(x=>[x.id,x]));
 const requesterIds=[...new Set(rows.flatMap(x=>[x.requested_by,...(Array.isArray(x.team_member_ids)?x.team_member_ids:[]),...(Array.isArray(x.sales_user_ids)?x.sales_user_ids:[]) ]).filter(Boolean))];
 let requesterProfiles=[];
 if(requesterIds.length){
   const u=await sb.rpc('get_team_profile_names',{p_user_ids:requesterIds});
   if(!u.error&&Array.isArray(u.data))requesterProfiles=u.data;
   // Fallback: the approval must still show the real requester if the name RPC
   // is unavailable or returns an incomplete result. Read only the requested IDs.
   const missingIds=requesterIds.filter(id=>!requesterProfiles.some(x=>String(x.user_id)===String(id)&&String(x.name||'').trim()));
   if(missingIds.length){
     const direct=await sb.from('team_profiles').select('user_id,name,role').in('user_id',missingIds);
     if(!direct.error&&Array.isArray(direct.data))requesterProfiles=requesterProfiles.concat(direct.data);
   }
 }
 const users=Object.fromEntries(requesterProfiles.map(x=>[x.user_id,x]));
 // Informasi Lead Aktif hanya untuk pertimbangan Management; tidak memblokir pengajuan.
 const normPhone=v=>String(v||'').replace(/\D/g,'').replace(/^0/,'62');
 const approvalPhones=[...new Set(rows.filter(x=>x.approval_kind==='STOCK').map(x=>normPhone(x.customer_phone)).filter(x=>x.length>=8))];
 let matchedLeads=[];
 if(approvalPhones.length){const since=new Date(Date.now()-7*24*60*60*1000).toISOString();const leadCheck=await sb.from('leads').select('lead_id,customer,whatsapp,outlet,cs,sales_pic,status_lead,source_platform,source_campaign,created_at,archived_at,sales_result').gte('created_at',since).is('archived_at',null).not('status_lead','in','(HASIL,CLOSED,CLOSING,GAGAL,LOST)').not('sales_result','in','(CLOSING,GAGAL,LOST)').limit(1500);if(!leadCheck.error)matchedLeads=(leadCheck.data||[]).filter(l=>approvalPhones.includes(normPhone(l.whatsapp)));}
 const leadMatchesByPhone={};matchedLeads.forEach(l=>{const k=normPhone(l.whatsapp);(leadMatchesByPhone[k]||(leadMatchesByPhone[k]=[])).push(l);});

 const title=document.getElementById('hmMenuPanelTitle'), panel=document.getElementById('hmMenuPanel'), body=document.getElementById('hmMenuPanelBody');
 const mt=document.getElementById('mt'),mb=document.getElementById('mb'),modal=document.getElementById('modal');
 const heading='🚶 Persetujuan Walk-In ('+rows.length+')';
 if(title)title.textContent=heading;

 if(!rows.length){
   const html='<div class="box" style="text-align:center"><div style="font-size:28px">✅</div><b>Tidak ada Walk-In yang menunggu verifikasi.</b><div class="small" style="margin-top:6px">Semua pengajuan sudah diproses atau belum ada pengajuan baru.</div></div>';
   if(body){body.innerHTML=html;panel?.classList.remove('hidden');panel?.scrollIntoView({behavior:'smooth',block:'start'});}
   else if(mt&&mb){mt.textContent=heading;mb.innerHTML=html;modal?.classList.remove('hidden');}
   return;
 }

 const html=rows.map((a,i)=>{
   const st=stocks.find(x=>x.id===a.stock_unit_id)||{}, p=products[st.product_id]||{}, rq=users[a.requested_by]||{};
   const isStock=a.approval_kind==='STOCK';
   const phoneKey=normPhone(a.customer_phone);
   const leadHits=isStock?(leadMatchesByPhone[phoneKey]||[]):[];
   const leadStatus=!phoneKey?'BELUM TERVERIFIKASI':(leadHits.length?'LEAD AKTIF DITEMUKAN':'TIDAK DITEMUKAN DI LEADS 7 HARI');
   const leadInfo=leadHits.map(l=>{const src=[l.source_platform,l.source_campaign].filter(Boolean).join(' / ')||'Sumber tidak tercatat';return '<div class="small" style="margin-top:5px;padding:7px;border-left:3px solid #d97706;background:rgba(217,119,6,.08)"><b>'+esc(l.customer||'Customer')+'</b> • '+esc(l.status_lead||'-')+'<br>CS: '+esc(l.cs||'-')+' • Sales PIC: '+esc(l.sales_pic||'-')+'<br>Sumber: '+esc(src)+' • Outlet: '+esc(l.outlet||'-')+'<br>Lead: '+esc(l.lead_id||'-')+'</div>';}).join('');
   const customerBlock=isStock?'<div class="small">📱 Customer: <b>'+esc(a.customer_phone||'Belum diisi')+'</b></div><div class="small" style="margin-top:8px;padding:9px;border-radius:8px;background:'+(leadHits.length?'rgba(217,119,6,.12)':'rgba(22,163,74,.08)')+'"><b>🔎 Pemeriksaan Lead: '+esc(leadStatus)+'</b><br>'+leadInfo+(leadInfo?'':'<br>Tidak ada kecocokan pada data Leads 7 hari terakhir atau perlu verifikasi manual.')+'<div style="margin-top:5px">Indikator ini bukan penolakan otomatis. Keputusan tetap oleh Management.</div></div>':'';
   const isAdmin=hmInventoryActiveRoles().some(r=>r.startsWith('ADMIN '));
   const stockOutlet=String(st.outlet||'').trim().toUpperCase();
   const adminHasStockOutlet=isAdmin&&(Array.isArray(inventoryReceiveAllowedOutlets)&&inventoryReceiveAllowedOutlets.some(o=>String(o||'').trim().toUpperCase()===stockOutlet));
   // Facilitator tetap dapat memantau antrean, tetapi bukan pihak yang menyetujui closing stock.
   const reviewerAllowed=isStock?(!!profile?.is_management||hmInventoryHasAnyRole('DEVELOPER','DEVELOPER APLIKASI')||adminHasStockOutlet):(!!profile?.is_management||isAdmin);
   const canReview=reviewerAllowed&&String(rq.user_id||'')!==String(profile?.user_id||'');
   const memberIds=Array.isArray(a.team_member_ids)?a.team_member_ids:Array.isArray(a.sales_user_ids)?a.sales_user_ids:[];
   const memberNames=[...new Set(memberIds.filter(id=>String(id)!==String(a.requested_by)).map(id=>users[id]?.name).filter(Boolean))];
   const capacity=String(a.closing_capacity||'SALES_CORE').toUpperCase();
    const sourceLabel=isStock?(capacity==='FREELANCE_INTERNAL'?'🟣 TRX FREELANCE':'🔵 TRX SALES / WALK-IN'):'🚶 WALK-IN';
   const priceLabel=isStock?'Harga Closing':'Harga Walk-In';
   const action=isStock
     ? `<button class="success" onclick="reviewUnifiedWalkin('${a.id}','STOCK','APPROVE')">✓ Setujui & SOLD</button><button class="danger" onclick="reviewUnifiedWalkin('${a.id}','STOCK','REJECT')">✕ Tolak</button>`
     : `<button class="success" onclick="reviewUnifiedWalkin('${a.id}','WALKIN','APPROVE')">✓ Setujui & SOLD</button><button class="danger" onclick="reviewUnifiedWalkin('${a.id}','WALKIN','REJECT')">✕ Tolak</button>`;
   return '<div class="lead" data-walkin-stock-id="'+esc(a.stock_unit_id||'')+'" style="'+(targetStockUnitId&&String(a.stock_unit_id)===String(targetStockUnitId)?'border:2px solid #16a34a;box-shadow:0 0 0 3px rgba(22,163,74,.14);':'')+'"><div class="small" style="font-weight:800;margin-bottom:4px">'+(targetStockUnitId&&String(a.stock_unit_id)===String(targetStockUnitId)?'🎯 TRANSAKSI DARI LINK WHATSAPP · ':'')+sourceLabel+'</div><b>'+String(i+1).padStart(2,'0')+'. '+esc(p.product||'Produk')+(p.variant?' — '+esc(p.variant):'')+'</b><div class="small">📍 Outlet: <b>'+esc(st.outlet||'-')+'</b><br>🕒 Diajukan: <b>'+new Date(a.requested_at).toLocaleString('id-ID')+'</b><br>👤 Sales Utama: <b>'+esc(rq.name||'User')+'</b><br>🤝 Sales Pendamping: <b>'+esc(memberNames.join(', ')||'Tidak ada')+'</b></div>'+customerBlock+'<div>'+priceLabel+': <b>Rp'+Number(a.sale_price||0).toLocaleString('id-ID')+'</b> • Modal: Rp'+Number(st.cost||0).toLocaleString('id-ID')+'</div><div class="small">Status: MENUNGGU VERIFIKASI</div>'+(canReview?'<div class="row" style="margin-top:8px">'+action+'</div>':'<div class="small" style="margin-top:8px">⏳ Menunggu verifikasi pihak yang berwenang.</div>')+'</div>';
 }).join('');

 if(mt)mt.textContent=heading;
 if(body){
   body.innerHTML=html;
   panel?.classList.remove('hidden');
   panel?.scrollIntoView({behavior:'smooth',block:'start'});
   if(targetStockUnitId){setTimeout(()=>{const target=body.querySelector('[data-walkin-stock-id="'+String(targetStockUnitId).replace(/[^a-zA-Z0-9_-]/g,'')+'"]');if(target)target.scrollIntoView({behavior:'smooth',block:'center'});},250);}
 }else if(mb){
   mb.innerHTML=html;
   modal?.classList.remove('hidden');
 }
 if(modal)modal.classList.add('hidden');
}
function showWalkinApprovalError(err){
 const msg=String(err?.message||err||'Terjadi kesalahan');
 console.error('[HM] Persetujuan Walk-In:',err);
 const panel=document.getElementById('hmMenuPanel'),body=document.getElementById('hmMenuPanelBody');
 if(panel&&body){
   body.innerHTML='<div class="box" style="color:#b42318"><b>Persetujuan Walk-In gagal dimuat</b><div style="margin-top:6px">'+esc(msg)+'</div></div>';
   panel.classList.remove('hidden');
   panel.scrollIntoView({behavior:'smooth',block:'start'});
 }else alert(msg);
}
async function reviewUnifiedWalkin(id,kind,action){
 let note=null;
 if(action==='REJECT'){
   note=prompt(kind==='STOCK'?'Alasan penolakan Closing Stock:':'Alasan penolakan Walk-In:')||'';
   if(!note.trim())return alert('Alasan wajib diisi.');
 }
 const rpcName=kind==='STOCK'?'review_stock_sale_approval':'review_walkin_sale_approval';
 try{
   const r=await sb.rpc(rpcName,{p_approval_id:id,p_action:action,p_note:note});
   if(r.error){
     const table=kind==='STOCK'?'stock_sale_approvals':'walkin_sale_approvals';
     const verify=await sb.from(table).select('status').eq('id',id).maybeSingle();
     const finalStatus=String(verify?.data?.status||'').toUpperCase();
     if(finalStatus!==(action==='APPROVE'?'APPROVED':'REJECTED')) throw r.error;
     console.warn('[HM] RPC returned error but requested approval status is already saved:',r.error);
   }
   const table=kind==='STOCK'?'stock_sale_approvals':'walkin_sale_approvals';
   const approvalSelect=kind==='STOCK'?'stock_unit_id,sale_id,sale_price,requested_by,team_member_ids,payment_method_id,pay_now':'stock_unit_id,sale_id,sale_price,requested_by,sales_user_ids';
   const approval=await sb.from(table).select(approvalSelect).eq('id',id).maybeSingle();
   const stockId=approval.data?.stock_unit_id;
   let st={},productLabel='Produk',requesterName='Sales',salesCompanion='Tidak ada',paymentLabel='Belum ada pembayaran tercatat';
   const memberIds=Array.isArray(approval.data?.team_member_ids)?approval.data.team_member_ids:Array.isArray(approval.data?.sales_user_ids)?approval.data.sales_user_ids:[];
   const profileIds=[...new Set([approval.data?.requested_by,...memberIds].filter(Boolean))];
   let people=[];
   if(profileIds.length){
     const person=await sb.rpc('get_team_profile_names',{p_user_ids:profileIds});
     if(!person.error&&Array.isArray(person.data))people=person.data;
     // Fallback langsung ke profil tim untuk semua ID yang belum terpetakan.
     // RPC nama dapat mengembalikan hasil parsial (mis. role freelance/internal),
     // tetapi pendamping tetap harus ditampilkan sesuai team_member_ids pengajuan.
     const missingProfileIds=profileIds.filter(uid=>!people.some(p=>String(p.user_id)===String(uid)&&String(p.name||'').trim()));
     if(missingProfileIds.length){
       const directProfiles=await sb.from('team_profiles').select('user_id,name').in('user_id',missingProfileIds);
       if(!directProfiles.error&&Array.isArray(directProfiles.data))people=people.concat(directProfiles.data);
       else console.warn('[HM] Fallback nama Sales Walk-In gagal:',directProfiles.error);
     }
   }
   requesterName=people.find(x=>String(x.user_id)===String(approval.data?.requested_by))?.name||requesterName;
   const companionNames=[...new Set(memberIds
     .filter(x=>String(x)!==String(approval.data?.requested_by))
     .map(x=>people.find(p=>String(p.user_id)===String(x))?.name)
     .filter(name=>String(name||'').trim())
     .map(name=>String(name).trim()))];
   if(companionNames.length)salesCompanion=companionNames.join(', ');
   if(stockId){
     const stockRes=await sb.from('stock_units').select('product_id,imei_1,outlet,cost,source_type,partner_name').eq('id',stockId).maybeSingle();
     if(stockRes.error)throw new Error('Detail stok tidak dapat dibaca: '+stockRes.error.message);
     st=stockRes.data||{};
     if(st.product_id){
       const p=await sb.from('product_master').select('product,variant,color').eq('id',st.product_id).maybeSingle();
       if(p.error)throw new Error('Master produk tidak dapat dibaca: '+p.error.message);
       if(p.data)productLabel=[p.data.product,p.data.variant,p.data.color].filter(Boolean).join(' — ');
     }
     if(!st.outlet&&approval.data?.sale_id){
       const saleOutlet=await sb.from('sales_transactions').select('outlet').eq('id',approval.data.sale_id).maybeSingle();
       if(!saleOutlet.error&&saleOutlet.data?.outlet)st.outlet=saleOutlet.data.outlet;
     }
     if(action==='APPROVE'){
       await cleanupTerminalStockPhotos(stockId);
       const saleId=approval.data?.sale_id||null;
       if(saleId){
         const stockSource=String(st.source_type||'').toUpperCase();
         const partner=String(st.partner_name||'');
         const isStockistConsignment=stockSource==='STOCKIST' && /^(majesty cell|majesty gadget|majesty store)$/i.test(partner.trim());
         const sync=await sb.functions.invoke('accurate-sync',{body:{action:isStockistConsignment?'sync_consign_journal':'sync_sale',sale_id:saleId}});
         if(sync.error||!sync.data?.ok){
           console.warn('[HM Accurate] Approved Walk-In tersimpan; sync otomatis belum terkonfirmasi. Management dapat memeriksa Accurate Sync Monitor:',sync.error||sync.data);
         }else console.info('[HM Accurate] Approved Walk-In berhasil disinkronkan:',sync.data);
       }
     }
   }
   const saleId=approval.data?.sale_id||null;
   if(saleId){
     const pays=await sb.from('sales_payments').select('amount,payment_method_id,payment_methods(name,code)').eq('sale_id',saleId).is('reversed_at',null).order('payment_date',{ascending:true});
     if(!pays.error&&Array.isArray(pays.data)&&pays.data.length){
       const grouped={};
       pays.data.forEach(p=>{const method=p.payment_methods?.name||p.payment_methods?.code||'Metode tidak diketahui';grouped[method]=(grouped[method]||0)+Number(p.amount||0);});
       paymentLabel=Object.entries(grouped).map(([name,amount])=>name+' — Rp'+amount.toLocaleString('id-ID')).join(' + ');
     }
   }
   if(paymentLabel==='Belum ada pembayaran tercatat'&&kind==='STOCK'&&approval.data?.payment_method_id){
     const pm=await sb.from('payment_methods').select('name,code').eq('id',approval.data.payment_method_id).maybeSingle();
     if(!pm.error&&pm.data)paymentLabel=pm.data.name||pm.data.code||paymentLabel;
   }
   const msg=[
     action==='APPROVE'?'✅ *PERSETUJUAN TRANSAKSI BERHASIL*':'❌ *PENGAJUAN TRANSAKSI DITOLAK*',
     '',
     action==='APPROVE'?'Permohonan closing telah diperiksa dan *DISETUJUI*.':'Permohonan closing *DITOLAK* setelah dilakukan pemeriksaan.',
     '',
     '📦 *DETAIL TRANSAKSI*',
     '• Jenis: '+(kind==='STOCK'?'Closing Stock Siap Jual':'Closing Walk-In'),
     '• Produk: '+productLabel,
     '• Outlet: '+(st.outlet||'-'),
     '• Sales Utama: '+requesterName,
     '• Sales Pendamping: '+salesCompanion,
     '• Harga Closing: *Rp'+Number(approval.data?.sale_price||0).toLocaleString('id-ID')+'*',
     '• Metode Pembayaran: '+paymentLabel,
     '',
     '📌 *STATUS TRANSAKSI*',
     action==='APPROVE'?'*SOLD — DISETUJUI*':'*DITOLAK*',
     ...(action==='REJECT'?['Catatan: '+note]:[]),
     '',
     action==='APPROVE'?'Transaksi telah mendapatkan persetujuan dan dinyatakan selesai.':'Silakan hubungi Management apabila diperlukan tindak lanjut.',
     '',
     '— *HELLO MAJESTY*',
     '_Built on Trust._'
   ].join(String.fromCharCode(10));
   closeModal();
   await Promise.allSettled([renderInventory(),loadWalkinApprovalCount()]);
   if(action==='APPROVE'){
     // Setelah persetujuan berhasil, langsung buka WhatsApp APK melalui native bridge.
     // Tidak menampilkan panel persetujuan atau tombol share tambahan.
     window.hmApprovalWhatsAppMessage=msg;
     if(window.HelloMajestyNative&&typeof window.HelloMajestyNative.openWhatsAppMessage==='function'){
       window.HelloMajestyNative.openWhatsAppMessage(msg);
     }else{
       window.location.href='https://api.whatsapp.com/send?text='+encodeURIComponent(msg);
     }
   }else{
     // Penolakan cukup diperbarui di daftar; tidak perlu membuka WhatsApp.
     await window.openWalkinApprovals();
     alert('Pengajuan closing telah ditolak.');
   }
 }catch(e){
    alert((kind==='STOCK'?'Verifikasi Closing Stock gagal: ':'Verifikasi Walk-In gagal: ')+String(e?.message||e));
 }
}
async function reviewWalkinSale(id,action){
 let note=null;
 if(action==='REJECT'){note=prompt('Alasan penolakan Walk-In:')||'';if(!note.trim())return alert('Alasan wajib diisi.');}
 try{
  const r=await sb.rpc('review_walkin_sale_approval',{p_approval_id:id,p_action:action,p_note:note});
  if(r.error)throw r.error;
  if(action==='APPROVE'){
   const approved=await sb.from('walkin_sale_approvals').select('stock_unit_id').eq('id',id).maybeSingle();
   if(approved.data?.stock_unit_id)await cleanupTerminalStockPhotos(approved.data.stock_unit_id);
  }
  await Promise.allSettled([renderInventory(),loadWalkinApprovalCount()]);
  if(typeof window.openWalkinApprovals==='function')await window.openWalkinApprovals();
  alert(action==='APPROVE'?'Walk-In disetujui dan transaksi menjadi SOLD.':'Walk-In ditolak.');
 }catch(e){alert('Verifikasi Walk-In gagal: '+String(e?.message||e));}
}

function canReceiveStock(){const roles=hmInventoryActiveRoles();const outletAdmin=window.hmIsOutletAdmin===true||window.hmIsPlazaOutletAdmin===true;return !!profile?.is_management||roles.includes('MITRA STOCKIST')||outletAdmin||inventoryReceiveAllowedOutlets.length>0;}
function inventoryReviewerRole(){const roles=typeof window.hmInventoryActiveRoles==='function'?window.hmInventoryActiveRoles():(Array.isArray(window.hmRoles)?window.hmRoles:[]);return (Array.isArray(roles)?roles:[]).map(x=>String(x||'').trim().toUpperCase().replace(/[_-]+/g,' ')).join(' ')}
// Permission tambahan admin stockist dimuat dari database agar role utama tidak menimpa hak admin unit.
window.hmInventoryReviewerPermissions=window.hmInventoryReviewerPermissions||{roles:[],partners:[]};
async function loadInventoryReviewerPermissions(){
 const uid=String(profile?.user_id||'');if(!uid)return;
 const [rr,ar]=await Promise.all([
  sb.from('team_role_assignments').select('role,scope_type,scope_value').eq('user_id',uid).eq('active',true),
  sb.from('stock_outlet_user_access').select('partner_name,can_approve_stock_in').eq('user_id',uid).eq('active',true).eq('can_approve_stock_in',true)
 ]);
 const roles=(rr.data||[]).map(x=>String(x.role||'').trim().toUpperCase().replace(/[_-]+/g,' '));
 if(rr.error||!roles.some(x=>x.includes('MAJESTY CELL'))){
  // Fallback ke pemeriksaan role melalui RPC SECURITY DEFINER, tetap memakai user_id akun yang sedang login.
  for(const role of ['ADMIN MAJESTY CELL','ADMIN STOCKIST MAJESTY CELL']){
   const check=await sb.rpc('has_additional_role',{p_user_id:uid,p_role:role});
   if(!check.error&&check.data===true&&!roles.includes(role))roles.push(role);
  }
 }
 if(rr.error)console.warn('[HM] Additional reviewer roles query gagal; memakai verifikasi RPC:',rr.error);
 if(ar.error)console.warn('[HM] Stockist approval access gagal dimuat:',ar.error);
 window.hmInventoryReviewerPermissions={roles,partners:(ar.data||[]).map(x=>String(x.partner_name||'').trim().toUpperCase()),scopes:(rr.data||[]).filter(x=>String(x.scope_type||'').trim().toUpperCase()==='STOCKIST'&&String(x.role||'').trim().toUpperCase().replace(/[_-]+/g,' ').startsWith('ADMIN')).map(x=>String(x.scope_value||'').trim().toUpperCase())};
}
function canReviewInventoryReceive(requesterRole,isCell,requestedBy,partnerName,stockOutlet,requestedByOutlet,requesterManagement){
 const active=hmInventoryActiveRoles(),self=String(profile?.user_id||'')===String(requestedBy||''),developer=active.includes('DEVELOPER')||active.includes('DEVELOPER APLIKASI'),management=!!profile?.is_management||active.includes('DIVISI')||developer,partner=String(partnerName||'').trim().toUpperCase(),source=String(stockOutlet||'').trim().toUpperCase(),permissions=window.hmInventoryReviewerPermissions||{roles:[],partners:[]},roles=[...new Set([...(permissions.roles||[]),...active])],partners=(permissions.partners||[]).map(x=>String(x||'').trim().toUpperCase()),scopes=(permissions.scopes||[]).map(x=>String(x||'').trim().toUpperCase()),partnerAdmin=roles.includes('ADMIN '+partner)||roles.includes('ADMIN STOCKIST '+partner)||partners.includes(partner)||scopes.includes(partner),outletAdmin=roles.includes('ADMIN '+source)||inventoryCanOutletAdmin&&String(stockOutlet||'').trim().toUpperCase()===String(profile?.outlet||'').trim().toUpperCase(),isCellRequest=partner==='MAJESTY CELL'&&(isCell===true||String(isCell).toLowerCase()==='true');
 if(self)return false;
 // Barang sumber Management tetap hanya diproses Management.
 if(String(requesterRole||'').toUpperCase().includes('MANAGEMENT')||source==='MANAGEMENT')return management;
 // Setiap Admin Stockist hanya menyetujui pengajuan dari stockist yang menjadi scope aktifnya.
 if(partnerAdmin)return true;
 // Aturan khusus Majesty Cell tetap dibatasi pada admin Majesty Cell/Management.
 if(isCellRequest)return management||roles.includes('ADMIN MAJESTY CELL')||roles.includes('ADMIN STOCKIST MAJESTY CELL')||partners.includes('MAJESTY CELL')||active.includes('ADMIN FINANCE MAJESTY CELL');
 // Admin outlet penerima dapat menyetujui pengajuan yang ditujukan ke outletnya.
 return management||outletAdmin;
}
async function loadInventoryApprovalCount(){const me=inventoryReviewerRole(),active=hmInventoryActiveRoles(),btn=document.getElementById('inventoryApprovalBtn');if(!btn)return;if(!profile?.user_id){btn.hidden=true;btn.style.display='none';return;}await loadInventoryReviewerPermissions();const permissions=window.hmInventoryReviewerPermissions||{roles:[],partners:[]},hasStockistApproval=(permissions.roles||[]).some(r=>r.startsWith('ADMIN ')||r.startsWith('ADMIN STOCKIST '))||(permissions.partners||[]).length>0;const roleAllowed=!!profile?.is_management||active.some(r=>['DIVISI','DEVELOPER','DEVELOPER APLIKASI','FASILITATOR','MITRA STOCKIST','ADMIN FINANCE MAJESTY CELL'].includes(r))||inventoryCanOutletAdmin||hasStockistApproval;if(!roleAllowed){btn.hidden=true;btn.style.display='none';return;}btn.hidden=false;btn.style.display='';const r=await sb.from('inventory_receive_approvals').select('id,stock_unit_id,requested_by').eq('status','PENDING');if(r.error)return;let rows=r.data||[];const management=!!profile?.is_management||active.some(r=>['DIVISI','DEVELOPER','DEVELOPER APLIKASI'].includes(r));if(!management){const ids=rows.map(x=>x.stock_unit_id).filter(Boolean);const sr=ids.length?await sb.from('stock_units').select('id,outlet,source_type,partner_name').in('id',ids):{data:[],error:null};if(sr.error)return;const stocks=sr.data||[],myOutlet=String(profile?.outlet||'').trim().toUpperCase();rows=rows.filter(a=>{const st=stocks.find(x=>x.id===a.stock_unit_id)||{},cell=String(st.source_type||'').toUpperCase()==='STOCKIST'&&String(st.partner_name||'').trim().toUpperCase()==='MAJESTY CELL';const roles=window.hmInventoryReviewerPermissions?.roles||[],partners=window.hmInventoryReviewerPermissions?.partners||[],partner=String(st.partner_name||'').trim().toUpperCase(),destination=String(st.outlet||'').trim().toUpperCase(),partnerAdmin=roles.includes('ADMIN '+partner)||roles.includes('ADMIN STOCKIST '+partner)||partners.includes(partner),isCellAdmin=roles.includes('ADMIN MAJESTY CELL')||roles.includes('ADMIN STOCKIST MAJESTY CELL')||partners.includes('MAJESTY CELL'),cellScope=partner==='MAJESTY CELL'||destination==='MAJESTY CELL',mitraForPartner=active.includes('MITRA STOCKIST')&&myOutlet===partner,facilitatorForOutlet=(active.includes('FASILITATOR')||inventoryCanOutletAdmin)&&destination===myOutlet,gadget=partner==='MAJESTY GADGET'&&inventoryCanGadgetAccess;return String(a.requested_by||'')!==String(profile?.user_id||'')&&((isCellAdmin&&cellScope)||partnerAdmin||mitraForPartner||facilitatorForOutlet||gadget||active.includes('ADMIN FINANCE MAJESTY CELL'))&&(cell||cellScope||partnerAdmin||gadget||facilitatorForOutlet);});}btn.textContent='🔔 Persetujuan Barang Masuk'+(rows.length?' ('+rows.length+')':'');}
window.openInventoryApprovals=async function(){await loadInventoryReviewerPermissions();const me=inventoryReviewerRole(); console.log('[HM] openInventoryApprovals loaded v20261206-stockist-additional-role-fix-1');const canApprove=!!profile?.user_id;if(!canApprove)return alert('Profil pengguna belum siap. Silakan refresh aplikasi.');const a=await sb.from('inventory_receive_approvals').select('id,stock_unit_id,requested_by,requested_at,status,review_note').eq('status','PENDING').order('requested_at',{ascending:false});if(a.error)return alert(a.error.message);let rows=a.data||[];$('mt').textContent='🔔 Persetujuan Barang Masuk ('+rows.length+')';if(!rows.length){$('mb').innerHTML='<div class="box" style="text-align:center"><div style="font-size:28px">✅</div><b>Tidak ada Barang Masuk yang menunggu verifikasi.</b><div class="small" style="margin-top:6px">Semua pengajuan sudah diproses atau belum ada pengajuan baru.</div></div>';const panel=document.getElementById('hmMenuPanel'),body=document.getElementById('hmMenuPanelBody'),title=document.getElementById('hmMenuPanelTitle');if(panel&&body){if(title)title.textContent=$('mt').textContent;body.replaceChildren(...Array.from($('mb').childNodes));panel.classList.remove('hidden');panel.scrollIntoView({behavior:'smooth',block:'start'});}else $('modal').classList.remove('hidden');return;}const ids=rows.map(x=>x.stock_unit_id);const s=await sb.from('stock_units').select('id,product_id,outlet,imei_1,cost,asking_price,partner_name,source_type,status,photo_1,photo_2,photo_3,photo_4,photo_5').in('id',ids);if(s.error)return alert(s.error.message);const stocks=s.data||[];const pids=[...new Set(stocks.map(x=>x.product_id).filter(Boolean))];const pr=pids.length?await sb.from('product_master').select('id,product,variant').in('id',pids):{data:[]};const products=Object.fromEntries((pr.data||[]).map(x=>[x.id,x]));let u=await sb.rpc('get_inventory_receive_requester_profiles',{p_user_ids:rows.map(x=>x.requested_by).filter(Boolean)});if(u.error||!(u.data||[]).length){const fallback=await sb.from('team_profiles').select('user_id,name,role,outlet,is_management').in('user_id',rows.map(x=>x.requested_by).filter(Boolean));if(!fallback.error)u={data:fallback.data||[]};else console.warn('[HM] Nama pengaju barang masuk tidak dapat dimuat:',u.error||fallback.error);}const users=Object.fromEntries((u.data||[]).map(x=>[x.user_id,x]));rows=rows.filter(a=>{const st=stocks.find(x=>x.id===a.stock_unit_id)||{},rq=users[a.requested_by]||{},isCell=String(st.source_type||'').toUpperCase()==='STOCKIST'&&String(st.partner_name||'').trim().toUpperCase()==='MAJESTY CELL';return canReviewInventoryReceive(rq.role,isCell,a.requested_by,st.partner_name,st.outlet,rq.outlet,!!rq.is_management);});if(!rows.length){$('mt').textContent='🔔 Persetujuan Barang Masuk (0)';$('mb').innerHTML='<div class="box" style="text-align:center"><b>Tidak ada pengajuan yang memerlukan persetujuan akun ini.</b></div>';const panel=document.getElementById('hmMenuPanel'),body=document.getElementById('hmMenuPanelBody'),title=document.getElementById('hmMenuPanelTitle');if(panel&&body){if(title)title.textContent=$('mt').textContent;body.replaceChildren(...Array.from($('mb').childNodes));panel.classList.remove('hidden');panel.scrollIntoView({behavior:'smooth',block:'start'});}else $('modal').classList.remove('hidden');return;} $('mb').innerHTML=rows.map((a,i)=>{const s=stocks.find(x=>x.id===a.stock_unit_id)||{},p=products[s.product_id]||{},rq=users[a.requested_by]||{},rqRole=String(rq.role||'').trim().toUpperCase().replace(/_/g,' '),isCell=String(s.source_type||'').toUpperCase()==='STOCKIST'&&String(s.partner_name||'').trim().toUpperCase()==='MAJESTY CELL',canReview=canReviewInventoryReceive(rqRole,isCell,a.requested_by,s.partner_name,s.outlet,rq.outlet,!!rq.is_management);return '<div class="lead"><b>'+String(i+1).padStart(2,'0')+'. '+esc(p.product||'Produk')+(p.variant?' — '+esc(p.variant):'')+'</b><div class="small">📍 Outlet: <b>'+esc(s.outlet||'-')+'</b><br>🕒 Diinput: <b>'+new Date(a.requested_at).toLocaleString('id-ID')+'</b><br>👤 Diinput oleh: <b>'+esc(rq.name||'User')+'</b></div><div>IMEI: '+esc(canViewFullImei()?(s.imei_1||'-'):maskImei(s.imei_1))+' • Modal: <b>Rp'+Number(s.cost||0).toLocaleString('id-ID')+'</b> • Jual: Rp'+Number(s.asking_price||0).toLocaleString('id-ID')+'</div><div class="small">Partner: '+esc(s.partner_name||'-')+' • Status: MENUNGGU APPROVED</div>'+hmApprovalPhotoStrip(s)+(canReview?'<div class="row" style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap"><button class="success" onclick="reviewInventoryReceive(\''+a.stock_unit_id+'\',\'APPROVE\')">✓ Setujui & Masukkan ke Stock</button><button class="danger" onclick="reviewInventoryReceive(\''+a.stock_unit_id+'\',\'REJECT\')">✕ Tolak Barang Masuk</button></div>':'<div class="small" style="margin-top:8px;font-weight:700">⏳ Menunggu persetujuan Mitra atau Divisi.</div>')+'</div>';}).join('');const panel=document.getElementById('hmMenuPanel'),body=document.getElementById('hmMenuPanelBody'),title=document.getElementById('hmMenuPanelTitle');if(panel&&body){if(title)title.textContent=$('mt').textContent||'🔔 Persetujuan Barang Masuk';body.replaceChildren(...Array.from($('mb').childNodes));panel.classList.remove('hidden');panel.scrollIntoView({behavior:'smooth',block:'start'});}else $('modal').classList.remove('hidden');}

function hmApprovalPhotoStrip(s){
 const photos=[s?.photo_1,s?.photo_2,s?.photo_3,s?.photo_4,s?.photo_5].filter(url=>typeof url==='string'&&url.trim());
 if(!photos.length)return '';
 return '<div style="margin-top:8px"><b style="font-size:13px">📷 Foto Unit ('+photos.length+')</b><div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">'+photos.map((url,i)=>'<img src="'+esc(url)+'" alt="Foto '+(i+1)+'" loading="lazy" style="display:block;width:64px;height:64px;max-width:64px;object-fit:cover;border-radius:7px;border:1px solid #ddd;flex:0 0 64px">').join('')+'</div></div>';
}
// UI persetujuan retur konsinyasi dihapus dari panel Persetujuan Barang Masuk.
// Alur persetujuan Barang Masuk standar tetap menggunakan window.openInventoryApprovals.


async function reviewInventoryReceive(stockId,action){
 const label=action==='APPROVE'?'Setujui':action==='REJECT'?'Tolak':'Minta koreksi';
 let note='';
 if(action!=='APPROVE'){
  note=prompt(label+' Barang Masuk. Catatan wajib diisi:')||'';
  if(!note.trim())return alert('Catatan wajib diisi.');
 }
 // Jangan membuka about:blank sebelum RPC selesai.
 // Pada Android WebView, tab kosong dapat tampil sebagai halaman putih dan membuat pengguna mengira persetujuan macet.
 const buttons=[...document.querySelectorAll('button[onclick*="'+String(stockId)+'"]')];
 buttons.forEach(btn=>{btn.disabled=true;btn.dataset.hmApprovalBusy='1';});
 try{
  const r=await sb.rpc('review_inventory_receive',{p_stock_unit_id:stockId,p_action:action,p_note:note||null});
  if(r.error)throw r.error;
  const nl=String.fromCharCode(10);let waMessage='';
  if(action==='APPROVE'){
   const q=await sb.from('stock_units').select('product_id,color,imei_1,imei_2,cost,outlet,partner_name,source_type').eq('id',stockId).maybeSingle();
   if(q.error)console.warn('[HM] Detail barang disetujui tidak dapat dimuat:',q.error);
   const st=q.data||{};
   let productLabel='';
   if(st.product_id){
    const p=await sb.from('product_master').select('product,variant,color').eq('id',st.product_id).maybeSingle();
    if(!p.error&&p.data)productLabel=[p.data.product,p.data.variant,st.color||p.data.color].filter(Boolean).join(' — ');
   }
   waMessage=['✅ *BARANG MASUK DISETUJUI*','', 'Produk: '+(productLabel||'Produk'),'IMEI: '+(st.imei_1||'-'),'IMEI 2/EID: '+(st.imei_2||'-'),'Modal: Rp '+Number(st.cost||0).toLocaleString('id-ID'),'Outlet tujuan: '+(st.outlet||'-'),'Sumber: '+(st.partner_name||st.source_type||'-'),'Status: *STOCK READY*','','— *HELLO MAJESTY*','_Built on Trust._'].join(nl);
  }else{
   waMessage=[action==='REJECT'?'❌ *BARANG MASUK DITOLAK*':'📝 *BARANG MASUK PERLU KOREKSI*','', 'ID stok: '+stockId,'Catatan: '+note,'','','— *HELLO MAJESTY*','_Built on Trust._'].join(nl);
  }
  const jobs=[];
  if(typeof renderInventory==='function')jobs.push(Promise.resolve().then(()=>renderInventory()));
  if(typeof loadInventoryApprovalCount==='function')jobs.push(Promise.resolve().then(()=>loadInventoryApprovalCount()));
  await Promise.allSettled(jobs);
  if(typeof window.openInventoryApprovals==='function')await window.openInventoryApprovals();
   // Tidak tampilkan popup sukses; lanjutkan langsung ke WhatsApp.
  if(action==='APPROVE'){
   const waUrl='https://wa.me/?text='+encodeURIComponent(waMessage);
   if(window.HelloMajestyNative&&typeof window.HelloMajestyNative.openWhatsAppMessage==='function'){
    window.HelloMajestyNative.openWhatsAppMessage(waMessage);
   }else{
    const encodedText=encodeURIComponent(waMessage);
    const isAndroid=/Android/i.test(navigator.userAgent||'');
    if(isAndroid){
     // Buka aplikasi WhatsApp langsung dari Chrome Android, bukan halaman perantara api.whatsapp.com.
     // Chrome akan memakai browser_fallback_url hanya jika aplikasi WhatsApp tidak tersedia.
     const fallback='https://wa.me/?text='+encodedText;
     const intentUrl='intent://send?text='+encodedText+
      '#Intent;scheme=whatsapp;package=com.whatsapp;S.browser_fallback_url='+
      encodeURIComponent(fallback)+';end';
     window.location.href=intentUrl;
    }else{
     window.location.href=waUrl;
    }
   }
  }
 }catch(e){
  console.error('[HM] reviewInventoryReceive:',e);
  alert('Persetujuan Barang Masuk gagal: '+String(e?.message||e));
  if(typeof loadInventoryApprovalCount==='function')await loadInventoryApprovalCount().catch(()=>{});
  if(typeof window.openInventoryApprovals==='function')await window.openInventoryApprovals().catch(()=>{});
 }finally{
  buttons.forEach(btn=>{btn.disabled=false;delete btn.dataset.hmApprovalBusy;});
 }
}
async function openMyClosings(){
  try{
    if(!profile?.user_id)return alert('Profil belum siap. Silakan refresh aplikasi.');
    const me=String(profile.name||'').trim();
    const uid=String(profile.user_id||'');
    // Default Closing Saya = bulan berjalan (berdasarkan tanggal pengajuan/closing).
    const now=new Date();
    const monthStart=new Date(now.getFullYear(),now.getMonth(),1);
    const nextMonth=new Date(now.getFullYear(),now.getMonth()+1,1);
    const monthStartISO=monthStart.toISOString();
    const nextMonthISO=nextMonth.toISOString();
    const [leadA,leadB,stockA,stockB,walkA,walkB,salesA]=await Promise.all([
      sb.from('leads').select('lead_id,customer,outlet,product,sales_claimed_by,sales_result,updated_at,created_at').eq('sales_result','CLOSING').eq('sales_claimed_by',me).gte('updated_at',monthStartISO).lt('updated_at',nextMonthISO).order('updated_at',{ascending:false}).limit(100),
      sb.from('leads').select('lead_id,customer,outlet,product,sales_claimed_by,sales_result,updated_at,created_at').eq('sales_result','CLOSING').eq('sales_pic',me).gte('updated_at',monthStartISO).lt('updated_at',nextMonthISO).order('updated_at',{ascending:false}).limit(100),
      // Closing Saya hanya memuat pengajuan yang dibuat oleh akun ini, bukan daftar anggota tim fasilitator.
      sb.from('stock_sale_approvals').select('id,stock_unit_id,outlet,requested_by,sale_price,status,requested_at,reviewed_at,review_note,sale_id').eq('requested_by',uid).gte('requested_at',monthStartISO).lt('requested_at',nextMonthISO).order('requested_at',{ascending:false}).limit(100),
      // Pengajuan closing yang melibatkan akun ini sebagai Sales pendamping.
      sb.from('stock_sale_approvals').select('id,stock_unit_id,outlet,requested_by,sale_price,status,requested_at,reviewed_at,review_note,sale_id,team_member_ids').contains('team_member_ids',[uid]).gte('requested_at',monthStartISO).lt('requested_at',nextMonthISO).order('requested_at',{ascending:false}).limit(100),
      sb.from('walkin_sale_approvals').select('id,stock_unit_id,requested_by,sale_price,status,requested_at,reviewed_at,review_note').eq('requested_by',uid).gte('requested_at',monthStartISO).lt('requested_at',nextMonthISO).order('requested_at',{ascending:false}).limit(100),
      sb.from('walkin_sale_approvals').select('id,stock_unit_id,requested_by,sale_price,status,requested_at,reviewed_at,review_note,sale_id').contains('sales_user_ids',[uid]).gte('requested_at',monthStartISO).lt('requested_at',nextMonthISO).order('requested_at',{ascending:false}).limit(100),
      sb.rpc('sales_closing_rows',{p_start:monthStartISO,p_end:nextMonthISO})
    ]);
    const errors=[leadA,leadB,stockA,stockB,walkA,walkB,salesA].map(x=>x.error).filter(Boolean);
    if(errors.length)throw errors[0];

    const leadsMap=new Map();
    [...(leadA.data||[]),...(leadB.data||[])].forEach(x=>leadsMap.set(x.lead_id,x));
    const stockMap=new Map();
    [...(stockA.data||[]),...(stockB.data||[])].forEach(x=>stockMap.set(x.id,x));
    const walkMap=new Map();
    [...(walkA.data||[]),...(walkB.data||[])].forEach(x=>walkMap.set(x.id,x));

    const soldSales=salesA.data||[];
    // Approval stok dapat diajukan user tetapi transaksi closing tercatat atas Sales/Admin lain.
    // Deduplikasi harus memeriksa semua transaksi aktif berdasarkan stock_unit_id.
    const approvedStockIds=[...new Set([...stockMap.values(),...walkMap.values()]
      .filter(x=>String(x.status||'').toUpperCase()==='APPROVED')
      .map(x=>x.stock_unit_id).filter(Boolean))];
    // Gunakan RPC SECURITY DEFINER dengan validasi kepemilikan approval;
    // jangan query sales_transactions langsung karena RLS memang membatasi tabel ini.
    const relatedSales=approvedStockIds.length
      ? await sb.rpc('get_closing_approval_sold_stock_ids',{p_stock_unit_ids:approvedStockIds})
      : {data:[],error:null};
    if(relatedSales.error)throw relatedSales.error;
    const relatedSoldStockIds=Array.isArray(relatedSales.data)?relatedSales.data:[];
    const soldIds=new Set(soldSales.map(x=>x.id).filter(Boolean));
    const soldStockIds=new Set([
      ...soldSales.map(x=>x.stock_unit_id),
      ...relatedSoldStockIds
    ].filter(Boolean));
    // Approval APPROVED yang unitnya sudah memiliki transaksi aktif tidak ditampilkan lagi.
    const approvalRows=[...stockMap.values(),...walkMap.values()].filter(x=>{
      const st=String(x.status||'').toUpperCase();
      if(st==='APPROVED' && (soldIds.has(x.sale_id)||soldStockIds.has(x.stock_unit_id))) return false;
      return true;
    });
    const stockIds=[...new Set([...approvalRows.map(x=>x.stock_unit_id),...soldSales.map(x=>x.stock_unit_id)].filter(Boolean))];
    const stocks=stockIds.length?(await sb.from('stock_units').select('id,product_id,outlet,color,imei_1,status').in('id',stockIds)):{data:[],error:null};
    if(stocks.error)throw stocks.error;
    const pids=[...new Set((stocks.data||[]).map(x=>x.product_id).filter(Boolean))];
    const products=pids.length?(await sb.from('product_master').select('id,product,variant').in('id',pids)):{data:[],error:null};
    if(products.error)throw products.error;
    const sm=Object.fromEntries((stocks.data||[]).map(x=>[x.id,x]));
    const pm=Object.fromEntries((products.data||[]).map(x=>[x.id,x]));
    // Fallback deduplication: if a stock unit is already SOLD, hide its approval
    // card even when the sold-transaction lookup is not visible to this account.
    const visibleStockApprovals=[...stockMap.values()].filter(x=>
      String(sm[x.stock_unit_id]?.status||'').toUpperCase()!=='SOLD'
    );
    const visibleWalkinApprovals=[...walkMap.values()].filter(x=>
      String(sm[x.stock_unit_id]?.status||'').toUpperCase()!=='SOLD'
    );

    const items=[
      ...[...leadsMap.values()].map(x=>({
        source:'LEAD',date:x.updated_at||x.created_at,customer:x.customer,product:x.product,outlet:x.outlet,
        status:'APPROVED',statusLabel:'🟢 CLOSING',price:null,note:null,leadId:x.lead_id
      })),
      ...visibleStockApprovals.map(x=>{
        const s=sm[x.stock_unit_id]||{},p=pm[s.product_id]||{};
        const ok=String(x.status||'').toUpperCase()==='APPROVED';
        const rej=String(x.status||'').toUpperCase()==='REJECTED';
        const productName=s.product||p.product||'Produk',variant=s.variant||p.variant||'',color=s.color||'',imeiTail=String(s.imei_1||'').replace(/\D/g,'').slice(-4);return {source:'STOCK',date:x.reviewed_at||x.requested_at,customer:'-',product:productName+(variant?' — '+variant:''),details:[color?'Warna: '+color:'',imeiTail?'IMEI akhir: '+imeiTail:''].filter(Boolean).join(' • '),outlet:x.outlet||s.outlet,status:x.status,statusLabel:ok?'🟢 DISETUJUI • SOLD':rej?'🔴 DITOLAK':'🟠 MENUNGGU PERSETUJUAN',price:x.sale_price,note:x.review_note,leadId:null};
      }),
      ...soldSales.map(x=>{ const s=sm[x.stock_unit_id]||{},p=pm[s.product_id]||{},productName=s.product||p.product||'Produk',variant=s.variant||p.variant||'',color=s.color||'',imeiTail=String(s.imei_1||'').replace(/\D/g,'').slice(-4);return {id:x.id,source:'SOLD',date:x.sold_at,customer:x.customer_name||'-',product:productName+(variant?' — '+variant:''),details:[color?'Warna: '+color:'',imeiTail?'IMEI akhir: '+imeiTail:''].filter(Boolean).join(' • '),outlet:x.outlet||s.outlet||'-',status:'APPROVED',statusLabel:'🟢 SOLD',price:x.sale_price,note:null,leadId:null,attributions:Array.isArray(x.attributions)?x.attributions:[]}; }),
      ...visibleWalkinApprovals.map(x=>{
        const s=sm[x.stock_unit_id]||{},p=pm[s.product_id]||{};
        const ok=String(x.status||'').toUpperCase()==='APPROVED';
        const rej=String(x.status||'').toUpperCase()==='REJECTED';
        const productName=s.product||p.product||'Produk',variant=s.variant||p.variant||'',color=s.color||'',imeiTail=String(s.imei_1||'').replace(/\D/g,'').slice(-4);return {source:'WALKIN',date:x.reviewed_at||x.requested_at,customer:'-',product:productName+(variant?' — '+variant:''),details:[color?'Warna: '+color:'',imeiTail?'IMEI akhir: '+imeiTail:''].filter(Boolean).join(' • '),outlet:s.outlet||'-',status:x.status,statusLabel:ok?'🟢 DISETUJUI • SOLD':rej?'🔴 DITOLAK':'🟠 MENUNGGU PERSETUJUAN',price:x.sale_price,note:x.review_note,leadId:null};
      })
    ].sort((a,b)=>new Date(b.date)-new Date(a.date));

    const countPending=items.filter(x=>x.status==='PENDING').length;
    const countApproved=items.filter(x=>x.source==='LEAD'||x.status==='APPROVED').length;
    const countRejected=items.filter(x=>x.status==='REJECTED').length;

    const money=x=>x.price==null?'':('<div style="margin-top:5px">💰 Harga Closing: <b>Rp'+Number(x.price||0).toLocaleString('id-ID')+'</b></div>');
    const cards=items.map((x,i)=>{
      const date=x.date?new Date(x.date).toLocaleString('id-ID'):'-';
      const source=x.source==='LEAD'?'🏆 CLOSING LEAD':x.source==='WALKIN'?'🚶 WALK-IN':x.source==='SOLD'?'📦 PENJUALAN SOLD':'📦 CLOSING STOCK SIAP JUAL';
      return '<div class="lead"><div class="row" style="justify-content:space-between;align-items:flex-start"><b>'+String(i+1).padStart(2,'0')+'. '+source+'</b><b>'+x.statusLabel+'</b></div><div style="margin-top:5px">📱 <b>'+esc(x.product||'-')+'</b></div>'+(x.details?'<div class="small" style="margin-top:3px">🔎 '+esc(x.details)+'</div>':'')+(x.attributions?.length?'<div class="small" style="margin-top:6px">🏷️ Atribusi: <b>'+x.attributions.map(esc).join(' • ')+'</b></div>':'')+'<div class="small">📍 '+esc(x.outlet||'-')+' • 🕒 '+esc(date)+'</div>'+money(x)+(x.note?'<div class="small" style="margin-top:5px">📝 Catatan: '+esc(x.note)+'</div>':'')+(x.source==='SOLD'?'<button class="success" style="margin-top:8px" onclick="window.hmShareClosingSale&&window.hmShareClosingSale(&quot;'+x.id+'&quot;)">📲 Kirim Report Penjualan ke WhatsApp</button>':'')+'</div>';
    }).join('');

    $('mt').textContent='📋 Closing Saya — Bulan Ini ('+items.length+')';
    $('mb').innerHTML='<div class="stats" style="margin-bottom:10px"><div class="stat"><div class="small">🟠 Menunggu</div><div class="num">'+countPending+'</div></div><div class="stat"><div class="small">🟢 Disetujui / Closing</div><div class="num">'+countApproved+'</div></div><div class="stat"><div class="small">🔴 Ditolak</div><div class="num">'+countRejected+'</div></div></div>'+(cards||'<div class="box" style="text-align:center">Belum ada closing yang tercatat.</div>');
    const panel=document.getElementById('hmMenuPanel'),body=document.getElementById('hmMenuPanelBody'),title=document.getElementById('hmMenuPanelTitle'),modal=document.getElementById('modal');
    if(panel&&body){
      if(title)title.textContent=$('mt').textContent;
      body.replaceChildren(...Array.from($('mb').childNodes));
      if(modal)modal.classList.add('hidden');
      panel.classList.remove('hidden');
      panel.scrollIntoView({behavior:'smooth',block:'start'});
    }else{
      modal?.classList.remove('hidden');
    }
  }catch(e){
    console.error('[HM] Closing Saya:',e);
    alert('Closing Saya gagal dimuat: '+(e?.message||e));
  }
}
window.openMyClosings=openMyClosings;

function sendInventoryApprovalWA(stockId){const msg='🔔 *PERMOHONAN PERSETUJUAN BARANG MASUK*\\n\\nAda Barang Masuk *Majesty Cell* yang menunggu persetujuan Management/Facilitator.\\n\\nMohon cek aplikasi Hello Majesty → Product & Stock → Persetujuan Barang Masuk.\\n\\nStatus: *MENUNGGU PERSETUJUAN*';window.open('https://wa.me/?text='+encodeURIComponent(msg),'_blank');}
async function openMyInventoryReceiveStatus(){const a=await sb.from('inventory_receive_approvals').select('stock_unit_id,requested_at,status,reviewed_at,review_note').eq('requested_by',profile.user_id).order('requested_at',{ascending:false}).limit(20);if(a.error)return alert(a.error.message);const ids=(a.data||[]).map(x=>x.stock_unit_id);const s=ids.length?await sb.from('stock_units').select('id,product_id,status,imei_1').in('id',ids):{data:[]};const pids=[...new Set((s.data||[]).map(x=>x.product_id).filter(Boolean))];const pr=pids.length?await sb.from('product_master').select('id,product,variant').in('id',pids):{data:[]};const pm=Object.fromEntries((pr.data||[]).map(x=>[x.id,x]));$('mt').textContent='📦 Status Barang Masuk Saya';$('mb').innerHTML=(a.data||[]).map(x=>{const st=(s.data||[]).find(y=>y.id===x.stock_unit_id)||{},p=pm[st.product_id]||{};return '<div class="lead"><b>'+esc(p.product||'Produk')+(p.variant?' — '+esc(p.variant):'')+'</b><div class="small">'+new Date(x.requested_at).toLocaleString('id-ID')+' • '+esc(x.status)+'</div>'+(x.review_note?'<div>Catatan: '+esc(x.review_note)+'</div>':'')+'</div>';}).join('')||'<div class="small">Belum ada pengajuan.</div>';$('modal').classList.remove('hidden');}


async function renderStandaloneHunterStock(){
 const section=document.getElementById('hunterStockSection'),panel=document.getElementById('hunterStockPanel');
 if(!section||!panel)return;
 section.classList.remove('hidden');section.setAttribute('aria-hidden','false');
 panel.className='box';panel.innerHTML='<div class="small">⏳ Memuat Stock Hunter & Checker...</div>';
 try{
  // Satu RPC mengembalikan semua anggota dari kolom legacy dan multi-anggota.
  // SECURITY DEFINER membatasi hasil berdasarkan penugasan user, Management, atau Fasilitator outlet.
  const result=await sb.rpc('get_hunter_checker_stock_catalog');
  if(result.error)throw result.error;
  const rows=result.data||[];
  const displayRows=rows.filter(x=>String(x.hunter_names||'').trim()||String(x.checker_names||'').trim()).sort((a,b)=>{const ta=a.received_at?new Date(a.received_at).getTime():0;const tb=b.received_at?new Date(b.received_at).getTime():0;return tb-ta;});
  panel.innerHTML='<div class="row" style="justify-content:space-between;align-items:center;gap:8px"><div><h2 style="margin:0">🧑‍💼 STOCK HUNTER & CHECKER</h2><div class="small">Daftar unit Hunter dan Checker yang masih READY dan belum laku.</div></div><div class="row" style="gap:6px;flex-wrap:wrap"><button class="primary" type="button" onclick="openHunterCommission()">💸 Komisi Saya</button><button class="secondary" type="button" onclick="renderStandaloneHunterStock()">↻ Refresh</button></div></div>'+
   '<div class="row" style="gap:8px;flex-wrap:wrap;margin-top:10px"><span style="display:inline-block;padding:7px 10px;border-radius:9px;background:#e8f1ff;color:#174ea6;font-weight:700">🏹 Hunter · Komisi 10%</span><span style="display:inline-block;padding:7px 10px;border-radius:9px;background:#f3e8ff;color:#6b21a8;font-weight:700">🔎 Checker · Komisi 5%</span></div>'+
   '<div class="small" style="margin-top:10px">Semua anggota yang tercatat pada unit ditampilkan. Komisi baru dialokasikan saat unit benar-benar terjual. IMEI ditampilkan sesuai hak akses akun.</div>'+
   (displayRows.length?'<div style="margin-top:12px">'+displayRows.map((x,i)=>{
      const photos=[x.photo_1,x.photo_2,x.photo_3,x.photo_4,x.photo_5].filter(Boolean);
      const img=photos[0]?'<img src="'+esc(photos[0])+'" alt="Foto '+esc(x.product||'Produk')+'" style="width:100%;max-height:190px;object-fit:contain;border-radius:10px;background:#f3f4f6;margin-bottom:8px">':'';
      const age=x.received_at?Math.max(0,Math.floor((Date.now()-new Date(x.received_at).getTime())/86400000)):null;const receivedDate=x.received_at?new Date(x.received_at).toLocaleString('id-ID',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}):'Tanggal masuk tidak tercatat';
      const hunterNames=String(x.hunter_names||'').trim();
      const checkerNames=String(x.checker_names||'').trim();
      const isHunter=!!hunterNames,isChecker=!!checkerNames;
      return '<div class="lead" style="margin-bottom:12px">'+img+
       '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:7px">'+(isHunter?'<span style="display:inline-block;padding:5px 8px;border-radius:8px;font-size:12px;font-weight:800;background:#e8f1ff;color:#174ea6">🏹 HUNTER · KOMISI 10%</span>':'')+(isChecker?'<span style="display:inline-block;padding:5px 8px;border-radius:8px;font-size:12px;font-weight:800;background:#f3e8ff;color:#6b21a8">🔎 CHECKER · KOMISI 5%</span>':'')+'</div>'+
       '<div style="margin-top:7px"><b>'+String(i+1).padStart(2,'0')+'. '+esc(x.product||'Produk')+(x.variant?' — '+esc(x.variant):'')+'</b></div>'+
       '<div class="small">'+esc(x.color||'-')+(x.grade?' • Grade '+esc(x.grade):'')+(x.battery_health!=null?' • BH '+esc(x.battery_health)+'%':'')+'</div>'+
       '<div class="small">IMEI 1: <b>'+esc(x.imei_1||'-')+'</b> • IMEI 2: <b>'+esc(x.imei_2||'-')+'</b></div>'+
       (hunterNames?'<div class="small">🏹 Hunter: <b>'+esc(hunterNames)+'</b></div>':'')+
       (checkerNames?'<div class="small">🔎 Checker: <b>'+esc(checkerNames)+'</b></div>':'')+
       '<div style="margin-top:5px">Harga jual: <b>Rp'+Number(x.asking_price||0).toLocaleString('id-ID')+'</b></div>'+
       '<div class="small">📅 Masuk: '+esc(receivedDate)+'</div><div class="small">📍 '+esc(x.outlet||'-')+(age!==null?' • '+age+' hari di stock':'')+'</div>'+
       '<div class="small" style="margin-top:5px">🟢 READY — belum laku</div></div>';
    }).join('')+'</div>':'<div class="box" style="text-align:center;margin-top:12px"><b>Belum ada stok Hunter atau Checker yang menunggu closing.</b><div class="small" style="margin-top:5px">Unit yang sudah terjual tidak ditampilkan lagi di daftar READY.</div></div>');
 }catch(e){
  console.error('[HM] Combined Hunter & Checker Stock error',e);
  panel.innerHTML='<div class="box" style="color:#b42318"><b>Stock Hunter & Checker gagal dimuat.</b><div style="margin-top:6px">'+esc(e?.message||e)+'</div><button class="secondary" type="button" onclick="renderStandaloneHunterStock()">↻ Coba Lagi</button></div>';
 }
}
async function renderStandaloneCheckerStock(){
 const section=document.getElementById('hunterStockSection'),panel=document.getElementById('hunterStockPanel');
 if(!section||!panel)return;
 section.classList.remove('hidden');section.setAttribute('aria-hidden','false');
 panel.className='box';panel.innerHTML='<div class="small">⏳ Memuat Stock Checker...</div>';
 try{
  const r=await sb.rpc('get_hunter_checker_stock_catalog');
  if(r.error)throw r.error;
  const rows=(r.data||[]).filter(x=>String(x.checker_names||'').trim());
  panel.innerHTML='<div class="row" style="justify-content:space-between;align-items:center"><div><h2 style="margin:0">🧾 STOCK CHECKER</h2><div class="small">Barang dari Checker yang masih READY dan belum laku.</div></div><button class="secondary" type="button" onclick="renderStandaloneCheckerStock()">↻ Refresh</button></div><div class="small" style="margin-top:10px">Semua anggota Checker dan Hunter yang tercatat pada unit ditampilkan. IMEI ditampilkan sesuai hak akses akun.</div>'+
  (rows.length?'<div style="margin-top:12px">'+rows.map((x,i)=>{const photos=[x.photo_1,x.photo_2,x.photo_3,x.photo_4,x.photo_5].filter(Boolean);const img=photos[0]?'<img src="'+esc(photos[0])+'" alt="Foto '+esc(x.product||'Produk')+'" style="width:100%;max-height:190px;object-fit:contain;border-radius:10px;background:#f3f4f6;margin-bottom:8px">':'';const age=x.received_at?Math.max(0,Math.floor((Date.now()-new Date(x.received_at).getTime())/86400000)):null;return '<div class="lead" style="margin-bottom:12px">'+img+'<b>'+String(i+1).padStart(2,'0')+'. '+esc(x.product||'Produk')+(x.variant?' — '+esc(x.variant):'')+'</b><div class="small">'+esc(x.color||'-')+(x.grade?' • Grade '+esc(x.grade):'')+(x.battery_health!=null?' • BH '+esc(x.battery_health)+'%':'')+'</div><div class="small">IMEI 1: <b>'+esc(x.imei_1||'-')+'</b> • IMEI 2: <b>'+esc(x.imei_2||'-')+'</b></div><div class="small">🏹 Hunter: <b>'+esc(x.hunter_names||'-')+'</b></div><div class="small">🔎 Checker: <b>'+esc(x.checker_names||'-')+'</b></div><div style="margin-top:5px">Harga jual: <b>Rp'+Number(x.asking_price||0).toLocaleString('id-ID')+'</b></div><div class="small">📍 '+esc(x.outlet||'-')+(age!==null?' • '+age+' hari di stock':'')+'</div><div class="small" style="margin-top:5px">🟢 READY — belum laku</div></div>';}).join('')+'</div>':'<div class="box" style="text-align:center;margin-top:12px"><b>Belum ada Stock Checker yang menunggu closing.</b><div class="small" style="margin-top:5px">Saat unit Checker terjual, unit otomatis tidak muncul lagi di daftar ini.</div></div>');
 }catch(e){console.error('[HM] Stock Checker error',e);panel.innerHTML='<div class="box" style="color:#b42318"><b>Stock Checker gagal dimuat.</b><div style="margin-top:6px">'+esc(e?.message||e)+'</div></div>';}
}
async function openCheckerStock(){
 const section=document.getElementById('hunterStockSection');if(!section)return;
 const oldSection=document.getElementById('inventorySection'),dashSection=document.getElementById('inventoryDashboardSection');
 if(oldSection)oldSection.classList.add('hidden');if(dashSection)dashSection.classList.add('hidden');
 inventoryDashboardLock=false;section.classList.remove('hidden');section.setAttribute('aria-hidden','false');
 await renderStandaloneCheckerStock();
}
window.openCheckerStock=openCheckerStock;
async function openHunterStock(){
 const section=document.getElementById('hunterStockSection');
 if(!section)return;
 const oldSection=document.getElementById('inventorySection'),dashSection=document.getElementById('inventoryDashboardSection');
 if(oldSection)oldSection.classList.add('hidden');
 if(dashSection)dashSection.classList.add('hidden');
 inventoryDashboardLock=false;
 section.classList.remove('hidden');section.setAttribute('aria-hidden','false');
 await renderStandaloneHunterStock();
}

async function hmLoadXlsxLibrary(){
 if(window.XLSX)return window.XLSX;
 await new Promise((resolve,reject)=>{
  const old=document.querySelector('script[data-hm-xlsx]');
  if(old){if(window.XLSX)return resolve();old.addEventListener('load',resolve,{once:true});old.addEventListener('error',()=>reject(new Error('Library Excel gagal dimuat.')), {once:true});return;}
  const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';s.async=true;s.dataset.hmXlsx='1';s.onload=resolve;s.onerror=()=>reject(new Error('Library Excel gagal dimuat.'));document.head.appendChild(s);
 });
 if(!window.XLSX)throw new Error('Library Excel belum siap.');
 return window.XLSX;
}
window.hmOpenStockExcelExport=async function(){
 try{
  const ready=inventoryStock.filter(x=>String(x.status||'').toUpperCase()==='READY');
  const outlets=[...new Set(ready.map(x=>String(x.outlet||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'id'));
  const canSeeCost=!!profile?.is_management||inventoryCanFacilitator||hmInventoryHasRole('ADMIN FINANCE');
  const canSeeImei=canViewFullImei();
  const panel=document.getElementById('hmMenuPanel'),body=document.getElementById('hmMenuPanelBody'),title=document.getElementById('hmMenuPanelTitle');
  const target=body||document.getElementById('mb');
  if(!target)throw new Error('Panel export belum siap.');
  if(title)title.textContent='📊 Export Stock READY ke Excel';
  target.innerHTML='<div class="box"><b>Export Stock READY</b><div class="small" style="margin:6px 0 12px">Hanya unit berstatus READY yang diekspor. Unit SOLD, PENDING APPROVAL, REJECTED, RESERVED, dan status lainnya tidak disertakan.</div><label for="hmStockExportOutlet">Pilih outlet</label><select id="hmStockExportOutlet" style="width:100%;margin-top:6px"><option value="">Pilih outlet...</option>'+outlets.map(o=>'<option value="'+esc(o)+'">'+esc(o)+'</option>').join('')+'</select><div id="hmStockExportCount" class="small" style="margin-top:8px">Pilih outlet untuk melihat jumlah unit READY.</div><div class="small" style="margin-top:8px">'+(canSeeCost?'Kolom modal disertakan sesuai hak akses.':'Kolom modal tidak disertakan pada akun ini.')+' '+(canSeeImei?'IMEI ditampilkan penuh sesuai hak akses.':'IMEI ditampilkan tersamarkan sesuai hak akses.')+'</div><button id="hmStockExportDownload" class="success" type="button" style="width:100%;margin-top:14px" disabled>⬇️ Download Excel (.xlsx)</button><div class="small" style="margin-top:8px">File merupakan snapshot untuk arsip. Perubahan di Excel tidak mengubah data aplikasi.</div></div>';
  const select=target.querySelector('#hmStockExportOutlet'),count=target.querySelector('#hmStockExportCount'),download=target.querySelector('#hmStockExportDownload');
  const getRows=()=>ready.filter(x=>String(x.outlet||'').trim()===select.value);
  select.addEventListener('change',()=>{const n=getRows().length;count.textContent=select.value?n+' unit READY tersedia untuk diekspor.':'Pilih outlet untuk melihat jumlah unit READY.';download.disabled=!select.value||!n;});
  download.addEventListener('click',async()=>{
   const rows=getRows();if(!rows.length)return alert('Tidak ada stok READY pada outlet ini.');
   download.disabled=true;download.textContent='⏳ Menyiapkan Excel...';
   try{
    const XLSX=await hmLoadXlsxLibrary();
    const data=rows.map((s,i)=>{
     const product=[s.product,s.variant,s.condition,s.grade,s.color].filter(Boolean).join(' ');
     const row={'No':i+1,'Nama Produk':product,'Warna':s.color||'','Kondisi':s.condition||'','Grade':s.grade||'','Battery Health':s.battery_health==null?'':Number(s.battery_health)+'%','IMEI 1':canSeeImei?(s.imei_1||''):maskImei(s.imei_1),'IMEI 2':canSeeImei?(s.imei_2||''):maskImei(s.imei_2),'Outlet':s.outlet||'','Tanggal Masuk':s.received_at?new Date(s.received_at).toLocaleDateString('id-ID'):'','Status':'READY','Harga Jual':Number(s.asking_price||0)};
     if(canSeeCost)row['Harga Modal']=Number(s.cost||0);
     return row;
    });
    const ws=XLSX.utils.json_to_sheet(data);ws['!cols']=Object.keys(data[0]).map(k=>({wch:Math.min(32,Math.max(12,k.length+3))}));
    ['Harga Jual',...(canSeeCost?['Harga Modal']:[])].forEach(name=>{const col=Object.keys(data[0]).indexOf(name);for(let r=1;r<=data.length;r++){const cell=XLSX.utils.encode_cell({r,c:col});if(ws[cell])ws[cell].z='#,##0';}});
    const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Stock READY');
    const safe=select.value.replace(/[^a-z0-9]+/gi,'_').replace(/^_|_$/g,'');
    const date=new Date().toLocaleDateString('id-ID').replace(/\//g,'-');
    XLSX.writeFile(wb,'Stock_READY_'+safe+'_'+date+'.xlsx');
   }catch(err){console.error('[HM] Export Excel:',err);alert('Export Excel gagal: '+(err?.message||err));}
   finally{download.disabled=false;download.textContent='⬇️ Download Excel (.xlsx)';}
  });
  if(panel&&body){panel.classList.remove('hidden');panel.scrollIntoView({behavior:'smooth',block:'start'});}else document.getElementById('modal')?.classList.remove('hidden');
 }catch(e){alert('Export Stock gagal dibuka: '+(e?.message||e));}
};

async function renderInventory(){
  const host=document.getElementById('inventoryPanel')||document.createElement('div');
  host.innerHTML='<div class="small">⏳ Memuat Product & Stock...</div>';
  host.id='inventoryPanel';host.className='box';
  const dash=document.getElementById('dashboard'),stats=document.getElementById('stats');
  const inlineBody=document.getElementById('hmMenuPanelBody');
  // Product & Stock can be hosted inside the active menu panel. Do not move it
  // back to the dashboard while the menu owns it; that causes competing UI renders.
  if(dash&&!dash.contains(host)&&!(inlineBody&&inlineBody.contains(host)))dash.insertBefore(host,stats||null);
  try{await loadInventoryData();}catch(e){
    console.error('[HM] Inventory load error',e);
    host.innerHTML='<h2 style="margin:0">📦 PRODUCT & STOCK</h2><p class="small" style="margin-top:10px">Product & Stock gagal memuat data.</p><div class="box"><b>Error:</b> '+esc(e?.message||e)+'</div><button class="secondary" onclick="refreshInventory(this)">↻ Coba Lagi</button>';
    return;
  }
  const readyRows=inventoryStock.filter(x=>x.status==='READY');
  const ready=readyRows.length;
  const readyCapital=readyRows.reduce((sum,x)=>sum+inventoryNumber(x.cost),0);
  const sold=inventoryStock.filter(x=>x.status==='SOLD'&&x.sold_at).length;
  const reserved=inventoryStock.filter(x=>x.status==='RESERVED').length;
  const returned=inventoryStock.filter(x=>x.status==='RETURN').length;
  const canManage=!!profile?.is_management || inventoryCanFacilitator || hmInventoryHasRole('FASILITATOR') || (Array.isArray(window.hmRoles) && window.hmRoles.some(r=>String(r).toUpperCase()==='FASILITATOR'));
  const currentRoles=hmInventoryActiveRoles();
  const isCellFinance=hmInventoryHasAnyRole('ADMIN FINANCE MAJESTY CELL','MITRA STOCKIST');
  const canSeeReadyCapital=(canManage&&!inventoryCanOutletAdmin)||hmInventoryHasRole('ADMIN FINANCE');
  if(isCellFinance) inventoryView='stock';
  host.innerHTML='<div class="row" style="justify-content:flex-end;align-items:center;gap:8px;margin:0 0 12px"><button class="secondary" onclick="window.hmOpenStockExcelExport()">📊 Export Excel</button><button class="secondary" onclick="refreshInventory(this)">↻ Refresh</button></div><div><h2 style="margin:0">📦 PRODUCT & STOCK</h2><div class="small">Stok READY yang tersedia per outlet</div></div>'+
  '<div class="stats" style="margin-top:10px">'+
  invStat('🟢 Ready',ready)+(canSeeReadyCapital?invStat('💰 Modal READY','Rp'+readyCapital.toLocaleString('id-ID')):'')+invStat('🔴 Terjual',sold)+invStat('↩️ Retur',returned)+'</div>'+
  '<div class="row" style="margin-top:12px"><button class="'+(inventoryView==='stock'?'':'secondary')+'" id="invStockTab" type="button" data-inventory-view="stock">Stock</button>'+(inventoryCanHunter?'<button class="secondary" onclick="openHunterStock()">🧑‍💼 Stock Hunter</button><button class="secondary" onclick="openCheckerStock()">🧾 Stock Checker</button>':'')+'</div>'+
  '<div id="inventoryViewDebug" class="small" style="margin-top:8px;font-weight:700"></div><div id="inventoryBody" style="margin-top:10px"></div>';
  host.onclick=(e)=>{const tab=e.target.closest('[data-inventory-view]');if(tab){e.preventDefault();setInventoryView(tab.dataset.inventoryView)}};
  renderInventoryBody();
  loadInventoryApprovalCount().catch(()=>{}); loadWalkinApprovalCount().catch(()=>{});
  const topStats=host.querySelectorAll('.stats[style*="margin-top:10px"] .stat');
  const bindTop=(needle,fn,title)=>{const el=[...topStats].find(x=>String(x.textContent||'').includes(needle));if(el){el.style.cursor='pointer';el.title=title;el.onclick=fn;}};
  bindTop('🟢 Ready',()=>{inventoryView='stock';renderInventoryBody();},'Klik untuk membuka stock READY');
  bindTop('🔴 Terjual',()=>openInventorySoldDetail(), 'Klik untuk melihat rincian barang terjual');
  bindTop('↩️ Retur',()=>openInventoryReturnDetail(), 'Klik untuk melihat rincian retur');
}
async function renderStandaloneInventoryDashboard(){
 const section=document.getElementById('inventoryDashboardSection'),panel=document.getElementById('inventoryDashboardPanel');
 if(!section||!panel)return;
 section.classList.remove('hidden');section.setAttribute('aria-hidden','false');
 panel.className='box';
 panel.innerHTML='<div class="small">⏳ Memuat Dashboard Inventory...</div>';
 try{
   await loadInventoryData();
   panel.innerHTML='<div id="inventoryBody"></div>';
   inventoryView='dashboard';
   renderInventoryDashboardBody();
 }catch(e){
   console.error('[HM] Standalone Inventory Dashboard error',e);
   panel.innerHTML='<div class="box" style="color:#b42318"><b>Dashboard Inventory gagal memuat data.</b><div style="margin-top:6px">'+esc(e?.message||e)+'</div></div>';
 }
}
async function openInventoryDashboard(){
 try{await window.hmLoadActiveRoleAssignments?.();const allowed=await sb.rpc('get_inventory_receive_allowed_outlets');if(!allowed.error){inventoryReceiveAllowedOutlets=(allowed.data||[]).map(x=>String(x.outlet||'').trim()).filter(Boolean);inventoryCanOutletAdmin=inventoryReceiveAllowedOutlets.length>0;}}catch(e){console.warn('[HM] Dashboard permission refresh failed:',e);}
 if(!canViewInventoryDashboard()){alert('Dashboard Inventory hanya dapat diakses Management dan Admin outlet sesuai penugasannya.');return;}

 // Dashboard Inventory adalah halaman/panel mandiri.
 // Tutup overlay lama (mis. "Closing Saya — Bulan Ini") agar tidak terjadi
 // modal bertumpuk dan header lama tidak tertinggal di belakang dashboard.
 const staleModal=document.getElementById('modal');
 if(staleModal)staleModal.classList.add('hidden');
 const staleMenu=document.getElementById('hmMenuPanel');
 if(staleMenu)staleMenu.classList.add('hidden');

 inventoryDashboardLock=true;
 const oldSection=document.getElementById('inventorySection'),dashSection=document.getElementById('inventoryDashboardSection');
 if(oldSection)oldSection.classList.add('hidden');
 if(dashSection){
   dashSection.classList.remove('hidden');
   dashSection.setAttribute('aria-hidden','false');
   dashSection.scrollIntoView({behavior:'smooth',block:'start'});
 }
 try{await renderStandaloneInventoryDashboard();}catch(e){console.error('[HM] Inventory dashboard open error',e);}
}
window.refreshHunterLauncher=async function(){
  const btn=document.getElementById('inventoryHunterBtn');
  if(!btn)return;
  btn.classList.add('hidden');
  if(profile?.is_management){btn.classList.remove('hidden');return;}
  try{
    const r=await sb.rpc('has_hunter_inventory_access');
    if(!r.error && r.data===true)btn.classList.remove('hidden');
  }catch(e){console.warn('[HM] Hunter launcher access check',e);}
};
function renderMasterProductView(){
 const panel=document.getElementById('inventoryPanel');
 if(!panel)return;
 const canManage=hmCanManageProductMaster();
 const canCreate=hmCanCreateProductMaster();
 const management=!!profile?.is_management;
 const q=String(document.getElementById('hmMasterProductSearch')?.value||'').trim();
 const cat=String(document.getElementById('hmMasterProductCategory')?.value||'');
 const rows=inventoryProducts.filter(p=>{
   const hay=[p.product,p.variant,p.color,p.category,invCategory(p.category)].join(' ');
   // Mendukung input ringkas seperti ip15 / ip 15 / iphone15 dan pencarian kata tanpa urutan tetap.
   const compactHay=normalizeSearch(hay).replace(/[^a-z0-9]/g,'');
   const compactQ=normalizeSearch(q).replace(/[^a-z0-9]/g,'');
   return (!cat||p.category===cat)&&(!q||searchHaystack(hay,q)||compactHay.includes(compactQ));
 });
 panel.className='box';
 panel.innerHTML='<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><div><h2 style="margin:0">🧾 MASTER PRODUK</h2><div class="small">Database produk dan data master</div></div><div class="row">'+
   '<button class="secondary" type="button" onclick="refreshMasterProductView(this)">↻ Refresh</button>'+
   (canCreate?'<button class="success" type="button" onclick="openAddProduct()">＋ Tambah Produk</button>':'')+
   '</div></div>'+
   '<div class="row" style="margin-top:12px"><input id="hmMasterProductSearch" placeholder="🔎 Cari produk / varian / kategori / warna" value="'+esc(q)+'" oninput="renderMasterProductView()">'+
   '<select id="hmMasterProductCategory" onchange="renderMasterProductView()"><option value="">Semua Kategori</option><option value="IPHONE_NEW">iPhone New</option><option value="IPHONE_SECOND">iPhone Second</option><option value="ANDROID_NEW">Android New</option><option value="ANDROID_SECOND">Android Second</option></select></div>'+
   '<div class="small" style="margin-top:10px">Menampilkan '+rows.length+' produk master</div>'+
   '<div style="margin-top:10px">'+(rows.length?rows.map(p=>'<div class="lead"><div class="row" style="justify-content:space-between;align-items:flex-start"><div><b>'+esc(masterProductLabel(p))+'</b><div class="small">'+esc(invCategory(p.category))+'</div></div><div class="row">'+(canManage?'<button class="secondary" type="button" onclick="openEditProduct(\''+p.id+'\')">✏️ Edit</button>':'')+(management?'<button class="danger" type="button" onclick="deactivateProduct(\''+p.id+'\')">Hapus</button>':'')+'</div></div></div>').join(''):'<div class="small">Tidak ada produk yang sesuai.</div>')+'</div>';
 const sel=document.getElementById('hmMasterProductCategory'); if(sel)sel.value=cat;
 const input=document.getElementById('hmMasterProductSearch'); if(input){input.focus();input.setSelectionRange(input.value.length,input.value.length);}
}
async function refreshMasterProductView(btn){
 if(btn?.disabled)return;
 try{
  if(btn){btn.disabled=true;btn.textContent='⏳ Loading...';}
  await loadInventoryData();
  renderMasterProductView();
 }catch(e){console.error('[HM] Master Produk refresh error',e);alert('Refresh Master Produk gagal: '+(e?.message||e));}
 finally{if(btn){btn.disabled=false;btn.textContent='↻ Refresh';}}
}
window.renderMasterProductView=renderMasterProductView;
async function openInventorySection(view){
 // Menutup panel overlay/menu lama agar tidak menutupi Product & Stock.
 const stalePanel=document.getElementById('hmMenuPanel');
 if(stalePanel) stalePanel.classList.add('hidden');
 const staleModal=document.getElementById('modal');
 if(staleModal) staleModal.classList.add('hidden');
 const dashSection=document.getElementById('inventoryDashboardSection');
 if(dashSection){dashSection.classList.add('hidden');dashSection.setAttribute('aria-hidden','true');}
 inventoryDashboardLock=false;
 if(hmInventoryHasRole('ADMIN FINANCE MAJESTY CELL') && (view==='dashboard'||view==='sales')){alert('Bagian ini tidak termasuk akses Finance Majesty Cell.');return;}
 const panel=$('inventoryPanel'),btn=$('inventoryDashboardBtn');if(!panel)return;
 const open=!panel.classList.contains('hidden');
 // Pembukaan menu harus idempotent: klik ganda dari event router/capture
 // tidak boleh menutup panel yang baru saja dibuka.
 if(open && inventoryView===view)return;
 panel.classList.remove('hidden');
 if(view==='sales'){
   // Laporan Penjualan berdiri sendiri: jangan render ulang Product & Stock.
   inventoryView='sales';
   panel.className='box';
   panel.innerHTML='<div id="inventoryBody"></div>';
   if(btn)btn.textContent='✖ Tutup Laporan Penjualan';
   try{await openSalesReport();}catch(e){console.error('[HM] Sales report error',e);alert(e?.message||e);}
   return;
 }
 if(view==='products'){
   if(!hmCanManageProductMaster()){alert('Master Produk hanya dapat diakses oleh Divisi/Developer.');return;}
   inventoryView='products';
   if(btn)btn.textContent='✖ Tutup Master Produk';
   try{
     await loadInventoryData();
     renderMasterProductView();
   }catch(e){console.error('[HM] Master Produk error',e);alert(e?.message||e);}
   return;
 }
 if(btn)btn.textContent='✖ Tutup Product & Stock';
 const section=document.getElementById('inventorySection');if(section)section.classList.remove('hidden');
 try{
   await renderInventory();
   setInventoryView(view);
 }catch(e){console.error('[HM] Inventory section error',e);alert(e?.message||e);}
}
async function refreshInventory(btn){if(btn?.disabled)return;try{if(btn){btn.disabled=true;btn.textContent='⏳ Loading...'}await renderInventory()}catch(e){console.error(e);alert('Refresh Product & Stock error: '+(e?.message||e))}finally{if(btn){btn.disabled=false;btn.textContent='↻ Refresh'}}}
async function loadHunterDashboard(){const r=await sb.rpc('hunter_dashboard_rows');if(r.error)throw r.error;hunterDashboard=r.data||[]}
function fmtRp(v){return 'Rp'+Number(v||0).toLocaleString('id-ID')}
async function markHunterCommissionPaid(id){if(!profile?.is_management)return alert('Hanya Management yang dapat menandai pembayaran komisi Hunter.');const note=prompt('Catatan pembayaran (opsional):')||null;const r=await sb.rpc('mark_commission_paid',{p_kind:'hunter',p_sale_id:id,p_note:note});if(r.error)return alert(r.error.message);openHunterCommission()}
async function markCheckerCommissionPaid(id){if(!profile?.is_management)return alert('Hanya Management yang dapat menandai pembayaran komisi Checker.');const note=prompt('Catatan pembayaran (opsional):')||null;const r=await sb.rpc('mark_commission_paid',{p_kind:'checker',p_sale_id:id,p_note:note});if(r.error)return alert(r.error.message);openCheckerCommission()}
async function openCheckerCommission(){if(!profile?.is_management)return alert('Menu komisi Checker hanya dapat diakses Management.');const r=await sb.rpc('commission_rows',{p_kind:'checker'});if(r.error)return alert(r.error.message);const teams=await sb.from('team_directory').select('user_id,name');const names=Object.fromEntries((teams.data||[]).map(x=>[x.user_id,x.name]));const rows=r.data||[];$('mt').textContent='💸 Komisi Checker';$('mb').innerHTML='<div class="small" style="margin-bottom:10px">Komisi Checker 5% dari laba positif unit yang SOLD. Pembayaran hanya dapat diubah oleh Management.</div>'+rows.map(x=>'<div class="lead"><b>🧾 '+esc(names[x.checker_user_id]||'Unknown')+'</b><div>'+new Date(x.sold_at).toLocaleDateString('id-ID')+' • Komisi <b>'+fmtRp(x.checker_commission)+'</b></div><div class="small">'+(x.checker_commission_paid_at?'🟢 Dibayar '+new Date(x.checker_commission_paid_at).toLocaleDateString('id-ID'):'🟡 Belum dibayar')+'</div>'+((profile?.is_management&&!x.checker_commission_paid_at)?'<button class="success" style="margin-top:6px" onclick="markCheckerCommissionPaid(&quot;'+x.id+'&quot;)">✓ Tandai Sudah Dibayar</button>':'')+'</div>').join('')||'<p class="small">Belum ada transaksi komisi Checker.</p>';$('modal').classList.remove('hidden')}
window.openCheckerCommission=openCheckerCommission;
async function openHunterCommission(){const r=await sb.rpc('commission_rows',{p_kind:'hunter'});if(r.error)return alert(r.error.message);const teams=await sb.from('team_directory').select('user_id,name');const names=Object.fromEntries((teams.data||[]).map(x=>[x.user_id,x.name]));const rows=r.data||[];$('mt').textContent='💸 Komisi Hunter';$('mb').innerHTML='<div class="small" style="margin-bottom:10px">Komisi 10% dari profit unit Hunter yang SOLD. Pembayaran hanya dapat diubah oleh Management.</div>'+rows.map(x=>'<div class="lead"><b>🏹 '+esc(names[x.hunter_user_id]||'Unknown')+'</b><div>'+new Date(x.sold_at).toLocaleDateString('id-ID')+' • Komisi <b>'+fmtRp(x.hunter_commission)+'</b></div><div class="small">'+(x.hunter_commission_paid_at?'🟢 Dibayar '+new Date(x.hunter_commission_paid_at).toLocaleDateString('id-ID'):'🟡 Belum dibayar')+'</div>'+((profile?.is_management&&!x.hunter_commission_paid_at)?'<button class="success" style="margin-top:6px" onclick="markHunterCommissionPaid(\''+x.id+'\')">✓ Tandai Sudah Dibayar</button>':'')+'</div>').join('')||'<p class="small">Belum ada transaksi komisi Hunter.</p>';$('modal').classList.remove('hidden')}
async function openHunterDashboard(){try{await loadHunterDashboard()}catch(e){alert(e.message||e);return}$('mt').textContent='🏹 Dashboard Hunter';$('mb').innerHTML='<div class="small" style="margin-bottom:10px">Komisi = 10% dari profit unit Hunter yang sudah SOLD.</div>'+hunterDashboard.map(h=>'<div class="lead"><div class="row" style="justify-content:space-between"><b>🏹 '+esc(h.hunter_name)+'</b><span class="badge">'+h.sold_units+' SOLD</span></div><div style="margin-top:8px">📦 Total unit: <b>'+h.total_units+'</b> • 🟢 Ready: <b>'+h.ready_units+'</b> • 🔴 Sold: <b>'+h.sold_units+'</b></div><div style="margin-top:5px">💰 Profit: <b>'+fmtRp(h.total_profit)+'</b> • 🎯 Komisi: <b>'+fmtRp(h.total_commission)+'</b></div></div>').join('')||'<p class="small">Belum ada stock Hunter.</p>';$('modal').classList.remove('hidden')}
function inventoryNumber(v){
 const s0=String(v??'').trim();
 if(!s0)return 0;
 if(typeof v==='number')return Number.isFinite(v)?v:0;
 let s=s0.replace(/[^0-9,.-]/g,'');
 if(!s)return 0;
 const comma=s.lastIndexOf(','),dot=s.lastIndexOf('.');
 if(comma>-1&&dot>-1){
   s=comma>dot?s.replace(/\./g,'').replace(',','.'):s.replace(/,/g,'');
 }else if(comma>-1){
   const tail=s.slice(comma+1);
   s=tail.length<=2?s.replace(',','.'):s.replace(/,/g,'');
 }else if((s.match(/\./g)||[]).length>1){
   s=s.replace(/\./g,'');
 }
 const n=Number(s);
 return Number.isFinite(n)?n:0;
}
function invStat(label,val){
 const display=typeof val==='number'
  ? (Number.isFinite(val)?val:0).toLocaleString('id-ID')
  : String(val??'');
 return '<div class="stat"><div class="small">'+label+'</div><div class="num">'+display+'</div></div>';
}
function selectedReceivePeople(id){if(id==='stchecker'||id==='sthunter'){const box=$(id==='stchecker'?'stcheckerList':'sthunterList');if(box)return [...box.querySelectorAll('input[type="checkbox"]:checked')].map(x=>x.value).filter(Boolean);const cached=window[id==='stchecker'?'hmReceiveSelectedCheckers':'hmReceiveSelectedHunters'];return Array.isArray(cached)?[...cached]:[];}const el=$(id);return el?[...el.selectedOptions].map(o=>o.value).filter(Boolean):[];}
function cacheReceiveCheckers(){const box=$('stcheckerList');if(box)window.hmReceiveSelectedCheckers=[...box.querySelectorAll('input[type="checkbox"]:checked')].map(x=>x.value).filter(Boolean);const hunters=$('sthunterList');if(hunters)window.hmReceiveSelectedHunters=[...hunters.querySelectorAll('input[type="checkbox"]:checked')].map(x=>x.value).filter(Boolean);updateReceiveCheckerCount();updateReceiveHunterCount();}
function updateReceiveCheckerCount(){const el=$('stcheckerCount');if(el)el.textContent=String(selectedReceivePeople('stchecker').length);}
function updateReceiveHunterCount(){const el=$('sthunterCount');if(el)el.textContent=String(selectedReceivePeople('sthunter').length);}
function finishReceiveCheckerSelection(){cacheReceiveCheckers();if(!selectedReceivePeople('stchecker').length)return;const p=inventoryProducts.find(x=>x.id===$('stprod')?.value);const cat=receiveProductCategory(p);const imeiId=cat==='IPHONE_NEW'?'stimei1new':cat==='IPHONE_SECOND'?'stimei1second':cat==='ANDROID_NEW'?'standroidimei1':cat==='ANDROID_SECOND'?'standroidsecondimei1':'stimei1';const imei=$(imeiId);if(imei)imei.focus({preventScroll:true});}
function updateReceiveCheckerCount(){const el=$('stcheckerCount');if(el)el.textContent=String(selectedReceivePeople('stchecker').length);}
function filterHunterOptions(){const rawOut=$('stoutlet')?.value||profile?.outlet||'';const norm=v=>String(v||'').toLowerCase().replace(/[^a-z0-9]/g,'');const out=norm(rawOut)==='hellomajestybali'?'Majesty Plaza iPhone':rawOut;const aliases={'majestyplazaiphone':['majestyplazaiphone','plazaiphone','plaza'],'majestyrefillphone':['majestyrefillphone','refillphone','refill'],'majestycell':['majestycell','cell'],'majestygadget':['majestygadget','gadget'],'majestystore':['majestystore','store']};const key=Object.keys(aliases).find(k=>aliases[k].includes(norm(out)))||norm(out);const ok=x=>{const v=norm(x.outlet);return v===key||(aliases[key]||[]).includes(v);};const sh=new Set(selectedReceivePeople('sthunter')),sc=new Set(selectedReceivePeople('stchecker'));const isJatimStockistOutlet=['majestycell','cell','majestygadget','gadget','majestystore','store'].includes(key);const hs=(window.hmReceiveHunterOptions||[]).filter(x=>isJatimStockistOutlet||ok(x)),cs=(window.hmReceiveCheckerOptions||[]).filter(x=>isJatimStockistOutlet||ok(x));const hb=$('sthunterList'),cb=$('stcheckerList');if(hb)hb.innerHTML=hs.map(x=>'<label style="display:flex !important;flex-direction:row !important;align-items:center !important;justify-content:flex-start !important;gap:10px;padding:10px 12px;width:100%;box-sizing:border-box;color:white;white-space:normal"><input type="checkbox" value="'+esc(x.user_id)+'" '+(sh.has(x.user_id)?'checked':'')+' onchange="cacheReceiveCheckers()"><span>'+esc(x.name)+'</span></label>').join('')||'<div class="small">Belum ada Hunter untuk outlet ini.</div>';if(cb)cb.innerHTML=cs.map(x=>'<label style="display:flex !important;flex-direction:row !important;align-items:center !important;justify-content:flex-start !important;gap:10px;padding:10px 12px;width:100%;box-sizing:border-box;color:white;white-space:normal"><input type="checkbox" value="'+esc(x.user_id)+'" '+(sc.has(x.user_id)?'checked':'')+' onchange="cacheReceiveCheckers()"><span>'+esc(x.name)+'</span></label>').join('')||'<div class="small">Belum ada Checker untuk outlet ini.</div>';for(const b of [hb,cb])if(b){b.style.setProperty('display','grid','important');b.style.setProperty('grid-template-columns','repeat(auto-fit,minmax(125px,1fr))','important');b.style.setProperty('align-items','stretch','important');b.style.setProperty('gap','6px','important');for(const l of b.querySelectorAll('label')){l.style.setProperty('display','flex','important');l.style.setProperty('flex-direction','row','important');l.style.setProperty('align-items','center','important');l.style.setProperty('justify-content','flex-start','important');l.style.setProperty('color','#fff','important');l.style.setProperty('width','100%','important');l.style.setProperty('min-height','36px','important');l.style.setProperty('padding','6px 8px','important');l.style.setProperty('gap','7px','important');l.style.setProperty('box-sizing','border-box','important');l.style.setProperty('border-radius','7px','important');l.style.setProperty('font-size','14px','important');const i=l.querySelector('input[type=checkbox]');if(i){i.style.setProperty('width','18px','important');i.style.setProperty('height','18px','important');i.style.setProperty('min-width','18px','important');i.style.setProperty('max-width','18px','important');i.style.setProperty('flex','0 0 18px','important');i.style.setProperty('transform','none','important');}const s=l.querySelector('span');if(s){s.style.setProperty('color','#fff','important');s.style.setProperty('opacity','1','important');s.style.setProperty('flex','1 1 auto','important');s.style.setProperty('min-width','0','important');s.style.setProperty('font-size','14px','important');s.style.setProperty('overflow-wrap','anywhere','important');}}}updateReceiveHunterCount();updateReceiveCheckerCount();}
async function refreshCheckerOptions(){
 const box=$('stcheckerList');if(!box)return;
 const cached=Array.isArray(window.hmReceiveCheckerOptions)?window.hmReceiveCheckerOptions:[];
 const selected=new Set(window.hmReceiveSelectedCheckers||[]);
 if(cached.length){box.innerHTML=cached.map(x=>'<label style="display:flex;align-items:center;gap:10px;padding:9px;border-radius:8px;background:#243b59;color:#ffffff !important;font-size:16px;font-weight:600;min-height:48px"><input type="checkbox" value="'+esc(x.user_id)+'" '+(selected.has(x.user_id)?'checked':'')+' onchange="cacheReceiveCheckers()" style="width:22px !important;height:22px !important;min-width:22px;max-width:22px;flex:0 0 22px;margin:0;padding:0;accent-color:#22c55e"><span style="display:block !important;flex:1 1 auto;min-width:0;color:#ffffff !important;opacity:1 !important;white-space:normal;overflow-wrap:anywhere">'+esc(x.name)+'</span></label>').join('');updateReceiveCheckerCount();return;}
 box.innerHTML='<div class="small">Daftar Checker belum tersedia — tutup dan buka Barang Masuk kembali.</div>';
}

function toggleHunterField(){
 const box=$('hunterBox'),checkerBox=$('checkerBox');
 const norm=v=>String(v||'').toLowerCase().replace(/[^a-z0-9]/g,'');
 const destination=norm($('stoutlet')?.value||profile?.outlet||'');
 const stockistDest=['majestycell','cell','majestygadget','gadget','majestystore','store'].includes(destination);
 // Per Januari 2027, Admin outlet Stockist Jatim juga dapat memilih Hunter/Checker area yang diizinkan.
  const showAssignments=true;
 if(!showAssignments){
  for(const id of ['sthunterList','stcheckerList']){const list=$(id);if(list)list.querySelectorAll('input[type="checkbox"]').forEach(x=>x.checked=false);}
  window.hmReceiveSelectedHunters=[];window.hmReceiveSelectedCheckers=[];
 }
 for(const el of [box,checkerBox])if(el){el.classList.toggle('hidden',!showAssignments);el.style.display=showAssignments?'block':'none';}
 if(checkerBox){checkerBox.style.visibility=showAssignments?'visible':'hidden';const label=checkerBox.querySelector('label');if(label)label.innerHTML='Pilih Checker <span class="small">(opsional; centang satu atau beberapa nama)</span>';}
 updateReceiveHunterCount();updateReceiveCheckerCount();
 if(showAssignments)refreshCheckerOptions();
}
function togglePartnerFields(){const box=$('partnerBox'),source=$('stsource')?.value||'MANAGEMENT';const ownStockist=hmInventoryHasAnyRole('MITRA STOCKIST','ADMIN FINANCE MAJESTY CELL');const show=source==='STOCKIST'&&!ownStockist;if(box){box.classList.toggle('hidden',!show);box.style.display=show?'block':'none';}const supplier=$('hmManagementSupplierField');if(supplier){supplier.classList.toggle('hidden',source!=='MANAGEMENT');supplier.style.display=source==='MANAGEMENT'?'block':'none';}const sel=$('stpartner');if(sel&&hmInventoryHasRole('ADMIN FINANCE MAJESTY CELL')){sel.value='Majesty Cell';sel.disabled=true;}else if(sel)sel.disabled=false;}
function inventoryReceiveOutlet(){
 const sel=$('stoutlet');
 const chosen=String(sel?.value||'').trim();
 if(profile?.is_management)return chosen;
 if(hmInventoryHasRole('MITRA STOCKIST')){
  const allowed=[String(profile?.outlet||'').trim(),'Majesty Plaza iPhone','Majesty Refill Phone','Majesty Space'].filter(Boolean);
  return allowed.find(x=>x.toLowerCase()===chosen.toLowerCase())||'';
 }
 // Admin outlet memakai scope_value dari penugasan aktif sebagai sumber otoritatif.
 const assignedScopes=(Array.isArray(window.hmRoleAssignments)?window.hmRoleAssignments:[])
  .filter(x=>x&&x.active!==false&&String(x.role||'').trim().toUpperCase().replace(/[_-]+/g,' ').startsWith('ADMIN '))
  .map(x=>String(x.scope_value||'').trim()).filter(Boolean);
 const allowed=[...new Set([...inventoryReceiveAllowedOutlets,...assignedScopes])];
 if(chosen){
  const match=allowed.find(x=>x.toLowerCase()===chosen.toLowerCase());
  if(match)return match;
 }
 // Jika Admin hanya memiliki satu outlet tujuan, gunakan otomatis.
 if(allowed.length===1)return allowed[0];
 return '';
}
function hmRestoreStockCardActions(){
 const body=document.getElementById('inventoryBody');
 if(!body)return;
 body.querySelectorAll('button[onclick^="openProductDetail("]').forEach(detailBtn=>{
   if(detailBtn.parentElement?.querySelector('[data-hm-wa-action]'))return;
   const m=String(detailBtn.getAttribute('onclick')||'').match(/openProductDetail\(['\"]([^'\"]+)['\"]\)/);
   if(!m)return;
   const id=m[1];
   const wa=document.createElement('button');
   wa.type='button'; wa.className='secondary'; wa.setAttribute('data-hm-wa-action','1'); wa.textContent='📤 Kirim ke WA';
   wa.addEventListener('click',()=>{const s=inventoryStock.find(x=>x.id===id);if(s)shareProduct(s);});
   detailBtn.insertAdjacentElement('afterend',wa);
 });
}
let inventoryProductsLoaded=false;
async function ensureInventoryProducts(){
 if(inventoryProductsLoaded)return;
 const rows=[],pageSize=500;
 for(let offset=0;;offset+=pageSize){
  const page=await sb.from('product_master').select('*').eq('active',true).order('category').order('product').order('variant').order('color').order('grade').range(offset,offset+pageSize-1);
  if(page.error)throw page.error;
  const batch=page.data||[];rows.push(...batch);if(batch.length<pageSize)break;
 }
 inventoryProducts=rows;inventoryProductsLoaded=true;
 try{hmApplyProductMasterAccess();}catch(_e){}
}
function setInventoryView(view){if(inventoryDashboardLock&&view!=='dashboard')return;if(view==='dashboard'&&!canViewInventoryDashboard()){inventoryView='stock';inventoryDashboardLock=false;return;}inventoryView=view;if(view!=='dashboard')inventoryDashboardLock=false;if(view==='products'){const body=document.getElementById('inventoryBody');if(body)body.innerHTML='<div class="small">⏳ Memuat master produk...</div>';ensureInventoryProducts().then(()=>renderInventoryBody()).catch(e=>{if(body)body.innerHTML='<div class="small">Master produk gagal dimuat: '+esc(e?.message||e)+'</div>';});}else if(view==='sales'){renderInventorySalesReport();}else renderInventoryBody();const dbg=document.getElementById('inventoryViewDebug');if(dbg)dbg.textContent='Mode: '+(view==='dashboard'?'DASHBOARD':view==='products'?'PRODUK':'STOCK');const panel=document.getElementById('inventoryPanel');if(panel){const buttons=panel.querySelectorAll('.row button');buttons.forEach(b=>{if(b.textContent.trim()==='Stock'||b.textContent.trim()==='Produk')b.classList.toggle('secondary',b.textContent.trim().toLowerCase()!==view)})}}
async function openInventorySoldDetail(){
 const outletSel=$('invDashOutlet')?.value||'',catSel=$('invDashCat')?.value||'';
 const rows=inventoryStock.filter(s=>s.status==='SOLD'&&(!outletSel||s.outlet===outletSel)&&(!catSel||s.category===catSel));
 const title=s=>[String(s.product||'').replace(/\\s+(NEW|SECOND)$/i,'').trim(),s.variant,s.color].filter(Boolean).join(' — ');
 $('mt').textContent='🔴 TERJUAL • '+rows.length+' UNIT';
 $('mb').innerHTML=rows.length?rows.map((s,i)=>'<div class="lead"><div class="row" style="justify-content:space-between"><b>'+String(i+1).padStart(2,'0')+'. '+esc(title(s))+'</b><b>'+esc(s.outlet||'-')+'</b></div><div class="small">Status: TERJUAL'+(s.grade?' • Grade '+esc(s.grade):'')+'</div><div>IMEI 1: '+esc(canViewFullImei()?(s.imei_1||'-'):maskImei(s.imei_1))+' • Harga Jual: '+esc('Rp'+inventoryNumber(s.asking_price).toLocaleString('id-ID'))+'</div></div>').join(''):'<div class="small">Tidak ada stock yang berstatus TERJUAL untuk filter ini.</div>';
 $('modal').classList.remove('hidden');
}
async function openInventoryReturnDetail(){
 const outletSel=$('invDashOutlet')?.value||'',catSel=$('invDashCat')?.value||'';
 const rows=inventoryStock.filter(s=>s.status==='RETURN'&&(!outletSel||s.outlet===outletSel)&&(!catSel||s.category===catSel));
 const title=s=>[String(s.product||'').replace(/\\s+(NEW|SECOND)$/i,'').trim(),s.variant,s.color].filter(Boolean).join(' — ');
 $('mt').textContent='↩️ RETUR • '+rows.length+' UNIT';
 $('mb').innerHTML=rows.length?rows.map((s,i)=>'<div class="lead"><div class="row" style="justify-content:space-between"><b>'+String(i+1).padStart(2,'0')+'. '+esc(title(s))+'</b><b>'+esc(s.outlet||'-')+'</b></div><div class="small">Status: RETUR'+(s.grade?' • Grade '+esc(s.grade):'')+' • '+esc(s.return_reason||s.received_source_note||'-')+'</div><div>IMEI 1: '+esc(canViewFullImei()?(s.imei_1||'-'):maskImei(s.imei_1))+' • Harga Jual: '+esc('Rp'+inventoryNumber(s.asking_price).toLocaleString('id-ID'))+'</div></div>').join(''):'<div class="small">Tidak ada stock yang berstatus RETUR untuk filter ini.</div>';
 $('modal').classList.remove('hidden');
}
function renderInventoryDashboardBody(){
 const body=document.getElementById('inventoryBody');if(!body)return;
 if(!canViewInventoryDashboard()){inventoryView='stock';renderInventoryBody();return;}
 const isManagement=!!profile?.is_management;
 const isAdminFinance=!isManagement; // Semua Admin outlet dikunci pada outlet yang ditugaskan.
 const allowedOutletSet=new Set((inventoryReceiveAllowedOutlets||[]).map(x=>String(x||'').trim().toLowerCase()).filter(Boolean));
 const dashboardRows=isManagement?inventoryStock:inventoryStock.filter(s=>allowedOutletSet.has(String(s.outlet||'').trim().toLowerCase()));
 const canViewCost=isManagement;
 const selectedOutlet=String($('invDashOutlet')?.value||'').trim();
 const outletSel=isManagement?selectedOutlet:(selectedOutlet&&allowedOutletSet.has(selectedOutlet.toLowerCase())?selectedOutlet:((inventoryReceiveAllowedOutlets||[]).length===1?inventoryReceiveAllowedOutlets[0]:''));
 const catSel=$('invDashCat')?.value||'';
 const sourceSel=$('invDashSource')?.value||'';
 const partnerSel=sourceSel==='STOCKIST'?($('invDashPartner')?.value||''):'';
 const statusSel=$('invDashStatus')?.value||'READY';
 const query=String($('invDashSearch')?.value||'').trim().toLowerCase();
 const allRows=dashboardRows.filter(s=>
   (!outletSel||s.outlet===outletSel)&&(!catSel||s.category===catSel)&&
   (!sourceSel||String(s.source_type||'').toUpperCase()===sourceSel)&&
   (!partnerSel||String(s.partner_name||'').trim()===partnerSel)
 );
 const rows=allRows.filter(s=>(!statusSel||s.status===statusSel)&&(!query||searchHaystack([s.product,s.variant,s.color,s.grade,s.outlet,s.partner_name,s.source_type,s.hunter_name,s.imei_1,s.imei_2,s.status,s.category,invCategory(s.category)].join(' '),query)));
 const ready=allRows.filter(s=>s.status==='READY'),sold=allRows.filter(s=>s.status==='SOLD'),reserved=allRows.filter(s=>s.status==='RESERVED'),returned=allRows.filter(s=>s.status==='RETURN'),missing=allRows.filter(s=>s.status==='MISSING');
 const modal=ready.reduce((a,s)=>a+inventoryNumber(s.cost),0),jual=ready.reduce((a,s)=>a+inventoryNumber(s.asking_price),0),profit=jual-modal;
 const now=new Date(),sameDay=d=>{const x=new Date(d||0);return x.getFullYear()===now.getFullYear()&&x.getMonth()===now.getMonth()&&x.getDate()===now.getDate()};
 const age=s=>Math.max(0,Math.floor((Date.now()-new Date(s.received_at||s.created_at).getTime())/86400000));
 const receivedToday=ready.filter(s=>sameDay(s.received_at||s.created_at)).length,old30=ready.filter(s=>age(s)>30).length,old60=ready.filter(s=>age(s)>60).length;
 const outlets=[...new Set(isManagement?['Central Stock','Majesty Cell','Majesty Gadget','Majesty Store','Majesty Plaza iPhone','Majesty Refill Phone','Majesty Space',...dashboardRows.map(s=>String(s.outlet||'').trim()).filter(x=>x&&x.toLowerCase()!=='hello majesty')]:[...allowedOutletSet].map(x=>(inventoryReceiveAllowedOutlets||[]).find(o=>String(o).trim().toLowerCase()===x)).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'id'));
 const partners=[...new Set(dashboardRows.filter(s=>String(s.source_type||'').toUpperCase()==='STOCKIST').map(s=>String(s.partner_name||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'id'));
 const cats=['IPHONE_NEW','IPHONE_SECOND','ANDROID_NEW','ANDROID_SECOND'];
 const byCategory=cats.map(cat=>{const a=ready.filter(s=>s.category===cat);return {cat,units:a.length,cost:a.reduce((x,s)=>x+inventoryNumber(s.cost),0),jual:a.reduce((x,s)=>x+inventoryNumber(s.asking_price),0)}}).filter(x=>x.units);
 const byOutlet=outlets.map(o=>{const a=ready.filter(s=>s.outlet===o);return {o,units:a.length,cost:a.reduce((x,s)=>x+inventoryNumber(s.cost),0),jual:a.reduce((x,s)=>x+inventoryNumber(s.asking_price),0)}}).filter(x=>!outletSel||x.o===outletSel);
 const oldest=[...ready].sort((a,b)=>new Date(a.received_at||a.created_at)-new Date(b.received_at||b.created_at)).slice(0,8);
 const rp=n=>'Rp'+inventoryNumber(n).toLocaleString('id-ID'),pct=(a,b)=>b?Math.round(a/b*100)+'%':'0%';
 const sourceLabel=s=>String(s.source_type||'').toUpperCase()==='STOCKIST'?'Stockist':'Management';
 const statusLabel=s=>({'READY':'READY','RESERVED':'RESERVED','SOLD':'SOLD','RETURN':'RETURN','MISSING':'MISSING'})[s]||s||'-';
 body.innerHTML=
  '<div class="box"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><div><h3 style="margin:0">📊 DASHBOARD INVENTORY</h3><div class="small" style="margin-top:5px">Kontrol stok per outlet dan informasi kepemilikan/sumber stok.</div></div><button class="secondary" type="button" onclick="refreshStandaloneInventoryDashboard(this)">↻ Refresh</button></div>'+
  '<div class="row" style="margin-top:10px"><select id="invDashOutlet"'+(isAdminFinance?' disabled':'')+'>'+(isAdminFinance?'':'<option value="">📍 Semua Outlet</option>')+outlets.map(o=>'<option value="'+esc(o)+'">'+esc(o)+'</option>').join('')+'</select>'+
  '<select id="invDashCat"><option value="">Semua Kategori</option>'+cats.map(x=>'<option value="'+x+'">'+invCategory(x)+'</option>').join('')+'</select>'+
  '<select id="invDashSource"><option value="">Semua Sumber Stok</option><option value="MANAGEMENT">Management — Modal Sendiri</option><option value="STOCKIST">Stockist — Titipan/Mitra</option></select>'+
  '<select id="invDashPartner" '+(sourceSel==='STOCKIST'?'':'disabled')+'><option value="">Semua Stockist</option>'+partners.map(p=>'<option value="'+esc(p)+'">'+esc(p)+'</option>').join('')+'</select></div>'+
  '<div class="small" style="margin-top:7px">Ringkasan modal dan nilai jual dihitung dari unit READY sesuai filter outlet, kategori, sumber, dan stockist.</div></div>'+
  '<div class="stats inventory-dashboard-stats">'+invStat('💰 Modal READY',canViewCost?rp(modal):'—')+invStat('🏷️ Nilai Jual READY',canViewCost?rp(jual):'—')+invStat('📈 Potensi Laba READY',canViewCost?rp(profit):'—')+'</div>'+
  '<div class="stats">'+invStat('🟢 READY',ready.length)+invStat('🟡 RESERVED',reserved.length)+invStat('🔴 SOLD',sold.length)+invStat('↩️ RETURN',returned.length)+invStat('⚠️ MISSING',missing.length)+'</div>'+
  '<div class="row" style="margin-top:10px"><button class="secondary" onclick="openInventorySection(\'stock\')">📦 Lihat Stock</button>'+(canReceiveStock()?'<button class="success" onclick="openReceiveStock()">＋ Barang Masuk</button>':'')+'</div>'+
  '<div class="box"><h3 style="margin:0 0 8px">⚡ Perhatian — READY</h3><div class="stats"><div class="stat"><div class="small">Barang masuk hari ini</div><div class="num">'+receivedToday+'</div></div><div class="stat"><div class="small">Stock >30 hari</div><div class="num">'+old30+'</div></div><div class="stat"><div class="small">Stock >60 hari</div><div class="num">'+old60+'</div></div></div></div>'+
  '<div class="box"><h3 style="margin:0 0 8px">🏪 Stock per Outlet — READY</h3>'+(byOutlet.length?byOutlet.map(x=>'<div class="lead"><div class="row" style="justify-content:space-between"><b>'+esc(x.o)+'</b><b>'+x.units+' unit</b></div><div class="small">'+(canViewCost?'Modal '+rp(x.cost)+' • Jual '+rp(x.jual)+' • Potensi '+rp(x.jual-x.cost):'Nilai modal/jual khusus Management')+'</div></div>').join(''):'<div class="small">Tidak ada READY.</div>')+'</div>'+
  '<div class="box"><h3 style="margin:0 0 8px">📱 Stock per Kategori — READY</h3>'+(byCategory.length?byCategory.map(x=>'<div class="lead"><div class="row" style="justify-content:space-between"><b>'+invCategory(x.cat)+'</b><b>'+x.units+' unit</b></div><div class="small">'+(canViewCost?'Modal '+rp(x.cost)+' • Jual '+rp(x.jual)+' • Margin '+pct(x.jual-x.cost,x.jual):'Nilai modal/jual khusus Management')+'</div></div>').join(''):'<div class="small">Tidak ada READY.</div>')+'</div>'+
  '<div class="box"><h3 style="margin:0 0 8px">🔎 RINCIAN STOK</h3><div class="row"><input id="invDashSearch" placeholder="Cari produk, warna, grade, stockist, outlet..." value="'+esc(query)+'"><select id="invDashStatus"><option value="">Semua Status</option><option value="READY">READY</option><option value="RESERVED">RESERVED</option><option value="SOLD">SOLD</option><option value="RETURN">RETURN</option><option value="MISSING">MISSING</option></select></div><div class="small" style="margin-top:8px">Menampilkan '+rows.length+' unit • sumber: '+(sourceSel==='STOCKIST'?'Stockist':sourceSel==='MANAGEMENT'?'Management':'Semua')+(partnerSel?' • '+esc(partnerSel):'')+'</div>'+
  (rows.length?rows.map(s=>stockCard(s)).join(''):'<div class="small" style="margin-top:10px">Tidak ada stok yang sesuai dengan filter.</div>')+'</div>'+
  '<div class="box"><h3 style="margin:0 0 8px">⏳ Stock Terlama — READY</h3>'+(oldest.length?oldest.map(s=>'<div class="lead"><div class="row" style="justify-content:space-between"><b>'+esc([s.product,s.variant,s.color].filter(Boolean).join(' — '))+'</b><span class="badge">'+age(s)+' hari</span></div><div class="small">'+esc(s.outlet||'-')+' • '+sourceLabel(s)+(String(s.source_type||'').toUpperCase()==='STOCKIST'?' • '+esc(s.partner_name||'Stockist belum teridentifikasi'):'')+' • '+(s.grade?'Grade '+esc(s.grade)+' • ':'')+(s.battery_health!=null?'BH '+s.battery_health+'% • ':'')+(canViewCost?rp(s.cost):'Harga beli tersembunyi')+'</div></div>').join(''):'<div class="small">Belum ada stock READY.</div>')+'</div>';
 $('invDashOutlet').value=outletSel;$('invDashCat').value=catSel;$('invDashSource').value=sourceSel;$('invDashPartner').value=partnerSel;$('invDashStatus').value=statusSel;
 $('invDashOutlet').onchange=()=>renderInventoryDashboardBody();
 $('invDashCat').onchange=()=>renderInventoryDashboardBody();
 $('invDashSource').onchange=()=>renderInventoryDashboardBody();
 $('invDashPartner').onchange=()=>renderInventoryDashboardBody();
 $('invDashStatus').onchange=()=>renderInventoryDashboardBody();
 $('invDashSearch').oninput=()=>{const el=$('invDashSearch');const val=el?.value||'';renderInventoryDashboardBody();const next=$('invDashSearch');if(next){next.value=val;next.focus();next.setSelectionRange(val.length,val.length);}};
}
async function refreshStandaloneInventoryDashboard(btn){
 if(btn?.disabled)return;
 try{
  if(btn){btn.disabled=true;btn.textContent='⏳ Memuat...';}
  await loadInventoryData();
  renderInventoryDashboardBody();
 }catch(e){console.error('[HM] Inventory dashboard refresh failed',e);alert('Refresh Dashboard Inventory gagal: '+(e?.message||e));}
 finally{const b=document.querySelector('#inventoryDashboardPanel button[onclick*="refreshStandaloneInventoryDashboard"]');if(b){b.disabled=false;b.textContent='↻ Refresh';}}
}

async function hmRequestStockTransfer(stockId){
 let s=inventoryStock.find(x=>String(x.id)===String(stockId));
 // Dashboard Inventory Mitra memakai dataset finance-cell, bukan inventoryStock.
 // Jika stok tidak ada di cache inventory utama, ambil record yang sama langsung dari Supabase.
 if(!s){
  const lookup=await sb.from('stock_units').select('*').eq('id',stockId).maybeSingle();
  if(lookup.error)return alert('Data stok gagal diperiksa: '+lookup.error.message);
  s=lookup.data;
 }
 if(!s||String(s.status||'').trim().toUpperCase()!=='READY')return alert('Hanya stok READY yang dapat diajukan mutasi.');

 const canTransferOwnership=Boolean(profile?.is_management);
 const sourceOutlet=String(s.outlet||'').trim();
 if(sourceOutlet.toLowerCase()==='hello majesty')return alert('Lokasi stok tercatat sebagai Hello Majesty. Hello Majesty adalah nama platform, bukan outlet. Perbaiki data lokasi stok ke outlet fisik yang benar sebelum mengajukan mutasi.');
 const jatimOutlets=['Majesty Refill Phone','Majesty Space','Majesty Cell','Majesty Store','Majesty Gadget'];
 const baliOutlets=['Majesty Plaza iPhone'];
 const areaTargets=jatimOutlets.includes(sourceOutlet)?jatimOutlets:(baliOutlets.includes(sourceOutlet)?baliOutlets:[]);
 if(!canTransferOwnership&&!areaTargets.length)return alert('Area lokasi sumber tidak dapat dikenali. Mutasi dibatalkan untuk mencegah perpindahan lintas area.');
 const allowedTargets=canTransferOwnership?['Central Stock',...jatimOutlets,...baliOutlets]:areaTargets;
 const targets=allowedTargets.filter(x=>x.toLowerCase()!==sourceOutlet.toLowerCase());
 if(!targets.length)return alert('Tidak ada lokasi tujuan dalam area yang sama.');
 // Pilihan tujuan menggunakan dropdown agar nama lokasi tidak perlu diketik manual.
 document.getElementById('hmStockTransferChoice')?.remove();
 const overlay=document.createElement('div');
 overlay.id='hmStockTransferChoice';
 overlay.style.cssText='position:fixed;inset:0;z-index:100000;background:rgba(15,23,42,.62);display:flex;align-items:center;justify-content:center;padding:16px;';
 overlay.innerHTML='<div role="dialog" aria-modal="true" aria-labelledby="hmTransferChoiceTitle" style="width:min(440px,100%);background:#fff;color:#1e293b;border-radius:16px;padding:20px;box-shadow:0 20px 60px rgba(0,0,0,.3)">'+
  '<h3 id="hmTransferChoiceTitle" style="margin:0 0 8px;font-size:18px">📦 Pilih Lokasi Tujuan</h3>'+
  '<div style="font-size:13px;color:#64748b;margin-bottom:14px">Lokasi asal: <b>'+esc(String(s.outlet||'-'))+'</b></div>'+
  '<label for="hmTransferDestination" style="display:block;font-weight:600;margin-bottom:6px">Pindahkan stok ke</label>'+
  '<select id="hmTransferDestination" style="width:100%;padding:12px;border:1px solid #cbd5e1;border-radius:10px;background:#fff;color:#0f172a;font-size:15px"><option value="">-- Pilih lokasi tujuan --</option>'+targets.map(x=>'<option value="'+esc(x)+'">'+esc(x)+'</option>').join('')+'</select>'+
  (isMitraStockist?'<div style="margin-top:12px;padding:10px;border-radius:10px;background:#f1f5f9;font-size:13px">Jenis Mutasi: <b>Pindah lokasi saja</b><br>Kepemilikan stok tetap pada mitra.</div>':'<label style="display:block;font-weight:600;margin:12px 0 6px">Jenis Mutasi</label><select id="hmTransferType" style="width:100%;padding:12px;border:1px solid #cbd5e1;border-radius:10px;background:#fff;color:#0f172a;font-size:15px"><option value="LOCATION_ONLY">Pindah lokasi saja — pemilik tetap</option><option value="OWNERSHIP_TRANSFER">Pengalihan kepemilikan — buat settlement</option></select>')+
  '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:18px"><button type="button" id="hmTransferCancel" class="secondary">Batal</button><button type="button" id="hmTransferContinue" class="primary">Lanjutkan</button></div></div>';
 document.body.appendChild(overlay);
 const selection=await new Promise(resolve=>{
  const select=overlay.querySelector('#hmTransferDestination'),type=overlay.querySelector('#hmTransferType');
  const syncCentralStockRule=()=>{
   const central=String(s.outlet||'').trim().toLowerCase()==='central stock'||String(select.value||'').trim().toLowerCase()==='central stock';
   if(!type)return;
   const locationOption=type.querySelector('option[value="LOCATION_ONLY"]');
   if(locationOption)locationOption.disabled=central;
   if(central)type.value='OWNERSHIP_TRANSFER';
  };
  select.addEventListener('change',syncCentralStockRule);
  syncCentralStockRule();
  overlay.querySelector('#hmTransferCancel').onclick=()=>{overlay.remove();resolve(null);};
  overlay.querySelector('#hmTransferContinue').onclick=()=>{const value=select.value;const transferType=canTransferOwnership?type.value:'LOCATION_ONLY';overlay.remove();resolve(value?{target:value,transferType}:null);};
  overlay.addEventListener('click',e=>{if(e.target===overlay){overlay.remove();resolve(null);}});
  select.focus();
 });
 if(!selection)return alert('Lokasi tujuan belum dipilih. Pengajuan mutasi dibatalkan.');
 if(selection.transferType==='OWNERSHIP_TRANSFER'&&!confirm('Alihkan kepemilikan kepada '+selection.target+'? Setelah disetujui, sistem akan membuat kewajiban settlement modal kepada pemilik sebelumnya.'))return;
 const result=await sb.rpc('hm_request_stock_transfer',{p_stock_unit_id:stockId,p_to_outlet:selection.target,p_transfer_type:selection.transferType});
 if(result.error)return alert('Pengajuan mutasi gagal: '+result.error.message);
 // Samakan alur dengan Barang Masuk: setelah request tersimpan, siapkan pesan WhatsApp
 // agar pembuat dapat langsung meminta persetujuan. Stok tetap terkunci sampai approval.
 const productLabel=[s.product,s.variant,s.color].filter(Boolean).join(' — ')||'Produk';
 const transferId=String(result.data?.transfer_id||result.data?.id||result.data?.transfer_no||'');
 const approvalUrl='https://app.hello-majesty.com/';
 const nl=String.fromCharCode(10);
 const transferKind=selection.transferType==='OWNERSHIP_TRANSFER'?'PENGALIHAN KEPEMILIKAN':'PINDAH LOKASI SAJA';
 const waMessage=[
  '🔔 *PENGAJUAN PERSETUJUAN MUTASI STOK*',
  '',
  'Pengaju: '+(profile?.name||'-'),
  'Jenis Mutasi: *'+transferKind+'*',
  'Produk: '+productLabel,
  'IMEI: '+(s.imei_1||'-'),
  'Lokasi Asal: '+sourceOutlet,
  'Lokasi Tujuan: '+selection.target,
  ...(transferId?['Nomor/ID Mutasi: '+transferId]:[]),
  'Status: *MENUNGGU PERSETUJUAN*',
  '',
  '🔗 *BUKA HELLO MAJESTY UNTUK PERSETUJUAN*',
  approvalUrl,
  '',
  'Mohon Management/Admin yang berwenang membuka menu Persetujuan Mutasi untuk memeriksa dan menyetujui atau menolak pengajuan ini.',
  '',
  '— *HELLO MAJESTY*',
  '_Built on Trust._'
 ].join(nl);
 window.hmStockTransferWhatsAppMessage=waMessage;
 if(window.HelloMajestyNative&&typeof window.HelloMajestyNative.openWhatsAppMessage==='function'){
  window.HelloMajestyNative.openWhatsAppMessage(waMessage);
 }else{
  window.location.href='https://wa.me/?text='+encodeURIComponent(waMessage);
 }
 await loadInventoryData();renderInventoryBody();
}
async function hmLoadTransferInbox(){
 const box=document.getElementById('hmTransferInbox');if(!box)return;
 const result=await sb.rpc('hm_list_pending_stock_transfers');
 if(result.error){box.textContent='Gagal memuat persetujuan mutasi: '+result.error.message;return;}
 const rows=Array.isArray(result.data)?result.data:[];
 box.innerHTML='<b>PERSETUJUAN BARANG MASUK / MUTASI ('+rows.length+')</b>'+(rows.length?rows.map(t=>'<div class="lead" style="margin-top:8px"><b>'+esc(t.transfer_no||'Transfer')+'</b><div class="small">'+esc(t.from_outlet)+' → '+esc(t.to_outlet)+' • '+(t.items||[]).length+' unit</div><div class="small"><b>'+(t.transfer_type==='OWNERSHIP_TRANSFER'?'PENGALIHAN KEPEMILIKAN':'PINDAH LOKASI SAJA')+'</b>'+(t.transfer_type==='OWNERSHIP_TRANSFER'?'<br>Pemilik: '+esc(t.ownership_from||'-')+' → '+esc(t.ownership_to||'-')+'<br>Harga Modal Baru wajib dikonfirmasi Management sebelum persetujuan.':'<br>Kepemilikan tetap.')+'</div><div class="small">'+(t.items||[]).map(x=>esc([x.product,x.variant,x.color].filter(Boolean).join(' — '))).join('<br>')+'</div>'+(t.transfer_type==='OWNERSHIP_TRANSFER'&&profile?.is_management?'<div class="grid grid-2" style="margin-top:8px"><label>Harga Modal Baru (Rp)<input id="hmTransferValue_'+t.id+'" type="number" min="1" step="1000" placeholder="Masukkan modal baru di unit penerima"></label><label>Biaya langsung (Rp)<input id="hmTransferDirectCost_'+t.id+'" type="number" min="0" step="1000" value="0"></label></div><button class="secondary" onclick="hmSetStockTransferValuation(\''+t.id+'\')">Simpan & Konfirmasi Valuasi</button>':'')+'<button class="success" onclick="hmDecideStockTransfer(\''+t.id+'\',true)">Setujui</button> <button class="danger" onclick="hmDecideStockTransfer(\''+t.id+'\',false)">Tolak</button></div>').join(''):'<div class="small">Tidak ada permintaan menunggu.</div>');
}
async function hmSetStockTransferValuation(transferId){
 const value=Number(document.getElementById('hmTransferValue_'+transferId)?.value||0);
 const directCost=Number(document.getElementById('hmTransferDirectCost_'+transferId)?.value||0);
 if(!Number.isFinite(value)||value<=0)return alert('Masukkan nilai transaksi lebih besar dari nol.');
 if(!Number.isFinite(directCost)||directCost<0)return alert('Biaya langsung tidak boleh negatif.');
 if(!confirm('Konfirmasi Harga Modal Baru Rp'+value.toLocaleString('id-ID')+' dan biaya langsung Rp'+directCost.toLocaleString('id-ID')+'?'))return;
 const result=await sb.rpc('hm_set_stock_transfer_valuation',{p_transfer_id:transferId,p_transaction_value:value,p_direct_cost:directCost,p_notes:'Ditetapkan melalui panel persetujuan mutasi'});
 if(result.error)return alert('Valuasi gagal disimpan: '+result.error.message);
 alert('Harga Modal Baru tersimpan. Estimasi selisih modal Central Stock: Rp'+Number(result.data?.gross_profit||0).toLocaleString('id-ID')+'.');
 await hmLoadTransferInbox();
}
async function hmDecideStockTransfer(transferId,approve){
 if(!confirm(approve?'Setujui mutasi? Mutasi kepemilikan harus memiliki Harga Modal Baru yang sudah dikonfirmasi. Kewajiban/piutang akan dicatat sesuai arah kepemilikan.':'Tolak mutasi dan kembalikan stok ke lokasi asal?'))return;
 const result=await sb.rpc('hm_approve_stock_transfer',{p_transfer_id:transferId,p_approve:approve});
 if(result.error)return alert('Persetujuan mutasi gagal: '+result.error.message);
 const eventId=result.data?.financial_event_id; const direction=result.data?.settlement_direction||'NONE';
 alert(approve?(eventId?'Mutasi disetujui dan dicatat pada buku besar Central Stock ('+direction+').':'Mutasi disetujui.'):'Mutasi ditolak.');
 await loadInventoryData();renderInventoryBody();
}
window.hmLoadMoreInventoryRows=function(){window.hmInventoryRenderLimit=(window.hmInventoryRenderLimit||30)+30;renderInventoryBody();};
function renderInventoryBody(){const body=document.getElementById('inventoryBody');if(!body)return;if(inventoryView==='dashboard'&&!canViewInventoryDashboard()){inventoryView='stock';}if(inventoryView==='dashboard'){renderInventoryDashboardBody();return}if(inventoryView==='products'){body.innerHTML='<div class="row"><select id="invCat" onchange="renderInventoryBody()"><option value="">Semua Kategori</option><option value="IPHONE_NEW">iPhone New</option><option value="IPHONE_SECOND">iPhone Second</option><option value="ANDROID_NEW">Android New</option><option value="ANDROID_SECOND">Android Second</option></select><input id="invSearch" placeholder="Cari produk / kategori / varian / warna" oninput="renderInventoryBody()"></div><div style="margin-top:10px">'+inventoryProducts.filter(p=>(!$('invCat')?.value||p.category===$('invCat').value)&&(!$('invSearch')?.value||[p.product,p.variant,p.color,p.category,invCategory(p.category)].join(' ').toLowerCase().includes($('invSearch').value.toLowerCase()))).map(p=>'<div class="lead"><b>'+esc(masterProductLabel(p))+'</b><div class="small">'+invCategory(p.category)+'</div></div>').join('')+'</div>';return}const q=($('stockSearch')?.value||'').toLowerCase(),st=($('stockStatus')?.value||'READY'),cat=($('stockCategory')?.value||''),isManagement=!!profile?.is_management,outlet=($('stockOutlet')?.value||''),owner=($('stockOwner')?.value||'');const rows=inventoryStock.filter(s=>(!outlet||s.outlet===outlet)&&(!owner||(owner==='__internal'?!String(s.partner_name||'').trim():String(s.partner_name||'').trim()===owner))&&(!st||s.status===st)&&(!cat||s.category===cat)&&(!q||searchHaystack([s.product,s.variant,s.color,s.imei_1,s.imei_2,s.grade,s.condition,s.hunter_name,s.outlet,s.partner_name,s.category,invCategory(s.category)].join(' '),q)));const outlets=[...new Set(inventoryStock.map(s=>String(s.outlet||'').trim()).filter(x=>x&&x.toLowerCase()!=='hello majesty').concat(['Majesty Plaza iPhone','Majesty Refill Phone']))].sort((a,b)=>a.localeCompare(b,'id'));const owners=[...new Set(inventoryStock.map(s=>String(s.partner_name||'').trim()).filter(Boolean).concat(['Central Stock','Majesty Cell','Majesty Gadget','Majesty Store']))].sort((a,b)=>a.localeCompare(b,'id'));const groupByCategory=!isManagement&&!cat;const categoryOrder=['IPHONE_NEW','IPHONE_SECOND','ANDROID_NEW','ANDROID_SECOND','STOCK_NEW_MAJESTY_CELL','STOCK_SECOND_MAJESTY_CELL'];const grouped=categoryOrder.map(k=>({key:k,rows:rows.filter(s=>s.category===k)})).filter(g=>g.rows.length);const unknown=rows.filter(s=>!categoryOrder.includes(s.category));if(unknown.length)grouped.push({key:'OTHER',rows:unknown});const renderLimit=window.hmInventoryRenderLimit||30;const stockHtml=groupByCategory?grouped.map(g=>'<div style="margin:16px 0 8px;font-size:16px;font-weight:800;border-bottom:1px solid #e5e7eb;padding-bottom:6px">'+(g.key==='OTHER'?'Lainnya':invCategory(g.key))+' <span class="small">('+g.rows.length+' unit)</span></div>'+g.rows.slice(0,renderLimit).map(stockCard).join('')).join(''):rows.slice(0,renderLimit).map(stockCard).join('');const moreHtml=rows.length>renderLimit?'<button class="secondary" type="button" style="width:100%;margin-top:10px" onclick="window.hmLoadMoreInventoryRows()">Muat 30 unit berikutnya ('+(rows.length-renderLimit)+' tersisa)</button>':'';body.innerHTML='<div class="row"><input id="stockSearch" placeholder="Cari produk, IMEI, grade, warna, hunter..." value="'+esc(q)+'" oninput="renderInventoryBody()"><select id="stockStatus" onchange="renderInventoryBody()"><option value="">Semua Status</option><option>READY</option><option>PENDING_APPROVAL</option><option>RESERVED</option><option>SOLD</option><option>RETURN</option><option>OUT</option></select><select id="stockCategory" onchange="renderInventoryBody()"><option value="">Semua Kategori</option><option value="IPHONE_NEW">iPhone New</option><option value="IPHONE_SECOND">iPhone Second</option><option value="ANDROID_NEW">Android New</option><option value="ANDROID_SECOND">Android Second</option></select>'+(isManagement?'<select id="stockOutlet" onchange="renderInventoryBody()"><option value="">📍 Semua Outlet / Lokasi</option>'+outlets.map(o=>'<option value="'+esc(o)+'">'+esc(o)+'</option>').join('')+'</select><select id="stockOwner" onchange="renderInventoryBody()"><option value="">📦 Semua Pemilik Stok</option><option value="__internal">Stok Internal</option>'+owners.map(o=>'<option value="'+esc(o)+'">'+esc(o)+'</option>').join('')+'</select>':'')+'</div><div class="small" style="margin-top:8px">📍 '+(isManagement?(outlet||'Semua Outlet'):esc(profile?.outlet||'-'))+' • '+rows.length+' unit</div>'+'<div style="margin-top:10px"><div style="font-weight:800;margin-bottom:8px">📱 RINCIAN UNIT</div>'+(stockHtml||'<p class="small">Belum ada stock.</p>')+moreHtml+'</div>';if($('stockStatus'))$('stockStatus').value=st;if($('stockCategory'))$('stockCategory').value=cat;if($('stockOutlet'))$('stockOutlet').value=outlet;if($('stockOwner'))$('stockOwner').value=owner;const si=$('stockSearch');if(si){si.focus();si.setSelectionRange(si.value.length,si.value.length)}}
function productShareText(s){const nl=String.fromCharCode(10),c=s.category;let raw=String(s.product||'').trim(),suffix=/(?:\s+)(NEW|SECOND)$/i.exec(raw)?.[1]?.toUpperCase()||'';raw=raw.replace(/\s+(NEW|SECOND)$/i,'').trim();let t='📱 '+[raw,s.variant,s.color,suffix].filter(Boolean).join(' — ')+nl;if(c==='IPHONE_SECOND')t+='Grade: '+(s.grade||'-')+nl+'Kondisi: '+(s.condition||'-')+nl+'Battery Health: '+(s.battery_health!=null?s.battery_health+'%':'-')+nl+'Kelengkapan: '+(s.completeness||'-')+nl+'Minus: '+(s.minus||'-')+nl;else if(c==='ANDROID_SECOND')t+='Warna: '+(s.color||'-')+nl+'Kondisi: '+(s.condition||'-')+nl+'Kelengkapan: '+(s.completeness||'-')+nl+'Minus: '+(s.minus||'-')+nl;else if(c==='ANDROID_NEW')t+='Warna: '+(s.color||'-')+nl;t+='IMEI: '+maskImei(s.imei_1)+nl+'Harga Jual: Rp'+inventoryNumber(s.asking_price).toLocaleString('id-ID')+nl+'Status: '+s.status+nl+nl+'Hello Majesty';return t}

async function openStockLeadChat(stockId){
 const s=inventoryStock.find(x=>String(x.id)===String(stockId));
 if(!s||s.status!=='READY')return alert('Hanya stok READY yang dapat ditawarkan ke Lead Chat.');
 const isSales=hmInventoryActiveRoles().some(r=>r.includes('SALES'))||(Array.isArray(window.hmRoles)&&window.hmRoles.some(r=>String(r||'').trim().toUpperCase().replace(/_/g,' ').includes('SALES')));
 if(!isSales&&!profile?.is_management)return alert('Fitur Kirim ke Lead Chat hanya untuk Sales.');
 const activeRoles=hmInventoryActiveRoles();
 const isManagement=!!profile?.is_management||activeRoles.some(r=>r.includes('MANAGEMENT')||r==='DIVISI'||r.includes('DEVELOPER'));
 const query=sb.from('chat_conversations').select('id,customer_name,status,claimed_by,claimed_name,sales_claimed_by,sales_claimed_name,updated_at').order('updated_at',{ascending:false}).limit(100);
 const {data,error}=isManagement?await query:await query.or('sales_claimed_by.eq.'+profile.user_id+',claimed_by.eq.'+profile.user_id);
 if(error)return alert('Daftar Lead Chat gagal dimuat: '+error.message);
 const chats=isManagement?(data||[]):(data||[]).filter(c=>c.sales_claimed_by===profile.user_id||(!c.sales_claimed_by&&c.claimed_by===profile.user_id));
 if(!chats.length)return alert(isManagement?'Belum ada percakapan Lead Chat.':'Belum ada Lead Chat yang sedang menjadi tanggung jawab Anda.');
 const message=productShareText(s);
 $('mt').textContent='💬 Kirim Stok ke Lead Chat';
 $('mb').innerHTML='<div class="small" style="margin-bottom:10px">'+(isManagement?'Management dapat memilih seluruh percakapan tanpa mengambil alih kepemilikan lead. Pesan dikirim atas nama MANAGEMENT dan PIC tetap tidak berubah. ':'Pilih pelanggan yang sedang Anda tangani. Pesan produk akan dimasukkan sebagai draft dan tidak dikirim otomatis. ')+'</div><input id="hmStockChatSearch" placeholder="Cari nama pelanggan..." style="margin-bottom:10px"><div id="hmStockChatList">'+chats.map(c=>'<button type="button" class="secondary" style="display:block;width:100%;text-align:left;margin:6px 0;padding:12px;color:#17202a" data-chat-id="'+esc(c.id)+'"><b>'+esc(c.customer_name||'Customer')+'</b><div class="small">'+esc(c.status||'NEW')+' · CS: '+esc(c.claimed_name||'Belum ada')+' · Sales: '+esc(c.sales_claimed_name||'Belum ada')+'</div></button>').join('')+'</div>';
 const search=$('hmStockChatSearch'),list=$('hmStockChatList');
 if(search)search.oninput=()=>{const q=search.value.toLowerCase();list.querySelectorAll('button').forEach(b=>b.style.display=b.textContent.toLowerCase().includes(q)?'block':'none');};
 list?.querySelectorAll('button[data-chat-id]').forEach(btn=>btn.onclick=async()=>{
  try{
   // Ambil foto langsung dari stock_units; objek view/card tidak selalu memuat kolom foto.
   const photoRes=await sb.from('stock_units').select('photo_1,photo_2,photo_3,photo_4,photo_5').eq('id',s.id).maybeSingle();
   if(photoRes.error)throw photoRes.error;
   const mediaUrls=[photoRes.data?.photo_1,photoRes.data?.photo_2,photoRes.data?.photo_3,photoRes.data?.photo_4,photoRes.data?.photo_5].filter(x=>typeof x==='string'&&x.startsWith('https://')).slice(0,5);
   if(!mediaUrls.length)return alert('Stok ini belum memiliki foto yang tersimpan. Upload foto pada Detail Produk terlebih dahulu.');
   const transferKey='hm_stock_share_'+Date.now()+'_'+Math.random().toString(36).slice(2,8);
   sessionStorage.setItem(transferKey,JSON.stringify({message,media_urls:mediaUrls,stock_id:s.id,created_at:Date.now()}));
   const url=new URL('whatsapp-inbox.html',location.href);
   url.searchParams.set('conversation',btn.dataset.chatId);
   url.searchParams.set('stock_share',transferKey);
   url.searchParams.set('stock_id',s.id);
   location.href=url.toString();
  }catch(e){console.error('[HM] transfer stock photos to Lead Chat',e);alert('Foto stok gagal disiapkan: '+(e?.message||'Periksa koneksi lalu coba lagi.'));}
});
 $('modal').classList.remove('hidden');
}
window.openStockLeadChat=openStockLeadChat;
async function shareProduct(s){
 const text=productShareText(s),urls=stockPhotoUrls(s);
 // APK Android membagikan file gambar asli melalui native Android Share Sheet,
 // bukan menempelkan URL foto ke teks WhatsApp.
 if(urls.length&&window.HelloMajestyNative&&typeof window.HelloMajestyNative.shareStockProduct==='function'){
  window.HelloMajestyNative.shareStockProduct(text,JSON.stringify(urls));
  return;
 }
 const clipboardPromise=navigator.clipboard?.writeText(text)
  .then(()=>true).catch(()=>false) || Promise.resolve(false);
 if(navigator.share){
  try{
   if(urls.length){
    const files=[];
    for(let i=0;i<urls.length;i++){
     const response=await fetch(urls[i]);
     if(!response.ok)throw new Error(`Foto produk ke-${i+1} tidak dapat diunduh.`);
     const blob=await response.blob();
     const ext=blob.type==='image/png'?'png':blob.type==='image/webp'?'webp':'jpg';
     files.push(new File([blob],`foto-produk-${i+1}.${ext}`,{type:blob.type||'image/jpeg'}));
    }
    // Coba berbagi semua foto terlebih dahulu. Beberapa browser iPhone
    // (termasuk Chrome iOS pada konfigurasi tertentu) hanya menerima satu file.
    if(!navigator.canShare||navigator.canShare({files})){
     await navigator.share({title:'Info Produk Hello Majesty',text,files});
     return;
    }
    // Fallback kompatibel: kirim foto pertama bersama deskripsi produk.
    // Foto tambahan tidak dibuang; beri tahu pengguna agar dapat dikirim terpisah.
    const firstFile=files[0];
    if(firstFile&&(!navigator.canShare||navigator.canShare({files:[firstFile]}))){
     await navigator.share({title:'Info Produk Hello Majesty',text,files:[firstFile]});
     if(files.length>1){
      alert('Deskripsi dan foto pertama berhasil dibagikan. Browser iPhone ini membatasi berbagi satu foto per proses. Untuk foto lainnya, ulangi Kirim ke WA dan pilih foto berikutnya dari Detail Produk.');
     }
     return;
    }
    // Jika browser bahkan tidak mendukung satu foto, jangan hentikan pengguna:
    // siapkan deskripsi WhatsApp agar produk tetap dapat dibagikan.
    await clipboardPromise;
    window.open('https://wa.me/?text='+encodeURIComponent(text),'_blank','noopener');
    alert('Browser ini tidak dapat mengirim foto melalui menu berbagi. Deskripsi produk sudah disiapkan di WhatsApp. Foto dapat dikirim langsung dari Detail Produk.');
    return;
   }
   await navigator.share({title:'Info Produk Hello Majesty',text});
   return;
  }catch(e){
   if(e?.name==='AbortError')return;
   console.warn('[HM] Share failed:',e);
   await clipboardPromise;
   alert('Foto dan deskripsi belum dapat dibagikan sekaligus oleh browser ini. Silakan coba browser yang mendukung berbagi beberapa foto.');
   return;
  }
 }
 // Fallback untuk Android WebView/APK yang tidak menyediakan navigator.share.
 // Buka WhatsApp dengan deskripsi dan tautan foto publik agar tim tetap bisa
 // membagikan stok; foto dapat dibuka penerima dari tautan tersebut.
 await clipboardPromise;
 const waUrl='https://wa.me/?text='+encodeURIComponent(text);
 try{ window.location.href=waUrl; }
 catch(e){ window.open(waUrl,'_blank'); }
 if(urls.length)alert('Deskripsi sudah dibuka di WhatsApp. Browser ini tidak dapat melampirkan foto otomatis; gunakan tombol berbagi foto dari browser atau APK Hello Majesty terbaru.');
}
function stockPhotoUrls(s){return [s?.photo_1,s?.photo_2,s?.photo_3,s?.photo_4,s?.photo_5].filter(Boolean)}
async function prepareStockPhoto(file){
 if(!file||!file.type?.startsWith('image/'))throw new Error('File harus berupa gambar.');
 const targetBytes=700*1024;
 const maxSide=1600;
 const img=await new Promise((resolve,reject)=>{const u=URL.createObjectURL(file),im=new Image();im.onload=()=>{URL.revokeObjectURL(u);resolve(im)};im.onerror=()=>{URL.revokeObjectURL(u);reject(new Error('Foto tidak dapat dibaca.'))};im.src=u});
 let side=Math.min(maxSide,Math.max(img.naturalWidth,img.naturalHeight));
 let blob=null;
 for(let pass=0;pass<5;pass++){
   const scale=Math.min(1,side/Math.max(img.naturalWidth,img.naturalHeight));
   const canvas=document.createElement('canvas');
   canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
   canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
   const ctx=canvas.getContext('2d',{alpha:false});
   if(!ctx)throw new Error('Browser tidak mendukung pemrosesan foto.');
   ctx.imageSmoothingEnabled=true;
   ctx.imageSmoothingQuality='high';
   ctx.fillStyle='#fff';
   ctx.fillRect(0,0,canvas.width,canvas.height);
   ctx.drawImage(img,0,0,canvas.width,canvas.height);
   for(const quality of [.86,.80,.74,.68,.62]){
     blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('Gagal menyiapkan foto.')),'image/jpeg',quality));
     if(blob.size<=targetBytes)return {blob,ext:'jpg',contentType:'image/jpeg'};
   }
   side=Math.max(1200,Math.round(side*.85));
 }
 if(!blob)throw new Error('Gagal menyiapkan foto.');
 return {blob,ext:'jpg',contentType:'image/jpeg'};
}
async function uploadStockPhoto(stockId,slot,file){
 const stock=inventoryStock.find(x=>x.id===stockId);if(!canEditStockPhotos(stock))return alert('Foto hanya dapat diedit pemilik stockist atau tim yang berwenang.');
 if(!file)return;
 try{
  const btn=document.activeElement;
  if(btn&&btn.tagName==='INPUT')btn.disabled=true;
  let prepared;
  try{
   prepared=await prepareStockPhoto(file);
  }catch(prepErr){
   if(file.size>8*1024*1024)throw prepErr;
   prepared={blob:file,ext:(file.type==='image/png'?'png':file.type==='image/webp'?'webp':'jpg'),contentType:file.type||'image/jpeg'};
  }
  const path=stockId+'/foto-'+slot+'.'+prepared.ext;
  const up=await sb.storage.from('stock-photos').upload(path,prepared.blob,{contentType:prepared.contentType,cacheControl:'31536000',upsert:true});
  if(up.error)throw up.error;
  const pub=sb.storage.from('stock-photos').getPublicUrl(path);
  const url=pub?.data?.publicUrl;
  if(!url)throw new Error('URL foto tidak berhasil dibuat.');
  const rpc=await sb.rpc('update_stock_photo',{p_stock_id:stockId,p_slot:Number(slot),p_photo_url:url});
  if(rpc.error)throw rpc.error;
  alert('✅ Foto '+slot+' berhasil diupload.');
  await renderInventory();
  openProductDetail(stockId);
 }catch(e){
  console.error('[HM] uploadStockPhoto',e);
  alert('Foto '+slot+' gagal diupload: '+(e?.message||e));
 }
}
async function deleteStockPhoto(stockId,slot){
 const stock=inventoryStock.find(x=>x.id===stockId);if(!canEditStockPhotos(stock))return alert('Foto hanya dapat diedit pemilik stockist atau tim yang berwenang.');
 if(!confirm('Hapus Foto '+slot+' dari unit ini?'))return;
 const paths=['jpg','jpeg','png','webp'].map(ext=>`${stockId}/foto-${slot}.${ext}`);
 const rm=await sb.storage.from('stock-photos').remove(paths);if(rm.error)return alert(rm.error.message);
 const rpc=await sb.rpc('update_stock_photo',{p_stock_id:stockId,p_slot:Number(slot),p_photo_url:null});if(rpc.error)return alert(rpc.error.message);
 await renderInventory();openProductDetail(stockId);
}
function stockPhotoGallery(s,editable=false){
 const urls=[s?.photo_1,s?.photo_2,s?.photo_3,s?.photo_4,s?.photo_5];
 return '<div style="margin-top:12px"><b>📷 Foto Unit</b><div style="display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:7px;margin-top:8px">'+urls.map((u,i)=>u?
 '<div><img src="'+esc(u)+'" alt="Foto '+(i+1)+'" style="width:100%;aspect-ratio:1;object-fit:cover;border-radius:9px;border:1px solid #ddd;cursor:pointer" onclick="window.open(\''+esc(u)+'\',\'_blank\')">'+(editable?'<button class="danger" style="width:100%;margin-top:4px;font-size:11px" onclick="deleteStockPhoto(\''+s.id+'\','+(i+1)+')">Hapus</button>':'')+'</div>':
 (editable?'<label style="display:flex;align-items:center;justify-content:center;aspect-ratio:1;border:1px dashed #bbb;border-radius:9px;font-size:11px;text-align:center;cursor:pointer">＋ Foto '+(i+1)+'<input type="file" accept="image/*" style="display:none" onchange="uploadStockPhoto(\''+s.id+'\','+(i+1)+',this.files[0])"></label>':'<div style="aspect-ratio:1;border:1px dashed #ddd;border-radius:9px;display:flex;align-items:center;justify-content:center;font-size:11px;color:#98a2b3">Foto '+(i+1)+'</div>')
 ).join('')+'</div></div>';
}
function openProductDetail(id){const s=inventoryStock.find(x=>x.id===id);if(!s)return;const c=s.category;let d='';if(c==='IPHONE_SECOND')d='<b>Grade:</b> '+esc(s.grade||'-')+'<br><b>Kondisi:</b> '+esc(s.condition||'-')+'<br><b>Battery Health:</b> '+(s.battery_health!=null?s.battery_health+'%':'-')+'<br><b>Kelengkapan:</b> '+esc(s.completeness||'-')+'<br><b>Minus:</b> '+esc(s.minus||'-')+'<br>';else if(c==='ANDROID_SECOND')d='<b>Warna:</b> '+esc(s.color||'-')+'<br><b>Kondisi:</b> '+esc(s.condition||'-')+'<br><b>Kelengkapan:</b> '+esc(s.completeness||'-')+'<br><b>Minus:</b> '+esc(s.minus||'-')+'<br>';else if(c==='ANDROID_NEW')d='<b>Warna:</b> '+esc(s.color||'-')+'<br>';d+='<b>IMEI:</b> '+esc(canViewFullImei()?(s.imei_1||'-'):maskImei(s.imei_1))+'<br><b>Harga Jual:</b> Rp'+inventoryNumber(s.asking_price).toLocaleString('id-ID');const html=`<div class="box"><h2 style="margin:0">${esc((()=>{let raw=String(s.product||'').trim(),suffix=/(?:\s+)(NEW|SECOND)$/i.exec(raw)?.[1]?.toUpperCase()||'';raw=raw.replace(/\s+(NEW|SECOND)$/i,'').trim();return [raw,s.variant,s.color,suffix].filter(Boolean).join(' — ')})())}</h2><div class="small">${invCategory(s.category)} • ${esc(s.status)}</div></div><div class="lead">${d}${stockPhotoGallery(s,false)}</div><div class="row"><button class="success" onclick="shareProduct(inventoryStock.find(x=>x.id===\'${id}\'))">📤 Kirim Info Customer</button>${canSubmitStockClosing()&&s.status==='READY'?'<button class="success" onclick="closeModal();openSellStock(\''+id+'\')">💰 Closing</button>':''}</div>`;$('mt').textContent='📱 Detail Produk';$('mb').innerHTML=html;$('modal').classList.remove('hidden')}
function canSubmitStockClosing(){
 // Walk-In untuk customer non-Lead Aktif dapat diajukan oleh CS maupun Sales.
 // Hak menyetujui transaksi tetap dibatasi pada Management/Admin melalui approval inbox.
 return !!profile?.is_management||hmInventoryHasAnyRole('CS','CUSTOMER SERVICE','SALES','FREELANCE INTERNAL');
}
async function openSellStock(stockId){
 const s=(inventoryStock||[]).find(x=>x.id===stockId);
 if(!s||s.status!=='READY')return alert('Stock tidak tersedia untuk Closing.');
 if(!canSubmitStockClosing())return alert('Closing Stock Siap Jual hanya dapat diajukan oleh Sales, Freelance Internal, atau Management.');
 if(typeof window.salesResult!=='function')return alert('Form Closing belum siap. Silakan refresh aplikasi.');
 const temp='STOCK-CLOSING-'+String(stockId).replace(/-/g,'').slice(0,12)+'-'+Date.now();
 window.hmStockClosingApprovalMode=true;
 window.hmStockClosingTempLeadId=temp;
 window.hmWalkinStockId=String(stockId);
 const tempLead={lead_id:temp,customer:'Walk-In',whatsapp:'',outlet:s.outlet,product:[s.product,s.variant,s.color].filter(Boolean).join(' — '),status_lead:'HANDLE',sales_claimed_by:profile?.name||'',sales_result:'POTENSIAL'};
 if(typeof window.hmAddStockClosingLead!=='function'){window.hmStockClosingApprovalMode=false;window.hmStockClosingTempLeadId=null;window.hmWalkinStockId=null;return alert('Modul Closing belum siap. Silakan refresh aplikasi.');}
 window.hmAddStockClosingLead(tempLead);
 try{
   await window.salesResult(temp);
   const sel=document.getElementById('ss');
   if(sel){sel.value=stockId;sel.dispatchEvent(new Event('change',{bubbles:true}));}
   const title=document.getElementById('mt'); if(title)title.textContent='💰 Closing Stock Siap Jual';
 }catch(e){
   window.hmStockClosingApprovalMode=false;window.hmStockClosingTempLeadId=null;window.hmWalkinStockId=null;
   if(typeof window.hmRemoveStockClosingLead==='function')window.hmRemoveStockClosingLead(temp);throw e;
 }
}

function invCategory(c){return ({IPHONE_NEW:'iPhone New',IPHONE_SECOND:'iPhone Second',ANDROID_NEW:'Android New',ANDROID_SECOND:'Android Second',STOCK_NEW_MAJESTY_CELL:'Stock New Pusat',STOCK_SECOND_MAJESTY_CELL:'Stock Second Pusat'})[c]||c}
function receiveProductCategory(p){
 const c=String(p?.category||'').trim().toUpperCase();
 const name=String(p?.product||'').trim().toUpperCase();
 if(c==='STOCK_NEW_MAJESTY_CELL'){
  if(/^IPHONE\b/.test(name))return 'IPHONE_NEW';
  if(/^ANDROID\b/.test(name)||/SAMSUNG|XIAOMI|OPPO|VIVO|REALME|HONOR|GOOGLE PIXEL/.test(name))return 'ANDROID_NEW';
 }
 if(c==='STOCK_SECOND_MAJESTY_CELL'){
  if(/^IPHONE\b/.test(name))return 'IPHONE_SECOND';
  if(/^ANDROID\b/.test(name)||/SAMSUNG|XIAOMI|OPPO|VIVO|REALME|HONOR|GOOGLE PIXEL/.test(name))return 'ANDROID_SECOND';
 }
 return c;
}
function masterProductLabel(p){let product=String(p.product||'').trim();const suffix=/(?:\s+)(NEW|SECOND)$/i.exec(product)?.[1]?.toUpperCase()||'';if(suffix)product=product.replace(/\s+(NEW|SECOND)$/i,'').trim();let grade=String(p.grade||'').trim();product=product.replace(/\s+\d{1,4}\s*GB\b/ig,'').replace(/\s+Grade\s*([A-Z][+-]?)\b/ig,(_,g)=>{if(!grade)grade=g.toUpperCase();return '';}).replace(/\s+/g,' ').trim();const variant=String(p.variant||'').replace(/\s*GB\b/ig,'').trim();return [product,variant,p.color,grade?( /^grade\s/i.test(grade)?grade:'Grade '+grade):'',suffix].filter(Boolean).join(' — ')}
function stockCard(s){
 const management=!!profile?.is_management,facilitator=inventoryCanFacilitator,contentCreator=!!inventoryCanContentCreator||hmInventoryHasRole('CONTENT CREATOR'),hasFreelanceInternal=hmInventoryHasRole('FREELANCE INTERNAL'),isOwnStockist=isOwnedStockistUnit(s),isJatimAreaTeam=Array.isArray(window.hmRoleAssignments)&&window.hmRoleAssignments.some(a=>a&&a.active!==false&&String(a.scope_type||'').trim().toUpperCase()==='AREA'&&String(a.scope_value||'').trim().toUpperCase()==='HELLO MAJESTY JATIM'),canViewCost=management||facilitator||isOwnStockist||hasFreelanceInternal||isJatimAreaTeam,ready=s.status==='READY',sales=hmInventoryActiveRoles().some(r=>r.includes('SALES')),c=s.category,isSecond=c==='IPHONE_SECOND'||c==='ANDROID_SECOND';
 const rawTitle=String(s.product||'').trim(),suffix=/(?:\s+)(NEW|SECOND)$/i.exec(rawTitle)?.[1]?.toUpperCase()||'';
 const cleanProduct=rawTitle.replace(/\s+(NEW|SECOND)$/i,'').trim();
 const title=[cleanProduct,s.variant,s.color,suffix].filter(Boolean).join(' — ');
 const photo=s.photo_1?'<img src="'+esc(s.photo_1)+'" alt="Foto unit" style="width:72px;height:72px;object-fit:cover;border-radius:10px;border:1px solid #ddd;cursor:pointer" onclick="window.open(\''+esc(s.photo_1)+'\',\'_blank\')">':'<div style="width:72px;height:72px;border-radius:10px;border:1px dashed #d0d5dd;display:flex;align-items:center;justify-content:center;font-size:11px;color:#98a2b3">No Foto</div>';
 let meta=[];
 if(s.grade)meta.push('<b>Grade '+esc(s.grade)+'</b>');
 if(isSecond&&s.condition)meta.push(esc(s.condition));
 if(c==='IPHONE_SECOND'&&s.battery_health!=null)meta.push('BH '+s.battery_health+'%');
 const imei=canViewFullImei()?(s.imei_1||'-'):maskImei(s.imei_1);
 let details='';
 if(isSecond){
   details='<div style="margin-top:8px;font-size:13px;line-height:1.55">'+
     '<div><b>Kelengkapan:</b> '+esc(s.completeness||'-')+'</div>'+
     '<div><b>Minus:</b> '+esc(s.minus||'-')+'</div>'+
   '</div>';
 }
 const salePrice='<div style="margin-top:9px"><div style="font-size:12px;font-weight:600;color:#667085">Harga Jual</div><div style="font-size:21px;line-height:1.2;font-weight:800">Rp'+inventoryNumber(s.asking_price).toLocaleString('id-ID')+'</div></div>';
 const cost=canViewCost?'<div class="small" style="margin-top:6px"><b>Harga Beli:</b> Rp'+inventoryNumber(s.cost).toLocaleString('id-ID')+'</div>':'';
 return '<div class="lead" style="padding:14px;margin-bottom:10px">'+
   '<div class="row" style="justify-content:space-between;align-items:flex-start;gap:10px"><div style="display:flex;gap:10px;min-width:0"><div>'+photo+'</div><div><b style="font-size:18px;line-height:1.3">'+esc(title)+'</b></div></div><span class="badge">'+esc(s.status||'-')+'</span></div>'+
   '<div class="small" style="margin-top:8px">📍 Outlet: <b>'+esc(s.outlet||'-')+'</b>'+(s.status==='SOLD'?' • Terjual '+new Date(s.sold_at).toLocaleDateString('id-ID'):'')+'</div>'+
   '<div class="small" style="margin-top:6px;line-height:1.45">'+meta.join(' • ')+'</div>'+
   '<div class="small" style="margin-top:5px">IMEI: '+esc(imei)+'</div>'+
   cost+details+salePrice+
   '<div class="row" style="margin-top:10px"><button class="secondary" onclick="openProductDetail(\''+s.id+'\')">👁️ Detail</button><button class="secondary" onclick="openStockHistory(\''+s.id+'\')">🧾 Histori</button><button class="secondary" onclick="openStockAI(\''+s.id+'\')">🤖 Tanya AI</button>'+
   (ready&&(sales||hmInventoryHasAnyRole('CS','CUSTOMER SERVICE')||hasFreelanceInternal||management)?'<button class="success" onclick="openSellStock(\''+s.id+'\')">🚶 WALK-IN CLOSING</button>':'')+(ready&&(sales||hasFreelanceInternal||management)?'<button class="secondary" onclick="openStockLeadChat(\''+s.id+'\')">💬 Kirim ke Lead Chat</button>':'')+((ready&&facilitator&&['STOCKIST','MAJESTY_CELL'].includes(String(s.source_type||'').trim().toUpperCase())&&String(s.partner_name||'').trim().toUpperCase()==='MAJESTY CELL'&&String(s.outlet||'').trim().toUpperCase()==='MAJESTY REFILL PHONE')?'<button class="danger" onclick="openConsignmentReturn(\''+s.id+'\')">↩️ Ajukan Retur Konsinyasi</button>':'')+((ready&&(facilitator||hmInventoryHasRole('DIVISI'))&&String(s.source_type||'').toUpperCase()!=='STOCKIST')?'<button class="danger" onclick="openSupplierReturn(\''+s.id+'\')">↩️ Retur Supplier</button>':'')+
   (management||facilitator||isOwnStockist?'<button class="secondary" onclick="openEditStock(\''+s.id+'\')">Edit</button>':'')+(ready&&String(s.source_type||'').toUpperCase()==='STOCKIST'&&(isOwnStockist||management||facilitator)?'<button class="danger" onclick="openStockOut(\''+s.id+'\')">📤 Stock Keluar</button>':'')+(management||contentCreator||isOwnStockist?'<button class="secondary" onclick="openEditStockPhotos(\''+s.id+'\')">📷 Edit Foto Unit</button>':'')+
   '</div></div>';
}
function openStockOut(id){
 const s=inventoryStock.find(x=>String(x.id)===String(id));
 if(!s||s.status!=='READY')return alert('Hanya stok READY yang dapat dikeluarkan.');
 const isFacilitator=hmInventoryHasRole('FASILITATOR')||inventoryCanFacilitator;
 const ownStockist=isOwnedStockistUnit(s);
 const canManage=!!profile?.is_management;
 if(!(canManage||isFacilitator||ownStockist))return alert('Akses Stock Keluar tidak tersedia untuk akun ini.');
 if(String(s.source_type||'').toUpperCase()!=='STOCKIST'&&!canManage)return alert('Stock Keluar hanya berlaku untuk stok milik stockist.');
 const label=[s.product,s.variant,s.color,s.grade?'Grade '+s.grade:''].filter(Boolean).join(' — ');
 $('mt').textContent='📤 Stock Keluar';
 $('mb').innerHTML='<div class="notice"><b>Barang:</b> '+esc(label)+'<br><b>Pemilik stok:</b> '+esc(s.partner_name||'-')+'<br><b>Outlet:</b> '+esc(s.outlet||'-')+'<br><b>Status:</b> READY</div>'+
 '<label>Alasan Stock Keluar</label><select id="stockOutReason"><option value="">Pilih alasan</option><option value="DAMAGED">Rusak</option><option value="SOLD_OUTSIDE_HELLO">Terjual di luar Hello Majesty</option></select>'+
 '<label>Catatan (opsional)</label><textarea id="stockOutNote" rows="2" placeholder="Tambahkan keterangan kondisi atau transaksi bila perlu"></textarea>'+
 '<button class="danger" onclick="confirmStockOut(\''+String(id)+'\')">📤 Konfirmasi Stock Keluar</button>';
 $('modal').classList.remove('hidden');
}
async function cleanupTerminalStockPhotos(stockId){
 if(!stockId)return {ok:false,skipped:true};
 try{
  const result=await sb.functions.invoke('cleanup-stock-photos',{body:{stock_unit_id:stockId}});
  if(result.error)throw result.error;
  if(result.data?.ok)console.info('[HM] Foto stock terminal dibersihkan:',result.data);
  else if(result.data?.skipped)console.info('[HM] Foto dipertahankan:',result.data.reason);
  return result.data||{ok:false};
 }catch(error){
  console.warn('[HM] Pembersihan foto stock gagal; status transaksi tetap tersimpan:',error);
  return {ok:false,error};
 }
}
async function confirmStockOut(id){
 const reason=String($('stockOutReason')?.value||'').trim();
 const note=String($('stockOutNote')?.value||'').trim();
 if(!reason)return alert('Pilih alasan Stock Keluar terlebih dahulu.');
 if(!confirm('Konfirmasi Stock Keluar? Status unit akan berubah dari READY menjadi OUT, bukan SOLD.'))return;
 const r=await sb.rpc('mark_partner_stock_out',{p_stock_id:id,p_reason:reason,p_note:note||null});
 if(r.error)return alert('Gagal Stock Keluar: '+r.error.message);
 await cleanupTerminalStockPhotos(id);
 alert('Stock Keluar berhasil dicatat. Status unit sekarang OUT.');
 $('modal').classList.add('hidden');
 await loadInventoryData();
 renderInventoryBody();
}
async function openConsignmentReturn(id){
 const s=inventoryStock.find(x=>String(x.id)===String(id));
 if(!s)return alert('Stock tidak ditemukan.');
 if(s.status!=='READY')return alert('Hanya stok READY yang dapat diajukan retur.');
 if(!(hmInventoryHasRole('FASILITATOR')||inventoryCanFacilitator))return alert('Pengajuan retur konsinyasi hanya untuk Fasilitator.');
 if(!['STOCKIST','MAJESTY_CELL'].includes(String(s.source_type||'').trim().toUpperCase())||String(s.partner_name||'').trim().toUpperCase()!=='MAJESTY CELL'||String(s.outlet||'').trim().toUpperCase()!=='MAJESTY REFILL PHONE')return alert('Unit ini bukan stok konsinyasi Majesty Cell di Majesty Refill Phone.');
 const label=[s.product,s.variant,s.color,s.grade?'Grade '+s.grade:''].filter(Boolean).join(' — ');
 $('mt').textContent='↩️ Ajukan Retur Konsinyasi';
 $('mb').innerHTML='<div class="notice"><b>Barang:</b> '+esc(label)+'<br><b>Pemilik:</b> Majesty Cell<br><b>Dari outlet:</b> Majesty Refill Phone<br><b>IMEI:</b> '+esc(canViewFullImei()?(s.imei_1||'-'):maskImei(s.imei_1))+'</div>'+
 '<label>Alasan Retur</label><textarea id="consignmentRetReason" rows="3" placeholder="Contoh: pengembalian stok ke Majesty Cell"></textarea>'+
 '<div class="small">Pengajuan akan menunggu persetujuan akun Mitra Majesty Cell. Stok tidak dapat dijual selama menunggu persetujuan.</div>'+
 '<button class="danger" onclick="confirmConsignmentReturn(\''+String(id)+'\')">↩️ Konfirmasi Pengajuan Retur</button>';
 $('modal').classList.remove('hidden');
}
async function confirmConsignmentReturn(id){
 const reason=String($('consignmentRetReason')?.value||'').trim();
 if(!reason)return alert('Alasan retur wajib diisi.');
 if(!confirm('Ajukan pengembalian unit ini ke Majesty Cell? Unit akan masuk status menunggu persetujuan.'))return;
 const r=await sb.rpc('hm_request_consignment_return',{p_stock_unit_id:id,p_reason:reason});
 if(r.error)return alert('Pengajuan retur konsinyasi gagal: '+r.error.message);
 const info=await sb.from('stock_units').select('product_id,color,imei_1,outlet').eq('id',id).maybeSingle();
 const st=info.data||{};
 let product='Unit stok';
 if(st.product_id){const p=await sb.from('product_master').select('product,variant').eq('id',st.product_id).maybeSingle();if(!p.error&&p.data)product=[p.data.product,p.data.variant,st.color].filter(Boolean).join(' — ');}
 const msg=['🔔 *PERMINTAAN PERSETUJUAN RETUR KONSINYASI*','', 'No. Pengajuan: '+(r.data?.return_no||'-'),'Barang: '+product,'IMEI: '+(st.imei_1||'-'),'Dari: Majesty Refill Phone','Tujuan: Majesty Cell','Alasan: '+reason,'','Mohon buka aplikasi Hello Majesty → menu *Persetujuan Barang Masuk* untuk meninjau dan memilih SETUJUI atau TOLAK.','Persetujuan dapat dilakukan oleh Mitra Majesty Cell atau Management.','','— *HELLO MAJESTY*','_Built on Trust._'].join(String.fromCharCode(10));
 closeModal();
 await loadInventoryData();
 renderInventoryBody();
 const wa='https://wa.me/?text='+encodeURIComponent(msg);
 const opened=window.open(wa,'_blank');
 if(!opened){window.hmConsignmentWaMessage=msg;alert('Pengajuan berhasil disimpan. WhatsApp akan dibuka agar kita memilih kontak atau grup tujuan.');window.location.href=wa;}
 else alert('✅ Pengajuan tersimpan. WhatsApp terbuka; pilih kontak Mitra Majesty Cell atau grup Management lalu kirim pesan.');
}
async function openSupplierReturn(id){
 const s=inventoryStock.find(x=>x.id===id);
 if(!s)return alert('Stock tidak ditemukan.');
 if(s.status!=='READY')return alert('Hanya stock READY yang dapat diretur.');
 if(!(hmInventoryHasAnyRole('FASILITATOR','DIVISI')||inventoryCanFacilitator))return alert('Hanya Fasilitator atau Divisi yang dapat melakukan retur supplier.');
 const label=[s.product,s.variant,s.color].filter(Boolean).join(' — ');
 $('mt').textContent='↩️ Retur Supplier';
 $('mb').innerHTML='<div class="notice"><b>Barang:</b> '+esc(label)+'<br><b>Outlet:</b> '+esc(s.outlet||'-')+'<br><b>IMEI:</b> '+esc(canViewFullImei()?(s.imei_1||'-'):maskImei(s.imei_1))+'</div>'+
 '<label>Alasan Retur</label><textarea id="retReason" rows="3" placeholder="Contoh: Unit bermasalah / salah kirim / tidak sesuai kondisi"></textarea>'+
 '<label>Penyelesaian dengan Supplier</label><select id="retSettlement"><option value="CREDIT_SUPPLIER">Potong Hutang Supplier</option><option value="REFUND_CASH">Uang Dikembalikan Supplier</option><option value="EXCHANGE">Tukar Barang</option><option value="PENDING">Menunggu Penyelesaian</option></select>'+
 '<label>Catatan (opsional)</label><textarea id="retNotes" rows="2"></textarea>'+
 '<button class="danger" onclick="confirmSupplierReturn(\''+String(id).replace(/'/g,"\\'")+'\')">↩️ Konfirmasi Retur</button>';
 $('modal').classList.remove('hidden');
}
async function confirmSupplierReturn(id){
 const reason=String($('retReason')?.value||'').trim();
 if(!reason)return alert('Alasan retur wajib diisi.');
 const settlement=$('retSettlement')?.value||'CREDIT_SUPPLIER';
 const notes=String($('retNotes')?.value||'').trim()||null;
 if(!confirm('Yakin barang ini dikembalikan ke supplier? Stock akan berubah menjadi RETURN dan tidak dapat dijual lagi.'))return;
 const r=await sb.rpc('return_stock_to_supplier',{p_stock_id:id,p_reason:reason,p_settlement_type:settlement,p_actor_user_id:profile?.user_id||null,p_return_value:null,p_notes:notes});
 if(r.error)return alert('Retur gagal: '+r.error.message);
 alert('✅ Retur supplier berhasil dicatat.');
 closeModal();
 await renderInventory();
}
function openStockAI(id){
 const s=inventoryStock.find(x=>x.id===id);if(!s)return;
 $('mt').textContent='🤖 Tanya AI — '+[s.product,s.variant,s.color].filter(Boolean).join(' — ');
 $('mb').innerHTML='<div class="notice"><b>Produk:</b> '+esc([s.product,s.variant,s.color].filter(Boolean).join(' — '))+'<br><b>Status:</b> '+esc(s.status||'-')+'<br><b>Harga Jual:</b> '+fmtRp(s.asking_price)+'</div><label>Pertanyaan</label><textarea id="stockAIQuestion" rows="4" placeholder="Contoh: Bagaimana cara menawarkan produk ini ke customer?"></textarea><div class="small" style="margin-top:6px">AI menggunakan Master Prompt Hello Majesty dan konteks produk ini. Harga beli/modal tidak dikirim untuk role yang tidak berwenang.</div><button id="stockAIAskBtn" class="success" style="margin-top:10px" onclick="askStockAI(' + JSON.stringify(s.id) + ')">🤖 Tanya AI</button><div id="stockAIAnswer" class="box hidden" style="white-space:pre-wrap;margin-top:12px"></div>';
 $('modal').classList.remove('hidden');setTimeout(()=>$('stockAIQuestion')?.focus(),50);
}
async function askStockAI(id){
 const q=String($('stockAIQuestion')?.value||'').trim();if(!q)return alert('Pertanyaan wajib diisi.');
 const s=inventoryStock.find(x=>x.id===id);if(!s)return;
 const btn=$('stockAIAskBtn'),out=$('stockAIAnswer');if(btn)btn.disabled=true;if(out){out.classList.remove('hidden');out.textContent='AI sedang menganalisis produk...';}
 const canViewCost=!!profile?.is_management||!!inventoryCanFacilitator;
 const stock={id:s.id,category:s.category,product:s.product,variant:s.variant,color:s.color,grade:s.grade,battery_health:s.battery_health,condition:s.condition,completeness:s.completeness,minus:s.minus,status:s.status,asking_price:s.asking_price,outlet:s.outlet};
 if(canViewCost){stock.cost=s.cost;stock.imei_1=s.imei_1;stock.imei_2=s.imei_2;}
 try{
  const x=await sb.functions.invoke('hello-majesty-ai',{body:{question:q,profile:{name:profile?.name||'',role:hmInventoryActiveRoles().join(' + '),outlet:profile?.outlet||'',is_management:!!profile?.is_management},stock}});
  if(x.error)throw x.error;
  if(out)out.textContent=x.data?.answer||'AI tidak memberikan jawaban.';
 }catch(e){if(out)out.textContent='AI belum dapat digunakan. Pastikan layanan AI sudah dikonfigurasi oleh Management.\n\n'+(e?.message||e)}
 finally{if(btn)btn.disabled=false}
}
function canMarkStockSold(){ const roles=hmInventoryActiveRoles(); return !!profile?.is_management || !!inventoryCanFacilitator || roles.includes('SALES') || roles.includes('CS') || roles.includes('CUSTOMER SERVICE'); }
async function cleanupSoldStockPhotos(stockId){
 const paths=[];
 ['jpg','jpeg','png','webp'].forEach(ext=>{
  for(let slot=1;slot<=5;slot++)paths.push(stockId+'/foto-'+slot+'.'+ext);
 });
 const rm=await sb.storage.from('stock-photos').remove(paths);
 if(rm.error)throw rm.error;
 const db=await sb.from('stock_units').update({
  photo_1:null,photo_2:null,photo_3:null,photo_4:null,photo_5:null,
  updated_at:new Date().toISOString()
 }).eq('id',stockId);
 if(db.error)throw db.error;
 return true;
}
async function markStockSold(id){
 // SOLD tidak boleh melewati Form Hasil Sales/Closing dan persetujuan.
 if(typeof openSellStock==='function') return openSellStock(id);
 return alert('Form Closing belum siap. Silakan refresh aplikasi.');
}
function hmCanManageProductMaster(){const roles=hmInventoryActiveRoles();return !!profile?.is_management||roles.some(r=>['DIVISI','DEVELOPER','DEVELOPER APLIKASI'].includes(r));}
function hmCanCreateProductMaster(){return !!profile?.is_management||hmInventoryActiveRoles().includes('DIVISI');}
function hmApplyProductMasterAccess(){const allowed=hmCanManageProductMaster();document.querySelectorAll('button,a,[role="button"]').forEach(el=>{const label=String(el.innerText||el.textContent||'').trim().toLowerCase();const action=String(el.getAttribute('onclick')||'').toLowerCase();if(label.includes('master produk')||action.includes('openproductmaster')){el.style.display=allowed?'':'none';el.hidden=!allowed;}});}
function openProductMaster(){
 if(!hmCanManageProductMaster())return alert('Master Produk hanya dapat diakses dan dikelola oleh Divisi.');
 const canOpen=true;
 const management=true;
 $('mt').textContent='⚙️ Master Produk';
 $('mb').innerHTML='<button class="success" onclick="openAddProduct()">＋ Tambah Produk</button><div style="margin-top:10px">'+inventoryProducts.map(p=>'<div class="lead"><div class="row" style="justify-content:space-between;align-items:flex-start"><div><b>'+esc(masterProductLabel(p))+'</b><div class="small">'+invCategory(p.category)+'</div></div><div class="row"><button class="secondary" onclick="openEditProduct(\''+p.id+'\')">✏️ Edit</button>'+(management?'<button class="danger" onclick="deactivateProduct(\''+p.id+'\')">Hapus</button>':'')+'</div></div></div>').join('')+'</div>';
 $('modal').classList.remove('hidden');
}
function isSecondMasterCategory(cat){return cat==='IPHONE_SECOND'}
function openEditProduct(id){
 if(!hmCanManageProductMaster())return alert('Master Produk hanya dapat dikelola oleh Divisi.');
 const p=inventoryProducts.find(x=>x.id===id);if(!p)return;
 $('mt').textContent='✏️ Edit Master Produk';
 $('mb').innerHTML='<label>Kategori</label><select id="epmcat" required onchange="toggleEditProductFields()"><option value="IPHONE_NEW">iPhone New</option><option value="IPHONE_SECOND">iPhone Second</option><option value="ANDROID_NEW">Android New</option><option value="ANDROID_SECOND">Android Second</option></select><label>Produk</label><input id="epmprod" required value="'+esc(String(p.product||'').replace(/\s+(NEW|SECOND)$/i,''))+'"><div id="epmcolorBox"><label>Warna</label><input id="epmcolor" value="'+esc(p.color||'')+'" placeholder="Contoh: Black, Purple, Midnight"></div><label>Varian / Storage</label><input id="epmvar" required value="'+esc(p.variant||'')+'" placeholder="Contoh: 128GB, 256GB"><div id="epmgradeBox"><label>Grade</label><select id="epmgrade"><option value="">Pilih Grade</option><option value="A">Grade A</option><option value="B">Grade B</option><option value="C">Grade C</option></select></div><button class="success" onclick="saveEditProduct(\''+id+'\')">Simpan Perubahan</button>';
 $('epmcat').value=p.category||'ANDROID_NEW';$('epmgrade').value=p.grade||'';toggleEditProductFields();$('modal').classList.remove('hidden');
}
function toggleEditProductFields(){
 const cat=$('epmcat')?.value||'',color=$('epmcolor'),grade=$('epmgrade');
 // Warna hanya digunakan untuk produk iPhone; Android cukup nama dan storage.
 const showColor=cat.startsWith('IPHONE_');
 const showGrade=isSecondMasterCategory(cat);
 $('epmcolorBox')?.classList.toggle('hidden',!showColor);$('epmgradeBox')?.classList.toggle('hidden',!showGrade);
 if(color)color.required=showColor;if(grade)grade.required=showGrade;
}
async function saveEditProduct(id){
 if(!hmCanManageProductMaster())return alert('Master Produk hanya dapat dikelola oleh Divisi.');
 const cat=$('epmcat').value,rawProduct=$('epmprod').value.trim(),product=rawProduct.replace(/\s+(NEW|SECOND)$/i,'')+(cat.includes('SECOND')?' SECOND':(cat.includes('NEW')?' NEW':'')),variant=$('epmvar').value.trim();
 const showColor=cat.startsWith('IPHONE_'),color=showColor?String($('epmcolor')?.value||'').trim():null,showGrade=isSecondMasterCategory(cat),grade=showGrade?String($('epmgrade')?.value||'').trim():null;
 if(!cat||!rawProduct||(showColor&&!color)||!variant)return alert('Kategori, Produk, '+(showColor?'Warna, ':'')+'dan Varian / Storage wajib diisi.');
 if(showGrade&&!grade)return alert('Grade wajib dipilih untuk kategori Second.');
 const x=await sb.from('product_master').update({category:cat,product,variant,color,grade,updated_at:new Date().toISOString()}).eq('id',id);
 if(x.error)return alert(x.error.message);closeModal();await renderInventory();
}
async function deactivateProduct(id){
 if(!profile?.is_management)return alert('Akses Management diperlukan.');
 const p=inventoryProducts.find(x=>x.id===id);if(!p)return;
 const chk=await sb.from('stock_units').select('id',{count:'exact',head:true}).eq('product_id',id);
 if(chk.error)return alert('Gagal mengecek stock: '+chk.error.message);
 if((chk.count||0)>0){
  return alert('Master Produk tidak bisa dihapus karena masih digunakan oleh '+chk.count+' stock unit. Selesaikan/pindahkan stock terlebih dahulu.');
 }
 if(!confirm('Hapus Master Produk "'+(p.product||'')+' '+(p.variant||'')+'"? Produk akan dinonaktifkan dan tidak dihapus dari histori.'))return;
 const x=await sb.from('product_master').update({active:false,updated_at:new Date().toISOString()}).eq('id',id);
 if(x.error)return alert(x.error.message);closeModal();await renderInventory();
}
function openAddProduct(){if(!hmCanCreateProductMaster())return alert('Hanya Divisi yang boleh membuat Master Produk.');$('mt').textContent='＋ Master Produk';$('mb').innerHTML='<label>Kategori</label><select id="pmcat" required onchange="toggleProductFields()"><option value="IPHONE_NEW">iPhone New</option><option value="IPHONE_SECOND">iPhone Second</option><option value="ANDROID_NEW">Android New</option><option value="ANDROID_SECOND">Android Second</option></select><label>Produk</label><input id="pmprod" required placeholder="Contoh: iPhone 17 Pro Max"><div id="pmcolorBox"><label>Warna</label><input id="pmcolor" placeholder="Contoh: Black, Natural Titanium, Lavender"></div><label>Varian / Storage</label><input id="pmvar" required placeholder="Contoh: 128GB, 256GB"><div id="pmgradeBox"><label>Grade</label><select id="pmgrade"><option value="">Pilih Grade</option><option value="A">Grade A</option><option value="B">Grade B</option><option value="C">Grade C</option></select></div><button class="success" onclick="saveProduct()">Simpan Produk</button>';$('modal').classList.remove('hidden');toggleProductFields()}
function toggleProductFields(){const cat=$('pmcat')?.value||'',color=$('pmcolor'),grade=$('pmgrade');const showColor=cat.startsWith('IPHONE_'),showGrade=isSecondMasterCategory(cat);$('pmcolorBox')?.classList.toggle('hidden',!showColor);$('pmgradeBox')?.classList.toggle('hidden',!showGrade);if(color)color.required=showColor;if(grade)grade.required=showGrade}
async function saveProduct(){if(!hmCanCreateProductMaster())return alert('Hanya Divisi yang boleh membuat Master Produk.');const cat=$('pmcat').value,rawProduct=$('pmprod').value.trim(),product=rawProduct.replace(/\s+(NEW|SECOND)$/i,'')+(cat.includes('SECOND')?' SECOND':(cat.includes('NEW')?' NEW':'')),variant=$('pmvar').value.trim(),showColor=cat.startsWith('IPHONE_'),color=showColor?String($('pmcolor')?.value||'').trim():null,showGrade=isSecondMasterCategory(cat),grade=showGrade?String($('pmgrade')?.value||'').trim():null;if(!cat||!rawProduct||(showColor&&!color)||!variant)return alert('Kategori, Produk, '+(showColor?'Warna, ':'')+'dan Varian / Storage wajib diisi.');if(showGrade&&!grade)return alert('Grade wajib dipilih untuk kategori Second.');const x=await sb.from('product_master').insert({category:cat,product,variant,color,grade});if(x.error)return alert(x.error.message);closeModal();await renderInventory();openProductMaster()}
function filterReceiveCategory(){
 const cat=$('stcategory')?.value||'',sel=$('stprod'),search=$('stprodsearch');
 if(!sel)return;
 sel.disabled=!cat;
 if(search)search.disabled=!cat;
 sel.value='';
 // Rebuild options instead of hiding <option>: native Android Chrome can leave
 // hidden options unselectable/visually unavailable.
 filterReceiveProducts();
}
function normalizeSearch(q){return String(q||'').toLowerCase().trim().replace(/\bip\s*(?=\d)/g,'iphone ').replace(/\biph\s*(?=\d)/g,'iphone ').replace(/\bpm\b/g,'pro max').replace(/\s+/g,' ')}
function searchHaystack(value,q){
 const hay=normalizeSearch(value),needle=normalizeSearch(q);if(!needle)return true;
 if(hay.includes(needle)||hay.replace(/\s+/g,'').includes(needle.replace(/\s+/g,'')))return true;
 // Pencarian per-kata: urutan bebas dan boleh hanya mengetik sebagian nama/varian/warna.
 const hayTokens=hay.split(/[^a-z0-9]+/).filter(Boolean);
 const queryTokens=needle.split(/[^a-z0-9]+/).filter(Boolean);
 return queryTokens.every(token=>hayTokens.some(word=>word.startsWith(token)||(token.length>=3&&word.includes(token))));
}
async function filterReceiveProducts(){
 const q=($('stprodsearch')?.value||'').trim();
 const sel=$('stprod'),cat=String($('stcategory')?.value||'').trim().toUpperCase();
 if(!sel)return;
 const current=sel.value;
 const categoryMatches=p=>{
  const pc=receiveProductCategory(p);
  if(pc===cat)return true;
  const name=String(p?.product||'').trim().toUpperCase();
  if(cat==='IPHONE_NEW')return /^IPHONE\\b/.test(name)&&/\\bNEW\\b/.test(name);
  if(cat==='IPHONE_SECOND')return /^IPHONE\\b/.test(name)&&/\\bSECOND\\b/.test(name);
  if(cat==='ANDROID_NEW')return /^(ANDROID|SAMSUNG|XIAOMI|OPPO|VIVO|REALME|HONOR|GOOGLE PIXEL|INFINIX|TECNO|ITEL)\\b/.test(name)&&/\\bNEW\\b/.test(name);
  if(cat==='ANDROID_SECOND')return /^(ANDROID|SAMSUNG|XIAOMI|OPPO|VIVO|REALME|HONOR|GOOGLE PIXEL|INFINIX|TECNO|ITEL)\\b/.test(name)&&/\\bSECOND\\b/.test(name);
  return false;
 };
 let matches=inventoryProducts.filter(p=>categoryMatches(p));
 // If the in-memory catalogue is empty or category labels differ, fetch active master
 // products directly and normalize them before rebuilding the native Android select.
 if(cat&&matches.length===0){
  const fetchedRows=[];
  try{
   const pageSize=500;
   for(let offset=0; ; offset+=pageSize){
    const page=await sb.from('product_master').select('*').eq('active',true).order('category').order('product').order('variant').order('color').order('grade').range(offset,offset+pageSize-1);
    if(page.error)throw page.error;
    const batch=page.data||[];fetchedRows.push(...batch);
    if(batch.length<pageSize)break;
   }
   const byId=new Map(inventoryProducts.map(p=>[p.id,p]));
   fetchedRows.forEach(p=>byId.set(p.id,p));
   inventoryProducts=Array.from(byId.values());
   matches=inventoryProducts.filter(p=>categoryMatches(p));
  }catch(error){
   console.error('[HM] Product list fallback failed:',error);
   sel.innerHTML='<option value="">Produk gagal dimuat — coba tutup dan buka lagi</option>';
   return;
  }
 }
 matches=matches.filter(p=>{
  const hay=[p.product,p.variant,p.color,p.category,invCategory(p.category)].join(' ');
  return !q||searchHaystack(hay,q);
 });
 sel.innerHTML='<option value="">'+(matches.length?'Pilih produk...':'Tidak ada produk aktif pada kategori ini')+'</option>'+
   matches.map(p=>'<option value="'+esc(p.id)+'">'+esc(masterProductLabel(p))+'</option>').join('');
 sel.disabled=!cat;
 if(current&&matches.some(p=>p.id===current))sel.value=current;
 else if(q&&matches.length===1)sel.value=matches[0].id;
 if(sel.value)sel.dispatchEvent(new Event('change',{bubbles:true}));
 else toggleReceiveFields();
}
window.openReceiveStock=async function openReceiveStock(){
 window.hmReceiveSelectedCheckers=[];
 // Periksa scope Admin outlet langsung dari penugasan kanonis sebelum menolak akses.
 if(profile?.user_id){
  const preflight=await sb.from('team_role_assignments').select('role,scope_type,scope_value').eq('user_id',profile.user_id).eq('active',true).eq('scope_type','OUTLET');
  if(preflight.error){console.error('[HM] Verifikasi Admin outlet gagal:',preflight.error);alert('Hak akses belum dapat diverifikasi. Silakan coba lagi.');return;}
  const activeOutletAdminScopes=(preflight.data||[])
   .filter(x=>String(x.role||'').trim().toUpperCase().replace(/[_-]+/g,' ').startsWith('ADMIN ')&&String(x.scope_value||'').trim())
   .map(x=>String(x.scope_value).trim());
  window.hmIsOutletAdmin=activeOutletAdminScopes.length>0;
  window.hmIsPlazaOutletAdmin=activeOutletAdminScopes.some(x=>String(x).toUpperCase()==='MAJESTY PLAZA IPHONE');
 }
 if(!canReceiveStock()){alert('Akun ini belum memiliki hak pengajuan Barang Masuk.');return;}
 $('mt').textContent='📦 Barang Masuk';$('mb').innerHTML='<div class="box" style="text-align:center;padding:24px"><b>⏳ Menyiapkan formulir Barang Masuk…</b><div class="small" style="margin-top:8px">Sedang memuat daftar tim dan hak akses.</div></div>';$('modal').classList.remove('hidden');
 try{
 // Selalu ambil katalog master terbaru saat form dibuka agar produk yang baru dibuat/diaktifkan langsung tersedia.
 // Ambil seluruh master aktif bertahap; satu request Supabase dapat terpotong batas maksimum baris.
 const freshProductRows=[];
 const receivePageSize=500;
 for(let offset=0; ; offset+=receivePageSize){
  const freshPage=await sb.from('product_master').select('*').eq('active',true).order('category').order('product').order('variant').order('color').order('grade').range(offset,offset+receivePageSize-1);
  if(freshPage.error)throw freshPage.error;
  const batch=freshPage.data||[];freshProductRows.push(...batch);
  if(batch.length<receivePageSize)break;
 }
 inventoryProducts=freshProductRows;
 const supplierResult=await sb.from('suppliers').select('id,name,accurate_vendor_no,active').eq('active',true).order('name');
 // Daftar pemasok hanya informasi opsional; gangguan integrasi Accurate tidak boleh menutup form Barang Masuk.
 if(supplierResult.error)console.warn('[HM] Daftar pemasok opsional gagal dimuat:',supplierResult.error);
 const receiveSupplierRows=supplierResult.data||[];
 const supplierOptions='<option value="">Pemasok (opsional)</option>'+receiveSupplierRows.map(v=>'<option value="'+esc(v.id)+'" data-vendor-no="'+esc(v.accurate_vendor_no||'')+'">'+esc(v.name)+'</option>').join('');
 const managementSupplierField='<div id="hmManagementSupplierField"><label>Supplier / Dealer</label><select id="hmReceiveSupplier"><option value="">Pilih Supplier / Dealer (opsional)</option>'+receiveSupplierRows.map(v=>'<option value="'+esc(v.id)+'" data-vendor-no="'+esc(v.accurate_vendor_no||'')+'">'+esc(v.name)+'</option>').join('')+'</select><div class="small">Pilih nama pemasok untuk pencatatan stok Management.</div></div>';
 const receiveProfileOutlet=String(profile?.outlet||'').trim();
 const roleAssignmentResult=profile?.user_id
  ?await sb.from('team_role_assignments').select('role,scope_type,scope_value').eq('user_id',profile.user_id).eq('active',true).eq('scope_type','OUTLET')
  :{data:[],error:null};
 if(roleAssignmentResult.error)throw roleAssignmentResult.error;
 const outletAdminScopes=(roleAssignmentResult.data||[])
  .filter(x=>String(x.role||'').trim().toUpperCase().replace(/[_-]+/g,' ').startsWith('ADMIN ')&&String(x.scope_value||'').trim())
  .map(x=>String(x.scope_value).trim());
 const isOutletAdmin=outletAdminScopes.length>0;
 window.hmIsOutletAdmin=isOutletAdmin;
 window.hmIsPlazaOutletAdmin=outletAdminScopes.some(x=>x.toUpperCase()==='MAJESTY PLAZA IPHONE');
 // Admin outlet mengikuti scope_value jabatan, bukan profile.outlet/area.
 const scopedReceiveOutlet=outletAdminScopes[0]||receiveProfileOutlet||null;
  const isJatimStockistAdmin=['MAJESTY CELL','MAJESTY GADGET','MAJESTY STORE'].includes(String(scopedReceiveOutlet||'').trim().toUpperCase());
  const receiveTeamOutlet=profile?.is_management?null:(isJatimStockistAdmin?'Hello Majesty Jatim':scopedReceiveOutlet);
 const isStockist=hmInventoryActiveRoles().includes('MITRA STOCKIST');
 const teamOptionsResult=isStockist?{data:[],error:null}:await sb.rpc('get_inventory_receive_team_options',{p_outlet:receiveTeamOutlet});
 if(teamOptionsResult.error)throw teamOptionsResult.error;
 const teams={data:teamOptionsResult.data||[]};
 const receiveCategories=[['IPHONE_NEW','iPhone New'],['IPHONE_SECOND','iPhone Second'],['ANDROID_NEW','Android New'],['ANDROID_SECOND','Android Second']];
 const products='<option value="">Pilih produk setelah memilih kategori</option>'+inventoryProducts.map(p=>'<option value="'+p.id+'" data-category="'+esc(p.category||'')+'">'+esc(masterProductLabel(p))+'</option>').join('');
 const selected=inventoryProducts.find(p=>p.id===$('stprod')?.value);
 const selectedCategory=receiveProductCategory(selected);
 const isIphoneNew=selectedCategory==='IPHONE_NEW',isIphoneSecond=selectedCategory==='IPHONE_SECOND',isAndroidNew=selectedCategory==='ANDROID_NEW';
 const teamRows=teams.data||[]; const activeProfiles=teamRows; const mgmtIds=new Set(); const allowed=teamRows.filter(x=>x.can_hunter===true).map(x=>({name:x.name,outlet:x.outlet,can_hunter:true,active:true})); const normName=v=>String(v||'').trim().toLocaleLowerCase('id'); const directoryByName=new Map(teamRows.filter(t=>t.user_id&&t.name).map(t=>[normName(t.name),t])); const hunterById=new Map(); for(const t of [...activeProfiles,...teamRows]){const uid=String(t.user_id||'').trim(),name=String(t.name||t.full_name||t.display_name||'').trim(); if(!uid||!name||mgmtIds.has(uid)||t.is_management===true||String(t.is_management).toLowerCase()==='true')continue; const permitted=allowed.some(x=>normName(x.name)===normName(name)); if(!permitted)continue; const dir=directoryByName.get(normName(name)); const row={user_id:uid,name,outlet:t.outlet||dir?.outlet||'Majesty Plaza iPhone'}; if(!hunterById.has(uid))hunterById.set(uid,row);} const hunterRows=Array.from(hunterById.values()); const hunters=hunterRows.map(t=>'<option value="'+esc(t.user_id)+'" data-hunter-outlet="'+esc(t.outlet||'')+'">'+esc(t.name)+'</option>').join('');
 const isMgmt=!!profile?.is_management;const receiveRole=hmInventoryActiveRoles().join(' + ');const isFacilitator=false;const canSubmitReceive=isMgmt||isStockist||isOutletAdmin||inventoryReceiveAllowedOutlets.length>0;const supplyUnitsResult=await sb.from('business_units').select('name,can_supply').eq('can_supply',true);if(supplyUnitsResult.error)throw new Error('Kapabilitas unit pemasok gagal dimuat: '+supplyUnitsResult.error.message);const supplyUnitNames=(supplyUnitsResult.data||[]).map(x=>String(x.name||'').trim()).filter(Boolean);const allowedSupplyNames=['Majesty Cell','Majesty Gadget','Majesty Store'].filter(n=>supplyUnitNames.some(x=>x.toLowerCase()===n.toLowerCase()));if(!allowedSupplyNames.length)throw new Error('Belum ada unit Stockist dengan kapabilitas can_supply aktif.');const permittedReceiveOutlets=isMgmt?(await sb.from('outlets').select('name,internal_label').eq('active',true)).data?.map(x=>String(x.internal_label||x.name||'').trim()).filter(Boolean)||inventoryReceiveAllowedOutlets:(isStockist?[receiveProfileOutlet,'Majesty Plaza iPhone','Majesty Refill Phone','Majesty Space']:(isOutletAdmin?outletAdminScopes:inventoryReceiveAllowedOutlets));const hunterOptions=hunters;
 /* Checker dropdown: merge active team profiles and team directory because RLS/active flags can make team_profiles incomplete. Exclude management accounts and deduplicate by user_id. */
 const checkerById=new Map();
 for(const t of [...activeProfiles,...teamRows]){
  const uid=String(t.user_id||'').trim();
  const name=String(t.name||'').trim();
  if(!uid||!name||t.is_management===true||mgmtIds.has(uid)||t.can_checker!==true)continue;
  if(!checkerById.has(uid))checkerById.set(uid,{user_id:uid,name,outlet:String(t.outlet||teamRows.find(y=>String(y.user_id||'')===uid)?.outlet||'').trim()});
 }
 const checkerOptionRows=Array.from(checkerById.values()).sort((a,b)=>a.name.localeCompare(b.name,'id')); window.hmReceiveCheckerOptions=checkerOptionRows; window.hmReceiveHunterOptions=hunterRows; const checkerOptions=checkerOptionRows.map(x=>'<option value="'+esc(x.user_id)+'">'+esc(x.name)+'</option>').join('');
 $('mt').textContent='📦 Barang Masuk';
 $('mb').innerHTML=(isStockist?'<div class="notice"><b>Pengajuan Barang Masuk Unit Bisnis</b><br>Barang akan berstatus <b>MENUNGGU PERSETUJUAN</b> dan baru menjadi Stock READY setelah disetujui.</div>':'')+(canSubmitReceive?'<label>Barang Masuk Ke</label><select id="stoutlet" onchange="toggleHunterField();filterHunterOptions()">'+[...new Set(permittedReceiveOutlets)].sort((a,b)=>a.localeCompare(b,'id')).map(o=>'<option value="'+esc(o)+'"'+(String(o).trim().toLowerCase()===String(permittedReceiveOutlets[0]||'').trim().toLowerCase()?' selected':'')+'>'+esc(o)+'</option>').join('')+'</select>':'<div class="small" style="margin-bottom:8px">Akun ini tidak memiliki scope Admin outlet penerima untuk mengajukan barang masuk.</div>')+
 '<label>Kategori Barang</label><select id="stcategory" onchange="filterReceiveCategory()"><option value="">Pilih kategori dulu</option>'+receiveCategories.map(c=>'<option value="'+c[0]+'">'+c[1]+'</option>').join('')+'</select><label>Produk</label><input id="stprodsearch" disabled placeholder="Pilih kategori terlebih dahulu" oninput="filterReceiveProducts()"><select id="stprod" disabled onchange="toggleReceiveFields()">'+products+'</select><div id="hmReceiveMasterSpecs" class="notice hidden" style="margin-top:8px"><b>Spesifikasi dari Master Produk</b><div id="hmReceiveMasterSpecsText" class="small" style="margin-top:5px"></div><div class="small" style="margin-top:5px">Spesifikasi ini otomatis mengikuti Master Produk yang dipilih dan tidak perlu diisi ulang.</div></div><input id="stvariant" type="hidden"><input id="stcolor" type="hidden"><input id="stgrade" type="hidden">'+
 '<div id="receiveSourceFields">'+(isStockist?'':managementSupplierField+'<label>Sumber Barang</label>')+''+(isStockist?'<input type="hidden" id="stsource" value="STOCKIST">':'<select id="stsource" onchange="toggleHunterField();togglePartnerFields()"><option value="MANAGEMENT">Management Stock / Stok Sendiri</option><option value="STOCKIST">Stockist (Majesty Cell / Gadget / Store)</option></select>')+'<div id="partnerBox" class="hidden"><label>Partner</label><select id="stpartner"'+(isStockist?' disabled':'')+'>'+'<option value="">Pilih Stockist</option>'+allowedSupplyNames.map(n=>'<option value="'+esc(n)+'"'+(isStockist&&String(profile?.outlet||'').trim()===n?' selected':'')+'>'+esc(n)+'</option>').join('')+'</select><div class="small">Barang dari Unit Bisnis menunggu persetujuan sebelum menjadi Stock READY.</div></div><div id="hunterBox" class="hidden"><label>Pilih Hunter <span class="small">(centang satu atau beberapa nama)</span></label><div id="sthunterList" style="width:100%;max-height:180px;overflow-y:auto;padding:6px;border:1px solid #cbd5e1;border-radius:12px;background:#13243b;color:#fff;display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:6px;box-sizing:border-box">'+hunterRows.map(x=>'<label style="display:flex !important;flex-direction:row !important;align-items:center !important;justify-content:flex-start !important;gap:10px;padding:6px 8px;border-radius:7px;background:#243b59;color:#ffffff !important;font-size:14px;font-weight:600;min-height:36px;width:100%;box-sizing:border-box;white-space:normal"><input type="checkbox" value="'+esc(x.user_id)+'" onchange="cacheReceiveCheckers()" style="width:22px !important;height:22px !important;min-width:22px;max-width:22px;flex:0 0 22px;margin:0;padding:0;accent-color:#22c55e"><span style="display:block !important;flex:1 1 auto;min-width:0;color:#ffffff !important;opacity:1 !important;white-space:normal;overflow-wrap:anywhere">'+esc(x.name)+'</span></label>').join('')+'</div><div class="small" style="margin-top:6px">Hunter terpilih: <span id="sthunterCount">0</span></div></div><div id="checkerBox" class="hidden"><label>Pilih Checker <span class="small">(centang satu atau beberapa nama)</span></label><div id="stcheckerList" style="width:100%;max-height:180px;overflow-y:auto;padding:6px;border:1px solid #cbd5e1;border-radius:12px;background:#13243b;color:#fff;display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:6px;box-sizing:border-box">'+checkerOptionRows.map(x=>'<label style="display:flex !important;flex-direction:row !important;align-items:center !important;justify-content:flex-start !important;gap:10px;padding:6px 8px;border-radius:7px;background:#1c304b;color:#fff;font-size:14px;min-height:36px;width:100%;box-sizing:border-box;white-space:normal"><input type="checkbox" value="'+esc(x.user_id)+'" onchange="cacheReceiveCheckers()" style="width:22px !important;height:22px !important;min-width:22px;max-width:22px;flex:0 0 22px;margin:0;padding:0;accent-color:#22c55e"><span>'+esc(x.name)+'</span></label>').join('')+'</div><div class="small" style="margin-top:6px">Checker terpilih: <span id="stcheckerCount">0</span></div></div></div><div id="standardReceiveFields"><label>IMEI 1</label><input id="stimei1"><label>Kondisi</label><input id="stcondition" value="Mulus" placeholder="Contoh: 95% / Mulus"><label>Battery Health</label><input id="stbh" type="number" min="0" max="100" placeholder="89"><label>Kelengkapan</label><input id="stcomplete" value="Lengkap Unit Box Kabel" placeholder="Unit + Box + Cable"><label>Minus</label><textarea id="stminus">Tidak Ada Minus</textarea></div>'+
 '<div id="iphoneNewFields" class="hidden"><label>IMEI 1</label><input id="stimei1new">'+(isStockist?'<label>Harga Setor</label>':'<label>Harga Beli</label>')+'<input id="stcostnew" type="text" inputmode="numeric" autocomplete="off" placeholder="Contoh: 16.500.000" oninput="hmFormatRupiahInput(this)"><label>Harga Jual</label><input id="stpricenew" type="text" inputmode="numeric" autocomplete="off" placeholder="Contoh: 16.500.000" oninput="hmFormatRupiahInput(this)">'+'<label>Catatan (opsional)</label><textarea id="stnotesnew"></textarea></div>'+
 '<div id="iphoneSecondFields" class="hidden"><label>IMEI 1</label><input id="stimei1second"><label>Battery Health</label><input id="stbhsecond" type="number" min="0" max="100" placeholder="89"><label>Kondisi</label><input id="stconditionsecond" value="Mulus" placeholder="Contoh: Mulus / 95%"><label>Kelengkapan</label><input id="stcompletesecond" value="Lengkap Unit Box Kabel" placeholder="Unit + Box + Cable"><label>Minus (opsional)</label><textarea id="stminusseconde">Tidak Ada Minus</textarea>'+(isStockist?'<label>Harga Setor</label>':'<label>Harga Beli</label>')+'<input id="stcostsecond" type="text" inputmode="numeric" autocomplete="off" placeholder="Contoh: 16.500.000" oninput="hmFormatRupiahInput(this)"><label>Harga Jual</label><input id="stpricesec" type="text" inputmode="numeric" autocomplete="off" placeholder="Contoh: 16.500.000" oninput="hmFormatRupiahInput(this)">'+'<label>Catatan (opsional)</label><textarea id="stnotessecond"></textarea></div>'+
 '<div id="androidNewFields" class="hidden"><label>IMEI 1</label><input id="standroidimei1">'+(isStockist?'<label>Harga Setor</label>':'<label>Harga Beli</label>')+'<input id="standroidcost" type="text" inputmode="numeric" autocomplete="off" placeholder="Contoh: 16.500.000" oninput="hmFormatRupiahInput(this)"><label>Harga Jual</label><input id="standroidprice" type="text" inputmode="numeric" autocomplete="off" placeholder="Contoh: 16.500.000" oninput="hmFormatRupiahInput(this)">'+'<label>Catatan (opsional)</label><textarea id="standroidnotes"></textarea></div>'+
 '<div id="androidSecondFields" class="hidden"><label>IMEI 1</label><input id="standroidsecondimei1"><label>Kondisi</label><input id="standroidsecondcondition" value="Mulus" placeholder="Contoh: Mulus / 90%"><label>Kelengkapan</label><input id="standroidsecondcomplete" value="Lengkap Unit Box Kabel" placeholder="Unit + Box + Cable"><label>Minus (opsional)</label><textarea id="standroidsecondminus">Tidak Ada Minus</textarea>'+(isStockist?'<label>Harga Setor</label>':'<label>Harga Beli</label>')+'<input id="standroidsecondcost" type="text" inputmode="numeric" autocomplete="off" placeholder="Contoh: 16.500.000" oninput="hmFormatRupiahInput(this)"><label>Harga Jual</label><input id="standroidsecondprice" type="text" inputmode="numeric" autocomplete="off" placeholder="Contoh: 16.500.000" oninput="hmFormatRupiahInput(this)">'+'<label>Catatan (opsional)</label><textarea id="standroidsecondnotes"></textarea></div><div id="standardPriceFields">'+(isStockist?'<label>Harga Setor</label>':'<label>Harga Modal</label>')+'<input id="stcost" type="text" inputmode="numeric" autocomplete="off" placeholder="Contoh: 16.500.000" oninput="hmFormatRupiahInput(this)"><label>Harga Jual</label><input id="stprice" type="text" inputmode="numeric" autocomplete="off" placeholder="Contoh: 16.500.000" oninput="hmFormatRupiahInput(this)">'+'<label>Referensi Barang Masuk</label><input id="stref" placeholder="Invoice / nota / kode hunter"><label>Catatan</label><textarea id="stnotes"></textarea></div><div class="box" style="margin-top:12px"><b>📷 Foto Barang Masuk</b><div class="small" style="margin:5px 0 8px">Maksimal 5 foto. Foto otomatis dikompres sebelum disimpan.</div><input id="streceivephotos" type="file" accept="image/*" multiple><div class="small" style="margin-top:5px">Foto bersifat opsional untuk semua sumber barang. Jika ada, lampirkan maksimal 5 foto.</div></div><button id="saveStockBtn" class="success" type="button" onclick="saveStock()">'+(isStockist?'Kirim untuk Persetujuan':'Simpan Stock Ready')+'</button>';
 toggleReceiveFields();
  toggleHunterField();
  togglePartnerFields();
 $('modal').classList.remove('hidden');
 if(hmInventoryHasRole('ADMIN FINANCE MAJESTY CELL')){if($('stsource')){$('stsource').value='STOCKIST';$('stsource').disabled=true;}if($('stpartner')){$('stpartner').value='Majesty Cell';$('stpartner').disabled=true;}togglePartnerFields();const saveBtn=$('mb').querySelector('button.success[onclick="saveStock()"]');if(saveBtn)saveBtn.textContent='Kirim untuk Persetujuan';$('mb').insertAdjacentHTML('afterbegin','<div class="notice"><b>Barang Masuk Majesty Cell</b><br>Setelah disimpan, barang akan <b>MENUNGGU PERSETUJUAN</b> Management/Facilitator sebelum menjadi Stock READY.</div><button class="secondary" style="margin-bottom:8px" onclick="openMyInventoryReceiveStatus()">📋 Status Pengajuan Saya</button>');}
 filterHunterOptions();
 }catch(ex){console.error('[HM] Barang Masuk gagal dimuat:',ex);$('mt').textContent='📦 Barang Masuk';$('mb').innerHTML='<div class="box"><b>Formulir Barang Masuk gagal dimuat.</b><div class="small" style="margin-top:8px">'+esc(ex?.message||String(ex))+'</div><button type="button" class="secondary" style="margin-top:12px" onclick="window.openReceiveStock()">Coba Lagi</button></div>';$('modal').classList.remove('hidden');}
}
function toggleReceiveFields(){
 const p=inventoryProducts.find(x=>x.id===$('stprod')?.value);
 const selectedCategory=String($('stcategory')?.value||'').trim();
 const category=receiveProductCategory(p)||selectedCategory;
 const isNew=category==='IPHONE_NEW',isSecond=category==='IPHONE_SECOND',isAndroidNew=category==='ANDROID_NEW',isAndroidSecond=category==='ANDROID_SECOND';
 if($('stcategory') && p && $('stcategory').value!==category)$('stcategory').value=category;
 if($('stvariant'))$('stvariant').value=p?.variant||'';if($('stcolor'))$('stcolor').value=p?.color||'';
 const specs=$('hmReceiveMasterSpecs'),specText=$('hmReceiveMasterSpecsText');
 if(specs&&specText){const grade=p?.grade?String(p.grade).replace(/^grade\s*/i,'').trim().toUpperCase():'';const rows=[['Produk',p?.product],['Warna',p?.color],['Varian / Storage',p?.variant],['Grade',grade?('Grade '+grade):'']].filter(x=>String(x[1]||'').trim());specText.innerHTML=rows.map(x=>'<div><b>'+esc(x[0])+':</b> '+esc(x[1])+'</div>').join('');specs.classList.toggle('hidden',!p);}if($('stgrade'))$('stgrade').value=p?.grade?String(p.grade).replace(/^grade\s*/i,'').trim().toUpperCase():'';
 const hasProduct=!!p;
 const showNew=hasProduct&&isNew,showSecond=hasProduct&&isSecond,showAndroidNew=hasProduct&&isAndroidNew,showAndroidSecond=hasProduct&&isAndroidSecond;
 // Setelah kategori dipilih, tetap tunggu produk. Field detail baru muncul setelah produk dipilih.
 $('standardReceiveFields')?.classList.toggle('hidden',!hasProduct||isNew||isSecond||isAndroidNew||isAndroidSecond);
 $('standardPriceFields')?.classList.toggle('hidden',!hasProduct||isNew||isSecond||isAndroidNew||isAndroidSecond);
 $('iphoneNewFields')?.classList.toggle('hidden',!showNew);
 $('iphoneSecondFields')?.classList.toggle('hidden',!showSecond);
 $('androidNewFields')?.classList.toggle('hidden',!showAndroidNew);
 $('androidSecondFields')?.classList.toggle('hidden',!showAndroidSecond);
 const source=$('stsource');if(source)source.onchange=()=>{toggleHunterField();togglePartnerFields();};
}
async function hmCheckDuplicateImeis(imei1,imei2,excludeId){
 const tokens=[...new Set([imei1,imei2].map(v=>String(v||'').trim()).filter(v=>/^(?:\d{15}|\d{32})$/.test(v)))];
 for(const token of tokens){
  let q=sb.from('stock_units').select('id,imei_1,imei_2,outlet,status').or('imei_1.eq.'+token+',imei_2.eq.'+token).in('status',['READY','RESERVED']).limit(5);
  if(excludeId)q=q.neq('id',excludeId);
  const r=await q;
  if(r.error)throw new Error('Gagal memeriksa IMEI duplikat: '+r.error.message);
  if((r.data||[]).length)return {imei:token,stock:r.data[0]};
 }
 return null;
}
async function uploadReceiveStockPhotos(stockId,files){
 const selected=Array.from(files||[]).slice(0,5);
 for(let i=0;i<selected.length;i++){
  const file=selected[i];let prepared;
  try{prepared=await prepareStockPhoto(file);}
  catch(prepErr){if(file.size>8*1024*1024)throw prepErr;prepared={blob:file,ext:file.type==='image/png'?'png':file.type==='image/webp'?'webp':'jpg',contentType:file.type||'image/jpeg'};}
  const slot=i+1,path=stockId+'/foto-'+slot+'.'+prepared.ext;
  const up=await sb.storage.from('stock-photos').upload(path,prepared.blob,{contentType:prepared.contentType,cacheControl:'31536000',upsert:true});
  if(up.error)throw up.error;
  const url=sb.storage.from('stock-photos').getPublicUrl(path)?.data?.publicUrl;
  if(!url)throw new Error('URL foto '+slot+' tidak berhasil dibuat.');
  const saved=await sb.rpc('update_stock_photo',{p_stock_id:stockId,p_slot:slot,p_photo_url:url});
  if(saved.error)throw saved.error;
 }
}
function hmParseRupiahInput(value){const digits=String(value??'').replace(/[^0-9]/g,'');return digits?Number(digits):0;}
function hmFormatRupiahInput(input){if(!input)return;const digits=String(input.value||'').replace(/[^0-9]/g,'');input.value=digits?Number(digits).toLocaleString('id-ID'):'';}
async function saveStock(){
 const fieldValue=(id)=>$(id)?.value??'';
 const receivePhotoFiles=Array.from($('streceivephotos')?.files||[]);
 const receiveSource=$('stsource')?.value||'MANAGEMENT';
 if(receivePhotoFiles.length>5)return alert('Maksimal 5 foto untuk setiap unit.');

 const source=$('stsource')?.value||'MANAGEMENT';
 if(!canReceiveStock(source)){alert('Akun ini belum memiliki hak pengajuan Barang Masuk.');return;}
 const receiveOutlet=inventoryReceiveOutlet();
 if(hmInventoryHasAnyRole('MITRA STOCKIST','ADMIN FINANCE MAJESTY CELL')){
  const allowedDestinations=[String(profile?.outlet||'').trim(),'Majesty Plaza iPhone','Majesty Refill Phone','Majesty Space'].filter(Boolean).map(x=>x.toLowerCase());
  if(!allowedDestinations.includes(String(receiveOutlet||'').trim().toLowerCase()))return alert('Akun mitra hanya dapat memasukkan barang ke unit sendiri atau unit internal yang diizinkan. Central Stock khusus divisi internal.');
 }
 const hunters=selectedReceivePeople('sthunter');
 const checkers=selectedReceivePeople('stchecker');
 const hunter=hunters[0]||null,checker=checkers[0]||null;
 const hasActiveOutletAdminRole=(Array.isArray(window.hmRoleAssignments)?window.hmRoleAssignments:[]).some(a=>a?.active!==false&&String(a.scope_type||'').trim().toUpperCase()==='OUTLET'&&String(a.role||'').trim().toUpperCase().startsWith('ADMIN '));
  const requiresApproval=source==='STOCKIST'||(source==='MANAGEMENT'&&!profile?.is_management);const partnerName=$('stpartner')?.value||(hmInventoryHasRole('ADMIN FINANCE MAJESTY CELL')?'Majesty Cell':hmInventoryHasRole('MITRA STOCKIST')?String(hmInventoryStockistScope()||'').trim():null);
 if(source==='STOCKIST'&&!partnerName)return alert('Unit Bisnis asal barang wajib dipilih.');
 if(source==='STOCKIST'){const supplierCapability=await sb.from('business_units').select('id,name,can_supply').ilike('name',partnerName).eq('can_supply',true).maybeSingle();if(supplierCapability.error)return alert('Kapabilitas pemasok belum dapat diverifikasi: '+supplierCapability.error.message);if(!supplierCapability.data)return alert('Unit '+partnerName+' belum memiliki kapabilitas memasok barang (can_supply). Barang masuk dibatalkan.');}
 if(hmInventoryHasRole('ADMIN FINANCE MAJESTY CELL')&&source==='STOCKIST'&&partnerName!=='Majesty Cell')return alert('Admin Finance Majesty Cell hanya dapat menginput barang dari Majesty Cell.');
 if(!receiveOutlet)return alert('Outlet tujuan barang masuk wajib dipilih.');

 const selectedProduct=inventoryProducts.find(p=>p.id===$('stprod')?.value),selectedCategory=receiveProductCategory(selectedProduct),isIphoneNew=selectedCategory==='IPHONE_NEW',isIphoneSecond=selectedCategory==='IPHONE_SECOND',isAndroidNew=selectedCategory==='ANDROID_NEW',isAndroidSecond=selectedCategory==='ANDROID_SECOND';
 let data;
 if(isIphoneNew){
  const imei1=fieldValue('stimei1new').trim(),cost=fieldValue('stcostnew'),price=fieldValue('stpricenew');
  const color=String(selectedProduct?.color||'').trim();
  if(!imei1||!color||cost===''||price==='')return alert('Untuk iPhone New, pastikan Master Produk memiliki warna, lalu isi IMEI 1, Harga Beli dan Harga Jual.');
  data={product_id:fieldValue('stprod'),imei_1:imei1,imei_2:fieldValue('stimei2new').trim()||null,color,grade:null,condition:null,battery_health:null,completeness:null,minus:null,source_type:source,hunter_user_id:hunter,checker_user_id:checker,hunter_user_ids:hunters,checker_user_ids:checkers,partner_name:source==='STOCKIST'?partnerName:null,cost:hmParseRupiahInput(cost),asking_price:hmParseRupiahInput(price),supplier:fieldValue('stsupplier').trim()||null,notes:fieldValue('stnotesnew').trim()||null,receipt_ref:null,received_source_note:source==='STOCKIST'?partnerName:'Management',outlet:inventoryReceiveOutlet()};
 }else if(isIphoneSecond){
  const imei1=fieldValue('stimei1second').trim(),color=String(selectedProduct?.color||'').trim(),grade=String(selectedProduct?.grade||'').replace(/^grade\s*/i,'').trim().toUpperCase(),bh=fieldValue('stbhsecond'),condition=fieldValue('stconditionsecond').trim(),complete=fieldValue('stcompletesecond').trim(),cost=fieldValue('stcostsecond'),price=fieldValue('stpricesec');
  const requiredSecondFields=[['IMEI 1','stimei1second'],['Battery Health','stbhsecond'],['Kondisi','stconditionsecond'],['Kelengkapan','stcompletesecond'],['Harga Beli','stcostsecond'],['Harga Jual','stpricesec']];
  const missingSecondFields=requiredSecondFields.filter(([,id])=>{const el=document.getElementById(id);return !el||String(el.value??'').trim()==='';});
  if(missingSecondFields.length){const first=document.getElementById(missingSecondFields[0][1]);alert('Data iPhone Second belum terbaca pada: '+missingSecondFields.map(([label])=>label).join(', ')+'. Periksa field tersebut. Warna dan Grade otomatis dari Master Produk.');first?.scrollIntoView({behavior:'smooth',block:'center'});first?.focus({preventScroll:true});return;}
  data={product_id:fieldValue('stprod'),imei_1:imei1,imei_2:fieldValue('stimei2second').trim()||null,grade,condition,battery_health:Number(bh),color,completeness:complete,minus:fieldValue('stminusseconde').trim()||null,source_type:source,hunter_user_id:hunter,checker_user_id:checker,hunter_user_ids:hunters,checker_user_ids:checkers,partner_name:source==='STOCKIST'?partnerName:null,cost:hmParseRupiahInput(cost),asking_price:hmParseRupiahInput(price),supplier:fieldValue('stsuppliersecond').trim()||null,notes:fieldValue('stnotessecond').trim()||null,receipt_ref:null,received_source_note:source==='STOCKIST'?partnerName:'Management',outlet:inventoryReceiveOutlet()};
 }else if(isAndroidSecond){
  const imei1=fieldValue('standroidsecondimei1').trim(),condition=fieldValue('standroidsecondcondition').trim(),complete=fieldValue('standroidsecondcomplete').trim(),cost=fieldValue('standroidsecondcost'),price=fieldValue('standroidsecondprice');
  if(!imei1||!condition||!complete||cost===''||price==='')return alert('Untuk Android Second, IMEI 1, Kondisi, Kelengkapan, Harga Beli dan Harga Jual wajib diisi.');
  data={product_id:fieldValue('stprod'),color:null,imei_1:imei1,imei_2:fieldValue('standroidsecondimei2').trim()||null,grade:null,condition,battery_health:null,completeness:complete,minus:fieldValue('standroidsecondminus').trim()||null,source_type:source,hunter_user_id:hunter,checker_user_id:checker,hunter_user_ids:hunters,checker_user_ids:checkers,partner_name:source==='STOCKIST'?partnerName:null,cost:hmParseRupiahInput(cost),asking_price:hmParseRupiahInput(price),supplier:fieldValue('standroidsecondsupplier').trim()||null,notes:fieldValue('standroidsecondnotes').trim()||null,receipt_ref:null,received_source_note:source==='STOCKIST'?partnerName:'Management',outlet:inventoryReceiveOutlet()};
 }else if(isAndroidNew){
  const imei1=fieldValue('standroidimei1').trim(),cost=fieldValue('standroidcost'),price=fieldValue('standroidprice');
  if(!imei1||cost===''||price==='')return alert('Untuk Android New, IMEI 1, Harga Beli dan Harga Jual wajib diisi.');
  data={product_id:fieldValue('stprod'),color:null,imei_1:imei1,imei_2:fieldValue('standroidimei2').trim()||null,grade:null,condition:null,battery_health:null,completeness:null,minus:null,source_type:source,hunter_user_id:hunter,checker_user_id:checker,hunter_user_ids:hunters,checker_user_ids:checkers,partner_name:source==='STOCKIST'?partnerName:null,cost:hmParseRupiahInput(cost),asking_price:hmParseRupiahInput(price),supplier:fieldValue('standroidsupplier').trim()||null,notes:fieldValue('standroidnotes').trim()||null,receipt_ref:null,received_source_note:source==='STOCKIST'?partnerName:'Management',outlet:inventoryReceiveOutlet()};
 }else{
  data={product_id:fieldValue('stprod'),imei_1:fieldValue('stimei1').trim()||null,imei_2:fieldValue('stimei2').trim()||null,grade:selectedProduct?.grade||null,color:String(selectedProduct?.color||'').trim()||null,condition:fieldValue('stcondition').trim()||null,battery_health:fieldValue('stbh')?Number(fieldValue('stbh')):null,completeness:fieldValue('stcomplete').trim()||null,minus:fieldValue('stminus').trim()||null,source_type:source,hunter_user_id:hunter,checker_user_id:checker,hunter_user_ids:hunters,checker_user_ids:checkers,partner_name:source==='STOCKIST'?partnerName:null,cost:hmParseRupiahInput(fieldValue('stcost')),asking_price:hmParseRupiahInput(fieldValue('stprice')),notes:fieldValue('stnotes').trim()||null,receipt_ref:$('stref')?.value.trim()||null,received_source_note:source==='STOCKIST'?partnerName:'Management',outlet:inventoryReceiveOutlet()};
 }
 // Supplier dipilih dari satu dropdown bersama, konsisten untuk semua kategori.
 if(source==='MANAGEMENT'){
  const supplierSelect=document.getElementById('hmReceiveSupplier');
  const supplierOption=supplierSelect?.selectedOptions?.[0];
  data.supplier=supplierOption?.value?supplierOption.textContent.trim():null;
  data.supplier_id=supplierOption?.value||null;
  data.accurate_vendor_no=supplierOption?.dataset?.vendorNo||null;
 }
 // Stok MANAGEMENT wajib memilih pemasok yang berasal dari master Accurate.
 // Pemasok/nomor vendor Accurate bersifat opsional untuk pencatatan inventaris Hello Majesty.
 // Standar sumber stok: STOCKIST. Nama pemilik tetap disimpan terpisah di partner_name.
 if(source==='STOCKIST'){
  const stockistNames=['Majesty Cell','Majesty Gadget','Majesty Store'];
  const selectedStockist=stockistNames.find(name=>name===String(partnerName||'').trim());
  if(!selectedStockist)return alert('Pilih Unit Bisnis yang valid: Majesty Cell, Majesty Gadget, atau Majesty Store.');
  data.source_type='STOCKIST';
  data.partner_name=selectedStockist;
  data.received_source_note=selectedStockist;
  // Stockist harus masuk antrean persetujuan sejak insert, tidak pernah READY langsung.
  data.status='PENDING_APPROVAL';
 }else if((hmInventoryHasRole('FASILITATOR')||inventoryCanOutletAdmin||window.hmIsPlazaOutletAdmin)&&source==='MANAGEMENT'){
  // Semua input Barang Masuk oleh admin outlet/fasilitator masuk antrean persetujuan.
  // Ini wajib selaras dengan RLS stock_units_admin_insert_pending_scoped.
  data.status='PENDING_APPROVAL';
 }

 const saveBtn=document.getElementById('saveStockBtn');
 if(window.hmSavingStock)return;
 window.hmSavingStock=true;
 if(saveBtn){saveBtn.disabled=true;saveBtn.textContent='⏳ Menyimpan...';}
 try{
  const imei1=String(data.imei_1||'').trim(),imei2=String(data.imei_2||'').trim();
  if(imei1&&!/^\d{15}$/.test(imei1))throw new Error('IMEI 1 harus 15 digit angka.');
  if(imei2&&!/^(?:\d{15}|\d{32})$/.test(imei2))throw new Error('IMEI 2 harus 15 digit angka atau EID 32 digit.');
  // Accurate is a downstream integration: local stock receipt must never depend on it.
  // The local product master already exists; Accurate item creation/mapping runs only after
  // stock_units has committed successfully. Failure leaves the local stock and sync queue intact.
  if(source==='MANAGEMENT'&&!selectedProduct){
   throw new Error('Pilih produk dari Master Produk sebelum menyimpan Barang Masuk.');
  }
  const duplicate=await hmCheckDuplicateImeis(imei1,imei2,null);
  if(duplicate)throw new Error('IMEI/EID '+duplicate.imei+' sudah terdaftar pada stock lain. Barang masuk dibatalkan agar tidak tercatat ganda.');
  const x=await sb.from('stock_units').insert(data).select('id').single();
  if(x.error)throw new Error(x.error.message);
  const stockId=x.data?.id;
  if(!stockId)throw new Error('ID stock tidak dikembalikan oleh database.');
  if(receivePhotoFiles.length){
   try{await uploadReceiveStockPhotos(stockId,receivePhotoFiles);}
   catch(photoError){if(source==='STOCKIST')await sb.from('stock_units').delete().eq('id',stockId);throw new Error('Foto Barang Masuk gagal diunggah: '+(photoError?.message||photoError)+(source==='STOCKIST'?' Pengajuan dibatalkan dan stock sementara dibersihkan.':' Stock sudah tersimpan; foto dapat ditambahkan melalui Edit Stock.'));}
  }

  if(source==='MANAGEMENT'){
   try{
    const cat=selectedCategory;
    const isIphone=cat==='IPHONE_NEW'||cat==='IPHONE_SECOND';
    const isSecond=cat==='IPHONE_SECOND'||cat==='ANDROID_SECOND';
    const cleanProduct=String(selectedProduct?.product||'').trim().replace(/\\s+(?:NEW|SECOND)$/i,'').trim();
    const itemParts=['HP '+(isSecond?'Second':'New'),cleanProduct];
    if(isIphone&&selectedProduct?.color)itemParts.push(String(selectedProduct.color).trim());
    if(selectedProduct?.variant)itemParts.push(String(selectedProduct.variant).trim());
    if(isIphone&&isSecond&&data.grade)itemParts.push('Grade '+String(data.grade).trim());
    const itemName=itemParts.filter(Boolean).join(' ').replace(/\\s+/g,' ').trim();
    if(!['IPHONE_NEW','IPHONE_SECOND','ANDROID_NEW','ANDROID_SECOND'].includes(cat))throw new Error('Kategori produk Accurate belum didukung: '+cat);
    const itemResponse=await sb.functions.invoke('accurate-sync',{body:{action:'ensure_phone_item',category:cat,name:itemName}});
    if(itemResponse.error)throw itemResponse.error;
    const itemResult=itemResponse.data||{};
    if(!itemResult.ok||!itemResult.item?.id||!itemResult.item?.no)throw new Error(itemResult.error||'Master barang Accurate belum berhasil diverifikasi (ID/No kosong).');
    const mapUpdate=await sb.from('stock_units').update({
      accurate_item_id:String(itemResult.item.id),
      accurate_item_no:String(itemResult.item.no),
      accurate_purchase_sync_status:'PENDING',
      accurate_purchase_last_error:null
    }).eq('id',stockId);
    if(mapUpdate.error)throw mapUpdate.error;
   }catch(syncError){
    let accurateErrorDetail=String(syncError?.message||syncError||'Sinkronisasi Accurate tertunda.');
    const errorContext=syncError?.context;
    if(errorContext&&typeof errorContext.clone==='function'){
     try{
      const responseCopy=errorContext.clone();
      let responseBody=null;
      try{responseBody=await responseCopy.json();}catch{responseBody={raw:await responseCopy.text().catch(()=> '')};}
      const serverMessage=String(responseBody?.error||responseBody?.message||responseBody?.details||'').trim();
      if(serverMessage)accurateErrorDetail=serverMessage;
      else if(responseBody?.raw)accurateErrorDetail=String(responseBody.raw).slice(0,500);
     }catch(parseError){console.warn('[HM] Accurate error response could not be parsed:',parseError);}
    }
    await sb.from('stock_units').update({
     accurate_purchase_sync_status:'PENDING',
     accurate_purchase_last_error:accurateErrorDetail.slice(0,1000)
    }).eq('id',stockId);
    console.info('[HM] Accurate sync tertunda; Management dapat memeriksa dari menu Accurate:',accurateErrorDetail);
    console.error('[HM] Local stock saved; Accurate sync deferred:',stockId,accurateErrorDetail,syncError);
   }
  }
  // Hanya stok dari Stockist yang wajib melalui persetujuan. Stok Management langsung READY.
  if(requiresApproval){
   const ap=await sb.rpc('submit_inventory_receive_approval',{p_stock_unit_id:stockId});
   if(ap.error){
    // Jika respons RPC bermasalah, cek dulu apakah pengajuan sebenarnya sudah tercatat.
    const verify=await sb.from('inventory_receive_approvals').select('id,status').eq('stock_unit_id',stockId).maybeSingle();
    if(!verify.data){
     await sb.from('stock_units').delete().eq('id',stockId);
     throw new Error('Barang masuk belum berhasil dikirim untuk persetujuan: '+ap.error.message);
    }
   }
  }
  closeModal();
  if(requiresApproval){
   const productRow=inventoryProducts.find(p=>String(p.id)===String(data.product_id))||{};
   const productLabel=[productRow.product||data.product||'Produk',productRow.variant||data.variant,productRow.color||data.color].filter(Boolean).join(' — ');
   const nl=String.fromCharCode(10);
   const isMajestyCellSource=source==='STOCKIST'&&String(data.partner_name||'').trim().toUpperCase()==='MAJESTY CELL';
   const approvalTarget=isMajestyCellSource?'ADMIN MAJESTY CELL':'MANAGEMENT HELLO MAJESTY';
   const approvalUrl='https://app.hello-majesty.com/?open=inventory-approvals&stock_id='+encodeURIComponent(stockId);
   const waMessage=['🔔 *PENGAJUAN PERSETUJUAN BARANG MASUK*','*Tujuan persetujuan: '+approvalTarget+'*','','Penginput: '+(profile?.name||'-'),'Produk: '+productLabel,'IMEI: '+(data.imei_1||'-'),'IMEI 2/EID: '+(data.imei_2||'-'),'Modal: Rp '+Number(data.cost||0).toLocaleString('id-ID'),'Outlet tujuan: '+(data.outlet||'-'),'Sumber: '+(data.partner_name||data.received_source_note||data.source_type||'-'),'Status: *MENUNGGU PERSETUJUAN*','','🔗 *LINK PERSETUJUAN BARANG MASUK*',approvalUrl,'','Mohon '+(isMajestyCellSource?'Admin Majesty Cell':'Management Hello Majesty')+' membuka tautan di atas untuk memeriksa dan memproses pengajuan Barang Masuk.'].join(nl);
   // Setelah pengajuan tercatat di database, langsung arahkan ke WhatsApp
   // agar Admin Majesty Cell/Management dapat menerima permintaan persetujuan.
   alert('Barang Masuk berhasil diajukan. WhatsApp akan dibuka untuk meminta persetujuan.');
   if(window.HelloMajestyNative&&typeof window.HelloMajestyNative.openWhatsAppMessage==='function'){
    window.HelloMajestyNative.openWhatsAppMessage(waMessage);
   }else{
    window.location.href='https://wa.me/?text='+encodeURIComponent(waMessage);
   }
  }else{
   alert('Barang Masuk berhasil disimpan di Hello Majesty. Status stock: READY.');
  }
  await renderInventory();
 }catch(e){
  console.error('[HM] saveStock gagal:',e);
  alert('Barang Masuk gagal disimpan/diajukan: '+(e?.message||e));
 }finally{
  window.hmSavingStock=false;
  if(saveBtn){saveBtn.disabled=false;saveBtn.textContent=source==='STOCKIST'?'Kirim untuk Persetujuan':'Simpan Stock Ready';}
 }

}
async function openEditStockPhotos(id){const s=inventoryStock.find(x=>x.id===id);if(!s)return;if(!canEditStockPhotos(s))return alert('Foto hanya dapat diedit pemilik stockist atau tim yang berwenang.');$('mt').textContent='📷 Edit Foto Unit';$('mb').innerHTML=stockPhotoGallery(s,true)+'<div class="small" style="margin-top:8px">Maksimal 5 foto • otomatis dikompres maksimal ±700 KB/foto • resolusi hingga 1600 px.</div>';$('modal').classList.remove('hidden')}
function openEditStock(id){
 const s=inventoryStock.find(x=>x.id===id);if(!s)return;const ownStockist=isOwnedStockistUnit(s);if(!(profile?.is_management||inventoryCanFacilitator||ownStockist))return alert('Akses Management, Facilitator, atau pemilik stockist diperlukan.');
 const c=s.category;
 let f='<div class="small">'+esc(s.product)+' • '+esc(s.variant||'')+' • IMEI 1: '+esc(s.imei_1||'-')+'</div>';
 const input=(label,id,value,type='text',extra='')=>'<label>'+label+'</label><input id="'+id+'" type="'+type+'" value="'+esc(value??'')+'" '+extra+'>';
 const area=(label,id,value)=>'<label>'+label+'</label><textarea id="'+id+'">'+esc(value||'')+'</textarea>';
 if(!ownStockist){
  f+=input('IMEI 1','esimei1',s.imei_1||'','text','inputmode="numeric"');
  f+=input('IMEI 2','esimei2',s.imei_2||'','text','inputmode="numeric"');
 }
 if(c==='IPHONE_NEW'){
  f+=input('Warna','escolor',s.color||'');
}else if(c==='IPHONE_SECOND'){
  f+=input('Warna','escolor',s.color||'');
  f+='<label>Grade</label><select id="esgrade"><option value="">-</option><option '+(s.grade==='A'?'selected':'')+'>A</option><option '+(s.grade==='B'?'selected':'')+'>B</option><option '+(s.grade==='C'?'selected':'')+'>C</option></select>';
  f+=input('Kondisi','escondition',s.condition||'');
  f+=input('Battery Health','esbh',s.battery_health??'','number','min="0" max="100"');
  f+=input('Kelengkapan','escomplete',s.completeness||'');
  f+=area('Minus','esminus',s.minus||'');
 }else if(c==='ANDROID_SECOND'){
  f+=input('Warna','escolor',s.color||'');
  f+=input('Kondisi','escondition',s.condition||'');
  f+=input('Kelengkapan','escomplete',s.completeness||'');
  f+=area('Minus','esminus',s.minus||'');
 }else if(c==='ANDROID_NEW'){
  f+=input('Warna','escolor',s.color||'');
 }else if(c==='STOCK_SECOND_MAJESTY_CELL'){
  f+=input('Warna','escolor',s.color||'');
  f+='<label>Grade</label><select id="esgrade"><option value="">-</option><option '+(s.grade==='A'?'selected':'')+'>A</option><option '+(s.grade==='B'?'selected':'')+'>B</option><option '+(s.grade==='C'?'selected':'')+'>C</option></select>';
  f+=input('Kondisi','escondition',s.condition||'');
  f+=input('Battery Health','esbh',s.battery_health??'','number','min="0" max="100"');
  f+=input('Kelengkapan','escomplete',s.completeness||'');
  f+=area('Minus','esminus',s.minus||'');
 }
 f+=input('Harga Beli','escost',s.cost??0,'number','min="0"');
 f+=input('Harga Jual','esprice',s.asking_price??0,'number','min="0"');
 f+=input('Supplier','essupplier',s.supplier||'');
 f+=area('Catatan','esnotes',s.notes||'');
 f+=stockPhotoGallery(s,true)+'<div class="small" style="margin-top:8px">Maksimal 5 foto • otomatis dikompres maksimal ±700 KB/foto • resolusi hingga 1600 px.</div><button class="success" onclick="saveEditStock(\''+id+'\')">Simpan</button>';
 $('mt').textContent='Edit Stock';$('mb').innerHTML=f;$('modal').classList.remove('hidden');
}
async function saveEditStock(id){
 const s=inventoryStock.find(x=>x.id===id);if(!s)return;const ownStockist=isOwnedStockistUnit(s);if(!(profile?.is_management||inventoryCanFacilitator||ownStockist))return alert('Akses Management, Facilitator, atau pemilik stockist diperlukan.');
 const c=s.category;
 if(ownStockist){
  const get=id=>document.getElementById(id);
  const changes={cost:Number(get('escost')?.value||0),asking_price:Number(get('esprice')?.value||0)};
  for(const [key,id] of [['color','escolor'],['grade','esgrade'],['condition','escondition'],['completeness','escomplete'],['minus','esminus'],['notes','esnotes']])if(get(id))changes[key]=get(id).value.trim();
  if(get('esbh'))changes.battery_health=get('esbh').value===''?null:Number(get('esbh').value);
  const saved=await sb.rpc('hm_stockist_update_owned_stock',{p_stock_unit_id:id,p_changes:changes});
  if(saved.error)return alert('Gagal menyimpan stok: '+saved.error.message);
  alert('Detail dan harga stok milik sendiri berhasil diperbarui.');
  $('modal').classList.add('hidden');await loadInventoryData();renderInventoryBody();return;
 }
 const imei1=$('esimei1').value.trim(),imei2=$('esimei2').value.trim()||null;
 if(imei1&&!/^\d{15}$/.test(imei1))return alert('IMEI 1 harus berupa 15 digit angka.');
 if(imei2&&!/^(?:\d{15}|\d{32})$/.test(imei2))return alert('IMEI 2 harus 15 digit angka atau EID 32 digit.');
 try{
  const duplicate=await hmCheckDuplicateImeis(imei1,imei2,id);
  if(duplicate)return alert('IMEI/EID '+duplicate.imei+' sudah terdaftar pada stock lain. Perubahan dibatalkan.');
 }catch(e){return alert(e.message||e);}
 const data={imei_1:imei1||null,imei_2:imei2,asking_price:Number($('esprice').value||0),cost:Number($('escost').value||0),supplier:$('essupplier').value.trim()||null,notes:$('esnotes').value.trim()||null,updated_at:new Date().toISOString()};
 if(c==='IPHONE_NEW'){
  data.color=$('escolor').value.trim()||null;
}else if(c==='IPHONE_SECOND'){
  data.color=$('escolor').value.trim()||null;
  data.grade=$('esgrade').value||null;
  data.condition=$('escondition').value.trim()||null;
  data.battery_health=$('esbh').value!==''?Number($('esbh').value):null;
  data.completeness=$('escomplete').value.trim()||null;
  data.minus=$('esminus').value.trim()||null;
 }else if(c==='ANDROID_SECOND'){
  data.color=$('escolor').value.trim()||null;
  data.condition=$('escondition').value.trim()||null;
  data.completeness=$('escomplete').value.trim()||null;
  data.minus=$('esminus').value.trim()||null;
 }else if(c==='ANDROID_NEW'){
  data.color=$('escolor').value.trim()||null;
 }else if(c==='STOCK_SECOND_MAJESTY_CELL'){
  data.color=$('escolor').value.trim()||null;
  data.grade=$('esgrade').value||null;
  data.condition=$('escondition').value.trim()||null;
  data.battery_health=$('esbh').value!==''?Number($('esbh').value):null;
  data.completeness=$('escomplete').value.trim()||null;
  data.minus=$('esminus').value.trim()||null;
 }
 if(ownStockist){
  const changes={cost:Number($('escost').value||0),asking_price:Number($('esprice').value||0)};
  if($('escolor'))changes.color=$('escolor').value.trim();
  if($('esgrade'))changes.grade=$('esgrade').value;
  if($('escondition'))changes.condition=$('escondition').value.trim();
  if($('esbh'))changes.battery_health=$('esbh').value===''?null:Number($('esbh').value);
  if($('escomplete'))changes.completeness=$('escomplete').value.trim();
  if($('esminus'))changes.minus=$('esminus').value.trim();
  if($('esnotes'))changes.notes=$('esnotes').value.trim();
  const saved=await sb.rpc('hm_stockist_update_owned_stock',{p_stock_unit_id:id,p_changes:changes});
  if(saved.error)return alert('Gagal menyimpan stok: '+saved.error.message);
  alert('Modal dan detail stok milik sendiri berhasil diperbarui.');
  $('modal').classList.add('hidden');await renderInventory();return;
 }
 if(window.hmSavingEditStock)return;
 const saveBtn=[...document.querySelectorAll('#mb button')].find(b=>String(b.getAttribute('onclick')||'').includes("saveEditStock('"+id+"'"));
 window.hmSavingEditStock=true;
 if(saveBtn){saveBtn.disabled=true;saveBtn.textContent='⏳ Menyimpan...';}
 try{
  const changedFields=Object.keys(data).filter(key=>key!=='updated_at'&&JSON.stringify(s[key]??null)!==JSON.stringify(data[key]??null));
  const x=await sb.from('stock_units').update(data).eq('id',id).select('id').maybeSingle();
  if(x.error)throw x.error;
  if(!x.data)throw new Error('Perubahan tidak tersimpan. Stok mungkin sudah berubah atau akses akun tidak mencukupi.');
  let auditWarning='';
  if(changedFields.length){
   const audit=await sb.from('stock_movements').insert({
    stock_unit_id:id,
    movement_type:'EDIT',
    from_status:s.status||null,
    to_status:s.status||null,
    actor_user_id:profile?.user_id||null,
    note:'Edit stock: '+changedFields.join(', ')
   });
   if(audit.error){
    console.error('[HM] Stock updated but edit history could not be saved:',audit.error);
    auditWarning=' Data stock sudah berubah, tetapi histori edit belum berhasil dicatat: '+audit.error.message;
   }
  }
  closeModal();
  await renderInventory();
  alert('Perubahan stock berhasil disimpan.'+auditWarning);
 }catch(e){
  alert('Gagal menyimpan perubahan stock: '+(e?.message||e));
  if(saveBtn){saveBtn.disabled=false;saveBtn.textContent='Simpan';}
 }finally{
  window.hmSavingEditStock=false;
 }
}async function openStockHistory(id){
 const host=$('mb'),title=$('mt');if(!host||!title)return;
 title.textContent='🧾 Histori Stock';
 host.innerHTML='<p class="small">Memuat seluruh perjalanan unit...</p>';$('modal').classList.remove('hidden');
 try{
  const [unitQ,movQ,recvQ,saleQ,walkQ,txQ,itemQ]=await Promise.all([
   sb.from('stock_units').select('id,imei_1,outlet,status,cost,asking_price,created_at,product_id').eq('id',id).maybeSingle(),
   sb.from('stock_movements').select('id,movement_type,from_status,to_status,actor_user_id,note,created_at,source_type_snapshot').eq('stock_unit_id',id).order('created_at',{ascending:false}),
   sb.from('inventory_receive_approvals').select('id,requested_by,requested_at,status,reviewed_by,reviewed_at,review_note,created_at').eq('stock_unit_id',id).order('requested_at',{ascending:false}),
   sb.from('stock_sale_approvals').select('id,requested_by,sale_price,status,requested_at,reviewed_by,reviewed_at,review_note,sale_id,customer_phone,outlet').eq('stock_unit_id',id).order('requested_at',{ascending:false}),
   sb.from('walkin_sale_approvals').select('id,requested_by,requested_at,sale_price,status,reviewed_by,reviewed_at,review_note,sale_id,sales_user_ids').eq('stock_unit_id',id).order('requested_at',{ascending:false}),
   sb.from('sales_transactions').select('id,sales_user_id,sold_at,created_at,sale_price,cost,gross_profit,customer_name,customer_phone,outlet,stock_owner_outlet,sales_unit_outlet,payment_received_by_outlet,is_cancelled,cancelled_at,cancellation_reason').eq('stock_unit_id',id).order('sold_at',{ascending:false}),
   sb.from('stock_transfer_items').select('transfer_id,created_at').eq('stock_unit_id',id)
  ]);
  for(const q of [unitQ,movQ,recvQ,saleQ,walkQ,itemQ])if(q.error)throw q.error;
  // Sales transaction detail is restricted by RLS for some team roles.
  // Do not let that optional section block the stock history timeline.
  const salesHistoryUnavailable=!!txQ.error;
  if(txQ.error)console.warn('[HM] Sales transaction history is not readable for this role:',txQ.error.message);
  const unit=unitQ.data||{},moves=movQ.data||[],receives=recvQ.data||[],saleApprovals=saleQ.data||[],walkins=walkQ.data||[],txs=txQ.error?[]:(txQ.data||[]);
  const transferIds=[...new Set((itemQ.data||[]).map(x=>x.transfer_id).filter(Boolean))];
  let transfers=[];
  if(transferIds.length){const tq=await sb.from('stock_transfers').select('id,transfer_no,from_outlet,to_outlet,status,requested_at,sent_at,received_at,requested_by,approved_by,approved_at,notes').in('id',transferIds);if(tq.error)throw tq.error;transfers=tq.data||[];}
  const ids=[...new Set([...moves.map(x=>x.actor_user_id),...receives.flatMap(x=>[x.requested_by,x.reviewed_by]),...saleApprovals.flatMap(x=>[x.requested_by,x.reviewed_by]),...walkins.flatMap(x=>[x.requested_by,x.reviewed_by]),...txs.map(x=>x.sales_user_id),...transfers.flatMap(x=>[x.requested_by,x.approved_by])].filter(Boolean))];
  let people={};
  if(ids.length){const pq=await sb.from('team_profiles').select('user_id,name').in('user_id',ids);if(!pq.error)people=Object.fromEntries((pq.data||[]).map(p=>[p.user_id,p.name]));}
  const fmtDate=v=>v?new Date(v).toLocaleString('id-ID',{dateStyle:'medium',timeStyle:'short'}):'Belum tercatat';
  const who=v=>v?(people[v]||'User '+String(v).slice(0,8)):'Belum tercatat';
  const events=[];
  if(unit.created_at)events.push({at:unit.created_at,head:'Data unit dibuat',desc:'Outlet: '+(unit.outlet||'-')+' · Status saat ini: '+(unit.status||'-')+' · Modal: Rp'+Number(unit.cost||0).toLocaleString('id-ID'),actor:'Sumber: stock_units',note:'Waktu pembuatan record, bukan otomatis waktu barang diterima secara fisik.'});
  receives.forEach(x=>{events.push({at:x.requested_at,head:'Pengajuan penerimaan stok',desc:'Status saat diajukan: PENDING_APPROVAL',actor:'Diajukan: '+who(x.requested_by)});if(x.reviewed_at){const approved=String(x.status||'').toUpperCase()==='APPROVED';events.push({at:x.reviewed_at,head:approved?'Penerimaan stok disetujui':'Review penerimaan stok',desc:approved&&String(unit.status||'').toUpperCase()==='READY'?'PENDING_APPROVAL → APPROVED → READY':'PENDING_APPROVAL → '+(x.status||'-')+(x.review_note?' · '+x.review_note:''),actor:'Disetujui oleh: '+who(x.reviewed_by),note:approved?'Catatan transisi persetujuan stok. Waktu mengikuti reviewed_at dari database.':''});}});
  transfers.forEach(x=>{events.push({at:x.requested_at,head:'Mutasi diajukan '+(x.transfer_no||''),desc:(x.from_outlet||'-')+' → '+(x.to_outlet||'-')+' · '+(x.status||''),actor:'Diajukan: '+who(x.requested_by),note:x.notes||''});if(x.approved_at)events.push({at:x.approved_at,head:'Mutasi disetujui',desc:(x.from_outlet||'-')+' → '+(x.to_outlet||'-'),actor:'Disetujui: '+who(x.approved_by)});if(x.sent_at)events.push({at:x.sent_at,head:'Stok dikirim',desc:x.from_outlet||'-',actor:'Waktu pengiriman tercatat'});if(x.received_at)events.push({at:x.received_at,head:'Stok diterima',desc:x.to_outlet||'-',actor:'Waktu penerimaan tercatat'});});
  moves.filter(x=>String(x.movement_type||'').toUpperCase()!=='RECEIVE_APPROVED').forEach(x=>events.push({at:x.created_at,head:'Perubahan stok: '+(x.movement_type||'-'),desc:(x.from_status||'-')+' → '+(x.to_status||'-'),actor:'Petugas: '+who(x.actor_user_id),note:(x.note||'')+(x.source_type_snapshot?' · Sumber: '+x.source_type_snapshot:'' )}));
  [...saleApprovals,...walkins].forEach(x=>{events.push({at:x.requested_at,head:'Pengajuan closing',desc:'Harga jual: Rp'+Number(x.sale_price||0).toLocaleString('id-ID')+' · Status: '+(x.status||'-'),actor:'Diajukan: '+who(x.requested_by),note:x.customer_phone?'Pelanggan: '+x.customer_phone:''});if(x.reviewed_at)events.push({at:x.reviewed_at,head:'Review closing',desc:'Status: '+(x.status||'-')+(x.review_note?' · '+x.review_note:''),actor:'Diperiksa: '+who(x.reviewed_by)});});
  txs.forEach(x=>{events.push({at:x.sold_at||x.created_at,head:x.is_cancelled?'Transaksi penjualan dibatalkan':'Penjualan tercatat',desc:'Harga jual: Rp'+Number(x.sale_price||0).toLocaleString('id-ID')+' · Laba kotor: Rp'+Number(x.gross_profit||0).toLocaleString('id-ID'),actor:'Sales: '+who(x.sales_user_id),note:[x.customer_name,x.customer_phone,'Outlet sales: '+(x.sales_unit_outlet||x.outlet||'-'),'Pemilik stok: '+(x.stock_owner_outlet||'-'),'Penerima pembayaran: '+(x.payment_received_by_outlet||'-'),x.cancellation_reason].filter(Boolean).join(' · ')});});
  events.sort((a,b)=>new Date(b.at)-new Date(a.at));
  const card=e=>'<div class="lead" style="border-left:4px solid #16a36a;margin:10px 0"><b>'+esc(e.head)+'</b><div class="small">'+fmtDate(e.at)+'</div><div style="margin-top:5px">'+esc(e.desc||'')+'</div><div class="small" style="margin-top:4px">'+esc(e.actor||'')+'</div>'+(e.note?'<div class="small" style="margin-top:4px;color:#667085">'+esc(e.note)+'</div>':'')+'</div>';
  host.innerHTML='<div class="box"><b>'+esc(unit.imei_1||'IMEI tidak tercatat')+'</b><div class="small">'+esc(unit.outlet||'-')+' · Status sekarang: '+esc(unit.status||'-')+'</div><div class="small">Modal Rp'+Number(unit.cost||0).toLocaleString('id-ID')+' · Harga jual tertera Rp'+Number(unit.asking_price||0).toLocaleString('id-ID')+'</div></div><h3>Timeline Perjalanan Unit</h3><p class="small">Urut terbaru ke terlama. Setiap kejadian memakai timestamp dari tabel sumbernya. Data yang tidak tersedia tidak dibuat-buat.</p>'+(salesHistoryUnavailable?'<p class="small" style="color:#8a5a00">Rincian transaksi penjualan tidak ditampilkan untuk hak akses akun ini. Bagian histori stok lainnya tetap tersedia.</p>':'')+(events.map(card).join('')||'<p class="small">Belum ada histori yang tercatat untuk unit ini.</p>');
 }catch(e){console.error('[HM] Stock history load failed',e);host.innerHTML='<p style="color:#b42318">Gagal memuat histori: '+esc(e?.message||e)+'</p>';}
}
function hmNormalizePhone(v){return String(v||'').replace(/[^0-9]/g,'').replace(/^0+/,'');}
function hmSalesAreaForOutlet(value){
 const n=String(value||'').trim().toLowerCase();
 if(['majesty plaza iphone','hello majesty bali','plaza refill'].includes(n))return 'Hello Majesty Bali';
 if(['majesty refill phone','majesty space','majesty cell','majesty gadget','majesty store','hello majesty jatim','refill engine nongkojajar'].includes(n))return 'Hello Majesty Jatim';
 return '';
}
async function openSalesReport(){
 const isAdminFinance=hmInventoryHasAnyRole('ADMIN FINANCE','ADMIN FINANCE MAJESTY CELL');
 const x=await sb.rpc('get_sales_report_rows');
 if(x.error)throw x.error;
 const rows=Array.isArray(x.data)?x.data:[];
 window.hmSalesReportTargets=[];
 try{const now=new Date(),monthStartKey=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')+'-01';const targetResult=await sb.from('monthly_outlet_targets').select('outlet,target_scope,closing_target,nominal_target').eq('month_start',monthStartKey).eq('active',true);if(!targetResult.error)window.hmSalesReportTargets=targetResult.data||[];}catch(targetError){console.warn('[HM] Sales report targets unavailable:',targetError);}
 const stockIds=[...new Set(rows.map(r=>r.stock_unit_id).filter(Boolean))];
 let stocks=[],peopleMap={},productMap={},leadMap={},teamMembersMap={};

 // Data utama transaksi adalah wajib. Data produk/Sales/lead/tim pendamping hanya pelengkap.
 // Keterlibatan Sales diambil dari tabel transaksi yang sudah dipakai saat perhitungan komisi.
 try{
   const transactionIds=rows.map(r=>r.id).filter(Boolean);
   const [stockRes,peopleRes,teamRes]=await Promise.all([
     stockIds.length?sb.from('stock_units').select('id,product_id,color,imei_1,imei_2,grade,battery_health').in('id',stockIds):Promise.resolve({data:[]}),
     transactionIds.length?sb.rpc('get_sales_report_people',{p_transaction_ids:transactionIds}):Promise.resolve({data:[]}),
     transactionIds.length?sb.rpc('get_sales_report_team_members',{p_transaction_ids:transactionIds}):Promise.resolve({data:[]})
   ]);
   if(!stockRes.error)stocks=stockRes.data||[];
   if(!peopleRes.error)peopleMap=Object.fromEntries((peopleRes.data||[]).map(p=>[p.transaction_id,p]));
   if(!teamRes.error&&(teamRes.data||[]).length){
     (teamRes.data||[]).forEach(m=>{
       const name=String(m.name||'').trim();
       if(name){
         if(!teamMembersMap[m.sale_id])teamMembersMap[m.sale_id]=[];
         teamMembersMap[m.sale_id].push(name);
       }
     });
     Object.keys(teamMembersMap).forEach(id=>{
       teamMembersMap[id]=[...new Set(teamMembersMap[id])].filter(name=>name!==peopleMap[id]?.sales_name);
     });
   }else if(teamRes.error){
     console.warn('[HM] Sales report team members unavailable:',teamRes.error);
   }
 }catch(e){console.warn('[HM] Sales report enrichment skipped:',e);}

 const productIds=[...new Set(stocks.map(s=>s.product_id).filter(Boolean))];
 if(productIds.length){
   try{
     const productRes=await sb.from('product_master').select('id,product,variant').in('id',productIds);
     if(!productRes.error)productMap=Object.fromEntries((productRes.data||[]).map(p=>[p.id,p]));
   }catch(e){console.warn('[HM] Product enrichment skipped:',e);}
 }

 const attributionIds=[...new Set(rows.flatMap(r=>[r.facilitator_user_id,r.content_creator_user_id,r.sales_user_id,r.hunter_user_id,r.checker_user_id,...(Array.isArray(r.hunter_user_ids)?r.hunter_user_ids:[]),...(Array.isArray(r.checker_user_ids)?r.checker_user_ids:[])]).filter(x=>x&&typeof x==='string'&&/^[0-9a-f-]{36}$/i.test(x)))];
 let attributionNames={};
 if(attributionIds.length){try{const ar=await sb.rpc('get_sales_report_attribution_names',{p_transaction_ids:rows.map(r=>r.id).filter(Boolean)});if(!ar.error)attributionNames=Object.fromEntries((ar.data||[]).map(p=>[String(p.user_id),p.name]));else console.warn('[HM] Attribution names RPC unavailable:',ar.error);}catch(e){console.warn('[HM] Attribution names unavailable:',e);}}
 const attrName=id=>id?(attributionNames[String(id)]||'Tidak Ada'):'Tidak Ada';
 const attrNames=ids=>(Array.isArray(ids)?ids:ids?[ids]:[]).map(attrName).join(', ')||'Tidak Ada';
 const paymentMethodIds=[...new Set(rows.map(r=>r.finance_payment_method_id).filter(Boolean))];
 let paymentMethodNames={};
 if(paymentMethodIds.length){
   try{
     const paymentMethodRes=await sb.from('payment_methods').select('id,name,code').in('id',paymentMethodIds);
     if(!paymentMethodRes.error)paymentMethodNames=Object.fromEntries((paymentMethodRes.data||[]).map(p=>[String(p.id),p.name||p.code||'']));
     else console.warn('[HM] Sales report payment methods unavailable:',paymentMethodRes.error);
   }catch(e){console.warn('[HM] Sales report payment methods lookup skipped:',e);}
 }
 const stockMap=Object.fromEntries(stocks.map(s=>[s.id,s]));
 window.hmSalesReportRows=rows.map(r=>{
   const st=stockMap[r.stock_unit_id]||{},pm=productMap[st.product_id]||{},lead=leadMap[hmNormalizePhone(r.customer_phone)]||null;
   return {
     ...r,
     area:hmSalesAreaForOutlet(r.outlet),
     display_stock_location:r.stock_location_outlet||r.stock_outlet||r.stock_owner_outlet||r.stockist_outlet||r.outlet||'-',
     display_stock_owner:r.stock_owner_outlet||r.stock_owner||r.stockist_name||r.owner_name||'-',
     display_payment_method:r.payment_method||r.payment_type||r.payment_channel||paymentMethodNames[String(r.finance_payment_method_id)]||'-',
     display_payment_status:r.payment_status||r.payment_state||r.finance_status||'-',
     display_payment_receiver:r.payment_received_by_outlet||r.payment_received_by||'-',
     display_facilitator:attrName(r.facilitator_user_id),
     display_content_creator:attrName(r.content_creator_user_id),
     display_hunter:attrNames(r.hunter_user_ids?.length?r.hunter_user_ids:r.hunter_user_id),
     display_checker:attrNames(r.checker_user_ids?.length?r.checker_user_ids:r.checker_user_id),
     display_product:[st.product||pm.product||r.product_name||'Produk tidak ditemukan',st.variant||pm.variant].filter(Boolean).join(' — '),
     display_product_details:[st.color?'Warna: '+st.color:'',st.grade?'Grade: '+st.grade:'',st.battery_health?'BH: '+st.battery_health:'',st.imei_1?'IMEI: '+String(st.imei_1).trim():'',st.imei_2?'IMEI 2: '+String(st.imei_2).trim():''].filter(Boolean).join(' • '),
     display_cs:r.customer_source==='WALK-IN'?'Walk-In':(r.lead_id?(r.cs_closing||r.cs_pic||peopleMap[r.id]?.cs_name||lead?.cs||lead?.cs_claimed_by||'-'):(peopleMap[r.id]?.cs_name||r.cs_closing||lead?.cs||lead?.cs_claimed_by||'-')),
     display_sales:peopleMap[r.id]?.sales_name||r.sales_closing||'-',
     display_sales_invited:(teamMembersMap[r.id]||[]).join(', ')
   };
 });
 // Area laporan mengikuti organisasi operasional; nama outlet fisik tetap tampil di rincian transaksi.
 window.hmSalesReportAreas=['Hello Majesty Bali','Hello Majesty Jatim'];
 const profileArea=hmSalesAreaForOutlet(profile?.outlet);
 window.hmSalesReportArea=profile?.is_management?(window.hmSalesReportArea||'ALL'):(profileArea||'ALL');
 if(window.hmSalesReportArea!=='ALL'&&!window.hmSalesReportAreas.includes(window.hmSalesReportArea))window.hmSalesReportArea=profileArea||'ALL';
 window.hmSalesReportPeriod='MONTH';
 // Filter outlet selalu dimulai dari Semua Outlet saat laporan dibuka.
 window.hmSalesReportOutlet='ALL';
 inventoryView='sales';
 const panel=$('inventoryPanel');if(panel)panel.classList.remove('hidden');
 const btn=$('inventoryDashboardBtn');if(btn)btn.textContent='✖ Tutup Laporan Penjualan';
 renderInventorySalesReport();
}

function buildSalesReportData(){
 const rows=window.hmSalesReportRows||[],area=window.hmSalesReportArea||'ALL',outlet=window.hmSalesReportOutlet||'ALL';
 const areaRows=area==='ALL'?rows:rows.filter(r=>r.area===area);
 const filtered=outlet==='ALL'?areaRows:areaRows.filter(r=>String(r.outlet||'')===outlet);
 const now=new Date(),y=now.getFullYear(),m=now.getMonth();
 const isToday=r=>{const z=new Date(r.sold_at);return z.getFullYear()===y&&z.getMonth()===m&&z.getDate()===now.getDate()};
 const isMonth=r=>{const z=new Date(r.sold_at);return z.getFullYear()===y&&z.getMonth()===m};
 const calc=list=>({rows:list,total:list.reduce((a,r)=>a+Number(r.sale_price||0)-Number(r.discount||0),0),profit:list.reduce((a,r)=>a+Number(r.gross_profit||0),0)});
 return {today:calc(filtered.filter(isToday)),month:calc(filtered.filter(isMonth))};
}
function renderInventorySalesReport(){
 let body=$('inventoryBody');
 if(!body){const panel=$('inventoryPanel');if(!panel)return;panel.innerHTML='<div id="inventoryBody"></div>';body=$('inventoryBody');}
 const canViewProfit=!hmInventoryHasRole('MITRA STOCKIST');
 const lockedArea=profile?.is_management?null:(hmSalesAreaForOutlet(profile?.outlet)||'ALL');
 const areas=window.hmSalesReportAreas||['Hello Majesty Bali','Hello Majesty Jatim'],available=lockedArea?[lockedArea]:['ALL',...areas];
 const options=available.map(a=>'<option value="'+esc(a)+'" '+(a===(window.hmSalesReportArea||'ALL')?'selected':'')+'>'+esc(a==='ALL'?'Semua Area':a)+'</option>').join('');
 const areaRows=(window.hmSalesReportRows||[]).filter(r=>(window.hmSalesReportArea||'ALL')==='ALL'||r.area===window.hmSalesReportArea);
 const outletNames=[...new Set(areaRows.map(r=>String(r.outlet||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'id'));
 const selectedOutlet=window.hmSalesReportOutlet||'ALL';
 const outletOptions=['<option value="ALL" '+(selectedOutlet==='ALL'?'selected':'')+'>Semua Outlet</option>',...outletNames.map(o=>'<option value="'+esc(o)+'" '+(o===selectedOutlet?'selected':'')+'>'+esc(o)+'</option>')].join('');
 const d=buildSalesReportData();
 const period=window.hmSalesReportPeriod||'TODAY',x=d[period==='MONTH'?'month':'today'];
 const areaSequenceRows=(window.hmSalesReportRows||[]).filter(r=>(window.hmSalesReportArea||'ALL')==='ALL'||r.area===window.hmSalesReportArea).filter(r=>{const z=new Date(r.sold_at),n=new Date();return z.getFullYear()===n.getFullYear()&&z.getMonth()===n.getMonth();}).slice().sort((a,b)=>new Date(a.sold_at)-new Date(b.sold_at));
 const sequenceById=new Map(areaSequenceRows.map((r,i)=>[String(r.id),i+1]));
 const targetRows=window.hmSalesReportTargets||[];
 const target=targetRows.find(t=>String(t.outlet||'').trim().toLowerCase()===String(window.hmSalesReportArea||'').trim().toLowerCase()&&String(t.target_scope||'').toUpperCase()==='REGION');
 const targetClosing=Number(target?.closing_target||0),targetProfit=Number(target?.nominal_target||0);
 const closingProgress=areaSequenceRows.length,profitProgress=areaSequenceRows.reduce((s,r)=>s+Number(r.gross_profit||0),0);
 body.innerHTML='<div class="box"><h3 style="margin-top:0">📊 REPORT PENJUALAN</h3>'+
 '<label>Area</label><select id="hmSalesReportArea" '+(lockedArea?'disabled':'')+' onchange="changeSalesReportArea(this.value)">'+options+'</select>'+
 '<label style="display:block;margin-top:10px">Outlet</label><select id="hmSalesReportOutlet" onchange="changeSalesReportOutlet(this.value)">'+outletOptions+'</select>'+
 '<div class="row" style="margin:12px 0;gap:8px;flex-wrap:wrap"><button type="button" onclick="window.hmShareSalesReportSummary&&window.hmShareSalesReportSummary()">📲 Kirim Rekap ke WhatsApp</button></div>'+
 '<div class="small">Area aktif: <b>'+esc((window.hmSalesReportArea||'ALL')==='ALL'?'Semua Area':window.hmSalesReportArea)+'</b> • Outlet aktif: <b>'+esc(selectedOutlet==='ALL'?'Semua Outlet':selectedOutlet)+'</b></div>'+
 '<div class="stats" style="margin-top:8px">'+invStat('Unit Closing',x.rows.length)+(targetClosing?invStat('Target Closing',closingProgress+' / '+targetClosing):'')+invStat('Omzet',x.total)+(canViewProfit?invStat('Modal',x.rows.reduce((s,r)=>s+Number(r.cost||0),0))+invStat('Laba',x.profit)+(targetProfit?invStat('Target Laba',profitProgress+' / Rp'+targetProfit.toLocaleString('id-ID')):''):'')+'</div>'+
 (x.rows.length?x.rows.slice().sort((a,b)=>new Date(a.sold_at)-new Date(b.sold_at)).map((r,index)=>'<div class="lead"><div class="row" style="justify-content:space-between"><b>'+esc(r.display_product||'-')+'</b><span>'+new Date(r.sold_at).toLocaleString('id-ID')+'</span></div><div class="small"><b>Closing Area ke-'+(sequenceById.get(String(r.id))||index+1)+'</b> · '+esc(r.area||'-')+'</div>'+(r.display_product_details?'<div class="small" style="margin-top:4px">🔎 '+esc(r.display_product_details)+'</div>':'')+(String(r.customer_source||'').trim().toUpperCase().replace(/[ _]/g,'-')==='WALK-IN'?'':'<div class="small">Fasilitator: <b>'+esc(r.display_facilitator)+'</b> · Content Creator: <b>'+esc(r.display_content_creator)+'</b></div>')+'<div class="small">CS: <b>'+esc(r.display_cs||'Tidak Ada')+'</b> · Sales: <b>'+esc(r.display_sales||'Tidak Ada')+'</b></div><div class="small">🤝 Sales Pendamping: <b>'+esc(r.display_sales_invited||'Tidak Ada')+'</b></div><div class="small">🏹 Hunter: <b>'+esc(r.display_hunter)+'</b> · 🔎 Checker: <b>'+esc(r.display_checker)+'</b></div>'+'<div class="small">Sumber: '+(r.customer_source==='WALK-IN'?'🚶 WALK-IN':'📱 DIGITAL')+'</div><div>Modal Rp'+Number(r.cost||0).toLocaleString('id-ID')+' · Harga jual Rp'+(Number(r.sale_price||0)-Number(r.discount||0)).toLocaleString('id-ID')+' · <b>Laba Rp'+Number(r.gross_profit||0).toLocaleString('id-ID')+'</b></div><div class="small">Pembayaran: '+esc(r.display_payment_method||'-')+' · Status: '+esc(r.display_payment_status||'-')+' · Penerima: '+esc(r.display_payment_receiver||'-')+'</div>'+'<button class="success" style="margin-top:8px;margin-right:6px" onclick="window.hmShareSingleSalesTransactionV2&&window.hmShareSingleSalesTransactionV2(&quot;'+r.id+'&quot;)">📲 Report Unit Ini ke WhatsApp</button>'+(profile?.is_management?'<button class="secondary" style="margin-top:8px" onclick="openSalesTransactionEdit(&quot;'+r.id+'&quot;)">✏️ Edit Transaksi</button>':'')+'</div>').join(''):'<p class="small">Belum ada penjualan pada periode ini.</p>')+'</div>';
}
async function openSalesTransactionEdit(id){
 if(!profile?.is_management)return alert('Hanya Management yang dapat mengedit transaksi penjualan.');
 const r=(window.hmSalesReportRows||[]).find(x=>String(x.id)===String(id));
 if(!r)return alert('Data transaksi tidak ditemukan. Muat ulang Laporan Penjualan.');
 $('mt').textContent='✏️ Edit Transaksi Penjualan';
 $('mb').innerHTML='<div class="lead"><b>'+esc(r.display_product||'Produk')+'</b><div class="small">Outlet: '+esc(r.outlet||'-')+' • Tanggal: '+new Date(r.sold_at).toLocaleDateString('id-ID')+'</div><div class="small">Harga jual saat ini: <b>Rp'+Number(r.sale_price||0).toLocaleString('id-ID')+'</b></div><div class="small">Modal saat ini: Rp'+Number(r.cost||0).toLocaleString('id-ID')+' • Diskon: Rp'+Number(r.discount||0).toLocaleString('id-ID')+'</div><div class="small">Laba saat ini: Rp'+Number(r.gross_profit||0).toLocaleString('id-ID')+'</div></div><label>Harga jual baru (Rp)</label><input id="hmEditSalePrice" type="number" min="1" step="1" value="'+Number(r.sale_price||0)+'" style="width:100%;margin:6px 0 12px"><label>Modal / Harga beli baru (Rp)</label><input id="hmEditSaleCost" type="number" min="0" step="1" value="'+Number(r.cost||0)+'" style="width:100%;margin:6px 0 12px"><label>Catatan koreksi (opsional)</label><textarea id="hmEditSaleNote" rows="2" placeholder="Alasan perubahan harga jual atau modal" style="width:100%"></textarea><div class="notice" style="margin-top:10px">Laba dihitung ulang dari harga jual − diskon − modal. Komisi CS/Checker dan komisi mitra yang belum dibayar disesuaikan. Transaksi dengan komisi terkait yang sudah dibayar ditolak untuk mencegah selisih. Accurate tidak diubah otomatis; koreksi Accurate dilakukan manual.</div><div class="row" style="justify-content:flex-end;margin-top:12px"><button class="secondary" onclick="closeModal()">Batal</button><button class="success" onclick="saveSalesTransactionPrice(&quot;'+r.id+'&quot;)">Simpan Perubahan</button></div>';
 $('modal').classList.remove('hidden');
}
async function saveSalesTransactionPrice(id){
 if(!profile?.is_management)return alert('Hanya Management yang dapat mengedit transaksi penjualan.');
 const price=Number($('hmEditSalePrice')?.value),cost=Number($('hmEditSaleCost')?.value);
 if(!Number.isFinite(price)||price<=0)return alert('Masukkan harga jual yang valid.');
 if(!Number.isFinite(cost)||cost<0)return alert('Masukkan modal yang valid (minimal Rp0).');
 const r=(window.hmSalesReportRows||[]).find(x=>String(x.id)===String(id));
 if(!r)return alert('Data transaksi tidak ditemukan.');
 const profit=price-Number(r.discount||0)-cost;
 const note=$('hmEditSaleNote')?.value||null;
 if(!confirm('Simpan perubahan transaksi?\\nHarga jual: Rp'+price.toLocaleString('id-ID')+'\\nModal: Rp'+cost.toLocaleString('id-ID')+'\\nLaba baru: Rp'+profit.toLocaleString('id-ID')+'.\\n\\nLaba dan komisi yang belum dibayar akan dihitung ulang.'))return;
 const buttons=[...document.querySelectorAll('#mb button')];buttons.forEach(b=>b.disabled=true);
 try{
  const result=await sb.rpc('update_sales_transaction_financials',{p_sale_id:id,p_new_sale_price:price,p_new_cost:cost,p_note:note});
  if(result.error)throw result.error;
  const data=result.data||{};
  const updatedPrice=Number(data.new_sale_price??price),updatedCost=Number(data.new_cost??cost),updatedProfit=Number(data.new_profit??profit);
  window.hmSalesReportRows=(window.hmSalesReportRows||[]).map(row=>String(row.id)===String(id)?{...row,sale_price:updatedPrice,cost:updatedCost,gross_profit:updatedProfit}:row);
  closeModal();
  renderInventorySalesReport();
  if(window.__hmStockOutCorrectionActive&&typeof window.loadStockOutReport==='function'){
   window.__hmStockOutCorrectionActive=false;
   await window.loadStockOutReport();
  }
  alert('Transaksi berhasil diperbarui.\\nHarga jual: Rp'+updatedPrice.toLocaleString('id-ID')+'\\nModal: Rp'+updatedCost.toLocaleString('id-ID')+'\\nLaba baru: Rp'+updatedProfit.toLocaleString('id-ID')+'\\n\\nCatatan: jika transaksi sudah tersinkron ke Accurate, lakukan koreksi manual di Accurate.');
 }catch(e){
  buttons.forEach(b=>b.disabled=false);
  alert('Gagal mengubah transaksi: '+(e?.message||e));
 }
}
window.openSalesTransactionEdit=openSalesTransactionEdit;
window.saveSalesTransactionPrice=saveSalesTransactionPrice;
function changeSalesReportArea(area){
 if(!profile?.is_management)return;
 window.hmSalesReportArea=(window.hmSalesReportAreas||[]).includes(area)?area:'ALL';
 window.hmSalesReportOutlet='ALL';
 renderInventorySalesReport();
}
function changeSalesReportOutlet(outlet){
 const rows=window.hmSalesReportRows||[];
 const area=window.hmSalesReportArea||'ALL';
 const areaRows=area==='ALL'?rows:rows.filter(r=>r.area===area);
 const valid=[...new Set(areaRows.map(r=>String(r.outlet||'').trim()).filter(Boolean))];
 window.hmSalesReportOutlet=outlet==='ALL'||valid.includes(outlet)?outlet:'ALL';
 renderInventorySalesReport();
}
function showSalesReportPeriod(period){
 window.hmSalesReportPeriod=period==='MONTH'?'MONTH':'TODAY';
 if(window.hmSalesReportRows)renderInventorySalesReport();
}
window.renderInventory=renderInventory;
window.refreshInventory=refreshInventory;
try{hmApplyProductMasterAccess();}catch(_e){}


/* HM STOCK AI — contextual Tanya AI */
(function(){
  const _hmOriginalOpenProductDetail = window.openProductDetail;
  function stockAIContext(s){
    const canInternal = !!profile?.is_management || !!inventoryCanFacilitator || hmInventoryHasRole('FASILITATOR');
    return {
      stock_id:s?.id||'',
      product:s?.product||'',
      variant:s?.variant||'',
      color:s?.color||'',
      category:s?.category||'',
      status:s?.status||'',
      outlet:s?.outlet||'',
      grade:s?.grade||null,
      battery_health:s?.battery_health??null,
      condition:s?.condition||null,
      completeness:s?.completeness||null,
      minus:s?.minus||null,
      asking_price:s?.asking_price??null,
      cost:canInternal?(s?.cost??null):null,
      imei_1:canInternal?(s?.imei_1||null):null,
      imei_2:canInternal?(s?.imei_2||null):null
    };
  }
  window.openStockAI=function(stockId){
    const s=inventoryStock.find(x=>x.id===stockId);
    if(!s)return alert('Data stock tidak ditemukan.');
    const ctx=stockAIContext(s);
    $('mt').textContent='🤖 Tanya AI — '+[s.product,s.variant,s.color].filter(Boolean).join(' — ');
    $('mb').innerHTML=
      '<div class="notice"><b>Konteks Stock:</b> '+esc(s.product||'-')+' • '+esc(s.variant||'-')+' • '+esc(s.color||'-')+'<br><span class="small">'+esc(invCategory(s.category)||s.category||'-')+' • Status: '+esc(s.status||'-')+'</span></div>'+
      '<label>Pertanyaan</label>'+
      '<textarea id="stockAIQuestion" rows="4" placeholder="Contoh: Bagaimana cara menawarkan produk ini ke customer?"></textarea>'+
      '<div class="small" style="margin-top:6px">AI menggunakan konteks stock yang sedang dibuka dan mengikuti kewenangan role Anda.</div>'+
      '<button id="stockAIAskBtn" class="success" style="margin-top:10px" onclick="askStockAI(\''+String(stockId).replace(/'/g,"\\'")+'\')">🤖 Tanya AI</button>'+
      '<div id="stockAIAnswer" class="box hidden" style="white-space:pre-wrap;margin-top:12px"></div>';
    const agePanel=document.getElementById('hmMenuPanel');
   const ageBody=document.getElementById('hmMenuPanelBody');
   const ageTitle=document.getElementById('hmMenuPanelTitle');
   const legacyModal=$('modal');
   if(agePanel&&ageBody){
    if(ageTitle)ageTitle.textContent='⏳ UMUR STOCK';
    ageBody.replaceChildren(...Array.from($('mb').childNodes));
    if(legacyModal)legacyModal.classList.add('hidden');
    agePanel.classList.remove('hidden');
    agePanel.scrollIntoView({behavior:'smooth',block:'start'});
   }else if(legacyModal){
    legacyModal.classList.remove('hidden');
   }
    setTimeout(()=>$('stockAIQuestion')?.focus(),50);
  };
  window.askStockAI=async function(stockId){
    const q=String($('stockAIQuestion')?.value||'').trim();
    if(!q)return alert('Pertanyaan wajib diisi.');
    const btn=$('stockAIAskBtn'),out=$('stockAIAnswer');
    if(btn)btn.disabled=true;
    if(out){out.classList.remove('hidden');out.textContent='AI sedang menganalisis...';}
    const s=inventoryStock.find(x=>x.id===stockId);
    if(!s){if(out)out.textContent='Stock tidak ditemukan.';if(btn)btn.disabled=false;return;}
    const ctx=stockAIContext(s);
    const contextText='KONTEKS STOCK HELLO MAJESTY (gunakan hanya untuk menjawab pertanyaan user): '+JSON.stringify(ctx)+'\n\nPERTANYAAN USER: '+q;
    const payload={
      question:contextText,
      profile:{name:profile?.name||'',role:hmInventoryActiveRoles().join(' + '),outlet:profile?.outlet||'',is_management:!!profile?.is_management},
      lead:null
    };
    try{
      const x=await sb.functions.invoke('hello-majesty-ai-openai',{body:payload});
      if(x.error){
        let detail=x.error?.message||String(x.error);
        try{if(x.error?.context){const t=await x.error.context.text();detail=t||detail;}}catch(_e){}
        throw new Error(detail);
      }
      const answer=x.data?.answer||'AI tidak memberikan jawaban.';
      if(out)out.textContent=answer;
      const input=$('stockAIQuestion');if(input)input.value='';
    }catch(e){
      if(out)out.textContent='AI belum dapat digunakan.\n\n'+(e?.message||e);
    }finally{if(btn)btn.disabled=false;}
  };
  window.openProductDetail=function(id){
    if(typeof _hmOriginalOpenProductDetail==='function')_hmOriginalOpenProductDetail(id);
    const s=inventoryStock.find(x=>x.id===id);
    const body=$('mb');
    if(!s||!body)return;
    const exists=body.querySelector('[data-hm-stock-ai]');
    if(exists)return;
    const box=document.createElement('div');
    box.setAttribute('data-hm-stock-ai','1');
    box.style.marginTop='12px';
    box.innerHTML='<button class="success" style="width:100%" type="button" onclick="openStockAI(\''+String(id).replace(/'/g,"\\'")+'\')">🤖 Tanya AI tentang Produk Ini</button>';
    body.appendChild(box);
  };
})();
/* HM GLOBAL INVENTORY API */
window.openInventoryDashboard=openInventoryDashboard;
window.hmApplyProductMasterAccess=hmApplyProductMasterAccess;
window.openInventorySection=openInventorySection;
window.renderInventory=renderInventory;
window.openSalesReport=openSalesReport;
window.openStockOut=openStockOut;
window.confirmStockOut=confirmStockOut;

setInterval(hmRestoreStockCardActions,1500);

window.openStockAgeReport=async function(){
 const currentProfile=window.profile||window.currentProfile||{};
 const role=String(currentProfile.role||'').trim().toUpperCase().replace(/_/g,' ');
 const isManagement=!!currentProfile.is_management||role==='MANAGEMENT'||role==='DIVISI';
 const isFacilitator=role==='FASILITATOR'||!!inventoryCanFacilitator||!!window.hmCanFacilitator;
 if(!isManagement&&!isFacilitator)throw new Error('Menu Umur Stock hanya dapat diakses Management dan Fasilitator.');
 try{
  await loadInventoryData();
  const now=new Date();
  const eligible=(inventoryStock||[]).filter(s=>String(s.status||'').trim().toUpperCase()==='READY');
  const rows=eligible.map(s=>{
   const raw=s.received_at||s.created_at||s.stock_in_at||null;
   const date=raw?new Date(raw):null;
   const valid=date&&!Number.isNaN(date.getTime());
   const days=valid?Math.max(0,Math.floor((now-date)/(24*60*60*1000))):null;
   const bucket=days===null?'Tanggal tidak tersedia':days<=7?'0–7 hari':days<=30?'8–30 hari':days<=90?'31–90 hari':'>90 hari';
   return {...s,_ageDays:days,_ageBucket:bucket,_receivedDate:valid?date:null};
  });
  const buckets=['0–7 hari','8–30 hari','31–90 hari','>90 hari','Tanggal tidak tersedia'];
  const count=b=>rows.filter(x=>x._ageBucket===b).length;
  const avg=rows.filter(x=>x._ageDays!==null);
  const average=avg.length?Math.round(avg.reduce((n,x)=>n+x._ageDays,0)/avg.length):0;
  const rp=n=>Number(n||0).toLocaleString('id-ID');
  const over7=rows.filter(x=>x._ageDays!==null&&x._ageDays>7).length;
  const over30=rows.filter(x=>x._ageDays!==null&&x._ageDays>30).length;
  const summary='<div class="stats" style="margin:10px 0">'+invStat('Total Stock Aktif',rows.length)+invStat('Umur Rata-rata',average+' hari')+invStat('Di atas 7 hari',over7)+invStat('Di atas 30 hari',over30)+'</div>';
  const distribution='<div class="box"><b>📊 Sebaran Umur Stock</b><div class="small">Ketuk kelompok umur untuk memfilter daftar unit di bawah.</div>'+buckets.map(b=>'<button type="button" data-age-filter="'+esc(b)+'" onclick="window.hmFilterStockAge(\''+b+'\')" style="width:100%;display:flex;justify-content:space-between;gap:10px;padding:11px 12px;margin-top:7px;text-align:left;border:1px solid #cbd5e1;border-radius:10px;background:#f8fafc;color:#172033"><span>'+esc(b)+'</span><b>'+rp(count(b))+' unit ›</b></button>').join('')+'</div>';
  const outletNames=[...new Set(rows.map(x=>String(x.outlet||'Tidak diketahui')))].sort();
  const outletHtml=outletNames.map(o=>{
   const list=rows.filter(x=>String(x.outlet||'Tidak diketahui')===o);
   const over7=list.filter(x=>x._ageDays!==null&&x._ageDays>7).length;
   const over30=list.filter(x=>x._ageDays!==null&&x._ageDays>30).length;
   return '<div class="lead"><b>'+esc(o)+'</b><div class="small">Total '+list.length+' unit • Di atas 7 hari: '+over7+' unit • Di atas 30 hari: '+over30+' unit</div></div>';
  }).join('');
  const sortedRows=rows.slice().sort((a,b)=>(b._ageDays??-1)-(a._ageDays??-1));
  const detail=sortedRows.map((s,i)=>{
   const product=[s.product,s.variant,s.color].filter(Boolean).join(' — ')||'Produk';
   const received=s._receivedDate?s._receivedDate.toLocaleDateString('id-ID'):'Tanggal tidak tersedia';
   const age=s._ageDays===null?'Tidak diketahui':rp(s._ageDays)+' hari';
   const waText='📦 KOORDINASI UMUR STOCK — HELLO MAJESTY\n\nProduk: '+product+'\nUmur stock: '+age+'\nOutlet: '+(s.outlet||'-')+'\nStatus: '+(s.status||'-')+'\nTanggal masuk: '+received+'\n\nMohon koordinasi tindak lanjut untuk unit ini. Terima kasih.';
   return '<div class="lead" data-age-row="'+esc(s._ageBucket)+'"><div class="row" style="justify-content:space-between;gap:8px"><b>'+String(i+1).padStart(2,'0')+'. '+esc(product)+'</b><b>'+ (s._ageDays===null?'—':rp(s._ageDays)+' hari')+'</b></div><div class="small">Outlet: <b>'+esc(s.outlet||'-')+'</b> • Status: '+esc(s.status||'-')+'</div><div class="small">Masuk: '+received+' • Umur: '+esc(s._ageBucket)+'</div><button type="button" class="secondary" style="margin-top:10px;width:100%" data-wa-text="'+esc(waText)+'" onclick="window.hmShareStockAgeToWhatsApp(this)">🟢 Kirim ke WA</button></div>';
  }).join('');
  window.hmShareStockAgeToWhatsApp=async function(button){
   const message=button?.getAttribute('data-wa-text')||'';
   if(!message)return;
   try{
    if(navigator.share){await navigator.share({text:message});}
    else{window.open('https://wa.me/?text='+encodeURIComponent(message),'_blank','noopener');}
   }catch(err){
    if(err?.name!=='AbortError'){
     try{window.open('https://wa.me/?text='+encodeURIComponent(message),'_blank','noopener');}
     catch(_){alert('Tidak dapat membuka WhatsApp. Silakan coba lagi.');}
    }
   }
  };
  $('mt').textContent='⏳ UMUR STOCK';
  $('mb').innerHTML='<div class="box"><div class="small">Usia dihitung dari tanggal penerimaan stock sampai hari ini. Stock SOLD tidak dihitung.</div>'+summary+'</div>'+distribution+'<div class="box"><b>🏬 Umur Stock per Outlet</b>'+(outletHtml||'<p class="small">Belum ada stock aktif.</p>')+'</div><div class="box"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><b>📦 Rincian Unit Stock</b><button type="button" class="secondary" onclick="window.hmFilterStockAge(null)">Tampilkan Semua</button></div><div id="hmStockAgeFilterLabel" class="small" style="margin:7px 0">Menampilkan semua '+rows.length+' unit</div><div id="hmStockAgeRows">'+(detail||'<p class="small">Belum ada stock aktif.</p>')+'</div></div>';
  window.hmFilterStockAge=function(bucket){
   const root=document.getElementById('hmMenuPanelBody')||$('mb');if(!root)return;
   const items=root.querySelectorAll('[data-age-row]');
   let shown=0;
   items.forEach(el=>{const match=!bucket||el.getAttribute('data-age-row')===bucket;el.style.display=match?'':'none';if(match)shown++;});
   const label=$('hmStockAgeFilterLabel');if(label)label.textContent=bucket?'Filter: '+bucket+' • '+shown+' unit':'Menampilkan semua '+shown+' unit';
   root.querySelectorAll('[data-age-filter]').forEach(btn=>{const active=!!bucket&&btn.getAttribute('data-age-filter')===bucket;btn.style.background=active?'#dbeafe':'#f8fafc';btn.style.borderColor=active?'#2563eb':'#cbd5e1';btn.style.fontWeight=active?'700':'400';});
   const section=$('hmStockAgeRows');if(section)section.scrollIntoView({behavior:'smooth',block:'nearest'});
  };
  $('modal').classList.remove('hidden');
 }catch(e){alert('Gagal memuat Umur Stock: '+(e?.message||e));}
};

async function hmOpenCentralStockFinancial(){
 const t=document.getElementById('mt'),b=document.getElementById('mb');
 if(!t||!b)throw new Error('Panel Central Stock belum siap.');
 if(!profile?.is_management&&!hmInventoryHasAnyRole('MANAGEMENT','DIVISI','DEVELOPER','DEVELOPER APLIKASI'))throw new Error('Menu ini khusus Management.');
 t.textContent='🏦 Central Stock Financial Control';
 b.innerHTML='<div class="box"><b>Memuat laporan Central Stock...</b><div class="small">Kewajiban, settlement, transaksi penjualan, dan riwayat perpindahan stok.</div></div>';
 $('modal').classList.remove('hidden');
 const money=v=>'Rp'+Number(v||0).toLocaleString('id-ID');
 let ob,sd,tr,ev;
 try{
  [ob,sd,tr,ev]=await Promise.all([
   sb.from('central_stock_obligation_summary').select('*').order('unit_name'),
   sb.from('central_stock_settlement_detail').select('*').order('created_at',{ascending:false}),
   sb.from('stock_transfers').select('id,transfer_no,status,transfer_type,ownership_from,ownership_to,settlement_id,requested_at,notes,from_outlet,to_outlet').or('from_outlet.eq.Central Stock,to_outlet.eq.Central Stock').order('requested_at',{ascending:false}).limit(100),
   sb.from('central_stock_financial_events').select('id,transfer_id,event_type,event_date,from_entity,to_entity,counterparty,settlement_direction,transaction_value,cost_basis,direct_cost,gross_profit,settlement_status,notes').order('event_date',{ascending:false}).limit(200)
  ]);
 }catch(err){
  const message=String(err?.message||err||'Kesalahan jaringan tidak diketahui');
  b.innerHTML='<div class="box"><b style="color:#b42318">Gagal memuat data utama Central Stock</b><div class="small" style="margin-top:8px">'+esc(message)+'</div><button type="button" class="success" onclick="hmOpenCentralStockFinancial()" style="margin-top:12px">Coba Muat Ulang</button></div>';
  return;
 }
 const failed=[ob,sd,tr,ev].filter(x=>x?.error);
 if(failed.length){
  const details=failed.map(x=>esc(x.error?.message||'Permintaan data gagal')).join('<br>');
  b.innerHTML='<div class="box"><b style="color:#b42318">Sebagian data laporan gagal dimuat</b><div class="small" style="margin-top:8px">'+details+'</div><button type="button" class="success" onclick="hmOpenCentralStockFinancial()" style="margin-top:12px">Coba Muat Ulang</button></div>';
  return;
 }
 const obligations=ob.data||[],settlements=sd.data||[],transfers=tr.data||[],financialEvents=ev.data||[];
 const transferItemsResult=transfers.length?await sb.from('stock_transfer_items').select('transfer_id,stock_unit_id').in('transfer_id',transfers.map(x=>x.id)):{data:[],error:null};
 if(transferItemsResult.error)throw transferItemsResult.error;
 const transferItems=transferItemsResult.data||[];
 const unitIds=[...new Set(transferItems.map(x=>x.stock_unit_id).filter(Boolean))];
 const [unitsResult,centralUnitsResult]=await Promise.all([
  unitIds.length?sb.from('stock_units').select('id,product_id,color,condition,grade,imei_1,imei_2,ownership_entity').in('id',unitIds):Promise.resolve({data:[],error:null}),
  sb.from('stock_units').select('id,product_id,color,condition,grade,imei_1,imei_2,ownership_entity').eq('outlet','Central Stock')
 ]);
 if(unitsResult.error)throw unitsResult.error;
 if(centralUnitsResult.error)throw centralUnitsResult.error;
 const units=[...new Map([...(unitsResult.data||[]),...(centralUnitsResult.data||[])].map(x=>[x.id,x])).values()],productIds=[...new Set(units.map(x=>x.product_id).filter(Boolean))];
 const productsResult=productIds.length?await sb.from('product_master').select('id,product,variant,color').in('id',productIds):{data:[],error:null};
 if(productsResult.error)throw productsResult.error;
 const productsById=Object.fromEntries((productsResult.data||[]).map(x=>[x.id,x]));
 const unitsById=Object.fromEntries(units.map(x=>[x.id,x]));
 const itemsByTransfer={};
 transferItems.forEach(item=>{
  const unit=unitsById[item.stock_unit_id],product=unit?productsById[unit.product_id]:null;
  if(!itemsByTransfer[item.transfer_id])itemsByTransfer[item.transfer_id]=[];
  if(unit)itemsByTransfer[item.transfer_id].push({name:[product?.product,product?.variant,unit.condition,unit.grade,unit.color||product?.color].filter(Boolean).join(' '),imei1:unit.imei_1||'',imei2:unit.imei_2||''});
 });
 let salesResult={data:[],error:null};
 try{salesResult=await sb.from('central_stock_sales_performance').select('*').order('transaction_at',{ascending:false}).limit(100);}
 catch(err){salesResult={data:[],error:err};}
 const sales=salesResult.data||[];
 const totalDue=obligations.reduce((n,x)=>n+Number(x.total_obligation||0),0),totalPaid=obligations.reduce((n,x)=>n+Number(x.paid_amount||0),0),totalBalance=obligations.reduce((n,x)=>n+Number(x.outstanding_amount||0),0),salesProfit=sales.reduce((n,x)=>n+Number(x.gross_profit||0),0),ownershipEvents=financialEvents.filter(x=>x.event_type==='OWNERSHIP_OUT'&&x.transfer_id),ownershipProfit=ownershipEvents.reduce((n,x)=>n+Number(x.gross_profit||0),0),profit=salesProfit+ownershipProfit,receivables=financialEvents.filter(x=>x.settlement_direction==='RECEIVABLE'&&x.transfer_id&& !['PAID','SETTLED','CANCELLED','VOID'].includes(String(x.settlement_status||'').toUpperCase())),totalReceivable=receivables.reduce((n,x)=>n+Number(x.transaction_value||0),0);
 const section=(title,content)=>'<div class="box"><h3 style="margin:0 0 10px">'+title+'</h3>'+content+'</div>';
 const obligationHtml=obligations.length?obligations.map(x=>'<div class="lead"><div class="row" style="justify-content:space-between"><b>'+esc(x.unit_name||'-')+'</b><b>'+money(x.outstanding_amount)+'</b></div><div class="small">Kewajiban '+money(x.total_obligation)+' • Dibayar '+money(x.paid_amount)+' • '+Number(x.settlement_count||0)+' settlement</div></div>').join(''):'<div class="small">Belum ada kewajiban Central Stock.</div>';
 const receivableHtml=receivables.length?receivables.map(x=>'<div class="lead"><div class="row" style="justify-content:space-between"><b>'+esc(x.counterparty||x.to_entity||'Unit tujuan')+'</b><b>'+money(x.transaction_value)+'</b></div><div class="small">'+esc(x.event_type||'OWNERSHIP_OUT')+' • '+esc(x.settlement_status||'DRAFT')+' • '+new Date(x.event_date).toLocaleDateString('id-ID')+'</div><div class="small">Modal lama '+money(x.cost_basis)+' • Nilai transfer '+money(x.transaction_value)+' • Selisih '+money(x.gross_profit)+'</div>'+(x.notes?'<div class="small">'+esc(x.notes)+'</div>':'')+'</div>').join(''):'<div class="small">Belum ada piutang mutasi kepemilikan Central Stock.</div>';
  const settlementHtml=settlements.length?settlements.map(x=>'<div class="lead"><b>'+esc(x.unit_name||'-')+' — '+money(x.obligation_amount)+'</b><div class="small">Status: '+esc(x.status||'-')+' • Dibayar '+money(x.paid_amount)+' • Sisa '+money(x.outstanding_amount)+'</div><div class="small">'+esc(x.note||'')+'</div>'+(Number(x.outstanding_amount)>0?'<button type="button" class="success" data-cs-pay="'+esc(x.settlement_id)+'" data-cs-balance="'+Number(x.outstanding_amount)+'" style="margin-top:8px">Catat Pembayaran</button>':'<span class="badge">LUNAS</span>')+'</div>').join(''):'<div class="small">Belum ada settlement.</div>';
 const salesHtml=sales.length?sales.map(x=>'<div class="lead"><div class="row" style="justify-content:space-between"><b>'+new Date(x.transaction_at).toLocaleString('id-ID')+'</b><b style="color:'+(Number(x.gross_profit)>=0?'#15803d':'#b42318')+'">'+money(x.gross_profit)+'</b></div><div class="small">Outlet: '+esc(x.outlet||'-')+' • Pemilik stok: '+esc(x.stock_owner_outlet||'-')+'</div><div class="small">Penjualan bersih '+money(x.net_sales)+' • Modal '+money(x.cost)+' • Klasifikasi '+esc(x.stock_flow_classification||'-')+'</div></div>').join(''):(salesResult.error?'<div class="small" style="color:#b45309">Data penjualan belum dapat diakses: '+esc(salesResult.error.message||'izin akses belum tersedia')+'. Ringkasan kewajiban dan settlement tetap dimuat.</div>':'<div class="small">Belum ada transaksi penjualan yang terhubung ke Central Stock.</div>');
 const movementHistoryResult=await sb.from('stock_movements').select('stock_unit_id,movement_type,created_at,note').eq('movement_type','TRANSFER').order('created_at',{ascending:false}).limit(300);
 if(movementHistoryResult.error)throw movementHistoryResult.error;
 const movementUnitIds=[...new Set((movementHistoryResult.data||[]).map(m=>m.stock_unit_id).filter(Boolean))];
 const movementUnitsResult=movementUnitIds.length?await sb.from('stock_units').select('id,product_id,outlet,color,condition,grade,imei_1,imei_2,ownership_entity').in('id',movementUnitIds):{data:[],error:null};
 if(movementUnitsResult.error)throw movementUnitsResult.error;
 (movementUnitsResult.data||[]).filter(u=>String(u.outlet||'').trim().toLowerCase()==='central stock').forEach(u=>{unitsById[u.id]=u;});
 const movementProductIds=[...new Set((movementUnitsResult.data||[]).map(u=>u.product_id).filter(Boolean))].filter(id=>!productsById[id]);
 const movementProductsResult=movementProductIds.length?await sb.from('product_master').select('id,product,variant,color').in('id',movementProductIds):{data:[],error:null};
 if(movementProductsResult.error)throw movementProductsResult.error;
 (movementProductsResult.data||[]).forEach(p=>{productsById[p.id]=p;});
 const linkedUnitIds=new Set(transferItems.map(x=>x.stock_unit_id));
 const historicalMovementHtml=(movementHistoryResult.data||[]).filter(m=>!linkedUnitIds.has(m.stock_unit_id)).map(m=>{
  const unit=unitsById[m.stock_unit_id],product=unit?productsById[unit.product_id]:null;
  const name=[product?.product,product?.variant,unit?.condition,unit?.grade,unit?.color||product?.color].filter(Boolean).join(' ')||'Detail barang tidak tersedia';
  const note=String(m.note||''),route=(note.match(/perpindahan lokasi dari (.+?) ke (.+?) pada/i)||[]).slice(1);
  return '<div class="lead"><b>CATATAN HISTORIS</b><div class="small">'+esc(route[0]||'Lokasi asal')+' → '+esc(route[1]||'Central Stock')+' • LOCATION_ONLY • '+new Date(m.created_at).toLocaleDateString('id-ID')+'</div><div class="small"><b>Barang:</b> '+esc(name)+(unit?.imei_1?' • IMEI 1: '+esc(unit.imei_1):'')+(unit?.imei_2?' • IMEI 2: '+esc(unit.imei_2):'')+'</div><div class="small">Pemilik: '+esc(unit?.ownership_entity||'—')+' • Settlement: '+(unit?.ownership_entity?'terhubung':'tidak ada')+'</div><div class="small">'+esc(note)+'</div></div>';
 }).join('');
 const transferHtml=(transfers.length?transfers.map(x=>'<div class="lead"><b>'+esc(x.transfer_no||'-')+'</b><div class="small">'+esc(x.from_outlet||'-')+' → '+esc(x.to_outlet||'-')+' • '+esc(x.transfer_type||'-')+' • '+esc(x.status||'-')+' • '+new Date(x.requested_at).toLocaleString('id-ID')+'</div><div class="small"><b>Barang:</b> '+esc((itemsByTransfer[x.id]||[]).map(item=>item.name+(item.imei1?' • IMEI 1: '+item.imei1:'')+(item.imei2?' • IMEI 2: '+item.imei2:'')).join(' | ')||'Detail barang tidak tersedia')+'</div><div class="small">Pemilik: '+esc(x.ownership_from||'—')+' → '+esc(x.ownership_to||'—')+' • Settlement: '+(x.settlement_id?'terhubung':'tidak ada')+'</div>'+(x.notes?'<div class="small">'+esc(x.notes)+'</div>':'')+'</div>').join(''):'')+historicalMovementHtml||'<div class="small">Belum ada riwayat transfer yang masuk atau keluar Central Stock.</div>';
 b.innerHTML='<div class="box"><div class="small">RINGKASAN KEUANGAN CENTRAL STOCK</div><div class="stats" style="grid-template-columns:repeat(2,minmax(0,1fr));margin-top:8px"><div class="stat"><div class="small">Total kewajiban</div><div class="num">'+money(totalDue)+'</div></div><div class="stat"><div class="small">Sudah dibayar</div><div class="num">'+money(totalPaid)+'</div></div><div class="stat"><div class="small">Sisa kewajiban</div><div class="num" style="color:#b42318">'+money(totalBalance)+'</div></div><div class="stat"><div class="small">Piutang Central Stock</div><div class="num">'+money(totalReceivable)+'</div></div><div class="stat"><div class="small">Laba kotor penjualan</div><div class="num" style="color:'+(salesProfit>=0?'#15803d':'#b42318')+'">'+money(salesProfit)+'</div></div><div class="stat"><div class="small">Laba/rugi mutasi kepemilikan</div><div class="num" style="color:'+(ownershipProfit>=0?'#15803d':'#b42318')+'">'+money(ownershipProfit)+'</div></div></div><div class="small" style="margin-top:8px">Total laba/rugi terhubung: <b style="color:'+(profit>=0?'#15803d':'#b42318')+'">'+money(profit)+'</b>. Laba penjualan belum dikurangi biaya operasional. Piutang dan kewajiban ditampilkan terpisah.</div></div>'+
 section('🤝 Kewajiban per Unit',obligationHtml)+section('📥 Piutang Central Stock',receivableHtml)+section('💸 Settlement & Pembayaran',settlementHtml)+section('📈 Profit & Loss Penjualan',salesHtml)+section('🔄 Riwayat Transfer Central Stock',transferHtml)+
 '<div class="small" style="padding:8px">Catatan: penjualan yang belum terklasifikasi internal/eksternal dan transfer kepemilikan tanpa nilai transaksi harus dilengkapi sebelum laporan laba/rugi final dapat dianggap lengkap.</div>';
 b.querySelectorAll('[data-cs-pay]').forEach(btn=>btn.onclick=async()=>{
  const id=btn.dataset.csPay,bal=Number(btn.dataset.csBalance),raw=prompt('Masukkan jumlah pembayaran (maksimal '+money(bal)+')');
  if(raw===null)return;
  const amount=Number(String(raw).replace(/[^0-9.,]/g,'').replace(/\./g,'').replace(',','.'));
  if(!Number.isFinite(amount)||amount<=0)return alert('Jumlah pembayaran tidak valid.');
  if(amount>bal)return alert('Pembayaran melebihi sisa kewajiban.');
  const reference=prompt('Nomor referensi/bukti transfer (opsional):')||'',proof=prompt('Catatan pembayaran (opsional):')||'';
  if(!confirm('Catat pembayaran '+money(amount)+'?'))return;
  const result=await sb.rpc('hm_record_central_stock_settlement_payment',{p_settlement_id:id,p_amount:amount,p_paid_at:new Date().toISOString(),p_reference:reference,p_proof_note:proof});
  if(result.error)return alert('Pembayaran gagal dicatat: '+result.error.message);
  alert('Pembayaran berhasil dicatat. Sisa kewajiban: '+money(result.data?.balance));
  await hmOpenCentralStockFinancial();
 });
}
window.hmOpenCentralStockFinancial=hmOpenCentralStockFinancial;
