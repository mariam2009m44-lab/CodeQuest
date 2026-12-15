import { auth, functions, authPersistenceReady } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-auth.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-functions.js";
import { renderUsage } from "./admin-usage.js";
import { renderOverview } from "./admin-overview.js";
import { renderLearnerList, renderLearnerRecord, filterLearners } from "./admin-learners.js";
import { weekCompare } from "./admin-charts.js";
// Never print a raw English service error in the admin panel: keep the page's own Arabic sentence instead.
function errText(error, fallback) { const m = String(error?.message || "").trim(); return /[\u0600-\u06FF]/.test(m) ? m : fallback; }
let workerMode=false,currentUser=null,auditNames={};
const state=document.getElementById("adminState");
const content=document.getElementById("adminContent");
const stats=document.getElementById("adminStats");
const pending=document.getElementById("pendingInstructors");
const classes=document.getElementById("adminClasses");
// Tabs: one section at a time. The hash keeps a section linkable and the bar scrolls on a phone.
const TAB_KEYS=[...document.querySelectorAll(".cq-admin-tab")].map(b=>b.dataset.tab);
function showTab(key,{push=true}={}){
  if(!TAB_KEYS.includes(key))key=TAB_KEYS[0];
  document.querySelectorAll(".cq-admin-tab").forEach(b=>{const on=b.dataset.tab===key;b.classList.toggle("is-active",on);b.setAttribute("aria-selected",on?"true":"false")});
  document.querySelectorAll(".admin-tab-panel").forEach(panel=>{panel.hidden=panel.dataset.panel!==key});
  const statsBox=document.getElementById("adminStats");if(statsBox)statsBox.hidden=key!=="usage";
  const ovBox=document.getElementById("adminOverview");if(ovBox)ovBox.hidden=key!=="usage";
  if(push&&location.hash!=="#sec-"+key)history.replaceState(null,"","#sec-"+key);
}
document.querySelectorAll(".cq-admin-tab").forEach(b=>b.addEventListener("click",()=>{showTab(b.dataset.tab);if(b.dataset.tab==="users"&&typeof ensureUsers==="function")ensureUsers();}));
showTab((location.hash||"").replace("#sec-","")||"usage",{push:false});
window.addEventListener("hashchange",()=>showTab((location.hash||"").replace("#sec-",""),{push:false}));

// Every account that exists, newest activity first, and one page per learner with all of their record.
const userList=document.getElementById("adminUsers"), userDetail=document.getElementById("adminUserDetail"), userSearch=document.getElementById("userSearch"), userCount=document.getElementById("userCount");
let learnersData=[];
let learnerFilter="all",learnerSort="activity",learnerKeptDays=90;
// Lesson and unit names for the panel come from the site's own curriculum index, fetched once.
let lessonTitles=null;
async function loadLessonTitles(){
  if(lessonTitles)return lessonTitles;
  try{const r=await fetch("js/lesson-titles.json");if(r.ok)lessonTitles=await r.json();}catch{/* names fall back to the unit, never to a raw id */}
  return lessonTitles;
}
function shownLearners(){return filterLearners(learnersData,{filter:learnerFilter,term:userSearch?userSearch.value:""});}
function updateUserCount(){
  if(!userCount)return;
  const shown=shownLearners().length;
  userCount.textContent=shown+" حساب معروض من "+learnersData.length+" · الأحداث محفوظة "+learnerKeptDays+" يومًا";
  userCount.style.overflowWrap="anywhere";userCount.style.whiteSpace="normal";
}
// Each chip carries its own count, so the bucket she picks and the number she reads always match.
function chipCounts(){
  const now=Date.now();
  return {
    all:learnersData.length,
    active:filterLearners(learnersData,{filter:"active",now}).length,
    quiet:filterLearners(learnersData,{filter:"quiet",now}).length,
    none:filterLearners(learnersData,{filter:"none",now}).length
  };
}
function drawChipCounts(){
  const chips=document.getElementById("userChips");
  if(!chips)return;
  const counts=chipCounts();
  for(const chip of chips.querySelectorAll(".ln-chip")){
    const key=chip.dataset.filter||"all";
    const base=chip.dataset.label||chip.textContent.replace(/\s*\(\d+\)$/,"").trim();
    chip.dataset.label=base;
    chip.textContent=base+" ("+(counts[key]||0)+")";
  }
}
function drawLearners(){
  if(!userList)return;
  renderLearnerList(userList,learnersData,{onOpen:(uid,button)=>openUser(uid,button),filter:learnerFilter,sort:learnerSort,term:userSearch?userSearch.value:""});
  drawChipCounts();
  updateUserCount();
}
// A filter, a sort or a new search closes the open record, so the list she filtered is what she sees.
function closeRecord(){if(userDetail)userDetail.hidden=true;}
function csvCell(value){
  const t=String(value===undefined||value===null?"":value);
  return /[",\n]/.test(t)?'"'+t.replace(/"/g,'""')+'"':t;
}
function isoMinute(ms){
  const n=Number(ms);
  if(!n)return "";
  const d=new Date(n);
  return Number.isNaN(d.getTime())?"":d.toISOString().slice(0,16).replace("T"," ");
}
// The same rows she is looking at, as a file she can open in Excel or send on.
function exportLearners(){
  const rows=shownLearners();
  if(!rows.length)return;
  const head=["الاسم","البريد","تاريخ الانضمام","آخر نشاط","آخر دخول","دروس مكتملة","وحدات ناجحة","المستوى","النقاط","الجواهر","عدد الأحداث"];
  const lines=[head.join(",")];
  for(const u of rows)lines.push([u.displayName||"",u.email||"",isoMinute(u.joinedAt),isoMinute(u.lastAt),isoMinute(u.lastSigninAt),Number(u.lessonsDone)||0,Number(u.examsPassed)||0,u.wallet?Number(u.wallet.level)||1:"",u.wallet?Number(u.wallet.xp)||0:"",u.wallet?Number(u.wallet.stars)||0:"",Number(u.events)||0].map(csvCell).join(","));
  const blob=new Blob(["\uFEFF"+lines.join("\r\n")],{type:"text/csv;charset=utf-8"});
  const url=URL.createObjectURL(blob);
  const a=document.createElement("a");
  a.href=url;a.download="codequest-learners-"+new Date().toISOString().slice(0,10)+".csv";
  document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),3000);
}
async function loadUsers(){
  if(!userList)return;
  userList.replaceChildren(node("p","admin-empty","جارٍ التحميل…"));
  try{
    const r=await academyWorker(currentUser,"admin/users",{});
    if(!r.ok||!r.data||!r.data.success){userList.replaceChildren(node("p","admin-empty","تعذّر تحميل قائمة المستخدمين الآن."));return;}
    learnersData=Array.isArray(r.data.items)?r.data.items:[];
    learnerKeptDays=Number(r.data.keptDays)||90;
    void loadLessonTitles();
    drawLearners();
    // The accounts past the first page get their summary in small batches, so every row fills in
    // without one request per learner.
    void fillLearnerSummaries();
  }catch{userList.replaceChildren(node("p","admin-empty","تعذّر تحميل قائمة المستخدمين الآن."));}
}
async function fillLearnerSummaries(){
  const waiting=learnersData.filter(u=>u&&!u.summary&&u.uid).map(u=>u.uid);
  for(let i=0;i<waiting.length;i+=20){
    const chunk=waiting.slice(i,i+20);
    try{
      const r=await academyWorker(currentUser,"admin/usersum",{uids:chunk});
      if(!r.ok||!r.data||!r.data.success)continue;
      const got=r.data.items||{};
      for(const u of learnersData){const s=got[u.uid];if(!s)continue;Object.assign(u,s);u.summary=true;}
      drawLearners();
    }catch{/* the rows keep saying «بياناته بتتجيب…» rather than showing a false zero */}
  }
}
async function openUser(uid,button){
  if(button)button.disabled=true;
  try{
    const r=await academyWorker(currentUser,"admin/user",{uid,limit:200});
    const titles=await loadLessonTitles();
    if(r.ok&&r.data&&r.data.success)renderLearnerRecord(userDetail,r.data,{titles,onBack:closeRecord});
    else if(userDetail){userDetail.hidden=false;userDetail.replaceChildren(node("p","admin-empty","تعذّر تحميل تفاصيل هذا المستخدم."));}
  }catch{if(userDetail){userDetail.hidden=false;userDetail.replaceChildren(node("p","admin-empty","تعذّر تحميل تفاصيل هذا المستخدم."));}}
  finally{if(button)button.disabled=false;}
}
let usersLoaded=false;
function ensureUsers(){if(usersLoaded)return;usersLoaded=true;loadUsers();}
let searchTimer=null;
if(userSearch)userSearch.addEventListener("input",()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{closeRecord();drawLearners()},150)});
const userChips=document.getElementById("userChips");
if(userChips)userChips.addEventListener("click",event=>{
  const button=event.target.closest(".ln-chip");
  if(!button)return;
  learnerFilter=button.dataset.filter||"all";
  for(const chip of userChips.querySelectorAll(".ln-chip"))chip.classList.toggle("is-on",chip===button);
  closeRecord();
  drawLearners();
});
const userSort=document.getElementById("userSort");
if(userSort)userSort.addEventListener("change",()=>{learnerSort=userSort.value||"activity";closeRecord();drawLearners()});
const exportUsers=document.getElementById("exportUsers");
if(exportUsers)exportUsers.addEventListener("click",exportLearners);
const refreshUsers=document.getElementById("refreshUsers");
if(refreshUsers)refreshUsers.addEventListener("click",()=>{usersLoaded=true;loadUsers();});

