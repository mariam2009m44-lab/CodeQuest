// Unit quiz answers survive a reload: the option picked and the code typed come back on this device for this account.
// Static server, fixture account in the query string; nothing here touches the real site or a real account.
const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path');
const assert=require('assert/strict');const root=path.resolve(__dirname,'../..');
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png'};
(async()=>{const srv=http.createServer((q,s)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));try{s.writeHead(200,{'content-type':types[path.extname(f)]||'text/plain'});s.end(fs.readFileSync(f))}catch{s.writeHead(404);s.end('x')}});
await new Promise(r=>srv.listen(0,r));const L='http://localhost:'+srv.address().port;const b=await chromium.launch();
try{const c=await b.newContext({viewport:{width:390,height:900}});await c.route('**/*',r=>{const u=new URL(r.request().url());if(u.hostname==='localhost')return r.continue();if(/firebase|auth\.js/.test(u.href))return r.fulfill({contentType:'text/javascript',body:''});r.abort()});
 const p=await c.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message.slice(0,80)));
 const url=L+'/learning-studio/quiz.html?lang=cpp&unit=1&uid=u1';
 await p.goto(url);await p.waitForSelector('.quiz-item',{timeout:15000});
 await p.locator('.quiz-item').first().locator('.choices button').first().click();
 const code=p.locator('.quiz-code').first();await code.fill('int main(){return 0;}');
 const before=await p.evaluate(()=>document.querySelector('.quiz-progress-text').textContent);
 assert.match(before,/أجبت على 1 من/);
 await p.reload();await p.waitForSelector('.quiz-item',{timeout:15000});await p.waitForTimeout(600);
 const after=await p.evaluate(()=>({picked:document.querySelectorAll('.quiz-item .choices button[aria-pressed="true"]').length,prev:document.querySelectorAll('.quiz-item .choices button.quiz-prev').length,enabled:[...document.querySelectorAll('.quiz-item .choices button')].filter(x=>!x.disabled).length,text:document.querySelector('.quiz-progress-text').textContent,code:document.querySelector('.quiz-code')?.value||'',stored:Object.keys(localStorage).filter(k=>k.startsWith('cq_quiz_draft_v1:'))}));
 assert.equal(after.picked,1,'the picked option comes back marked');
 assert.equal(after.prev,1,'it is marked as the previous pick, not as this attempt\'s answer');
 assert.ok(after.enabled>0,'the question stays answerable in this attempt');
 assert.match(after.text,/أجبت على 0 من/,'this attempt starts with nothing counted');
 assert.equal(after.code,'int main(){return 0;}','the typed code comes back');
 assert.deepEqual(after.stored,['cq_quiz_draft_v1:u1:cpp:1']);
 assert.deepEqual(errs,[]);
 console.log('quiz draft ok (fixture): picked option and typed code survive a reload');
}finally{await b.close();srv.close()}})().catch(e=>{console.error(e.message||e);process.exit(1)});
