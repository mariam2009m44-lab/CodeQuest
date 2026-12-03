// Missing unit exam is named and linked (map certificate note and final-exam banner). Stubbed Worker and sign-in (fixtures). Derived from map-certificate-flag.
// OFF unless features.json has serverAssessment AND certificateIssue. The server decides; the page shows only what it returns. Stubbed Worker and sign-in (fixtures, not production).
const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path'),assert=require('assert/strict');
const root=path.resolve(__dirname,'../..');const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png'};
const cur=JSON.parse(fs.readFileSync(path.join(root,'json/python_curriculum.json'),'utf8'));
const recs=[];cur.chapters.forEach((ch,ci)=>(ch.lessons||[]).forEach((_,li)=>recs.push({chapter:ci,lesson:li,completed:true})));
(async()=>{const srv=http.createServer((q,s)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));try{s.writeHead(200,{'content-type':types[path.extname(f)]||'text/plain'});s.end(fs.readFileSync(f))}catch{s.writeHead(404);s.end('x')}});
await new Promise(r=>srv.listen(0,r));const L='http://localhost:'+srv.address().port;const b=await chromium.launch();
const jwt='h.'+Buffer.from(JSON.stringify({sub:'u1'})).toString('base64url')+'.s';
async function scene({flags,complete=true,reply,shot}){
 const c=await b.newContext({viewport:{width:390,height:844}});await c.route(/^https?:\/\/(?!localhost)(?!codequest\.mariam)/,r=>r.abort());
 await c.route('**/learning-studio/features.json',r=>r.fulfill({contentType:'application/json',body:JSON.stringify(flags)}));
 await c.route('**/js/auth.js',r=>r.fulfill({contentType:'text/javascript',body:`export const requireUser=async()=>({uid:'u1'});export const getLessonProgress=async()=>${JSON.stringify(complete?recs:recs.slice(0,3))};export const getUserProfile=async()=>({xp:0,stars:0});`}));
 await c.route('**/js/firebase-config.js',r=>r.fulfill({contentType:'text/javascript',body:`export const auth={currentUser:{uid:'u1',getIdToken:async()=>'${jwt}'}};`}));
 const calls=[];await c.route('https://codequest.mariam2009m44.workers.dev/**',async r=>{const u=r.request().url();calls.push(u.split('.dev')[1]);await reply(r)});
 const p=await c.newPage();p.on('pageerror',e=>console.log('PAGEERR',e.message.slice(0,80)));
 await p.addInitScript(()=>sessionStorage.setItem('cq_cody_intro_u1_python','1'));
 await p.addInitScript(n=>{for(let u=1;u<=n;u++)localStorage.setItem('codequest_studio_quiz_u1_python_'+u,JSON.stringify({passed:true,percent:90}))},cur.chapters.length);
 await p.goto(L+'/course-path.html?lang=python');await p.waitForSelector('.cw-unit');await p.waitForTimeout(1500);
 const r=await p.evaluate(()=>({finish:!document.getElementById('cwFinish').hidden,box:!!document.getElementById('cwCertBox'),text:document.getElementById('cwCertBox')?.textContent||'',href:document.getElementById('cwCertificate')?.getAttribute('href')||null,missing:[...document.querySelectorAll('.cw-cert-missing a')].map(a=>[a.textContent,a.getAttribute('href')]),banner:[document.getElementById('cwExamGate')?.textContent||'',document.getElementById('cwExamGate')?.getAttribute('href')||'']}));
 if(shot){await p.locator('#cwFinish').scrollIntoViewIfNeeded();await p.screenshot({path:shot})}
 await c.close();return {...r,calls}}
const j=(n,o)=>r=>r.fulfill({status:n,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(o)});
const exams={};for(let u=1;u<=12;u++)exams['python-'+u]={passed:u!==7,percent:u===7?40:80};
const reply=r=>{const u=r.request().url();if(u.includes('/api/progress/get'))return j(200,{success:true,exams,lessons:{},finals:{},codeTasks:{}})(r);return j(409,{success:false,message:'not_eligible',blockers:[{code:'unit_exams',remaining:1,of:12}]})(r)};
const r=await scene({flags:{serverAssessment:true,certificateIssue:true,},reply,shot:'/tmp/missing-unit-map.png'});
assert.match(r.text,/فاضل 1 اختبار وحدة/);assert.equal(r.missing.length,1,'names exactly the one missing unit');assert.match(r.missing[0][0],/^امتحان الوحدة 7: /);assert.equal(r.missing[0][1],'/learning-studio/quiz.html?lang=python&unit=7');
assert.equal(r.banner[1],'/learning-studio/quiz.html?lang=python&unit=7','final banner links to the missing exam');assert.match(r.banner[0],/ناقص امتحان الوحدة 7: /);
console.log('missing unit named and linked ok (stubbed Worker and sign-in; fixtures)');
await b.close();srv.close()})().catch(e=>{console.error(e);process.exit(1)});
