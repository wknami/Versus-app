// Versus lock: every app file is stored encrypted under x/. This worker decrypts them on a device where the code was entered.
const C='versus-lock-1',SCOPE=new URL('./',self.location).pathname;
const TYPES={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',json:'application/json',css:'text/css',png:'image/png',jpg:'image/jpeg',webp:'image/webp',svg:'image/svg+xml',mp3:'audio/mpeg',mp4:'video/mp4',woff2:'font/woff2'};
let man=null,mem=new Map(),memSize=0;

function idb(mode,fn){return new Promise((ok,no)=>{const o=indexedDB.open('versus-lock',1);
 o.onupgradeneeded=()=>o.result.createObjectStore('k');o.onerror=()=>no(o.error);
 o.onsuccess=()=>{const d=o.result,t=d.transaction('k',mode),r=fn(t.objectStore('k'));t.oncomplete=()=>{d.close();ok(r.result)};t.onerror=t.onabort=()=>{d.close();no(t.error)}}})}
const getKey=()=>idb('readonly',s=>s.get('dek')).catch(()=>null);
const dropKey=()=>{man=null;mem.clear();memSize=0;return idb('readwrite',s=>s.delete('dek')).catch(()=>{})};
const open_=(key,buf,name)=>crypto.subtle.decrypt({name:'AES-GCM',iv:buf.slice(0,12),additionalData:new TextEncoder().encode(name)},key,buf.slice(12));

// the file list: always asked from the network first, so a changed code locks old devices again
async function loadMan(key){
 const c=await caches.open(C);let r=null,fresh=false;
 try{r=await fetch(SCOPE+'x/list.bin',{cache:'no-store'});if(r.ok){fresh=true}else r=null}catch(e){}
 if(!r)r=await c.match(SCOPE+'x/list.bin');
 if(!r)throw new Error('offline');
 const buf=await r.arrayBuffer();let j;
 try{j=JSON.parse(new TextDecoder().decode(await open_(key,buf,'list')))}catch(e){await dropKey();return null}
 man=j;
 if(fresh){await c.put(SCOPE+'x/list.bin',new Response(buf)).catch(()=>{});
  const live=new Set(Object.values(j).map(f=>SCOPE+'x/'+f.f).concat(SCOPE+'x/list.bin'));
  c.keys().then(ks=>ks.forEach(k=>{const p=new URL(k.url).pathname;if(p.startsWith(SCOPE+'x/')&&!live.has(p))c.delete(k)})).catch(()=>{})}
 return j}

async function plain(key,path,f,dir='x/'){
 if(mem.has(path+f.f)){const v=mem.get(path+f.f);mem.delete(path+f.f);mem.set(path+f.f,v);return v}
 const u=SCOPE+dir+f.f,c=await caches.open(C);let r=await c.match(u);
 if(!r){r=await fetch(u);if(!r.ok)throw new Error('missing '+r.status);c.put(u,r.clone()).catch(()=>{})}
 let b=await open_(key,await r.arrayBuffer(),path);
 if(f.z)b=await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
 mem.set(path+f.f,b);memSize+=b.byteLength;
 for(const[k,v]of mem){if(memSize<24e6||mem.size<2)break;mem.delete(k);memSize-=v.byteLength}
 return b}

function reply(req,path,b){
 const h={'Content-Type':TYPES[path.split('.').pop()]||'application/octet-stream','Accept-Ranges':'bytes','Cache-Control':'no-store'};
 const m=/^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range')||''),n=b.byteLength;
 if(m&&(m[1]||m[2])){let s=m[1]?+m[1]:Math.max(0,n-+m[2]),e=m[1]&&m[2]?Math.min(+m[2],n-1):n-1;
  if(s>=n||s>e)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+n}});
  return new Response(b.slice(s,e+1),{status:206,headers:{...h,'Content-Range':`bytes ${s}-${e}/${n}`,'Content-Length':String(e-s+1)}})}
 return new Response(b,{headers:{...h,'Content-Length':String(n)}})}

