// Re-answering an earlier chat question after later ones are shown must keep each reply under its own question. Fixture page, no network.
const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path'),assert=require('assert/strict');
const root=path.resolve(__dirname,'../..');
(async()=>{const srv=http.createServer((q,s)=>{const u=q.url.split('?')[0];if(u==='/t.html'){s.writeHead(200,{'content-type':'text/html; charset=utf-8'});return s.end('<!doctype html><html dir=rtl><body><div id=c></div><script type=module>import {renderDialogue} from "/learning-studio/dialogue.mjs";renderDialogue(document.getElementById("c"),[{ask:"Q1",options:[{text:"A1",reply:"R-A1",fit:true},{text:"B1",reply:"R-B1"}]},{ask:"Q2",options:[{text:"A2",reply:"R-A2",fit:true},{text:"B2",reply:"R-B2"}]}],"intro");window.ready=1</script></body></html>')}let d;try{d=fs.readFileSync(path.join(root,decodeURIComponent(u)))}catch{s.writeHead(404);return s.end()}s.writeHead(200,{'content-type':u.endsWith('.json')?'application/json':'text/javascript'});s.end(d)});
await new Promise(r=>srv.listen(0,r));const b=await chromium.launch();const p=await b.newPage();p.on('pageerror',e=>{throw e});
await p.goto('http://localhost:'+srv.address().port+'/t.html');await p.waitForFunction(()=>window.ready);
const click=t=>p.locator('.choices button',{hasText:new RegExp('^'+t+'$')}).click();
await click('A1');await click('B2');await click('B1');
const order=await p.evaluate(()=>[...document.querySelectorAll('.chatlog > *')].map(e=>e.classList.contains('choices')?'[choices]':e.querySelector('.bubble').textContent));
assert.deepEqual(order,['intro','Q1','[choices]','B1','R-B1','Q2','[choices]','B2','R-B2'],'replies stay under their own question: '+order.join(' | '));
console.log('dialogue order ok (fixture)');await b.close();srv.close()})().catch(e=>{console.error(e.message);process.exit(1)});
