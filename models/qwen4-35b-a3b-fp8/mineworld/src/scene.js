// scene.js — renderer, sky, fog, lights and the post chain (ticket 304).
//
// Follows the threejs-oneshot skill: Sky add-on (§3), distance fog in the
// horizon colour (§4), one warm key light with soft shadows plus one
// hemisphere fill (§5), the fixed composer order render → bloom → output
// → vignette (§11), PCFShadowMap and sRGB output (§2). Every tuning number
// lives in SCENE_TUNING (scene-tuning.js); every colour is read from the token file.

import * as THREE from "three";
import { Sky } from "three/addons/objects/Sky.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { SCENE_TUNING } from "./scene-tuning.js";

export function createStage(canvas, tokens) {
  const T = SCENE_TUNING;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false, // the composer anti-aliases with samples: 4 (§2)
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // Hue-preserving highlight rolloff instead of a built-in operator
  // (ticket 304 review round 2, look 8). Measured across all five
  // operators at three exposures: every one desaturated the sun-side sky
  // to milky white (burn corner min channel 229-245) because their
  // highlight rolloffs pull bright blues to grey. A luminance Reinhard
  // scaled uniformly across channels keeps hue at any radiance; the
  // rolloff pass below is the tone mapper, OutputPass only encodes sRGB.
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // not PCFSoftShadowMap (deprecated)
  renderer.setClearColor(new THREE.Color(tokens["--color-haze"]));
  // The draw-call hook counts the whole frame, so autoReset stays off and
  // the loop resets info by hand each frame (ticket 304).
  renderer.info.autoReset = false;

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(
    T.cameraFov,
    innerWidth / innerHeight,
    T.cameraNear,
    T.cameraFar,
  );
  camera.position.set(...T.cameraPosition);
  camera.lookAt(...T.cameraTarget);

  // --- Sky (§3) -----------------------------------------------------------
  const sky = new Sky();
  sky.scale.setScalar(10000);
  const su = sky.material.uniforms;
  su.turbidity.value = T.turbidity;
  su.rayleigh.value = T.rayleigh;
  su.mieCoefficient.value = T.mie;
  su.mieDirectionalG.value = T.mieG;
  su.cloudScale.value = T.cloudScale;
  su.cloudCoverage.value = T.cloudCoverage;
  su.cloudDensity.value = T.cloudDensity;
  su.cloudElevation.value = T.cloudElevation;

  const sunDir = new THREE.Vector3().setFromSphericalCoords(
    1,
    THREE.MathUtils.degToRad(90 - T.sunElevation),
    THREE.MathUtils.degToRad(T.sunAzimuth),
  );
  su.sunPosition.value.copy(sunDir);
  scene.add(sky);

  // Environment light: a copy of the sky without the sun disc, baked once.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envSky = new Sky();
  envSky.scale.setScalar(10000);
  envSky.material.uniforms = THREE.UniformsUtils.clone(sky.material.uniforms);
  envSky.material.uniforms.showSunDisc.value = 0;
  envScene.add(envSky);
  scene.environment = pmrem.fromScene(envScene).texture;
  scene.environmentIntensity = T.environmentIntensity;
  pmrem.dispose();

  // Fog colour = the sky's own horizon radiance, sampled once (review round
  // 3, fixes 1 and 7). A fog colour taken from the token leaves a hard grey
  // seam where the fogged rim meets the sky band behind it: the token is an
  // sRGB design value, the sky band is radiance several times brighter.
  // Reading the sky through a small float target before the post chain gives
  // the same linear radiance the composer later tones, so melted terrain
  // lands exactly on the sky. Rows 20..39 of 64 straddle the horizon line
  // (-10 deg to +6 deg), the band the rim silhouettes sit in; every column,
  // so the mean covers the view's whole azimuth range. If a driver refuses
  // float targets the horizon token stays, the old but honest fallback.
  function sampleSkyHorizon() {
    const target = new THREE.WebGLRenderTarget(32, 64, { type: THREE.FloatType });
    const buf = new Float32Array(32 * 64 * 4);
    const sampleCam = new THREE.PerspectiveCamera(50, 0.5, 0.1, 1000);
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    dir.y = 0;
    if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
    dir.normalize();
    sampleCam.position.copy(camera.position);
    sampleCam.lookAt(
      camera.position.x + dir.x,
      camera.position.y,
      camera.position.z + dir.z,
    );
    sampleCam.updateMatrixWorld();
    try {
      renderer.setRenderTarget(target);
      renderer.render(scene, sampleCam);
      renderer.readRenderTargetPixels(target, 0, 0, 32, 64, buf);
      renderer.setRenderTarget(null);
      let r = 0,
        g = 0,
        b = 0,
        n = 0;
      for (let y = 20; y <= 39; y++) {
        for (let x = 0; x < 32; x++) {
          const i = (y * 32 + x) * 4;
          r += buf[i];
          g += buf[i + 1];
          b += buf[i + 2];
          n++;
        }
      }
      return new THREE.Color(r / n, g / n, b / n);
    } catch {
      renderer.setRenderTarget(null);
      return new THREE.Color(tokens["--color-haze"]);
    } finally {
      target.dispose();
    }
  }
  scene.fog = new THREE.Fog(sampleSkyHorizon(), T.fogNear, T.fogFar);

  // --- Lights (§5): one warm key with shadows, one hemisphere fill -------
  const key = new THREE.DirectionalLight(new THREE.Color(tokens["--color-sun"]), T.sunIntensity);
  key.castShadow = true;
  key.shadow.mapSize.set(T.shadowMapSize, T.shadowMapSize);
  key.shadow.camera.left = -T.shadowExtent;
  key.shadow.camera.right = T.shadowExtent;
  key.shadow.camera.top = T.shadowExtent;
  key.shadow.camera.bottom = -T.shadowExtent;
  key.shadow.camera.near = T.shadowNear;
  key.shadow.camera.far = T.shadowFar;
  // Acne control on flat tops under a low sun: the normal bias clears the
  // shadow texel (extent 36 over 2048 = 0.035 world units) by a good
  // margin, so grazing terrace steps stop marching acne triangles (review
  // round 4, residual 1).
  key.shadow.bias = -0.0005;
  key.shadow.normalBias = 0.06;
  const center = new THREE.Vector3(...T.worldCenter);
  key.target.position.copy(center);
  key.position.copy(center).addScaledVector(sunDir, 200);
  scene.add(key, key.target);

  // The fill sky is the token fill; the bounce comes off the dirt, dimmed.
  const hemi = new THREE.HemisphereLight(
    new THREE.Color(tokens["--color-fill"]),
    new THREE.Color(tokens["--color-dirt"]).multiplyScalar(0.7),
    T.hemiIntensity,
  );
  scene.add(hemi);

  // --- Post chain (§11): render → bloom → output → vignette ---------------
  const target = new THREE.WebGLRenderTarget(innerWidth, innerHeight, {
    type: THREE.HalfFloatType,
    samples: 4, // HDR + anti-aliasing in the composer (§2)
  });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(
    new THREE.Vector2(innerWidth, innerHeight),
    T.bloomStrength,
    T.bloomRadius,
    T.bloomThresholdDivisor / T.exposure,
  );
  composer.addPass(bloom);
  // Hue-preserving rolloff (see the renderer comment): compresses HDR
  // luminance with Reinhard, scaling every channel by the same factor so
  // bright skies stay blue and lit dirt stays warm instead of washing to
  // white. Exposure enters here because the built-in operator is off.
  composer.addPass(
    new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        uExposure: { value: T.exposure },
      },
      vertexShader:
        "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader:
        "uniform sampler2D tDiffuse; uniform float uExposure; varying vec2 vUv;\n" +
        "void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb * uExposure;\n" +
        " float L = dot(c, vec3(0.2126, 0.7152, 0.0722));\n" +
        " float Lc = L / (1.0 + L);\n" +
        " vec3 o = c * (Lc / max(L, 1e-4));\n" +
        " gl_FragColor = vec4(o, 1.0); }",
    }),
  );
  composer.addPass(new OutputPass());
  composer.addPass(
    new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        uStrength: { value: T.vignetteStrength },
        uSize: { value: T.vignetteSize },
      },
      vertexShader:
        "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader:
        "uniform sampler2D tDiffuse; uniform float uStrength, uSize; varying vec2 vUv;\n" +
        "void main(){ vec4 c = texture2D(tDiffuse, vUv); float d = distance(vUv, vec2(0.5));\n" +
        "c.rgb *= mix(1.0, smoothstep(uSize, uSize - 0.45, d), uStrength); gl_FragColor = c; }",
    }),
  );

  // --- Resize (§11): one handler covers window resize and full screen ----
  // The browser fires the resize event when entering and leaving full
  // screen; both events land on this same handler.
  function handleResize() {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(innerWidth, innerHeight);
    composer.setSize(innerWidth, innerHeight);
  }
  addEventListener("resize", handleResize);
  addEventListener("fullscreenchange", handleResize);

  // hemi rides along for the tuning and inspection hook (main.js);
  // handleResize stays internal — the listeners above own it (nit 12).
  return { renderer, scene, camera, sky, key, hemi, composer };
}