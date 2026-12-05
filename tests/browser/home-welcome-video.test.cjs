// Home page "ابدأ من هنا" welcome video: card between hero and paths, not autoplaying, native controls, preload none,
// plays, no overflow at 320/390/1280, light theme readable. Static server, no sign-in needed.
const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path'),assert=require('assert/strict');
const root=path.resolve(__dirname,'../..');
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.mp4':'video/mp4','.xml':'text/xml','.txt':'text/plain'};
for(const f of ['assets/videos/cody-welcome.mp4','assets/videos/cody-welcome.jpg'])assert.ok(fs.existsSync(path.join(root,f)),f+' exists');
assert.ok(fs.statSync(path.join(root,'assets/videos/cody-welcome.mp4')).size<25*1024*1024,'welcome video stays small for the free tier');
(async()=>{
const srv=http.createServer((q,s)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]==='/'?'/index.html':q.url.split('?')[0]));let buf;try{buf=fs.readFileSync(f)}catch{s.writeHead(404);s.end('x');return}
 const type=types[path.extname(f)]||'text/plain';const r=/bytes=(\d+)-(\d*)/.exec(q.headers.range||'');
 if(r&&path.extname(f)==='.mp4'){const a=+r[1],b=r[2]?+r[2]:buf.length-1;s.writeHead(206,{'content-type':type,'accept-ranges':'bytes','content-range':`bytes ${a}-${b}/${buf.length}`,'content-length':b-a+1});s.end(buf.subarray(a,b+1));return}
 s.writeHead(200,{'content-type':type,'accept-ranges':'bytes','content-length':buf.length});s.end(buf)});
await new Promise(r=>srv.listen(0,r));const L='http://localhost:'+srv.address().port;const b=await chromium.launch();
try{
 for(const [w,h,tag] of [[390,844,'m'],[1280,800,'d'],[320,700,'n']]){
  const c=await b.newContext({viewport:{width:w,height:h}});await c.route(/^https?:\/\/(?!localhost)/,r=>r.abort());const p=await c.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message.slice(0,80)));
  await p.goto(L+'/index.html');await p.waitForSelector('#startHereVideo',{state:'attached'});await p.waitForTimeout(800);
  const i=await p.evaluate(()=>{const v=document.getElementById('startHereVideo'),sec=document.getElementById('start-here'),hero=document.getElementById('home'),paths=document.getElementById('paths');
   return {controls:v.controls,preload:v.getAttribute('preload'),autoplay:v.autoplay,paused:v.paused,inline:v.hasAttribute('playsinline'),poster:v.getAttribute('poster'),
    order:!!(hero.compareDocumentPosition(sec)&4)&&!!(sec.compareDocumentPosition(paths)&4),ovf:document.documentElement.scrollWidth>innerWidth+1,
    small:[...sec.querySelectorAll('*')].filter(e=>e.offsetParent&&!e.children.length&&e.textContent.trim()&&parseFloat(getComputedStyle(e).fontSize)<11.5).length,
    heading:document.getElementById('cq-start-title').textContent,anchor:document.querySelector('.cq-start-here__link').getAttribute('href')}});
  assert.equal(i.controls,true);assert.equal(i.preload,'none');assert.equal(i.autoplay,false);assert.equal(i.paused,true,'not autoplaying');assert.equal(i.inline,true);
  assert.match(i.poster,/cody-welcome\.jpg$/);assert.equal(i.order,true,'between hero and paths');assert.equal(i.ovf,false,'no overflow at '+w);assert.equal(i.small,0,'no tiny text');assert.equal(i.anchor,'#paths');
  assert.deepEqual(errs,[]);
  if(tag!=='n'){
   const pl=await p.evaluate(async()=>{const v=document.getElementById('startHereVideo');v.muted=true;const m=new Promise(r=>{if(v.readyState>=1)return r();v.addEventListener('loadedmetadata',()=>r(),{once:true});setTimeout(r,10000)});const pr=v.play().then(()=>null,e=>'fail '+e.message);await m;const f=await pr;if(f)return {err:f};await new Promise(r=>setTimeout(r,2500));return {dur:v.duration,t:v.currentTime,vw:v.videoWidth}});
   assert.ok(!pl.err,pl.err);assert.ok(pl.t>0.5,'plays');assert.ok(pl.dur>78&&pl.dur<80.5,'duration '+pl.dur);assert.ok(pl.vw>0);
   await p.evaluate(()=>document.getElementById('start-here').scrollIntoView());await p.waitForTimeout(300);await p.screenshot({path:`/tmp/home-welcome-${tag}.png`});
  }
  if(tag==='d'){await p.evaluate(()=>document.documentElement.setAttribute('data-theme','light'));await p.waitForTimeout(300);await p.screenshot({path:'/tmp/home-welcome-light.png'})}
  await c.close();
 }
 console.log('home welcome video ok');
}finally{await b.close();srv.close()}})().catch(e=>{console.error(String(e.stack||e).slice(0,600));process.exit(1)});
