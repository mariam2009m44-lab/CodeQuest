// Python final exam lock: the screen must name the exact unit exams not yet passed (with links), and open only when all 12 are passed. Fixture session and mocked progress API (fixtures, no real account).
const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path'),assert=require('assert/strict');
const root=path.resolve(__dirname,'../..');const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png'};
const key=fs.readFileSync(root+'/js/firebase-config.js','utf8').match(/apiKey:\s*"([^"]+)"/)[1];
(async()=>{const srv=http.createServer((q,s)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));try{s.writeHead(200,{'content-type':types[path.extname(f)]||'text/plain'});s.end(fs.readFileSync(f))}catch{s.writeHead(404);s.end()}});
await new Promise(r=>srv.listen(0,r));const L='http://localhost:'+srv.address().port;const b=await chromium.launch();
const run=async(exams)=>{const c=await b.newContext({viewport:{width:390,height:844}});
 await c.addInitScript(([k])=>{localStorage.setItem(`firebase:authUser:${k}:[DEFAULT]`,JSON.stringify({uid:'fixture-user',email:'fixture@example.invalid',emailVerified:true,displayName:'fixture',isAnonymous:false,providerData:[],stsTokenManager:{refreshToken:'x',accessToken:'x',expirationTime:Date.now()+36e5},createdAt:'1',lastLoginAt:'1',apiKey:k,appName:'[DEFAULT]'}))},[key]);
 await c.route(/identitytoolkit\.googleapis\.com.*accounts:lookup/,r=>r.fulfill({contentType:'application/json',body:JSON.stringify({users:[{localId:'fixture-user',email:'fixture@example.invalid',emailVerified:true,providerUserInfo:[],lastLoginAt:'1',createdAt:'1'}]})}));
 await c.route(/workers\.dev\/api\/progress\/get/,r=>r.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({success:true,lessons:{},exams,finals:{},codeTasks:{},practice:{},lessonTests:{},resume:{}})}));
 await c.route(/^https?:\/\/(?!localhost|[^/]*gstatic\.com|[^/]*workers\.dev|[^/]*googleapis\.com\/identitytoolkit)/,r=>r.abort());
 const p=await c.newPage();await p.goto(L+'/python-exam.html');await p.waitForTimeout(3500);
 const out=await p.evaluate(()=>({units:[...document.querySelectorAll('#missingUnits a')].map(a=>({u:a.dataset.unit,h:a.getAttribute('href'),t:a.textContent})),text:document.getElementById('missingUnitsText')?.textContent||'',exam:!document.getElementById('examContent').hidden,ov:document.documentElement.scrollWidth>innerWidth+1}));
 out.dump=await p.evaluate(()=>document.getElementById('statusMessage').innerText);await p.screenshot({path:'/tmp/exam-missing-'+(out.exam?'open':'locked')+'.png'});await c.close();return out};
try{
 const ex={};for(let u=1;u<=10;u++)ex['python-'+u]={percent:100,passed:true};ex['python-11']={percent:40,passed:false};
 let o=await run(ex);
 assert.deepEqual(o.units.map(x=>x.u),['11','12']);assert.equal(o.units[0].h,'/learning-studio/quiz.html?lang=python&unit=11');assert.match(o.units[0].t,/40/);assert.match(o.units[0].t,/أدوات موثوقة من المكتبة/);assert.match(o.units[1].t,/بطاقة المستكشف المتكاملة/);assert.match(o.units[1].t,/لسه/);assert.match(o.text,/2 من 12/);assert.equal(o.exam,false);assert.equal(o.ov,false);
 for(let u=11;u<=12;u++)ex['python-'+u]={percent:60,passed:true};
 o=await run(ex);assert.equal(o.units.length,0);assert.equal(o.exam,true);
 console.log('python exam missing-units ok (fixtures)')}finally{await b.close();srv.close()}})().catch(e=>{console.error(String(e.stack||e).slice(0,600));process.exit(1)});