// Learner activity timeline: one account at a time, one day at a time, newest first.
const actStudent=document.getElementById("actStudent");
const actSearch=document.getElementById("actSearch");
const adminActivity=document.getElementById("adminActivity");
const actCount=document.getElementById("actCount");
const ACT_LABELS={signin:"تسجيل دخول",signout:"تسجيل خروج",page:"فتح صفحة",lesson_start:"بداية درس",lesson_done:"إنهاء درس",game:"لعبة",project:"مشروع",quiz:"كويز",exam:"اختبار",certificate:"شهادة"};
function fillAuditAccounts(){
 const sel=sectionFilters.auditLogs?.account;if(!sel)return;
 const keep=sel.value;const first=sel.options[0];
 sel.replaceChildren(first);
 for(const item of studentItems){const opt=node("option","",item.displayName||"حساب");opt.value=item.uid||"";sel.append(opt);}
 if(keep)sel.value=keep;
}
function fillActStudents(){
  if(!actStudent)return;
  const keep=actStudent.value;
  actStudent.replaceChildren();
  const first=node("option","","اختر حسابًا");first.value="";actStudent.append(first);
  for(const item of studentItems){const opt=node("option","",item.displayName||"حساب");opt.value=item.uid||"";actStudent.append(opt);}
  if(keep)actStudent.value=keep;
  // Opening the tab with nothing chosen used to leave the panel blank; say what to do instead.
  if(adminActivity&&!adminActivity.children.length)adminActivity.replaceChildren(node("p","admin-empty","اختر حسابًا من القائمة لعرض نشاطه."));
}
async function loadActivity(){
  if(!adminActivity)return;
  const uid=actStudent?actStudent.value:"";
  if(!uid){adminActivity.replaceChildren(node("p","admin-empty","اختر حسابًا لعرض نشاطه."));if(actCount)actCount.textContent="";return;}
  adminActivity.replaceChildren(node("p","admin-empty","جارٍ تحميل النشاط…"));
  try{
    const res=await academyWorker(currentUser,"admin/activity",{uid,day:"",limit:200});
    if(!res.ok){adminActivity.replaceChildren(node("p","admin-empty","تعذر تحميل سجل النشاط الآن."));return;}
    const items=(res.data.items||[]).slice().sort((a,b)=>b.t-a.t);
    const term=(actSearch?actSearch.value:"").trim();
    const shown=items.filter(it=>!term||(ACT_LABELS[it.kind]||it.kind).includes(term)||String(it.page||"").includes(term));
    if(actCount)actCount.textContent=items.length?("المعروض: "+shown.length+" من "+items.length+" حدث"):"";
    if(!shown.length){adminActivity.replaceChildren(node("p","admin-empty","مفيش أحداث مسجلة في اليوم ده."));return;}
    const list=node("ul","admin-list");
    for(const it of shown){
      const when=new Date(it.t);
      const time=Number.isNaN(when.getTime())?"":when.toLocaleTimeString("ar-EG",{hour:"2-digit",minute:"2-digit"});
      list.append(node("li","",time+" — "+(ACT_LABELS[it.kind]||it.kind)+(it.page?" ("+it.page+")":"")));
    }
    adminActivity.replaceChildren(list);
  }catch{adminActivity.replaceChildren(node("p","admin-empty","تعذر تحميل سجل النشاط الآن."));}
}
if(actStudent)actStudent.addEventListener("change",loadActivity);
let actTimer=null;
if(actSearch)actSearch.addEventListener("input",()=>{clearTimeout(actTimer);actTimer=setTimeout(loadActivity,250)});


const students=document.getElementById("adminStudents");
const studentSearch=document.getElementById("studentSearch");
const studentCount=document.getElementById("studentCount");
let studentItems=[];
const instructors=document.getElementById("adminInstructors");
const groups=document.getElementById("adminGroups");
const posts=document.getElementById("adminPosts");
const audit=document.getElementById("adminAudit");
const refresh=document.getElementById("refreshAdmin");
const getOverview=httpsCallable(functions,"getAcademyAdminOverview");
const listAdminCallable=httpsCallable(functions,"listAcademyAdminRecords");
async function listAdminRecords(args){if(!workerMode)return listAdminCallable(args);const r=await academyWorker(currentUser,"admin/applications",{status:args.type==="pendingInstructors"?"pending":"",cursor:args.cursorId,limit:args.pageSize});if(!r.ok)throw new Error("تعذر تحميل بقية الطلبات.");const list=r.data.applications||[];return {data:{records:list,nextCursorId:list.length?list[list.length-1].cursorId:null,hasMore:r.data.hasMore===true}};}
const review=httpsCallable(functions,"reviewInstructorApplication");
const moderate=httpsCallable(functions,"moderateAcademyContent");
const manageClass=httpsCallable(functions,"manageAcademyLiveClass");
const reviewGuardian=httpsCallable(functions,"reviewStudentGuardianConsent");

import { academyWorker } from "./academy-api.js";

