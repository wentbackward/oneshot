// fake-gl.mjs — a stub WebGL context and canvas for the scene test.
//
// The scene test boots the shipped stillwater.html in node:vm with no
// network and no timers. THREE.WebGLRenderer needs a canvas whose
// getContext returns a WebGL context, and it touches a documented
// slice of the GL surface (getParameter, getShaderPrecisionFormat,
// getActiveUniform, create*…). This stub answers those calls honestly
// (real constants, real parameter values) and no-ops the rest.
//
// The unlisted values are answered from a seeded counter per context
// — never Math.random — so two contexts and repeat runs agree.
//
// This is a TEST stub. It is never used by the product.

export function createFakeGl(canvas) {
  const valueToName = new Map();
  // Unlisted spec constants get a stable fresh value per context,
  // allocated from a seeded counter — never Math.random — so two
  // contexts and repeat runs agree.
  const unlisted = new Map();
  let unlistedCount = 0;
  let nextSerial = 0;
  const constantByName = (name) => {
    if (CONSTANTS[name] !== undefined) return CONSTANTS[name];
    if (unlisted.has(name)) return unlisted.get(name);
    const value = 0x10000 + (unlistedCount++ & 0xffff);
    unlisted.set(name, value);
    if (!valueToName.has(value)) valueToName.set(value, name);
    return value;
  };
  for (const [name, value] of Object.entries(CONSTANTS)) {
    if (!valueToName.has(value)) valueToName.set(value, name);
  }

  function fakeGetParameter(p) {
    const name = valueToName.get(p) || (typeof p === "string" ? p : undefined);
    switch (name) {
      case "VERSION": return "WebGL 2.0";
      case "SCISSOR_BOX": return [0, 0, 100, 100];
      case "VIEWPORT": return [0, 0, 100, 100];
      case "IMPLEMENTATION_COLOR_READ_FORMAT": return CONSTANTS.RGBA;
      case "IMPLEMENTATION_COLOR_READ_TYPE": return CONSTANTS.UNSIGNED_BYTE;
      case "MAX_COMBINED_TEXTURE_IMAGE_UNITS": return 16;
      case "MAX_TEXTURE_IMAGE_UNITS": return 16;
      case "MAX_TEXTURE_SIZE": return 4096;
      case "MAX_CUBE_MAP_TEXTURE_SIZE": return 4096;
      case "MAX_VERTEX_ATTRIBS": return 16;
      case "MAX_VERTEX_UNIFORM_VECTORS": return 1024;
      case "MAX_VARYING_VECTORS": return 16;
      case "MAX_FRAGMENT_UNIFORM_VECTORS": return 1024;
      case "MAX_SAMPLES": return 4;
      case "MAX_VERTEX_TEXTURE_IMAGE_UNITS": return 4;
      case "MAX_UNIFORM_BUFFER_BINDINGS": return 24;
      case "MAX_TEXTURE_MAX_ANISOTROPY_EXT": return 16;
      case "MAX_RENDERBUFFER_SIZE": return 8192;
      case "MAX_VIEWPORT_DIMS": return 8192;
      case "MAX_TEXTURE_UNITS": return 16;
      case "MAX": return 4096;
      case "MAX_TEXTURE_SIZE_ARB": return 4096;
      default: return 0;
    }
  }

  const gl = new Proxy({}, {
    get(_target, prop) {
      if (typeof prop === "symbol") return undefined;
      if (prop === "getParameter") return fakeGetParameter;
      if (prop === "getExtension") return (name) => EXTENSIONS.get(name) ?? null;
      if (prop === "getContextAttributes") return () => ({ alpha: true, depth: true, stencil: true, antialias: false });
      if (prop === "getShaderPrecisionFormat") return () => ({ precision: 1, rangeMin: -127, rangeMax: 128 });
      if (prop === "getProgramParameter") return () => 0;
      if (prop === "getActiveUniform") return () => ({ name: "u" + (nextSerial++).toString(36).padStart(4, "0"), type: 0x1406, size: 1, count: 1 });
      if (prop === "getActiveAttribute") return () => ({ name: "a" + (nextSerial++).toString(36).padStart(4, "0"), type: 0x1406, size: 1, count: 1 });
      if (prop === "getActiveAttrib") return () => ({ name: "a", type: 0x1406, size: 1, count: 1 });
      if (prop === "getUniformLocation") return () => ({ _location: nextSerial++ });
      if (prop === "getAttribLocation") return () => 0;
      if (prop === "getProgramInfoLog") return () => "";
      if (prop === "getShaderInfoLog") return () => "";
      if (prop === "canvas") return canvas;
      if (/^(create|delete)/.test(prop)) return () => ({ _id: nextSerial++ });
      if (prop === "getActiveTexture" || prop === "isContextLost") return () => {};
      if (/^[A-Z][A-Z0-9_]*$/.test(prop)) return constantByName(prop);
      return () => {};
    }
  });

  return gl;
}

