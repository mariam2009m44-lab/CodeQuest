import {progressPanel} from './progress-panel.mjs';
import {renderDialogue,setStudent} from './dialogue.mjs';import {fromMap,applyMapMode,recordMapProgress,hasMapProgress,markCelebration} from './map-flow.mjs';
import {resolveRoute,routeSearch,nextLesson} from './navigation.mjs';import {setProse} from './prose.mjs';import {startJourney,stopJourney} from './journey.mjs';import {LessonSession} from './session.mjs';import * as executionModule from './execution.mjs';const selectExecutor=executionModule.selectExecutor,selectLessonExecutor=executionModule.selectLessonExecutor??executionModule.selectExecutor;import {checkIntroConcept} from './concept.mjs';import {showLessonVideo} from './lesson-video.mjs';
const du=n=>new URL(n,import.meta.url);
const $=id=>document.getElementById(id);
const jsonOf=(u,o)=>fetch(u,o).then(r=>r.ok?r.json():null).catch(()=>null);
// Everything the first screen needs is asked for in one wave: the lesson stops waiting on
// five round trips in a row, and one slow file can no longer hold up the rest.
// The unit the address asks for is fetched in this same wave, so the lesson's own text is
// already on its way while the sign-in answer is still coming.
const askedUnit=(()=>{const q=new URLSearchParams(location.search);const language=(q.get('lang')||'python').toLowerCase();const unit=Number(q.get('unit')||1)||1;return language+'-'+unit})();
const [packsData,featuresData,lessonBankData,manifestData,askedUnitData]=await Promise.all([
 jsonOf(du('units-index.json')),jsonOf(du('features.json'),{cache:'no-store'}),jsonOf(du('lesson-tests.json')),jsonOf(du('curriculum-version.json')),jsonOf(du('units/'+askedUnit+'.json'))
]);
const preloadedUnits=new Map();if(Array.isArray(askedUnitData?.lessons))preloadedUnits.set(askedUnit,askedUnitData);
const packs=Array.isArray(packsData)?packsData:[],features=featuresData||{},lessonBank=lessonBankData||{},manifest=manifestData||{version:''};
// The explanation answers are only read when the learner reaches that step, so the lesson opens without them.
let explanationsCache=null;
const explanations=async()=>{if(!explanationsCache)explanationsCache=await jsonOf(du('explanations.json'))||{};return explanationsCache};
// One unit's full content is fetched when that unit opens, not the whole curriculum up front.
// The index's own lesson objects are filled in place, so the order gate and the lesson list
// keep pointing at the same objects they were built from.
const packCache=new Map();
async function loadPack(p){
 if(!p)return p;
 const key=p.language+'-'+p.unit;if(packCache.has(key))return packCache.get(key);
 let full=preloadedUnits.get(key)||await jsonOf(du('units/'+key+'.json'));
 if(!Array.isArray(full?.lessons))full=null;
 if(!full){try{const all=await jsonOf(du('units.json'));full=(all||[]).find(x=>x.language===p.language&&x.unit===p.unit)||null}catch{}}
 if(full&&Array.isArray(full.lessons)){
  const list=Array.isArray(p.lessons)?p.lessons:[];
  full.lessons.forEach((entry,i)=>{if(list[i])Object.assign(list[i],entry);else list.push(entry)});
  Object.assign(p,full,{lessons:list});
 }
 packCache.set(key,p);return p;
}
let pack=packs[0],lesson,session,profile='مستكشف',epoch=0;const all=packs.flatMap(p=>p.lessons),names={python:'Python',javascript:'JavaScript',cpp:'C++',java:'Java'};
let hintUsed=0,lastRunState=null;
let account=null;
// The account's own touches (avatar, profile, lessons finished on another device) run
// side by side, and none of them can stop the lesson text from showing.
// The sign-in result is awaited here, and only here: the lesson text above never waits on it.
const accountReady=(async()=>{
 const studioUser=await (window.studioAuthReady||Promise.resolve(window.studioAccountUser||null)).catch(()=>null);
 if(studioUser)window.studioAccountUser=studioUser;
 await Promise.all([
 (async()=>{if(window.studioAccountUser&&features.accountEvidence===true){const {firebaseProgress}=await import('./firebase-progress.mjs');account=await firebaseProgress(window.studioAccountUser)}})().catch(()=>{}),
 (async()=>{const av=await import('/js/avatars.js');av.installAvatarStyles();let id='cody',name;if(window.studioAccountUser){try{const {getUserProfile}=await import('/js/auth.js');const p=await getUserProfile();const inv=Array.isArray(p.inventory)?p.inventory:[];const sel=av.getAllAvatars().find(a=>a.id===p.activeAvatar&&(!a.storeItem||inv.includes(a.id)));id=sel?.id||'cody';name=p.displayName||window.studioAccountUser.displayName}catch{}}setStudent({html:av.renderAvatar(id),name})})().catch(()=>{}),
 (async()=>{const owner=window.studioAccountUser?.uid;if(owner){const {loadAccountProgress,mirrorAccountLessons}=await import('../js/account-progress.js');const acct=await loadAccountProgress({uid:owner,timeoutMs:5000,packs});if(acct.ok)mirrorAccountLessons({uid:owner,records:acct.records})}})().catch(error=>console.warn('Account lessons not loaded',error))
]);
})().catch(()=>{});
const lessonTestPassed=(lang,id)=>{try{return JSON.parse(localStorage.getItem('codequest_studio_lessontest_'+(window.studioAccountUser?.uid||'anon')+'_'+lang+'_'+id)||'null')?.passed===true}catch{return false}};
// Order gate: a lesson opens only when every earlier lesson of the language is done on this account (test passed, or a map record) and each earlier unit exam is passed. Localhost fixtures skip it unless ?gate=1.
const gateOn=!(location.hostname==='localhost'||location.hostname==='127.0.0.1')||new URLSearchParams(location.search).get('gate')==='1';
const lessonDoneLocal=(pk,l)=>{if(!lessonBank[l.id])return true;if(lessonTestPassed(pk.language,l.id))return true;const u=window.studioAccountUser?.uid||'anon',k=pk.lessons.indexOf(l);try{const r=JSON.parse(localStorage.getItem('codequest_lesson_progress_'+u+'_'+pk.language)||'[]');if(Array.isArray(r)&&r.some(x=>x?.completed===true&&x.chapter===pk.unit-1&&x.lesson===k))return true}catch{}
 if(pk.language==='python')try{const r=JSON.parse(localStorage.getItem('codequest_'+u+'_cody_python_completed_lessons')||'[]');if(Array.isArray(r)&&r.map(String).includes(pk.unit+'_'+k))return true}catch{}return false};
