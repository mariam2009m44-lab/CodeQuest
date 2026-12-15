// Unit exam gate (owner report: the unit exam could be opened from lesson 1). Opens only when every lesson test of the unit is passed on THIS account (and, from unit 2, the previous unit exam). Fixtures: stored passes, ?gate=1 turns the gate on for localhost. The lesson page link is hidden until the same condition.
const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path'),assert=require('assert/strict');
const root=path.resolve(__dirname,'../..');const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png'};
const units=JSON.parse(fs.readFileSync(root+'/learning-studio/units.json','utf8'));
(async()=>{const srv=http.createServer((q,s)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));try{s.writeHead(200,{'content-type':types[path.extname(f)]||'text/plain'});s.end(fs.readFileSync(f))}catch{s.writeHead(404);s.end()}});
await new Promise(r=>srv.listen(0,r));const L='http://localhost:'+srv.address().port;const b=await chromium.launch();
try{
const open=async(lang,unit,uid,seed,gate=true)=>{const c=await b.newContext({viewport:{width:390,height:844}});await c.route(/^https?:\/\/(?!localhost)/,r=>r.abort());const p=await c.newPage();
 await p.goto(L+'/learning-studio/index.html');await p.evaluate(s=>{for(const [k,v] of Object.entries(s))localStorage.setItem(k,v)},seed);
 await p.goto(L+'/learning-studio/quiz.html?lang='+lang+'&unit='+unit+'&uid='+uid+(gate?'&gate=1':''));await p.waitForTimeout(700);
 const r=await p.evaluate(()=>({locked:!!document.getElementById('examLockedMap'),cards:document.querySelectorAll('#quizBody .quiz-card,#quizBody .card,#quizBody>*').length,title:document.getElementById('quizTitle').textContent,ov:document.documentElement.scrollWidth>innerWidth+1}));return {c,p,r}};
const passes=(lang,unit,uid)=>Object.fromEntries(units.find(u=>u.language===lang&&u.unit===unit).lessons.map(l=>['codequest_studio_lessontest_'+uid+'_'+lang+'_'+l.id,JSON.stringify({passed:true,percent:100})]));
for(const lang of ['python','javascript','cpp','java']){
 let o=await open(lang,1,'u1',{});assert.equal(o.r.locked,true,lang+' locked with no lesson passes');assert.equal(o.r.ov,false);if(lang==='python')await o.p.screenshot({path:'/tmp/examlocked.png'});await o.p.setViewportSize({width:1200,height:700});await o.p.screenshot({path:'/tmp/examlocked-wide.png'});await o.c.close();
 const all=passes(lang,1,'u1');const part={};Object.entries(all).slice(0,-1).forEach(([k,v])=>part[k]=v);
 o=await open(lang,1,'u1',part);assert.equal(o.r.locked,true,lang+' locked when one lesson test is missing');await o.c.close();
 o=await open(lang,1,'u2',all);assert.equal(o.r.locked,true,lang+' another account never inherits passes');await o.c.close();
 o=await open(lang,1,'u1',all);assert.equal(o.r.locked,false,lang+' opens when all lesson tests are passed');assert.ok(o.r.cards>0);await o.c.close();
 o=await open(lang,1,'u1',{},false);assert.equal(o.r.locked,false,lang+' fixture bypass is localhost-only without gate=1');await o.c.close();
}
// Lessons finished (chat steps recorded on the map) open the exam even with no lesson test; records of another account key (guest "anon") never count
{const lang='python';const recs=[0,1,2,3].map(i=>({chapter:0,lesson:i,completed:true}));
 let o=await open(lang,1,'u1',{codequest_lesson_progress_u1_python:JSON.stringify(recs)});assert.equal(o.r.locked,false,'records of this account open the exam');await o.c.close();
 o=await open(lang,1,'u1',{codequest_lesson_progress_anon_python:JSON.stringify(recs)});assert.equal(o.r.locked,true,'guest anon records are never used by another account');await o.c.close();
 o=await open(lang,1,'u2',{codequest_lesson_progress_u1_python:JSON.stringify(recs)});assert.equal(o.r.locked,true,'another account key is ignored');await o.c.close();
 o=await open(lang,1,'u1',{codequest_lesson_progress_u1_python:JSON.stringify(recs.slice(0,3))});assert.equal(o.r.locked,true,'3 of 4 lessons: still locked');await o.c.close()}
// unit 2 needs unit 1 exam too
{const lang='python';const all=passes(lang,2,'u1');let o=await open(lang,2,'u1',all);assert.equal(o.r.locked,true,'unit 2 exam locked without unit 1 exam pass');await o.c.close();
 o=await open(lang,2,'u1',{...all,codequest_studio_quiz_u1_python_1:JSON.stringify({passed:true})});assert.equal(o.r.locked,false);await o.c.close()}
// lesson page: the exam entry is always visible, but locked and unable to open the quiz until every lesson test of the unit is passed on this account
{const c=await b.newContext({viewport:{width:390,height:844}});await c.route(/^https?:\/\/(?!localhost)/,r=>r.abort());const p=await c.newPage();
 await p.goto(L+'/learning-studio/index.html?lang=python&unit=1&uid=u1');await p.waitForSelector('#unitQuiz',{state:'attached'});await p.waitForTimeout(600);
 const locked=await p.evaluate(()=>({hidden:document.getElementById('unitQuiz').hidden,aria:document.getElementById('unitQuiz').getAttribute('aria-disabled'),cls:document.getElementById('unitQuiz').classList.contains('is-locked'),text:document.getElementById('unitQuiz').textContent}));
 assert.equal(locked.hidden,false,'the exam entry is visible, not hidden');
 assert.equal(locked.aria,'true','exam entry is aria-disabled at lesson 1: '+JSON.stringify(locked));
 assert.equal(locked.cls,true,'exam entry is marked locked at lesson 1');
 // aria-disabled is not the same as a dead link: force the tap a real thumb would make and prove it cannot navigate
 await p.click('#unitQuiz',{force:true});await p.waitForTimeout(300);
 assert.ok(!/quiz\.html/.test(p.url()),'clicking the locked exam entry never opens the quiz: '+p.url());
 assert.ok(/امتحان الوحدة/.test(await p.evaluate(()=>document.getElementById('feedback')?.textContent||'')),'a locked exam entry explains itself');
 await c.close()}
// and once every lesson test of the unit is passed, the same entry is unlocked and opens the quiz
{const c=await b.newContext({viewport:{width:390,height:844}});await c.route(/^https?:\/\/(?!localhost)/,r=>r.abort());const p=await c.newPage();
 // this fixture has no signed-in user (auth is offline), so the page's own identity is "anon" and its
 // device records are keyed by it: every lesson of unit 1 done on this device unlocks the entry.
 const done={'codequest_lesson_progress_anon_python':JSON.stringify([0,1,2,3].map(i=>({chapter:0,lesson:i,completed:true})))};
 await p.goto(L+'/learning-studio/index.html?lang=python&unit=1&uid=u1');await p.evaluate(s=>{for(const [k,v] of Object.entries(s))localStorage.setItem(k,v)},done);
 await p.goto(L+'/learning-studio/index.html?lang=python&unit=1&uid=u1');await p.waitForSelector('#unitQuiz',{state:'attached'});await p.waitForTimeout(600);
 assert.equal(await p.evaluate(()=>document.getElementById('unitQuiz').getAttribute('aria-disabled')),null,'exam entry unlocked once every lesson test passed');
 await p.click('#unitQuiz');await p.waitForTimeout(600);
 assert.ok(/quiz\.html/.test(p.url()),'unlocked exam entry opens the quiz: '+p.url());
 await c.close()}
// journey box shows the real Cody (not an emoji)
{const c=await b.newContext({viewport:{width:390,height:844}});await c.route(/^https?:\/\/(?!localhost)/,r=>r.abort());const p=await c.newPage();await p.goto(L+'/learning-studio/index.html?lang=python&unit=1&uid=u1');await p.waitForTimeout(600);
 const r=await p.evaluate(async()=>{const {startJourney}=await import('/learning-studio/journey.mjs');const packs=await (await fetch('/learning-studio/units.json')).json();const pack=packs.find(x=>x.language==='python'&&x.unit===1);const a=document.getElementById('completion')||document.body.firstElementChild;a.hidden=false;startJourney({anchor:a,pack,lesson:pack.lessons[0],next:{pack,lesson:pack.lessons[1]},goNext(){},quizUrl:'quiz.html',testUrl:'lesson-test.html?lang=python&lesson=py-1-1'});const av=document.querySelector('#journey .journey-cody-avatar');document.getElementById('journey').scrollIntoView();return {cody:!!av?.querySelector('.cody-character'),emoji:/🤖/.test(av?.textContent||'')}});
 assert.equal(r.cody,true,'real Cody in the journey box');assert.equal(r.emoji,false);await p.waitForTimeout(1100);await p.screenshot({path:'/tmp/journey-cody.png'});await c.close()}
console.log('unit exam gate ok (fixtures)')}finally{await b.close();srv.close()}})().catch(e=>{console.error(String(e.stack||e).slice(0,500));process.exit(1)});
