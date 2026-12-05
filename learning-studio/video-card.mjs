// Shared explainer-video card. Config files map a key (lesson id, or "<language>-<unit>") to
// {src, poster, title, badge, description}. Both the per-lesson card and the unit review card
// use this so the markup, native controls and preload="none" stay the same everywhere.
import {setProse} from './prose.mjs';
const cache=new Map();
export async function loadVideoConfig(url){
  if(cache.has(url))return cache.get(url);
  let cfg={};
  try{const r=await fetch(url,{cache:'no-cache'});cfg=r.ok?await r.json():{}}catch{cfg={}}
  cache.set(url,cfg);
  return cfg;
}
export function buildVideoCard(entry,{id,className,label}){
  const name=entry.title||label;
  const box=document.createElement('section');
  box.id=id;box.className=className;box.setAttribute('aria-label',name);
  const head=document.createElement('div');head.className=className+'__head';
  if(entry.badge){const b=document.createElement('p');b.className=className+'__badge';b.textContent=entry.badge;head.append(b)}
  const h=document.createElement('h2');setProse(h,name);head.append(h);
  if(entry.description){const p=document.createElement('p');p.className=className+'__desc';setProse(p,entry.description);head.append(p)}
  const v=document.createElement('video');
  v.controls=true;v.preload='none';v.playsInline=true;v.setAttribute('playsinline','');
  v.poster=entry.poster||'';v.src=entry.src;v.setAttribute('aria-label',name);
  box.append(head,v);
  return box;
}