async function workerReview(args){const r=await academyWorker(currentUser,"admin/review",{uid:args.instructorUid,decision:args.decision==="approve"?"approved":"rejected"});if(!r.ok)throw new Error(({email_not_verified:"البريد غير موثّق، لا يمكن الاعتماد بعد.",not_pending:"تمت مراجعة هذا الطلب من قبل.",no_self_review:"لا يمكن مراجعة طلبك الشخصي."})[r.data.message]||r.data.message||"تعذرت مراجعة الطلب.");return r;}
const pageState={};
const pageTargets={
 students:{element:students,type:"students",render:renderStudents,initialSize:100},
 instructors:{element:instructors,type:"instructors",render:renderInstructors,initialSize:100},
 pendingInstructors:{element:pending,type:"pendingInstructors",render:renderPending,initialSize:50},
 classes:{element:classes,type:"classes",render:renderClasses,initialSize:50},
 groups:{element:groups,type:"groups",render:renderGroups,initialSize:50},
 posts:{element:posts,type:"posts",render:renderPosts,initialSize:50},
 auditLogs:{element:audit,type:"auditLogs",render:renderAudit,initialSize:50}
};
// Every directory section gets the same two controls: a search box and a date. Both work on what the
// section already loaded, so narrowing a list never costs another request.
const sectionFilters={},sectionSource={},sectionRenderers={};
function mountSectionFilter(key,anchor,{label="ابحث",placeholder="اكتب كلمة للبحث",search=true,count=true,into=null,account=false}={}){
 if(!anchor||sectionFilters[key])return;
 const parts=[];
 let input=null,counter=null,who=null;
 if(account){const whoLab=node("label","admin-search-label","الحساب");whoLab.htmlFor="sa-"+key;
  who=node("select","admin-search");who.id="sa-"+key;const all=node("option","","كل الحسابات");all.value="";who.append(all);
  parts.push(whoLab,who);}
 if(search){const lab=node("label","admin-search-label",label);lab.htmlFor="sf-"+key;
  input=node("input","admin-search");input.id="sf-"+key;input.type="search";input.autocomplete="off";input.placeholder=placeholder;
  parts.push(lab,input);}
 if(count){counter=node("p","admin-count");counter.setAttribute("role","status");parts.push(counter);}
 // A section that already has a tools row gets these controls added to it instead of a second row.
 if(into){const existing=into.querySelector(".admin-count");
  for(const el of parts){if(existing)existing.insertAdjacentElement("beforebegin",el);else into.append(el);}}
 else{const box=node("div","admin-student-tools");box.append(...parts);anchor.insertAdjacentElement("beforebegin",box);}
 sectionFilters[key]={input,count:counter,account:who};
 const rerender=()=>{const st=pageState[key];
  if(st&&pageTargets[key])pageTargets[key].render(st.items);
  else if(sectionRenderers[key])sectionRenderers[key](sectionSource[key]||[]);};
 let timer=null;
 if(input)input.addEventListener("input",()=>{clearTimeout(timer);timer=setTimeout(rerender,200)});
 if(who)who.addEventListener("change",rerender);
}
function applySectionFilter(key,items,textOf,dateOf,match){
 const list=Array.isArray(items)?items:[];const f=sectionFilters[key];
 const term=(f?.input?.value||"").trim().toLowerCase();
 const shown=list.filter(item=>{
  if(match&&!match(item))return false;
  if(term&&!(String(textOf(item)||"").toLowerCase().includes(term)))return false;
  return true;
 });
 const narrowed=!!(term||(f?.account&&f.account.value));
 if(f?.count)f.count.textContent=list.length?((narrowed)?("المعروض: "+shown.length+" من "+list.length+" سجل"):("الإجمالي: "+list.length+" سجل")):"";
 return shown;
}
function setupPagers(){
 for(const [key,config] of Object.entries(pageTargets)){
  if(config.button)continue;
  const button=node("button","admin-load-more","تحميل المزيد");
  button.type="button";button.hidden=true;
  button.addEventListener("click",()=>loadNextPage(key));
  config.element.insertAdjacentElement("afterend",button);
  config.button=button;
 }
}
async function loadNextPage(key){
 const config=pageTargets[key],current=pageState[key];
 if(!current?.cursorId||!config)return;
 config.button.disabled=true;config.button.textContent="جارٍ تحميل المزيد…";
 try{
  const response=await listAdminRecords({type:config.type,cursorId:current.cursorId,pageSize:25});
  const result=response.data||{};
  const combined=[...current.items,...(result.records||[])];
  pageState[key]={items:combined,cursorId:result.nextCursorId||null,hasMore:result.hasMore===true};
  config.render(combined);
  config.button.hidden=!pageState[key].hasMore;
  config.button.textContent=pageState[key].hasMore?"تحميل المزيد":"تم عرض كل النتائج";
  message("تم تحميل "+(result.records||[]).length+" سجل إضافي.");
 }catch(error){
  message(errText(error,"تعذر تحميل بقية السجلات."),true);
  config.button.textContent="إعادة المحاولة";
 }finally{config.button.disabled=false;}
}
function initializePage(key,items){
 const config=pageTargets[key],list=Array.isArray(items)?items:[];
 const last=list[list.length-1];
 const hasMore=list.length>=config.initialSize;
 pageState[key]={items:list,cursorId:last?.cursorId||null,hasMore};
 config.render(list);
 config.button.hidden=!hasMore||!last?.cursorId;
 config.button.textContent="تحميل المزيد";
}

