// Learner activity: one small, fire-and-forget event per action. It never blocks the page and never throws.
// Only the event kind, the page name and the time are sent; no answers, names or contact details.
const WORKER = "https://codequest.mariam2009m44.workers.dev";
const pageName = () => (location.pathname.split("/").pop() || "").replace(/\.html?$/i, "");

async function token() {
  try {
    const { auth } = await import("./firebase-config.js");
    const user = auth && auth.currentUser;
    return user ? await user.getIdToken() : "";
  } catch { return ""; }
}

export async function logActivity(kind, page) {
  try {
    const t = await token();
    if (!t) return;
    await fetch(WORKER + "/api/activity/log", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + t },
      body: JSON.stringify({ kind, page: page || pageName() }),
      keepalive: true
    });
  } catch { /* activity logging must never disturb the page */ }
}

// One page-open event per load, once a session is known.
let pageLogged = false;
function logPageOnce() {
  if (pageLogged) return;
  pageLogged = true;
  logActivity("page", pageName());
}
[0, 1500, 4000].forEach(ms => setTimeout(logPageOnce, ms));

// Game completions and star changes already fire events on the page; reuse them instead of touching each game.
window.addEventListener("cq-game-ready", () => logActivity("game", pageName()));
window.addEventListener("cq-stars-changed", () => logActivity("game", pageName()));
