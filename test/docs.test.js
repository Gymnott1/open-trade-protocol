import { execFileSync } from "node:child_process";
import path from "node:path";
import { ROOT } from "../lib/chain.js";

it("the code in MVP.md matches the repository", () => {
  execFileSync(process.execPath, [path.join(ROOT, "scripts", "sync-docs.js"), "--check"], { stdio: "pipe" });
});