let allowed=false;
function node(tag,className,text){const el=document.createElement(tag);if(className)el.className=className;if(text!==undefined)el.textContent=text;return el;}
function message(text,error=false){state.textContent=text;state.style.color=error?"#dc626e":"#25ad84";}
// Owner-only permanent delete for one record. Confirms first, removes the row on success, and the Worker writes the deletion to the audit trail.
function purgeButton(target,name){const button=node("button","admin-action","حذف نهائي");button.type="button";button.addEventListener("click",async()=>{if(!window.confirm("حذف نهائي لسجل «"+(name||target)+"»؟ العملية مش بترجع."))return;button.disabled=true;const r=await academyWorker(currentUser,"admin/purge",{target});if(r.ok){button.closest("article")?.remove();message("تم حذف السجل نهائيًا، والعملية مسجلة في سجل العمليات.");loadHubExtras();}else{button.disabled=false;message("تعذّر حذف السجل.",true);}});return button;}
function makeAction(label,decision,uid){const button=node("button","admin-action",label);button.type="button";button.addEventListener("click",async()=>{button.disabled=true;try{await (workerMode?workerReview:review)({instructorUid:uid,decision});await load();}catch(error){message(errText(error,"تعذرت مراجعة الطلب."),true);button.disabled=false;}});return button;}
function renderStats(data){stats.replaceChildren();const items=[["إجمالي الطلاب",data.students],["موافقات ولي الأمر قيد المراجعة",data.pendingGuardianReviews||0],["المدربون المعتمدون",data.approvedInstructors],["طلبات المدربين",data.pendingInstructors],["الفصول",data.classes],["المجموعات",data.groups],["المنشورات",data.posts]];for(const [label,value] of items){const card=node("article","admin-stat");card.append(node("strong","",String(value)),node("span","",label));stats.append(card);}}
function renderPending(items){items=applySectionFilter("pendingInstructors",items,item=>[item.fullName,item.email,(item.specialties||[]).join(" ")].join(" "),item=>item.submittedAt);pending.replaceChildren();if(!items.length){pending.append(node("p","admin-empty","لا توجد طلبات مدربين جديدة حاليًا."));return;}for(const item of items){const card=node("article","admin-application");const head=node("div","admin-application-head");head.append(node("h3","",item.fullName),node("span","admin-status","قيد المراجعة"));const details=node("div","admin-details");details.append(node("p","", "البريد: "+item.email),node("p","",item.emailVerified?"البريد موثّق":"البريد غير موثّق — لا يمكن اعتماد الحساب بعد"),node("p","", "التخصصات: "+(item.specialties||[]).join("، ")),node("p","", "الخبرة: "+(item.experience||"غير محددة")),node("p","",item.bio));if(item.availability)details.append(node("p","","المواعيد: "+item.availability));
for(const [label,value] of [["المؤهلات",item.qualifications],["الخبرة التعليمية",item.teachingExperience],["أساليب التدريس",(item.teachingStyles||[]).join("، ")],["الفئات العمرية",(item.ageGroups||[]).join("، ")],["المستويات",(item.teachingLevels||[]).join("، ")]])if(value)details.append(node("p","",label+": "+value));
for(const [label,value] of [["Portfolio",item.portfolioUrl],["LinkedIn",item.linkedinUrl],["الفيديو التعريفي",item.introVideoUrl],["عينة الدرس",item.teachingDemoUrl],...((item.sampleWorkLinks||[]).map((url,index)=>["عينة عمل "+(index+1),url]))])if(value){const a=node("a","admin-link","فتح "+label);a.href=value;a.target="_blank";a.rel="noopener noreferrer";details.append(a);}const actions=node("div","admin-actions");const approveButton=makeAction("اعتماد المدرب","approve",item.uid);approveButton.disabled=!item.emailVerified;approveButton.title=item.emailVerified?"":"يجب توثيق البريد قبل الاعتماد";actions.append(approveButton,makeAction("رفض الطلب","reject",item.uid),purgeButton(item.uid,item.fullName));card.append(head,details,actions);pending.append(card);}}
function dateLabel(value){return value?new Intl.DateTimeFormat("ar-EG",{dateStyle:"medium",timeStyle:"short"}).format(new Date(value)):"غير مسجل";}
// The learner directory shows every field the server already sends, including when the profile was created and last
// updated, plus a count and a local search, so the owner can actually find a learner instead of scrolling.
function studentMatches(item,term){if(!term)return true;const q=term.trim().toLowerCase();if(!q)return true;return [item.displayName,item.email,item.grade,item.ageBand].some(v=>String(v||"").toLowerCase().includes(q))}
function renderStudents(items){
 studentItems=Array.isArray(items)?items:[];fillActStudents();fillAuditAccounts();
 const term=studentSearch?studentSearch.value:"";
 const shown=applySectionFilter("students",studentItems.filter(item=>studentMatches(item,term)),item=>"",item=>item.createdAt);
 students.replaceChildren();
 if(studentCount)studentCount.textContent=studentItems.length?("المعروض: "+shown.length+" من "+studentItems.length+" ملف طالب"):"لا توجد ملفات طلاب بعد.";
 if(!shown.length){students.append(node("p","admin-empty",studentItems.length?"مفيش طالب مطابق للبحث.":"لا توجد ملفات طلاب حتى الآن."));return;}
 for(const item of shown){
  const card=node("article","admin-application");
  const head=node("div","admin-application-head");
  head.append(node("h3","",item.displayName),node("span","admin-status",item.ageBand||"الفئة العمرية غير محددة"));
  const details=node("div","admin-details");
  const verified=item.guardianConsentVerified===true||item.guardianVerified===true;const consentLabel=item.ageBand==="18+"?"غير مطلوبة (18+)":verified?"تم التحقق إداريًا":item.guardianConsent?"إقرار ذاتي — بانتظار تحقق الإدارة":"لم يُسجل إقرار";
  details.append(node("p","","تاريخ التسجيل: "+dateLabel(item.createdAt)),node("p","","آخر تحديث للملف: "+dateLabel(item.updatedAt)),node("p","","الحالة: "+({active:"نشط",paused:"موقوف مؤقتًا",banned:"محظور",pending_guardian:"بانتظار موافقة ولي الأمر"}[item.status]||item.status||"غير محددة")),node("p","","البريد الإلكتروني: "+(item.email||"غير متاح")),node("p","","المرحلة الدراسية: "+(item.grade||"غير محددة")),node("p","","المستوى: "+({beginner:"مبتدئ",basic:"أساسي",intermediate:"متوسط"}[item.skillLevel]||"غير محدد")),node("p","","الاهتمامات: "+(item.interests||[]).join("، ")),node("p","","الأهداف التعليمية: "+(item.learningGoals||"غير محددة")),node("p","","احتياجات التعلم: "+(item.learningNeeds||"غير محددة")),node("p","","المواعيد المناسبة: "+(item.preferredSchedule||"غير محددة")),node("p","","موافقة ولي الأمر: "+consentLabel));
   // The learner's progress, fetched for this learner only when the owner asks: counts and the best exam percent.
   const progressLine=node("p","admin-progress");
   const progressButton=node("button","admin-refresh","عرض التقدم");
   progressButton.type="button";
   progressButton.addEventListener("click",async()=>{
    progressButton.disabled=true;progressLine.textContent="جارٍ تحميل التقدم…";
    const r=await academyWorker(currentUser,"admin/student-progress",{uid:item.uid});
    progressButton.disabled=false;
    if(!r.ok){progressLine.textContent="تعذّر تحميل تقدم هذا الطالب الآن.";return;}
    const pr=r.data.progress||{};
    const parts=["دروس مكتملة: "+(pr.lessonsDone??0),"اختبارات دروس ناجحة: "+(pr.lessonTestsPassed??0),"اختبارات وحدات ناجحة: "+(pr.examsPassed??0)];
    if(Number.isFinite(pr.bestExamPercent))parts.push("أفضل نتيجة اختبار وحدة: "+pr.bestExamPercent+"%");
    if(pr.lastActivityAt)parts.push("آخر نشاط: "+dateLabel(pr.lastActivityAt));
    progressLine.textContent=parts.join(" · ");
   });
  card.append(head,details,progressButton,progressLine);
  {const purgeRow=node("div","admin-actions");purgeRow.append(purgeButton(item.uid,item.displayName||item.email||"طالب"));card.append(purgeRow);}
  if(item.ageBand!=="18+"&&!item.guardianConsentVerified&&item.guardianConsent===true){
   const actions=node("div","admin-actions");
   const verify=node("button","admin-action","تأكيد الموافقة بعد التحقق");
   verify.type="button";
   verify.addEventListener("click",async()=>{
    if(!window.confirm("لا تستخدم هذا الإجراء إلا بعد التحقق فعليًا من موافقة ولي الأمر خارج المنصة. هل تم التحقق؟"))return;
    verify.disabled=true;
    try{await reviewGuardian({studentUid:item.uid,decision:"verify"});await load();}
    catch(error){message(errText(error,"تعذر تحديث حالة الموافقة."),true);verify.disabled=false;}
   });
   actions.append(verify);card.append(actions);
  }
  students.append(card);
 }
}
if(studentSearch&&!studentSearch.dataset.bound){studentSearch.dataset.bound="1";studentSearch.addEventListener("input",()=>renderStudents(studentItems))}
function renderInstructors(items){items=applySectionFilter("instructors",items,item=>[item.fullName,item.email,(item.specialties||[]).join(" "),item.status].join(" "),item=>item.submittedAt||item.updatedAt);instructors.replaceChildren();if(!items.length){instructors.append(node("p","admin-empty","لا توجد طلبات مدربين حتى الآن."));return;}const labels={pending:"قيد المراجعة",approved:"معتمد",rejected:"مرفوض"};for(const item of items){const card=node("article","admin-application");const head=node("div","admin-application-head");head.append(node("h3","",item.fullName||"مدرب بدون اسم"),node("span","admin-status",labels[item.status]||item.status));const details=node("div","admin-details");details.append(node("p","","البريد الإلكتروني: "+(item.email||"غير متاح")),node("p","","توثيق البريد: "+(item.emailVerified?"موثّق":"غير موثّق")),node("p","","التخصصات: "+(item.specialties||[]).join("، ")),node("p","","الخبرة أو المؤهل: "+(item.experience||"غير محدد")),node("p","","نبذة المدرب: "+(item.bio||"غير متاحة")),node("p","","المواعيد المتاحة: "+(item.availability||"غير محددة")),node("p","","المؤهلات: "+(item.qualifications||"غير محددة")),node("p","","الخبرة التعليمية: "+(item.teachingExperience||"غير محددة")),node("p","","أساليب التدريس: "+(item.teachingStyles||[]).join("، ")),node("p","","الفئات العمرية: "+(item.ageGroups||[]).join("، ")),node("p","","المستويات: "+(item.teachingLevels||[]).join("، ")),node("p","","تاريخ التقديم: "+dateLabel(item.submittedAt)),node("p","","آخر تحديث: "+dateLabel(item.updatedAt)));for(const [label,value] of [["Portfolio",item.portfolioUrl],["LinkedIn",item.linkedinUrl],["الفيديو التعريفي",item.introVideoUrl],["عينة الدرس",item.teachingDemoUrl],...((item.sampleWorkLinks||[]).map((url,index)=>["عينة عمل "+(index+1),url]))])if(value){const a=node("a","admin-link","فتح "+label);a.href=value;a.target="_blank";a.rel="noopener noreferrer";details.append(a);}card.append(head,details,node("div","admin-actions",purgeButton(item.uid,item.fullName||"مدرب بدون اسم")));instructors.append(card);}}
function localDateTime(value){if(!value)return "";const date=new Date(value);const offset=date.getTimezoneOffset();return new Date(date.getTime()-offset*60000).toISOString().slice(0,16);}
function renderClasses(items){
 classes.replaceChildren();
 if(!items.length){classes.append(node("p","admin-empty","لا توجد فصول حتى الآن."));return;}
 for(const item of items){
  const card=node("article","admin-class");
  const head=node("div","admin-application-head");
  head.append(node("h3","",item.title),node("span","admin-status",item.status==="live"?"مباشر":item.status==="ended"?"منتهٍ":item.status==="cancelled"?"ملغي":"مجدول"));
  const meta=node("p","admin-class-meta","المدرب: "+item.instructorName+" · الطلاب: "+item.enrollmentCount+"/"+item.capacity+" · "+(item.startsAt?new Intl.DateTimeFormat("ar-EG",{dateStyle:"medium",timeStyle:"short"}).format(new Date(item.startsAt)):"موعد غير محدد"));
  const roster=node("details","admin-roster");
  roster.append(node("summary","","قائمة الطلاب ("+(item.students||[]).length+")"));
  const list=node("ul","");
  for(const student of item.students||[])list.append(node("li","",student.displayName+" — "+(student.status==="enrolled"?"مسجل":student.status==="cancelled"?"ألغى التسجيل":"غير نشط")));
  if(!list.children.length)list.append(node("li","","لم يسجل أي طالب بعد."));
  roster.append(list);card.append(head,meta,roster);
  if(item.status==="scheduled"){
   const controls=node("div","admin-class-actions");
   const form=node("form","admin-reschedule-form");
   const dateLabel=node("label","","الموعد الجديد");
   const dateInput=node("input","");dateInput.type="datetime-local";dateInput.required=true;dateInput.value=localDateTime(item.startsAt);
   dateLabel.append(dateInput);
   const durationLabel=node("label","","المدة بالدقائق");
   const durationInput=node("input","");durationInput.type="number";durationInput.min="15";durationInput.max="180";durationInput.step="15";durationInput.required=true;durationInput.value=String(item.durationMinutes||60);
   durationLabel.append(durationInput);
   const capacityLabel=node("label","","السعة القصوى");
   const capacityInput=node("input","");capacityInput.type="number";capacityInput.min=String(Math.max(1,item.enrollmentCount||0));capacityInput.max="30";capacityInput.required=true;capacityInput.value=String(item.capacity||12);
   capacityLabel.append(capacityInput);
   const save=node("button","admin-action","حفظ التعديلات");save.type="submit";
   form.append(dateLabel,durationLabel,capacityLabel,save);
   const feedback=node("p","admin-class-feedback","");
   form.addEventListener("submit",async event=>{
    event.preventDefault();save.disabled=true;feedback.textContent="جارٍ تحديث بيانات الفصل…";
    try{await manageClass({classId:item.id,action:"reschedule",startsAt:dateInput.value,durationMinutes:Number(durationInput.value),capacity:Number(capacityInput.value)});feedback.textContent="تم تحديث موعد الفصل وسعته.";await load();}
    catch(error){feedback.textContent=errText(error,"تعذر تحديث الفصل.");save.disabled=false;}
   });
   const cancel=node("button","admin-action admin-action-danger","إلغاء الفصل");cancel.type="button";
   cancel.addEventListener("click",async()=>{
    if(!window.confirm("سيتم إلغاء الفصل وإلغاء حجوزات الطلاب النشطة. هل تريد المتابعة؟"))return;
    cancel.disabled=true;feedback.textContent="جارٍ إلغاء الفصل وتحرير المقاعد…";
    try{await manageClass({classId:item.id,action:"cancel"});feedback.textContent="تم إلغاء الفصل وتحديث الحجوزات.";await load();}
    catch(error){feedback.textContent=errText(error,"تعذر إلغاء الفصل.");cancel.disabled=false;}
   });
   controls.append(form,cancel,feedback);card.append(controls);
  }
  classes.append(card);
 }
}
function moderationButton(type,item,decision,label){const button=node("button","admin-action",label);button.type="button";button.addEventListener("click",async()=>{const enteredReason=window.prompt("سبب الإجراء (اختياري):");if(enteredReason===null)return;const reason=enteredReason.trim();button.disabled=true;try{await moderate({type,contentId:item.id,decision,reason});await load();}catch(error){message(errText(error,"تعذر تنفيذ إجراء الإشراف."),true);button.disabled=false;}});return button;}
function renderGroups(items){groups.replaceChildren();if(!items.length){groups.append(node("p","admin-empty","لا توجد مجموعات حتى الآن."));return;}for(const item of items){const card=node("article","admin-application");const head=node("div","admin-application-head");head.append(node("h3","",item.name),node("span","admin-status",item.status));const details=node("div","admin-details");details.append(node("p","","المدرّس: "+item.instructorName),node("p","","الموضوع: "+(item.topic||"غير محدد")),node("p","","عدد الأعضاء: "+item.memberCount),node("p","","تاريخ الإنشاء: "+dateLabel(item.createdAt)),node("p","","معرّف المجموعة: "+item.id));const actions=node("div","admin-actions");actions.append(item.status==="active"?moderationButton("group",item,"hide","إيقاف ظهور المجموعة"):moderationButton("group",item,"restore","إعادة نشر المجموعة"));card.append(head,details,actions);groups.append(card);}}
function renderPosts(items){posts.replaceChildren();if(!items.length){posts.append(node("p","admin-empty","لا توجد منشورات حتى الآن."));return;}for(const item of items){const card=node("article","admin-application");card.append(node("h3","",item.instructorName),node("p","",""+item.text),node("p","admin-class-meta","الحالة: "+item.status+" · "+dateLabel(item.createdAt)),node("p","admin-class-meta","معرّف المنشور: "+item.id));const actions=node("div","admin-actions");actions.append(item.status==="published"?moderationButton("post",item,"hide","إخفاء المنشور"):moderationButton("post",item,"restore","إعادة نشر المنشور"));card.append(actions);posts.append(card);}}
// The audit trail can be narrowed to one account: every operation that touched that learner, or that the
// account itself performed. Search and the date keep working on top of it.
function auditAccountUid(){return sectionFilters.auditLogs?.account?.value||""}
function renderAudit(items){const who=auditAccountUid();
 items=applySectionFilter("auditLogs",items,item=>[item.action,item.reason].join(" "),item=>item.createdAt,item=>!who||item.targetUid===who||item.actorUid===who);audit.replaceChildren();if(!items.length){audit.append(node("p","admin-empty","لا توجد عمليات مسجلة بعد."));return;}const labels={instructor_application_submitted:"إرسال طلب مدرّس",instructor_application_approved:"اعتماد مدرّس",instructor_application_rejected:"رفض طلب مدرّس",instructor_post_created:"نشر تحديث",instructor_post_hidden:"إخفاء منشور",instructor_post_restored:"إعادة نشر منشور",teacher_group_suspended:"إيقاف مجموعة",teacher_group_restored:"إعادة نشر مجموعة",student_guardian_consent_verified:"التحقق من موافقة ولي الأمر",student_guardian_consent_held:"تعليق تفعيل ملف الطالب",live_class_cancelled_by_admin:"إلغاء فصل مباشر",live_class_rescheduled_by_admin:"تعديل موعد فصل", contest_saved:"حفظ مسابقة", contest_review_approved:"اعتماد مسابقة", contest_review_rejected:"رفض مسابقة", contest_source_deleted:"حذف مصدر مسابقة", teacher_group_deleted:"حذف مجموعة", group_message_deleted:"حذف منشور في مجموعة", record_purged:"حذف نهائي لسجل"};for(const item of items){const row=node("article","admin-student");row.append(node("strong","",labels[item.action]||item.action),node("p","admin-class-meta","المنفذ: "+(item.actorUid&&currentUser&&item.actorUid===currentUser.uid?"أنت":(item.actorUid?"الإدارة":"غير معروف"))),node("p","admin-class-meta","المستهدف: "+(item.targetUid?(auditNames[item.targetUid]||"متعلّم"):(item.targetId?(String(item.action||"").startsWith("contest_")?"مسابقة":String(item.action||"").startsWith("teacher_group")||String(item.action||"").startsWith("group_")?"مجموعة":"سجل"):"غير محدد"))),node("p","admin-class-meta",dateLabel(item.createdAt)));if(item.reason)row.append(node("p","admin-class-meta","السبب: "+item.reason));audit.append(row);}}
