/* HELLO MAJESTY — MANAGEMENT TEAM ACCOUNTS */
(function(){
 const URL='https://ksowzhhmzrumyciehuyv.supabase.co';
 const KEY='sb_publishable_WfnEfH3-TOZS6wTKV9Ac_w_F58DiOTW';
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 async function call(action,payload={}){
  const raw=localStorage.getItem('hm_auth_session');if(!raw)throw new Error('Sesi login tidak ditemukan.');
  const session=JSON.parse(raw);
  const res=await fetch(URL+'/functions/v1/management-team-accounts',{method:'POST',headers:{apikey:KEY,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({action,...payload}),cache:'no-store'});
  const data=await res.json().catch(()=>({}));
  if(!res.ok||!data.success)throw new Error(data.error||'Permintaan gagal diproses.');
  return data;
 }
 async function open(){
  const panel=document.getElementById('hmMenuPanel'),body=document.getElementById('hmMenuPanelBody'),title=document.getElementById('hmMenuPanelTitle');
  if(!panel||!body||!title)throw new Error('Panel menu belum tersedia.');
  title.textContent='👥 Akun Tim';
  body.innerHTML='<div class="box">Memuat akun tim…</div>';panel.classList.remove('hidden');panel.scrollIntoView({behavior:'smooth',block:'start'});
  try{
   const data=await call('list');
   const rows=data.users||[];
   body.innerHTML='<div class="box"><b>Pengelolaan Akun Tim</b><p class="small">Management dapat melihat email dan mereset password. Password lama tidak dapat dilihat.</p><div class="small">'+rows.length+' akun terdaftar</div></div><div style="display:grid;gap:10px">'+rows.map(u=>'<article class="box" style="margin:0"><div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start"><div style="min-width:0"><b>'+esc(u.name||'Tanpa nama')+'</b><div class="small" style="overflow-wrap:anywhere">'+esc(u.email||'Email tidak tersedia')+'</div><div class="small">'+esc(u.role||'—')+' · '+esc(u.outlet||'—')+'</div></div><span style="font-size:11px;padding:4px 8px;border-radius:20px;background:'+(u.active?'#dcfce7;color:#166534':'#fee2e2;color:#991b1b')+'">'+(u.active?'Aktif':'Nonaktif')+'</span></div><div class="small" style="margin-top:8px">'+(u.last_sign_in_at?'Login terakhir: '+esc(new Date(u.last_sign_in_at).toLocaleString('id-ID')):'Belum ada riwayat login')+(u.must_change_password?' · Wajib ganti password':'')+'</div><button type="button" data-reset-user="'+esc(u.user_id)+'" style="margin-top:10px;width:100%;background:#1d4ed8">Reset Password Sementara</button></article>').join('')+'</div>';
   body.querySelectorAll('[data-reset-user]').forEach(btn=>btn.addEventListener('click',async()=>{
    const id=btn.getAttribute('data-reset-user');if(!confirm('Reset password anggota tim ini? Password lama tidak dapat dipulihkan.'))return;
    btn.disabled=true;btn.textContent='Memproses…';
    try{
     const result=await call('reset',{user_id:id});
     const wrap=document.createElement('div');wrap.className='box';wrap.style.cssText='border:2px solid #16a34a;background:#f0fdf4';
     const h=document.createElement('b');h.textContent='Password sementara berhasil dibuat';
     const p=document.createElement('p');p.textContent='Berikan password ini secara pribadi kepada '+(result.name||'anggota tim')+'. Setelah login, anggota wajib membuat password baru.';
     const code=document.createElement('code');code.style.cssText='display:block;padding:12px;background:#fff;border:1px solid #bbf7d0;border-radius:8px;font-size:18px;overflow-wrap:anywhere';code.textContent=result.temporary_password;
     const copy=document.createElement('button');copy.textContent='Salin Password';copy.style.marginTop='10px';copy.onclick=async()=>{try{await navigator.clipboard.writeText(result.temporary_password);copy.textContent='Tersalin';}catch(_){alert('Tidak dapat menyalin otomatis. Silakan salin password secara manual.');}};
     wrap.append(h,p,code,copy);btn.insertAdjacentElement('afterend',wrap);wrap.scrollIntoView({behavior:'smooth',block:'center'});btn.textContent='Reset Berhasil';
    }catch(e){alert(e.message);btn.disabled=false;btn.textContent='Reset Password Sementara';}
   }));
  }catch(e){body.innerHTML='<div class="box"><b>Gagal memuat Akun Tim</b><p>'+esc(e.message)+'</p><button type="button" onclick="window.hmOpenTeamAccounts()">Coba Lagi</button></div>';}
 }
 window.hmOpenTeamAccounts=open;
 document.addEventListener('click',function(e){
  const b=e.target&&e.target.closest?e.target.closest('[data-hm-menu-title="Akun Tim"]'):null;if(!b)return;
  e.preventDefault();e.stopPropagation();if(e.stopImmediatePropagation)e.stopImmediatePropagation();
  open().catch(err=>alert(err.message));
 },true);
})();