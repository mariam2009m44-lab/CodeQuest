const test=require('node:test'),assert=require('node:assert'),fs=require('fs/promises'),path=require('path'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'..','..');
async function fixture(fn){
  const b=await chromium.launch();
  try{
    const p=await b.newPage({viewport:{width:390,height:844}});
    p.setDefaultTimeout(8000);
    await p.route('**/*',async r=>{
      const u=new URL(r.request().url());
      const js=body=>r.fulfill({contentType:'text/javascript',body});
      if(u.pathname==='/js/auth.js') return js('export const loginUser=async()=>({});export const registerUser=async(n,e,pw)=>{window.__registered={n,e,pw};return{}};export const resetPassword=async()=>{};export const signInWithGoogle=async()=>{};export const completeGoogleRedirect=async()=>{};export const googleRedirectReturned=()=>false;export const authError=e=>String(e&&e.message||e);');
      if(['/js/pwa.js','/js/wa-fix.js','/js/theme.js','/js/reminders.js','/js/route-guard.js'].includes(u.pathname)) return js('');
      if(u.origin!=='http://fixture') return r.abort();
      const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.woff2':'font/woff2'};
      try{ return r.fulfill({contentType:types[path.extname(u.pathname)]||'text/plain',body:await fs.readFile(root+u.pathname)}) }
      catch(e){ return r.fulfill({status:404}) }
    });
    await p.goto('http://fixture/signup.html',{waitUntil:'load'});
    await fn(p);
  } finally { await b.close() }
}
test('signup shows the guardian consent statement',()=>fixture(async p=>{
  const box=p.locator('#guardianConsent');
  assert.equal(await box.count(),1,'the consent box exists');
  assert.equal(await box.getAttribute('type'),'checkbox');
  const text=await p.locator('.guardian-consent').innerText();
  assert.match(text,/ولي أمري/);
  assert.match(text,/18/);
  assert.equal(await p.locator('.guardian-consent').isVisible(),true,'the statement is visible on the form');
}));
test('signup refuses to create the account until the consent box is ticked',()=>fixture(async p=>{
  await p.fill('#name','متعلم تجريبي');
  await p.fill('#email','learner@example.test');
  await p.fill('#password','secret123');
  await p.click('button[type=submit]');
  await p.waitForTimeout(400);
  const registered=await p.evaluate(()=>window.__registered||null);
  assert.equal(registered,null,'no account is created without consent');
  const msg=await p.locator('.auth-message').innerText();
  assert.match(msg,/إقرار ولي الأمر/);
  await p.check('#guardianConsent');
  await p.click('button[type=submit]');
  // A created account leaves the signup page for the next destination.
  await p.waitForURL(u=>!u.pathname.endsWith('signup.html'),{timeout:8000});
  assert.doesNotMatch(p.url(),/signup\.html$/,'the account is created once consent is given');
}));
