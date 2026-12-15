// The sign-in module pulls the Firebase SDK, so it is loaded on demand: the map draws from
// its own files first and the account joins when it is ready.
let authMod=null;
import { getWallet, paintWallet } from "./wallet.js";
import { loadAccountProgress, migrateToAccount, mergeRecords, mirrorAccountLessons, recordMatchesStation } from "./account-progress.js";

// Lessons open in the interactive studio lesson from the same map. Chapter/lesson indexes match the studio units one to one.
const studioUrl=(lang,c,l,lessonId)=>`/learning.html?from=map&lang=${encodeURIComponent(lang)}&unit=${c+1}&index=${l}&lesson=${encodeURIComponent(lessonId||'')}`;
const CONFIG = {
 python:{name:"Python",description:"من أول أمر طباعة لحد بناء مشروعك الأول.",file:"json/python_curriculum.json",url:(c,l,id)=>studioUrl('python',c,l,id),legacyUrl:(c,l)=>`python-lesson.html?ch=${c+1}&lesson=${l+1}`},
 javascript:{name:"JavaScript",description:"اصنع صفحات ويب تفاعلية وتعلّم التفكير البرمجي.",file:"json/js_curriculum.json",url:(c,l,id)=>studioUrl('javascript',c,l,id)},
 cpp:{name:"C++",description:"ابنِ أساسًا قويًا في البرمجة والخوارزميات وحل المشكلات.",file:"json/cpp_curriculum.json",url:(c,l,id)=>studioUrl('cpp',c,l,id)},
 java:{name:"Java",description:"تعلّم بناء البرامج المنظمة خطوة بخطوة.",file:"json/java_curriculum.json",url:(c,l,id)=>studioUrl('java',c,l,id)}
};
const params=new URLSearchParams(location.search);
// Watch-only unit videos: the map shows a card per unit that has one (unit-videos.json).
const unitVideosPromise=fetch('/learning-studio/unit-videos.json',{cache:'no-store'}).then(r=>r.ok?r.json():({})).catch(()=>({}));
let unitVideos={};
const language=(params.get("lang")||"python").toLowerCase();
const cfg=CONFIG[language],map=document.getElementById("cwMap");
const escapeHTML=value=>String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
const CODY='<span class="cody-character is-waving"><span class="cody-character__antenna"></span><span class="cody-character__head"><span class="cody-character__eye cody-character__eye--left"></span><span class="cody-character__eye cody-character__eye--right"></span><span class="cody-character__mouth"></span></span><span class="cody-character__body"><span class="cody-character__core">✦</span></span><span class="cody-character__arm cody-character__arm--left"></span><span class="cody-character__arm cody-character__arm--right"></span><span class="cody-character__leg cody-character__leg--left"></span><span class="cody-character__leg cody-character__leg--right"></span></span>';
let studioUnits=[],uid=null,curriculumChapters=[],lastRecords=[],lastLocal=[],courseStats={completed:0,total:0,percent:0,firstIndex:0};
// While a signed-in learner's account is still being read, the header says it is loading instead
// of showing a 0% that would read as "your progress is gone". A visitor with no session never
// sees it, and a fast answer replaces it before anyone notices.
const PROGRESS_PENDING_TEXT="جارٍ تحميل تقدمك…";
let accountAnswered=false;
function hasSessionHint(){try{return Object.keys(localStorage).some(key=>key.indexOf("firebase:authUser:")===0)}catch{return false}}
function progressLabel(percent){
 return (!accountAnswered&&hasSessionHint())?PROGRESS_PENDING_TEXT:percent+"% مكتمل";
}
// Progress on the account is read only when the site's features say it lives there. With both
// flags off the map stays on this device's records and never calls the Worker.
let accountProgressOn=false;

