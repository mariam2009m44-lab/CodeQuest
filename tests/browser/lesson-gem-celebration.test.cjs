// Lesson gem celebration (owner: a reward popup that never fires). The celebration compares the
// account wallet's balance before and after the lesson: it fires only on a real increase, with the
// real delta, and shows nothing when the lesson awards nothing, when the same lesson is finished
// again, or when the balance could not be read. Fixture: sign-in, the account wallet and the quiz
// check are stubbed, so this is the real lecture.js path with a controlled balance.
const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path'),assert=require('assert/strict');
const root=path.resolve(__dirname,'../..');
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.ogg':'audio/ogg','.mp3':'audio/mpeg','.woff2':'font/woff2'};
(async()=>{
 const srv=http.createServer((q,s)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));let d;try{d=fs.readFileSync(f)}catch{s.writeHead(404);return s.end('x')}s.writeHead(200,{'content-type':types[path.extname(f)]||'application/octet-stream'});s.end(d)});
 await new Promise(r=>srv.listen(0,r));const L='http://localhost:'+srv.address().port;
 const b=await chromium.launch();
 const CODE_MIRROR='window.CodeMirror={fromTextArea:function(){return {on(){},setValue(){},getValue(){return ""},getWrapperElement(){return document.createElement("div")},refresh(){},setOption(){},focus(){}}}};';

 // wallet: a function of how many times the lesson was saved, so a fixture can model "awards a gem",
 // "awards nothing" and "cannot read".
 const open=async({walletExpr,profileStars})=>{
  const c=await b.newContext({viewport:{width:390,height:844}});
  await c.route('https://cdnjs.cloudflare.com/**',r=>r.fulfill({contentType:'text/javascript',body:r.request().url().includes('codemirror.min.js')?CODE_MIRROR:''}));
  await c.route(/^https?:\/\/(?!localhost)/,r=>r.abort());
  // window.__saves counts real lesson saves in the page; the wallet stub reads it.
  const authBody='const user={uid:"u1",getIdToken:async()=>"t"};export function getCurrentUser(){return user}export async function requireUser(){return user}'
   +'export async function getLessonProgress(){return []}'
   +'export async function getUserProfile(){return '+JSON.stringify(profileStars===undefined?{uid:"u1"}:{uid:"u1",stars:profileStars})+'}'
   +'export async function saveLessonProgress(){window.__saves=(window.__saves||0)+1;return {ok:true}}export async function logoutUser(){}export async function updateCurrentUserName(){return {}}export async function completeGoogleSignIn(){}';
  await c.route('**/js/auth.js',r=>r.fulfill({contentType:'text/javascript',body:authBody}));
  await c.route('**/js/account-progress.js',r=>r.fulfill({contentType:'text/javascript',body:'export async function loadAccountProgress(){const n=window.__saves||0;return '+walletExpr+'}export async function mirrorAccountLessons(){}'}));
  await c.route('**/js/code-runner.js',r=>r.fulfill({contentType:'text/javascript',body:'export async function runCodeOnServer(){return {ok:true,stdout:"",stderr:""}}export async function checkQuizAnswerOnServer(){return {success:true,correct:true,verified:true,explanation:"إجابة صحيحة"}}'}));
  const p=await c.newPage();const errs=[];p.on('pageerror',e=>errs.push(String(e)));
  await p.addInitScript(()=>{window.__saves=0;});
  await p.goto(L+'/lecture.html?lang=javascript&chapter=0&lesson=0');
  await p.waitForSelector('#quizOptions .quiz-option',{timeout:15000});
  // Record what the page asks the reward layer to show, so the delta can be asserted.
  await p.evaluate(()=>{const api=window.CodeQuestExperience;window.__rewards=[];window.CodeQuestExperience=Object.freeze(Object.assign({},api,{reward:o=>{window.__rewards.push(o);return api.reward(o)}}));});
  return {c,p,errs};
 };

 const answer=async o=>{
  await o.p.locator('#quizOptions .quiz-option').first().click();
  await o.p.locator('#checkQuizBtn').click();
 };
 const rewardState=async p=>p.evaluate(()=>{const el=document.getElementById('cqRewardOverlay');const rewards=window.__rewards||[];if(!el)return {visible:false,rewards};const open=el.classList.contains('is-visible')&&el.getAttribute('aria-hidden')==='false';return {visible:open,rewards,title:el.querySelector('.cq-reward-title')?.textContent||'',copy:el.querySelector('.cq-reward-copy')?.textContent||'',gem:el.querySelector('.cq-reward-gem')?.hidden===false}});

 // 1. a lesson that awards a gem: the popup shows, with the balance the wallet now holds
 let o=await open({walletExpr:'{ok:true,wallet:{known:true,xp:n?30:20,stars:n?3:2,level:1}}'});
 await answer(o);
 await o.p.waitForSelector('#cqRewardOverlay.is-visible',{timeout:15000});
 let r=await rewardState(o.p);
 assert.equal(r.visible,true,'the gem reward is shown');
 assert.equal(r.gem,true,'the reward carries the gem art');
 assert.match(r.title,/جوهرة جديدة/,'the reward says a gem arrived: '+r.title);
 assert.equal(r.rewards.length,1,'exactly one reward is shown');
 assert.equal(r.rewards[0].gems,1,'the reward carries the real delta: '+JSON.stringify(r.rewards[0]));
 assert.equal(r.rewards[0].balance,3,'the reward carries the new balance: '+JSON.stringify(r.rewards[0]));
 await o.p.waitForTimeout(1600); // let the card settle before the evidence shot
 await o.p.screenshot({path:'/tmp/gem-reward-popup.png'});
 await o.c.close();

 // 2. a lesson that awards nothing: no popup at all
 o=await open({walletExpr:'{ok:true,wallet:{known:true,xp:20,stars:2,level:1}}'});
 await answer(o);
 await o.p.waitForTimeout(4000);
 r=await rewardState(o.p);
 assert.equal(r.visible,false,'a lesson that awards nothing shows no reward: '+JSON.stringify(r));
 await o.c.close();

 // 3. the same lesson finished twice: still nothing the second time
 o=await open({walletExpr:'{ok:true,wallet:{known:true,xp:20,stars:2,level:1}}'});
 await answer(o);
 await o.p.waitForTimeout(2500);
 await answer(o).catch(()=>{});
 await o.p.waitForTimeout(2500);
 r=await rewardState(o.p);
 assert.equal(r.visible,false,'finishing the same lesson twice shows no reward: '+JSON.stringify(r));
 await o.c.close();

 // 4. a balance that cannot be read: no popup, never a guess
 o=await open({walletExpr:'{ok:false,reason:"network"}'});
 await answer(o);
 await o.p.waitForTimeout(4000);
 r=await rewardState(o.p);
 assert.equal(r.visible,false,'an unreadable balance shows no reward: '+JSON.stringify(r));
 await o.c.close();

 await b.close();srv.close();
 console.log('lesson gem celebration ok (fixture: gem awarded, nothing awarded, same lesson twice, unreadable balance)');
})().catch(e=>{console.error(e);process.exit(1)});
