// The account's XP and stars live on the Worker with the rest of the server-side
// progress. One balance, one source: every page reads it from here, and a failed
// read never turns into a false zero.
const WORKER = "https://codequest.mariam2009m44.workers.dev";
const cacheKey = uid => "codequest_wallet_" + uid;

export function cachedWallet(uid) {
  try {
    const v = JSON.parse(localStorage.getItem(cacheKey(uid)) || "null");
    if (v && Number.isFinite(v.xp) && Number.isFinite(v.stars)) return v;
  } catch {}
  return null;
}

// Store a balance the server has just confirmed, so another page opened offline
// still shows a known number instead of nothing.
export function rememberWallet(uid, wallet) {
  if (!uid || !wallet) return;
  if (!Number.isFinite(wallet.xp) || !Number.isFinite(wallet.stars)) return;
  try { localStorage.setItem(cacheKey(uid), JSON.stringify({ xp: wallet.xp, stars: wallet.stars })) } catch {}
}

function shape(w) {
  if (!w || !Number.isFinite(w.xp) || !Number.isFinite(w.stars)) return null;
  return {
    xp: w.xp,
    stars: w.stars,
    level: Number.isFinite(w.level) ? w.level : Math.floor(w.xp / 100) + 1,
    known: true
  };
}

// {known:true, xp, stars, level, stale?} or {known:false} when nothing is known.
export async function getWallet(expectedUid) {
  let user = null;
  try {
    const { auth } = await import("./firebase-config.js");
    user = auth?.currentUser || null;
  } catch {}
  if (!user?.uid) return { known: false };
  // Never read a balance for a page that belongs to a different account.
  if (expectedUid && expectedUid !== user.uid) return { known: false };
  const cached = cachedWallet(user.uid);
  try {
    const token = await user.getIdToken();
    const res = await fetch(WORKER + "/api/progress/get", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: "{}"
    });
    if (!res.ok) throw new Error("http_" + res.status);
    const data = await res.json();
    const w = shape(data?.wallet);
    if (!w) throw new Error("bad_shape");
    try { localStorage.setItem(cacheKey(user.uid), JSON.stringify({ xp: w.xp, stars: w.stars })) } catch {}
    return w;
  } catch {
    const w = cached && shape(cached);
    return w ? { ...w, stale: true } : { known: false };
  }
}

// Paint a wallet into the given elements. Unknown values keep the wrapper hidden.
export function paintWallet(wallet, { xp, stars, wrap }) {
  const xpEl = typeof xp === "string" ? document.getElementById(xp) : xp;
  const starsEl = typeof stars === "string" ? document.getElementById(stars) : stars;
  const wrapEl = typeof wrap === "string" ? document.getElementById(wrap) : wrap;
  if (!wallet?.known) { if (wrapEl) wrapEl.hidden = true; return false; }
  if (xpEl) xpEl.textContent = String(wallet.xp);
  if (starsEl) starsEl.textContent = String(wallet.stars);
  if (wrapEl) wrapEl.hidden = false;
  return true;
}
