// C++ unit 1 review video: a standalone "مراجعة الوحدة" card on the unit test page, above the
// questions, with native controls and preload="none". Fixtures only: stubbed sign-in (?uid=),
// stored lesson-test passes stand in for finished lessons.
const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path'),assert=require('assert/strict');
const root=path.resolve(__dirname,'../..');
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.mp4':'video/mp4'};
const units=JSON.parse(fs.readFileSync(path.join(root,'learning-studio/units.json'),'utf8'));

// --- config + mechanism (no browser needed) ---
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
// Every Python unit carries its own card.
for(let u=1;u<=12;u++){assert.ok(cfg['python-'+u],'python unit '+u+' has a unit video card');}
for(const k of ['python-2','python-3','python-4','python-5','python-6','python-7','python-8','python-9','python-10','python-11','python-12']){assert.equal(cfg[k].badge,'فيديو الوحدة',k+' keeps the unit video badge');assert.equal(cfg[k].src,'/assets/videos/cody-python-unit-'+k.split('-')[1]+'.mp4',k+' points at its own file');}
assert.ok(/showUnitVideo\(\{language:lang,unit\}\)/.test(fs.readFileSync(path.join(root,'learning-studio/quiz.mjs'),'utf8')),'the unit test page loads the unit video');
assert.ok(fs.existsSync(path.join(root,'learning-studio/video-card.mjs')),'shared video card module exists');
assert.ok(/from '\.\/video-card\.mjs'/.test(fs.readFileSync(path.join(root,'learning-studio/lesson-video.mjs'),'utf8')),'the lesson video reuses the shared card');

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
const open=async(url,seed,viewport)=>{const c=await b.newContext({viewport});await c.route(/^https?:\/\/(?!localhost)/,r=>r.abort());
  const p=await c.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message.slice(0,80)));
  await p.goto(L+'/learning-studio/index.html');await p.evaluate(s=>{for(const [k,v] of Object.entries(s))localStorage.setItem(k,v)},seed);
  await p.goto(L+url);await p.waitForTimeout(900);return {c,p,errs}};