const examPassedLocal=(language,unit)=>{try{return JSON.parse(localStorage.getItem('codequest_studio_quiz_'+(window.studioAccountUser?.uid||'anon')+'_'+language+'_'+unit)||'null')?.passed===true}catch{return false}};
function accessible(pk,lesson){if(!gateOn)return true;for(const p of packs.filter(x=>x.language===pk.language).sort((a,b)=>a.unit-b.unit)){for(const x of p.lessons){if(p===pk&&x===lesson)return true;if(!lessonDoneLocal(p,x))return false}if(p===pk)return false;if(!examPassedLocal(p.language,p.unit))return false}return false}
const progress=progressPanel({account,version:manifest.version,element:$('accountProgress'),retryButton:$('retryProgress'),workerSync:features.workerLessonProgress===true});
const syncLocal=location.hostname==='localhost'||location.hostname==='127.0.0.1';
let sync=null;
const syncReady=(async()=>{try{const {ResumeSync}=await import('./resume-sync.mjs');await accountReady;const uid=window.studioAccountUser?.uid||(syncLocal?'local':null);if(!uid)return null;
 const getToken=async()=>{if(features.resumeSync!==true)return null;const {auth}=await import('/js/firebase-config.js');if(uid==='local')return auth.currentUser?.getIdToken()??null;const {accountToken}=await import('./progress-api.mjs');return accountToken(uid,auth)};
 const el=document.getElementById('resumeStatus');let hide;const texts={saved:'اتحفظ على حسابك',device:'محفوظ على هذا الجهاز',pending:'جارٍ الحفظ…',failed:'محفوظ على جهازك. هنحاول نحفظه على حسابك تاني.'};
 const inst=new ResumeSync({uid,accountSync:features.resumeSync===true,getToken,storage:localStorage,fetchFn:(u,o)=>fetch(u,o),endpoint:'https://codequest.mariam2009m44.workers.dev',onStatus:s=>{if(!el)return;clearTimeout(hide);el.hidden=!texts[s];el.textContent=texts[s]??'';el.dataset.state=s;if(s==='saved'||s==='device')hide=setTimeout(()=>{el.hidden=true},2500)}});
 const lastKey='cq_resume_last:'+uid;inst.lastKey=lastKey;
 addEventListener('pagehide',()=>{inst.flush()});document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')inst.flush()});addEventListener('online',()=>{inst.flush()});
 return inst}catch{return null}})();
