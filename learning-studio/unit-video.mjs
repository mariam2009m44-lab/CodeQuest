// Optional unit review video, shown on the unit test page before the questions.
// Config lives in unit-videos.json, keyed "<language>-<unit>" (for example "cpp-1").
// Same card markup and native controls as the per-lesson video (video-card.mjs).
import {loadVideoConfig,buildVideoCard} from './video-card.mjs';
const CONFIG='/learning-studio/unit-videos.json';
export const unitKey=(language,unit)=>language+'-'+unit;
export async function showUnitVideo({language,unit,anchorId='quizIntro'}){
  const old=document.getElementById('unitVideo');
  if(old)old.remove();
  const anchor=document.getElementById(anchorId);if(!anchor)return null;
  const entry=(await loadVideoConfig(CONFIG))[unitKey(language,unit)];
  if(!entry||!entry.src)return null;
  const box=buildVideoCard(entry,{id:'unitVideo',className:'unit-review',label:'مراجعة الوحدة'});
  anchor.after(box);
  return box;
}
