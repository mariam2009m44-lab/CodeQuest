// Watch-only unit videos live on the map card, not inside the unit exam page: every unit
// that has a video shows a chip on its map card, the chip opens a player over the map, and
// the exam page itself shows just the exam. Fixtures only: stubbed sign-in.
const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path'),assert=require('assert/strict');
const root=path.resolve(__dirname,'../..');
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.mp4':'video/mp4','.woff2':'font/woff2'};
const units=JSON.parse(fs.readFileSync(path.join(root,'learning-studio/units.json'),'utf8'));

// --- config (no browser needed) ---
const cfg=JSON.parse(fs.readFileSync(path.join(root,'learning-studio/unit-videos.json'),'utf8'));
const unitKeys=new Set(units.map(u=>u.language+'-'+u.unit));
for(const [key,e] of Object.entries(cfg)){
  if(key.startsWith('_'))continue;
  assert.ok(unitKeys.has(key),key+' is a real unit key (<language>-<unit>)');
  for(const k of ['src','poster']) assert.ok(fs.existsSync(path.join(root,e[k])),e[k]+' exists');
  assert.ok(fs.statSync(path.join(root,e.src)).size<25*1024*1024,'unit video stays small for the free tier');
  assert.ok(e.title&&e.description&&e.badge,'unit video has a badge, a title and a description');
}
assert.ok(cfg['cpp-1'],'the C++ unit 1 review is configured');
// Every Python unit carries a video card, unit 5 included.
for(let u=1;u<=12;u++){assert.ok(cfg['python-'+u],'python unit '+u+' has a unit video card');}
for(const k of ['python-2','python-3','python-4','python-5','python-6','python-7','python-8','python-9','python-10','python-11','python-12']){assert.equal(cfg[k].badge,'فيديو الوحدة',k+' keeps the unit video badge');assert.equal(cfg[k].src,'/assets/videos/cody-python-unit-'+k.split('-')[1]+'.mp4',k+' points at its own file');}
assert.equal(cfg['python-5'].title,'دورية الاستكشاف');
// The exam page shows just the exam: no video card, no import of the card module.
const quizSrc=fs.readFileSync(path.join(root,'learning-studio/quiz.mjs'),'utf8');
assert.ok(!/showUnitVideo/.test(quizSrc),'the unit exam page no longer mounts a video card');
assert.ok(!/unit-video\.mjs/.test(quizSrc),'the unit exam page no longer imports the unit video module');
// The map builds the chip from the same config and opens the player over the map.
const cw=fs.readFileSync(path.join(root,'js/course-world.js'),'utf8');
assert.ok(/learning-studio\/unit-videos\.json/.test(cw),'the map reads the unit video config');
assert.ok(/cw-unit-video/.test(cw),'the map renders a video chip per unit');
assert.ok(/cw-video-modal/.test(cw),'the map has its own player');

(async()=>{
const srv=http.createServer((q,s)=>{
  const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));
  let buf;try{buf=fs.readFileSync(f)}catch{s.writeHead(404);s.end('x');return}
  const type=types[path.extname(f)]||'text/plain';
  const range=/bytes=(\d+)-(\d*)/.exec(q.headers.range||'');
  if(range&&path.extname(f)==='.mp4'){const a=Number(range[1]),b=range[2]?Number(range[2]):buf.length-1;
    s.writeHead(206,{'content-type':type,'accept-ranges':'bytes','content-range':`bytes ${a}-${b}/${buf.length}`,'content-length':b-a+1});s.end(buf.subarray(a,b+1));return}
  s.writeHead(200,{'content-type':type,'accept-ranges':'bytes','content-length':buf.length});s.end(buf)});