function setCody(mood,message){
 const host=document.getElementById("cwCody");if(!host)return;
 host.className="cw-cody cw-cody--"+(mood||"wave");
 const character=CODY.replace("is-waving",mood==="happy"?"is-celebrating":mood==="thinking"?"is-waving":mood==="talk"?"is-waving":"is-waving");
 host.innerHTML=character;
 if(mood==="thinking")host.classList.add("cw-cody--thinking");
 const speech=document.getElementById("cwSpeech");if(speech)speech.textContent=message;
}
// A small note near the bottom of the screen. Used for locked stations, which no longer
// look like dead buttons: they answer when they are tapped.
function showMapToast(text){
 if(!text)return;
 let host=document.getElementById("cwToast");
 if(!host){
  host=document.createElement("div");
  host.id="cwToast";
  host.setAttribute("role","status");
  host.setAttribute("aria-live","polite");
  host.style.cssText="position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:80;max-width:calc(100vw - 32px);padding:11px 18px;border:1px solid #8ceaff55;border-radius:999px;background:#142b47;color:#d7f7ff;font:inherit;font-size:.82rem;font-weight:800;text-align:center;box-shadow:0 10px 30px #0006;opacity:0;transition:opacity .2s ease,transform .2s ease;pointer-events:none";
  document.body.append(host);
 }
 host.textContent=text;
 host.hidden=false;
 requestAnimationFrame(()=>{host.style.opacity="1";host.style.transform="translateX(-50%) translateY(-6px)"});
 clearTimeout(showMapToast._timer);
 showMapToast._timer=setTimeout(()=>{host.style.opacity="0";host.style.transform="translateX(-50%)";setTimeout(()=>{if(host.style.opacity==="0")host.hidden=true},220)},2600);
}
function getLocalDone(){
 try{
  const generic=JSON.parse(localStorage.getItem("codequest_lesson_progress_"+uid+"_"+language)||"[]");
  const python=JSON.parse(localStorage.getItem("codequest_"+uid+"_cody_python_completed_lessons")||"[]");
  const java=JSON.parse(localStorage.getItem("cody_java_progress_"+uid)||"{}");
  const javaRecords=Object.entries(java||{}).filter(([,v])=>v?.completed===true).map(([id])=>({id,completed:true}));
  const list=[...(Array.isArray(generic)?generic.map(x=>({...x,language})):[]),...(Array.isArray(python)?python.map(key=>({id:String(key),completed:true,language:"python"})):[]),...javaRecords.map(x=>({...x,language:"java"}))];
  if(language==="java"&&Array.isArray(java?.completed))list.push(...java.completed.flatMap(chapter=>[{chapter:Number(chapter)-1,lesson:0,completed:true},{chapter:Number(chapter)-1,lesson:1,completed:true}]));
  // A passed lesson test is an existing, assessed, per-account record: it also marks its map node, so lessons finished before map recording was fixed do not need repeating.
  if(uid){const pre="codequest_studio_lessontest_"+uid+"_"+language+"_";
   for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(!k||!k.startsWith(pre))continue;
    let rec=null;try{rec=JSON.parse(localStorage.getItem(k)||"null")}catch{}
    if(rec?.passed!==true)continue;const id=k.slice(pre.length);
    const pack=studioUnits.find(x=>x.language===language&&x.lessons.some(l=>l.id===id));
    if(pack)list.push({id:"lesson-test-"+id,chapter:pack.unit-1,lesson:pack.lessons.findIndex(l=>l.id===id),completed:true,language,source:"lesson-test-pass"});}}
  return list;
 }catch{return []}
}
// A lesson whose chat is finished but whose test is not passed yet: the map shows it honestly and links straight to the test.
function pendingTest(){
 try{const p=JSON.parse(localStorage.getItem("cq_lt_pending")||"null");
  if(p&&uid&&p.uid===uid&&p.language===language&&typeof p.lessonId==="string"&&Number.isSafeInteger(p.unit)&&Number.isSafeInteger(p.index))return p}catch{}
 return null;
}
function celebration(){
 try{const c=JSON.parse(localStorage.getItem("cq_map_celebrate")||"null");
  if(c&&uid&&c.uid===uid&&c.language===language&&Date.now()-Number(c.at)<10*60*1000)return c}catch{}
 return null;
}
// The unit exam is the map node after the studio lessons of a unit (Python: lesson 5 of each chapter). It opens the unit exam page and is done when that exam is passed (or a record exists).
function examIndex(ci){
 const pack=studioUnits.find(x=>x.language===language&&x.unit===ci+1),n=pack?.lessons?.length||0,last=(curriculumChapters[ci]?.lessons||[]).length;
 return n&&last===n+1&&/^امتحان|^الامتحان/.test(String(curriculumChapters[ci].lessons[n]?.title||""))?n:-1;
}
// Per account on this device: a different signed-in learner, or nobody, never inherits a pass.
// Account record (only when server assessment is ON and the Worker answered for THIS account): lets a pass made on another device show here.
// Unknown (Worker down, not signed in, token for a different account, flag OFF) adds nothing and never removes a device pass.
let serverPasses={uid:null,units:new Set()};
async function loadServerPasses(){
 if(!finalLinkOn||!uid)return false;const owner=uid;
 try{
  const {auth}=await import('/js/firebase-config.js');if(auth.currentUser?.uid!==owner)return false;
  const {ENDPOINT,ownerBound}=await import('/learning-studio/progress-api.mjs');
  const token=await ownerBound(owner,async force=>auth.currentUser?.uid===owner?auth.currentUser.getIdToken(force===true):null)(false);if(!token||auth.currentUser?.uid!==owner)return false;
  const ctl=new AbortController();const to=setTimeout(()=>ctl.abort(),6000);
  const res=await fetch(ENDPOINT+'/api/progress/get',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:'{}',signal:ctl.signal,cache:'no-store'}).finally(()=>clearTimeout(to));
  if(!res.ok)return false;const d=await res.json();if(!d||d.success!==true||!d.exams||typeof d.exams!=='object')return false;
  if(uid!==owner)return false;
  const units=new Set();for(const [k,v] of Object.entries(d.exams)){const m=k.match(/^(.+)-(\d+)$/);if(m&&m[1]===language&&v&&v.passed===true)units.add(Number(m[2]))}
  serverPasses={uid:owner,units};return true;
 }catch{return false}
}
function unitExamPassed(ci){if(!uid)return false;if(serverPasses.uid===uid&&serverPasses.units.has(ci+1))return true;try{return JSON.parse(localStorage.getItem("codequest_studio_quiz_"+uid+"_"+language+"_"+(ci+1))||"null")?.passed===true}catch{return false}}
function lessonRecordDone(item,ci,li,records,local){
 // Records now come from the whole account, so the match is track-aware: C++ lesson 5 is not
 // Python chapter 1's exam even though both sit at chapter 0, lesson 4.
 const station={language,chapter:ci,lesson:li,lessonId:String(item.id||""),legacyKey:(ci+1)+"_"+li};
 const match=x=>recordMatchesStation(x,station);
 return records.some(match)||local.some(match);
}
// The unit exam node is done only when its unit's lessons are done too: a stored exam pass on this device (for example from opening the exam page directly) never marks the exam done on the map while lessons are still locked.
function isDone(item,ci,li,records,local){
 const ex=examIndex(ci);
 if(ex>0&&li===ex){
  const lessons=curriculumChapters[ci]?.lessons||[];
  if(!unitExamPassed(ci))return lessonRecordDone(item,ci,li,records,local)&&lessons.slice(0,ex).every((l,i)=>lessonRecordDone(l,ci,i,records,local));
  return lessons.slice(0,ex).every((l,i)=>lessonRecordDone(l,ci,i,records,local));
 }
 return lessonRecordDone(item,ci,li,records,local);
}
function makeRoadPath(points){
 if(!points.length)return "";
 let d=`M ${points[0].x} ${points[0].y}`;
 for(let i=1;i<points.length;i++){const prev=points[i-1],next=points[i],mid=(prev.y+next.y)/2;d+=` C ${prev.x} ${mid}, ${next.x} ${mid}, ${next.x} ${next.y}`;}
 return d;
}
function nodeX(index){return [50,78,67,31,22,50,78,67,31,22][index%10]}
function scrollToCurrent(){
 const target=map?.querySelector(".cw-road-node.is-current")||map?.querySelector(".cw-road-node.is-done:last-of-type");
 target?.scrollIntoView({behavior:"smooth",block:"center",inline:"nearest"});
}
function showWelcome(){
 // Once per account: the flag lives in this browser's storage, so the introduction
 // greets a learner on their first map visit and never again on later visits.
 const overlay=document.getElementById("cwWelcome"),key="cq_cody_intro_"+(uid||"guest");
 const hasSeenIntro=()=>{
  try{return localStorage.getItem(key)==="1"}catch(error){console.warn("تعذر قراءة حالة الترحيب:",error);return false}
 };
 const rememberIntro=()=>{
  try{localStorage.setItem(key,"1")}catch(error){console.warn("تعذر حفظ حالة الترحيب:",error)}
 };
 if(!overlay||hasSeenIntro()){scrollToCurrent();return}
 const next=document.getElementById("cwWelcomeNext"),skip=document.getElementById("cwWelcomeSkip"),mascot=document.getElementById("cwWelcomeMascot"),title=document.getElementById("cwWelcomeTitle"),copy=document.getElementById("cwWelcomeText"),dots=overlay.querySelectorAll(".cw-welcome-dots i");
 if(!next||!skip||!mascot||!title||!copy){scrollToCurrent();return}
 const previousFocus=document.activeElement;
 let step=0,busy=false;
 const focusable=()=>[next,skip].filter(button=>!button.disabled&&!button.hidden);
 const handleDialogKeys=event=>{
  if(event.key==="Escape"){event.preventDefault();finish();return}
  if(event.key!=="Tab")return;
  const controls=focusable();
  if(!controls.length){event.preventDefault();return}
  const first=controls[0],last=controls[controls.length-1];
  if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus()}
  else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus()}
 };
 overlay.hidden=false;document.body.classList.add("cw-welcome-open");
 overlay.addEventListener("keydown",handleDialogKeys);
 const finish=()=>{
  if(busy)return;busy=true;rememberIntro();
  mascot.classList.remove("is-waving");mascot.classList.add("is-launching");
  title.textContent="يلا بينا! 🚀";copy.textContent="كودي وصل للمكان اللي هتكمل منه. الطريق قدامك، وكل إنجاز هيفتح لك الخطوة اللي بعدها.";
  next.disabled=true;skip.disabled=true;next.innerHTML="انطلقنا! <i class='ri-rocket-2-line'></i>";
  setTimeout(()=>{overlay.classList.add("is-leaving");setTimeout(()=>{
   overlay.hidden=true;overlay.classList.remove("is-leaving");document.body.classList.remove("cw-welcome-open");
   overlay.removeEventListener("keydown",handleDialogKeys);
   scrollToCurrent();
   const currentButton=map?.querySelector(".cw-road-node.is-current .cw-node");
   if(currentButton)currentButton.focus({preventScroll:true});
   else if(previousFocus&&previousFocus!==document.body&&typeof previousFocus.focus==="function")previousFocus.focus({preventScroll:true});
   setCody("wave","وصلنا لمكانك على الطريق! أنا هفضل جنبك في كل درس. دوس على المحطة المضيئة ونبدأ.");
  },480)},780);
 };
 next.addEventListener("click",()=>{
  if(busy)return;
  if(step===0){step=1;title.textContent="هنمشيها خطوة بخطوة!";copy.textContent="كل دائرة درس، وكل مجموعة دروس وحدة. لما تخلص درس، هتلاقي الطريق بيتقدم وكودي بينط للمحطة الجديدة.";dots.forEach((dot,i)=>dot.classList.toggle("active",i<=1));next.innerHTML="ورّيني الطريق <i class='ri-arrow-left-line'></i>";return}
  finish();
 });
 skip.addEventListener("click",finish);
 next.focus({preventScroll:true});
}
// Unit projects (learning-studio/projects.json). The link shows only after every lesson of the unit is done.
const UNIT_PROJECTS={python:{4:"py-p1",8:"py-p2",12:"py-p3"}};
function render(chapters,records,local){
 const flat=[];
 chapters.forEach((chapter,ci)=>(chapter.lessons||[]).forEach((lesson,li)=>flat.push({chapter,lesson,ci,li,done:isDone(lesson,ci,li,records,local)})));
 let first=flat.findIndex(item=>!item.done);if(first<0)first=flat.length;
 // The next unit opens only after the previous unit exam is passed (50 percent or more).
 let examGate=0;
 if(first<flat.length&&flat[first].ci>0&&flat[first].li===0){
  const prev=flat[first].ci;let passed=false;
  passed=unitExamPassed(prev-1)
  if(!passed)examGate=prev;
 }
 const completed=flat.filter(item=>item.done).length,total=flat.length,percent=total?Math.round(completed/total*100):0;
 courseStats={completed,total,percent,firstIndex:first};
 document.getElementById("cwTitle").textContent="رحلة "+cfg.name;
 document.getElementById("cwDescription").textContent=cfg.description;
 // A signed-in learner whose account has not answered yet keeps the block hidden rather than
 // showing a 0% that is not true; the message below reveals it only if the answer is slow.
 const pendingLabel=!accountAnswered&&hasSessionHint();
 const meta=document.querySelector(".cw-progress-meta");if(meta&&!pendingLabel)meta.style.visibility="visible";
 document.getElementById("cwProgressText").textContent=progressLabel(percent);
 document.getElementById("cwLessonCount").textContent=completed+" من "+total+" محطة";
 document.getElementById("cwProgressBar").style.width=percent+"%";
 {const old=document.getElementById("cwExamGate");if(old)old.remove();
  // After the last lesson: link the last unit exam, then (Python only) the final exam. Local flags only choose which link to show; the Worker decides access.
  let endLink=null;
  if(!examGate&&flat.length&&first===flat.length){
   const last=chapters.length;let lastPassed=false;
   lastPassed=unitExamPassed(last-1)
   if(!lastPassed)endLink={href:"/learning-studio/quiz.html?lang="+encodeURIComponent(language)+"&unit="+last,text:"اختبار الوحدة "+last+": انجح فيه (٥٠٪ أو أكثر) علشان تكمل المسار"};
   else if(language==="python"&&finalLinkOn)endLink={href:"/python-exam.html",text:"الامتحان الشامل لبايثون: بيفتح بعد ما تنجح في امتحانات الوحدات كلها"};
  }
  if(endLink){const a=document.createElement("a");a.id="cwExamGate";a.className="cw-exam-gate";a.href=endLink.href;a.textContent=endLink.text;a.style.cssText="display:block;margin:12px auto;max-width:520px;padding:12px 16px;border-radius:12px;background:#674ac1;color:#fff;text-align:center;font-weight:700;text-decoration:none";document.getElementById("cwProgressBar").closest("section,div")?.after(a);if(endLink.href==="/python-exam.html")nameMissingOnBanner(a)}
  if(examGate){const a=document.createElement("a");a.id="cwExamGate";a.className="cw-exam-gate";a.href="/learning-studio/quiz.html?lang="+encodeURIComponent(language)+"&unit="+examGate;a.textContent="اختبار الوحدة "+examGate+": انجح فيه (٥٠٪ أو أكثر) علشان تفتح الوحدة اللي بعدها";a.style.cssText="display:block;margin:12px auto;max-width:520px;padding:12px 16px;border-radius:12px;background:#674ac1;color:#fff;text-align:center;font-weight:700;text-decoration:none";document.getElementById("cwProgressBar").closest("section,div")?.after(a)}}
 const units=chapters.map((chapter,ci)=>{
  const lessons=chapter.lessons||[],unitDone=lessons.filter((lesson,li)=>isDone(lesson,ci,li,records,local)).length;
  const height=Math.max(285,205+(lessons.length-1)*145+85);
  const points=lessons.map((lesson,li)=>({x:nodeX(li),y:120+li*145}));
  const path=makeRoadPath(points),completedCount=unitDone;
  const progressPath=completedCount?makeRoadPath(points.slice(0,Math.min(completedCount,points.length))):"";
  const nodes=lessons.map((lesson,li)=>{
   const globalIndex=flat.findIndex(item=>item.ci===ci&&item.li===li),done=isDone(lesson,ci,li,records,local);
   const current=!done&&globalIndex===first&&!examGate,locked=!done&&!current;
   const icon=done?"ri-check-line":locked?"ri-lock-2-line":"ri-play-fill";
   const pt=pendingTest(),needsTest=current&&pt&&pt.lessonId===lesson.id&&pt.unit===ci+1&&pt.index===li;
   const title=lesson.title||("الدرس "+(li+1)),href=needsTest?"/learning-studio/lesson-test.html?lang="+encodeURIComponent(language)+"&lesson="+encodeURIComponent(lesson.id):li===examIndex(ci)?"/learning-studio/quiz.html?lang="+encodeURIComponent(language)+"&unit="+(ci+1):cfg.url(ci,li,lesson.id),{x,y}=points[li];
   return `<div data-ci="${ci}" data-li="${li}" class="cw-road-node ${current?"is-current":done?"is-done":"is-locked"}${needsTest?" needs-test":""}" data-lesson-index="${globalIndex}" style="left:${x}%;top:${y}px">${current?'<div class="cw-cody cw-cody--node">'+CODY+'</div>':""}<button class="cw-node ${done?"is-done":current?"is-current":""}" type="button" ${locked?'data-locked="1" aria-disabled="true" aria-label="'+escapeHTML(title)+'، مقفول"':'data-href="'+escapeHTML(href)+'" aria-label="'+escapeHTML(title)+'"'}><i class="${icon}"></i></button><span class="cw-node-label">${escapeHTML(title)}</span><span class="cw-node-sub">${done?"مكتمل":needsTest?"خلصت الدرس، فاضل الاختبار":current?"ابدأ هنا":"افتح بعد السابق"}</span></div>`;
  }).join("");
  const unitPercent=lessons.length?Math.round(unitDone/lessons.length*100):0;
  const projectId=UNIT_PROJECTS[language]?.[ci+1],projectLink=projectsOn&&unitPercent===100&&projectId?`<a class="cw-project-link" id="cwProject${ci+1}" href="/learning-studio/project.html?project=${projectId}" style="display:inline-block;margin-top:8px;padding:8px 14px;border-radius:10px;background:#674ac1;color:#fff;font-weight:700;text-decoration:none">مشروع الوحدة: ابنِ بنفسك</a>`:"";
  const exIdx=examIndex(ci),lessonsOnlyDone=lessons.every((lesson,li)=>(exIdx>0&&li===exIdx)||isDone(lesson,ci,li,records,local)),footState=(unitPercent===100&&unitExamPassed(ci))||(unitPercent===100&&language==="python"&&exIdx>0)?2:lessonsOnlyDone?1:0;
  const unitVideo=unitVideos[language+"-"+(ci+1)];
  const unitVideoChip=unitVideo?`<button type="button" class="cw-unit-video" data-video-key="${language}-${ci+1}" aria-label="شاهد فيديو الوحدة: ${escapeHTML(unitVideo.title||"")}"><span class="cw-unit-video-play" aria-hidden="true"><span class="cw-video-tri"></span></span><span class="cw-unit-video-label">فيديو الوحدة</span><span class="cw-unit-video-dur">مشاهدة فقط</span></button>`:"";
  return `<section class="cw-unit ${unitPercent===100?"is-complete":""}"><header class="cw-unit-head"><span class="cw-unit-number">${ci+1}</span><div class="cw-unit-title"><h3>${escapeHTML(chapter.title||("الوحدة "+(ci+1)))}</h3><p>${examIndex(ci)>0?examIndex(ci)+" دروس + امتحان الوحدة":lessons.length+" دروس"} · ${unitDone} مكتمل</p><div class="cw-unit-progress"><span style="width:${unitPercent}%"></span></div>${projectLink}${unitVideoChip}</div><span class="cw-unit-status">${unitPercent===100?"✓ مكتملة":unitDone+" من "+lessons.length}</span></header><div class="cw-road" style="height:${height}px"><svg class="cw-road-svg" viewBox="0 0 100 ${height}" preserveAspectRatio="none" aria-hidden="true"><path d="${path}"></path><path class="cw-road-glow" d="${progressPath}"></path></svg>${nodes}</div><div class="cw-unit-foot"><strong><i class="${footState===2?"ri-trophy-line":"ri-flag-2-line"}"></i> ${footState===2?"أنهيت الوحدة بنجاح!":footState===1?"باقي امتحان الوحدة":"محطة نهاية الوحدة"}</strong><span>${footState===2?"أحسنت! كل دروس الوحدة اكتملت. كودي فخور بيك.":footState===1?"الدروس خلصت. انجح في امتحان الوحدة (٥٠٪ أو أكتر) عشان تفتح الوحدة التالية.":"أكمل الدروس بالترتيب عشان تفتح الوحدة التالية."}</span></div></section>`;
 }).join("");
 map.innerHTML=units||'<div class="cw-empty">المنهج لسه مفيهوش دروس متاحة.</div>';
 map.querySelectorAll("[data-href]").forEach(button=>button.addEventListener("click",()=>{
  const mascot=document.querySelector(".cw-cody:not(.cw-cody--node)");mascot?.classList.add("cw-cody--launching");
  setTimeout(()=>location.href=button.dataset.href,360);
 }));
 // A locked station answers with a short note instead of staying silent.
 map.querySelectorAll("[data-locked]").forEach(button=>button.addEventListener("click",()=>{
  showMapToast("اتفتح بعد ما تخلص الدرس اللي قبله");
  setCody("thinking","المحطة دي لسه مقفولة. خلّص الدرس اللي قبلها وأنا أفتحهالك على طول.");
 }));
 const jump=document.getElementById("cwJumpCurrent");if(jump){jump.hidden=percent===100;jump.onclick=scrollToCurrent}
 map.querySelectorAll(".cw-road-node.is-done").forEach(node=>node.addEventListener("mouseenter",()=>setCody("happy","عاش! المحطة دي خلصتها بالفعل. كمل رحلتك!")));
 if(percent===100){
  setCody("happy","يا سلام! خلصت المسار كله. أنت وصلت للنهاية!");
  const finish=document.getElementById("cwFinish");
  if(finish){finish.hidden=false;finish.innerHTML=`<div class="cw-finish-card"><div class="cw-finish-confetti">✦ ✧ ★ ✦</div><div class="cw-finish-icon"><i class="ri-trophy-fill"></i></div><span class="cw-kicker">إنجاز يستحق الاحتفال</span><h2>أكملت مسار ${escapeHTML(cfg.name)}!</h2><p>وصلت لنهاية الرحلة. كل درس أنهيته كان خطوة في بناء مهاراتك.</p><div class="cw-finish-stats"><div><strong>${completed}</strong><span>درس مكتمل</span></div><div><strong>${chapters.length}</strong><span>وحدة مكتملة</span></div><div><strong>100%</strong><span>إنجاز المسار</span></div></div>${certOn?'<div id="cwCertBox" class="cw-cert-box" role="status"></div>':""}<button type="button" id="cwReviewPath"><i class="ri-refresh-line"></i> راجع دروس المسار</button></div>`;if(certOn)requestCertificate();document.getElementById("cwReviewPath")?.addEventListener("click",()=>{finish.hidden=true;scrollToCurrent()})}
 }else{
  const finish=document.getElementById("cwFinish");if(finish)finish.hidden=true;
  const currentUnit=flat[first]?.ci??0;
  setCody("wave",`أهلًا بعودتك! أنت خلصت ${completed} من ${total} محطة. كمل من الوحدة ${currentUnit+1}، وأنا معاك!`);
  const waiting=map.querySelector(".cw-road-node.needs-test");
  if(waiting)setCody("thinking","خلصت الدرس! فاضل اختبار قصير ونعدّي للدرس اللي بعده. دوس على المحطة المضيئة.");
  playCelebration();
 }
}
// Shown once, only after a lesson test pass recorded for this account in the last 10 minutes.
function playCelebration(){
 const c=celebration();if(!c||!map)return;
 try{localStorage.removeItem("cq_map_celebrate")}catch{}
 const doneNode=[...map.querySelectorAll(".cw-road-node.is-done")].find(n=>{return Number(n.dataset.ci)===c.unit-1&&Number(n.dataset.li)===c.index});
 if(!doneNode)return;
 const reduce=window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches;
 doneNode.classList.add("just-done");
 const next=map.querySelector(".cw-road-node.is-current");
 const burst=document.createElement("div");burst.className="cw-burst";burst.setAttribute("aria-hidden","true");
 for(let i=0;i<14;i++){const s=document.createElement("i");s.style.setProperty("--a",(i*360/14)+"deg");s.style.setProperty("--d",(46+(i%3)*14)+"px");burst.append(s)}
 doneNode.append(burst);
 let lockFx=null;
 if(next&&next!==doneNode){
  next.classList.add("cody-arrives");
  const btn=next.querySelector(".cw-node");
  if(!reduce&&btn){
   next.classList.add("unlocking");
   // The next station was locked a moment ago: a lock shakes, opens and fades, then Cody travels from the finished station to it.
   lockFx=document.createElement("span");lockFx.className="cw-lock-fx";lockFx.setAttribute("aria-hidden","true");lockFx.innerHTML='<i class="ri-lock-2-line"></i><i class="ri-lock-unlock-line"></i>';btn.append(lockFx);
   const cody=next.querySelector(".cw-cody--node");
   const from=doneNode.querySelector(".cw-node"),a=from.getBoundingClientRect(),b=btn.getBoundingClientRect();
   const dx=a.left-b.left,dy=a.top-b.top;
   if(cody&&cody.animate)cody.animate([{transform:`translate(${dx}px,${dy}px) translateX(50%) scale(.56)`,offset:0},{transform:`translate(${dx*.45}px,${dy*.45-46}px) translateX(50%) scale(.56)`,offset:.45},{transform:"translateX(50%) scale(.56)",offset:1}],{duration:1500,delay:1100,easing:"cubic-bezier(.4,0,.2,1)",fill:"both"});
  }
 }
 setCody("happy","عاش! الدرس اتحسب والقفل اتفتح. أنا جاي معاك للمحطة اللي بعدها!");
 setTimeout(()=>{burst.remove();lockFx?.remove();doneNode.classList.remove("just-done");next?.classList.remove("cody-arrives","unlocking")},reduce?300:3200);
 scrollToCurrent();
}
async function refreshProgress(){
 if(!cfg||!uid)return;
 try{
  let records=[];
  try{if(authMod)records=await authMod.getLessonProgress(language)}catch(error){console.warn(error)}
  if(accountProgressOn)try{
   const acct=await loadAccountProgress({uid});
   if(acct.ok){records=mergeRecords([acct.records,records]);serverPasses={uid,units:acct.examUnits[language]||new Set()};mirrorAccountLessons({uid,storage:localStorage,records:acct.records})}
   setAccountNote(acct.ok);
  }catch(error){console.warn("Account progress unavailable; using this device",error)}
  lastRecords=records;lastLocal=getLocalDone();render(curriculumChapters,lastRecords,lastLocal);
 }catch(error){console.error("Could not refresh course progress",error)}
 // A reward earned on another page (the lesson test) has to reach the header too.
 try{const wallet=await getWallet(uid);paintWallet(wallet,{xp:"cwXp",stars:"cwStars",wrap:"cwWallet"})}catch(error){console.warn("Wallet refresh skipped",error)}
}
// Says plainly when the account could not be read, so the map's number is never mistaken for the account's.
// How many stations this device's own list contributes, so a redraw is decided on the data
// the map would draw rather than on a counter only render() updates.
function paintedLocalStations(list){
 return (list||[]).filter(x=>x&&x.completed===true&&Number.isInteger(Number(x.chapter))&&Number.isInteger(Number(x.lesson))).length;
}
function setAccountNote(ok){
 const el=document.getElementById("cwAccountNote");if(!el)return;
 el.hidden=ok!==false;
 el.textContent=ok===false?"مقدرناش نقرأ تقدم حسابك دلوقتي، فالمعروض هنا من هذا الجهاز. جرّب تحديث الصفحة.":"";
}
// The Python final link shows only when server assessment is ON: with it OFF the exam page still uses its legacy chapter-record gate, which Studio progress does not satisfy.
let finalLinkOn=false,projectsOn=false,certOn=false;
// Server-verified certificate. OFF unless features.json has serverAssessment AND certificateIssue true. The server decides eligibility from its own
// records (all unit exams passed, plus the Python final exam for Python); the page only asks and shows what the server returns. Nothing is derived or stored on the device.
// The final-exam banner asks the server which unit exams are missing and, if any, names the first one and links straight to it.
async function nameMissingOnBanner(a){
 const owner=uid;if(!owner)return;
 try{
  const {auth}=await import('/js/firebase-config.js');const {postProgress}=await import('/learning-studio/progress-api.mjs');
  const out=await postProgress({enabled:true,getToken:async f=>auth.currentUser?.getIdToken(f===true)??null,fetchFn:(u,o)=>fetch(u,o),path:"/api/progress/get",payload:{}});
  if(!out||!out.ok||!out.data||out.data.success!==true||!out.data.exams||uid!==owner||!a.isConnected)return;
  const units=await fetch("/learning-studio/units-index.json").then(r=>r.json()).catch(()=>[]);
  const miss=units.filter(u=>u.language==="python"&&!(out.data.exams["python-"+u.unit]&&out.data.exams["python-"+u.unit].passed===true));
  if(!miss.length)return;const f=miss[0];
  a.href="/learning-studio/quiz.html?lang=python&unit="+f.unit;
  a.textContent="الامتحان الشامل لسه مقفول: ناقص "+(miss.length===1?"امتحان الوحدة "+f.unit+": "+f.title:miss.length+" امتحانات وحدات، أولهم الوحدة "+f.unit+": "+f.title);
 }catch{}
}