// additions kept in o/ on top of the main list: new files, and edits to index.html. Their key comes from a file inside the
// locked app, so they open only where the code was entered. If anything does not fit, the app is served exactly as it was.
let over=null;
const OK='games/bag.html';
async function loadOver(key,m){
 const c=await caches.open(C),u=SCOPE+'o/list.bin';let r=null,fresh=false;
 try{r=await fetch(u,{cache:'no-store'});if(r.ok)fresh=true;else r=null}catch(e){}
 if(!r)r=await c.match(u);
 if(!r||!Object.hasOwn(m,OK))return null;
 const buf=await r.arrayBuffer(),head=new TextEncoder().encode('versus-overlay-1|'),base=new Uint8Array(await plain(key,OK,m[OK])),all=new Uint8Array(head.length+base.length);all.set(head);all.set(base,head.length);
 const k=await crypto.subtle.importKey('raw',await crypto.subtle.digest('SHA-256',all),'AES-GCM',false,['decrypt']);
 const j=JSON.parse(await new Response(new Blob([await open_(k,buf,'list')]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
 if(fresh){await c.put(u,new Response(buf)).catch(()=>{});
  const live=new Set(Object.values(j.files).map(f=>SCOPE+'o/'+f.f).concat(u));
  c.keys().then(ks=>ks.forEach(q=>{const p=new URL(q.url).pathname;if(p.startsWith(SCOPE+'o/')&&!live.has(p))c.delete(q)})).catch(()=>{})}
 return{k,files:j.files,index:j.index,edits:j.edits||{}}}
function edit(e,b){let t=new TextDecoder().decode(b);for(const[x,y]of e){const p=t.split(x);if(p.length===2)t=p.join(y)}return new TextEncoder().encode(t).buffer}
async function patch(o,b){const old=new TextDecoder().decode(b),out=t=>new TextEncoder().encode(t).buffer;let t=old;
 if(old.includes('games/gn/index.html'))return b;                   // the main list already has it
 for(const[x,y]of o.index){const p=t.split(x);if(p.length!==2){t=null;break}t=p.join(y)}
 if(t)return out(t);
 const n=new TextDecoder().decode(await plain(o.k,'#index',o.files['#index'],'o/')),i=old.indexOf('<style'),j=n.indexOf('<style');
 return i<0||j<0?b:out(old.slice(0,i)+n.slice(j))}           // edits did not fit: this app's own head on the new page

// public files: the code page, icons, this worker's data
async function open2(req){const c=await caches.open(C);
 try{const r=await fetch(req,{cache:'no-cache'});if(r.ok&&r.status===200)c.put(req,r.clone()).catch(()=>{});return r}
 catch(e){const r=await c.match(req,{ignoreSearch:true});if(r)return r;throw e}}

async function handle(e,path){
 const nav=e.request.mode==='navigate',key=await getKey();
 if(!key){man=null;
  if(nav&&path!=='index.html'&&path.endsWith('.html')&&e.request.destination==='document')return Response.redirect(SCOPE,302);
  return open2(nav&&path==='index.html'?new Request(SCOPE):e.request)}
 const top=nav&&e.request.destination==='document';
 const m=(!man||top)?await loadMan(key):man;
 if(!m)return top?(path==='index.html'?open2(new Request(SCOPE)):Response.redirect(SCOPE,302)):new Response('',{status:403});
 if(!over||top)over=loadOver(key,m).catch(()=>null);
 const o=await over,f=Object.hasOwn(m,path)?m[path]:null;
 if(!f){if(o&&Object.hasOwn(o.files,path))return reply(e.request,path,await plain(o.k,path,o.files[path],'o/'));return open2(e.request)}
 const b=await plain(key,path,f);
 return reply(e.request,path,o&&path==='index.html'?await patch(o,b).catch(()=>b):o&&Object.hasOwn(o.edits,path)?edit(o.edits[path],b):b)}

self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 const old=(await caches.keys()).filter(k=>k.startsWith('versus-')&&k!==C);
 await Promise.all(old.map(k=>caches.delete(k)));          // the unlocked copy saved by the earlier version
 await self.clients.claim();
 if(old.length||await getKey())for(const w of await self.clients.matchAll({type:'window'}))if(w.frameType==='top-level')w.navigate(SCOPE).catch(()=>{})
})()));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);
 if(e.request.method!=='GET'||u.origin!==self.location.origin||!u.pathname.startsWith(SCOPE))return;
 let p;try{p=decodeURIComponent(u.pathname.slice(SCOPE.length))||'index.html'}catch(_){return}
 if(p.startsWith('x/')||p==='sw.js')return;
 e.respondWith(handle(e,p))});
