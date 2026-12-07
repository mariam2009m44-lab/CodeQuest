import test from "node:test";
import assert from "node:assert/strict";
import { emptyState, recordGameReward, gameSolutionOk, walletOf } from "../progress-core.js";

const GAME = "code-puzzle-hello-world";
const SOLUTION = ["console.log", "(", '"Hello World"', ")", ";"];

test("the hello-world solution is accepted only in the exact order", () => {
  assert.equal(gameSolutionOk(GAME, SOLUTION), true);
  assert.equal(gameSolutionOk(GAME, [...SOLUTION].reverse()), false);
  assert.equal(gameSolutionOk(GAME, SOLUTION.slice(0, 4)), false);
  assert.equal(gameSolutionOk("other-game", SOLUTION), false);
  assert.equal(gameSolutionOk(GAME, null), false);
});

test("the reward is granted once per account and never twice", () => {
  const state = emptyState();
  const first = recordGameReward(state, GAME, 1);
  assert.equal(first.ok, true);
  assert.equal(first.awarded, true);
  assert.deepEqual(first.wallet, { xp: 10, stars: 1, level: 1 });

  const second = recordGameReward(state, GAME, 2);
  assert.equal(second.awarded, false);
  assert.deepEqual(walletOf(state), { xp: 10, stars: 1, level: 1 });
});

test("the reward adds to an existing wallet and rejects unknown games", () => {
  const state = emptyState();
  state.wallet = { xp: 95, stars: 4 };
  const out = recordGameReward(state, GAME, 1);
  assert.deepEqual(out.wallet, { xp: 105, stars: 5, level: 2 });
  const bad = recordGameReward(state, "nope", 1);
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, "unknown_game");
});