// Names the unit exams the account has not passed yet, from the server's own record. Only for tracks with Studio unit exams.
async function listMissingUnits(owner,lang,box){
 try{
  const {auth}=await import('/js/firebase-config.js');const {postProgress}=await import('/learning-studio/progress-api.mjs');
  const out=await postProgress({enabled:true,getToken:async f=>auth.currentUser?.getIdToken(f===true)??null,fetchFn:(u,o)=>fetch(u,o),path:"/api/progress/get",payload:{}});
  if(!out||!out.ok||!out.data||out.data.success!==true||!out.data.exams||auth.currentUser?.uid!==owner||uid!==owner)return;
  const units=await fetch("/learning-studio/units-index.json").then(r=>r.json()).catch(()=>[]);const b=box();if(!b)return;
  const miss=units.filter(u=>u.language===lang&&!(out.data.exams[lang+"-"+u.unit]&&out.data.exams[lang+"-"+u.unit].passed===true));
  if(!miss.length)return;b.querySelectorAll(".cw-cert-missing").forEach(x=>x.remove());const ul=document.createElement("ul");ul.className="cw-cert-missing";
  miss.forEach(u=>{const li=document.createElement("li"),a=document.createElement("a");a.href="/learning-studio/quiz.html?lang="+encodeURIComponent(lang)+"&unit="+u.unit;a.textContent="امتحان الوحدة "+u.unit+": "+u.title;li.append(a);ul.append(li)});b.append(ul);
 }catch{}
}
async function requestCertificate(){
 const box=()=>document.getElementById("cwCertBox"),owner=uid,lang=language;if(!owner||!box())return;
 const say=(text,href)=>{const b=box();if(!b||uid!==owner||language!==lang)return;b.textContent="";
  if(href){const a=document.createElement("a");a.className="cw-cert-btn";a.id="cwCertificate";a.href=href;a.textContent=text;b.append(a)}else{const p=document.createElement("p");p.className="cw-cert-note";p.textContent=text;b.append(p)}};
 say("بنتأكد من إتمام المسار على حسابك...");
 try{
  const {auth}=await import('/js/firebase-config.js');if(auth.currentUser?.uid!==owner)return;
  const token=await auth.currentUser.getIdToken();if(auth.currentUser?.uid!==owner)return;
  const {ENDPOINT}=await import('/learning-studio/progress-api.mjs');
  const res=await fetch(ENDPOINT+'/api/certificates/issue',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({language:lang}),cache:'no-store'});
  if(auth.currentUser?.uid!==owner||uid!==owner)return;
  if(res.status===409){let left=0,fin=false;try{const d=await res.clone().json();for(const x of d?.blockers||[]){if(x?.code==="unit_exams")left=Number(x.remaining)||0;if(x?.code==="final_exam")fin=true}}catch{}
   if(left){say("الشهادة بتتصدر بعد ما تنجح في اختبارات الوحدات كلها على حسابك. فاضل "+left+" اختبار وحدة.");listMissingUnits(owner,lang,box);return}
   say(left?"":fin?"الشهادة بتتصدر بعد ما تنجح في الاختبار النهائي على حسابك.":"الشهادة بتتصدر بعد ما تنجح في اختبارات الوحدات كلها على حسابك.");return}
  if(!res.ok){say("الشهادة مش متاحة دلوقتي. جرّب بعد شوية.");return}
  const d=await res.json(),rec=(d?.certificates||[]).find(c=>c?.track===lang&&/^[A-Za-z0-9_-]{8,64}$/.test(String(c.recordId||"")));
  if(!rec){say("الشهادة مش متاحة دلوقتي. جرّب بعد شوية.");return}
  if(d?.created===true){try{import('/js/usage-ping.js').then(m=>m.pingEvent('page','cert',lang)).catch(()=>{})}catch{}}
  say("اطبع شهادة إتمام المسار","/learning-studio/certificate.html?id="+encodeURIComponent(rec.recordId));
 }catch{say("الشهادة مش متاحة دلوقتي. جرّب بعد شوية.")}
}
async function init(){
 // Everything the map needs is asked for at once, so the page paints on the first answer
 // instead of waiting for six round trips one after another.
 const featuresPromise=fetch('/learning-studio/features.json',{cache:'no-store'}).then(r=>r.ok?r.json():null).catch(()=>null);
 const studioPromise=fetch("learning-studio/units-index.json",{cache:"no-store"}).then(r=>r.ok?r.json():null).catch(()=>null);
 const chaptersPromise=(async()=>{
  if(language==="python"){
   await Promise.all(Array.from({length:12},(_,index)=>import(`./chapters/ch${index+1}.js`)));
   return Array.from({length:12},(_,index)=>window.CHAPTERS?.[index+1]||{title:"الفصل "+(index+1),lessons:[]});
  }
  const response=await fetch(cfg.file,{cache:"no-store"});
  if(!response.ok)throw new Error(`تعذر تحميل المنهج (${response.status}): ${cfg.file}`);
  const curriculum=await response.json();
  return Array.isArray(curriculum.chapters)?curriculum.chapters:[];
 })().catch(error=>{console.warn("Curriculum unavailable",error);return null});
 const authPromise=(async()=>{authMod=await import("./auth.js");return authMod.requireUser()})().catch(error=>{console.warn("Account unavailable; showing the course map without cloud progress:",error);return null});
 const [ft,studio,chapters,videos]=await Promise.all([featuresPromise,studioPromise,chaptersPromise,unitVideosPromise]);
 finalLinkOn=ft?.serverAssessment===true;projectsOn=ft?.unitProjects===true;certOn=ft?.serverAssessment===true&&ft?.certificateIssue===true;
 accountProgressOn=ft?.workerLessonProgress===true||ft?.serverAssessment===true;
 unitVideos=videos||{};
 if(!cfg){map.innerHTML='<div class="cw-empty">المسار المطلوب غير موجود. ارجع واختار لغة من المسارات.</div>';return}
 try{
  // The curriculum comes first so a temporary authentication or Firestore issue
  // cannot prevent the learning map from being displayed.
  curriculumChapters=chapters||[];

  if(!curriculumChapters.length ||
     curriculumChapters.some(chapter=>!Array.isArray(chapter.lessons)||chapter.lessons.length===0)){
   throw new Error("ملفات المنهج غير مكتملة أو لا تحتوي على دروس.");
  }

  // Display titles follow the lesson that actually opens. Layout, ids and legacy progress identity stay untouched.
  studioUnits=Array.isArray(studio)?studio:[];
  try{
   curriculumChapters.forEach((chapter,ci)=>{
    const pack=studioUnits.find(x=>x.language===language&&x.unit===ci+1);if(!pack)return;
    const prefix=String(chapter.title||"").split(":")[0];chapter.title=prefix&&prefix!==chapter.title?prefix+": "+pack.title:pack.title;
    pack.lessons.forEach((entry,li)=>{if(chapter.lessons[li])chapter.lessons[li].title=entry.title;else chapter.lessons.push({id:entry.id,title:entry.title})});
   });
  }catch(error){console.warn("Studio titles unavailable; keeping map titles",error)}

  // The map is drawn from this device's own record first, so the stations are on screen
  // before the account answers. The account's record joins a moment later and redraws it
  // only if it brings something this device did not have.
  lastLocal=getLocalDone();
  render(curriculumChapters,lastRecords,lastLocal);
  // What the first paint actually shows. courseStats is only updated inside render(), so it
  // cannot be read as the "before" value: it still holds the previous paint's numbers.
  const paintedCompleted=courseStats.completed;
  const paintedStations=lastRecords.length+paintedLocalStations(lastLocal);
  // Only a slow answer ever shows the loading line: a fast one replaces the block before this fires.
  let pendingTimer=null;
  if(!accountAnswered&&hasSessionHint()){
   pendingTimer=setTimeout(()=>{
    if(accountAnswered)return;
    const meta=document.querySelector(".cw-progress-meta");
    const label=document.getElementById("cwProgressText");
    if(meta)meta.style.visibility="visible";
    if(label)label.textContent=PROGRESS_PENDING_TEXT;
   },300);
  }

  const user=await authPromise;
  accountAnswered=true;
  if(pendingTimer)clearTimeout(pendingTimer);
  uid=user?.uid||null;

  // The account's record comes first: it is what follows the learner to another device.
  // This device's cache and the older Firestore records are merged in. A failed account
  // read is said out loud instead of leaving a number that looks like zero.
  let accountOk=!uid||!accountProgressOn;
  if(uid){
   const [acct,cloudProgress]=await Promise.all([
    accountProgressOn?loadAccountProgress({uid,packs:studioUnits}).catch(error=>{console.warn("Account progress unavailable; using this device",error);return null}):Promise.resolve(null),
    (authMod?authMod.getLessonProgress(language):Promise.resolve(null)).catch(error=>{console.warn("Cloud progress unavailable; using local cache",error);return null})
   ]);
   if(acct&&acct.ok){
    accountOk=true;
    lastRecords=acct.records;
    serverPasses={uid,units:acct.examUnits[language]||new Set()};
    mirrorAccountLessons({uid,storage:localStorage,records:acct.records});
   }
   lastRecords=mergeRecords([lastRecords,cloudProgress].filter(Boolean));
   // This device's finished lessons go up to the account in the background; the map never waits
   // on it. It is a lesson-record write, so it follows the same flag as lesson recording.
   if(ft?.workerLessonProgress===true)migrateToAccount({uid,storage:localStorage,packs:studioUnits}).catch(error=>console.warn("Progress migration skipped",error));
  }
  lastLocal=getLocalDone();
  // Redraw when the account answered (it is the record, so its arrival is exactly when the
  // map may change) or when the merged records brought stations this paint did not have.
  const stations=lastRecords.length+paintedLocalStations(lastLocal);
  // The first paint runs before the account is known, and what the map shows depends on it:
  // the pending lesson test, the intro flag and the device's own exam passes are all per
  // account. So the map is painted again once the learner is known, and again if the merged
  // records brought stations the first paint did not have.
  if(uid||stations!==paintedStations||courseStats.completed!==paintedCompleted)render(curriculumChapters,lastRecords,lastLocal);
  // The answer is in: the header says the real number now, even when the figures did not change
  // and render() had no reason to run again.
  {const meta=document.querySelector(".cw-progress-meta");if(meta)meta.style.visibility="visible";
   const label=document.getElementById("cwProgressText");if(label)label.textContent=progressLabel(courseStats.percent)}
  setAccountNote(accountOk);
  if(!accountOk)loadServerPasses().then(ok=>{if(ok){lastLocal=getLocalDone();render(curriculumChapters,lastRecords,lastLocal)}});
  try{const wallet=await getWallet(uid);paintWallet(wallet,{xp:"cwXp",stars:"cwStars",wrap:"cwWallet"})}
  catch(error){console.warn("Wallet values unavailable; keeping the wallet hidden",error)}
  showWelcome();
 }catch(error){console.error("Course path initialization failed:",error);const reason=error?.message||"خطأ غير معروف";if(map)map.innerHTML='<div class="cw-empty"><strong>مقدرتش أحمل خريطة المسار.</strong><p>حدّث الصفحة أو ارجع للمسارات وحاول تاني.</p><small>'+escapeHTML(reason)+'</small></div>';setCody("thinking","واجهت مشكلة أثناء تجهيز الرحلة. جرّب تحديث الصفحة، ولو استمرت المشكلة ابعت رسالة الخطأ الظاهرة.")}
}
window.addEventListener("codequest:lesson-completed",refreshProgress);
document.addEventListener("visibilitychange",()=>{if(!document.hidden)refreshProgress()});
init();