const CONSTANTS = {
  TEXTURE_2D: 0x0DE1, TEXTURE_CUBE_MAP: 0x8513, TEXTURE_CUBE_MAP_POSITIVE_X: 0x8515,
  TEXTURE_CUBE_MAP_NEGATIVE_X: 0x8518, TEXTURE_CUBE_MAP_POSITIVE_Y: 0x8516,
  TEXTURE_CUBE_MAP_NEGATIVE_Y: 0x8519, TEXTURE_CUBE_MAP_POSITIVE_Z: 0x8517,
  TEXTURE_CUBE_MAP_NEGATIVE_Z: 0x851A, TEXTURE_2D_ARRAY: 0x8C1A, TEXTURE_3D: 0x8072,
  FRAMEBUFFER: 0x8D40, RENDERBUFFER: 0x8D41, DRAW_FRAMEBUFFER: 0x8C8A, READ_FRAMEBUFFER: 0x8CA8,
  COLOR_ATTACHMENT0: 0x8CE0, COLOR_ATTACHMENT: 0x8CE0, DEPTH_ATTACHMENT: 0x8D00,
  DEPTH_STENCIL_ATTACHMENT: 0x8D20, DEPTH_COMPONENT32F: 0x8CAC, DEPTH_COMPONENT16: 0x81A5,
  DEPTH_COMPONENT: 0x1902, DEPTH_STENCIL: 0x8D48, DEPTH_COMPONENT24: 0x81A6,
  DEPTH32F_STENCIL8: 0x8D69, COLOR: 0x80A8, STENCIL_BUFFER_BIT: 0x00000400,
  COLOR_BUFFER_BIT: 0x00004000, DEPTH_BUFFER_BIT: 0x00000100,
  ONE: 0x8009, ZERO: 0x0000, TEXTURE0: 0x84C0, TEXTURE1: 0x84C1,
  TEXTURE_MIN_LOD: 0x813D, TEXTURE_MAG_LOD: 0x813E,
  TEXTURE_WRAP_S: 0x2802, TEXTURE_WRAP_T: 0x2803, TEXTURE_WRAP_R: 0x807F,
  TEXTURE_COMPARE_MODE: 0x8848, TEXTURE_COMPARE_FUNC: 0x8849,
  TEXTURE_MIN_FILTER: 0x2801, TEXTURE_MAG_FILTER: 0x2800, TEXTURE_MAX_ANISOTROPY_EXT: 0x84FE,
  UNIFORM_BLOCK: 0x8B8C, IMAGE_BUFFER: 0x8C1F,
  ARRAY_BUFFER: 0x8892, ELEMENT_ARRAY_BUFFER: 0x8893, UNIFORM_BUFFER: 0x8A11,
  DYNAMIC_DRAW: 0x88E8, STATIC_DRAW: 0x88E4, STREAM_DRAW: 0x88E0, STREAM_READ: 0x88E6,
  UNSIGNED_BYTE: 0x1401, BYTE: 0x1400, SHORT: 0x1402, UNSIGNED_SHORT: 0x1403,
  INT: 0x1404, UNSIGNED_INT: 0x1405, FLOAT: 0x1406, HALF_FLOAT: 0x140B,
  UNSIGNED_SHORT_5_5_5_1: 0x8033, UNSIGNED_SHORT_4_4_4_4: 0x8032,
  UNSIGNED_INT_5_9_9_9_REV: 0x8D30, UNSIGNED_INT_24_8: 0x8D31,
  RGBA: 0x1908, RGBA8: 0x8056, RGBA16F: 0x881A, RGBA32F: 0x8814, RGBA8UI: 0x8D40,
  RGBA8I: 0x8D45, RGBA32UI: 0x8D44, RGBA32I: 0x8D45, RGBA16UI: 0x8D40, RGBA16I: 0x8D45,
  RGB: 0x1907, RGB8: 0x8056, RGB32F: 0x8814, RGB16F: 0x881A, RGB8UI: 0x8D40,
  RGB8I: 0x8D45, RGB32UI: 0x8D44, RGB32I: 0x8D45, RGB16UI: 0x8D40, RGB16I: 0x8D45,
  RG: 0x8227, RG8: 0x881A, RG32UI: 0x881A, RG32I: 0x881A, RG16UI: 0x881A, RG16I: 0x881A,
  RG8UI: 0x881A, RG8I: 0x881A,
  RED: 0x1903, RED_INTEGER: 0x8D39, R32F: 0x8D70, R16F: 0x8D6A, R8UI: 0x8D39,
  R8I: 0x8D39, R8: 0x881A, R32UI: 0x8D70, R32I: 0x8D70, R16UI: 0x8D6A, R16I: 0x8D6A,
  RG_INTEGER: 0x8230, RGBA_INTEGER: 0x8D41,
  LUMINANCE: 0x1909, LUMINANCE_ALPHA: 0x190A, ALPHA: 0x1906,
  SRGB8_ALPHA8: 0x8C43, SRGB8: 0x8C40, RGBA4: 0x8054, RGB5_A1: 0x8055, RGB9_E5: 0x882E,
  COMPARE_REF_TO_TEXTURE: 0x8848,
  TRIANGLES: 0x0004, LINES: 0x0001, LINE_STRIP: 0x0003, LINE_LOOP: 0x0002, POINTS: 0x0000,
  CULL_FACE: 0x0B44, BACK: 0x0405, FRONT: 0x0404, FRONT_AND_BACK: 0x0408, CCW: 0x0901, CW: 0x0900,
  DEPTH_TEST: 0x0B71, STENCIL_TEST: 0x0B90, BLEND: 0x0BE2, SCISSOR_TEST: 0x0C11,
  VIEWPORT: 0x0BA2, SCISSOR_BOX: 0x0BA1,
  LESS: 0x0201, LEQUAL: 0x0203, EQUAL: 0x0205, GREATER: 0x0207, GEQUAL: 0x020A,
  NOTEQUAL: 0x0209, ALWAYS: 0x0207, NEVER: 0x020B,
  FUNC_ADD: 0x8006, FUNC_SUBTRACT: 0x800A, FUNC_REVERSE_SUBTRACT: 0x800B,
  SRC_ALPHA: 0x0302, SRC_COLOR: 0x0300, DST_COLOR: 0x0306, DST_ALPHA: 0x0305,
  ONE_MINUS_SRC_COLOR: 0x030E, ONE_MINUS_DST_COLOR: 0x030B, ONE_MINUS_SRC_ALPHA: 0x0303,
  ONE_MINUS_DST_ALPHA: 0x0304, ONE_MINUS_CONSTANT_COLOR: 0x030C, ONE_MINUS_CONSTANT_ALPHA: 0x0307,
  CONSTANT_COLOR: 0x8000, CONSTANT_ALPHA: 0x8001, ALWAYS_TRUE: 0x8002,
  SRC_ALPHA_SATURATE: 0x0304, KEEP: 0x0B89,
  LESS_TRANSFER_OP: 0x8002, KEEP_TRANSFER_OP: 0x8003, REPLACE_TRANSFER_OP: 0x8004,
  INVERT_TRANSFER_OP: 0x8005, INCR_WRAP_TRANSFER_OP: 0x8006, DECR_WRAP_TRANSFER_OP: 0x8007,
  INCR_TRANSFER_OP: 0x8008, DECR_TRANSFER_OP: 0x8009,
  DEPTH24_STENCIL8: 0x8D5B, DEPTH_STENCIL_ATTACHMENT: 0x8D20,
  POINT_SIZE: 0x0B56, LINE_WIDTH: 0x0862, LINE_STIPPLE: 0x0C15,
  POLYGON_OFFSET_FILL: 0x803D, POLYGON_MODE: 0x2A00,
  NEAREST: 0x2600, LINEAR: 0x2601, NEAREST_MIPMAP_NEAREST: 0x2700,
  NEAREST_MIPMAP_LINEAR: 0x2701, LINEAR_MIPMAP_NEAREST: 0x2702, LINEAR_MIPMAP_LINEAR: 0x2703,
  CLAMP_TO_EDGE: 0x812F, MIRRORED_REPEAT: 0x8370, REPEAT: 0x8000, CLAMP_TO_BORDER: 0x8863,
  MIN: 0x80FF, MAX: 0x80FF,
  SAMPLER_2D_SHADOW: 0x8C1E, COMPILE_STATUS: 0x8B81, LINK_STATUS: 0x8B82, VALIDATE_STATUS: 0x8B83,
  ACTIVE_UNIFORMS: 0x8B86, ACTIVE_ATTRIBUTES: 0x8B89,
  PIXEL_PACK_BUFFER: 0x88E5, UNPACK_SKIP_ROWS: 0x0CF2, UNPACK_SKIP_PIXELS: 0x0CF3,
  UNPACK_SKIP_IMAGES: 0x0CFA, UNPACK_ROW_LENGTH: 0x0CF5, UNPACK_PREMULTIPLY_ALPHA_WEBGL: 0x9240,
  UNPACK_IMAGE_HEIGHT: 0x0CFE, UNPACK_FLIP_Y_WEBGL: 0x9241, UNPACK_ALIGNMENT: 0x0CF6,
  UNPACK_COLORSPACE_CONVERSION_WEBGL: 0x8E51, UNPACK_DONT_CARE: 0x0000,
  WAIT_FAILED: 0x8866, TIMEOUT_EXPIRED: 0x8867,
  SYNC_GPU_COMMANDS_COMPLETE: 0x8865, SYNC_FLUSH_COMMANDS_BIT: 0x00000400,
  COMPLETION_STATUS_KHR: 0x91B1,
  BROWSER_DEFAULT_WEBGL: 0x0000, DEPTH_STENCIL_ATTACHMENT: 0x8D20,
  COLOR_ATTACHMENT0: 0x8CE0, FRAMEBUFFER_EXT: 0x8D40, RENDERBUFFER_EXT: 0x8D41,
  LUMINANCE_FORMAT: 0x1909, ALPHA_FORMAT: 0x1906, RG_FORMAT: 0x8227, RGBA_FORMAT: 0x1908,
  RGB_FORMAT: 0x1907, LUMINANCE_ALPHA_FORMAT: 0x190A, RGB_S3TC_DXT1_EXT: 0x83F0,
  RGBA_S3TC_DXT1_EXT: 0x83F1, RGB_INTEGER: 0x8D40,
  MAX_COMBINED_TEXTURE_IMAGE_UNITS: 0x8B4D, MAX_TEXTURE_IMAGE_UNITS: 0x8872,
  MAX_TEXTURE_SIZE: 0x0D33, MAX_CUBE_MAP_TEXTURE_SIZE: 0x851C, MAX_VERTEX_ATTRIBS: 0x8869,
  MAX_VERTEX_UNIFORM_VECTORS: 0x8B5A, MAX_VERTEX_TEXTURE_IMAGE_UNITS: 0x8B4E,
  MAX_VARYING_VECTORS: 0x8B53, MAX_FRAGMENT_UNIFORM_VECTORS: 0x8B5E, MAX_SAMPLES: 0x8D33,
  MAX_UNIFORM_BUFFER_BINDINGS: 0x864C, VERSION: 0x1F01, SCISSOR_BOX: 0x0BA1,
  VIEWPORT: 0x0BA2, IMPLEMENTATION_COLOR_READ_FORMAT: 0x888B, IMPLEMENTATION_COLOR_READ_TYPE: 0x888C,
  MAX_TEXTURE_MAX_ANISOTROPY_EXT: 0x84FE, VERTEX_SHADER: 0x8B31, FRAGMENT_SHADER: 0x8B30,
  GEOMETRY_SHADER: 0x8DD4, COMPUTE_SHADER: 0x91B9, HIGH_FLOAT: 0x140A, MEDIUM_FLOAT: 0x140B,
  LOW_FLOAT: 0x140C, HIGH_INT: 0x8866, MEDIUM_INT: 0x8867, LOW_INT: 0x8868,
  ACTIVE_UNIFORMS: 0x8B86, ACTIVE_ATTRIBUTES: 0x8B89, COMPLETION_STATUS_KHR: 0x91B1,
  CLEAR_COLOR: 0x0B19, CLEAR_DEPTH: 0x0B1A, CLEAR_STENCIL: 0x0B1C, CLEAR_COLOR_MASK: 0x0B1E,
  DEPTH_STENCIL_ATTACHMENT: 0x8D20, COLOR_ATTACHMENT0_NV: 0x0000,
  COMPRESSED_RGB_S3TC_DXT1_EXT: 0x83F0, COMPRESSED_RGBA_S3TC_DXT1_EXT: 0x83F1,
  COMPRESSED_RGBA_S3TC_DXT3_EXT: 0x83F2, COMPRESSED_RGBA_S3TC_DXT5_EXT: 0x83F3,
  COMPRESSED_SRGB_S3TC_DXT1_EXT: 0x8D42, COMPRESSED_SRGB_ALPHA_S3TC_DXT3_EXT: 0x8D42,
  COMPRESSED_SRGB_ALPHA_S3TC_DXT5_EXT: 0x8D42, COMPRESSED_SRGB_ALPHA_S3TC_DXT1_EXT: 0x8D42,
  SRGB8_ALPHA8_EXT: 0x8C43, TEXTURE_2D_ARRAY_COMPARE_MODE: 0x0000, MAX_TEXTURE_UNITS: 0x8872,
  COMPRESSED_EXT: 0x0000, VENDOR: 0x1F00, RENDERER: 0x1F01, VERSION_EXT: 0x0000,
  DEPTH_COMPONENT32F_NV: 0x8CAC, DEPTH_COMPONENT32F: 0x8CAC,
  LINE_STRIP_EXT: 0x0003,
  MAX_TEXTURE_UNITS_EXT: 0x8872, RENDERBUFFER_EXT: 0x8D41, EXT_TEXTURE_COMPRESSION_ETC2: 0x0000,
  SRGB8_ALPHA8_EXT: 0x8C43, EXT_TEXTURE_FILTER_ANISOTROPY_EXT: 0x84FE,
  EXT_COLOR_BUFFER_FLOAT: 0x0000, EXT_color_buffer_half_float: 0x0000,
};

