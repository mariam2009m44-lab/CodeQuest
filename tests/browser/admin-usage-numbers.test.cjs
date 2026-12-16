// The usage tab's counters say what they actually measure.
// A learner active on several days must not read as several learners, and a counter built on
// activity events (lesson completions, certificate issuance) must be labelled as such.
// Fixtures only: the module is rendered straight into a page, no console and no network.
const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path'),assert=require('assert/strict');
const root=path.resolve(__dirname,'../..');
const shotPath=n=>{const d=fs.existsSync('/downloads')?'/downloads':path.join(require('os').tmpdir(),'cq-shots');fs.mkdirSync(d,{recursive:true});return path.join(d,n)};
const DAY=864e5,NOW=Date.UTC(2026,11,15,9,0);
const day=i=>new Date(NOW-i*DAY).toISOString().slice(0,10);
const empty=()=>({active:0,newDevices:0,visits:0,joined:0,lessons:{},games:{},pages:{}});
// 30 days, newest last. One learner, active on the last 7 days: each day counts one distinct account.
function sameLearnerEveryDay(){
  const days=[];
  for(let i=29;i>=0;i--){const d=empty();if(i<7){d.active=1;d.visits=1;}if(i===6){d.joined=1;}days.push({day:day(i),...d});}
  return {success:true,days,since:days[0].day,total:1,hist:[],topLessons:[],topGames:[],topPages:[]};
}
// Activity-event counters: two lessons on one day and three on another, two certificates issued,
// and no newDevices field at all (the Worker did not send it).
function events(){
  const days=[];
  for(let i=29;i>=0;i--){const d=empty();if(i===0)d.lessons={'python-1-1':2,'js-2-1':3};if(i===1)d.pages={'cert-python':2};days.push({day:day(i),...d});}
  const data={success:true,days,since:days[0].day,total:1,hist:[],topLessons:[],topGames:[],topPages:[]};
  for(const d of data.days) delete d.newDevices;
  return data;
}
const PAGE=`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><link rel="stylesheet" href="/css/admin-usage.css"></head><body><div id="box"></div><script type="module">import {renderUsage} from '/js/admin-usage.js';renderUsage(document.getElementById('box'),window.__fx);</script></body></html>`;
(async()=>{
  const srv=http.createServer((q,s)=>{const u=q.url.split('?')[0];
    if(u==='/__usage.html'){s.writeHead(200,{'content-type':'text/html; charset=utf-8'});return s.end(PAGE);}
    let d;try{d=fs.readFileSync(path.join(root,decodeURIComponent(u)))}catch{if(!s.headersSent)s.writeHead(404);return s.end('x')}
    const type=u.endsWith('.js')?'text/javascript':u.endsWith('.css')?'text/css':'text/plain';
    s.writeHead(200,{'content-type':type});s.end(d);});
  await new Promise(r=>srv.listen(0,r));const L='http://localhost:'+srv.address().port;
  const b=await chromium.launch();
  const render=async(fx,w)=>{
    const c=await b.newContext({viewport:{width:w,height:w===390?844:900}});
    const p=await c.newPage();
    await p.addInitScript(f=>{window.__fx=f},fx);
    await p.goto(L+'/__usage.html',{waitUntil:'load'});
    await p.waitForSelector('.usage-stat',{timeout:10000});
    await p.waitForTimeout(150);
    return {c,p};
  };
  const cards=p=>p.evaluate(()=>[...document.querySelectorAll('.usage-stat')].map(n=>({label:(n.querySelector('span')||{}).textContent||'',value:(n.querySelector('strong')||{}).textContent||'',hint:(n.querySelector('small')||{}).textContent||''})));
  for(const w of [1440,390]){
    // 1. One learner, active every day, is not seven learners.
    {const {c,p}=await render(sameLearnerEveryDay(),w);
     const list=await cards(p);
     const week=list.find(x=>/٧ أيام/.test(x.label));
     assert.ok(week,'the seven-day counter is on the page');
     assert.match(week.label,/أيام نشاط/,'the counter is named for activity days, not for learners');
     assert.doesNotMatch(week.label,/نشطون|متعلم|أشخاص/,'the label does not claim a head count');
     assert.match(week.hint,/مش عدد أشخاص/,'the hint says one account counts once per day it came');
     assert.equal(week.value,'٧','seven active days, one account each, add up to seven');
     assert.equal((await cards(p)).find(x=>x.label.includes('نشطون اليوم')).value,'١','today stays the distinct accounts of that day');
     const text=await p.locator('#box').innerText();
     assert.doesNotMatch(text,/\bundefined\b|\bNaN\b|\bnull\b|ليس رقمًا/,'no raw or half-formatted number reaches the page');
     const ov=await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
     assert.equal(ov,false,'no horizontal overflow at '+w);
     await p.screenshot({path:shotPath(`usage-week-${w}.png`),fullPage:true});
     await c.close();}
    // 2. Counters built on activity events are named for the events they count.
    {const {c,p}=await render(events(),w);
     const list=await cards(p);
     const lessons=list.find(x=>/درس/.test(x.label));
     assert.match(lessons.label,/مرات إكمال/,'lesson completions are counted as completions, not as lessons learned');
     assert.equal(lessons.value,'٥','two completions plus three completions');
     assert.match(lessons.hint,/كل مرة يتكمل/);
     const certs=list.find(x=>/شهاد/.test(x.label));
     assert.match(certs.label,/اتصدرت/,'the certificate counter is named for issuance');
     assert.match(certs.hint,/مش فتح صفحة الشهادة/,'and says it is not a page open');
     assert.equal(certs.value,'٢','two issuance events');
     const devices=list.find(x=>/أجهزة/.test(x.label));
     assert.equal(devices.value,'غير مسجل','a counter the Worker did not send is not printed as a number');
     const text=await p.locator('#box').innerText();
     assert.doesNotMatch(text,/\bundefined\b|\bNaN\b|\bnull\b|ليس رقمًا/);
     await p.screenshot({path:shotPath(`usage-events-${w}.png`),fullPage:true});
     await c.close();}
  }
  await b.close();srv.close();console.log('usage numbers ok (fixtures)');
})().catch(e=>{console.error(String(e.stack||e).slice(0,600));process.exit(1)});
