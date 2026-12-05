import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
globalThis.document={};globalThis.location={search:'',hostname:'example.test'};
const {selectLessonExecutor}=await import('../../learning-studio/execution.mjs');
const units=JSON.parse(fs.readFileSync(new URL('../../learning-studio/units.json',import.meta.url),'utf8'));
for(const u of units.filter(x=>['cpp','java'].includes(x.language)))for(const l of u.lessons)test(l.id+' worked and reference solutions run in the browser with the expected output',async()=>{
 const ex=await selectLessonExecutor(u.language),w=l.steps.find(s=>s.type==='worked');
 const r=await ex(w.code,l.workedStdin??'');assert.equal(r.ok,true);assert.equal(r.stdout.replace(/\n$/,''),w.output);
 const p=l.steps.find(s=>s.type==='practice');for(const c of l.practiceCases??[{stdin:'',stdout:p.expectedOutput}]){const q=await ex(p.referenceSolution,c.stdin);assert.equal(q.ok,true);assert.equal(q.stdout.replace(/\n$/,''),c.stdout)}
});
test('a typo is reported as the learner code error, never fake output',async()=>{const ex=await selectLessonExecutor('cpp');const r=await ex('#include <iostream>\nint main(){std::cout<<5 std::endl;}');assert.equal(r.ok,false);assert.equal(r.student,true);assert.equal(r.stdout,'')});
test('unsupported code is not guessed: it goes to the server runner, which is not reachable here',async()=>{const ex=await selectLessonExecutor('cpp');await assert.rejects(()=>ex('#include <iostream>\n#include <vector>\nint main(){std::vector<int> v;std::cout<<v.size();}'))});