function renderSessions(items){
 const list=applySectionFilter("classes",items,x=>[x.title,x.ownerName,x.track].join(" "),x=>x.startsAt);
 classes.replaceChildren();
 if(!list.length){classes.append(node("p","admin-empty",items.length?"مفيش فصل مطابق للبحث.":"لا توجد فصول مجدولة."));return;}
 const classLabel={live:"مباشر",scheduled:"مجدول",ended:"منتهٍ",canceled:"ملغي"};
 for(const x of list){
  const card=node("article","admin-class");
  const head=node("div","admin-application-head");
  head.append(node("h3","",x.title||"فصل بدون عنوان"),node("span","admin-status",classLabel[x.status]||"غير مسجل"));
  // A missing field is left out, never printed as undefined or NaN.
  const bits=["المدرب: "+(x.ownerName||"الإدارة")];
  const dur=Number(x.durationMin);
  if(Number.isFinite(dur)&&dur>0)bits.push("المدة: "+dur+" دقيقة");
  const att=Number(x.attended);
  if(Number.isFinite(att)&&att>=0)bits.push("الحضور: "+att);
  bits.push(dateLabel(x.startsAt));
  card.append(head,node("p","admin-class-meta",bits.join(" · ")),node("p","admin-class-meta","المسار: "+(x.track||"غير محدد")+(x.kind==="demo"?" · عرض تجريبي":"")+(x.groupId?" · مجموعة":"")));
  classes.append(card);
 }
}
function renderGroupsList(items){
 const list=applySectionFilter("groups",items,x=>[x.name,x.ownerName].join(" "),x=>x.createdAt);
 groups.replaceChildren();
 if(!list.length){groups.append(node("p","admin-empty",items.length?"مفيش مجموعة مطابقة للبحث.":"لا توجد مجموعات بعد."));return;}
 for(const x of list){
  const card=node("article","admin-application");
  const members=Number(x.members);
  const line="المدرب: "+(x.ownerName||"غير مسجل")+(Number.isFinite(members)?" · الأعضاء: "+members:"")+(x.archived?" · مؤرشفة":"");
  card.append(node("h3","",x.name||"مجموعة بدون اسم"),node("p","",line));
  groups.append(card);
 }
}
function renderReports(items){
 const reps=applySectionFilter("posts",items,r=>[r.group,r.nick,r.text].join(" "),r=>r.createdAt);
 posts.replaceChildren();
 if(!reps.length){posts.append(node("p","admin-empty",items.length?"مفيش بلاغ مطابق للبحث.":"لا توجد بلاغات."));return;}
 for(const r of reps){const card=node("article","admin-application");card.append(node("h3","","بلاغ في: "+r.group),node("p","",r.nick+": "+r.text));posts.append(card);}
}
async function loadWorker(){const [p1,p2]=await Promise.all([academyWorker(currentUser,"admin/applications",{status:"pending",limit:pageTargets.pendingInstructors.initialSize}),academyWorker(currentUser,"admin/applications",{limit:pageTargets.instructors.initialSize})]);if(!p1.ok||!p2.ok)throw new Error("تعذر تحميل الطلبات.");if(p1.data.probeOnly){stats.replaceChildren();for(const id of ["pendingInstructors","adminInstructors"]){const el=document.getElementById(id);if(el)el.replaceChildren(node("p","admin-empty","تم التحقق من حساب الإدارة. عرض السجلات مغلق في وضع الفحص."));}message("تم التحقق من هويتك كمسؤول الأكاديمية. عرض السجلات مغلق حاليًا.");return;}const pend=p1.data.applications||[],all=p2.data.applications||[];stats.replaceChildren();for(const [label,value] of [["طلبات قيد المراجعة"+(p1.data.hasMore?" (50+)":""),pend.length],["الطلبات المعروضة",all.length]]){const card=node("article","admin-stat");card.append(node("strong","",String(value)),node("span","",label));stats.append(card);}
 initializePage("pendingInstructors",pend);initializePage("instructors",all);
 pageState.pendingInstructors.hasMore=p1.data.hasMore===true;pageTargets.pendingInstructors.button.hidden=!pageState.pendingInstructors.hasMore;pageState.instructors.hasMore=p2.data.hasMore===true;pageTargets.instructors.button.hidden=!pageState.instructors.hasMore;
 for(const [el,name] of [[students,"ملفات الطلاب وموافقة ولي الأمر"],[classes,"متابعة الفصول المباشرة"],[groups,"مجموعات المدرّسين"],[posts,"منشورات المجتمع"],[audit,"سجل العمليات"]]){el.replaceChildren(node("p","admin-empty",name+": جارٍ التحميل…"));const b=pageTargets[Object.keys(pageTargets).find(k=>pageTargets[k].element===el)]?.button;if(b)b.hidden=true;}
 await loadHubExtras();
 message("تم تحديث الطلبات والملفات والمجموعات.");
 const intro=document.querySelector(".academy-intro p");if(intro)intro.textContent="هنا تراجع طلبات المدربين، وتؤكد موافقة أولياء أمور الطلاب دون 18، وتشاهد دليل المتعلمين وتقدمهم، والفصول القادمة وعدد الحضور، والمجموعات والبلاغات، وسجل قراراتك الإدارية.";}

