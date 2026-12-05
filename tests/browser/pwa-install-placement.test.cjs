// The install entry must not overlap a fixed bottom bar, can be dismissed, and still calls the browser install prompt. Fixture page, no network.
const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path'),assert=require('assert/strict');
const root=path.resolve(__dirname,'../..');
(async()=>{const srv=http.createServer((q,s)=>{const u=q.url.split('?')[0];if(u==='/t.html'){s.writeHead(200,{'content-type':'text/html; charset=utf-8'});return s.end('<!doctype html><html dir=rtl lang=ar><head><meta name=viewport content="width=device-width,initial-scale=1"></head><body style="margin:0;min-height:2000px"><nav id=nav style="position:fixed;left:8px;right:8px;bottom:8px;height:72px;background:#223;display:flex;gap:8px"><a>الرئيسية</a><a>التعلم</a><a>المحرر</a></nav><script src="/js/pwa.js"></script></body></html>')}let d;try{d=fs.readFileSync(path.join(root,u))}catch{s.writeHead(404);return s.end('x')}s.writeHead(200,{'content-type':u.endsWith('.js')?'text/javascript':'text/plain'});s.end(d)});
await new Promise(r=>srv.listen(0,r));const b=await chromium.launch();
for(const [w,h] of [[390,844],[1280,800]]){const p=await b.newPage({viewport:{width:w,height:h}});await p.addInitScript(()=>{window.__prompted=0});
 await p.goto('http://localhost:'+srv.address().port+'/t.html');
 await p.evaluate(()=>{const e=new Event('beforeinstallprompt');e.prompt=()=>{window.__prompted++};e.userChoice=Promise.resolve({});window.dispatchEvent(e)});
 await p.waitForSelector('#cqInstallEntry');await p.waitForTimeout(300);
 const o=await p.evaluate(()=>{const a=document.getElementById('cqInstallEntry').getBoundingClientRect(),n=document.getElementById('nav').getBoundingClientRect();return {overlap:!(a.bottom<=n.top||a.top>=n.bottom||a.right<=n.left||a.left>=n.right),inView:a.left>=0&&a.right<=innerWidth&&a.top>=0}});
 assert.equal(o.overlap,false,'install entry overlaps the bottom bar at '+w);assert.ok(o.inView,'inside viewport at '+w);
 if(process.env.SHOT)await p.screenshot({path:'/tmp/e2e/pwa-'+w+'.png'});
 await p.locator('#cqInstallEntry button',{hasText:'ثبّت التطبيق'}).click();assert.equal(await p.evaluate(()=>window.__prompted),1,'install prompt still called');
 assert.equal(await p.locator('#cqInstallEntry').count(),0,'entry removed after the prompt');
 await p.evaluate(()=>{localStorage.removeItem('cq_install_dismissed')});
 await p.close()}
const p=await b.newPage({viewport:{width:390,height:844}});await p.goto('http://localhost:'+srv.address().port+'/t.html');await p.evaluate(()=>{const e=new Event('beforeinstallprompt');e.prompt=()=>{};e.userChoice=Promise.resolve({});window.dispatchEvent(e)});await p.waitForSelector('#cqInstallEntry');await p.locator('#cqInstallEntry [aria-label="إخفاء زر التثبيت"]').click();assert.equal(await p.locator('#cqInstallEntry').count(),0);
await p.reload();await p.evaluate(()=>{const e=new Event('beforeinstallprompt');e.prompt=()=>{};e.userChoice=Promise.resolve({});window.dispatchEvent(e)});await p.waitForTimeout(300);assert.equal(await p.locator('#cqInstallEntry').count(),0,'stays hidden after dismiss');
console.log('pwa install placement ok (fixture)');await b.close();srv.close()})().catch(e=>{console.error(e.message);process.exit(1)});
