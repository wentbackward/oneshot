// tests/three-loader.mjs — node module resolution hook for the hermetic tests.
//
// The sandbox keeps three vendored (stillwater/vendor/three-0.187.0/) and the
// page wires it through an import map. Node has no import maps, so a test that
// imports a product module (which says `import ... from "three"`) registers
// this hook first: every bare "three" / "three/addons/..." specifier resolves
// to the locked vendor copy — the same bytes the page loads. No network, no
// node_modules, no DOM.
//
// Run through tests/grass.test.mjs, which calls module.register() with this
// file before importing the product modules.

const VENDOR = new URL("../stillwater/vendor/three-0.187.0/", import.meta.url);

export async function resolve(specifier, context, next) {
  if (specifier === "three") {
    return { url: new URL("build/three.module.js", VENDOR).href, shortCircuit: true };
  }
  if (specifier.startsWith("three/addons/")) {
    const rest = specifier.slice("three/addons/".length);
    return { url: new URL(`jsm/${rest}`, VENDOR).href, shortCircuit: true };
  }
  return next(specifier, context);
}