/* Watch-only unit video player: opens over the map, never leaves the page and
   records nothing. */
const videoModal=(()=>{
  const el=document.createElement("div");
  el.className="cw-video-modal";
  el.hidden=true;
  el.innerHTML='<div class="cw-video-backdrop" data-cw-video-close></div>'
    +'<section class="cw-video-card" role="dialog" aria-modal="true" aria-labelledby="cwVideoTitle">'
    +'<header class="cw-video-head"><div><span class="cw-video-kicker">فيديو الوحدة</span>'
    +'<h3 id="cwVideoTitle"></h3><p class="cw-video-meta"></p></div>'
    +'<button type="button" class="cw-video-close" data-cw-video-close aria-label="إغلاق الفيديو"><span aria-hidden="true">✕</span></button>'
    +'</header><div class="cw-video-frame"><video controls playsinline preload="metadata"></video></div>'
    +'</section>';
  document.body.append(el);
  const video=el.querySelector("video"),title=el.querySelector("#cwVideoTitle"),meta=el.querySelector(".cw-video-meta"),closeBtn=el.querySelector(".cw-video-close");
  let lastFocus=null;
  const close=()=>{
    if(el.hidden)return;
    try{video.pause()}catch{}
    video.removeAttribute("src");
    video.load?.();
    el.hidden=true;
    document.body.style.overflow="";
    try{lastFocus?.focus()}catch{}
  };
  el.addEventListener("click",ev=>{if(ev.target.closest("[data-cw-video-close]"))close()});
  document.addEventListener("keydown",ev=>{if(ev.key==="Escape")close()});
  return {open(key){
    const entry=unitVideos[key];
    if(!entry)return;
    lastFocus=document.activeElement;
    title.textContent=entry.title||"فيديو الوحدة";
    meta.textContent="مشاهدة فقط، من غير تتبع تقدم";
    video.poster=entry.poster||"";
    video.src=entry.src;
    el.hidden=false;
    document.body.style.overflow="hidden";
    try{closeBtn.focus()}catch{}
  }};
})();
document.addEventListener("click",ev=>{
  const chip=ev.target.closest?.(".cw-unit-video");
  if(!chip)return;
  ev.preventDefault();
  videoModal.open(chip.dataset.videoKey);
});
