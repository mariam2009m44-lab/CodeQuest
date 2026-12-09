// Learner directory in the owner console: a count beside the list, a working search, registration and last-update dates,
// and no overflow at 390/1200. Fixtures only: mock sign-in, mock academy API, mock callables.
const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path'),assert=require('assert/strict');
const root=path.resolve(__dirname,'../..');
const shotPath=n=>{const d=fs.existsSync('/downloads')?'/downloads':path.join(require('os').tmpdir(),'cq-shots');fs.mkdirSync(d,{recursive:true});return path.join(d,n)};
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp'};
const PEOPLE=[
  {uid:'s1',displayName:'سارة أحمد',email:'sara@example.invalid',ageBand:'13-15',grade:'الثاني الإعدادي',skillLevel:'beginner',interests:['python'],learningGoals:'أتعلم بايثون',learningNeeds:'شرح أبطأ',preferredSchedule:'مساءً',status:'active',guardianVerified:true,createdAt:Date.UTC(2026,10,20,9,0),updatedAt:Date.UTC(2026,11,4,18,30)},
  {uid:'s2',email:'omar@example.invalid',ageBand:'18+',grade:'',skillLevel:'intermediate',interests:[],learningGoals:'',learningNeeds:'',preferredSchedule:'',status:'active',guardianVerified:true,createdAt:Date.UTC(2026,10,28,12,0),updatedAt:Date.UTC(2026,11,5,8,0)},
  {uid:'s3',email:'mona@example.invalid',ageBand:'10-12',grade:'الخامس الابتدائي',skillLevel:'basic',interests:['scratch'],learningGoals:'',learningNeeds:'',preferredSchedule:'',status:'pending_guardian',guardianVerified:false,createdAt:Date.UTC(2026,11,1,15,0),updatedAt:Date.UTC(2026,11,1,15,0)}
];
const FAKE="export const firebaseConfig={};export const firebaseApp={};export const auth={currentUser:{uid:'owner',email:'owner@example.invalid',getIdToken:async()=>'t',getIdTokenResult:async()=>({claims:{admin:true}})},onAuthStateChanged:()=>()=>{}};export const authPersistenceReady=Promise.resolve();export const db={};export const functions={};";
const AUTHMOD="export function onAuthStateChanged(_a,cb){cb({uid:'owner',email:'owner@example.invalid'});return()=>{}}";
const FNMOD="export function httpsCallable(){return async()=>({data:{isAdmin:true,owner:true,stats:{},records:[],items:[]}})}";
const API="const S="+JSON.stringify(PEOPLE)+";const data={ok:true,data:{items:S,total:S.length}};export async function academyWorker(u,action,body){if(action==='admin/applications')return{ok:true,data:{items:[],cursor:null}};if(action==='admin/students')return data;if(action==='admin/student-progress')return{ok:true,data:{progress:{lessonsDone:9,lessonTestsPassed:7,examsPassed:3,bestExamPercent:88,lastActivityAt:Date.UTC(2026,11,5,20,0)}}};if(action==='admin/summary')return{ok:true,data:{trainersPending:0,trainersApproved:0,students:S.length,guardiansPending:1,sessionsUpcoming:0,groups:0,reports:0}};if(action==='admin/guardians')return{ok:true,data:{items:[{uid:'s3',email:'mona@example.invalid',ageBand:'10-12'}]}};if(action==='admin/groups')return{ok:true,data:{groups:[],reports:[]}};if(action==='admin/metrics')return{ok:true,data:{}};if(action==='admin/audit')return{ok:true,data:{items:[{action:'student_guardian_consent_verified',actorUid:'owner',targetUid:'s3',createdAt:Date.UTC(2026,11,5,21,0)},{action:'contest_saved',actorUid:'owner',targetId:'c9',createdAt:Date.UTC(2026,11,4,10,0)},{action:'group_message_deleted',actorUid:'owner',targetId:'g2',createdAt:Date.UTC(2026,11,3,9,0)}]}};if(action==='admin/sessions')return{ok:true,data:{sessions:[{id:'c1',title:'أساسيات Python',track:'python',kind:'lesson',ownerName:'سارة أحمد',startsAt:Date.UTC(2026,11,6,18,0),durationMin:60,attended:7,groupId:'',status:'scheduled'}]}};return{ok:false,data:{}}}";
(async()=>{
  const srv=http.createServer((q,s)=>{const u=q.url.split('?')[0];let d;try{d=fs.readFileSync(path.join(root,decodeURIComponent(u)))}catch{if(!s.headersSent)s.writeHead(404);return s.end('x')}s.writeHead(200,{'content-type':types[path.extname(u)]||'text/plain'});s.end(d)});
  await new Promise(r=>srv.listen(0,r));const L='http://localhost:'+srv.address().port;
  const b=await chromium.launch();
  for(const [w,h] of [[390,844],[1200,900]]){
    const c=await b.newContext({viewport:{width:w,height:h}});
    await c.route('**/js/firebase-config.js',r=>r.fulfill({contentType:'text/javascript',body:FAKE}));
    await c.route('**/firebase-auth.js',r=>r.fulfill({contentType:'text/javascript',body:AUTHMOD}));
    await c.route('**/firebase-functions.js',r=>r.fulfill({contentType:'text/javascript',body:FNMOD}));
    await c.route('**/js/academy-api.js',r=>r.fulfill({contentType:'text/javascript',body:API}));
    const p=await c.newPage();const errs=[];p.on('pageerror',e=>errs.push(String(e.message).slice(0,140)));
    await p.goto(L+'/academy-admin.html');
    // The console shows one section at a time, so every read opens its own tab first.
    const openTab=async k=>{await p.locator('[data-tab="'+k+'"]').click({timeout:20000});await p.waitForTimeout(350)};
    await openTab('students');
    await p.waitForSelector('#adminStudents .admin-student',{timeout:20000});
    const count=await p.locator('#studentCount').textContent();
    const names=await p.locator('#adminStudents .admin-student h3').allTextContents();
    const first=await p.locator('#adminStudents .admin-student').first().innerText();
    await p.locator('#studentSearch').fill('omar');
    await p.waitForTimeout(200);
    const filtered=await p.locator('#adminStudents .admin-student').count();
    const countAfter=await p.locator('#studentCount').textContent();
    await p.locator('#studentSearch').fill('سارة');
    await p.waitForTimeout(200);
    assert.equal(await p.locator('#adminStudents .admin-student').count(),1,'searching by name finds the learner');
    assert.equal(await p.locator('#pendingGuardianBox .admin-student').count(),1,'pending guardian approvals stay visible while filtering');
    await p.locator('#studentSearch').fill('zzz');
    await p.waitForTimeout(200);
    const empty=await p.locator('#adminStudents .admin-empty').textContent().catch(()=>'');
    await p.locator('#studentSearch').fill('');
    await p.waitForTimeout(200);
    await openTab('audit');
    const auditText=await p.locator('#adminAudit').innerText();
    assert.doesNotMatch(auditText,/لم يُنفَّذ بعد/,'the audit trail is filled from the owner listing');
    assert.match(auditText,/التحقق من موافقة ولي الأمر/);assert.match(auditText,/حفظ مسابقة/);assert.match(auditText,/حذف منشور في مجموعة/);assert.match(auditText,/mona@example\.invalid/,'the audit target is shown by name, not a raw id'); assert.doesNotMatch(auditText,/targetUid|s3/,'no raw ids in the trail');// The audit trail narrows to one account, and clearing it brings every operation back.
    await p.selectOption('#sa-auditLogs','s3'); await p.waitForTimeout(250);
    assert.equal(await p.locator('#adminAudit article').count(),1,'the account filter keeps only the operations that touched that learner');
    assert.match(await p.locator('#adminAudit').innerText(),/موافقة ولي الأمر/);
    assert.match(await p.locator('#sec-audit .admin-count').innerText(),/المعروض: 1 من 3/);
    await p.selectOption('#sa-auditLogs',''); await p.waitForTimeout(250);
    assert.equal(await p.locator('#adminAudit article').count(),3,'clearing the account filter restores every operation');
    await p.locator('#sec-audit').screenshot({path:shotPath(`admin-audit-${w}.png`)});await p.screenshot({path:shotPath(`admin-console-full-${w}.png`),fullPage:true});
    await openTab('classes');
    const classesBox=await p.locator('#adminClasses').innerText();
    assert.doesNotMatch(classesBox,/لم يُنفَّذ بعد/,'class monitoring is filled from the owner listing');
    const classText=await p.locator('#adminClasses .admin-class').first().innerText();
    assert.match(classText,/أساسيات Python/);assert.match(classText,/مجدول/);assert.match(classText,/الحضور: 7/);assert.match(classText,/المدة: 60/);await p.locator('#sec-classes').screenshot({path:shotPath(`admin-classes-${w}.png`)});await openTab('students');assert.doesNotMatch(await p.locator('#adminStudents').innerText(),/pending_guardian/,'learner states are shown in Arabic, not as raw keys');

    await openTab('students');
    const card=p.locator('#adminStudents .admin-student').first();
    await card.locator('button',{hasText:'عرض التقدم'}).click();
    await p.waitForTimeout(400);
    const prog=await card.locator('.admin-progress').textContent();
    console.log(w,'progress=',JSON.stringify(prog));
    assert.match(prog,/دروس مكتملة: 9/);assert.match(prog,/اختبارات وحدات ناجحة: 3/);assert.match(prog,/أفضل نتيجة اختبار وحدة: 88%/);assert.match(prog,/آخر نشاط:/);

    const ov=await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
    await openTab('students');
    await p.locator('#sec-students').scrollIntoViewIfNeeded();
    await p.screenshot({path:shotPath(`admin-directory-${w}.png`)});
    console.log(w,'count=',JSON.stringify(count),'names=',JSON.stringify(names),'filtered=',filtered,'after=',JSON.stringify(countAfter),'empty=',JSON.stringify(empty),'ov=',ov,'errs=',JSON.stringify(errs.slice(0,2)));
    assert.match(count,/من 3 ملف طالب/);
    assert.match(count,/إجمالي المسجلين: 3/);
    assert.equal(await p.locator('#pendingGuardianBox .admin-student').count(),1,'the pending guardian sits in its own box');
    assert.equal(names.length,3,'three learners in the directory');
    assert.deepEqual(names.slice(0,3),['سارة أحمد','omar@example.invalid','mona@example.invalid'],'the account name when there is one, the email otherwise, newest first');
    assert.equal(filtered,1,'the search narrows the learners');
    assert.match(first,/تاريخ التسجيل:/);assert.match(first,/آخر تحديث للملف:/);
    assert.match(first,/تم التحقق إداريا|تم التحقق إداريًا/,'a verified guardian reads as verified, from the Worker field name');
    assert.match(countAfter,/المعروض: 1 من 3/);
    assert.match(empty,/مفيش طالب مطابق/);
    assert.equal(ov,false,'no horizontal overflow at '+w);
    assert.deepEqual(errs,[]);
    await c.close();
  }
  await b.close();srv.close();console.log('admin learner directory ok (fixtures)');
})().catch(e=>{console.error(String(e.stack||e).slice(0,500));process.exit(1)});
