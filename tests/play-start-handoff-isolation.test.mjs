import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const src=html.slice(html.indexOf('const START_COUNT_SLUG = "juden_ga";'),html.indexOf('return createJuudenStartHandoff(win);'));
const expose=vm.runInNewContext(src+'\ncreateJuudenStartHandoff');
const prefix='juden_ga:play-start-handoff:v1:';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
const at=Date.parse('2026-12-09T14:59:59Z');
const raw=i=>JSON.stringify({startedAt:at+i,legacyAttempted:false});
function fixture(write,arr=[[prefix+a,raw(0)],[prefix+b,raw(1)]],lockRequest){
 const rows=new Map(arr),events=[],timers=[];let clock=at,loads=0;
 const win={navigator:{onLine:true,locks:lockRequest?{request:lockRequest}:undefined},localStorage:{get length(){return rows.size;},key:i=>[...rows.keys()][i]??null,
  getItem:k=>rows.get(k)??null,setItem:(k,v)=>rows.set(k,v),removeItem:k=>rows.delete(k)},
  addEventListener(){},dispatchEvent:e=>events.push(e),setTimeout:(_f,d)=>{timers.push(d);return 1;},clearTimeout(){}};
 const handoff=expose(win,{enabled:true,now:()=>clock,load:async()=>{loads++;return {PLAY_START_DURABLE_HANDOFF:1,recordPlayStart:write};}});
 return {rows,handoff,timers,move:ms=>{clock=at+ms;},loads:()=>loads};
}
for(const throws of [false,true])test('a '+(throws?'throw':'negative receipt')+' cannot stop the following start',async()=>{
 const calls=[];
 const f=fixture(async (slug,p)=>{
   calls.push([slug,p.id,p.startedAt]);
   if(p.id===a){if(throws)throw Error('deferred');return false;}
   return true;
 });
 await f.handoff.flush();
 assert.deepEqual(calls,[['juden_ga',a,at],['juden_ga',b,at+1]]);
 assert.equal(f.rows.get(prefix+a),raw(0));
 assert.equal(f.rows.has(prefix+b),false);
});
test('a concurrent different value is not deleted after handing off the earlier receipt',async()=>{
 let release, entered;
 const gate=new Promise(r=>release=r),started=new Promise(r=>entered=r);
 const f=fixture(async()=>{entered();await gate;return true;},[[prefix+a,raw(0)]]);
 await started;
 f.rows.set(prefix+a,raw(12));
 release();
 await f.handoff.flush();
 assert.equal(f.rows.get(prefix+a),raw(12));
});

test('a valid module is reused across retrying one deferred start',async()=>{
 let accepted=false;
 const f=fixture(async()=>accepted,[[prefix+a,raw(0)]]);
 await f.handoff.flush();
 assert.ok(f.rows.has(prefix+a));
 accepted=true;
 f.move(40000);
 await f.handoff.flush();
 assert.equal(f.rows.has(prefix+a),false);
 assert.equal(f.loads(),1);
});

test('a synchronous storage denial falls back to the durable receiver with the same ID and time',async()=>{
 const offered=[];
 const receiver=async()=>false;
 receiver.durable=async (slug,data)=>{offered.push([slug,data.id,data.startedAt]);return true;};
 const f=fixture(receiver,[[prefix+a,raw(0)]]);
 await f.handoff.flush();
 assert.deepEqual(offered,[['juden_ga',a,at]]);
 assert.equal(f.rows.has(prefix+a),false);
});

test('reopening does not recreate a saved start transferred while a different tab held the lock',async()=>{
 let release, entered, sent=0;
 const ready=new Promise(r=>entered=r),hold=new Promise(r=>release=r);
 const lock=async (_key,_opts,callback)=>{entered();await hold;return callback({});};
 const f=fixture(()=>{sent++;return true;},[[prefix+a,raw(0)]],lock);
 await ready;
 f.rows.delete(prefix+a);
 release();
 await f.handoff.flush();
 assert.equal(sent,0);
 assert.equal(f.rows.has(prefix+a),false);
});

