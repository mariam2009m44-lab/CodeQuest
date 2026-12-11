const test=require('node:test'),assert=require('node:assert'),fs=require('fs'),path=require('path'),{chromium}=require('playwright');
const root=path.join(__dirname,'..','..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');

test('resources page exists, is indexable and lists the free options first',()=>{
  const s=read('resources.html');
  assert.ok(!/name="robots" content="[^"]*noindex/.test(s),'the page is indexable');
  assert.match(s,/<h1>ارفع مشروعك أونلاين<\/h1>/);
  const free=s.indexOf('ثلاث خدمات مجانية'), paid=s.indexOf('دومين خاص أو استضافة مدفوعة');
  assert.ok(free>0&&paid>free,'the free section comes before the paid one');
  for(const name of ['GitHub Pages','Netlify','Vercel']) assert.ok(s.includes(name),name+' is described');
  assert.match(s,/لا يمنح درجات إضافية/,'no promises about grades or jobs');
});

test('resources page ships no affiliate or invented commercial link, only a marked slot',()=>{
  const s=read('resources.html');
  const hrefs=[...s.matchAll(/href="([^"]+)"/g)].map(m=>m[1]);
  const external=hrefs.filter(h=>/^https?:/i.test(h)&&!/^https:\/\/codequest-mu-six\.vercel\.app/.test(h));
  assert.deepEqual(external,[],'no external links at all');
  assert.match(s,/<!--\s*affiliate-slot/,'the affiliate slot is marked in the markup');
  assert.match(s,/لا يوجد في هذه الصفحة أي رابط تابع/,'the disclosure states there is no affiliate link yet');
  assert.match(s,/قد نحصل على عمولة/,'the disclosure line is written for when a link is added');
});

test('resources page is linked from the public footers and listed in the sitemap',()=>{
  const sm=read('sitemap.xml');
  assert.ok(sm.includes('/resources.html'),'resources.html is in the sitemap');
  for(const f of ['index.html','privacy.html','terms.html','cookies.html','contact.html','learning-studio/verify.html']){
    assert.ok(read(f).includes('resources.html'),f+' links the resources page');
  }
});

test('the whole site serves Cairo from itself and never calls Google Fonts',()=>{
  const htmls=[...fs.readdirSync(root).filter(f=>f.endsWith('.html')),...fs.readdirSync(path.join(root,'learning-studio')).filter(f=>f.endsWith('.html')).map(f=>'learning-studio/'+f)];
  for(const f of htmls){
    const s=read(f);
    assert.ok(!/fonts\.googleapis\.com|fonts\.gstatic\.com/.test(s),f+' must not call Google Fonts');
  }
  assert.ok(!/fonts\.googleapis\.com|fonts\.gstatic\.com/.test(read('js/wa-fix.js')),'wa-fix.js must not call Google Fonts');
  const css=read('css/fonts.css');
  assert.match(css,/font-family: 'Cairo'/);
  assert.match(css,/assets\/fonts\/cairo\/cairo-arabic\.woff2/);
  assert.match(css,/assets\/fonts\/cairo\/cairo-latin\.woff2/);
  for(const f of ['assets/fonts/cairo/cairo-arabic.woff2','assets/fonts/cairo/cairo-latin.woff2','assets/fonts/cairo/cairo-latin-ext.woff2','assets/fonts/noto-wa.woff2']){
    assert.ok(fs.existsSync(path.join(root,f)),f+' is in the repo');
  }
});

test('a rendered page uses the self-hosted Cairo and asks no font host',async()=>{
  const b=await chromium.launch();
  try{
    const p=await b.newPage({viewport:{width:390,height:844}});
    const fontHosts=[];
    p.on('request',r=>{ if(/fonts\.googleapis\.com|fonts\.gstatic\.com/.test(r.url())) fontHosts.push(r.url()); });
    await p.route('**/*',async r=>{
      const u=new URL(r.request().url());
      if(u.origin!=='http://fixture') return r.abort();
      const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.woff2':'font/woff2','.svg':'image/svg+xml','.png':'image/png','.json':'application/json'};
      try{ return r.fulfill({contentType:types[path.extname(u.pathname)]||'application/octet-stream',body:fs.readFileSync(root+u.pathname)}) }
      catch(e){ return r.fulfill({status:404}) }
    });
    await p.goto('http://fixture/resources.html',{waitUntil:'load'});
    await p.waitForTimeout(1200);
    const info=await p.evaluate(async()=>{await document.fonts.ready;const h=document.querySelector('h1');return {family:getComputedStyle(h).fontFamily,loaded:[...document.fonts].filter(f=>f.family==='Cairo').map(f=>f.status),h1:h.textContent};});
    assert.match(info.family,/Cairo/);
    assert.ok(info.loaded.includes('loaded'),'the local Cairo face is loaded');
    assert.deepEqual(fontHosts,[],'no request goes to a Google font host');
    assert.equal(info.h1,'ارفع مشروعك أونلاين');
  } finally { await b.close() }
});
