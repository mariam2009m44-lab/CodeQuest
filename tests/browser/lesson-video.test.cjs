const test=require('node:test'),assert=require('node:assert'),fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..','..');
test('lesson video config points to existing files and the studio loads it',()=>{
  const cfg=JSON.parse(fs.readFileSync(path.join(root,'learning-studio/lesson-videos.json'),'utf8'));
  const units=JSON.parse(fs.readFileSync(path.join(root,'learning-studio/units.json'),'utf8'));
  const ids=new Set(units.flatMap(u=>u.lessons.map(l=>l.id)));
  for(const [id,e] of Object.entries(cfg)){
    assert.ok(ids.has(id),id+' is a real lesson');
    for(const k of ['src','poster']) assert.ok(fs.existsSync(path.join(root,e[k])),e[k]+' exists');
    assert.ok(fs.statSync(path.join(root,e.src)).size<25*1024*1024,'video stays small for the free tier');
  }
  assert.ok(cfg['py-1-1']);
  assert.ok(/showLessonVideo\(l\.id\)/.test(fs.readFileSync(path.join(root,'learning-studio/ui.mjs'),'utf8')));
});
