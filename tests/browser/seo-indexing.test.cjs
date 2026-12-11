const test=require('node:test'),assert=require('node:assert'),fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..','..');
const PUBLIC=['index.html','competitions.html','placement.html','academy-hub.html','academy-registration.html','parent.html','privacy.html','terms.html','cookies.html','contact.html','resources.html','projects-showcase.html'];
test('seo: only public pages are indexable and listed in the sitemap',()=>{
  const sm=fs.readFileSync(path.join(root,'sitemap.xml'),'utf8');
  for(const f of fs.readdirSync(root).filter(x=>x.endsWith('.html')&&!/^google[0-9a-f]{16}\.html$/.test(x))){
    const s=fs.readFileSync(path.join(root,f),'utf8');
    const noindex=/name="robots" content="[^"]*noindex/.test(s);
    if(PUBLIC.includes(f)){
      assert.ok(!noindex,f+' must be indexable');
      assert.ok(/rel="canonical"/.test(s)&&/name="description"/.test(s)&&/og:title/.test(s),f+' needs canonical, description, og');
    }else{
      assert.ok(noindex,f+' must be noindex');
      assert.ok(!sm.includes('/'+f),f+' must not be in the sitemap');
    }
  }
  for(const f of PUBLIC) assert.ok(sm.includes(f==='index.html'?'.app/</loc>':'/'+f),f+' in sitemap');
  const verify=fs.readFileSync(path.join(root,'learning-studio','verify.html'),'utf8');
  assert.ok(!/name="robots" content="[^"]*noindex/.test(verify),'learning-studio/verify.html must be indexable');
  assert.ok(/rel="canonical"/.test(verify)&&/name="description"/.test(verify),'verify.html needs canonical and description');
  assert.ok(sm.includes('/learning-studio/verify.html'),'verify.html in sitemap');
  // The studio itself sits behind sign-in, so its pages stay out of search.
  // verify.html is the public certificate check and certificate.html may be shared, so both are exempt.
  const STUDIO_EXEMPT=new Set(['verify.html','certificate.html']);
  for(const f of fs.readdirSync(path.join(root,'learning-studio')).filter(x=>x.endsWith('.html')&&!STUDIO_EXEMPT.has(x))){
    const s2=fs.readFileSync(path.join(root,'learning-studio',f),'utf8');
    assert.ok(/name="robots" content="[^"]*noindex/.test(s2),'learning-studio/'+f+' must be noindex');
    assert.ok(!sm.includes('/learning-studio/'+f),'learning-studio/'+f+' must not be in the sitemap');
  }
  const r=fs.readFileSync(path.join(root,'robots.txt'),'utf8');
  assert.ok(/Sitemap: https:\/\/codequest-mu-six\.vercel\.app\/sitemap\.xml/.test(r));
  assert.ok(!/Disallow:\s*\/\s*$/m.test(r),'robots must not block the whole site');
});