for(const kind of ['timer','pagehide','indexeddb request in flight'])test('local save recovers while offline: '+kind,()=>{
 const rows=new Map(),callbacks=new Map(),listeners=new Map();let writable=false,k=0,loads=0,current=at+981;
 const win={navigator:{onLine:false},indexedDB:kind.startsWith('indexeddb')?{open:()=>({})}:undefined,
  get localStorage(){if(!writable)throw Error('temporarily unavailable');return {get length(){return rows.size},key:i=>[...rows.keys()][i],getItem:k=>rows.get(k)??null,setItem:(k,v)=>rows.set(k,v)};},
  addEventListener:(event,fn)=>listeners.set(event,fn),dispatchEvent(){},
  setTimeout(fn){callbacks.set(++k,fn);return k;},clearTimeout:n=>callbacks.delete(n)};
 const queue=expose(win,{enabled:true,now:()=>current,load:async()=>{loads++;throw Error('offline');}});
 queue.record(a);assert.equal(rows.size,0);
 writable=true;current+=2000;
 if(kind==='pagehide')listeners.get('pagehide')();
 else for(const [n,fn] of [...callbacks]){callbacks.delete(n);fn();}
 assert.equal(rows.get(prefix+a),raw(981));assert.equal(callbacks.size,0);assert.equal(loads,0);
});

function playableWindow(){
  const part=(from,to)=>{
    const a=html.indexOf(from),b=html.indexOf(to,a+1);
    assert.ok(a>=0&&b>a,from);return html.slice(a,b);
  };
  const events={},starts=[],noop=()=>{};
  let screen='home',pending=null;
  const host={document:{hidden:false,addEventListener:(k,f)=>events[k]=f},
    window:{addEventListener:(k,f)=>events[k]=f},countdownScreen:{classList:{contains:()=>screen==='countdown'}},
    setTimer:fn=>pending=fn,clearTimer:()=>pending=null,showScreen:s=>screen=s,
    clearOnlineDisplays:noop,setResultButtonsVisible:noop,renderGame:noop,chooseMasterCard:noop,
    countdownNumber:{},resultAA:{},messageBox:{},t:noop,
    playStartHandoff:{record:()=>starts.push(screen)}};
  const api=vm.runInNewContext('let state,cardId,currentResult,scoreSubmitted;\n'+
    part('function createCard(', 'function randomInt(')+
    part('let playCountdownEpoch','function createPlayStartHandoffForGame')+
    part('function startGame()', 'function chooseMasterCard()')+
    '\n({beginCountdown,prepareTurn})',host);
  return {starts,...api,fire(n=1){while(n--){const f=pending;pending=null;assert.ok(f);f()}},
    emit:k=>events[k]?.(),hide(v){host.document.hidden=v;events.visibilitychange?.()},
    leave(){screen='home';pending=null},get label(){return host.countdownNumber.textContent}};
}

test('final countdown tick while hidden waits for a visible hand, once only',()=>{
  const w=playableWindow();w.beginCountdown();w.fire(3);w.hide(true);w.fire();
  assert.deepEqual(w.starts,[]);w.emit('pageshow');assert.deepEqual(w.starts,[]);
  w.hide(false);w.hide(false);w.emit('pageshow');w.prepareTurn();
  assert.deepEqual(w.starts,['game']);
});

test('pagehide preserves the next countdown label and an old replay cannot start a new one',()=>{
  const w=playableWindow();w.beginCountdown();w.emit('pagehide');w.fire();
  assert.equal(w.label,'3');w.hide(false);assert.equal(w.label,'3');
  w.emit('pageshow');assert.equal(w.label,'2');w.fire(2);w.hide(true);w.fire();
  w.leave();w.beginCountdown();w.hide(false);w.emit('pageshow');assert.deepEqual(w.starts,[]);
  w.fire(4);assert.deepEqual(w.starts,['game']);w.beginCountdown();w.fire(4);
  assert.deepEqual(w.starts,['game','game']);
});