try{
 // 2. the Python unit 1 video card: watch only, above the questions, native controls, poster frame
 {const {c,p,errs}=await open('/learning-studio/quiz.html?lang=python&unit=1&uid=u1&gate=1',passes('python',1,'u1'),{width:390,height:844});
  await p.waitForSelector('#unitVideo');
  const k=await p.evaluate(()=>{const box=document.getElementById('unitVideo'),v=box.querySelector('video'),first=document.querySelector('.quiz-item');
   return {title:box.querySelector('h2').textContent,controls:v.controls,preload:v.getAttribute('preload'),src:v.getAttribute('src'),poster:v.getAttribute('poster'),above:!!first&&!!(box.compareDocumentPosition(first)&4),ov:document.documentElement.scrollWidth>innerWidth+1,items:document.querySelectorAll('.quiz-item').length,locked:!!document.getElementById('examLockedMap')}});
  assert.equal(k.locked,false,'the exam is open for this fixture');
  assert.equal(k.title,'رسائل من قاعدة كودي');assert.equal(k.controls,true);assert.equal(k.preload,'none');
  assert.equal(k.src,'/assets/videos/cody-python-unit-1.mp4');assert.equal(k.poster,'/assets/videos/cody-python-unit-1.jpg');
  assert.equal(k.above,true,'the card sits above the questions');assert.equal(k.ov,false);assert.ok(k.items>=1);
  assert.deepEqual(errs,[]);
  await p.setViewportSize({width:1280,height:900});await p.waitForTimeout(300);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  await c.close()}
 // 1. C++ unit 1 exam: card above the questions, plays, exam flow intact
 {const {c,p,errs}=await open('/learning-studio/quiz.html?lang=cpp&unit=1&uid=u1&gate=1',passes('cpp',1,'u1'),{width:390,height:844});
  assert.equal(await p.locator('#examLockedMap').count(),0,'the exam is open for this fixture');
  await p.waitForSelector('#unitVideo');
  const card=await p.evaluate(()=>{const box=document.getElementById('unitVideo'),v=box.querySelector('video'),first=document.querySelector('.quiz-item');
   return {badge:box.querySelector('.unit-review__badge')?.textContent,title:box.querySelector('h2')?.textContent,desc:box.querySelector('.unit-review__desc')?.textContent||'',
    src:v.getAttribute('src'),poster:v.getAttribute('poster'),controls:v.controls,preload:v.getAttribute('preload'),inline:v.hasAttribute('playsinline'),
    beforeQuestion:!!first&&!!(box.compareDocumentPosition(first)&Node.DOCUMENT_POSITION_FOLLOWING),
    h264:v.canPlayType('video/mp4; codecs="avc1.64001f, mp4a.40.2"'),
    w:Math.round(v.getBoundingClientRect().width),overflow:document.documentElement.scrollWidth>innerWidth+1}});
  assert.equal(card.badge,'مراجعة الوحدة');
  assert.equal(card.title,'تشغيل لوحة القيادة');
  assert.match(card.desc,/std::cout/);
  assert.match(card.src,/\/assets\/videos\/cody-cpp-unit-1\.mp4$/);
  assert.match(card.poster,/cody-cpp-unit-1\.jpg$/);
  assert.equal(card.controls,true,'native controls');
  assert.equal(card.preload,'none','preload none keeps the free tier light');
  assert.equal(card.inline,true,'plays inline on phones');
  assert.equal(card.beforeQuestion,true,'the card sits above the questions');
  assert.equal(card.overflow,false,'no horizontal overflow at 390');
  assert.ok(card.w>200,'the video has a real width');
  assert.ok(card.h264,'this Chromium decodes the same h264/aac the page ships');
  const play=await p.evaluate(async()=>{const v=document.querySelector('#unitVideo video');v.muted=true;
   const meta=new Promise(r=>{if(v.readyState>=1&&Number.isFinite(v.duration))return r();v.addEventListener('loadedmetadata',()=>r(),{once:true});setTimeout(r,10000)});
   const pr=v.play().then(()=>null,e=>'play '+e.message);
   await meta;const dur=v.duration;const failed=await pr;if(failed)return {err:failed,dur};
   await new Promise(r=>setTimeout(r,2500));return {dur,t:v.currentTime,paused:v.paused,vw:v.videoWidth,err:v.error&&v.error.code}});
  assert.ok(!play.err,'the video plays: '+play.err);
  assert.ok(play.t>0.5,'playback advances (currentTime '+play.t+')');
  assert.ok(play.dur>78&&play.dur<80.5,'real duration ~79s ('+play.dur+')');
  assert.ok(play.vw>0,'frames decode (videoWidth '+play.vw+')');
  const items=await p.locator('.quiz-item').count();
  assert.ok(items>=4,'the exam questions render ('+items+')');
  await p.locator('.quiz-item .choices button').first().click();
  await p.waitForTimeout(300);
  assert.ok(await p.locator('.quiz-item .bubble:not([hidden])').count()>0,'answering a question still works');
  assert.deepEqual(errs,[],'no page errors');
  await p.screenshot({path:'/tmp/unit-video-390.png'});
  await p.setViewportSize({width:1280,height:900});await p.waitForTimeout(300);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'no horizontal overflow at 1280');
  await p.screenshot({path:'/tmp/unit-video-1280.png'});
  await p.setViewportSize({width:320,height:800});await p.waitForTimeout(300);
  const narrow=await p.evaluate(()=>({ov:document.documentElement.scrollWidth>innerWidth+1,small:[...document.querySelectorAll('#unitVideo *')].filter(e=>e.offsetParent&&!e.children.length&&e.textContent.trim()&&parseFloat(getComputedStyle(e).fontSize)<11.5).length}));
  assert.equal(narrow.ov,false,'no horizontal overflow at 320');
  assert.equal(narrow.small,0,'no tiny text in the card');
  await c.close()}
 // 1b. C++ unit 3 review card: configured, above the questions, plays, exam flow intact
 {assert.ok(cfg['cpp-3'],'the C++ unit 3 review is configured');
  const {c,p,errs}=await open('/learning-studio/quiz.html?lang=cpp&unit=3&uid=u1&gate=1',{...passes('cpp',3,'u1'),codequest_studio_quiz_u1_cpp_2:JSON.stringify({passed:true})},{width:390,height:844});
  await p.waitForSelector('#unitVideo');
  const k=await p.evaluate(()=>{const box=document.getElementById('unitVideo'),v=box.querySelector('video'),first=document.querySelector('.quiz-item');return {title:box.querySelector('h2').textContent,controls:v.controls,preload:v.getAttribute('preload'),above:!!first&&!!(box.compareDocumentPosition(first)&4),ov:document.documentElement.scrollWidth>innerWidth+1,items:document.querySelectorAll('.quiz-item').length}});
  assert.equal(k.title,'رحلات تتكرر بحدود');assert.equal(k.controls,true);assert.equal(k.preload,'none');assert.equal(k.above,true);assert.equal(k.ov,false);assert.ok(k.items>=1);
  const pl=await p.evaluate(async()=>{const v=document.querySelector('#unitVideo video');v.muted=true;const m=new Promise(r=>{if(v.readyState>=1)return r();v.addEventListener('loadedmetadata',()=>r(),{once:true});setTimeout(r,10000)});const pr=v.play().then(()=>null,e=>'fail '+e.message);await m;const f=await pr;if(f)return {err:f};await new Promise(r=>setTimeout(r,2500));return {dur:v.duration,t:v.currentTime,vw:v.videoWidth}});
  assert.ok(!pl.err,pl.err);assert.ok(pl.t>0.5);assert.ok(pl.dur>63&&pl.dur<65.5,'duration '+pl.dur);assert.ok(pl.vw>0);
  await p.locator('.quiz-item .choices button').first().click();await p.waitForTimeout(300);
  assert.ok(await p.locator('.quiz-item .bubble:not([hidden])').count()>0,'answering works');assert.deepEqual(errs,[]);
  await p.setViewportSize({width:1280,height:900});await p.waitForTimeout(300);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  await c.close()}
 // 1c. C++ unit 4 review card: configured, above the questions, plays, exam flow intact
 {assert.ok(cfg['cpp-4'],'the C++ unit 4 review is configured');
  const {c,p,errs}=await open('/learning-studio/quiz.html?lang=cpp&unit=4&uid=u1&gate=1',{...passes('cpp',4,'u1'),codequest_studio_quiz_u1_cpp_3:JSON.stringify({passed:true})},{width:390,height:844});
  await p.waitForSelector('#unitVideo');
  const k=await p.evaluate(()=>{const box=document.getElementById('unitVideo'),v=box.querySelector('video'),first=document.querySelector('.quiz-item');return {title:box.querySelector('h2').textContent,controls:v.controls,preload:v.getAttribute('preload'),above:!!first&&!!(box.compareDocumentPosition(first)&4),ov:document.documentElement.scrollWidth>innerWidth+1,items:document.querySelectorAll('.quiz-item').length}});
  assert.equal(k.title,'وحدات تحكم قابلة لإعادة الاستخدام');assert.equal(k.controls,true);assert.equal(k.preload,'none');assert.equal(k.above,true);assert.equal(k.ov,false);assert.ok(k.items>=1);
  const pl=await p.evaluate(async()=>{const v=document.querySelector('#unitVideo video');v.muted=true;const m=new Promise(r=>{if(v.readyState>=1)return r();v.addEventListener('loadedmetadata',()=>r(),{once:true});setTimeout(r,10000)});const pr=v.play().then(()=>null,e=>'fail '+e.message);await m;const f=await pr;if(f)return {err:f};await new Promise(r=>setTimeout(r,2500));return {dur:v.duration,t:v.currentTime,vw:v.videoWidth}});
  assert.ok(!pl.err,pl.err);assert.ok(pl.t>0.5);assert.ok(pl.dur>54.5&&pl.dur<56.5,'duration '+pl.dur);assert.ok(pl.vw>0);
  await p.locator('.quiz-item .choices button').first().click();await p.waitForTimeout(300);
  assert.ok(await p.locator('.quiz-item .bubble:not([hidden])').count()>0,'answering works');assert.deepEqual(errs,[]);
  await p.setViewportSize({width:1280,height:900});await p.waitForTimeout(300);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  await c.close()}
 // 1d. C++ unit 6 review card: configured, above the questions, plays, exam flow intact
 {assert.ok(cfg['cpp-6'],'the C++ unit 6 review is configured');
  const {c,p,errs}=await open('/learning-studio/quiz.html?lang=cpp&unit=6&uid=u1&gate=1',{...passes('cpp',6,'u1'),codequest_studio_quiz_u1_cpp_5:JSON.stringify({passed:true})},{width:390,height:844});
  await p.waitForSelector('#unitVideo');
  const k=await p.evaluate(()=>{const box=document.getElementById('unitVideo'),v=box.querySelector('video'),first=document.querySelector('.quiz-item');return {title:box.querySelector('h2').textContent,controls:v.controls,preload:v.getAttribute('preload'),above:!!first&&!!(box.compareDocumentPosition(first)&4),ov:document.documentElement.scrollWidth>innerWidth+1,items:document.querySelectorAll('.quiz-item').length}});
  assert.equal(k.title,'مختبر الذاكرة بإشراف');assert.equal(k.controls,true);assert.equal(k.preload,'none');assert.equal(k.above,true);assert.equal(k.ov,false);assert.ok(k.items>=1);
  const pl=await p.evaluate(async()=>{const v=document.querySelector('#unitVideo video');v.muted=true;const m=new Promise(r=>{if(v.readyState>=1)return r();v.addEventListener('loadedmetadata',()=>r(),{once:true});setTimeout(r,10000)});const pr=v.play().then(()=>null,e=>'fail '+e.message);await m;const f=await pr;if(f)return {err:f};await new Promise(r=>setTimeout(r,2500));return {dur:v.duration,t:v.currentTime,vw:v.videoWidth}});
  assert.ok(!pl.err,pl.err);assert.ok(pl.t>0.5);assert.ok(pl.dur>66&&pl.dur<68,'duration '+pl.dur);assert.ok(pl.vw>0);
  await p.locator('.quiz-item .choices button').first().click();await p.waitForTimeout(300);
  assert.ok(await p.locator('.quiz-item .bubble:not([hidden])').count()>0,'answering works');assert.deepEqual(errs,[]);
  await p.setViewportSize({width:1280,height:900});await p.waitForTimeout(300);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  await c.close()}
 // 1e. C++ unit 7 review card: configured, above the questions, plays, exam flow intact
 {assert.ok(cfg['cpp-7'],'the C++ unit 7 review is configured');
  const {c,p,errs}=await open('/learning-studio/quiz.html?lang=cpp&unit=7&uid=u1&gate=1',{...passes('cpp',7,'u1'),codequest_studio_quiz_u1_cpp_6:JSON.stringify({passed:true})},{width:390,height:844});
  await p.waitForSelector('#unitVideo');
  const k=await p.evaluate(()=>{const box=document.getElementById('unitVideo'),v=box.querySelector('video'),first=document.querySelector('.quiz-item');return {title:box.querySelector('h2').textContent,controls:v.controls,preload:v.getAttribute('preload'),above:!!first&&!!(box.compareDocumentPosition(first)&4),ov:document.documentElement.scrollWidth>innerWidth+1,items:document.querySelectorAll('.quiz-item').length}});
  assert.equal(k.title,'أدوات الطاقم العملية');assert.equal(k.controls,true);assert.equal(k.preload,'none');assert.equal(k.above,true);assert.equal(k.ov,false);assert.ok(k.items>=1);
  const pl=await p.evaluate(async()=>{const v=document.querySelector('#unitVideo video');v.muted=true;const m=new Promise(r=>{if(v.readyState>=1)return r();v.addEventListener('loadedmetadata',()=>r(),{once:true});setTimeout(r,10000)});const pr=v.play().then(()=>null,e=>'fail '+e.message);await m;const f=await pr;if(f)return {err:f};await new Promise(r=>setTimeout(r,2500));return {dur:v.duration,t:v.currentTime,vw:v.videoWidth}});
  assert.ok(!pl.err,pl.err);assert.ok(pl.t>0.5);assert.ok(pl.dur>51.5&&pl.dur<54.5,'duration '+pl.dur);assert.ok(pl.vw>0);
  await p.locator('.quiz-item .choices button').first().click();await p.waitForTimeout(300);
  assert.ok(await p.locator('.quiz-item .bubble:not([hidden])').count()>0,'answering works');assert.deepEqual(errs,[]);
  await p.setViewportSize({width:1280,height:900});await p.waitForTimeout(300);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  await c.close()}
 // 1f. C++ unit 2 review card: configured, above the questions, plays, exam flow intact
 {assert.ok(cfg['cpp-2'],'the C++ unit 2 review is configured');
  const {c,p,errs}=await open('/learning-studio/quiz.html?lang=cpp&unit=2&uid=u1&gate=1',{...passes('cpp',2,'u1'),codequest_studio_quiz_u1_cpp_1:JSON.stringify({passed:true})},{width:390,height:844});
  await p.waitForSelector('#unitVideo');
  const k=await p.evaluate(()=>{const box=document.getElementById('unitVideo'),v=box.querySelector('video'),first=document.querySelector('.quiz-item');return {title:box.querySelector('h2').textContent,controls:v.controls,preload:v.getAttribute('preload'),above:!!first&&!!(box.compareDocumentPosition(first)&4),ov:document.documentElement.scrollWidth>innerWidth+1,items:document.querySelectorAll('.quiz-item').length}});
  assert.equal(k.title,'أبواب تتخذ قرارًا');assert.equal(k.controls,true);assert.equal(k.preload,'none');assert.equal(k.above,true);assert.equal(k.ov,false);assert.ok(k.items>=1);
  const pl=await p.evaluate(async()=>{const v=document.querySelector('#unitVideo video');v.muted=true;const m=new Promise(r=>{if(v.readyState>=1)return r();v.addEventListener('loadedmetadata',()=>r(),{once:true});setTimeout(r,10000)});const pr=v.play().then(()=>null,e=>'fail '+e.message);await m;const f=await pr;if(f)return {err:f};await new Promise(r=>setTimeout(r,2500));return {dur:v.duration,t:v.currentTime,vw:v.videoWidth}});
  assert.ok(!pl.err,pl.err);assert.ok(pl.t>0.5);assert.ok(pl.dur>54.5&&pl.dur<57.5,'duration '+pl.dur);assert.ok(pl.vw>0);
  await p.locator('.quiz-item .choices button').first().click();await p.waitForTimeout(300);
  assert.ok(await p.locator('.quiz-item .bubble:not([hidden])').count()>0,'answering works');assert.deepEqual(errs,[]);
  await p.setViewportSize({width:1280,height:900});await p.waitForTimeout(300);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  await c.close()}
 // 1g. C++ unit 5 review card: configured, above the questions, plays, exam flow intact
 {assert.ok(cfg['cpp-5'],'the C++ unit 5 review is configured');
  const {c,p,errs}=await open('/learning-studio/quiz.html?lang=cpp&unit=5&uid=u1&gate=1',{...passes('cpp',5,'u1'),codequest_studio_quiz_u1_cpp_4:JSON.stringify({passed:true})},{width:390,height:844});
  await p.waitForSelector('#unitVideo');
  const k=await p.evaluate(()=>{const box=document.getElementById('unitVideo'),v=box.querySelector('video'),first=document.querySelector('.quiz-item');return {title:box.querySelector('h2').textContent,controls:v.controls,preload:v.getAttribute('preload'),above:!!first&&!!(box.compareDocumentPosition(first)&4),ov:document.documentElement.scrollWidth>innerWidth+1,items:document.querySelectorAll('.quiz-item').length}});
  assert.equal(k.title,'مخزن القراءات والنصوص');assert.equal(k.controls,true);assert.equal(k.preload,'none');assert.equal(k.above,true);assert.equal(k.ov,false);assert.ok(k.items>=1);
  const pl=await p.evaluate(async()=>{const v=document.querySelector('#unitVideo video');v.muted=true;const m=new Promise(r=>{if(v.readyState>=1)return r();v.addEventListener('loadedmetadata',()=>r(),{once:true});setTimeout(r,10000)});const pr=v.play().then(()=>null,e=>'fail '+e.message);await m;const f=await pr;if(f)return {err:f};await new Promise(r=>setTimeout(r,2500));return {dur:v.duration,t:v.currentTime,vw:v.videoWidth}});
  assert.ok(!pl.err,pl.err);assert.ok(pl.t>0.5);assert.ok(pl.dur>59.5&&pl.dur<62.5,'duration '+pl.dur);assert.ok(pl.vw>0);
  await p.locator('.quiz-item .choices button').first().click();await p.waitForTimeout(300);
  assert.ok(await p.locator('.quiz-item .bubble:not([hidden])').count()>0,'answering works');assert.deepEqual(errs,[]);
  await p.setViewportSize({width:1280,height:900});await p.waitForTimeout(300);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  await c.close()}
 // 2b. Python unit 5 carries its own card now: watch only, above the questions, no overflow
 {const {c,p,errs}=await open('/learning-studio/quiz.html?lang=python&unit=5&uid=u1&gate=1',{...passes('python',5,'u1'),codequest_studio_quiz_u1_python_4:JSON.stringify({passed:true})},{width:390,height:844});
  await p.waitForSelector('#unitVideo');
  const k=await p.evaluate(()=>{const box=document.getElementById('unitVideo'),v=box.querySelector('video'),first=document.querySelector('.quiz-item');
   return {title:box.querySelector('h2').textContent,controls:v.controls,preload:v.getAttribute('preload'),src:v.getAttribute('src'),poster:v.getAttribute('poster'),above:!!first&&!!(box.compareDocumentPosition(first)&4),ov:document.documentElement.scrollWidth>innerWidth+1,items:document.querySelectorAll('.quiz-item').length}});
  assert.equal(k.title,'دورية الاستكشاف');assert.equal(k.controls,true);assert.equal(k.preload,'none');
  assert.equal(k.src,'/assets/videos/cody-python-unit-5.mp4');assert.equal(k.poster,'/assets/videos/cody-python-unit-5.jpg');
  assert.equal(k.above,true,'the card sits above the questions');assert.equal(k.ov,false);assert.ok(k.items>=1);assert.deepEqual(errs,[]);
  await c.close()}
 // 2c. a unit with no video shows nothing (Java unit 1 has no video)
 {const {c,p}=await open('/learning-studio/quiz.html?lang=java&unit=1&uid=u1&gate=1',{...passes('java',1,'u1')},{width:390,height:844});
  await p.waitForSelector('.quiz-item');assert.equal(await p.locator('#unitVideo').count(),0,'no card where the unit has no video');await c.close()}
 // 3. a locked exam (lessons not finished) shows no card
 {const {c,p}=await open('/learning-studio/quiz.html?lang=cpp&unit=1&uid=u1&gate=1',{}, {width:390,height:844});
  await p.waitForSelector('#examLockedMap');assert.equal(await p.locator('#unitVideo').count(),0,'no card while the exam is locked');await c.close()}
 console.log('unit review video ok (fixture): cpp-1 card, playback, exam flow, 320/390/1280');
}finally{await b.close();srv.close()}})().catch(e=>{console.error(String(e.stack||e).slice(0,600));process.exit(1)});
