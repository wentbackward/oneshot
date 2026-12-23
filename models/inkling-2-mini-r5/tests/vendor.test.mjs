#!/usr/bin/env node
// ================================================================
// Tests — three.js is vendored locally and wired relatively (ticket #280).
//
// Covers, per the ticket's acceptance criteria:
//  1. every vendored file of three-0.187.0 exists under stillwater/vendor/;
//  2. the sandbox package.json locks three as an exact devDependency and the
//     committed package-lock.json agrees;
//  3. the import map is relative and no shipped file carries a remote URL.
//
// Hermetic: file reads only. No network.
// Run: node tests/vendor.test.mjs
// ================================================================
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const sandbox = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = "stillwater/vendor/three-0.187.0";
let failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.error(`FAIL ${name} ${detail}`);
  }
};

const vendored = [
  "LICENSE",
  "build/three.module.js",
  "build/three.core.js",
  "jsm/objects/Sky.js",
  "jsm/objects/Water.js",
  "jsm/math/ImprovedNoise.js",
  "jsm/postprocessing/EffectComposer.js",
  "jsm/postprocessing/RenderPass.js",
  "jsm/postprocessing/UnrealBloomPass.js",
  "jsm/postprocessing/OutputPass.js",
  "jsm/postprocessing/ShaderPass.js",
  "jsm/postprocessing/Pass.js",
  "jsm/postprocessing/MaskPass.js",
  "jsm/shaders/CopyShader.js",
  "jsm/shaders/LuminosityHighPassShader.js",
  "jsm/shaders/OutputShader.js",
];
for (const rel of vendored) {
  check(`vendor holds ${rel}`, existsSync(path.join(sandbox, VENDOR, rel)));
}

const pkg = JSON.parse(readFileSync(path.join(sandbox, "package.json"), "utf8"));
check("package.json locks three 0.187.0 as a devDependency",
  pkg.devDependencies?.three === "0.187.0", `got ${pkg.devDependencies?.three}`);
const lock = JSON.parse(readFileSync(path.join(sandbox, "package-lock.json"), "utf8"));
const lockThree = lock.packages?.["node_modules/three"]?.version;
check("package-lock.json pins three 0.187.0", lockThree === "0.187.0", `got ${lockThree}`);

const html = readFileSync(path.join(sandbox, "stillwater/index.html"), "utf8");
const mapMatch = /<script type="importmap">([\s\S]*?)<\/script>/.exec(html);
check("the page carries an import map", Boolean(mapMatch));
if (mapMatch) {
  const map = JSON.parse(mapMatch[1]);
  check("import map points three at the vendored build (relative)",
    map.imports?.three === "./vendor/three-0.187.0/build/three.module.js", `got ${map.imports?.three}`);
  check("import map points three/addons/ at the vendored jsm (relative)",
    map.imports?.["three/addons/"] === "./vendor/three-0.187.0/jsm/", `got ${map.imports?.["three/addons/"]}`);
}

const remote = /https?:\/\//;
const shipped = [
  "stillwater/index.html",
  "stillwater/src/scene.js",
  "stillwater/src/height.js",
  "stillwater/src/colour.js",
  "stillwater/src/detail.js",
  "stillwater/src/design/tokens.js",
  "stillwater/src/smooth.js",
  "stillwater/src/fov.js",
];
for (const rel of shipped) {
  const text = readFileSync(path.join(sandbox, rel), "utf8");
  check(`${rel} loads nothing from a remote URL`, !remote.test(text));
}

if (failed) console.error(`${failed} check(s) failed`);
else console.log("vendor.test.mjs: all checks passed");
process.exitCode = failed ? 1 : 0;