await new Promise(r=>srv.listen(0,r));const L='http://localhost:'+srv.address().port;
const b=await chromium.launch();
const passes=(lang,unit,uid)=>Object.fromEntries(units.find(u=>u.language===lang&&u.unit===unit).lessons.map(l=>['codequest_studio_lessontest_'+uid+'_'+lang+'_'+l.id,JSON.stringify({passed:true,percent:100})]));
const ctx=async(viewport)=>{const c=await b.newContext({viewport});
  await c.route('**/js/firebase-config.js',r=>r.fulfill({contentType:'text/javascript',body:`export const auth={currentUser:{uid:'u1',getIdToken:async()=>'tok',displayName:'طالب'}};export const db={};export const app={};`}));
  await c.route('**/js/auth.js',r=>r.fulfill({contentType:'text/javascript',body:`export async function requireUser(){return {uid:'u1',getIdToken:async()=>'tok',displayName:'طالب'}};export async function getLessonProgress(){return []};export function currentUid(){return 'u1'}`}));
  await c.route('https://codequest.mariam2009m44.workers.dev/**',r=>r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({wallet:{xp:120,stars:5,level:2}})}));
  await c.route(/^https?:\/\/(?!localhost)(?!codequest\.mariam)/,r=>r.abort());
  return c};
const openMap=async(lang)=>{const c=await ctx({width:390,height:844});const p=await c.newPage();const errs=[];
  p.on('pageerror',e=>errs.push(e.message.slice(0,80)));
  await p.goto(L+'/course-path.html?lang='+lang);await p.waitForSelector('.cw-unit');await p.waitForTimeout(400);
  const welcome=p.locator('#cwWelcome');
  if(await welcome.count()&&!(await welcome.evaluate(el=>el.hidden))){await p.locator('#cwWelcomeSkip').click();await p.waitForTimeout(300)}
  return {c,p,errs}};
const openExam=async(url,seed)=>{const c=await ctx({width:390,height:844});const p=await c.newPage();const errs=[];
  p.on('pageerror',e=>errs.push(e.message.slice(0,80)));
  await p.goto(L+'/learning-studio/index.html');await p.evaluate(s=>{for(const [k,v] of Object.entries(s))localStorage.setItem(k,v)},seed);
  await p.goto(L+url);await p.waitForSelector('.quiz-item');await p.waitForTimeout(400);
  return {c,p,errs}};
