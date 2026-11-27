import assert from "node:assert/strict";
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";

const root = path.resolve("dist");

async function filesUnder(directory, prefix = "") {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const relative = path.posix.join(prefix, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`Pages artifact must not contain symlinks: ${relative}`);
    if (entry.isDirectory()) files.push(...await filesUnder(path.join(directory, entry.name), relative));
    else if (entry.isFile()) files.push(relative);
    else throw new Error(`Unexpected Pages artifact entry: ${relative}`);
  }
  return files;
}

const discoveredFiles = (await filesUnder(root)).sort();
if (discoveredFiles.includes(".gitkeep")) {
  assert.equal((await stat(path.join(root, ".gitkeep"))).size, 0, "The local dist marker must remain empty");
}
const files = discoveredFiles.filter((file) => file !== ".gitkeep");
assert.ok(files.includes("index.html"), "Pages artifact must include index.html");
assert.ok(files.length >= 3, "Pages artifact must contain built JS and CSS assets");
for (const file of files) {
  assert.ok(
    file === "index.html" || /^assets\/index-[A-Za-z0-9_-]+\.(?:js|css)$/.test(file),
    `Unexpected file in public Pages artifact: ${file}`,
  );
  const content = await readFile(path.join(root, file), "utf8");
  assert.doesNotMatch(content, /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i);
  assert.doesNotMatch(content, /\bgh[pousr]_[A-Za-z0-9]{20,}\b/);
  assert.doesNotMatch(content, /(?:client_secret|runner_hmac_secret)\s*[:=]\s*["'][^"']{8,}/i);
  assert.doesNotMatch(content, /(?:\/worker\/src\/|\/portraitlab\/docs\/)/i);
}

console.log(`Pages artifact is static-only and contains ${files.length} approved files.`);
