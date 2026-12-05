// Aggregate usage counters on the free Worker. Sends only a kind and a short lesson/game name. The server keeps counts, never account ids.
import { auth } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-auth.js";
const WORKER = "https://codequest.mariam2009m44.workers.dev";
const safe = v => String(v == null ? "" : v).toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
async function send(user, body) {
  try {
    const token = await user.getIdToken();
    const res = await fetch(WORKER + "/api/academy/metrics/ping", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: JSON.stringify(body), keepalive: true });
    return res.ok;
  } catch { return false; }
}
export function pingEvent(kind, ...parts) {
  try { const user = auth.currentUser; const name = safe(parts.join("-")); if (user && name) send(user, { kind, name }); } catch { /* counting must never affect the page */ }
}
let started = false;
export function startVisitPing() {
  if (started) return; started = true;
  try {
    onAuthStateChanged(auth, user => {
      if (!user) return;
      try { const m = location.pathname.match(/\/(game-[a-z0-9-]+)\.html$/); if (m) pingEvent("game", m[1].slice(5)); else if (/\/competitions\.html$/.test(location.pathname)) pingEvent("page", "competitions"); } catch { /* ignore */ }
      const today = new Date().toISOString().slice(0, 10);
      let last = ""; try { last = localStorage.getItem("cq_visit_day") || ""; } catch { return; }
      if (last === today) return;
      const first = !last;
      send(user, { kind: "visit", newDevice: first, name: String(user.displayName || "").slice(0, 40) }).then(ok => { if (ok) { try { localStorage.setItem("cq_visit_day", today); } catch { /* ignore */ } } });
    });
  } catch { /* ignore */ }
}
startVisitPing();
