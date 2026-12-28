Shared rules: `STANDARDS.md` (platform, freedom of means, design direction §2, finished-product standard §4).
Graphics: image assets may be generated with asset-forge (ComfyUI backend; prefer the MiniMax model) or taken from licensed external sources under `STANDARDS.md` §3. The designer chooses which visuals are generated or sourced assets and which are made in code.

Build an interactive 3D hardware showcase and thermal airflow visualizer in TypeScript using Three.js, featuring a detailed dual/triple-fan flagship graphics card on a studio display stand.

1. Architecture & Decoupled State
- Separate scene state/simulation logic (`src/sim/thermalModel.ts` and `src/sim/cameraPresets.ts`) from Three.js mesh builders (`src/meshes/`) and the WebGL render loop (`src/renderer/`).
- All thermal calculations, fan RPM curves, exploded-view interpolation math, and preset transitions must be pure TypeScript modules covered by unit tests.

2. 3D Geometry (`src/meshes/`)
- Construct a detailed GPU assembly using Three.js geometries and PBR materials (`MeshStandardMaterial` / `MeshPhysicalMaterial`):
  - Backplate with brushed metal finish, cutouts, and mounting screws.
  - PCB with gold PCIe edge connector fingers, SMD capacitor arrays, GPU die package, VRAM chips, and 12V-2x6 power header.
  - Dense aluminum heatsink fin stack with copper heatpipes passing through the fins.
  - Sculpted outer shroud with 3 axial fans (curved blades, hub badges) and addressable RGB accent light strips.
  - IO bracket with DisplayPort/HDMI ports and ventilation slots.

3. Interactive Modes & Physics Simulation
- **Exploded View Slider & Toggle:** Smoothly interpolate component groups (backplate, PCB, heatsink, shroud, fans) along vertical/exploded axes with optional floating callout labels pointing to each subsystem.
- **Thermal & Load Simulator:** User-controlled GPU workload slider (Idle 0% to Full Load 100%) and ambient room temperature (15°C–40°C). Compute realistic core/memory temperatures and PWM fan RPM curves over time; tie fan blade angular velocity directly to live RPM.
- **Airflow Particle Visualizer:** Toggleable particle system showing cool intake air (blue) entering through the axial fans and heated exhaust air (orange/red) exiting through the fin stack and IO bracket, scaling velocity and color with live thermal state.
- **RGB Lighting Controller:** Modes for Static Color, Rainbow Wave, Breathing, and Temperature-Reactive (shifting green → amber → red based on GPU core temp).

4. Camera & Studio Environment
- OrbitControls with damping, zoom limits, and smooth animated transitions between camera presets: `Hero 3/4`, `PCB & Die Close-up`, `Heatsink Profile`, and `IO Bracket`.
- Studio lighting rig with key/fill/rim lights, shadow mapping, and a subtle dark reflective pedestal.

5. Verification & Checks
- Unit tests verifying thermal convergence math, fan PWM curve clamping, exploded-view coordinate interpolation bounds, and RGB color mapping.
- Headless scene-graph instantiation test (verifying mesh hierarchy, disposal/cleanup without memory leaks, and zero TypeScript errors).


6. Look, motion and sound

The design direction follows `STANDARDS.md` §2. For this product it must
also cover:

- The mood of a studio product shot: materials, reflections, ambience.
- One palette per scene or display mode (for example the thermal scale
  and the exploded-view accents); the pedestal and room recede, the
  hardware pops.
- The light rig and the material finish.
- Motion for fan spin-up, the exploded view and thermal transitions.


## Reference images
The look to reach is in `design/references/3d-animation/` (read its
`README.md`). These images are for comparison only: never load or ship
them.

| View | Target (the look to reach) |
|---|---|
| Hero 3/4 preset | `target-hero.jpg` |
| PCB & die close-up | `target-closeup.jpg` |
| exploded view | `target-exploded.jpg` |
| airflow visualizer | `target-airflow.jpg` |

Each capture of these views is compared with its target. A target listed
in the folder's `PLACEHOLDERS` file is not made yet: judge that view by
the PRD's words alone.

## Finished product (`STANDARDS.md` §4)
This product must be a **finished product**, not only a working feature set: it meets `STANDARDS.md` §4 (start screen, pause menu, help, settings, exit link, complete experience and input quality). Where this PRD excludes a feature, §4 still applies.

- **Kind:** a showcase (no win state). The start screen says what the user is looking at and what to try (orbit, explode, airflow).
- **Pause menu (`Esc`):** Resume, Reset view, Help, Settings, Exit. Pausing stops the fans, the airflow and the camera motion.
- **Playable:** from the start screen, a user can orbit the model, use each mode and each preset, and reset the view, with no page reload.
- **Help:** every camera control (mouse, touch, keys), each mode and each preset.
- **Settings:** render quality (shadows, bloom, particle count), reduced motion, sound if there is any.