// The overview: what is happening right now, newest first, with nothing typed.
const overviewBox=document.getElementById("adminOverview");
let overviewData=null, feedbackSeenAt=0;
function drawOverview(){
  if(!overviewBox||!overviewData)return;
  renderOverview(overviewBox,overviewData,{
    goTab:key=>{showTab(key);const sec=document.getElementById("sec-"+key);if(sec)sec.scrollIntoView({block:"start"});},
    onSeenFeedback:markFeedbackSeen
  });
}
async function markFeedbackSeen(){
  try{
    const r=await academyWorker(currentUser,"admin/feedback-seen",{});
    if(!r.ok||!r.data||!r.data.success)return;
    feedbackSeenAt=Number(r.data.seenAt)||Date.now();
    if(overviewData&&overviewData.feedback){
      overviewData.feedback.seenAt=feedbackSeenAt;
      overviewData.feedback.newCount=0;
      for(const f of (overviewData.feedback.items||[]))f.isNew=false;
      if(overviewData.counts)overviewData.counts.newFeedback=0;
      drawOverview();
    }
  }catch{}
}
async function loadOverview(){
  if(!overviewBox)return;
  try{
    const r=await academyWorker(currentUser,"admin/overview",{});
    if(r.ok&&r.data&&r.data.success){
      overviewData=r.data;
      // The daily counts the Worker already keeps, for the two-week trend. A failed read leaves the
      // card out; it never shows an invented number.
      try{
        const m=await academyWorker(currentUser,"admin/metrics",{span:14});
        const t=weekCompare(m&&m.data&&m.data.days);
        if(t)overviewData.trend=t;
      }catch{}
      feedbackSeenAt=Number(r.data.feedback&&r.data.feedback.seenAt)||0;
      drawOverview();
      const welcome=document.querySelector(".cq-admin-welcome");if(welcome)welcome.hidden=true;
    }else overviewBox.replaceChildren(node("p","admin-empty","تعذّر تحميل ملخص اللوحة الآن."));
  }catch{overviewBox.replaceChildren(node("p","admin-empty","تعذّر تحميل ملخص اللوحة الآن."));}
}
async function loadHubExtras(){
 void loadOverview();
 // Visitor feedback from the public contact form: owner-only, read-only, newest first, paged by day.
 const feedbackBox=document.getElementById("adminFeedback");
 const FB_KIND={problem:"مشكلة",suggestion:"اقتراح",other:"أخرى"};
 function fbWhen(value){const d=new Date(value);return Number.isNaN(d.getTime())?String(value||""):d.toLocaleString("ar-EG",{dateStyle:"medium",timeStyle:"short"});}
 function renderFeedback(data){
  if(!feedbackBox)return;
  feedbackBox.replaceChildren(node("p","admin-count","ملاحظات "+data.date+" — "+data.items.length+" ملاحظة"));
  if(!data.items.length)feedbackBox.append(node("p","admin-empty","لا توجد ملاحظات في هذا اليوم."));
  for(const item of data.items){
   const card=node("article","admin-application"),head=node("div","admin-application-head");
   head.append(node("h3","",FB_KIND[item.kind]||"ملاحظة"),node("span","admin-status","★ "+item.rating+"/10"));
   const details=node("div","admin-details");
   details.append(node("p","",item.message));
   const meta=[fbWhen(item.createdAt),item.name?"الاسم: "+item.name:"",item.contact?"التواصل: "+item.contact:"",item.page?"الصفحة: "+item.page:""].filter(Boolean).join(" · ");
   if(meta)details.append(node("p","",meta));
   card.append(head,details);feedbackBox.append(card);
  }
  if(data.previousDate){const more=node("button","admin-refresh","ملاحظات أقدم ("+data.previousDate+")");more.type="button";more.addEventListener("click",()=>{more.disabled=true;loadFeedback(data.previousDate).finally(()=>{more.disabled=false})});feedbackBox.append(more);}
 }
 async function loadFeedback(date){
  if(!feedbackBox)return;
  try{
   const r=await academyWorker(currentUser,"admin/feedback",date?{date}:{});
   if(r.ok&&r.data&&r.data.success)renderFeedback(r.data);
   else feedbackBox.replaceChildren(node("p","admin-empty","تعذّر تحميل الملاحظات الآن."));
  }catch{feedbackBox.replaceChildren(node("p","admin-empty","تعذّر تحميل الملاحظات الآن."));}
 }
 loadFeedback();
 academyWorker(currentUser,"admin/metrics",{}).then(m=>{const box=document.getElementById("adminUsage");if(!box)return;if(m.ok)renderUsage(box,m.data);else box.textContent="تعذّر تحميل أرقام الاستخدام الآن."}).catch(()=>{});
 let s={ok:false},g={ok:false},gr={ok:false};
 try{[s,g,gr]=await Promise.all([academyWorker(currentUser,"admin/summary",{}),academyWorker(currentUser,"admin/guardians",{}),academyWorker(currentUser,"admin/groups",{})]);}catch{}
 if(s.ok){stats.replaceChildren();for(const [label,value] of [["طلبات مدربين جديدة",s.data.trainersPending],["مدربون معتمدون",s.data.trainersApproved],["الطلاب",s.data.students],["موافقات أولياء أمور معلقة",s.data.guardiansPending],["جلسات قادمة",s.data.sessionsUpcoming],["المجموعات",s.data.groups],["بلاغات",s.data.reports]]){const card=node("div","admin-stat");card.append(node("strong","",String(value??0)),node("span","",label));stats.append(card);}const ln=s.data.lastNotice&&s.data.lastNotice.reason?s.data.lastNotice:null;const lv=s.data.lastNotice&&s.data.lastNotice.live;if(lv){const lc=node("div","admin-stat");const miss=[!lv.flag&&"ACADEMY_EMAIL_NOTICE",!lv.key&&"RESEND_API_KEY",!lv.email&&"ADMIN_NOTICE_EMAIL"].filter(Boolean);lc.append(node("strong","",miss.length?"ناقص: "+miss.join(" ، "):"الإعداد مكتمل"),node("span","","إعداد البريد الآن"));stats.append(lc)}const nc=node("div","admin-stat admin-stat-wide");const nr=ln?(ln.reason==="sent"?"أُرسل":ln.reason.startsWith("http_")?"رفضه مزوّد البريد ("+ln.reason.slice(5)+")":ln.reason.startsWith("missing_")?"إعداد ناقص في Cloudflare":ln.reason==="cap"?"وصل للحد اليومي":"تعذر الإرسال"):"لم يُحاوَل بعد";nc.append(node("strong","",nr),node("span","","آخر إشعار بريد"));stats.append(nc);
  const mailTest=document.getElementById("adminMailTest");
  if(mailTest){const tb=node("button","admin-refresh","ابعت إيميل تجربة");tb.type="button";
  tb.addEventListener("click",async()=>{tb.disabled=true;const r=await academyWorker(currentUser,"admin/notice-test",{});tb.disabled=false;const sent=r.ok&&r.data.sent===true;message(sent?"تم إرسال إيميل تجربة على بريد الإدارة.":"تعذّر إرسال إيميل التجربة. راجع «آخر إشعار بريد».",!sent);loadHubExtras();});
  mailTest.replaceChildren(node("span","admin-mailtest-label","إشعار البريد"),tb);mailTest.hidden=false;}}
 // The learner directory itself, from the owner-only Worker listing: who is registered, when, and their profile.
 const dir=await academyWorker(currentUser,"admin/students",{});
 if(dir.ok){const list=(dir.data.items||[]).map(x=>({...x,displayName:x.displayName||x.email||"متعلّم"}));auditNames=Object.fromEntries(list.map(x=>[x.uid,x.displayName]));renderStudents(list);if(studentCount&&Number.isFinite(dir.data.total))studentCount.textContent=studentCount.textContent+" — إجمالي المسجلين: "+dir.data.total;}
 else students.replaceChildren(node("p","admin-empty","تعذّر تحميل قاعدة بيانات الطلاب الآن."));
 // Pending guardian approvals live in their own box, so filtering the directory never hides them.
 let guardianBox=document.getElementById("pendingGuardianBox");
 if(!guardianBox){guardianBox=node("div","admin-students");guardianBox.id="pendingGuardianBox";students.after(guardianBox)}
 guardianBox.replaceChildren();
 if(g.ok){const items=g.data.items||[];if(items.length)guardianBox.append(node("h3","","موافقات أولياء أمور معلقة"));for(const it of items){const card=node("article","admin-application");card.append(node("h3","",it.email||"طالب بدون بريد"),node("p","","الفئة العمرية: "+it.ageBand));const act=node("div","admin-class-actions");for(const [lab,dec] of [["تأكيد ولي الأمر","verified"],["رفض","rejected"]]){const b=node("button","",lab);b.type="button";b.addEventListener("click",async()=>{b.disabled=true;const r=await academyWorker(currentUser,"admin/guardian-review",{target:it.uid,decision:dec});if(r.ok){card.remove();loadHubExtras();}else{b.disabled=false;message("تعذر حفظ القرار.",true);}});act.append(b);}card.append(act);guardianBox.append(card);}}
 // Audit trail: the owner decisions recorded in the Worker store, newest first.
 let aud={ok:false};
 try{aud=await academyWorker(currentUser,"admin/audit",{});}catch{}
 if(aud.ok){sectionSource.auditLogs=aud.data.items||[];renderAudit(sectionSource.auditLogs);}else audit.replaceChildren(node("p","admin-empty","تعذّر تحميل سجل العمليات الآن."));
 // Class monitoring: every scheduled and recent class from the owner-only listing, with how many tapped join.
 let sess={ok:false};
 try{sess=await academyWorker(currentUser,"admin/sessions",{});}catch{}
 const classLabel={live:"مباشر",scheduled:"مجدول",ended:"منتهٍ",canceled:"ملغي"};
 if(sess.ok){sectionSource.classes=sess.data.sessions||[];renderSessions(sectionSource.classes);}
 else classes.replaceChildren(node("p","admin-empty","تعذّر تحميل الفصول الآن."));
 if(gr.ok){sectionSource.groups=gr.data.groups||[];renderGroupsList(sectionSource.groups);
  // This tab is labelled للمنشورات, and what the Worker can give it is the reports on those posts.
  // The heading says that out loud so the label and the list agree.
  sectionSource.posts=gr.data.reports||[];
  const postsTitle=document.querySelector('#sec-posts .admin-section-title p');
  if(postsTitle)postsTitle.textContent="البلاغات على منشورات المجتمع، الأحدث أولًا. المنشور نفسه بيتدار من صفحة المجموعة.";
  renderReports(sectionSource.posts);}
}
async function load(){if(!allowed)return;if(workerMode){refresh.disabled=true;try{await loadWorker();}catch(error){message(errText(error,"تعذر تحميل بيانات الإدارة."),true);}finally{refresh.disabled=false;}return;}refresh.disabled=true;message("جارٍ تحميل بيانات الأكاديمية…");try{const response=await getOverview({});const data=response.data||{};renderStats(data.stats||{});initializePage("pendingInstructors",data.pendingInstructors||[]);initializePage("students",data.students||[]);initializePage("instructors",data.instructors||[]);initializePage("classes",data.classes||[]);initializePage("groups",data.groups||[]);initializePage("posts",data.posts||[]);initializePage("auditLogs",data.auditLogs||[]);message("تم تحديث بيانات الأكاديمية.");}catch(error){message(errText(error,"تعذر تحميل بيانات الإدارة."),true);}finally{refresh.disabled=false;}}
refresh.addEventListener("click",load);
await authPersistenceReady;
const intro=document.getElementById("adminIntro");
function notFound(){content.hidden=true;intro.hidden=true;document.title="CodeQuest";state.style.color="";state.textContent="الصفحة غير موجودة. ";const a=node("a","","العودة إلى الرئيسية");a.href="index.html";state.append(a);setTimeout(()=>location.replace("index.html"),2500);}
function mountFilters(){
 sectionRenderers.classes=renderSessions;sectionRenderers.groups=renderGroupsList;sectionRenderers.posts=renderReports;
 // These two render straight from their own lists, so a filter change re-renders from the loaded copy.
 sectionRenderers.students=()=>renderStudents(studentItems);
 sectionRenderers.auditLogs=()=>renderAudit(sectionSource.auditLogs||[]);
 mountSectionFilter("students",students,{search:false,count:false,into:document.querySelector("#sec-students .admin-student-tools")});
 mountSectionFilter("pendingInstructors",pending,{label:"ابحث في الطلبات",placeholder:"اسم أو بريد"});
 mountSectionFilter("instructors",instructors,{label:"ابحث في المدربين",placeholder:"اسم أو تخصص"});
 mountSectionFilter("classes",classes,{label:"ابحث في الفصول",placeholder:"عنوان أو مدرب"});
 mountSectionFilter("groups",groups,{label:"ابحث في المجموعات",placeholder:"اسم المجموعة"});
 mountSectionFilter("posts",posts,{label:"ابحث في المنشورات",placeholder:"نص أو مجموعة"});
 mountSectionFilter("auditLogs",audit,{label:"ابحث في العمليات",placeholder:"نوع العملية",account:true});
}
function granted(){intro.hidden=false;mountFilters();document.title="إدارة الأكاديمية | CodeQuest";state.textContent="";content.hidden=false;}
onAuthStateChanged(auth,async user=>{content.hidden=true;intro.hidden=true;if(!user){notFound();return;}try{currentUser=user;const probe=await academyWorker(user,"admin/applications",{});if(probe.ok){workerMode=true;allowed=true;granted();setupPagers();await load();return;}if(probe.status>=500||probe.unreachable){message("تعذر الوصول للخادم الآن. جرّب بعد قليل.",true);return;}const token=await user.getIdTokenResult();allowed=token.claims.liveRole==="admin"||token.claims.admin===true;if(!allowed){notFound();return;}granted();setupPagers();await load();}catch(error){notFound();}});
