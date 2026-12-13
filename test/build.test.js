import { expect } from "chai";
import hre from "hardhat";

it("public deployments are compiled with the same settings as the tested code", () => {
  const settings = (profile) => {
    const [{ version, settings: s }] = hre.config.solidity.profiles[profile].compilers;
    return { version, viaIR: s.viaIR, optimizer: s.optimizer, evmVersion: s.evmVersion };
  };
  expect(settings("production")).to.deep.equal(settings("default"));
  expect(settings("production")).to.deep.equal(
    { version: "0.8.26", viaIR: true, optimizer: { enabled: true, runs: 200 }, evmVersion: "paris" });
});
