const{test}=require('node:test'),assert=require('node:assert/strict'),{chromium}=require('playwright'),fs=require('fs/promises'),path=require('path');const root=path.resolve(__dirname,'../..');
async function fixture(run,mode='login'){const b=await chromium.launch();try{const p=await b.newPage();await p.route('**/*',async r=>{const u=new URL(r.request().url());if(u.pathname==='/js/auth.js')return r.fulfill({contentType:'text/javascript',body:'export const loginUser=async()=>{};export const registerUser=async()=>{throw{code:"auth/email-already-in-use"}};export const resetPassword=async()=>{};export const signInWithGoogle=async()=>({uid:"test"});export const completeGoogleRedirect=async()=>null;export const googleRedirectReturned=()=>false;export const authError=e=>e.code;'});if(u.pathname==='/js/auth-page.js')return r.fulfill({contentType:'text/javascript',body:process.env.LIVE_SOURCE ? await (await fetch('https://codequest-mu-six.vercel.app/js/auth-page.js')).text() : await fs.readFile(root+'/js/auth-page.js','utf8')});return r.fulfill({contentType:'text/html; charset=utf-8',body:`<html lang="ar"><body>${u.pathname.includes('login')||u.pathname.includes('signup')?`<form id="${mode}Form"><input id="name" value="Test"><input id="email" type="email" value="test@example.invalid"><input id="password" type="password" value="fixture-only"><button type="submit">submit</button></form><script type="module" src="/js/auth-page.js"></script>`:'<h1>destination</h1>'}</body></html>`})});await run(p)}finally{await b.close()}}
for(const target of ['game-image-puzzle.html?return=lecture.html#done','live-classroom.html?id=42','academy-community.html','academy-hub.html','placement.html','learning.html?lang=java&unit=8&lesson=java-8-2'])test('login returns to '+target,()=>fixture(async p=>{await p.goto('http://fixture/login.html?next='+encodeURIComponent(target));await p.click('button[type=submit]');await p.waitForURL('http://fixture/'+target);assert.equal(p.url(),'http://fixture/'+target)}));
for(const target of ['https://outside.invalid/phish','//outside.invalid/a','javascript:alert(1)'])test('login rejects external return '+target,()=>fixture(async p=>{await p.goto('http://fixture/login.html?next='+encodeURIComponent(target));await p.click('button[type=submit]');await p.waitForURL('http://fixture/dashboard.html')}));
test('existing signup account retains intended destination in login link',()=>fixture(async p=>{await p.goto('http://fixture/signup.html?next=playground.html%3Fid%3D42');await p.click('button[type=submit]');await p.waitForSelector('.auth-message a');assert.equal(await p.locator('.auth-message a').getAttribute('href'),'http://fixture/login.html?next=playground.html%3Fid%3D42')},'signup'));

// فحص بدء صفحة التسجيل: لا رسالة خطأ عند فتح الصفحة عاديًا، ورسالة واضحة عند العودة من تحويل Google.
async function redirectFixture(opts,run){
 const redirectBody=opts.redirectError?`throw{code:${JSON.stringify(opts.redirectError)}}`:'return null;';
 const authStub=`export const loginUser=async()=>{};export const registerUser=async()=>{};export const resetPassword=async()=>{};export const signInWithGoogle=async()=>({uid:"test"});export const completeGoogleRedirect=async()=>{${redirectBody}};export const googleRedirectReturned=()=>${opts.redirectReturned?'true':'false'};export const authError=e=>e.code;`;
 const b=await chromium.launch();
 try{
  const p=await b.newPage();
  await p.route('**/*',async r=>{
   const u=new URL(r.request().url());
   if(u.pathname==='/js/auth.js')return r.fulfill({contentType:'text/javascript',body:authStub});
   if(u.pathname==='/js/auth-page.js')return r.fulfill({contentType:'text/javascript',body:await fs.readFile(root+'/js/auth-page.js','utf8')});
   return r.fulfill({contentType:'text/html; charset=utf-8',body:`<html lang="ar"><body><form id="signupForm"><input id="name" value="Test"><input id="email" type="email" value="test@example.invalid"><input id="password" type="password" value="fixture-only"><button type="submit">submit</button></form><script type="module" src="/js/auth-page.js"></script></body></html>`});
  });
  await p.goto('http://fixture/signup.html');
  await p.waitForSelector('.auth-message',{state:'attached'});
  await p.waitForTimeout(400);
  await run(p);
 } finally { await b.close(); }
}

test('signup opened normally stays quiet when the redirect check fails',()=>redirectFixture({redirectError:'unavailable',redirectReturned:false},async p=>{
 assert.equal((await p.locator('.auth-message').textContent()).trim(),'');
 assert.equal(await p.locator('.auth-message').evaluate(el=>el.classList.contains('is-error')),false);
}));

test('signup shows the error when the learner returns from a Google redirect',()=>redirectFixture({redirectError:'unavailable',redirectReturned:true},async p=>{
 assert.equal(await p.locator('.auth-message').evaluate(el=>el.classList.contains('is-error')),true);
 assert.match(await p.locator('.auth-message').textContent(),/رمز الخطأ/);
}));
