const test=require('node:test'),assert=require('node:assert'),fs=require('fs/promises'),path=require('path'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'..','..');
const PAGES=['leaderboard.html','progress.html','python-lesson.html','python-exam.html','lecture.html','settings.html'];
async function withPage(signedIn,fn){
  const b=await chromium.launch();
  try{
    const p=await b.newPage({viewport:{width:390,height:844}});
    p.setDefaultTimeout(8000);
    await p.route('**/*',async r=>{
      const u=new URL(r.request().url());
      const js=body=>r.fulfill({contentType:'text/javascript',body});
      if(u.pathname==='/js/auth.js') return js(signedIn
        ? 'export const requireUser=async()=>({uid:"learner-A"});export const getCurrentUser=()=>({uid:"learner-A"});'
        : 'export const requireUser=async()=>{throw new Error("يجب تسجيل الدخول أولًا")};export const getCurrentUser=()=>null;');
      if(['/js/reminders.js','/js/game-audio.js','/js/language-experience.js','/js/pwa.js'].includes(u.pathname)) return js('');
      if(u.origin!=='http://fixture') return r.abort();
      const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png'};
      try{ return r.fulfill({contentType:types[path.extname(u.pathname)]||'text/plain',body:await fs.readFile(root+u.pathname)}) }
      catch(e){ return r.fulfill({status:404}) }
    });
    await fn(p);
  } finally { await b.close() }
}
for(const pg of PAGES){
  test('visitor without an account is sent to sign in from '+pg,()=>withPage(false,async p=>{
    await p.goto('http://fixture/'+pg,{waitUntil:'load'});
    await p.waitForURL(/login\.html\?next=/,{timeout:8000});
    assert.match(p.url(),new RegExp('login\\.html\\?next='+pg.replace('.','\\.')));
  }));
  test('signed-in learner stays on '+pg,()=>withPage(true,async p=>{
    await p.goto('http://fixture/'+pg,{waitUntil:'load'});
    await p.waitForTimeout(1200);
    assert.doesNotMatch(p.url(),/login\.html/);
    assert.match(p.url(),new RegExp(pg.replace('.','\\.')+'(\\?|$)'));
  }));
}
