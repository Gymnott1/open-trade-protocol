// Copies the signature library the website needs into web/vendor, so the site loads nothing from other places.
import { buildSync } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "../lib/chain.js";

const from = path.join(ROOT, "node_modules", "@noble", "curves");
const { version } = JSON.parse(fs.readFileSync(path.join(from, "package.json"), "utf8"));
buildSync({
  stdin: { contents: 'export { schnorr } from "@noble/curves/secp256k1"; export { sha256 } from "@noble/hashes/sha2"; export { bytesToHex, hexToBytes } from "@noble/hashes/utils";', resolveDir: from },
  bundle: true, format: "esm", minify: true, target: "es2022", legalComments: "none",
  banner: { js: `/* @noble/curves ${version} and @noble/hashes, MIT License, (c) Paul Miller. Made by scripts/vendor-web.js */` },
  outfile: path.join(ROOT, "web", "vendor", "noble.js"),
});
console.log(`web/vendor/noble.js from @noble/curves ${version}`);
