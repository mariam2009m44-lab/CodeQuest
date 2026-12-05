// Optional explainer video per lesson. Config lives in lesson-videos.json (lesson id -> src/poster/title).
let config=null;
async function load(){if(config)return config;try{const r=await fetch('/learning-studio/lesson-videos.json',{cache:'no-cache'});config=r.ok?await r.json():{}}catch{config={}}return config}
export async function showLessonVideo(lessonId){
  const old=document.getElementById('lessonVideo');
  const entry=(await load())[lessonId];
  if(!entry||!entry.src){if(old)old.remove();return}
  const anchor=document.getElementById('comic');if(!anchor)return;
  let box=old;
  if(!box){box=document.createElement('section');box.id='lessonVideo';box.className='lesson-video';box.setAttribute('aria-label',entry.title||'فيديو الدرس');anchor.parentNode.insertBefore(box,anchor)}
  box.textContent='';
  const h=document.createElement('h2');h.textContent=entry.title||'فيديو الدرس';
  const v=document.createElement('video');v.controls=true;v.preload='none';v.playsInline=true;v.setAttribute('playsinline','');v.poster=entry.poster||'';v.src=entry.src;v.setAttribute('aria-label',entry.title||'فيديو الدرس');
  box.append(h,v);
}
