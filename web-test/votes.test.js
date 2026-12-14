// Free votes: what counts, and how easily it can be faked. Run: npm run test:web
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { startRelay } from "../scripts/local/relay.js";
import { newKey, randomHex } from "../web/js/protocol.js";
import { ballot, isVote, makeVote } from "../web/js/votes.js";

const now = () => Date.now() / 1000;
describe("Free votes", () => {
  let one, two, urls;
  before(async () => { [one, two] = [await startRelay(), await startRelay()]; urls = [one.url, two.url]; });
  after(async () => { await one.stop(); await two.stop(); });

  it("a vote is kept by the relays and counted once, however many relays have it", async () => {
    const sent = await ballot({ urls, vote: makeVote(newKey(), true, now()) });
    assert.deepEqual([sent.yes, sent.no, sent.accepted, sent.reached, sent.asked], [1, 0, 2, 2, 2]);
    assert.equal((await ballot({ urls })).yes, 1);
  });

  it("one key has one vote: the newest", async () => {
    const key = newKey();
    await ballot({ urls, vote: makeVote(key, true, now() - 50) });
    const r = await ballot({ urls, vote: makeVote(key, false, now()) });
    assert.deepEqual([r.yes, r.no], [1, 1]);
  });

  it("forged, changed and foreign votes are not counted", async () => {
    const good = makeVote(newKey(), true, now());
    assert.equal(isVote(good, now()), true);
    for (const bad of [{ ...good, content: "no" }, { ...good, sig: "00".repeat(64) }, { ...good, pubkey: randomHex() }, { ...good, tags: [["d", "other-poll"]] }, { ...good, content: "maybe" },
      makeVote(newKey(), true, now() + 5000), null, {}]) assert.equal(isVote(bad, now()), false);
    one.kept.set("forged", { ...good, content: "no" });
    const r = await ballot({ urls });
    assert.deepEqual([r.yes, r.no], [1, 1]);
    one.kept.delete("forged");
  });

  it("KNOWN GAP: 50 votes from one person look like 50 people, and cost nothing", async () => {
    const start = Date.now();
    for (let i = 0; i < 50; i++) { const v = makeVote(newKey(), true, now()); one.kept.set(v.id, v); }
    assert.equal((await ballot({ urls })).yes, 51);
    console.log(`      50 fake votes made and counted in ${Date.now() - start} ms`);
  });

  it("dead relays: says how many answered", async () => {
    const r = await ballot({ urls: [...urls, "ws://127.0.0.1:1"] });
    assert.deepEqual([r.reached, r.asked], [2, 3]);
    const none = await ballot({ urls: ["ws://127.0.0.1:1"], vote: makeVote(newKey(), true, now()) });
    assert.equal(none.accepted, 0);
  });
});
