// The wallet vote: one per wallet, no money, nobody in charge.
import { expect } from "chai";
import { ethers, networkHelpers } from "./helpers.js";

const setup = async () => ({ poll: await ethers.deployContract("Poll"), people: await ethers.getSigners() });
const load = () => networkHelpers.loadFixture(setup);
const QUESTION = "Trade directly with strangers: code holds the money, and randomly picked users who stake money settle disputes. "
  + "No company or government controls the code. Laws still apply to users, and mistakes may be impossible to reverse. Do you like this idea?";

describe("Poll", () => {
  it("asks exactly the approved question", async () => {
    expect(await (await load()).poll.QUESTION()).to.equal(QUESTION);
  });

  it("counts one vote per wallet, for good", async () => {
    const { poll, people } = await load();
    const [a, b, c] = people;
    await expect(poll.connect(a).vote(true)).to.emit(poll, "Voted").withArgs(a.address, true);
    await poll.connect(b).vote(false);
    await poll.connect(c).vote(true);
    expect(await poll.yes()).to.equal(2n);
    expect(await poll.no()).to.equal(1n);
    expect(await poll.voted(a.address)).to.equal(true);
    expect(await poll.voted(people[5].address)).to.equal(false);
    for (const again of [true, false]) await expect(poll.connect(a).vote(again)).to.be.revertedWith("already voted");
    expect((await poll.yes()) + (await poll.no())).to.equal(3n);
  });

  it("takes no money and has no owner function", async () => {
    const { poll, people } = await load();
    await expect(people[0].sendTransaction({ to: poll.target, value: 1n })).to.revert(ethers);
    await expect(people[0].sendTransaction({ to: poll.target, value: 1n, data: poll.interface.encodeFunctionData("vote", [true]) })).to.revert(ethers);
    const changes = poll.interface.fragments.filter((f) => f.type === "function" && !["view", "pure"].includes(f.stateMutability)).map((f) => f.name);
    expect(changes).to.deep.equal(["vote"]);
  });

  it("KNOWN GAP: one person with ten wallets has ten votes, for the price of the fees", async () => {
    const { poll, people } = await load();
    let gas = 0n;
    for (let i = 0; i < 10; i++) {
      const fake = ethers.Wallet.createRandom().connect(ethers.provider);
      gas += (await (await people[0].sendTransaction({ to: fake.address, value: ethers.parseEther("0.001") })).wait()).gasUsed;
      gas += (await (await poll.connect(fake).vote(true)).wait()).gasUsed;
    }
    expect(await poll.yes()).to.equal(10n);
    console.log(`      one fake wallet vote: ${gas / 10n} gas, ${ethers.formatEther((gas / 10n) * 6_000_000n)} ETH at 0.006 gwei`);
  });
});
