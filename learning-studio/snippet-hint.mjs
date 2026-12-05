// Code in questions is shown with one line per source line and scrolls sideways on narrow screens.
// When a snippet is wider than its box, show a plain hint under it so the cut-off line is not read as missing code.
const HINT='↔ السطر أطول من الشاشة: اسحب الكود يمين وشمال لتشوف باقيه.';
// Every snippet is also watched for size changes: a snippet can become wider than its box after fonts, images or
// a late render settle, and a child-list observer alone would never re-check it then.
const ro=typeof ResizeObserver!=='undefined'?new ResizeObserver(es=>{for(const e of es)check(e.target)}):null;
function check(pre){
  if(!pre.isConnected)return;
  if(ro&&!pre.dataset.hintWatched){pre.dataset.hintWatched='1';ro.observe(pre)}
  const next=pre.nextElementSibling,has=next&&next.classList.contains('scroll-hint');
  const over=pre.scrollWidth>pre.clientWidth+1;
  if(over&&!has){const p=document.createElement('p');p.className='scroll-hint';p.textContent=HINT;pre.after(p)}
  else if(!over&&has)next.remove()}
function scan(){document.querySelectorAll('pre.quiz-snippet').forEach(check)}
let t=0;const later=()=>{clearTimeout(t);t=setTimeout(scan,30)};
// A card can also be rendered while its section is still hidden, so it only becomes wide enough to scroll when that
// section is shown: class/hidden/style changes count as well, and a few short rescans cover a late start.
if(typeof document!=='undefined'){new MutationObserver(later).observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['class','hidden','style','open']});addEventListener('resize',later);addEventListener('load',later);if(document.fonts&&document.fonts.ready)document.fonts.ready.then(later).catch(()=>{});[60,200,600,1400,2600].forEach(ms=>setTimeout(scan,ms));later()}
export {scan};
