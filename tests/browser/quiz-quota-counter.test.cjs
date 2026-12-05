// The day's run counter under the editor: the server's own remaining/limit is shown after a run, in both themes and at
// 320/390 px. Fixture only: mock sign-in, mock Worker that returns a quota, nothing real is touched.
const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path'),assert=require('assert/strict');
const root=path.resolve(__dirname,'../..');const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.mp4':'video/mp4'};
const quiz=JSON.parse(fs.readFileSync(path.join(root,'learning-studio/quizzes.json'),'utf8'))['cpp-1'];
const esc=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const shotPath=n=>{const d=fs.existsSync('/downloads')?'/downloads':path.join(require('os').tmpdir(),'cq-shots');fs.mkdirSync(d,{recursive:true});return path.join(d,n)};
(async()=>{
 const srv=http.createServer((q,s)=>{
 if(q.url.startsWith('/__local_verify')){s.writeHead(200,{'content-type':'application/json'});s.end(JSON.stringify({ok:true,stdout:'7\n',quota:{remaining:42,limit:100,resetAt:new Date(Date.now()+3600e3).toISOString()}}));return}
 const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));try{s.writeHead(200,{'content-type':types[path.extname(f)]||'text/plain'});s.end(fs.readFileSync(f))}catch{if(!s.headersSent)s.writeHead(404);try{s.end('x')}catch{}}});
 await new Promise(r=>srv.listen(0,r));const L='http://localhost:'+srv.address().port;
 const b=await chromium.launch();
 async function run(width,theme){
  const c=await b.newContext({viewport:{width,height:844}});
  await c.route('**/learning-studio/features.json',r=>r.fulfill({contentType:'application/json',body:JSON.stringify({serverAssessment:true})}));
  await c.route('**/js/firebase-config.js',r=>r.fulfill({contentType:'text/javascript',body:`export const auth={currentUser:{uid:'u1',getIdToken:async()=>'mock-token'}};export const functions={};`}));
  await c.route(/^https?:\/\/(?!localhost)(?!codequest\.mariam)/,r=>r.abort());
  // localhost pages point at the preview worker host, so both hosts get the same fixture answer
  await c.route(/mariam2009m44\.workers\.dev/,r=>r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'},body:JSON.stringify({ok:true,stdout:'7\n',quota:{remaining:42,limit:100,resetAt:new Date(Date.now()+3600e3).toISOString()}})}));
  const p=await c.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
  await p.goto(L+'/learning-studio/quiz.html?lang=cpp&unit=1&uid=u1');
  if(theme==='light'){await p.evaluate(()=>document.documentElement.setAttribute('data-theme','light'))}
  await p.waitForSelector('.quiz-code');
  const it=p.locator('.quiz-item').filter({has:p.locator('.quiz-code')}).first();
  const before=await it.locator('.quiz-quota').isHidden();
  await it.locator('.quiz-code').fill('#include <iostream>\nint main(){std::cout<<7;}');
  await it.locator('button',{hasText:'جرّب'}).first().click();
  await p.waitForTimeout(1200);
  const text=await it.locator('.quiz-quota').textContent();
  const vis=await it.locator('.quiz-quota').isVisible();
  const ov=await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
  const shot=shotPath(`quiz-quota-${width}${theme==='light'?'-light':''}.png`);
  await it.locator('.quiz-quota').scrollIntoViewIfNeeded();await p.waitForTimeout(250);
  await p.screenshot({path:shot});
  assert.equal(before,true,'the counter is not shown before the first run');
  assert.equal(vis,true,'the counter shows after a run');
  assert.match(text,/فاضل لك 42 تشغيل النهاردة من 100/);
  assert.match(text,/نص الليل/);
  assert.equal(ov,false,'no horizontal overflow');
  assert.deepEqual(errs,[]);
  await c.close();return shot;
 }
 const a=await run(390,'dark'),b2=await run(320,'dark'),c2=await run(390,'light');
 await b.close();srv.close();
 console.log('quota counter ok (fixture):',a,b2,c2);
})().catch(e=>{console.error(String(e.stack||e).slice(0,500));process.exit(1)});
