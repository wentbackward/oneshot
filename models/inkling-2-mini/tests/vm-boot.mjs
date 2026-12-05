// ================================================================
// Hermetic vm-boot harness for the mineworld product.
//
// Boots the product's real inline <script> from mineworld.html inside a
// node:vm context with DOM/THREE stubbed — nothing is downloaded and no
// browser is started. Shared by every test suite in this folder so the
// boot contract lives in exactly one place.
//
//   import { bootProduct } from "./vm-boot.mjs";
//   const { app, handlers, bootError, boot } = bootProduct();
//
// - `app`      : window.Mineworld (the product's public hook)
// - `handlers` : input handlers the product registered ({ keydown: [],
//                 keyup: [], mousemove: [] }) — tests invoke these to
//                 feed real input through the real listener path.
// - `created`  : every THREE object the product constructed
// - `bootError`: boot failure, or null
// ================================================================
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const sandbox = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const htmlPath = path.join(sandbox, "mineworld.html");

function extractInline() {
  const html = readFileSync(htmlPath, "utf8");
  return [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter((m) => !/\bsrc\s*=/i.test(m[1]))
    .map((m) => m[2])
    .filter((body) => body.trim().length > 0);
}

// ------------------------------- DOM -------------------------------
function makeDocumentStub() {
  const canvas = { id: "view", width: 960, height: 540 };
  const documentStub = {
    getElementById(id) {
      if (id !== "view") throw new Error(`test stub: unknown element #${id}`);
      return canvas;
    },
  };
  return { documentStub, canvas };
}

// ---------------------------- THREE -------------------------------
function makeTHREEStub() {
  const created = [];
  const track = (name) => (...args) => {
    const ctor = class {
      constructor(...cArgs) {
        this.type = name;
        this.args = [...cArgs];
        created.push(this);
      }
    };
    return ctor;
  };

  class Scene {
    constructor() { this.type = "Scene"; this.children = []; this.background = null; created.push(this); }
    add(o) { this.children.push(o); return this; }
  }
  class Color { constructor(hex) { this.type = "Color"; this.hex = hex; created.push(this); } }
  class PerspectiveCamera {
    constructor(fov, aspect, near, far) {
      this.type = "PerspectiveCamera";
      this.fov = fov; this.aspect = aspect; this.near = near; this.far = far;
      this.position = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
      this.rotation = { order: "XYZ", x: 0, y: 0, z: 0 };
      this.lookedAt = null;
      created.push(this);
    }
    lookAt(x, y, z) { this.lookedAt = [x, y, z]; }
  }
  class AmbientLight {
    constructor(color, intensity) {
      this.type = "AmbientLight"; this.color = color; this.intensity = intensity;
      created.push(this);
    }
  }
  class DirectionalLight {
    constructor(color, intensity) {
      this.type = "DirectionalLight"; this.color = color; this.intensity = intensity;
      this.position = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
      created.push(this);
    }
  }
  class BoxGeometry {
    constructor(w, h, d) {
      this.type = "BoxGeometry"; this.w = w; this.h = h; this.d = d;
      created.push(this);
    }
  }
  class MeshStandardMaterial {
    constructor(opts) {
      this.type = "MeshStandardMaterial"; this.opts = opts;
      created.push(this);
    }
  }
  class Matrix4 {
    constructor() { this.type = "Matrix4"; this.translation = null; created.push(this); }
    makeTranslation(x, y, z) { this.translation = [x, y, z]; return this; }
  }
  class InstancedMesh {
    constructor(geometry, material, count) {
      this.type = "InstancedMesh";
      this.geometry = geometry; this.material = material; this.count = count;
      this.matrices = []; this.frustumCulled = true;
      this.instanceMatrix = { needsUpdate: false };
      created.push(this);
    }
    setMatrixAt(i, m) { this.matrices[i] = m; }
  }
  class WebGLRenderer {
    constructor(opts) {
      this.type = "WebGLRenderer"; this.opts = opts;
      this.pixelRatio = 1; this.width = 0; this.height = 0; this.renderCalls = 0;
      created.push(this);
    }
    setPixelRatio(n) { this.pixelRatio = n; }
    setSize(w, h) { this.width = w; this.height = h; }
    render(scene, camera) { this.renderCalls += 1; this.lastRender = [scene, camera]; }
  }

  return {
    Scene, Color, PerspectiveCamera, AmbientLight, DirectionalLight,
    BoxGeometry, MeshStandardMaterial, Matrix4, InstancedMesh, WebGLRenderer,
    __created: created,
  };
}

export function bootProduct() {
  const { documentStub } = makeDocumentStub();
  const handlers = { keydown: [], keyup: [], mousemove: [] };

  const globals = {};
  globals.document = documentStub;
  globals.requestAnimationFrame = () => 0; // loop never runs during the boot
  globals.innerWidth = 960;
  globals.innerHeight = 540;
  globals.devicePixelRatio = 1;
  globals.addEventListener = (type, fn) => {
    (handlers[type] = handlers[type] || []).push(fn);
    return fn;
  };
  globals.window = globals; // `window` aliases the vm global

  globals.THREE = makeTHREEStub();

  const ctx = vm.createContext(globals);

  let readError = null;
  let inline = [];
  try {
    inline = extractInline();
  } catch (err) {
    readError = err;
  }

  let bootError = readError
    || (inline.length !== 1 ? new Error(`expected exactly one inline <script> in mineworld.html (found ${inline.length})`) : null);
  try {
    if (!bootError) {
      vm.runInContext(inline[0], ctx, { filename: "mineworld.html <inline>" });
    }
  } catch (err) {
    bootError = err;
  }

  return {
    app: globals.Mineworld || null,
    handlers,
    created: globals.THREE.__created,
    bootError,
    inlineCount: inline.length,
  };
}
