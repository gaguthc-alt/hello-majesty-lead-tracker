/* HELLO MAJESTY — Brand Brochure Library */
let hmBrochures=[];
const HM_BROCHURE_BRANDS=['SAMSUNG','OPPO','VIVO','REALME','XIAOMI','POCO','INFINIX','ITEL','TECNO','MOTOROLA','NUBIA','HUAWEI','OTHER BRAND'];

function hmBrochureCanManage(){
  const roles=typeof window.getActiveRoles==='function'?window.getActiveRoles():[];
  return !!profile?.is_management || !!window.hmCanFacilitator || roles.some(r=>String(r||'').trim().toUpperCase().replace(/[_-]+/g,' ')==='FASILITATOR');
}
function hmBrochureSlug(v){
  return String(v||'').trim().toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'')||'lainnya';
}
function hmBrochureUrl(path){
  return sb.storage.from('brochures').getPublicUrl(path).data.publicUrl;
}
async function loadBrochures(){
  if(!window.sb)throw new Error('Sesi aplikasi belum siap.');
  const r=await window.sb.from('brochures').select('*').eq('active',true).order('brand').order('created_at',{ascending:false});
  if(r.error)throw r.error;
  hmBrochures=Array.isArray(r.data)?r.data:[];
}
function hmBrochureDisplayBrand(value){
  return String(value||'').trim().toLocaleUpperCase('id-ID');
}
function hmBrochureBrands(){
  const all=[...HM_BROCHURE_BRANDS,...hmBrochures.map(x=>x.brand||'')].filter(Boolean);
  return [...new Map(all.map(x=>[String(x).trim().toLowerCase(),String(x).trim()])).values()].sort((a,b)=>a.localeCompare(b,'id'));
}
async function hmEnsureBrochureAccess(){
  if(profile?.is_management || window.hmCanFacilitator || (typeof inventoryCanFacilitator!=='undefined' && inventoryCanFacilitator))return true;
  const roles=typeof window.getActiveRoles==='function'?window.getActiveRoles():[];
  if(roles.some(r=>String(r||'').trim().toUpperCase().replace(/[_-]+/g,' ')==='FASILITATOR'))return true;
  // No legacy team_permissions or profile.role fallback: active role assignments are authoritative.
  try{
    const r=await sb.rpc('has_facilitator_inventory_access');
    if(!r.error && r.data){
      if(typeof inventoryCanFacilitator!=='undefined')inventoryCanFacilitator=true;
      window.hmCanFacilitator=true; return true;
    }
  }catch(e){}
  return false;
}
function hmFocusBrochurePanel(){
  requestAnimationFrame(()=>{
    const modal=document.getElementById('modal');
    const box=modal?.querySelector(':scope > .box');
    if(modal)modal.scrollTop=0;
    if(box){
      box.scrollIntoView({behavior:'smooth',block:'start'});
      box.focus?.({preventScroll:true});
    }
  });
}
async function openBrochures(){
  let loadError='';
  try{await loadBrochures();}catch(e){
    console.error('[HM] Brosur data gagal dimuat:',e);
    hmBrochures=[];
    loadError=String(e?.message||e||'Data brosur belum tersedia');
  }
  $('mt').textContent='📖 BROSUR';
  $('mb').innerHTML=
    '<div class="small" style="margin-bottom:10px">PILIH MERK UNTUK MELIHAT BROSUR YANG TERSEDIA.</div>'+
    (loadError?'<div class="small" style="margin-bottom:10px">⚠️ Data brosur belum dapat dimuat. Daftar merk tetap tersedia.</div>':'')+
    '<div id="brochureBrandMenu" class="row">'+hmBrochureBrands().map(b=>'<button class="secondary" type="button" onclick="showBrochureBrand('+JSON.stringify(b).replace(/"/g,"&quot;")+')">📱 '+esc(hmBrochureDisplayBrand(b))+'</button>').join('')+'</div>'+
    '<div id="brochureBrandBody" style="margin-top:14px"><div class="small">Pilih salah satu merk.</div></div>';
  $('modal').classList.remove('hidden');
  hmFocusBrochurePanel();
}
let hmSelectedBrochureBrand='';
function showBrochureBrand(brand){
  hmSelectedBrochureBrand=String(brand||'').trim();
  const rows=hmBrochures.filter(x=>String(x.brand||'').trim().toLowerCase()===String(brand||'').trim().toLowerCase());
  const can=hmBrochureCanManage();
  const body=$('brochureBrandBody');if(!body)return;
  body.innerHTML=
    '<div class="row" style="justify-content:space-between;align-items:center"><div><h3 style="margin:0">📱 '+esc(hmBrochureDisplayBrand(brand))+'</h3><div class="small">'+rows.length+' brosur</div></div>'+
    (can?'<button class="success" type="button" onclick="openBrochureUpload()">＋ Upload Brosur</button>':'')+
    '</div>'+
    (rows.length?rows.map(brochureCard).join(''):'<div class="box"><div class="small">Belum ada brosur untuk merk ini.</div>'+(can?'<button class="secondary" style="margin-top:8px" type="button" onclick="openBrochureUpload()">＋ Tambah Brosur</button>':'')+'</div>');
  hmFocusBrochurePanel();
}
function brochureCard(b){
  const url=hmBrochureUrl(b.storage_path),can=hmBrochureCanManage();
  return '<div class="lead">'+
    '<div class="row" style="justify-content:space-between;align-items:center"><b>'+esc(b.title||b.brand||'Brosur')+'</b><span class="badge">'+esc(hmBrochureDisplayBrand(b.brand||'-'))+'</span></div>'+
    '<img src="'+esc(url)+'" alt="'+esc(b.title||'Brosur')+'" style="width:100%;max-height:520px;object-fit:contain;border:1px solid #ddd;border-radius:10px;margin-top:8px;background:#f8f8f8">'+
    '<div class="row" style="margin-top:8px">'+
      '<button class="secondary" type="button" onclick="downloadBrochure('+JSON.stringify(b.id).replace(/"/g,"&quot;")+')">⬇️ Download</button>'+
      '<button class="success" type="button" onclick="shareBrochure('+JSON.stringify(b.id).replace(/"/g,"&quot;")+')">📲 Kirim ke WA</button>'+
      '<button class="primary" type="button" onclick="openBrochureLeadChat('+JSON.stringify(b.id).replace(/"/g,"&quot;")+')">💬 Kirim ke Lead Chat</button>'+
      (can?'<button class="danger" type="button" onclick="deleteBrochure('+JSON.stringify(b.id).replace(/"/g,"&quot;")+')">🗑️ Hapus</button>':'')+
    '</div></div>';
}
function openBrochureUpload(defaultBrand){
  const brand=String(defaultBrand||hmSelectedBrochureBrand||'').trim();
  const isIphone=brand.toLowerCase()==='iphone';
  if(!hmBrochureCanManage())return alert('Hanya Management atau Facilitator yang dapat upload brosur.');
  const inlinePanel=document.getElementById('hmMenuPanel');
  const inlineBody=document.getElementById('hmMenuPanelBody');
  const inlineActive=!!(inlinePanel&&inlineBody&&!inlinePanel.classList.contains('hidden'));
  const target=inlineActive?inlineBody:$('mb');
  if(inlineActive){const heading=document.getElementById('hmMenuPanelTitle');if(heading)heading.textContent='＋ Upload Brosur';}
  else $('mt').textContent='＋ Upload Brosur';
  target.innerHTML=
    '<label>Merk</label><input id="brochureBrand" value="'+esc(brand)+'" readonly aria-readonly="true" style="background:#eef2f7;color:#334155;cursor:not-allowed">'+
    '<label>Judul Brosur (opsional)</label><input id="brochureTitle" placeholder="'+(isIphone?'Contoh: iPhone 18 Desember 2026':'Contoh: Samsung Oktober 2026')+'">'+
    '<label>Foto Brosur</label><input id="brochureFile" type="file" accept="image/jpeg,image/png,image/webp">'+
    '<div class="small" style="margin-top:6px">Format JPG, PNG atau WebP • maksimal 8 MB.</div>'+
    '<button class="success" style="margin-top:12px" type="button" onclick="saveBrochure()">Upload Brosur</button>';
  if(!inlineActive){$('modal').classList.remove('hidden');hmFocusBrochurePanel();}
  else requestAnimationFrame(()=>inlinePanel.scrollIntoView({behavior:'smooth',block:'start'}));
}
async function saveBrochure(button){
  const btn=button||document.querySelector('#hmMenuPanelBody button[onclick*="saveBrochure"],#mb button[onclick*="saveBrochure"]');
  const status=document.getElementById('hmBrochureUploadStatus');
  const report=(message,isError=false)=>{if(status){status.textContent=message;status.style.color=isError?'#b42318':'#067647';}else alert(message);};
  if(window.__hmBrochureUploadBusy){report('Upload sedang diproses. Tunggu sampai selesai.');return;}
  window.__hmBrochureUploadBusy=true;
  if(btn){btn.disabled=true;btn.textContent='Mengunggah…';}
  try{
    if(!(await hmEnsureBrochureAccess()))throw new Error('Hanya Management atau Facilitator yang dapat upload brosur.');
    if(!window.sb?.storage)throw new Error('Layanan storage belum siap. Silakan refresh aplikasi.');
    const brand=String($('brochureBrand')?.value||'').trim();
    const title=String($('brochureTitle')?.value||'').trim();
    const file=$('brochureFile')?.files?.[0];
    if(!brand)throw new Error('Merk belum terbaca. Pilih ulang tombol merk.');
    if(!file)throw new Error('Foto brosur wajib dipilih.');
    if(!['image/jpeg','image/png','image/webp'].includes(String(file.type||'').toLowerCase()))throw new Error('Foto harus JPG, PNG atau WebP.');
    if(file.size>8*1024*1024)throw new Error('Foto brosur maksimal 8 MB.');
    report('Mengunggah foto brosur…');
    const ext=String(file.type).split('/')[1].replace('jpeg','jpg');
    const id=crypto.randomUUID();
    const path=hmBrochureSlug(brand)+'/'+id+'.'+ext;
    const up=await window.sb.storage.from('brochures').upload(path,file,{contentType:file.type,cacheControl:'31536000',upsert:false});
    if(up.error)throw new Error('Upload foto gagal: '+up.error.message);
    report('Menyimpan data brosur…');
    const ins=await window.sb.from('brochures').insert({brand,title:title||null,storage_path:path,created_by:profile.user_id});
    if(ins.error){
      await window.sb.storage.from('brochures').remove([path]);
      throw new Error('Data brosur gagal disimpan: '+ins.error.message);
    }
    await loadBrochures();
    const panel=document.getElementById('hmMenuPanel');
    const body=document.getElementById('hmMenuPanelBody');
    if(panel&&body&&!panel.classList.contains('hidden')){
      const rows=hmBrochures.filter(x=>String(x.brand||'').trim().toLowerCase()===brand.toLowerCase());
      const can=hmBrochureCanManage();
      body.innerHTML='<div class="small" style="margin-bottom:10px">Brosur berhasil diunggah.</div><div class="row" id="brochureBrandMenu">'+hmBrochureBrands().map(b=>'<button class="secondary" type="button" onclick="showBrochureBrand('+JSON.stringify(b).replace(/"/g,'&quot;')+')">📱 '+esc(hmBrochureDisplayBrand(b))+'</button>').join('')+'</div><div id="brochureBrandBody" style="margin-top:14px"></div>';
      showBrochureBrand(brand);
    }else{
      openBrochures();
      setTimeout(()=>showBrochureBrand(brand),250);
    }
  }catch(e){
    console.error('[HM] Upload brosur gagal:',e);
    report(String(e?.message||e||'Upload brosur gagal.'),true);
    if(btn){btn.disabled=false;btn.textContent='Coba Upload Lagi';}
  }finally{
    window.__hmBrochureUploadBusy=false;
  }
}
function hmBrochureFileName(b,ext){
  const base=String(b.title||b.brand||'brosur').trim().replace(/[^a-z0-9-_ ]/gi,'').replace(/\s+/g,'-')||'brosur';
  return base+'.'+ext;
}
async function hmFetchBrochureFile(b){
  const url=hmBrochureUrl(b.storage_path);
  const response=await fetch(url,{mode:'cors',cache:'no-store'});
  if(!response.ok)throw new Error('File brosur tidak dapat diambil ('+response.status+').');
  const blob=await response.blob();
  if(!blob.size)throw new Error('File brosur kosong.');
  const mime=blob.type||(/\.png$/i.test(b.storage_path)?'image/png':/\.webp$/i.test(b.storage_path)?'image/webp':'image/jpeg');
  const ext=mime==='image/png'?'png':mime==='image/webp'?'webp':'jpg';
  return {blob:new Blob([blob],{type:mime}),mime,ext};
}
async function downloadBrochure(id){
  const b=hmBrochures.find(x=>x.id===id);if(!b)return;
  try{
    if(window.HelloMajestyNative&&typeof window.HelloMajestyNative.downloadBrochureFile==='function'){
      window.HelloMajestyNative.downloadBrochureFile(hmBrochureUrl(b.storage_path),hmBrochureFileName(b,'jpg'));
      return;
    }
    const file=await hmFetchBrochureFile(b);
    const objectUrl=URL.createObjectURL(file.blob);
    const link=document.createElement('a');
    link.href=objectUrl;
    link.download=hmBrochureFileName(b,file.ext);
    link.style.display='none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(objectUrl),30000);
  }catch(e){
    console.error('[HM] Download brosur gagal:',e);
    const fallback=hmBrochureUrl(b.storage_path)+'?download='+encodeURIComponent(hmBrochureFileName(b,'jpg'));
    window.open(fallback,'_blank','noopener');
    alert('Unduhan langsung tidak berhasil. Brosur dibuka melalui tautan unduh; gunakan menu browser untuk menyimpan gambar.');
  }
}
async function shareBrochure(id){
  const b=hmBrochures.find(x=>x.id===id);if(!b)return;
  const nl=String.fromCharCode(10);
  const caption='📖 Brosur '+(b.brand||'')+(b.title?' — '+b.title:'')+nl+nl+'Hello Majesty';
  try{
    const url=hmBrochureUrl(b.storage_path);
    if(window.HelloMajestyNative&&typeof window.HelloMajestyNative.shareBrochureImage==='function'){
      window.HelloMajestyNative.shareBrochureImage(url,caption,hmBrochureFileName(b,'jpg'));
      return;
    }
    const fileData=await hmFetchBrochureFile(b);
    const file=new File([fileData.blob],hmBrochureFileName(b,fileData.ext),{type:fileData.mime});
    if(navigator.share&&navigator.canShare&&navigator.canShare({files:[file]})){
      await navigator.share({title:'Brosur '+(b.brand||''),text:caption,files:[file]});
      return;
    }
    // Do not send a misleading image URL as though it were an attachment.
    const objectUrl=URL.createObjectURL(fileData.blob);
    const link=document.createElement('a');
    link.href=objectUrl;link.download=hmBrochureFileName(b,fileData.ext);
    document.body.appendChild(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(objectUrl),30000);
    window.open('https://wa.me/?text='+encodeURIComponent(caption),'_blank','noopener');
    alert('Browser ini belum mendukung berbagi gambar langsung ke WhatsApp. File brosur sudah diunduh; lampirkan file tersebut di percakapan WhatsApp yang terbuka.');
  }catch(e){
    if(e?.name==='AbortError')return;
    console.error('[HM] Kirim brosur ke WhatsApp gagal:',e);
    alert('Gagal menyiapkan gambar brosur: '+(e?.message||e));
  }
}
async function openBrochureLeadChat(id){
  const b=hmBrochures.find(x=>x.id===id);if(!b)return;
  const roles=typeof window.getActiveRoles==='function'?window.getActiveRoles():[];
  const isSales=roles.some(x=>String(x).includes('SALES'));
  const isManagement=!!profile?.is_management||roles.some(x=>['MANAGEMENT','DIVISI','DEVELOPER','DEVELOPER APLIKASI'].includes(String(x).toUpperCase()));
  if(!isSales&&!isManagement)return alert('Fitur Kirim ke Lead Chat hanya untuk Sales atau Management.');
  const query=sb.from('chat_conversations')
    .select('id,customer_name,status,claimed_by,claimed_name,sales_claimed_by,sales_claimed_name,updated_at')
    .order('updated_at',{ascending:false}).limit(100);
  const {data,error}=isManagement?await query:await query.or('sales_claimed_by.eq.'+profile.user_id+',claimed_by.eq.'+profile.user_id);
  if(error)return alert('Daftar Lead Chat gagal dimuat: '+error.message);
  const chats=isManagement?(data||[]):(data||[]).filter(c=>c.sales_claimed_by===profile.user_id||(!c.sales_claimed_by&&c.claimed_by===profile.user_id));
  if(!chats.length)return alert(isManagement?'Belum ada percakapan Lead Chat.':'Belum ada Lead Chat yang sedang menjadi tanggung jawab Anda.');
  const url=hmBrochureUrl(b.storage_path);
  const nl=String.fromCharCode(10);
  const message='📖 Brosur '+(b.brand||'')+(b.title?' — '+b.title:'')+nl+nl+url+nl+nl+'Hello Majesty';
  $('mt').textContent='💬 Kirim Brosur ke Lead Chat';
  $('mb').innerHTML='<div class="small" style="margin-bottom:10px">'+(isManagement?'Management dapat memilih seluruh percakapan tanpa mengambil alih kepemilikan lead. Pesan disiapkan atas nama MANAGEMENT. ':'Pilih pelanggan yang sedang Anda tangani. Brosur akan dimasukkan sebagai draft pesan. ')+'</div><input id="hmBrochureChatSearch" placeholder="Cari nama pelanggan..." style="margin-bottom:10px"><div id="hmBrochureChatList">'+chats.map(c=>'<button type="button" class="secondary" style="display:block;width:100%;text-align:left;margin:6px 0;padding:12px;color:#17202a" data-chat-id="'+esc(c.id)+'"><b>'+esc(c.customer_name||'Customer')+'</b><div class="small">'+esc(c.status||'NEW')+' · CS: '+esc(c.claimed_name||'Belum ada')+' · Sales: '+esc(c.sales_claimed_name||'Belum ada')+'</div></button>').join('')+'</div>';
  const search=$('hmBrochureChatSearch'),list=$('hmBrochureChatList');
  if(search)search.oninput=()=>{const q=search.value.toLowerCase();list.querySelectorAll('button').forEach(btn=>btn.style.display=btn.textContent.toLowerCase().includes(q)?'block':'none');};
  list?.querySelectorAll('button[data-chat-id]').forEach(btn=>btn.onclick=()=>{
    const target=new URL('whatsapp-inbox.html',location.href);
    target.searchParams.set('conversation',btn.dataset.chatId);
    target.searchParams.set('draft',message);
    location.href=target.toString();
  });
  $('modal').classList.remove('hidden');
}
async function deleteBrochure(id){
  if(!(await hmEnsureBrochureAccess()))return alert('Hanya Management atau Facilitator yang dapat menghapus brosur.');
  const b=hmBrochures.find(x=>x.id===id);if(!b)return;
  if(!confirm('Hapus brosur '+(b.title||b.brand)+'?'))return;
  const rm=await sb.storage.from('brochures').remove([b.storage_path]);
  if(rm.error)return alert('Foto gagal dihapus: '+rm.error.message);
  const db=await sb.from('brochures').delete().eq('id',id);
  if(db.error)return alert('Data brosur gagal dihapus: '+db.error.message);
  await loadBrochures();
  showBrochureBrand(b.brand);
}
window.openBrochures=openBrochures;
window.showBrochureBrand=showBrochureBrand;
window.openBrochureUpload=openBrochureUpload;
window.saveBrochure=saveBrochure;
window.shareBrochure=shareBrochure;
window.downloadBrochure=downloadBrochure;
window.openBrochureLeadChat=openBrochureLeadChat;
window.deleteBrochure=deleteBrochure;
