// Regression: a unit exam must reach the Worker even when the server code check (runner) is down. Before, the exam post was held behind the failing code-task post, so finished units stayed unrecorded and the final exam stayed locked.
// Needs network for the in-browser Python runner. Fixtures: fake local session, stubbed Worker (code-task 503 executor_unavailable; exam answers with a verdict). Not production data.
const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path'),assert=require('assert/strict');
const root=path.resolve(__dirname,'../..');const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};
const quizzes=JSON.parse(fs.readFileSync(path.join(root,'learning-studio/quizzes.json'),'utf8')),units=JSON.parse(fs.readFileSync(path.join(root,'learning-studio/units.json'),'utf8'));
const q=quizzes['python-1'];const norm=x=>String(x).replace(/[\u200e\u200f\u2060\s]+/g,'');
(async()=>{const srv=http.createServer((rq,s)=>{const f=path.join(root,decodeURIComponent(rq.url.split('?')[0]));let d;try{d=fs.readFileSync(f)}catch{s.writeHead(404);return s.end()}s.writeHead(200,{'content-type':types[path.extname(f)]||'text/plain'});s.end(d)});
await new Promise(r=>srv.listen(0,r));const L='http://localhost:'+srv.address().port;const b=await chromium.launch();const uid='fixture-user';
const jwt='h.'+Buffer.from(JSON.stringify({sub:uid})).toString('base64url')+'.s';
async function run(wrongFirst){
 const c=await b.newContext({viewport:{width:390,height:844}});const calls=[];
 await c.route('**/js/firebase-config.js',r=>r.fulfill({contentType:'text/javascript',body:`export const auth={currentUser:{uid:'${uid}',getIdToken:async()=>'${jwt}'}};export const db={};`}));
 await c.route('**/js/auth.js',r=>r.fulfill({contentType:'text/javascript',body:`export const requireUser=async()=>({uid:'${uid}'});`}));
 await c.route(/workers\.dev\/api\//,r=>{const u=r.request().url(),h={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:h});const a=u.split('/api/')[1];calls.push(a);
  if(a.startsWith('progress/code-task'))return r.fulfill({status:503,contentType:'application/json',headers:h,body:JSON.stringify({success:false,retryable:true,message:'executor_unavailable'})});
  if(a.startsWith('progress/exam'))return r.fulfill({contentType:'application/json',headers:h,body:JSON.stringify({success:true,percent:wrongFirst?40:60,passed:!wrongFirst,codeVerified:false})});
  return r.fulfill({contentType:'application/json',headers:h,body:'{"success":true}'})});
 const p=await c.newPage();p.on('pageerror',e=>console.log('PAGEERR',e.message.slice(0,100)));
 await p.goto(L+'/learning-studio/quiz.html?lang=python&unit=1&uid='+uid);await p.waitForSelector('.quiz-item');
 const cards=p.locator('.quiz-item'),n=await cards.count();
 for(let i=0;i<n;i++){const card=cards.nth(i),txt=await card.innerText();const idx=q.mcq.findIndex(m=>m.options.every(o=>norm(txt).includes(norm(o))));if(idx<0)continue;const it=q.mcq[idx];const ans=(wrongFirst&&idx===0)?(it.answer+1)%it.options.length:it.answer;const bt=card.locator('.choices button'),k=await bt.count();for(let j=0;j<k;j++)if(norm(await bt.nth(j).innerText())===norm(it.options[ans])){await bt.nth(j).click();break}}
 await p.locator('textarea.quiz-code').fill(q.code[0].reference);await p.locator('.quiz-item:has(textarea.quiz-code) button.primary').click();
 await p.waitForSelector('#quizResult:not([hidden])',{timeout:30000});await p.waitForFunction(()=>!/بنسجّل/.test(document.getElementById('serverStatus')?.textContent||'x'),null,{timeout:15000});
 const out={calls:[...calls],status:await p.locator('#serverStatus').innerText(),queue:await p.evaluate(u=>Object.keys(JSON.parse(localStorage.getItem('cq_pending_'+u)||'{}')),uid)};
 await p.locator('#quizResult').scrollIntoViewIfNeeded();await p.screenshot({path:wrongFirst?'/tmp/exam-sent-fail.png':'/tmp/exam-sent-pass.png'});await c.close();return out}
let r=await run(false);assert.ok(r.calls.includes('progress/exam'),'exam is sent although the code check failed');assert.ok(r.queue.includes('ex2:python:1')&&r.queue.includes('ct:python:1:0'),'code-task and the follow-up exam stay queued: '+r.queue);assert.match(r.status,/ناجح/);
r=await run(true);assert.ok(r.calls.includes('progress/exam'));assert.match(r.status,/لم تصل لدرجة النجاح/);assert.match(r.status,/الوحدة التالية ما زالت مقفولة/);
console.log('exam sent despite code check pending ok (fixtures)');await b.close();srv.close()})().catch(e=>{console.error(e);process.exit(1)});
