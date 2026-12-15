// Unit projects: page + map entry. Grading runs REAL python3 through a local stand-in for the execution endpoint; sign-in is stubbed (?uid=).
const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path'),assert=require('assert/strict'),{spawnSync}=require('child_process');
const root=path.resolve(__dirname,'../..');const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png'};
const REF=JSON.parse(fs.readFileSync(path.join(root,'tests/content/project-references.json'),'utf8'));
(async()=>{const srv=http.createServer((q,s)=>{
 if(q.method==='POST'&&q.url==='/__local_verify'){let b='';q.on('data',d=>b+=d);q.on('end',()=>{const j=JSON.parse(b);const r=spawnSync('python3',['-c',j.code],{encoding:'utf8',timeout:8000});s.writeHead(200,{'content-type':'application/json'});s.end(JSON.stringify({ok:r.status===0,stdout:r.stdout,stderr:r.stderr,message:r.stderr}))});return}
 const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));try{s.writeHead(200,{'content-type':types[path.extname(f)]||'text/plain'});s.end(fs.readFileSync(f))}catch{s.writeHead(404);s.end('x')}});
await new Promise(r=>srv.listen(0,r));const L='http://localhost:'+srv.address().port;const b=await chromium.launch();


// Cross-device restore of a unit-exam pass from the ACCOUNT record (stubbed Worker, stubbed sign-in). Device has NO local flag.
const jwt=sub=>'h.'+Buffer.from(JSON.stringify({sub})).toString('base64url')+'.s';
const recs=[0,1,2,3].map(li=>({chapter:0,lesson:li,completed:true}));
async function scene({flag=true,uid='u1',authUid=uid,tokenSub=authUid,reply}){
 const c=await b.newContext({viewport:{width:390,height:844}});await c.route(/^https?:\/\/(?!localhost)(?!codequest\.mariam)/,r=>r.abort());
 await c.route('**/learning-studio/features.json',r=>r.fulfill({contentType:'application/json',body:JSON.stringify({serverAssessment:flag})}));
 await c.route('**/js/auth.js',r=>r.fulfill({contentType:'text/javascript',body:`export const requireUser=async()=>({uid:'${uid}'});export const getLessonProgress=async()=>${JSON.stringify(recs)};export const getUserProfile=async()=>({xp:0,stars:0});`}));
 await c.route('**/js/firebase-config.js',r=>r.fulfill({contentType:'text/javascript',body:`export const auth={currentUser:{uid:'${authUid}',getIdToken:async()=>'${jwt(tokenSub)}'}};`}));
 const calls=[];await c.route('https://codequest.mariam2009m44.workers.dev/**',async r=>{calls.push(r.request().url()+' '+(r.request().headers().authorization?'auth':'noauth'));await reply(r)});
 const p=await c.newPage();p.on('pageerror',e=>console.log('PAGEERR',e.message.slice(0,80)));await p.addInitScript(u=>localStorage.setItem('cq_cody_intro_'+u+','1'),uid);
 await p.goto(L+'/course-path.html?lang=python');await p.waitForSelector('.cw-unit');await p.waitForTimeout(1200);
 const r=await p.evaluate(()=>{
  const node=document.querySelector('.cw-road-node[data-ci="1"][data-li="0"]'),btn=node.querySelector('button');
  return {exam:document.querySelector('.cw-road-node[data-ci="0"][data-li="4"]').className,next:node.className,dis:btn.disabled,
   locked:btn.getAttribute('data-locked'),aria:btn.getAttribute('aria-disabled'),href:btn.getAttribute('data-href'),
   local:Object.keys(localStorage).filter(k=>k.startsWith('codequest_studio_quiz_'))};});
 await c.close();return {...r,calls}}
const ok=(extra={})=>({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({success:true,exams:{'python-1':{passed:true,percent:80}},...extra})});
const send=o=>r=>r.fulfill(o);
// A station that is not open carries the lock contract the map uses since the locked-station
// change: no link, aria-disabled, and a note when it is tapped. It is never a dead <button disabled>.
const lockedStation=r=>{assert.match(r.next,/is-locked/);assert.equal(r.locked,'1');assert.equal(r.aria,'true');assert.equal(r.href,null)};
const openStation=r=>{assert.match(r.next,/is-current/);assert.equal(r.locked,null);assert.ok(r.href,'the current station opens')};
let r=await scene({reply:send(ok())});assert.match(r.exam,/is-done/);openStation(r);assert.deepEqual(r.local,[],'restore does not write a device flag');assert.equal(r.calls.length,2,'wallet read plus the account progress read');assert.match(r.calls.find(x=>/progress\/get auth$/.test(x))||'',/progress\/get/);
r=await scene({flag:false,reply:send(ok())});assert.match(r.exam,/is-current/,'flag OFF: account record ignored');lockedStation(r);assert.equal(r.calls.length,1,'flag OFF: only the wallet read, no account-progress request');
r=await scene({reply:send({status:500,headers:{'access-control-allow-origin':'*'},body:'x'})});assert.match(r.exam,/is-current/,'Worker 500: unknown, locked');lockedStation(r);
r=await scene({reply:r=>r.abort()});lockedStation(r);
r=await scene({reply:send(ok({success:false}))});lockedStation(r);
r=await scene({reply:send({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({success:true,exams:{'javascript-1':{passed:true}}})})});lockedStation(r);
r=await scene({reply:send({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({success:true,exams:{'python-1':{passed:false,percent:40}}})})});lockedStation(r);
r=await scene({uid:'u2',tokenSub:'u1',reply:send(ok())});lockedStation(r);
r=await scene({uid:'u2',authUid:'u1',reply:send(ok())});lockedStation(r);
r=await scene({uid:'u2',reply:send(ok({exams:{}}))});lockedStation(r);
console.log('server unit-exam restore ok (stubbed Worker and sign-in; not production)');
await b.close();srv.close()})().catch(e=>{console.error(e);process.exit(1)});
