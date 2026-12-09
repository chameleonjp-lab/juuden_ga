import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
const impl=html.slice(html.indexOf('const START_COUNT_SLUG = "juden_ga";'),html.indexOf('return createJuudenStartHandoff(win);'));
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
const first='juden_ga:play-start-handoff:v1:'+a,second='juden_ga:play-start-handoff:v1:'+b;
const t=Date.parse('2026-12-09T14:59:59Z');
const server=createServer((_req,res)=>res.writeHead(200,{'content-type':'text/html'}).end(`<!doctype html><script>
 ${impl}
 window.make=function(write){
   const host={navigator,localStorage,crypto,dispatchEvent:event=>dispatchEvent(event),
     addEventListener(){},setTimeout(){return 1},clearTimeout(){}};
   return createJuudenStartHandoff(host,{enabled:true,now:()=>${t},load:async()=>({PLAY_START_DURABLE_HANDOFF:1,recordPlayStart:write})});
 };
 </script>`));
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try {
 browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']});
 const ctx=await browser.newContext();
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
 await left.evaluate(({t,first})=>{
  localStorage.clear();
  localStorage.setItem(first,JSON.stringify({startedAt:t,legacyAttempted:false}));
  window.pending=make(async()=>{await new Promise(resolve=>window.allowMove=resolve);return true;});
 },{first,t});
 await left.waitForFunction(()=>typeof allowMove==='function');
 await right.evaluate(({first,t})=>localStorage.setItem(first,JSON.stringify({startedAt:t+50,legacyAttempted:false})),{first,t});
 await left.evaluate(async()=>{allowMove();await pending.flush();});
 assert.deepEqual(await right.evaluate(first=>JSON.parse(localStorage.getItem(first)),first),{startedAt:t+50,legacyAttempted:false});
 console.log('Chromium: a deferred start does not block a later JST-day start; a newer local value is never deleted.');
}finally{await browser?.close();server.close();}
