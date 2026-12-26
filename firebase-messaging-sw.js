/* Hello Majesty FCM service worker.
 * Custom click handler is registered before Firebase SDK so the exact in-app
 * destination wins over generic notification-click behavior.
 */
// Activate the corrected worker promptly so iOS Home Screen apps do not
// keep running an older notification handler after a deployment.
self.addEventListener('install',(event)=>{
  event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate',(event)=>{
  event.waitUntil(self.clients.claim());
});

self.addEventListener('notificationclick',(event)=>{
  event.notification.close();
  const ndata=event.notification.data||{};
  const fcm=ndata.FCM_MSG||ndata.fcmMessage||{};
  const data={...(fcm.data||{}),...(ndata.data||{}),...ndata};
  const type=String(data.type||data.notification_type||fcm?.data?.type||'').toUpperCase();
  const leadId=String(data.lead_id||data.leadId||data.lead_uuid||'').trim();
  const conversationId=String(data.conversation_id||data.conversationId||'').trim();
  let raw=String(data.url||data.link||fcm?.fcmOptions?.link||fcm?.notification?.click_action||'').trim();
  // For handover, the lead identifier is authoritative: never fall back to dashboard.
  if(type==='SALES_HANDOVER'&&leadId)raw='/?claim='+encodeURIComponent(leadId);
  else if(type==='NEW_INBOUND_MESSAGE'&&conversationId)raw='/whatsapp-inbox.html?conversation='+encodeURIComponent(conversationId);
  else if(!raw&&data.route)raw=String(data.route);
  const targetUrl=new URL(raw||'/', 'https://app.hello-majesty.com/');
  if(targetUrl.hostname==='hello-majesty-lead-tracker.pages.dev'||targetUrl.hostname==='app.hello-majesty.com'){
    targetUrl.protocol='https:';targetUrl.host='app.hello-majesty.com';
  }
  const target=targetUrl.toString();
  event.waitUntil((async()=>{
    const windows=await clients.matchAll({type:'window',includeUncontrolled:true});
    const appWindow=windows.find(c=>{
      try{return new URL(c.url).origin==='https://app.hello-majesty.com';}catch{return false;}
    });
    if(appWindow&&'navigate' in appWindow){
      try{await appWindow.navigate(target);await appWindow.focus();return;}catch(e){console.warn('[HM Push] navigate existing app failed',e);}
    }
    if(clients.openWindow)await clients.openWindow(target);
  })());
});

importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js');
firebase.initializeApp({
  apiKey: 'AIzaSyDaDCr1AvQCOSuwiTIV-bSp-4SU1RVtRP8',
  authDomain: 'hello-majesty-notification.firebaseapp.com',
  projectId: 'hello-majesty-notification',
  storageBucket: 'hello-majesty-notification.firebasestorage.app',
  messagingSenderId: '439732318734',
  appId: '1:439732318734:web:8be113b44cffd3be37425f'
});
const messaging=firebase.messaging();

messaging.onBackgroundMessage(async (payload)=>{
  // FCM automatically displays messages that contain a notification payload.
  // Calling showNotification() again for those messages creates a duplicate
  // notification. Only data-only messages need manual display here.
  if(payload?.notification){
    return;
  }

  const data=payload?.data||{};
  let url=data.url||data.link||'';
  const type=String(data.type||data.notification_type||'').toUpperCase();

  if(!url&&type==='NEW_INBOUND_MESSAGE'&&data.conversation_id)
    url='/whatsapp-inbox.html?conversation='+encodeURIComponent(data.conversation_id);
  else if(!url&&type==='SALES_HANDOVER'&&data.lead_id)
    url='/?claim='+encodeURIComponent(data.lead_id);
  else if(!url)url=data.route||'/';

  const title=data.title||'Hello Majesty';
  const body=data.body||'Ada aktivitas baru.';
  const tag=String(data.tag||data.message_id||data.conversation_id||data.lead_uuid||('hm-'+Date.now()));

  // Await the display promise so the service worker remains alive until the
  // visible notification has actually been requested from the browser.
  await self.registration.showNotification(title,{
    body,
    icon:data.icon||'/favicon.ico',
    badge:data.badge||'/favicon.ico',
    tag,
    renotify:false,
    requireInteraction:true,
    data:{...data,url}
  });
});
