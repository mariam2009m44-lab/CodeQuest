// Reuse existing account. No new authentication project or reward writes.
const local=location.hostname==='localhost'||location.hostname==='127.0.0.1';
const showLoadError=()=>{const status=document.getElementById('stageLabel');if(status)status.textContent='تعذر تحميل الدرس. حدّث الصفحة وحاول تاني.';};
async function enter(){
 // The sign-in result is a promise from the first moment, so the studio's own files load beside
 // it and still see the account when they need it. Nothing waits on Firebase to start.
 if(!local)window.studioAuthReady=import('/js/auth.js').then(m=>m.requireUser()).catch(()=>null);
 const studio=import('./ui.mjs').catch(error=>{console.warn('Studio module failed',error);return null});
 if(!local){
  try{
   const user=await window.studioAuthReady;
   if(!user?.uid)throw new Error('sign-in required');
   const {auth}=await import('/js/firebase-config.js');
   const {onAuthStateChanged}=await import('https://www.gstatic.com/firebasejs/10.8.1/firebase-auth.js');
   window.studioAccountUser=user;const uid=user.uid;onAuthStateChanged(auth,current=>{if(current?.uid){if(current.uid!==uid)location.reload();return}setTimeout(()=>{if(!auth.currentUser?.uid)location.replace('/login.html?'+new URLSearchParams({next:'learning.html'+location.search}))},2500)});
  }catch{location.replace('/login.html?'+new URLSearchParams({next:'learning.html'+location.search}));return}
 }
 try{const mod=await studio;if(!mod)showLoadError()}catch{showLoadError()}
}
enter();
