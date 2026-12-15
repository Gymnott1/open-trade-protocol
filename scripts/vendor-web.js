// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// Copies the few library functions the website needs into web/vendor, so the site loads nothing from other places.
import { buildSync } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "../lib/chain.js";

const version = (...folder) => JSON.parse(fs.readFileSync(path.join(...folder, "package.json"), "utf8")).version;
const bundle = (file, resolveDir, contents, credit) => {
  buildSync({
    stdin: { contents, resolveDir }, bundle: true, format: "esm", minify: true, target: "es2022", legalComments: "none",
    banner: { js: `/* ${credit}. Made by scripts/vendor-web.js */` }, outfile: path.join(ROOT, "web", "vendor", file),
  });
  console.log(`web/vendor/${file}: ${credit}`);
};

const noble = path.join(ROOT, "node_modules", "@noble", "curves");
bundle("noble.js", noble,
  'export { schnorr } from "@noble/curves/secp256k1"; export { sha256 } from "@noble/hashes/sha2"; export { bytesToHex, hexToBytes } from "@noble/hashes/utils";',
  `@noble/curves ${version(noble)} and @noble/hashes, MIT License, (c) Paul Miller`);
bundle("eth.js", ROOT, 'export { AbiCoder, encodeRlp, keccak256 } from "ethers";',
  `ethers ${version(ROOT, "node_modules", "ethers")}, MIT License, (c) Richard Moore`);

// The MIT licence asks that its text goes along with every copy.
const licences = [["ethers", "ethers", "LICENSE.md"], ["@noble/curves", "@noble/curves", "LICENSE"], ["@noble/hashes", "@noble/hashes", "LICENSE"]];
fs.writeFileSync(path.join(ROOT, "web", "vendor", "LICENSES.txt"), licences.map(([name, folder, file]) =>
  `${name}\n\n${fs.readFileSync(path.join(ROOT, "node_modules", folder, file), "utf8").trim()}\n`).join("\n----------\n\n"));
