/* Display-only: a standalone Arabic "و" right before a Latin word (for example "وJava") is drawn in a clearer Arabic font,
   because in Cairo it looks like a Latin "g" next to Latin letters. Text content, answers and data are not changed: the letter is only wrapped in a span. */
(function(){
 if(window.__cqWaFix)return;window.__cqWaFix=true;
 // Resolve the script's own folder now, while document.currentScript is still set: this runs inside a deferred
 // script, so addFont() later would see currentScript as null and a relative font URL would 404 on subfolder pages.
 var SCRIPT_BASE=(function(){var s=document.currentScript&&document.currentScript.src;
  if(!s){var a=document.getElementsByTagName('script');for(var i=a.length-1;i>=0;i--){if(/js\/wa-fix\.js/.test(a[i].src||'')){s=a[i].src;break}}}
  return (s||'').replace(/js\/wa-fix\.js.*$/,'');})();
 var RE=/(^|[^\u0600-\u06FFA-Za-z0-9_])\u0648(?=[A-Za-z]|$)/;
 var SKIP={SCRIPT:1,STYLE:1,TEXTAREA:1,INPUT:1,SELECT:1,OPTION:1,NOSCRIPT:1,CODE:1,PRE:1,SVG:1,CANVAS:1};
 var fontOk=false;
 function addFont(){
  if(fontOk)return;fontOk=true;
  // Self-hosted single glyph: no request leaves the site for it.
  var base=SCRIPT_BASE;
  var st=document.createElement('style');st.textContent='@font-face{font-family:"CQ Wa";font-style:normal;font-weight:400 800;font-display:swap;src:url('+base+'assets/fonts/noto-wa.woff2) format("woff2");unicode-range:U+648}.cq-wa{font-family:"CQ Wa","Noto Sans Arabic","Noto Naskh Arabic","Geeza Pro",Tahoma,sans-serif;font-weight:inherit}';document.head.appendChild(st);
 }
 function skip(el){for(;el&&el.nodeType===1;el=el.parentNode){if(SKIP[el.tagName.toUpperCase()]||el.isContentEditable||(el.classList&&(el.classList.contains('cq-wa')||el.classList.contains('CodeMirror'))))return true}return false}
 function fix(node){
  if(!node.parentNode)return;var t=node.nodeValue;if(!t||t.indexOf('\u0648')<0||!RE.test(t))return;
  if(skip(node.parentNode))return;
  var frag=document.createDocumentFragment(),rest=t,m;
  while((m=RE.exec(rest))){
   var cut=m.index+m[1].length;
   if(cut+1>=rest.length&&!/^[A-Za-z]/.test(((node.nextSibling&&node.nextSibling.textContent)||'').replace(/^[\u200e\u200f\u2060\u2066-\u2069\s]+/,'')))break;
   frag.appendChild(document.createTextNode(rest.slice(0,cut)));
   var s=document.createElement('span');s.className='cq-wa';s.textContent='\u0648';frag.appendChild(s);
   rest=rest.slice(cut+1);
  }
  frag.appendChild(document.createTextNode(rest));
  addFont();node.parentNode.replaceChild(frag,node);
 }
 function scan(root){
  if(!root||!document.body)return;
  if(root.nodeType===3){fix(root);return}
  if(root.nodeType!==1||skip(root))return;
  var w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT,null),a=[],n;
  while((n=w.nextNode()))a.push(n);
  a.forEach(function(x){try{fix(x)}catch(e){}});
 }
 var q=false,pending=[];
 function flush(){q=false;var p=pending;pending=[];p.forEach(function(x){try{scan(x)}catch(e){}})}
 function start(){
  scan(document.body);
  new MutationObserver(function(ms){ms.forEach(function(m){
   if(m.type==='characterData')pending.push(m.target);else m.addedNodes.forEach(function(n){pending.push(n)});
  });if(!q&&pending.length){q=true;(window.requestAnimationFrame||setTimeout)(flush)}}).observe(document.body,{childList:true,subtree:true,characterData:true});
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();
