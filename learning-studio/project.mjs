// A unit project with less guidance than a lesson: goal + requirements, a hint ladder the learner opens on purpose,
// run-before-submit, and a grade against visible and hidden cases. Everything stays on this device for this account:
// no server record, no certificate or reward credit (the page says so).
import {gradeCode,learnerReason} from './quiz-core.mjs';
import {selectExecutor} from './execution.mjs';
import {setProse} from './prose.mjs';
import {postProgress} from './progress-api.mjs';
const du=n=>new URL(n,import.meta.url);
const q=new URLSearchParams(location.search),id=q.get('project')||'';
const $=i=>document.getElementById(i);
const prose=(tag,text,props={})=>{const e=document.createElement(tag);Object.assign(e,props);setProse(e,text);return e};
const el=(tag,props={},...kids)=>{const e=document.createElement(tag);Object.assign(e,props);kids.forEach(k=>e.append(k));return e};
const projects=await (await fetch(du('projects.json'))).json().catch(()=>[]);
const pj=projects.find(p=>p.id===id);
// Containment: the unit-project run path is OFF until an authorized signed-in production run is evidenced. OFF means no execution is attempted here.
const projectsOn=(await fetch(du('features.json'),{cache:'no-store'}).then(r=>r.json()).catch(()=>({}))).unitProjects===true;
const localHost=location.hostname==='localhost'||location.hostname==='127.0.0.1';
let uid=null;
if(localHost){uid=q.get('uid')||null}
else{try{const {requireUser}=await import('/js/auth.js');const u=await requireUser();if(!u?.uid)throw new Error('sign-in required');uid=u.uid}catch{location.replace('/login.html?'+new URLSearchParams({next:'learning-studio/project.html'+location.search}));await new Promise(()=>{})}}
const body=$('pjBody');
if(!pj){$('pjTitle').textContent='المشروع ده مش موجود.';body.append(el('p',{textContent:'ارجع للخريطة واختار مشروع من وحدة خلصتها.'}))}
else if(!projectsOn){$('mapLink').href='/course-path.html?lang='+encodeURIComponent(pj.language);$('pjTitle').textContent=pj.title;body.append(el('p',{id:'pjOff',textContent:'مشروع الوحدة لسه مش متاح دلوقتي. بنتأكد إنه بيشتغل صح على المنصة قبل ما نفتحه. مفيش حاجة اتأثرت من تقدمك، وتقدر تكمل دروسك من الخريطة.'}))}
else{
 $('mapLink').href='/course-path.html?lang='+encodeURIComponent(pj.language);
 $('pjTitle').textContent=pj.title;$('pjTitle').append(el('span',{className:'pj-level',textContent:pj.level}));
 const key=uid?'codequest_studio_project_'+uid+'_'+pj.id:null;
 let saved={};if(key){try{saved=JSON.parse(localStorage.getItem(key)||'{}')||{}}catch{saved={}}}
 // The project belongs to the account, not the device: when the account copy is newer it wins on open, and every
 // edit is pushed to the account. The device copy stays as the offline cache so a dropped connection never loses work.
 const getToken=async force=>{try{const {auth}=await import('/js/firebase-config.js');return (await auth.currentUser?.getIdToken(force===true))||null}catch{return null}};
 let accountCopy=false,syncNote='محفوظ على هذا الجهاز.';
 if(!localHost&&uid){try{const o=await postProgress({enabled:true,getToken,fetchFn:(u,i)=>fetch(u,i),path:'/api/progress/project',payload:{language:pj.language,projectId:pj.id}});
  if(o&&o.ok&&o.data&&o.data.success&&o.data.project){accountCopy=true;syncNote='محفوظ على حسابك.';const proj=o.data.project;
   if(Number(proj.updatedAt||0)>Number(saved.savedAt||0)){saved={...saved,code:proj.code,passed:proj.passed===true,passedCode:proj.passed?proj.code:undefined,savedAt:proj.updatedAt}}}}catch{}}
 const persist=()=>{saved.savedAt=Date.now();if(key){try{localStorage.setItem(key,JSON.stringify(saved))}catch{}}};
 let pushTimer=0,pushing=false;
 const pushAccount=async()=>{if(localHost||!uid||pushing)return;pushing=true;
  try{const o=await postProgress({enabled:true,getToken,fetchFn:(u,i)=>fetch(u,i),path:'/api/progress/project-save',payload:{language:pj.language,projectId:pj.id,code:typeof saved.code==='string'?saved.code:'',passed:saved.passed===true}});
   if(o&&o.ok&&o.data&&o.data.success){accountCopy=true;syncNote='محفوظ على حسابك.'}else{syncNote='محفوظ على هذا الجهاز لحد ما الاتصال يرجع.'}}
  catch{syncNote='محفوظ على هذا الجهاز لحد ما الاتصال يرجع.'}
  finally{pushing=false;drawStatus()}};
 const queueSave=()=>{if(localHost||!uid)return;clearTimeout(pushTimer);pushTimer=setTimeout(pushAccount,900)};
 body.append(prose('p',pj.goal),el('h2',{textContent:'المطلوب'}));
 const ul=el('ul',{className:'pj-reqs'});pj.requirements.forEach(r=>ul.append(prose('li',r)));body.append(ul);
 // Hint ladder: closed by default, one step at a time, count kept so the learner sees how much help was used.
 const hintBox=el('div',{className:'pj-hints'});hintBox.setAttribute('role','status');const hintBtn=el('button',{type:'button',className:'pj-hint-btn'});
 let used=Math.min(Number(saved.hints)||0,pj.hints.length);
 const drawHints=()=>{hintBox.replaceChildren();for(let i=0;i<used;i++)hintBox.append(prose('div','تلميح '+(i+1)+': '+pj.hints[i],{className:'pj-hint'}));
  hintBtn.textContent=used<pj.hints.length?(used===0?'محتاج تلميح؟ (جرّب الأول بنفسك)':'تلميح تاني ('+(used+1)+' من '+pj.hints.length+')'):'مفيش تلميحات تانية';hintBtn.disabled=used>=pj.hints.length};
 hintBtn.onclick=()=>{if(used<pj.hints.length){used++;saved.hints=used;persist();drawHints();hintBox.querySelector('.pj-hint:last-child')?.scrollIntoView({block:'nearest'})}};
 drawHints();body.append(hintBtn,hintBox);
 const ta=el('textarea',{className:'quiz-code',dir:'ltr',rows:12,value:typeof saved.code==='string'&&saved.code!==''?saved.code:pj.starter});ta.setAttribute('aria-label','كود المشروع');
 
 const status=el('p',{id:'pjStatus',className:'pj-note'});status.setAttribute('role','status');
 const drawStatus=()=>{const head=saved.passed&&saved.passedCode===ta.value?'الكود الحالي نجح في كل الحالات.':(saved.passed?'نجحت قبل كده بنسخة تانية من الكود. الكود الحالي لسه ما اتحققش: اضغط تحقق.':'');status.textContent=head?(head+' '+syncNote).trim():''};
 ta.addEventListener('input',()=>{saved.code=ta.value;persist();queueSave();if(res.childNodes.length){res.replaceChildren()}drawStatus()});
 body.append(el('h2',{textContent:'كودك'}),ta,status);
 const tryTa=el('textarea',{className:'quiz-stdin pj-try',dir:'ltr',rows:3,value:pj.trySetup});tryTa.setAttribute('aria-label',pj.tryLabel);
 body.append(prose('p',pj.tryLabel,{className:'pj-note'}),tryTa);
 const out=el('pre',{className:'quiz-out',dir:'ltr'}),res=el('div',{id:'pjResult'});res.setAttribute('role','status');res.setAttribute('aria-live','polite');
 const tryBtn=el('button',{type:'button',textContent:'جرّب (مش بيتحسب)'}),checkBtn=el('button',{type:'button',className:'primary',textContent:'تحقق من الحل'});
 let busy=false;
 // Account guard (hosted only): if the signed-in account changed in another tab since this page loaded, never run or save under the old one.
 const sameAccount=async()=>{if(localHost)return true;try{const {auth}=await import('/js/firebase-config.js');return !auth.currentUser||auth.currentUser.uid===uid}catch{return true}};
 const accountChanged=()=>{res.replaceChildren(el('p',{className:'bubble reply retry',textContent:'الحساب اتغيّر في تبويب تاني. حدّث الصفحة علشان تكمل بحسابك.'}))};
 tryBtn.onclick=async()=>{if(busy)return;if(!(await sameAccount())){accountChanged();return}busy=true;out.textContent='بيشتغل...';try{const ex=await selectExecutor(pj.language);
   const code=pj.tryMode==='prelude'?tryTa.value+'\n'+ta.value:ta.value+'\n'+tryTa.value;const r=await ex(code,'');out.textContent=r.ok?(r.stdout||'(مفيش ناتج: استخدم print)'):(r.message||r.stdout||'حصل خطأ')}catch(e){out.textContent=learnerReason(e,'تعذر التشغيل دلوقتي.')}busy=false};
 checkBtn.onclick=async()=>{if(busy)return;if(!(await sameAccount())){accountChanged();return}busy=true;checkBtn.disabled=true;res.replaceChildren(el('p',{textContent:'بنصحح...'}));
  let g;try{g=await gradeCode({tests:pj.tests},ta.value,await selectExecutor(pj.language))}catch{g={passed:false,results:[],ran:false}}
  busy=false;checkBtn.disabled=false;res.replaceChildren();
  if(!g.results.length||g.results.every(r=>!r.ran||r.student)){res.append(el('p',{className:'bubble reply retry',textContent:'الكود ما اشتغلش أو خدمة التشغيل مش متاحة، فالتحقق ما اتحسبش. '+(g.results[0]?.message||'صلّح الخطأ وجرّب تاني.')}));return}
  const list=el('ul',{className:'pj-tests'});let hiddenFail=0,hiddenTotal=0;
  pj.tests.forEach((t,i)=>{const r=g.results[i];if(!t.visible){hiddenTotal++;if(!r.ok)hiddenFail++;return}
   const li=el('li',{className:r.ok?'ok':'bad'});li.append(el('strong',{textContent:(r.ok?'نجحت الحالة ':'فشلت الحالة ')+(i+1)}));
   if(!r.ok){li.append(el('pre',{textContent:'المتوقع:\n'+t.expected+'\nالناتج:\n'+(r.ran&&!r.student?r.stdout:(r.message||'خطأ في التشغيل'))}))}list.append(li)});
  res.append(list);
  const note=hiddenTotal?(hiddenFail===0?'كل الحالات المخفية ('+hiddenTotal+') نجحت كمان.':'في '+hiddenFail+' من '+hiddenTotal+' حالات مخفية فشلت. فكّر في الحالات الحدّية: قيمة على الحد، قائمة فاضية، تكرار.'):'';
  if(g.passed){res.append(el('p',{className:'bubble reply fit',textContent:'مشروعك نجح في كل الحالات. '+note}));saved.passed=true;saved.passedCode=ta.value;saved.passedAt=Date.now();saved.hintsAtPass=used;persist();queueSave();drawStatus();
   res.append(el('h3',{textContent:'جرّب تطوّر مشروعك'}),prose('p',pj.extension),el('a',{className:'primary',href:'/playground.html',textContent:'افتح مختبر الأكواد'}))}
  else res.append(el('p',{className:'bubble reply retry',textContent:'لسه في حالات فاشلة. '+note}));
  res.append(el('p',{className:'pj-note',textContent:(accountCopy||localHost?'ده تدريب: مشروعك محفوظ على حسابك، ':'ده تدريب: النتيجة محفوظة على هذا الجهاز لحسابك بس، ')+'ومش بتتحسب في الشهادة أو المكافآت، والحالات المخفية دي فحص تدريبي مش امتحان رسمي.'}))};
 body.append(el('div',{className:'pj-actions'},tryBtn,checkBtn),out,res);
 drawStatus();
}
