// Native keyboard input and viewport changes for ?check=roster. CDP pipe keeps
// this runner dependency-free on Node 20 and avoids reserving a debugging port.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
const [chrome, base, theme, scheme, size] = process.argv.slice(2);
const debug = (...args) => { if (process.env.ROSTER_DEBUG) console.error(...args); };
const [width,height] = size.split(',').map(Number);
const fixture = JSON.parse(readFileSync(new URL('../src/data/fixture.json',import.meta.url))).board;
const sample = fixture.players;
fixture.players = Array.from({length:24},(_,i)=>({
  ...sample[i%sample.length], place:i+1, id:'r'+(i+1), name:i===23?'Extra Long Demo Player Name':'Player '+(i+1),
  rating:400-i, events:[], placing:i%2===0,
}));
const profile = mkdtempSync(join(tmpdir(),'ranked-roster-'));
const proc = spawn(chrome,['--user-data-dir='+profile,'--remote-debugging-pipe','--use-angle=swiftshader',
  '--enable-unsafe-swiftshader','--force-prefers-reduced-motion','--no-first-run','about:blank'],{stdio:['ignore','ignore','ignore','pipe','pipe']});
const exited = once(proc,'exit');
const pending=new Map(); let seq=0, session, buffer='';
function call(method,params={},sessionId=session) {
  return new Promise((resolve,reject)=>{
    if (method!=='Runtime.evaluate') debug(method);
    const id=++seq; pending.set(id,{resolve,reject});
    proc.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0');
  });
}
const resize = (width,height) => call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
async function input({key,width,height}) {
  if (!key) return resize(width,height);
  const vk={Tab:9,Enter:13,Escape:27}[key];
  for(const type of ['keyDown','keyUp']) await call('Input.dispatchKeyEvent',{type,key,code:key,text:key==='Enter' && type==='keyDown'?'\r':'',windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});
}
proc.stdio[4].setEncoding('utf8');
proc.stdio[4].on('data',chunk=>{
  buffer+=chunk;
  for(let i;(i=buffer.indexOf('\0'))>=0;) {
    const msg=JSON.parse(buffer.slice(0,i)); buffer=buffer.slice(i+1);
    if (msg.method==='Runtime.exceptionThrown') debug(msg.params.exceptionDetails);
    const p=pending.get(msg.id);
    if(p) { pending.delete(msg.id); msg.error?p.reject(Error(msg.error.message)):p.resolve(msg.result); }
    if(msg.method==='Runtime.bindingCalled' && msg.params.name==='rosterCommand')
      input(JSON.parse(msg.params.payload)).then(()=>call('Runtime.evaluate',{expression:'window.rosterResume()'}))
        .catch(e=>console.error(e.message));
  }
});
exited.then(()=>{for(const p of pending.values()) p.reject(Error('Chrome exited'));});
let title='starting Chrome';
const timer=setTimeout(()=>{console.error('timeout:',title); proc.kill('SIGKILL');},120000);
try {
  const {targetInfos}=await call('Target.getTargets');
  ({sessionId:session}=await call('Target.attachToTarget',{targetId:targetInfos.find(t=>t.type==='page').targetId,flatten:true}));
  await call('Runtime.enable'); await call('Page.enable'); await resize(width,height);
  await call('Runtime.addBinding',{name:'rosterCommand'});
  // Fake only the API, before the real loader runs. Nothing contacts an app server.
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`
    const nativeFetch=window.fetch;
    window.rosterBoard=${JSON.stringify(fixture)};
    window.fetch=(url,...rest)=>{
      const path=new URL(url.url??url,location.href).pathname;
      if (!path.includes('/api/')) return nativeFetch(url,...rest);
      const body=path.endsWith('/board')?window.rosterBoard:path.endsWith('/me')?{player:${JSON.stringify(scheme==='dark'?'r23':null)}}:null;
      return Promise.resolve(Response.json(body,{status:body?200:404}));
    };
    window.rosterInput=command=>new Promise(resolve=>{window.rosterResume=resolve;rosterCommand(JSON.stringify(command));});`});
  await call('Page.navigate',{url:base+'?demo=1&quiet=1&check=roster&theme='+theme+'&scheme='+scheme+'&width='+width+(width===1920 && scheme==='dark'?'&select=r1':'')});
  let result;
  while(!result) {
    const r=await call('Runtime.evaluate',{expression:'document.title',returnByValue:true});
    if(r.result.value!==title) debug(title=r.result.value);
    try {result=JSON.parse(r.result.value);} catch {}
    if(!result) await new Promise(resolve=>setTimeout(resolve,100));
  }
  console.log('roster',theme,scheme,size,JSON.stringify(result)); if(!result.ok) process.exitCode=1;
} catch(e) {console.error('roster',theme,scheme,size,e.message);process.exitCode=1;}
finally { clearTimeout(timer);proc.kill(); await exited;rmSync(profile,{force:true,recursive:true,maxRetries:3}); }