try{
 // 1. Python map: a chip on every unit, unit 5 included, and the chip opens the player
 {const {c,p,errs}=await openMap('python');
  const r=await p.evaluate(()=>{const chips=[...document.querySelectorAll('.cw-unit-video')].map(x=>x.dataset.videoKey);
   const u5=document.querySelector('.cw-unit-video[data-video-key="python-5"]');
   return {chips,units:document.querySelectorAll('.cw-unit').length,aria:u5&&u5.getAttribute('aria-label'),label:u5&&u5.querySelector('.cw-unit-video-label').textContent,ov:document.documentElement.scrollWidth>innerWidth+1}});
  assert.equal(r.units,12,'all twelve Python units render');
  for(let u=1;u<=12;u++)assert.ok(r.chips.includes('python-'+u),'python unit '+u+' shows its video chip');
  assert.equal(r.label,'فيديو الوحدة');
  assert.match(r.aria,/دورية الاستكشاف/,'the unit 5 chip names its video');
  assert.equal(r.ov,false,'no horizontal overflow at 390');
  await p.locator('.cw-unit-video[data-video-key="python-5"]').click();
  await p.waitForSelector('.cw-video-modal:not([hidden])');
  const m=await p.evaluate(()=>{const el=document.querySelector('.cw-video-modal'),v=el.querySelector('video');
   return {title:el.querySelector('#cwVideoTitle').textContent,src:v.getAttribute('src'),poster:v.getAttribute('poster'),meta:el.querySelector('.cw-video-meta').textContent,ov:document.documentElement.scrollWidth>innerWidth+1}});
  assert.equal(m.title,'دورية الاستكشاف');
  assert.equal(m.src,'/assets/videos/cody-python-unit-5.mp4');
  assert.equal(m.poster,'/assets/videos/cody-python-unit-5.jpg');
  assert.match(m.meta,/مشاهدة فقط/);
  assert.equal(m.ov,false,'the player does not overflow at 390');
  const play=await p.evaluate(async()=>{const v=document.querySelector('.cw-video-modal video');v.muted=true;
   const meta=new Promise(r=>{if(v.readyState>=1)return r();v.addEventListener('loadedmetadata',()=>r(),{once:true});setTimeout(r,12000)});
   const pr=v.play().then(()=>null,e=>'play '+e.message);await meta;const dur=v.duration;const failed=await pr;
   if(failed)return {err:failed,dur};await new Promise(r=>setTimeout(r,2000));return {dur,t:v.currentTime,vw:v.videoWidth,err:v.error&&v.error.code}});
  assert.ok(!play.err,'the in-map player plays: '+play.err);
  assert.ok(play.t>0.5,'playback advances ('+play.t+')');
  assert.ok(play.dur>598&&play.dur<602,'the unit 5 video is ten minutes ('+play.dur+')');
  assert.ok(play.vw>0,'frames decode');
  assert.deepEqual(errs,[]);
  await p.locator('.cw-video-close').click();await p.waitForTimeout(300);
  assert.equal(await p.evaluate(()=>document.querySelector('.cw-video-modal').hidden),true,'the player closes');
  await c.close()}
 // 2. C++ map: the review chips are all there
 {const {c,p}=await openMap('cpp');
  const chips=await p.evaluate(()=>[...document.querySelectorAll('.cw-unit-video')].map(x=>x.dataset.videoKey));
  for(let u=1;u<=7;u++)assert.ok(chips.includes('cpp-'+u),'cpp unit '+u+' shows its chip');
  await c.close()}
 // 3. Java map: all eight units carry their recorded unit video
 {const {c,p,errs}=await openMap('java');
  const chips=await p.evaluate(()=>[...document.querySelectorAll('.cw-unit-video')].map(x=>x.dataset.videoKey));
  assert.deepEqual(chips,['java-1','java-2','java-3','java-4','java-5','java-6','java-7','java-8'],'every Java unit with a video shows a chip');
  for(let u=1;u<=8;u++)assert.ok(chips.includes('java-'+u),'java unit '+u+' has its chip');
  const aria=await p.evaluate(()=>document.querySelector('.cw-unit-video[data-video-key="java-1"]').getAttribute('aria-label'));
  assert.match(aria,/فتح محطة Java/,'the unit 1 chip names its video');
  await p.locator('.cw-unit-video[data-video-key="java-1"]').click();
  await p.waitForSelector('.cw-video-modal:not([hidden])');
  const m=await p.evaluate(()=>{const el=document.querySelector('.cw-video-modal'),v=el.querySelector('video');
   return {src:v.getAttribute('src'),poster:v.getAttribute('poster'),title:el.querySelector('#cwVideoTitle').textContent};});
  assert.equal(m.src,'/assets/videos/cody-java-unit-1.mp4','the Java unit 1 player points at its own file');
  assert.equal(m.poster,'/assets/videos/cody-java-unit-1.jpg');
  assert.equal(m.title,'فتح محطة Java');
  assert.deepEqual(errs,[]);
  assert.ok(await p.locator('.cw-unit').count()>0,'the Java map still renders');
  await c.close()}
 // 4. The exam pages show just the exam, with no video card above the questions
 for(const [lang,unit,seed] of [['python',5,{...passes('python',5,'u1'),codequest_studio_quiz_u1_python_4:JSON.stringify({passed:true})}],['cpp',1,passes('cpp',1,'u1')]]){
  const {c,p,errs}=await openExam('/learning-studio/quiz.html?lang='+lang+'&unit='+unit+'&uid=u1&gate=1',seed);
  assert.equal(await p.locator('#unitVideo').count(),0,lang+' unit '+unit+' exam has no video card');
  assert.equal(await p.locator('.unit-review').count(),0,lang+' unit '+unit+' exam has no review card');
  assert.ok(await p.locator('.quiz-item').count()>=1,'the questions still render');
  await p.locator('.quiz-item .choices button').first().click();await p.waitForTimeout(300);
  assert.ok(await p.locator('.quiz-item .bubble:not([hidden])').count()>0,'answering still works');
  assert.deepEqual(errs,[]);
  await c.close()}
 console.log('unit video ok (fixture): map chips per unit, in-map player, no card on the exam page');
}finally{await b.close();srv.close()}})().catch(e=>{console.error(String(e.stack||e).slice(0,600));process.exit(1)});
