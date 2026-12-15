// Settings gem balance (owner report: the row showed a dash on her own signed-in account).
// The balance is read from the account's wallet record, through a module imported by a classic
// script, after the saved session resolves. A known zero must read "0"; only a read that never
// answers may leave the dash. Fixture: auth and the account reader are stubbed.
const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path'),assert=require('assert/strict');
const root=path.resolve(__dirname,'../..');
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png'};
(async()=>{
 const srv=http.createServer((q,s)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));let d;try{d=fs.readFileSync(f)}catch{s.writeHead(404);return s.end('x')}s.writeHead(200,{'content-type':types[path.extname(f)]||'application/octet-stream'});s.end(d)});
 await new Promise(r=>srv.listen(0,r));const L='http://localhost:'+srv.address().port;
 const b=await chromium.launch();
 const open=async wallet=>{
  const c=await b.newContext({viewport:{width:390,height:844}});
  await c.route(/^https?:\/\/(?!localhost)/,r=>r.abort());
  // No `stars` on the profile doc: that is exactly the shape of the reported account.
  const authBody='const user={uid:"u1",getIdToken:async()=>"t"};export function getCurrentUser(){return user}export async function requireUser(){return user}export async function getUserProfile(){return {uid:"u1",username:"learner"}}export async function logoutUser(){}export async function updateCurrentUserName(){return {}}export async function completeGoogleSignIn(){}';
  await c.route('**/js/auth.js',r=>r.fulfill({contentType:'text/javascript',body:authBody}));
  await c.route('**/js/account-progress.js',r=>r.fulfill({contentType:'text/javascript',body:'export async function loadAccountProgress(){return '+JSON.stringify(wallet)+'}export async function mirrorAccountLessons(){}'}));
  const p=await c.newPage();const errs=[];p.on('pageerror',e=>errs.push(String(e)));
  await p.goto(L+'/settings.html');
  await p.waitForFunction(()=>window.CodeQuestAudio&&document.getElementById('cqSettingsGemBalance'),null,{timeout:15000});
  // Ask the page for the balance the way the settings page does, and give the async read time to land.
  await p.evaluate(()=>window.CodeQuestAudio.refreshGemBalance());
  await p.waitForTimeout(1200);
  const text=await p.evaluate(()=>document.getElementById('cqSettingsGemBalance').textContent.trim());
  await c.close();return {text,errs};
 };
 let r=await open({ok:true,wallet:{known:true,xp:27,stars:2,level:1}});
 assert.equal(r.text,'2','the account wallet balance is shown: '+JSON.stringify(r));
 r=await open({ok:true,wallet:{known:true,xp:0,stars:0,level:1}});
 assert.equal(r.text,'0','a real zero reads 0, not the unavailable dash: '+JSON.stringify(r));
 r=await open({ok:true,wallet:{known:false}});
 assert.equal(r.text,'—','an unknown balance keeps the dash: '+JSON.stringify(r));
 r=await open({ok:false,reason:'network'});
 assert.equal(r.text,'—','a failed read keeps the dash: '+JSON.stringify(r));

 await b.close();srv.close();
 console.log('settings gem balance ok (fixtures: wallet 2, wallet 0, unknown, failed)');
})().catch(e=>{console.error(e);process.exit(1)});