// A lesson opened from the map does not wait for this: the map has already decided the station
// is open. A lesson opened from a direct link does wait, because on a device that has not seen
// the account yet the order gate can only be answered by the account itself.
if(!fromMap){await accountReady;sync=await syncReady;}
else syncReady.then(s=>{sync=s;if(s&&lesson&&!resumeReady)startResume(lesson)});
let resumeReady=false;
function cp(){if(!sync||!resumeReady||!lesson||!pack)return;sync.checkpoint({language:pack.language,lessonId:lesson.id,phase:session.phase,draft:$('code').value});try{localStorage.setItem(sync.lastKey,pack.language)}catch{}}
function applyResume(rec,l){if(!session.restore(rec.phase,rec.draft))return;const done=session.phase==='complete';$('workedOutput').textContent=done?'الدرس ده مكتمل، تقدر تراجع المثال في أي وقت.':'شغّل المثال تاني لو عاوز تشوف ناتجه.';if(session.phase==='transfer'){setTask('transfer');if(l.transferCases)$('stdin').value=l.transferCases[0].stdin}$('code').value=session.code;$('output').textContent=done?'الدرس ده مكتمل. كودك اللي كتبته محفوظ هنا لو رجعت له.':'كملنا من حيث وقفت. شغّل الكود لما تكون جاهز.';message(done?'الدرس ده مكتمل زي ما سِبته: كودك وإجاباتك لسه هنا.':'كملنا من حيث وقفت: '+phaseNames[session.phase]+'.');refresh()}
const phaseNames={prediction:'١. توقّع قبل التشغيل',worked:'٢. شغّل المثال وقارن',practice:'٣. عدّل وجرّب',explanation:'٤. فسّر ما حدث',transfer:'٥. موقف جديد',complete:'اكتملت خطوات الدرس'};
function reveal(id){const el=$(id);el.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth',block:'center'});if(el.matches('button,textarea,input'))el.focus({preventScroll:true})}
function message(text,error=false){setProse($('feedback'),text);$('feedback').className=error?'error':''}
function studioHintsSummary(){
 if(hintUsed===0)return 'حليتها من غير ولا تلميح، ممتاز! 🌟';
 if(hintUsed===1)return 'حليتها بتلميح واحد بس، برافو عليك! 🌟';
 if(hintUsed===2)return 'حليتها بتلميحين. المهم إنك وصلت للحل بنفسك في الآخر.';
 return 'حليتها بعد '+hintUsed+' تلميحات. مع التكرار هتحتاج تلميحات أقل.'}
function studioNudge(step){
 const code=($('code').value||'').trim(),starter=String(step.starter??'').trim();
 const expected=String(step.expectedOutput??'').trim();
 if(!code||code===starter)return 'ابدأ بنفسك الأول: عدّل الكود ولو سطر واحد وشغّله، حتى لو مش متأكد منه.';
 if(lastRunState==='service')return 'خدمة التشغيل هي اللي تعذّرت المرة اللي فاتت، مش كودك. جرّب التشغيل تاني بعد شوية.';
 if(lastRunState==='error')return 'فيه خطأ في التشغيل. اقرأ أول رسالة خطأ بهدوء، صلّحها بس، وشغّل تاني.';
 if(lastRunState==='wrong'&&expected)return 'كودك بيشتغل بس الناتج مش هو المطلوب. قارن ناتجك بالمطلوب حرف بحرف، حتى المسافات بتفرق. المطلوب بالظبط: «'+expected+'».';
 return 'راجع المطلوب فوق مرة كمان وتأكد إن كل جزء موجود في كودك، وبعدين شغّل.'}
function studioPartial(step){
 const comment=pack.language==='python'?'#':'//';
 const sol=String(step.referenceSolution??'');
 if(sol){
  const lines=sol.split('\n').map(l=>l.replace(/\s+$/,'')).filter(l=>l.trim()&&!l.trim().startsWith(comment));
  if(lines.length){const shown=Math.max(1,Math.ceil(lines.length/2));
   return 'خطوة على الطريق، والباقي عليك:\n'+lines.slice(0,shown).join('\n')+'\n'+comment+' ... كمّل من هنا بنفسك'}}
 const expected=String(step.expectedOutput??'').trim();
 if(expected)return 'الخطوة العملية: المطلوب إن برنامجك يطبع بالظبط:\n'+expected+'\nراجع المثال واكتب كود يوصل للناتج ده.';
 return ''}
function button(text,fn){const b=document.createElement('button');b.type='button';setProse(b,text);b.dir='auto';b.onclick=fn;return b}
function choices(q,fn){$('question').replaceChildren();const h=document.createElement('h2');setProse(h,q.question);const grid=document.createElement('div');grid.className='choices';q.options.forEach((text,i)=>grid.append(button(text,()=>fn(i))));$('question').append(h,grid)}
// Records the finished lesson on the signed-in account and says what actually happened.
// The map node is written to this device first, so a failed send loses nothing: the lesson
// stays queued for this account and the next visit sends it again.
async function syncLessonToAccount(pack,lesson){
 const owner=window.studioAccountUser?.uid;if(!owner)return;
 const say=text=>{const el=document.getElementById('accountProgress');if(el&&window.studioAccountUser?.uid===owner)el.textContent=text};
 try{
  const m=await import('./lesson-sync.mjs'),{auth}=await import('/js/firebase-config.js');
  if(auth.currentUser?.uid!==owner)return;
  const gt=async()=>auth.currentUser&&auth.currentUser.uid===owner?auth.currentUser.getIdToken():null;
  await m.importDeviceProgress({uid:owner,storage:localStorage,getToken:gt,fetchFn:(u,o)=>fetch(u,o),packs});
  const res=await m.syncLesson({uid:owner,storage:localStorage,getToken:gt,fetchFn:(u,o)=>fetch(u,o),payload:m.buildLessonPayload({language:pack.language,lessonId:lesson.id,version:manifest.version})});
  if(res.ok)say('إكمال الدرس ده محفوظ في حسابك، وهتلاقيه على أي جهاز بعد تسجيل الدخول.');
  else say('تعذر الحفظ في حسابك دلوقتي. الدرس محفوظ على الجهاز، وهنحاول نبعته تاني لما تدخل.');
 }catch{say('تعذر الحفظ في حسابك دلوقتي. الدرس محفوظ على الجهاز، وهنحاول نبعته تاني لما تدخل.')}
}
function finishFromMap(){const back=applyMapMode(pack.language);if(back)back.hidden=false;{const needsTest=!!lessonBank[lesson.id]&&!lessonTestPassed(pack.language,lesson.id);const uid=window.studioAccountUser?.uid;const index=pack.lessons.indexOf(lesson);const had=hasMapProgress(pack.language,pack.unit,index,uid);const saved=recordMapProgress(pack.language,pack.unit,index,uid);if(saved&&!had){markCelebration(pack.language,pack.unit,index,uid);try{import('/js/usage-ping.js').then(m=>m.pingEvent('lesson',pack.language,lesson.id)).catch(()=>{})}catch{}}if(saved&&uid&&features.workerLessonProgress===true)syncLessonToAccount(pack,lesson);;if(saved)$('completion').textContent+=' اتسجل إكمال الدرس على خريطة المسار، والدرس التالي أصبح متاحًا.';if(needsTest)$('completion').textContent+=' اختبار الدرس متاح للمراجعة، لكنه مش هيوقف الانتقال للدرس التالي.'}}
function codeHint(){const t=document.getElementById('code'),h=document.getElementById('codeScrollHint');if(t&&h)h.hidden=!(t.offsetParent&&t.scrollWidth>t.clientWidth+1)}
addEventListener('resize',()=>{try{codeHint()}catch{}});setInterval(()=>{try{codeHint()}catch{}},400);document.getElementById('code')?.addEventListener('input',()=>{try{codeHint()}catch{}});
function refresh(){try{cp()}catch{}try{codeHint()}catch{}{const uqe=document.getElementById('unitQuiz');if(uqe&&lesson&&pack){const open=pack.lessons.every(x=>lessonDoneLocal(pack,x));uqe.hidden=false;uqe.classList.toggle('is-locked',!open);if(open){uqe.textContent='اختبار الوحدة (نسبة ودرجة)';uqe.removeAttribute('aria-disabled');uqe.removeAttribute('title');uqe.onclick=null}else{uqe.textContent='امتحان الوحدة - مقفول';uqe.setAttribute('aria-disabled','true');uqe.title='يتفتح بعد ما تخلص دروس الوحدة كلها';uqe.onclick=event=>{event.preventDefault();const note=document.getElementById('feedback');if(note){note.textContent='امتحان الوحدة بيتفتح بعد ما تخلص دروس الوحدة كلها.';note.scrollIntoView({block:'nearest'})}}}}}const phase=session.phase;if(phase==='complete'){$('code').setSelectionRange(0,0);$('code').scrollTop=0;$('code').scrollLeft=0;}$('stageLabel').textContent=phaseNames[phase];$('meterValue').style.width=Object.values(session.evidence).filter(Boolean).length*20+'%';$('stdin').disabled=session.busy;$('code').readOnly=session.busy||!['practice','transfer'].includes(phase);$('run').disabled=session.busy||!['practice','transfer'].includes(phase);$('reset').disabled=session.busy||!['practice','transfer'].includes(phase);$('runWorked').disabled=session.busy||phase!=='worked';$('runWorked').textContent=phase==='prediction'?'توقّع قبل تشغيل المثال':session.evidence.worked?'تم تشغيل المثال':'شغّل المثال';$('practiceTask').hidden=['prediction','worked'].includes(phase);$('next').hidden=phase!=='complete'||(!!nextLesson(packs,pack,lesson)&&nextLesson(packs,pack,lesson).pack!==pack&&!accessible(nextLesson(packs,pack,lesson).pack,nextLesson(packs,pack,lesson).lesson));const next=nextLesson(packs,pack,lesson);$('next').textContent=next?(next.pack===pack?'الدرس اللي بعده':'ابدأ الوحدة '+next.pack.unit):'نهاية المسار';$('question').hidden=!['prediction','explanation'].includes(phase);$('completion').hidden=phase!=='complete';if(phase==='complete')$('completion').textContent='أحسنت. أكملت التوقع والتطبيق والتفسير ومهمة جديدة. قبل ما تكمل، جرّب تشرح الفكرة بكلماتك من غير الرجوع للمثال.';if(phase==='complete'){finishFromMap();const nx=nextLesson(packs,pack,lesson);{const tp=lessonBank[lesson.id]&&!lessonTestPassed(pack.language,lesson.id);if(tp)try{localStorage.setItem('cq_lt_pending',JSON.stringify({lessonId:lesson.id,language:pack.language,unit:pack.unit,index:pack.lessons.indexOf(lesson),uid:window.studioAccountUser?.uid||null,fromMap}))}catch{}}startJourney({anchor:document.getElementById('backToMap')||$('completion'),pack,lesson,next:nx,goNext:()=>{if(nx){selectPack(nx.pack,nx.lesson).then(()=>reveal('title'))}},quizUrl:'/learning-studio/quiz.html?lang='+encodeURIComponent(pack.language)+'&unit='+pack.unit,testUrl:lessonBank[lesson.id]&&!lessonTestPassed(pack.language,lesson.id)?'/learning-studio/lesson-test.html?lang='+encodeURIComponent(pack.language)+'&lesson='+encodeURIComponent(lesson.id)+(new URLSearchParams(location.search).get('from')==='map'?'&from=map':''):null})}else stopJourney()}
function isoText(el,text){const t=String(text),parts=t.split(/([A-Za-z][A-Za-z0-9_+#]*)/);el.replaceChildren(...parts.filter(x=>x!=='').map(x=>{if(/^[A-Za-z]/.test(x)){const b=document.createElement('bdi');b.dir='ltr';b.textContent=x;return b}return document.createTextNode(x)}))}
function load(l){hintUsed=0;lastRunState=null;resumeReady=false;const uq=document.getElementById('unitQuiz');if(uq)uq.href=du('/learning-studio/quiz.html?lang='+encodeURIComponent(pack.language)+'&unit='+pack.unit).href;history.replaceState(null,'',location.pathname+routeSearch(pack,l)+(fromMap?'&from=map':''));epoch++;lesson=l;progress.load(l.id);showLessonVideo(l.id);const language=pack.language;applyMapMode(language);let executor;session=new LessonSession(l,{execute:async(code,stdin)=>{executor??=selectLessonExecutor(language);return (await executor)(code,stdin)},checkConcept:args=>checkIntroConcept({...args,language}),checkExplanation:async({answer})=>({approved:answer===(await explanations())[l.id].answer})});isoText($('title'),l.title);isoText($('unitTitle'),pack.title);isoText($('position'),names[pack.language]+' · الدرس '+(pack.lessons.indexOf(l)+1)+' من '+pack.lessons.length);setProse($('objective'),l.objective);setProse($('story'),l.story);$('story').hidden=Array.isArray(l.dialogue)&&l.dialogue.length>0;renderDialogue($('dialogue'),l.dialogue,l.story);$('comic').hidden=false;$('comicImage').src=du('art/'+l.comic.asset);$('comicImage').alt=l.comic.alt;$('comicCaption').textContent=l.comic.assetStatus!=='original detailed comic inspected'&&pack.unit>1?'رسم تطوير مؤقت، الكومكس الأصلي النهائي لهذا الدرس غير مكتمل.':'لقطة أصلية تخدم الموقف. الأعداد في الكود هي المرجع.';$('skipStory').textContent='اختصر القصة';$('workedCode').textContent=session.step('worked').code;{const w=$('workedCode'),h=$('workedScrollHint');if(h)h.hidden=!(w.scrollWidth>w.clientWidth+1)}$('workedOutput').textContent='الناتج لا يُكشف قبل التوقع.';$('workedInput').hidden=!l.workedStdin;$('workedInput').textContent='مدخلات المثال: '+(l.workedStdin??'');setProse($('investigate'),session.step('investigate').text);$('code').value=session.code;$('output').textContent='لم تشغّل الكود بعد.';$('stdinArea').hidden=!l.workedStdin;$('stdin').value='5 2';setTask('practice');const q=session.step('prediction');choices(q,i=>{const result=session.predict(i);message(result.message,!result.ok);refresh();if(result.ok){progress.record('prediction',{answer:i});reveal('runWorked')}});document.querySelectorAll('#lessons button').forEach(b=>b.setAttribute('aria-current',b.dataset.id===l.id?'true':'false'));message('اقرأ الكود، ثم اختار توقعك. الغلط فرصة نفهم السبب، مش خصم نقاط.');refresh();resumeReady=false;if(sync)startResume(l)}
// Picks the lesson back up where this device left it. Run when the lesson opens, and again if the
// sign-in answer (and with it the resume reader) arrives after the lesson is already on screen.
function startResume(l2){if(!sync||!l2||resumeReady)return;const my=epoch,language=pack.language;(async()=>{let rec=sync.readLocal(language);try{rec=await Promise.race([sync.restore(language),new Promise(r=>setTimeout(()=>r(rec),2500))])}catch{}if(my===epoch&&rec&&rec.lessonId===l2.id&&session&&session.phase==='prediction'&&!session.busy)applyResume(rec,l2);if(my===epoch)resumeReady=true})().catch(()=>{})}
function setTask(phase){const s=session.step(phase);setProse($('task'),s.task);$('taskHeading').textContent=phase==='transfer'?'موقف جديد، استخدم الفكرة':'عدّل بنفسك';}
async function selectPack(p,selectedLesson){p=await loadPack(p);const wanted=selectedLesson&&selectedLesson.id?p.lessons.find(x=>x.id===selectedLesson.id):null;selectedLesson=wanted||selectedLesson||p.lessons[0];pack=p;$('units').replaceChildren();for(const u of packs.filter(x=>x.language===p.language)){const ub=button('الوحدة '+u.unit,()=>selectPack(u));if(!accessible(u,u.lessons[0])){ub.disabled=true;ub.title='مقفولة';}ub.setAttribute('aria-pressed',u===p?'true':'false');$('units').append(ub)}$('lessons').replaceChildren();for(const l of p.lessons){const li=document.createElement('li'),b=button(l.title,()=>load(l));isoText(b,l.title);if(!accessible(p,l)){b.disabled=true;b.title='مقفول';}b.dataset.id=l.id;li.append(b);$('lessons').append(li)}document.querySelectorAll('#languages button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.key===p.language?'true':'false'));load(selectedLesson)}
for(const p of packs.filter((p,i,a)=>a.findIndex(x=>x.language===p.language)===i)){const b=button(names[p.language],()=>selectPack(p));b.dataset.key=p.language;$('languages').append(b)}
// Re-applies the order gate to the unit and lesson buttons after the account answers, without
// touching the lesson that is already open.
function refreshLocks(){
 document.querySelectorAll('#units button').forEach((b,i)=>{const u=packs.filter(x=>x.language===pack.language).sort((a,c)=>a.unit-c.unit)[i];if(!u)return;const locked=!accessible(u,u.lessons[0]);b.disabled=locked;if(locked)b.title='مقفولة';else b.removeAttribute('title')});
 document.querySelectorAll('#lessons button').forEach(b=>{const l=pack.lessons.find(x=>x.id===b.dataset.id);if(!l)return;const locked=!accessible(pack,l);b.disabled=locked;if(locked)b.title='مقفول';else b.removeAttribute('title')});
}
$('runWorked').onclick=async()=>{const target=session,id=epoch;refresh();const pending=target.runWorked();refresh();const result=await pending;if(id!==epoch)return;$('workedOutput').textContent=result.ok?result.result.stdout:result.message??result.result?.message??'لم يكتمل التنفيذ';if(result.ok)delete $('workedOutput').dataset.msg;else $('workedOutput').dataset.msg='1';message(result.ok?'قارنت النتيجة بتوقعك. دلوقتي عدّل كودك في المحرر المنفصل.':(result.result?.student===true?'التنفيذ لم يكتمل بسبب خطأ في الكود، ولم نخمن النتيجة.':'تشغيل الكود على الخادم مش متاح دلوقتي، فما قدرناش نعرض الناتج. ده مش خطأ منك، جرّب بعد شوية.'),!result.ok);refresh();if(result.ok){progress.record('worked');reveal('code')}};
$('code').addEventListener('input',()=>{try{session.setCode($('code').value);cp()}catch(e){message(e.message,true)}});
// Server-verified record of a passed practice/transfer task. OFF unless features.serverAssessment is true. Fire and forget: the chat never
// shows a cloud claim from this, and a refresh-needed answer drops the payload (old code is never replayed against a new task).
async function sendPractice(phase,code,l){if(features.serverAssessment!==true||!window.studioAccountUser)return;try{const {postDurable,practicePayload}=await import('./progress-api.mjs');const payload=practicePayload({language:pack.language,lesson:l,phase,code,version:manifest.version});if(!payload)return;const {auth}=await import('/js/firebase-config.js');await postDurable({uid:auth.currentUser?.uid||null,storage:localStorage,key:'pr:'+l.id+':'+phase,enabled:true,getToken:async force=>auth.currentUser?.getIdToken(force===true)??null,fetchFn:(u,o)=>fetch(u,o),path:'/api/progress/practice-task',payload})}catch{}}
if(features.serverAssessment===true)import('./progress-api.mjs').then(async({flushPending})=>{const {auth}=await import('/js/firebase-config.js');await flushPending({uid:auth.currentUser?.uid||null,storage:localStorage,enabled:true,getToken:async force=>auth.currentUser?.getIdToken(force===true)??null,fetchFn:(u,o)=>fetch(u,o)});const {mountPendingNotice}=await import('./pending-notice.mjs');mountPendingNotice({uid:auth.currentUser?.uid||null,storage:localStorage,sendOpts:()=>({getToken:async force=>auth.currentUser?.getIdToken(force===true)??null,fetchFn:(u,o)=>fetch(u,o)})})}).catch(()=>{});
$('run').onclick=async()=>{const id=epoch,target=session,code=$('code').value,submittedPhase=session.phase;try{target.setCode(code);const pending=target.runTask({stdin:$('stdinArea').hidden?'':$('stdin').value.trim()});refresh();const result=await pending;if(id!==epoch)return;{const so=result.result?.stdout;$('output').textContent=so||result.message||result.result?.message||'(لا توجد مخرجات)';if(so)delete $('output').dataset.msg;else $('output').dataset.msg='1'}lastRunState=result.ok?'ran':(result.reason==='output'?'wrong':'error');
if(result.ok)progress.record(submittedPhase,{code});
if(result.ok&&(submittedPhase==='practice'||submittedPhase==='transfer'))message(studioHintsSummary());if(result.ok&&(submittedPhase==='practice'||submittedPhase==='transfer'))sendPractice(submittedPhase,code,lesson);if(!result.ok){const task=target.step(target.phase);message(result.message??result.result?.message??(result.reason==='output'?'النتيجة مختلفة عن المطلوب. راجع أول سطر مختلف.':task.feedback?.compileError??'راجع الكود وحاول تاني.'),true)}else if(target.phase==='explanation'){const q=(await explanations())[lesson.id];choices(q,async i=>{const result=await target.explain(i);if(id!==epoch)return;message(q.feedback[i],!result.ok);if(result.ok){progress.record('explanation',{answer:i});setTask('transfer');$('code').value=target.code;$('output').textContent='مهمة جديدة، لم تُشغّل بعد.';if(lesson.transferCases)$('stdin').value=lesson.transferCases[0].stdin}refresh();if(result.ok)reveal('code')});reveal('question')}else message('استخدمت الفكرة في موقف جديد. ممتاز، جرّبها تاني لاحقًا بقيم من اختيارك علشان تراجع التذكر. '+studioHintsSummary());}catch(error){lastRunState='service';$('output').textContent=error.name+': '+error.message;message('خدمة التشغيل لم تنفّذ هذا الكود. كودك محفوظ. '+error.message,true)}finally{if(id===epoch){refresh();if(target.phase==='complete')reveal('next')}}};
$('hint').onclick=()=>{
 const phase=session.phase==='transfer'?'transfer':'practice';
 const step=session.step(phase);
 hintUsed++;
 if(hintUsed===1){message((phase==='transfer'?'ارجع لفكرة الدرس من غير نسخ المثال. ':'')+studioNudge(step));return}
 if(hintUsed===2){const concept=step.hint?String(step.hint):studioNudge(step);message('الفكرة: '+concept);return}
 if(hintUsed===3){const partial=studioPartial(step);if(partial){message(partial);return}hintUsed=2;message('مفيش تلميحات إضافية للمهمة دي. راجع المثال المنفصل وجرّب.');return}
 message('وصلت لآخر تلميح. راجع المثال المنفصل وجرّب تاني بنفسك.')};
$('reset').onclick=()=>{try{$('code').value=session.resetCode();$('output').textContent='استعدت البداية.';message('جرّب من جديد.')}catch(e){message(e.message,true)}};
$('skipStory').onclick=()=>{$('comic').hidden=!$('comic').hidden;$('skipStory').textContent=$('comic').hidden?'اعرض لقطة القصة':'اختصر القصة'};
$('next').onclick=()=>{const next=nextLesson(packs,pack,lesson);if(next){selectPack(next.pack,next.lesson).then(()=>reveal('title'))}else message('أكملت دروس المسار في هذه الجلسة. ارجع لمفهوم سابق بقيم جديدة واختبر قدرتك على شرحه، وليس حفظ ناتجه. لا تُسجل هذه الجلسة مكافآت حساب.');};
window.accountProgressEvidence=()=>progress.snapshot();window.unitEvidence=()=>session.snapshot();let initial=resolveRoute(packs,location.search);
if(sync&&!new URLSearchParams(location.search).get('lesson')){try{const lang=new URLSearchParams(location.search).get('lang')||localStorage.getItem(sync.lastKey);if(lang){const rec=await Promise.race([sync.restore(lang),new Promise(r=>setTimeout(()=>r(null),2500))]);if(rec&&rec.phase!=='complete'){for(const p of packs.filter(x=>x.language===lang)){const l=p.lessons.find(x=>x.id===rec.lessonId);if(l){initial={pack:p,lesson:l};break}}}}}catch{}}
if(!fromMap&&!accessible(initial.pack,initial.lesson)){location.replace('/course-path.html?lang='+encodeURIComponent(initial.pack.language));await new Promise(()=>{})}
selectPack(initial.pack,initial.lesson);
// The map decided this station is open, so the lesson is already on screen. When the account
// answers, the same gate the direct link uses runs: if the account says this station is locked
// after all, the learner goes back to the map instead of staying on a lesson they cannot open.
if(fromMap)accountReady.then(()=>{
 if(!accessible(initial.pack,initial.lesson)){location.replace('/course-path.html?lang='+encodeURIComponent(initial.pack.language));return}
 refreshLocks();
}).catch(()=>{});
