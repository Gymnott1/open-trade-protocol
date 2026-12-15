// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// Copies the code blocks in the MVP.md appendix from the repository. With --check it only compares.
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "../lib/chain.js";

const doc = path.join(ROOT, "MVP.md");
const before = fs.readFileSync(doc, "utf8");
const start = before.indexOf("## Appendix: code");
if (start < 0) throw new Error("MVP.md has no appendix");
const after = before.slice(0, start) + before.slice(start).replace(
  /^### (\S+\.(?:sol|js))\n\n```(\w+)\n[\s\S]*?^```$/gm,
  (_, file, language) => `### ${file}\n\n\`\`\`${language}\n${fs.readFileSync(path.join(ROOT, file), "utf8").trimEnd()}\n\`\`\``);

if (before === after) console.log("MVP.md matches the code.");
else if (process.argv.includes("--check")) {
  console.error("MVP.md is out of date. Run: npm run docs");
  process.exitCode = 1;
} else {
  fs.writeFileSync(doc, after);
  console.log("MVP.md updated.");
}
