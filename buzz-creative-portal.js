/* Portal induk Buzz Creative — monitoring khusus OWNER organisasi. */
(function(){
  if(window.__hmBuzzCreativePortalLoaded)return;
  window.__hmBuzzCreativePortalLoaded=true;
  window.hmOpenBuzzCreativePortal=async function(){
    if(!window.hmBuzzCreativeOwner){
      throw new Error('Portal Buzz Creative hanya tersedia untuk akun induk/OWNER.');
    }
    const panel=document.getElementById('hmMenuPanel');
    const body=document.getElementById('hmMenuPanelBody');
    const title=document.getElementById('hmMenuPanelTitle');
    if(!panel||!body)throw new Error('Panel Menu Utama belum siap.');
    if(title)title.textContent='🧭 Portal Buzz Creative';
    body.innerHTML=
      '<section class="box" style="margin-bottom:12px">'+
        '<h3 style="margin:0 0 6px">Portal Induk Buzz Creative</h3>'+
        '<div class="small">Pusat pengawalan tim Content Creator dan Fasilitator. Portal ini bukan akun komisi bersama; setiap hasil tetap diatribusikan ke nama dan role masing-masing.</div>'+
      '</section>'+
      '<section class="box" style="margin-bottom:12px">'+
        '<h3 style="margin:0 0 10px">👥 Struktur Tim</h3>'+
        '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:9px">'+
          '<div class="box"><b>Aca Buzz</b><div class="small">Content Creator</div></div>'+
          '<div class="box"><b>Brian Buzz</b><div class="small">Content Creator</div></div>'+
          '<div class="box"><b>Eka Buzz</b><div class="small">Content Creator</div></div>'+
          '<div class="box"><b>Hanin Buzz</b><div class="small">Content Creator</div></div>'+
          '<div class="box"><b>Yoga Buzz</b><div class="small">Fasilitator tim</div></div>'+
          '<div class="box"><b>CS Buzz Creative</b><div class="small">Customer Service</div></div>'+
        '</div>'+
      '</section>'+
      '<section class="box" style="margin-bottom:12px">'+
        '<h3 style="margin:0 0 8px">📊 Pengawalan & Monitoring</h3>'+
        '<div class="small" style="margin-bottom:10px">Gunakan laporan sumber Content Creator untuk melihat hasil tiap anggota. Akses Lead Chatting dan Lead Aktif tetap mengikuti batas tanggung jawab PIC dan hak akses area.</div>'+
        '<div style="display:flex;gap:8px;flex-wrap:wrap">'+
          '<button type="button" class="primary" id="hmBuzzPortalPerformance">🎬 Pencapaian Content Creator</button>'+
          '<button type="button" class="secondary" id="hmBuzzPortalLeads">👥 Lead Aktif</button>'+
          '<button type="button" class="secondary" id="hmBuzzPortalChat">💬 Lead Chatting</button>'+
          '<button type="button" class="secondary" id="hmBuzzPortalConversion">📈 Konversi Tim</button>'+
        '</div>'+
      '</section>'+
      '<section class="box">'+
        '<h3 style="margin:0 0 8px">🔐 Aturan Atribusi</h3>'+
        '<ul style="margin:0;padding-left:20px;line-height:1.65">'+
          '<li>Aca, Brian, Eka, dan Hanin memperoleh atribusi Content Creator secara individual.</li>'+
          '<li>Yoga memperoleh atribusi Fasilitator sesuai kontribusinya mengawal tim.</li>'+
          '<li>CS Buzz Creative memperoleh atribusi berdasarkan role CS.</li>'+
          '<li>Komisi Saya disembunyikan dari anggota Buzz Creative. Komisi Tim tetap khusus Management.</li>'+
          '<li>Portal induk berfungsi untuk mengawal tim, bukan menggabungkan akun, lead, atau komisi.</li>'+
        '</ul>'+
      '</section>';
    panel.classList.remove('hidden');
    const modal=document.getElementById('modal');if(modal)modal.classList.add('hidden');
    const run=async(fn)=>{panel.classList.add('hidden');await fn();};
    body.querySelector('#hmBuzzPortalPerformance').onclick=()=>run(()=>window.hmOpenContentPerformance());
    body.querySelector('#hmBuzzPortalLeads').onclick=()=>run(()=>window.hmOpenLeadTracker());
    body.querySelector('#hmBuzzPortalChat').onclick=()=>run(()=>window.hmOpenHelloMajestyChat());
    body.querySelector('#hmBuzzPortalConversion').onclick=()=>run(()=>window.hmOpenTeamConversionInline());
    panel.scrollIntoView({behavior:'smooth',block:'start'});
  };
})();