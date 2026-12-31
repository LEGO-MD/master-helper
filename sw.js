'use strict';
// An isolated cache for this Pages project's scope. No worker access to user records.
const VERSION='web-1.3.2',BASE=new URL(self.registration.scope);
const PREFIX='pm-master-helper-'+encodeURIComponent(BASE.pathname)+'-';
const CACHE=PREFIX+VERSION;
const FILES=['./','./index.html','./master-helper.html','./manifest.webmanifest','./icon-180.png','./icon-192.png','./icon-512.png','./icon-maskable-512.png'];
const allowed=new Map(FILES.map(f=>{const u=new URL(f,BASE);return [u.pathname,u.href]}));
function canonical(request){
 const u=new URL(request.url);
 if(request.method!=='GET'||u.origin!==BASE.origin||!allowed.has(u.pathname))return null;
 const html=u.pathname===BASE.pathname||/\/(?:index|master-helper)\.html$/.test(u.pathname);
 if(u.search&&(!html||!/^\?v=[A-Za-z0-9._-]{1,48}$/.test(u.search)))return null;
 return {url:allowed.get(u.pathname),html}
}
function validResponse(response,entry){
 if(!response||!response.ok||response.status!==200||response.redirected||response.type==='opaque')return false;
 const mime=(response.headers.get('Content-Type')||'').toLowerCase();
 if(entry.html)return mime.includes('text/html');
 if(entry.url.endsWith('.png'))return mime.includes('image/png');
 if(entry.url.endsWith('.webmanifest'))return mime.includes('json')||mime.includes('text/plain')||mime.includes('octet-stream');
 return false
}
async function fetchBounded(request,entry,ms=4500){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),ms);
 try{const response=await fetch(request,{cache:'no-store',signal:controller.signal,credentials:'same-origin',redirect:'error'});if(!validResponse(response,entry))throw Error('Resource not available');return response}
 finally{clearTimeout(timer)}
}
self.addEventListener('install',event=>{
 event.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  await Promise.all(FILES.map(async f=>{
   const url=new URL(f,BASE),request=new Request(url.href,{credentials:'same-origin'});
   const entry=canonical(request),response=await fetchBounded(request,entry,15000);
   await cache.put(entry.url,response)
  }));
  await self.skipWaiting()
 })())
});
self.addEventListener('activate',event=>{
 event.waitUntil((async()=>{
  for(const name of await caches.keys())if(name.startsWith(PREFIX)&&name!==CACHE)await caches.delete(name);
  await self.clients.claim()
 })())
});
async function serve(request,entry){
 const cache=await caches.open(CACHE);
 // Always ask the server for HTML; this fixes cache-first stale GitHub uploads.
 // Static images and manifest are versioned by this worker's precache.
 if(!entry.html&&request.cache!=='reload'&&request.cache!=='no-store'){
  const hit=await cache.match(entry.url);if(hit)return hit
 }
 try{
  const fresh=await fetchBounded(request,entry);try{await cache.put(entry.url,fresh.clone())}catch(e){}
  return fresh
 }catch(e){
  const hit=await cache.match(entry.url);if(hit)return hit;
  if(entry.html){const fallback=await cache.match(new URL('index.html',BASE).href);if(fallback)return fallback}
  return new Response('Ресурс недоступен. Подключитесь к интернету и обновите приложение.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}})
 }
}
self.addEventListener('fetch',event=>{const e=canonical(event.request);if(e)event.respondWith(serve(event.request,e))});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{
  const list=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  for(const client of list){
   try{const u=new URL(client.url);if(u.origin===BASE.origin&&allowed.has(u.pathname)&&[BASE.pathname,new URL('index.html',BASE).pathname,new URL('master-helper.html',BASE).pathname].includes(u.pathname)){await client.focus();return}}catch(e){}
  }
  await self.clients.openWindow(new URL('index.html',BASE).href)
 })())
});