// Extensions the renderer treats as present (they guard HalfFloat
// render targets, which the reflection pass uses). Anything else is
// reported as absent, which is honest for a stub.
const EXTENSIONS = new Map([
  ["EXT_color_buffer_float", {}],
  ["EXT_color_buffer_half_float", {}],
]);

export function createFakeCanvas(width = 800, height = 600) {
  const listeners = new Map();
  const canvas = {
    width,
    height,
    style: {},
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type);
      if (!arr) return;
      const i = arr.indexOf(fn);
      if (i !== -1) arr.splice(i, 1);
    },
    click() {
      for (const fn of [...(listeners.get("click") ?? [])]) fn({ type: "click" });
    },
    dispatch(type, event = {}) {
      for (const fn of [...(listeners.get(type) ?? [])]) {
        fn(Object.assign({ type }, event));
      }
    },
    setAttribute() {},
    hasAttribute() { return false; },
    getContext() { return createFakeGl(canvas); },
  };
  return canvas;
}

export function createFakeDocument(rootCanvas) {
  const byId = new Map([["scene", rootCanvas]]);
  return {
    documentElement: { style: {} },
    body: { style: {}, children: [] },
    getElementById(id) { return byId.get(id) ?? null; },
    createElement(tag) {
      return {
        tagName: String(tag).toLowerCase(),
        children: [],
        style: {},
        textContent: "",
        appendChild(child) { this.children.push(child); return child; },
        setAttribute() {},
        addEventListener() {},
        removeEventListener() {},
      };
    },
  };
}
