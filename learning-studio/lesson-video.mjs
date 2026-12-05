// Optional explainer video per lesson. Config lives in lesson-videos.json (lesson id -> src/poster/title).
// The card markup is shared with the unit review card (video-card.mjs).
import {loadVideoConfig,buildVideoCard} from './video-card.mjs';
const CONFIG='/learning-studio/lesson-videos.json';
export async function showLessonVideo(lessonId){
  const old=document.getElementById('lessonVideo');
  if(old)old.remove();
  const entry=(await loadVideoConfig(CONFIG))[lessonId];
  if(!entry||!entry.src)return null;
  const anchor=document.getElementById('comic');if(!anchor)return null;
  const box=buildVideoCard(entry,{id:'lessonVideo',className:'lesson-video',label:'فيديو الدرس'});
  anchor.parentNode.insertBefore(box,anchor);
  return box;
}
