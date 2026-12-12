import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
const engines=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const engine=process.env.BROWSER_ENGINE||'chromium';
assert.ok(['chromium','webkit'].includes(engine));
const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
const impl=html.slice(html.indexOf('const START_COUNT_SLUG = "juden_ga";'),html.indexOf('return createJuudenStartHandoff(win);'));
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
const first='juden_ga:play-start-handoff:v1:'+a,second='juden_ga:play-start-handoff:v1:'+b;
const t=Date.parse('2026-12-09T14:59:59Z');
const server=createServer((_req,res)=>res.writeHead(200,{'content-type':'text/html'}).end(`<!doctype html><script>
 ${impl}
 window.make=function(write,io={}){
   const host={navigator,localStorage,crypto,dispatchEvent:event=>dispatchEvent(event),
     addEventListener(){},setTimeout(){return 1},clearTimeout(){}};
   Object.defineProperties(host,Object.getOwnPropertyDescriptors(io.host??{}));
   return createJuudenStartHandoff(host,{enabled:true,now:()=>${t},load:io.load??(async()=>({PLAY_START_DURABLE_HANDOFF:1,recordPlayStart:write})), ...io.clock});
 };
 </script>`));
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try {
 browser=await engines[engine].launch(engine==='chromium'?{...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']}:undefined);
 const ctx=await browser.newContext({serviceWorkers:'block'});
 const origin='http://127.0.0.1:'+server.address().port+'/';
 await ctx.route('**/*',req=>req.request().url().startsWith(origin)?req.continue():req.abort());
 const [left,right]=await Promise.all([ctx.newPage(),ctx.newPage()]);
 await Promise.all([left.goto(origin),right.goto(origin)]);
 const answer=await left.evaluate(async({a,b,t,first,second})=>{
   localStorage.setItem(first,JSON.stringify({startedAt:t,legacyAttempted:false}));
   localStorage.setItem(second,JSON.stringify({startedAt:t+2000,legacyAttempted:false}));
   const calls=[];
   const out=make(async(slug,data)=>{calls.push([slug,data.id,data.startedAt]);return data.id!==a;});
   await out.flush();
   return {calls:calls.sort((left,right)=>left[1].localeCompare(right[1])),old:JSON.parse(localStorage.getItem(first)),accepted:localStorage.getItem(second)};
 },{a,b,t,first,second});
 assert.deepEqual(answer,{calls:[['juden_ga',a,t],['juden_ga',b,t+2000]],old:{startedAt:t,legacyAttempted:false},accepted:null});
 await right.reload();
 const recovered=await right.evaluate(async({first,second})=>{
   const calls=[];
   const out=make(async(slug,data)=>{calls.push([slug,data.id,data.startedAt]);return true;});
   await out.flush();
   await out.flush();
   return {calls,older:localStorage.getItem(first),later:localStorage.getItem(second)};
 },{first,second});
 assert.deepEqual(recovered,{calls:[['juden_ga',a,t]],older:null,later:null});
 await left.evaluate(({t,first})=>{
  localStorage.clear();
  localStorage.setItem(first,JSON.stringify({startedAt:t,legacyAttempted:false}));
  window.pending=make(async()=>{await new Promise(resolve=>window.allowMove=resolve);return true;});
 },{first,t});
 await left.waitForFunction(()=>typeof allowMove==='function');
 await right.evaluate(({first,t})=>localStorage.setItem(first,JSON.stringify({startedAt:t+50,legacyAttempted:false})),{first,t});
 await left.evaluate(async()=>{allowMove();await pending.flush();});
 assert.deepEqual(await right.evaluate(first=>JSON.parse(localStorage.getItem(first)),first),{startedAt:t+50,legacyAttempted:false});
 console.log(engine+': a deferred start does not block a later JST-day start; a newer local value is never deleted.');
 const compound=await browser.newContext({serviceWorkers:'block'});
 await compound.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
 const writer=await compound.newPage();
 await writer.goto(origin);
 const key='juden_ga:play-start-handoff:v1:33333333-3333-4333-8333-333333333333';
 const backupDb='juden_ga:pre-client-start-backup:v1';
 const saved=page=>page.evaluate(dbName=>new Promise((resolve,reject)=>{
   const open=indexedDB.open(dbName,1);
   open.onupgradeneeded=()=>open.transaction.abort();
   open.onerror=()=>reject(open.error);
   open.onsuccess=()=>{
     const db=open.result, tx=db.transaction('receipts','readonly');
     const data=tx.objectStore('receipts').getAll();
     data.onerror=()=>{db.close();reject(data.error);};
     data.onsuccess=()=>{db.close();resolve(data.result.map(JSON.parse));};
   };
 }),backupDb);
 const fault=await writer.evaluate(async({key,backupDb,t})=>{
   const id=key.split(':').at(-1);
   const idle=make(()=>false,{host:{indexedDB,IDBKeyRange}});
   await idle.flush();
   const cold=(await indexedDB.databases()).some(db=>db.name===backupDb);
   let attempts=0;
   const badStore={length:0,key:()=>null,getItem:()=>null,setItem(){throw Error('isolated quota full');},removeItem(){}};
   const blocked=make(()=>false,{load:async()=>{attempts++;throw Error('isolated 503');},host:{localStorage:badStore,indexedDB,IDBKeyRange}});
   blocked.record(id);
   await blocked.flush();
   return {attempts,local:localStorage.getItem(key),cold,t};
 },{key,backupDb,t});
 assert.equal(fault.attempts,1);
 assert.equal(fault.local,null);
 assert.equal(fault.cold,false);
 assert.deepEqual(await saved(writer),[{startedAt:t,legacyAttempted:false}]);
 await writer.close();
 const [reload,sibling]=await Promise.all([compound.newPage(),compound.newPage()]);
 await Promise.all([reload.goto(origin),sibling.goto(origin)]);
 const restored=page=>page.evaluate(async()=>{
   const received=[];
   const receiver=Object.assign(()=>false,{durable:async(slug,record)=>{
     received.push({slug,...record});
     await new Promise(resolve=>window.setTimeout(resolve,80));
     return true;
   }});
   const client=make(receiver,{host:{indexedDB,IDBKeyRange}});
   await client.flush();
   await client.flush();
   return received;
 });
 const opened=(await Promise.all([restored(reload),restored(sibling)])).flat();
 assert.deepEqual(opened,[{slug:'juden_ga',id:key.split(':').at(-1),mode:'default',startedAt:t,legacyOwned:true}]);
 assert.deepEqual(await saved(reload),[]);
 assert.deepEqual(await restored(sibling),[]);
 await reload.evaluate(async({key,backupDb,t})=>{
   const open=indexedDB.open(backupDb,1);
   await new Promise((resolve,reject)=>{
     open.onerror=()=>reject(open.error);
     open.onsuccess=()=>{
       const db=open.result, tx=db.transaction('receipts','readwrite');
       tx.oncomplete=()=>{db.close();resolve();};tx.onabort=()=>{db.close();reject(tx.error);};
       tx.objectStore('receipts').put(JSON.stringify({startedAt:t,legacyAttempted:false}),key);
     };
   });
   localStorage.setItem(key,JSON.stringify({startedAt:t+3000,legacyAttempted:false}));
 },{key,backupDb,t});
 assert.deepEqual(await restored(sibling),[],'conflicting durable copies must not send');
 assert.deepEqual(await saved(reload),[{startedAt:t,legacyAttempted:false}]);
 assert.deepEqual(await reload.evaluate(key=>JSON.parse(localStorage.getItem(key)),key),{startedAt:t+3000,legacyAttempted:false});
 const delayed=await compound.newPage();
 await delayed.goto(origin);
 const coldRetry=await delayed.evaluate(async({key,t,backupDb})=>{
   const coldKey=key.replace(key.split(':').at(-1),'44444444-4444-4444-8444-444444444444');
   const id=coldKey.split(':').at(-1);
   await new Promise((resolve,reject)=>{
     const open=indexedDB.open(backupDb,1);
     open.onerror=()=>reject(open.error);
     open.onsuccess=()=>{
       const db=open.result, tx=db.transaction('receipts','readwrite');
       tx.oncomplete=()=>{db.close();resolve();};tx.onabort=()=>{db.close();reject(tx.error);};
       tx.objectStore('receipts').put(JSON.stringify({startedAt:t,legacyAttempted:true}),coldKey);
     };
   });
   let denied=true, time=t+5000, n=0;
   const calls=[], timers=new Map();
   const receiver=Object.assign(()=>false,{durable:async(slug,record)=>{calls.push({slug,...record});return true;}});
   const host={IDBKeyRange,setTimeout(fn,delay){timers.set(++n,{fn,delay});return n;},clearTimeout(id){timers.delete(id);}};
   Object.defineProperty(host,'indexedDB',{enumerable:true,get(){return window.getColdIndexedDB();}});
   window.getColdIndexedDB=()=>{if(denied)throw new DOMException('temporary denial','SecurityError');return indexedDB;};
   const client=make(receiver,{host,clock:{now:()=>time}});
   await client.flush();
   const before=calls.slice(), arms=[...timers.values()].map(x=>x.delay);
   const originalTimer=[...timers.keys()][0];
   denied=false; time+=29999;
   for (let i=0;i<8;i++) await client.flush();
   const early=[calls.length,[...timers.keys()][0],timers.size];
   time+=1;
   for(const [k,{fn}] of [...timers]){timers.delete(k);await fn();}
   await client.flush();
   return {id,before,arms,calls,early,originalTimer,remainingTimers:timers.size};
 },{key,backupDb,t});
 assert.deepEqual(coldRetry.before,[]);
 assert.deepEqual(coldRetry.arms,[30000]);
 assert.deepEqual(coldRetry.early,[0,coldRetry.originalTimer,1]);
 assert.equal(coldRetry.remainingTimers,0);
 assert.deepEqual(coldRetry.calls,[{slug:'juden_ga',id:coldRetry.id,mode:'default',startedAt:t,legacyOwned:true}]);
 await delayed.close();
 const afterAck=await compound.newPage();
 await afterAck.goto(origin);
 assert.deepEqual(await restored(afterAck),[],'reopening after acknowledged recovery does not send it again');
 assert.deepEqual(await saved(afterAck),[{startedAt:t,legacyAttempted:false}],'only the deliberately conflicting backup remains');
 await compound.close();
 const offline=await ctx.newPage();await offline.goto(origin);
 const retained=await offline.evaluate(({b,second,t})=>{
  let writable=false,n=0,loads=0;
  const wake=new Map();
  const host={navigator:{onLine:false},indexedDB:{open(){return {};}},
   get localStorage(){if(!writable)throw Error('fixture denied');return localStorage;},
   setTimeout(fn){wake.set(++n,fn);return n;},clearTimeout(k){wake.delete(k);}};
  const q=make(()=>{throw Error('external transfer');},{host,load:async()=>{loads++;throw Error('offline');}});
  q.record(b);
  const before=localStorage.getItem(second);
  if(wake.size!==1)throw Error('independent retry did not arm');
  writable=true;
  for(const [k,fn] of [...wake]){wake.delete(k);fn();}
  return {before,after:JSON.parse(localStorage.getItem(second)),loads,wakes:wake.size};
 },{b,second,t});
 assert.deepEqual(retained,{before:null,after:{startedAt:t,legacyAttempted:false},loads:0,wakes:0});
 await offline.close();
 const reopened=await ctx.newPage();await reopened.goto(origin);
 assert.deepEqual(await reopened.evaluate(key=>JSON.parse(localStorage.getItem(key)),second),retained.after);
 await reopened.close();
 console.log(engine+': a failed module import and denied LocalStorage preserve an exact IndexedDB-only start across close, reopen and two concurrent tabs.');
}finally{await browser?.close();server.close();}
