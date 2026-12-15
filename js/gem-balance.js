// The gem balance is the account's own record: the wallet the worker keeps for the account, with
// the profile's own stars as the fallback for accounts that still carry them there. A read that
// never answers returns null, which is not the same thing as a zero balance.

// Only a real increase is a reward. Unknown balances and an unchanged balance award nothing, so a
// lesson that pays nothing (or the same lesson finished twice) never celebrates.
export function gemReward(previousStars, nextStars) {
  if (!Number.isSafeInteger(previousStars) || !Number.isSafeInteger(nextStars)) return null;
  if (nextStars <= previousStars) return null;
  return { gems: nextStars - previousStars, balance: nextStars };
}

// Injectable so the reading rules can be tested without a browser; readAccountGemBalance() below
// wires it to the real account modules.
export async function readGemBalance({ uid = null, loadAccountProgress = null, getUserProfile = null } = {}) {
  if (uid && typeof loadAccountProgress === "function") {
    try {
      const state = await loadAccountProgress({ uid });
      if (state?.ok && state.wallet?.known && Number.isSafeInteger(state.wallet.stars)) {
        return state.wallet.stars;
      }
    } catch {}
  }
  if (typeof getUserProfile === "function") {
    try {
      const profile = await getUserProfile();
      if (Number.isSafeInteger(profile?.stars)) return profile.stars;
    } catch {}
  }
  return null;
}

export async function readAccountGemBalance({ waitMs = 8000 } = {}) {
  let auth = null;
  try { auth = await import("./auth.js"); } catch { return null; }
  let user = null;
  try { user = auth.getCurrentUser?.() || null; } catch {}
  if (!user?.uid) {
    // The saved session is restored asynchronously: the balance waits for that answer instead of
    // reporting "not available" for a learner who is in fact signed in.
    try {
      user = await Promise.race([
        Promise.resolve(auth.requireUser?.()).catch(() => null),
        new Promise(resolve => setTimeout(() => resolve(null), waitMs))
      ]);
    } catch {}
  }
  const uid = user?.uid || null;
  const loadAccountProgress = async ({ uid: accountUid }) => {
    const progress = await import("./account-progress.js");
    return progress.loadAccountProgress({ uid: accountUid });
  };
  return readGemBalance({ uid, loadAccountProgress, getUserProfile: auth.getUserProfile });
}
