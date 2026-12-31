import * as T from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { riggedCharacter } from './cloud-lantern-pilgrim-3d/rig.js';
import { palette, canvas as makeCanvas, texture as makeTexture } from './cloud-lantern-pilgrim-3d/materials.js';
import { WindSimulation } from './cloud-lantern-pilgrim-3d/physics.js';
import { strikePoint } from './cloud-lantern-pilgrim-3d/prop.js';
import { combo, durations, slamFlight } from './cloud-lantern-pilgrim-3d/motions.js';

export const PILGRIM_SCALE = 0.00175;
export const PILGRIM_SPAWN = Object.freeze({
  x: 5.55,
  z: 12.2,
  yaw: 2.51, // Face along the path, leaving a clear lane for the forward leap.
});

const CHAR_RADIUS = 0.28;
const MAX_ROCK_STEP_UP = 0.32;
const DEEP_WATER_CROUCH_LIMIT = 0.36;
const WALK_SPEED = 2.38;
const RUN_SPEED = 5.15;
const STREAM_SPEED = 0.56;
const JUMP_RELEASE = 0.223;
const JUMP_TOUCH = 0.737;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const sat = (x) => Math.max(0, Math.min(1, x));
const smooth01 = (x) => {
  const t = sat(x);
  return t * t * (3 - 2 * t);
};

function shortestAngleDelta(from, to) {
  let d = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

const MASS_PROFILES = {
  light: { stiff: 15.5, damp: 3.25, gain: 1.26, gravityGain: 0.82, waveGain: 1.24, crossGain: 1.22, speedMul: 1.26 },
  medium: { stiff: 10.4, damp: 2.95, gain: 1.0, gravityGain: 1.0, waveGain: 1.0, crossGain: 1.0, speedMul: 1.0 },
  heavy: { stiff: 6.6, damp: 2.45, gain: 0.86, gravityGain: 1.18, waveGain: 0.88, crossGain: 0.86, speedMul: 0.84 },
};
const MASS_KEYS = Object.keys(MASS_PROFILES);

function stepSpring(st, target, stiff, damp, dt) {
  const acc = (target - st.x) * stiff - st.v * damp;
  st.v += acc * dt;
  st.x += st.v * dt;
}

// Couples the Autumn Crossing world wind field + Galilean relative fluid drag (U_stream - V_actor) +
// character heading/turn inertia into the Pilgrim's local (+Z forward, +X left) cloth solver.
class FieldCoupledWind extends WindSimulation {
  constructor() {
    super('breeze');
    this.externalSample = null;
    this.charYaw = PILGRIM_SPAWN.yaw;
    this.yawRate = 0;
    this.yawAccel = 0;
    this.submergeRatio = 0;
    this.fluidRelLocalX = 0;
    this.fluidRelLocalZ = 0;
    this.lastWorldGust = 0;
  }

  setContext({
    sample,
    charYaw,
    yawRate,
    yawAccel = 0,
    submergeRatio = 0,
    fluidRelLocalX = 0,
    fluidRelLocalZ = 0,
  }) {
    this.externalSample = sample || null;
    this.charYaw = charYaw;
    this.yawRate = yawRate || 0;
    this.yawAccel = yawAccel || 0;
    this.submergeRatio = submergeRatio;
    this.fluidRelLocalX = fluidRelLocalX;
    this.fluidRelLocalZ = fluidRelLocalZ;
  }

  step(dt) {
    if (!(dt > 0 && Number.isFinite(dt))) return;
    if (!this.externalSample) {
      super.step(dt);
      return;
    }

    const s = this.externalSample;
    const sub = Math.max(1, Math.ceil(dt * 180));
    const h = dt / sub;

    const gustRise = Math.max(0, s.gust - this.lastWorldGust);
    this.lastWorldGust = lerp(this.lastWorldGust, s.gust, Math.min(1, dt * 4.5));
    if (gustRise > 0.14 && s.strength > 0.05) {
      this.gustVel += gustRise * s.strength * 2.2;
      this.gustEnergy = Math.min(1.5, this.gustEnergy + gustRise * s.strength * 0.25);
    }

    const effMag = s.strength * (0.32 * s.gustEnv + 1.04 * s.gust);
    const wx = s.dirX * effMag;
    const wz = s.dirZ * effMag;

    const cosY = Math.cos(this.charYaw);
    const sinY = Math.sin(this.charYaw);
    const localAirX = wx * cosY - wz * sinY;
    const localAirZ = wx * sinY + wz * cosY;

    // Galilean relative water drag (U_stream - V_actor) projected into character local frame
    const waterPullX = this.fluidRelLocalX * this.submergeRatio * 0.78;
    const waterPullZ = this.fluidRelLocalZ * this.submergeRatio * 0.78;

    const headwind = Math.max(0, -(localAirZ + waterPullZ));
    const spinEnergy = Math.min(0.42, Math.abs(this.yawRate) * 0.055);
    const ambientTurbulence = effMag * 0.24 + this.submergeRatio * 0.18 + spinEnergy;
    const baseWind = headwind * 0.92 + ambientTurbulence;
    const turnCross = clamp(-this.yawRate * 0.21 - this.yawAccel * 0.015, -1.12, 1.12);
    const waterDampMul = 1 + this.submergeRatio * 1.05;

    for (let i = 0; i < sub; i++) {
      this.time += h;
      const t = this.time;

      const gAcc = -5.8 * this.gustEnergy - 3.1 * this.gustVel;
      this.gustVel += gAcc * h;
      this.gustEnergy = Math.max(0, this.gustEnergy + this.gustVel * h);

      const ripple = 0.5 * Math.sin(t * 1.67 + 0.2) + 0.32 * Math.sin(t * 2.83 + 1.1) + 0.18 * Math.cos(t * 4.15 - 0.7);
      const targetWind = Math.max(
        0,
        baseWind + (s.strength > 0.02 ? 0.08 * s.strength * ripple : 0) + this.gustEnergy * 0.75
      );
      const swirl = (s.eddy - 0.5) * 0.28 * effMag + 0.1 * effMag * Math.sin(t * 1.37 + 0.4);
      const targetCross = clamp(localAirX * 1.08 + waterPullX + swirl + turnCross, -1.55, 1.55);

      this.dirAngle = Math.atan2(localAirX + waterPullX, Math.max(0.15, -(localAirZ + waterPullZ) + 0.35)) * 0.55;
      this.windLevel = lerp(this.windLevel, targetWind, Math.min(1, h * 6.0));
      this.crossLevel = lerp(this.crossLevel, targetCross, Math.min(1, h * 5.2));

      this.hoverY = Math.sin(t * 1.41);
      this.hoverVel = 1.41 * Math.cos(t * 1.41);
      this.hoverAcc = -1.41 * 1.41 * this.hoverY;

      const gravityBias = lerp(0.95, -0.22, sat(effMag / 1.65));
      const waveBase = lerp(0.32, 1.18, sat(effMag / 1.55));
      const speedScale = lerp(0.68, 1.48, sat(effMag / 1.55)) * (1 - 0.3 * this.submergeRatio);

      for (const key of MASS_KEYS) {
        const prof = MASS_PROFILES[key];
        const layer = this.layers[key];
        const damp = prof.damp * waterDampMul;
        const wTarget = targetWind * prof.gain;
        const gTarget = clamp(
          (gravityBias + 0.2 * (1 - sat(targetWind)) - 0.48 * Math.max(0, targetWind - 0.35)) * prof.gravityGain,
          -0.48,
          1.15
        );
        const waveTarget = (waveBase * 0.42 + sat(targetWind * 0.82) * 1.05 + this.gustEnergy * 0.72) * prof.waveGain;

        stepSpring(layer.drift, wTarget, prof.stiff, damp, h);
        stepSpring(layer.gravity, gTarget, prof.stiff * 0.72, damp * 1.12, h);
        stepSpring(layer.cross, targetCross * prof.crossGain, prof.stiff * 0.85, damp * 0.96, h);
        stepSpring(layer.waveAmp, waveTarget, prof.stiff * 0.9, damp, h);
        layer.phase += h * (1.1 + 1.5 * sat(this.windLevel * 0.75) + 0.82 * this.gustEnergy) * speedScale * prof.speedMul;
      }
      this.wavePhase = this.layers.medium.phase;
    }
  }
}

function buildContactShadowTexture() {
  const ctx = makeCanvas(256);
  const grad = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, 'rgba(64, 38, 28, 0.62)');
  grad.addColorStop(0.42, 'rgba(76, 45, 32, 0.34)');
  grad.addColorStop(1, 'rgba(84, 50, 36, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  return makeTexture(ctx);
}

function recomputeIndexedNormals(geo) {
  const index = geo.index;
  if (!index) {
    geo.computeVertexNormals();
    return;
  }
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const p = pos.array;
  const n = norm.array;
  const idx = index.array;
  n.fill(0);
  for (let i = 0; i < idx.length; i += 3) {
    const a = 3 * idx[i];
    const b = 3 * idx[i + 1];
    const c = 3 * idx[i + 2];
    const ux = p[b] - p[a];
    const uy = p[b + 1] - p[a + 1];
    const uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a];
    const vy = p[c + 1] - p[a + 1];
    const vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    n[a] += nx;
    n[a + 1] += ny;
    n[a + 2] += nz;
    n[b] += nx;
    n[b + 1] += ny;
    n[b + 2] += nz;
    n[c] += nx;
    n[c + 1] += ny;
    n[c + 2] += nz;
  }
  for (let i = 0; i < n.length; i += 3) {
    const inv = 1 / (Math.hypot(n[i], n[i + 1], n[i + 2]) || 1);
    n[i] *= inv;
    n[i + 1] *= inv;
    n[i + 2] *= inv;
  }
  norm.needsUpdate = true;
}

export function createPilgrim({
  scene,
  renderer,
  getHeight,
  getDeck,
  getLane,
  river,
  width,
  colliders = { boxes: [], segments: [], circles: [] },
  wind = null,
  stoneRegistry = null,
  riceInteraction = null,
  waterEffects = null,
}) {
  const pmrem = new T.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const envRT = pmrem.fromScene(room, 0.03);
  room.dispose();
  pmrem.dispose();

  const m = palette();
  m.sun.value = 0.62;

  const wetUniforms = {
    uWetHeight: { value: 0 },
    uWetness: { value: 0 },
    uActorGroundY: { value: 0 },
  };
  const nearFadeUniform = { value: 1 };
  const silhouetteUniforms = {
    uSilhouetteStrength: { value: 0 },
  };
  const wettableKeys = new Set([
    'boot',
    'strap',
    'sole',
    'obsidian',
    'linen',
    'tunic',
    'fold',
    'sash',
    'indigo',
    'mantle',
  ]);

  const metallicKeys = new Set(['gold', 'edge', 'brass', 'bronze', 'thread', 'crystal']);
  for (const [key, mat] of Object.entries(m)) {
    if (!mat || !mat.isMaterial || mat.isMeshBasicMaterial) continue;
    mat.envMap = envRT.texture;
    mat.envMapIntensity = metallicKeys.has(key) ? 1.15 : 0.26;

    if (!mat.transparent) {
      mat.stencilWrite = true;
      mat.stencilRef = 2;
      mat.stencilFunc = T.AlwaysStencilFunc;
      mat.stencilZPass = T.ReplaceStencilOp;
    }

    const isWettable = wettableKeys.has(key);
    const prevCompile = mat.onBeforeCompile;
    const prevKey = mat.customProgramCacheKey;
    mat.customProgramCacheKey = () =>
      (prevKey ? prevKey.call(mat) : key) + (isWettable ? '+wetline+nearfade' : '+nearfade');
    mat.onBeforeCompile = (shader, rdr) => {
      if (prevCompile) prevCompile.call(mat, shader, rdr);
      shader.uniforms.uCharNearAlpha = nearFadeUniform;
      shader.fragmentShader =
        'uniform float uCharNearAlpha;\n' +
        shader.fragmentShader.replace(
          '#include <clipping_planes_fragment>',
          `#include <clipping_planes_fragment>
          if (uCharNearAlpha < 0.995) {
            float charIgn = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
            if (charIgn >= uCharNearAlpha) discard;
          }`
        );

      if (isWettable) {
        shader.uniforms.uWetHeight = wetUniforms.uWetHeight;
        shader.uniforms.uWetness = wetUniforms.uWetness;
        shader.uniforms.uActorGroundY = wetUniforms.uActorGroundY;
        shader.vertexShader =
          'uniform float uActorGroundY;\nvarying float vWetH;\n' +
          shader.vertexShader.replace(
            '#include <project_vertex>',
            `#include <project_vertex>\nvWetH = (modelMatrix * vec4(transformed, 1.0)).y - uActorGroundY;`
          );
        shader.fragmentShader =
          'uniform float uWetHeight;\nuniform float uWetness;\nvarying float vWetH;\n' +
          shader.fragmentShader.replace(
            '#include <opaque_fragment>',
            `if (uWetness > 0.004) {
              float wetBand = (1.0 - smoothstep(uWetHeight - 0.045, uWetHeight + 0.032, vWetH)) * uWetness;
              outgoingLight *= mix(vec3(1.0), vec3(0.53, 0.58, 0.65), wetBand * 0.88);
            }
            #include <opaque_fragment>`
          );
      }
    };
    mat.needsUpdate = true;
  }

  const coupledWind = new FieldCoupledWind();
  const rig = riggedCharacter(m, 'stand', coupledWind);

  let lanternLight = null;
  const buoyantClothMeshes = [];
  const solidSilhouetteTargets = [];
  rig.root.traverse((o) => {
    if (o.isPointLight) {
      o.color.setHex(0xffb94e);
      o.intensity = 1.65;
      o.distance = 6.2;
      o.decay = 2;
      lanternLight = o;
    }
    if (o.isMesh && o.material && !o.material.transparent && !o.material.isMeshBasicMaterial) {
      solidSilhouetteTargets.push(o);
    }
    if (o.isMesh && (o.userData.fabric === 'cape' || o.userData.fabric === 'skirt')) {
      const parentName = o.parent?.name || '';
      const isLowerLayer =
        o.material === m.lining ||
        o.material === m.edge ||
        parentName.includes('organza') ||
        parentName.includes('Lower');
      buoyantClothMeshes.push({
        mesh: o,
        fabric: o.userData.fabric,
        isLowerLayer,
      });
    }
  });

  // Cloud-Lantern warm-gold Fresnel rim silhouette (draws ONLY behind stencilRef=1 solid terrain/outcrops;
  // excludes rice, water, dithered trees/houses, and character self-occlusion!)
  const silhouetteMat = new T.ShaderMaterial({
    uniforms: silhouetteUniforms,
    vertexShader: `
      varying vec3 vSilNormal;
      varying vec3 vSilViewDir;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vSilNormal = normalize(normalMatrix * normal);
        vSilViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uSilhouetteStrength;
      varying vec3 vSilNormal;
      varying vec3 vSilViewDir;
      void main() {
        if (uSilhouetteStrength <= 0.005) discard;
        float ndv = clamp(abs(dot(normalize(vSilNormal), normalize(vSilViewDir))), 0.0, 1.0);
        float rim = pow(1.0 - ndv, 2.35);
        vec3 coreCol = vec3(0.26, 0.17, 0.14);
        vec3 rimCol = vec3(1.18, 0.98, 0.58);
        vec3 col = mix(coreCol, rimCol, smoothstep(0.10, 0.86, rim));
        float alpha = uSilhouetteStrength * mix(0.26, 0.78, smoothstep(0.12, 0.92, rim));
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthTest: true,
    depthFunc: T.GreaterDepth,
    depthWrite: false,
    side: T.FrontSide,
    stencilWrite: true,
    stencilFunc: T.EqualStencilFunc,
    stencilRef: 1,
    stencilFail: T.KeepStencilOp,
    stencilZFail: T.KeepStencilOp,
    stencilZPass: T.ZeroStencilOp,
  });

  for (const targetMesh of solidSilhouetteTargets) {
    const silMesh = new T.Mesh(targetMesh.geometry, silhouetteMat);
    silMesh.name = 'PilgrimTerrainSilhouette';
    silMesh.castShadow = false;
    silMesh.receiveShadow = false;
    silMesh.renderOrder = 6;
    targetMesh.add(silMesh);
  }

  const actor = new T.Group();
  actor.name = 'Cloud-Lantern Pilgrim';
  actor.scale.setScalar(PILGRIM_SCALE);
  actor.add(rig.root);

  const contactTex = buildContactShadowTexture();
  const footShadows = ['L', 'R'].map(() => {
    const mat = new T.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const plane = new T.Mesh(new T.PlaneGeometry(1, 1), mat);
    plane.rotation.x = -Math.PI / 2;
    plane.position.y = 1.2;
    plane.renderOrder = 2;
    rig.root.add(plane);
    return plane;
  });

  scene.add(actor);

  const streamFlowAt = (z) => {
    const slope = (river(z + 0.1) - river(z - 0.1)) / 0.2;
    const inv = 1 / Math.hypot(slope, 1);
    return { tx: slope * inv, tz: inv };
  };

  const isInStreamChannel = (x, z) => Math.abs(x - river(z)) <= width(z) + 0.22;

  const deckSurfaceAt = (x) => getDeck(x) + 0.08;

  const evalBridgeBlend = (x) => {
    const enterWest = smooth01((x - -11.48) / 0.42);
    const enterEast = smooth01((-2.52 - x) / 0.42);
    return enterWest * enterEast;
  };

  const supportSurfaceAt = (x, z, isOnBridge, maxAllowedRockTop = Infinity) => {
    const terrain = getHeight(x, z);
    if (isOnBridge) {
      const blend = evalBridgeBlend(x);
      if (blend <= 0) return { y: terrain, rock: null };
      return { y: Math.max(terrain, lerp(terrain, deckSurfaceAt(x), blend)), rock: null };
    }
    if (stoneRegistry) {
      const rk = stoneRegistry.rockHeightAt(x, z, terrain, maxAllowedRockTop, getHeight);
      if (rk.rock && rk.y > terrain) {
        return { y: rk.y, rock: rk.rock };
      }
    }
    return { y: terrain, rock: null };
  };

  const waterDepthForSupportY = (x, z, supportY, isOnBridge) => {
    if (isOnBridge || !isInStreamChannel(x, z)) return 0;
    return Math.max(0, -supportY);
  };

  const initSupport = supportSurfaceAt(PILGRIM_SPAWN.x, PILGRIM_SPAWN.z, false);
  const state = {
    action: rig.motion.action,
    x: PILGRIM_SPAWN.x,
    z: PILGRIM_SPAWN.z,
    groundY: initSupport.y,
    standingRock: initSupport.rock,
    yaw: PILGRIM_SPAWN.yaw,
    yawRate: 0,
    yawAccel: 0,
    vx: 0,
    vz: 0,
    speed: 0,
    onBridge: false,
    crouched: false,
    wadeDepth: 0,
    wetHeight: 0,
    wetness: 0,
    waterlogSaturation: 0,
    lanternLift: 0,
    wadeGaitRatio: 0,
    riceGaitRatio: 0,
    hydroDragEffort: 0,
    hydroCrossEffort: 0,
    smoothedBuoyY: -100,
    isAirborne: false,
    wasAirborne: false,
    justLanded: false,
    jumpStartGroundY: 0,
    jumpDirX: 0,
    jumpDirZ: 0,
    jumpTakeoffSpeed: 0,
    jumpLift: 0,
    accelFwd: 0,
    accelLat: 0,
    turnBank: 0,
    turnCurve: 0,
    steerLead: 0,
    steerGaze: 0,
    steerNeck: 0,
    steerThorax: 0,
    steerPelvis: 0,
    cutImpulse: 0,
    cutDir: 1,
    pivotImpulse: 0,
    strideMobility: 1,
    footDownL: true,
    footDownR: true,
    // Live tracked limb world kinematics
    footLX: PILGRIM_SPAWN.x,
    footLY: initSupport.y,
    footLZ: PILGRIM_SPAWN.z,
    footLVx: 0,
    footLVz: 0,
    footRX: PILGRIM_SPAWN.x,
    footRY: initSupport.y,
    footRZ: PILGRIM_SPAWN.z,
    footRVx: 0,
    footRVz: 0,
    handRX: PILGRIM_SPAWN.x,
    handRY: initSupport.y + 0.98,
    handRZ: PILGRIM_SPAWN.z,
    staffTipX: PILGRIM_SPAWN.x,
    staffTipY: initSupport.y + 0.05,
    staffTipZ: PILGRIM_SPAWN.z,
    staffTipVx: 0,
    staffTipVz: 0,
    staffTipSpeed: 0,
    staffMidX: PILGRIM_SPAWN.x,
    staffMidY: initSupport.y + 0.65,
    staffMidZ: PILGRIM_SPAWN.z,
    staffWaterX: PILGRIM_SPAWN.x,
    staffWaterZ: PILGRIM_SPAWN.z,
    staffSubDepth: 0,
  };

  // ==========================================================================
  // Environmental Human Gait Kinematics Modulator
  // Injected directly between Locomotion.step(dt) and 2-bone IK + cloth physics
  // so every kinematic adaptation drives true leg/arm IK, skirt knee-kicks,
  // sleeve cuff bloom, and pendulum inertia!
  // ==========================================================================
  const rawMotionStep = rig.motion.step.bind(rig.motion);
  let kinClock = 0;

  rig.motion.step = (dt) => {
    const p = rawMotionStep(dt);
    kinClock += Math.max(0, dt);

    const wade = state.wadeGaitRatio;
    const rice = state.riceGaitRatio;
    const isSwinging = rig.motion.action === 'swing';
    const lantern = state.lanternLift * (isSwinging ? 0.28 : 1);
    const isGait = rig.motion.action === 'walk' || rig.motion.action === 'run';
    const movingFactor = sat(state.speed / 1.6);

    // 1. Protective 2-Bone IK Left-Arm Lantern Carry in Deep Water:
    //    Raises wrist target (+Y), opens elbow slightly outboard so hanging crystal lantern
    //    clears both the water surface and the bishop sleeve cleanly.
    if (lantern > 0.002) {
      p.raise += 156 * lantern;
      p.reach += 28 * lantern;
      p.forward -= 14 * lantern;
      p.elbowOut += 0.16 * lantern;
      p.out += 0.15 * lantern;
      p.staff -= 0.07 * lantern;
      p.liftL += 7.5 * lantern;
    }

    // 2. Wading Biomechanics (Hip/Knee High-Step, Stride Shortening, Stance Widening,
    //    Buoyant Bounce Unloading, Anterior Drag Lean & Balance Right-Arm Abduction)
    if (wade > 0.004 && !state.isAirborne) {
      if (isGait) {
        // Shorten sagittal stride length (0.68x at hip depth) to keep COM stable over support foot
        const strideScale = lerp(1.0, 0.68, wade);
        p.zL *= strideScale;
        p.zR *= strideScale;

        // High-stepping march: exaggerated hip & knee flexion during swing phase to lift
        // lower leg upward out of dense water column and reduce frontal fluid drag!
        const swingMaskL = smooth01(p.hL / 22);
        const swingMaskR = smooth01(p.hR / 22);
        const extraClearance = wade * (82 + 46 * movingFactor);
        p.hL = p.hL * (1 + 0.55 * wade) + swingMaskL * extraClearance;
        p.hR = p.hR * (1 + 0.55 * wade) + swingMaskR * extraClearance;

        // Flatter swing dorsiflexion (reduces broad-instep paddle drag & prepares flat cobble contact)
        p.footL = lerp(p.footL, p.footL * 0.48, swingMaskL * wade * 0.85);
        p.footR = lerp(p.footR, p.footR * 0.48, swingMaskR * wade * 0.85);

        // Buoyant unloading suppresses aerial running vault bounce
        p.y = lerp(p.y, 545 - 8 * wade, wade * 0.58);
      }

      // Wider base of support & toe-out splay on slippery submerged streambed
      p.width += 14 * wade;
      p.splayL += 0.055 * wade;
      p.splayR += 0.055 * wade;
      p.trackL += 0.045 * wade;
      p.trackR += 0.045 * wade;

      // Anterior trunk & lumbar lean to project COM weight against head-on hydrodynamic drag,
      // plus subtle lateral cross-current bracing tilt when traversing across a fast stream!
      const dragLean = wade * (0.04 + 0.14 * state.hydroDragEffort);
      const crossBrace = wade * 0.085 * state.hydroCrossEffort;
      p.lean += dragLean;
      p.lumbar += dragLean * 0.62;
      p.pelvisPitch += dragLean * 0.28;
      p.tilt += crossBrace;
      p.bank -= crossBrace * 0.55;

      // Free right arm abducts wider & higher above waterline for rotational balance
      p.spread += 0.36 * wade;
      p.bend += 0.26 * wade;
      p.arm = lerp(p.arm, 0.12, wade * 0.38);
      p.liftR += 4.5 * wade;
    }

    // 3. Waist-High Rice Canopy Kinematics ("高抬防绊 + 右手拂穗"):
    //    Higher swing toe-clearance against tangled culms, slightly shorter probing stride,
    //    subtle gaze-gait look-ahead, and raised right palm skimming golden panicle heads!
    if (rice > 0.004 && !state.isAirborne && !state.crouched && !isSwinging) {
      if (isGait) {
        const riceStride = lerp(1.0, rig.motion.action === 'run' ? 0.93 : 0.87, rice);
        p.zL *= riceStride;
        p.zR *= riceStride;

        const swingL = smooth01(p.hL / 20);
        const swingR = smooth01(p.hR / 20);
        p.hL = p.hL * (1 + 0.24 * rice) + swingL * 34 * rice;
        p.hR = p.hR * (1 + 0.24 * rice) + swingR * 34 * rice;
        p.footL = lerp(p.footL, p.footL * 0.68, swingL * rice * 0.6);
        p.footR = lerp(p.footR, p.footR * 0.68, swingR * rice * 0.6);
      }

      // Gaze-gait coupling: slight downward-forward visual scan of obscured ground
      p.nod += 0.055 * rice * movingFactor;

      // Right-hand panicle brushing ("拂穗"): lift & open right palm to waist/panicle level
      const skimWave = Math.sin(kinClock * 2.9) * 0.06;
      const brush = rice * (0.45 + 0.55 * movingFactor);
      p.spread += (0.29 + skimWave) * brush;
      p.bend += 0.34 * brush;
      p.arm -= 0.21 * brush;
      p.wrist += (0.14 + skimWave * 0.8) * brush;
      p.pronate += 0.24 * brush;
      p.fingers = Math.max(0.03, p.fingers - 0.09 * brush);
    }

    // 4. Whole-Body Turning & Steering Biomechanics:
    //    - 4-tier cranio-caudal anticipation sequence (Gaze -> Neck -> Thorax -> Pelvis + X-factor axial torsion)
    //    - Centripetal ankle-to-shoulder lean (arctan(v*omega/g)) + Vestibulo-Collic Reflex (VCR) head horizon stabilization
    //    - Asymmetric inside/outside curve footwork (stepXL/stepXR, differential arc stride zL/zR, toe-out/in splay & knee track)
    //    - Standing-start pivot-step initiation & high-speed signed outside-foot plant-and-cut
    //    - Asymmetric upper-limb & cloud-lantern staff angular-momentum counterbalance
    p.stepXL = 0;
    p.stepXR = 0;

    // Sample live single-support swing mobility for stride-coupled world yaw pivoting
    const swingMaskL = smooth01(p.hL / 18);
    const swingMaskR = smooth01(p.hR / 18);
    state.strideMobility = isGait ? Math.max(swingMaskL, swingMaskR) : 1;

    const sGaze = state.steerGaze;
    const sNeck = state.steerNeck;
    const sThorax = state.steerThorax;
    const sPelvis = state.steerPelvis;
    const axialTorsion = sThorax - sPelvis; // + = shoulders twisted further into turn than hips

    if (
      Math.abs(sGaze) > 0.002 ||
      Math.abs(sThorax) > 0.002 ||
      Math.abs(sPelvis) > 0.002
    ) {
      const steerGain = isSwinging ? 0.36 : 1.0;
      p.look += 0.54 * sGaze * steerGain;
      p.neckYaw += 0.39 * sNeck * steerGain;
      p.twist += 0.27 * sThorax * steerGain;
      p.waistYaw += (0.14 * sPelvis + 0.06 * sThorax) * steerGain;
      // Pelvis briefly anchors against stance push-off during turn onset, then sweeps through
      if (!isSwinging) {
        p.yaw += 0.08 * sPelvis - 0.11 * axialTorsion;
      }
      // Subtle downward visual path-spotting scan on sharp turns & shoulder girdle protraction lead
      const sharpGaze = smooth01((Math.abs(sGaze) - 0.28) / 0.95);
      p.nod += 0.048 * sharpGaze * steerGain;
      p.protractR += 5.8 * sThorax * steerGain;
      p.protractL -= 5.2 * sThorax * steerGain;
    }

    const bank = state.turnBank;
    if (Math.abs(bank) > 0.002 && !state.isAirborne && !isSwinging) {
      // +bank = turning left (+X): translate pelvis COM inward (+X) so IK legs form a true diagonal
      // centripetal thrust angle, bank torso inward (-Z Euler), and keep head ~76% horizon-level via VCR!
      p.x += 44 * bank;
      p.bank -= 0.27 * bank;
      p.waistRoll -= 0.36 * bank;
      p.tilt -= 0.45 * bank;
      p.neckRoll -= 0.23 * bank;
      p.tip -= 0.11 * bank;
      // Slight athletic COM knee-flexion lowering to maintain outer-leg extension reach on banked curves
      p.y -= 11 * Math.abs(bank);
    }

    // Curve-running & pivot-stepping asymmetric lower-limb footwork
    const curve = state.turnCurve; // [-1..1], + = turning left (+X), - = turning right (-X)
    const piv = state.pivotImpulse; // signed standing-start pivot impulse (+ = left, - = right)
    if (!state.isAirborne && !isSwinging && !state.crouched) {
      const footSteer = clamp(0.58 * curve + 0.42 * sPelvis + 0.45 * piv, -1.15, 1.15);
      if (isGait && (Math.abs(curve) > 0.015 || Math.abs(footSteer) > 0.02)) {
        const leftTurn = Math.max(0, curve);
        const rightTurn = Math.max(0, -curve);

        // Differential inside vs outside arc stride length (Chang & Kram 2007)
        p.zL *= 1 - 0.14 * leftTurn + 0.11 * rightTurn;
        p.zR *= 1 - 0.14 * rightTurn + 0.11 * leftTurn;

        // Inside swing boot lifts higher to clear the ground under inward bank
        p.hL += 15 * leftTurn * swingMaskL;
        p.hR += 15 * rightTurn * swingMaskR;

        // Lateral swing-foot redirection into turn arc + subtle stance-foot ground anchor
        const lateSwingL = swingMaskL * smooth01((p.zL + 110) / 190);
        const lateSwingR = swingMaskR * smooth01((p.zR + 110) / 190);
        if (footSteer >= 0) {
          // Turning Left (+X): Left leg (inside) steps open into +X; Right leg (outside) braces outboard (-X) in stance & arcs inward in late swing
          p.stepXL += 24 * footSteer * lateSwingL - 7 * curve * (1 - swingMaskL);
          p.stepXR += 12 * footSteer * lateSwingR - 11 * leftTurn * (1 - swingMaskR);
        } else {
          // Turning Right (-X): Right leg (inside) steps open into -X; Left leg (outside) braces outboard (+X) in stance & arcs inward in late swing
          p.stepXR += 24 * footSteer * lateSwingR - 7 * curve * (1 - swingMaskR);
          p.stepXL += 12 * footSteer * lateSwingL + 11 * rightTurn * (1 - swingMaskL);
        }

        // Inside foot & knee externally rotate generously into the exit tangent;
        // outside foot braces slightly toe-out in stance and adducts into the curve during swing
        if (footSteer >= 0) {
          const mag = footSteer;
          p.splayL += 0.24 * mag * swingMaskL + 0.11 * leftTurn * (1 - swingMaskL);
          p.trackL += 0.20 * mag * swingMaskL + 0.09 * leftTurn * (1 - swingMaskL);
          p.splayR += -0.12 * mag * swingMaskR + 0.05 * leftTurn * (1 - swingMaskR);
          p.trackR += -0.09 * mag * swingMaskR + 0.04 * leftTurn * (1 - swingMaskR);
        } else {
          const mag = -footSteer;
          p.splayR += 0.24 * mag * swingMaskR + 0.11 * rightTurn * (1 - swingMaskR);
          p.trackR += 0.20 * mag * swingMaskR + 0.09 * rightTurn * (1 - swingMaskR);
          p.splayL += -0.12 * mag * swingMaskL + 0.05 * rightTurn * (1 - swingMaskL);
          p.trackL += -0.09 * mag * swingMaskL + 0.04 * rightTurn * (1 - swingMaskL);
        }
      }

      // Standing-start turn-in-place / pivot initiation step (lifts inside lead boot & coils knees)
      if (Math.abs(piv) > 0.008) {
        const pivMag = Math.abs(piv);
        p.y -= 15 * pivMag;
        p.lean += 0.055 * pivMag;
        p.lumbar += 0.036 * pivMag;
        if (piv > 0) {
          p.hL += 24 * pivMag * (1 - 0.45 * swingMaskL);
          p.stepXL += 16 * pivMag;
          p.splayL += 0.24 * pivMag;
          p.trackL += 0.18 * pivMag;
        } else {
          p.hR += 24 * pivMag * (1 - 0.45 * swingMaskR);
          p.stepXR -= 16 * pivMag;
          p.splayR += 0.24 * pivMag;
          p.trackR += 0.18 * pivMag;
        }
      }
    }

    // High-speed signed Plant-and-Cut / 180° hairpin reversal biomechanics:
    // Outside braking foot plants wide laterally while hips sink & shift toward new exit heading
    const cut = state.cutImpulse;
    if (cut > 0.004 && !state.isAirborne && !isSwinging) {
      const cd = state.cutDir; // +1 = cutting left (+X), -1 = cutting right (-X)
      p.y -= 34 * cut;
      p.width += 10 * cut;
      p.x += 22 * cut * cd;
      p.bank -= 0.14 * cut * cd;
      p.waistRoll -= 0.18 * cut * cd;
      p.tilt -= 0.22 * cut * cd;
      p.tip += 0.06 * cut * cd;
      p.lean += 0.115 * cut;
      p.lumbar += 0.074 * cut;
      p.pelvisPitch += 0.048 * cut;
      p.fold = sat(p.fold + 0.22 * cut);
      if (cd > 0) {
        // Cutting left: Right foot (outside) plants wide outboard (-X) to brake; Left foot opens into exit
        p.stepXR -= 20 * cut;
        p.splayR += 0.10 * cut;
        p.stepXL += 14 * cut;
        p.splayL += 0.20 * cut;
        p.hL += 16 * cut * swingMaskL;
      } else {
        // Cutting right: Left foot (outside) plants wide outboard (+X) to brake; Right foot opens into exit
        p.stepXL += 20 * cut;
        p.splayL += 0.10 * cut;
        p.stepXR -= 14 * cut;
        p.splayR += 0.20 * cut;
        p.hR += 16 * cut * swingMaskR;
      }
    }

    // Asymmetric upper-limb & cloud-lantern staff angular-momentum counterbalance
    const turnEffort = clamp(0.62 * bank + 0.32 * clamp(sThorax, -0.75, 0.75) + 0.28 * piv, -0.6, 0.6);
    if ((Math.abs(turnEffort) > 0.006 || cut > 0.006) && !isSwinging) {
      const absTurn = Math.abs(turnEffort);
      // Free right arm (-X) abducts for rotational stability & counter-drives torso angular momentum
      p.spread += 0.28 * absTurn + 0.20 * cut;
      if (turnEffort >= 0) {
        // Turning Left (Right arm is outside): sweeps forward & bends athletically; Left staff clears inside hip
        p.arm -= 0.26 * turnEffort;
        p.bend += 0.22 * turnEffort + 0.14 * cut;
        p.sweep += 0.15 * turnEffort;
        p.reach += 24 * turnEffort;
        p.forward += 16 * turnEffort;
        p.out += 0.13 * turnEffort;
        p.elbowOut += 0.12 * turnEffort;
      } else {
        // Turning Right (Staff is outside, Right arm is inside): Staff lifts/opens as outer counterweight; Right arm clears hip
        const rt = -turnEffort;
        p.arm += 0.18 * rt;
        p.bend += 0.16 * rt + 0.14 * cut;
        p.liftR += 4.5 * rt;
        p.raise += 22 * rt;
        p.reach += 16 * rt;
        p.elbowOut += 0.10 * rt;
        p.staff += 0.075 * rt;
      }
    }

    if (!state.isAirborne && Math.abs(state.accelFwd) > 0.05) {
      const af = state.accelFwd;
      if (af > 0) {
        const accelLean = clamp(af * 0.0095, 0, 0.095);
        p.lean += accelLean;
        p.lumbar += accelLean * 0.58;
        p.pelvisPitch += accelLean * 0.34;
      } else {
        // World-space deceleration sink reinforces Locomotion's braking absorption
        p.y -= Math.min(15, -af * 1.05);
      }
    }

    return p;
  };

  const syncBridgeMembership = (x, z) => {
    const inSpan = x >= -11.48 && x <= -2.52;
    if (!inSpan) {
      state.onBridge = false;
      return;
    }
    const laneDist = Math.abs(z - getLane(x));
    if (state.onBridge) {
      if (laneDist > 1.25) state.onBridge = false;
      return;
    }
    const atBridgeHead = x < -10.65 || x > -3.35;
    if (atBridgeHead && laneDist < 0.88) {
      state.onBridge = true;
    } else if (
      state.isAirborne &&
      laneDist < 0.78 &&
      state.groundY + state.jumpLift >= deckSurfaceAt(x) - 0.28
    ) {
      state.onBridge = true;
    }
  };

  const projectOutOfColliders = (pos, currentFootY) => {
    for (let iter = 0; iter < 3; iter++) {
      pos.x = clamp(pos.x, -33.0, 33.0);
      pos.z = clamp(pos.z, -33.0, 20.5);

      if (pos.x > -11.02 && pos.x < -2.98) {
        const laneZ = getLane(pos.x);
        const dz = pos.z - laneZ;
        if (state.onBridge) {
          const maxOffset = 0.66;
          if (Math.abs(dz) > maxOffset) {
            pos.z = laneZ + Math.sign(dz || 1) * maxOffset;
          }
        } else {
          const minClear = 1.18;
          if (Math.abs(dz) < minClear) {
            pos.z = laneZ + (dz >= 0 ? minClear : -minClear);
          }
        }
      }

      for (const box of colliders.boxes) {
        const cs = Math.cos(box.angle);
        const sn = Math.sin(box.angle);
        const dx = pos.x - box.x;
        const dz = pos.z - box.z;
        let lx = dx * cs - dz * sn;
        let lz = dx * sn + dz * cs;
        const ex = box.hx + CHAR_RADIUS;
        const ez = box.hz + CHAR_RADIUS;
        if (Math.abs(lx) < ex && Math.abs(lz) < ez) {
          const px = ex - Math.abs(lx);
          const pz = ez - Math.abs(lz);
          if (px < pz) {
            lx = (lx >= 0 ? 1 : -1) * ex;
          } else {
            lz = (lz >= 0 ? 1 : -1) * ez;
          }
          pos.x = box.x + lx * cs + lz * sn;
          pos.z = box.z - lx * sn + lz * cs;
        }
      }

      for (const seg of colliders.segments) {
        const abx = seg.bx - seg.ax;
        const abz = seg.bz - seg.az;
        const lenSq = abx * abx + abz * abz;
        const t = lenSq > 1e-6 ? clamp(((pos.x - seg.ax) * abx + (pos.z - seg.az) * abz) / lenSq, 0, 1) : 0;
        const cx = seg.ax + abx * t;
        const cz = seg.az + abz * t;
        const dx = pos.x - cx;
        const dz = pos.z - cz;
        const minR = seg.r + CHAR_RADIUS;
        const dSq = dx * dx + dz * dz;
        if (dSq < minR * minR) {
          const d = Math.sqrt(dSq);
          if (d > 1e-5) {
            pos.x = cx + (dx / d) * minR;
            pos.z = cz + (dz / d) * minR;
          } else {
            pos.x += minR;
          }
        }
      }

      for (const c of colliders.circles) {
        const dx = pos.x - c.x;
        const dz = pos.z - c.z;
        const minR = c.r + CHAR_RADIUS;
        const dSq = dx * dx + dz * dz;
        if (dSq < minR * minR) {
          const d = Math.sqrt(dSq);
          if (d > 1e-5) {
            pos.x = c.x + (dx / d) * minR;
            pos.z = c.z + (dz / d) * minR;
          } else {
            pos.x += minR;
          }
        }
      }

      if (!state.onBridge && stoneRegistry) {
        stoneRegistry.projectTallRocks(pos, currentFootY, CHAR_RADIUS, MAX_ROCK_STEP_UP, getHeight);
      }
    }
  };

  // Archimedes water-surface buoyancy + air-pocket wetting sag transition + Galilean relative fluid drift
  const applyGarmentWaterBuoyancy = (dt, fluidRelLocalX, fluidRelLocalZ, timeSec) => {
    const liveSub = state.isAirborne
      ? Math.max(0, state.wadeDepth - state.jumpLift)
      : state.wadeDepth;
    // Freshly immersed dry linen traps air & floats right on surface; saturated wet linen settles ~2cm deeper
    const wetSagMeters = 0.022 * state.waterlogSaturation;
    const targetModelY = liveSub > 0.03 ? (liveSub + 0.012 - wetSagMeters) / PILGRIM_SCALE : -60;
    if (dt > 0) {
      state.smoothedBuoyY = lerp(state.smoothedBuoyY, targetModelY, Math.min(1, dt * 14));
    } else {
      state.smoothedBuoyY = targetModelY;
    }

    const surfY = state.smoothedBuoyY;
    if (surfY < 8) return;

    const pelvis = rig.joints.pelvis.position;
    const ox = pelvis.x;
    const oz = pelvis.z;

    for (let mIdx = 0; mIdx < buoyantClothMeshes.length; mIdx++) {
      const { mesh, fabric, isLowerLayer } = buoyantClothMeshes[mIdx];
      const pos = mesh.geometry.attributes.position;
      const layerDepthOffset =
        fabric === 'cape' ? (isLowerLayer ? 18 : 8) : isLowerLayer ? 16 : 7;
      const floatPlane = surfY - layerDepthOffset;
      let modified = false;

      for (let i = 0; i < pos.count; i++) {
        const py = pos.getY(i);
        if (py >= floatPlane + 34) continue;

        const px = pos.getX(i);
        const pz = pos.getZ(i);
        const immersion = Math.max(0, floatPlane + 24 - py);
        const buoyBlend = smooth01(immersion / 56);
        if (buoyBlend <= 0.002) continue;

        const waveRipple =
          5.5 * Math.sin(timeSec * 3.1 + px * 0.022 + pz * 0.019) +
          3.0 * Math.cos(timeSec * 2.3 - pz * 0.027);
        const targetY = floatPlane + waveRipple - 10 * Math.tanh(Math.max(0, floatPlane - py) / 75);
        const newY = lerp(py, Math.max(py, targetY), buoyBlend);
        const lifted = Math.max(0, newY - py);

        if (lifted > 0.02) {
          const rx = px - ox;
          const rz = pz - oz;
          const rLen = Math.hypot(rx, rz) || 1;
          const flare = Math.min(82, lifted * 0.35 * (1 - 0.2 * state.waterlogSaturation));
          // Drift along true relative fluid flow (U_stream - V_actor) in character local space!
          const drift = Math.min(105, lifted * 0.38);
          const newX = px + (rx / rLen) * flare + fluidRelLocalX * drift;
          const newZ = pz + (rz / rLen) * flare + fluidRelLocalZ * drift;
          pos.setXYZ(i, newX, newY, newZ);
          modified = true;
        }
      }

      if (modified) {
        pos.needsUpdate = true;
        recomputeIndexedNormals(mesh.geometry);
      }
    }
  };

  // Sample exact world coordinates & velocities of left/right ankles, right brushing hand & staff ferrule
  const tmpWorldVec = new T.Vector3();
  const tmpStaffTop = new T.Vector3();
  const tmpStaffBot = new T.Vector3();
  const staffPoleObj = rig.root.getObjectByName('Starlight • traveller’s crook');

  const updateLimbWorldKinematics = (dt) => {
    actor.updateMatrixWorld(true);

    const prevLX = state.footLX;
    const prevLZ = state.footLZ;
    const prevRX = state.footRX;
    const prevRZ = state.footRZ;

    rig.joints.ankleL.getWorldPosition(tmpWorldVec);
    state.footLX = tmpWorldVec.x;
    state.footLY = tmpWorldVec.y - 57 * PILGRIM_SCALE; // sole elevation
    state.footLZ = tmpWorldVec.z;

    rig.joints.ankleR.getWorldPosition(tmpWorldVec);
    state.footRX = tmpWorldVec.x;
    state.footRY = tmpWorldVec.y - 57 * PILGRIM_SCALE;
    state.footRZ = tmpWorldVec.z;

    const handJoint = rig.joints.fingersR || rig.joints.wristR;
    handJoint.getWorldPosition(tmpWorldVec);
    state.handRX = tmpWorldVec.x;
    state.handRY = tmpWorldVec.y;
    state.handRZ = tmpWorldVec.z;

    // Track the striking end continuously, including the wind-up and recovery.
    const prevTipX = state.staffTipX;
    const prevTipY = state.staffTipY;
    const prevTipZ = state.staffTipZ;
    state.staffSubDepth = 0;
    if (staffPoleObj) {
      tmpStaffTop.fromArray(strikePoint).applyMatrix4(staffPoleObj.matrixWorld);
      state.staffTipX = tmpStaffTop.x;
      state.staffTipY = tmpStaffTop.y;
      state.staffTipZ = tmpStaffTop.z;

      const gripY = -staffPoleObj.position.y;
      tmpWorldVec.set(0, (gripY + 980) * 0.5, 0).applyMatrix4(staffPoleObj.matrixWorld);
      state.staffMidX = tmpWorldVec.x;
      state.staffMidY = tmpWorldVec.y;
      state.staffMidZ = tmpWorldVec.z;

      // The submerged end can change twice in a single moulinet.
      if (!state.onBridge && state.wadeDepth > 0.01) {
        tmpStaffBot.set(0, 0, 0).applyMatrix4(staffPoleObj.matrixWorld);
        const low = tmpStaffBot.y < tmpStaffTop.y ? tmpStaffBot : tmpStaffTop;
        const high = low === tmpStaffBot ? tmpStaffTop : tmpStaffBot;
        if (low.y < 0 && high.y > 0) {
          const t = -low.y / (high.y - low.y);
          state.staffWaterX = lerp(low.x, high.x, t);
          state.staffWaterZ = lerp(low.z, high.z, t);
          state.staffSubDepth = Math.min(0.45, -low.y);
        }
      }
    }

    if (dt > 1e-4) {
      state.footLVx = lerp(state.footLVx, (state.footLX - prevLX) / dt, Math.min(1, dt * 24));
      state.footLVz = lerp(state.footLVz, (state.footLZ - prevLZ) / dt, Math.min(1, dt * 24));
      state.footRVx = lerp(state.footRVx, (state.footRX - prevRX) / dt, Math.min(1, dt * 24));
      state.footRVz = lerp(state.footRVz, (state.footRZ - prevRZ) / dt, Math.min(1, dt * 24));
      const rawTipVx = (state.staffTipX - prevTipX) / dt;
      const rawTipVy = (state.staffTipY - prevTipY) / dt;
      const rawTipVz = (state.staffTipZ - prevTipZ) / dt;
      state.staffTipVx = lerp(state.staffTipVx, rawTipVx, Math.min(1, dt * 28));
      state.staffTipVz = lerp(state.staffTipVz, rawTipVz, Math.min(1, dt * 28));
      state.staffTipSpeed = Math.hypot(state.staffTipVx, rawTipVy, state.staffTipVz);
    } else {
      state.footLVx = 0;
      state.footLVz = 0;
      state.footRVx = 0;
      state.footRVz = 0;
      state.staffTipVx = 0;
      state.staffTipVz = 0;
      state.staffTipSpeed = 0;
    }
  };

  const updateFootShadowsAndFootfalls = () => {
    const p = rig.motion.value;
    const wadeFade = 1 - smooth01(state.wadeDepth / 0.25) * 0.65;

    footShadows.forEach((plane, idx) => {
      const side = idx ? 'R' : 'L';
      const h = p['h' + side];
      const lx = (idx ? -p.width : p.width + p.stepX) + (p['stepX' + side] || 0);
      const lz = p['z' + side] + 33 + 29 * p['foot' + side];
      plane.position.set(lx, 1.2, lz);
      plane.scale.set(168 + h, 266 + h, 1);
      plane.material.opacity = (0.52 / (1 + h * 0.024)) * wadeFade;
    });

    if (!state.onBridge && state.wadeDepth > 0.02 && !state.isAirborne) {
      for (const side of ['L', 'R']) {
        const h = p['h' + side];
        const key = 'footDown' + side;
        const wasDown = state[key];
        const isDown = h < 12;
        state[key] = isDown;
        if (isDown && !wasDown && waterEffects) {
          const wx = side === 'L' ? state.footLX : state.footRX;
          const wz = side === 'L' ? state.footLZ : state.footRZ;
          const lvx = side === 'L' ? state.footLVx : state.footRVx;
          const lvz = side === 'L' ? state.footLVz : state.footRVz;
          waterEffects.notifyFootstep(wx, wz, lvx, lvz, state.speed, state.wadeDepth);
        }
      }
    }
  };

  const syncTransform = () => {
    actor.position.set(state.x, state.groundY, state.z);
    actor.rotation.y = state.yaw;
    wetUniforms.uActorGroundY.value = state.groundY;
    wetUniforms.uWetHeight.value = state.wetHeight;
    wetUniforms.uWetness.value = state.wetness;
  };

  syncBridgeMembership(state.x, state.z);
  const startSup = supportSurfaceAt(state.x, state.z, state.onBridge);
  state.groundY = startSup.y;
  state.standingRock = startSup.rock;
  state.wadeDepth = waterDepthForSupportY(state.x, state.z, state.groundY, state.onBridge);
  syncTransform();
  updateLimbWorldKinematics(0);
  updateFootShadowsAndFootfalls();

  const tmpPos = { x: 0, z: 0 };

  const triggerStaffSwing = () => {
    if (rig.motion.action === 'jump' || state.isAirborne) return false;
    state.crouched = false;
    rig.motion.attack();
    return true;
  };

  return {
    actor,
    rig,
    stoneRegistry,
    riceInteraction,
    waterEffects,
    get x() {
      return state.x;
    },
    get y() {
      return state.groundY;
    },
    get z() {
      return state.z;
    },
    get yaw() {
      return state.yaw;
    },
    get crouched() {
      return state.crouched;
    },
    get onBridge() {
      return state.onBridge;
    },
    get standingOnRock() {
      return Boolean(state.standingRock);
    },
    get wadeDepth() {
      return state.wadeDepth;
    },
    get wadeGaitRatio() {
      return state.wadeGaitRatio;
    },
    get riceGaitRatio() {
      return state.riceGaitRatio;
    },
    get wetness() {
      return state.wetness;
    },
    get wetHeight() {
      return state.wetHeight;
    },
    get lanternLift() {
      return state.lanternLift;
    },
    get isAirborne() {
      return state.isAirborne;
    },
    get jumpLift() {
      return state.jumpLift;
    },
    get action() {
      return rig.motion.action;
    },
    get swingStage() {
      return rig.motion.stage;
    },
    get isSwinging() {
      return rig.motion.action === 'swing';
    },
    get lanternLight() {
      return lanternLight;
    },

    swingStaff() {
      return triggerStaffSwing();
    },

    getFocusTarget(out = new T.Vector3()) {
      const baseFocus = state.crouched ? 0.92 : 1.36;
      return out.set(state.x, state.groundY + baseFocus + state.jumpLift * 0.25, state.z);
    },

    getSightTarget(out = new T.Vector3()) {
      const torsoH = state.crouched ? 0.72 : 1.12;
      return out.set(state.x, state.groundY + torsoH + state.jumpLift * 0.65, state.z);
    },

    setCameraNearFade(alpha) {
      nearFadeUniform.value = clamp(alpha, 0.16, 1);
    },

    setSilhouetteStrength(strength) {
      silhouetteUniforms.uSilhouetteStrength.value = clamp(strength, 0, 1);
    },

    toggleCrouch() {
      if (!rig.motion.canRecover || rig.motion.action === 'jump' || state.wadeDepth > DEEP_WATER_CROUCH_LIMIT) {
        return state.crouched;
      }
      state.crouched = !state.crouched;
      rig.play(state.crouched ? 'crouch' : 'stand');
      return state.crouched;
    },

    setCrouch(flag) {
      if (!rig.motion.canRecover || rig.motion.action === 'jump') return;
      if (flag && state.wadeDepth > DEEP_WATER_CROUCH_LIMIT) {
        state.crouched = false;
        rig.play('stand');
        return;
      }
      state.crouched = Boolean(flag);
      rig.play(state.crouched ? 'crouch' : 'stand');
    },

    resetToSpawn() {
      state.x = PILGRIM_SPAWN.x;
      state.z = PILGRIM_SPAWN.z;
      state.yaw = PILGRIM_SPAWN.yaw;
      state.yawRate = 0;
      state.yawAccel = 0;
      state.vx = 0;
      state.vz = 0;
      state.speed = 0;
      state.crouched = false;
      state.onBridge = false;
      state.isAirborne = false;
      state.wasAirborne = false;
      state.justLanded = false;
      state.jumpLift = 0;
      state.accelFwd = 0;
      state.accelLat = 0;
      state.turnBank = 0;
      state.turnCurve = 0;
      state.steerLead = 0;
      state.steerGaze = 0;
      state.steerNeck = 0;
      state.steerThorax = 0;
      state.steerPelvis = 0;
      state.cutImpulse = 0;
      state.cutDir = 1;
      state.pivotImpulse = 0;
      state.strideMobility = 1;
      state.wetHeight = 0;
      state.wetness = 0;
      state.waterlogSaturation = 0;
      state.lanternLift = 0;
      state.wadeGaitRatio = 0;
      state.riceGaitRatio = 0;
      state.hydroDragEffort = 0;
      state.hydroCrossEffort = 0;
      state.smoothedBuoyY = -100;
      syncBridgeMembership(state.x, state.z);
      const sup = supportSurfaceAt(state.x, state.z, state.onBridge);
      state.groundY = sup.y;
      state.standingRock = sup.rock;
      state.wadeDepth = waterDepthForSupportY(state.x, state.z, state.groundY, state.onBridge);
      rig.motion.fade = null;
      rig.motion.action = 'stand';
      rig.motion.phase = 0;
      rig.motion.turnBase = 0;
      rig.step(1 / 60);
      riceInteraction?.clear();
      waterEffects?.clear();
      syncTransform();
      updateLimbWorldKinematics(0);
      updateFootShadowsAndFootfalls();
    },

    update(dt, input = null) {
      if (!(dt > 0 && Number.isFinite(dt))) return;

      const moveX = input?.moveX || 0;
      const moveZ = input?.moveZ || 0;
      const moveMag = Math.min(1, Math.hypot(moveX, moveZ));
      const moving = moveMag > 0.04;
      const sprinting = Boolean(input?.sprint) && moving;
      const jumpPressed = Boolean(input?.jump);
      const crouchToggled = Boolean(input?.toggleCrouch);
      const swingPressed = Boolean(input?.swing);

      if (state.wadeDepth > DEEP_WATER_CROUCH_LIMIT) {
        state.crouched = false;
      } else if (crouchToggled && rig.motion.canRecover) {
        state.crouched = !state.crouched;
      }
      if ((moving || jumpPressed || swingPressed) && state.crouched) {
        state.crouched = false;
      }

      const inJump = rig.motion.action === 'jump';
      const swingHeld = Boolean(input?.swingHeld);
      if (swingPressed && !jumpPressed && !inJump) {
        if (moving && rig.motion.action !== 'swing') {
          const targetYaw = Math.atan2(moveX / moveMag, moveZ / moveMag);
          state.yaw += shortestAngleDelta(state.yaw, targetYaw) * 0.45;
        }
        triggerStaffSwing();
      }
      if (jumpPressed && rig.motion.canRecover && (!inJump || rig.motion.phase > 0.85)) {
        state.crouched = false;
        state.jumpStartGroundY = state.groundY;
        if (moving) {
          state.jumpDirX = moveX / moveMag;
          state.jumpDirZ = moveZ / moveMag;
          state.jumpTakeoffSpeed = Math.max(
            state.speed,
            (sprinting ? RUN_SPEED : WALK_SPEED) * 0.78
          );
        } else if (state.speed > 0.35) {
          state.jumpDirX = state.vx / state.speed;
          state.jumpDirZ = state.vz / state.speed;
          state.jumpTakeoffSpeed = state.speed;
        } else {
          state.jumpDirX = Math.sin(state.yaw);
          state.jumpDirZ = Math.cos(state.yaw);
          state.jumpTakeoffSpeed = 0;
        }
        if (inJump) {
          rig.motion.fade = null;
          rig.motion.phase = 0;
        } else {
          rig.play('jump');
        }
      }

      const prevYaw = state.yaw;
      const streamFlow = streamFlowAt(state.z);
      const inRiceCanopy = Boolean(
        !state.onBridge &&
          state.wadeDepth < 0.04 &&
          riceInteraction?.isInRiceZone &&
          riceInteraction.isInRiceZone(state.x, state.z)
      );

      // Morison quadratic hydrodynamic drag + shallow-water Froude wave-making resistance
      // + dense rice foliage drag (zero passive drift when standing still!)
      let envSpeedFactor = 1.0;
      let addedMassFactor = 1.0; // >1 slows acceleration & turn rate due to fluid added mass
      if (!state.onBridge && state.wadeDepth > 0.02) {
        const subRatio = smooth01(state.wadeDepth / 0.85);
        addedMassFactor = 1 + 0.85 * subRatio;
        const depthDrag = lerp(1.0, 0.53, subRatio);
        let currentBias = 1.0;
        if (moving) {
          const dirX = moveX / moveMag;
          const dirZ = moveZ / moveMag;
          const flowAlign = dirX * streamFlow.tx + dirZ * streamFlow.tz;
          currentBias = 1.0 + 0.18 * flowAlign * smooth01(state.wadeDepth / 0.42);
        }
        // Froude wave-making drag peak near Fr_h ~ 1
        const cWave = Math.sqrt(9.81 * Math.max(0.1, state.wadeDepth));
        const fr = state.speed / cWave;
        const waveDragHump = 1 - 0.08 * subRatio * Math.exp(-((fr - 1.0) ** 2) / 0.35);
        envSpeedFactor = clamp(depthDrag * currentBias * waveDragHump, 0.38, 1.04);
      } else if (inRiceCanopy) {
        // Dense waist-high rice stalks exert subtle foliage drag (~8% slower cautious gait)
        envSpeedFactor = sprinting ? 0.94 : 0.91;
      }

      const turnRateScale = 1 / Math.sqrt(addedMassFactor);
      let desiredVx = 0;
      let desiredVz = 0;
      let animRate = 1.0;
      let targetSteerLead = 0;

      state.cutImpulse *= Math.exp(-dt * 6.2);
      if (state.cutImpulse < 0.002) state.cutImpulse = 0;
      state.pivotImpulse *= Math.exp(-dt * 7.8);
      if (Math.abs(state.pivotImpulse) < 0.002) state.pivotImpulse = 0;

      if (rig.motion.action === 'jump') {
        const ph = rig.motion.phase;
        state.wasAirborne = state.isAirborne;
        state.isAirborne = ph >= JUMP_RELEASE && ph < JUMP_TOUCH;

        if (!state.wasAirborne && state.isAirborne && state.wadeDepth > 0.04) {
          waterEffects?.notifyJumpSplash(state.x, state.z, state.wadeDepth, true);
        }

        if (ph < JUMP_RELEASE) {
          state.jumpLift = 0;
          state.jumpStartGroundY = state.groundY;
          if (moving) {
            const dirX = moveX / moveMag;
            const dirZ = moveZ / moveMag;
            const targetYaw = Math.atan2(dirX, dirZ);
            const yawErr = shortestAngleDelta(state.yaw, targetYaw);
            targetSteerLead = clamp(yawErr, -0.85, 0.85);
            state.yaw += yawErr * Math.min(1, dt * 11 * turnRateScale);
            // Preserve horizontal run-up momentum during plant & takeoff (~85%) instead of braking to 45%
            const targetRunUp = (sprinting ? RUN_SPEED : WALK_SPEED) * envSpeedFactor;
            const preSpeed = Math.max(state.speed * 0.86, targetRunUp * 0.84);
            desiredVx = dirX * preSpeed;
            desiredVz = dirZ * preSpeed;
            state.jumpDirX = dirX;
            state.jumpDirZ = dirZ;
            state.jumpTakeoffSpeed = Math.max(preSpeed, targetRunUp * 0.92);
          } else if (state.jumpTakeoffSpeed > 0.2) {
            const carry = state.jumpTakeoffSpeed * 0.72;
            desiredVx = state.jumpDirX * carry;
            desiredVz = state.jumpDirZ * carry;
          }
        } else if (state.isAirborne) {
          const airT = sat((ph - JUMP_RELEASE) / (JUMP_TOUCH - JUMP_RELEASE));
          state.jumpLift = 4 * airT * (1 - airT) * (428 * PILGRIM_SCALE);
          if (moving) {
            const dirX = moveX / moveMag;
            const dirZ = moveZ / moveMag;
            const targetYaw = Math.atan2(dirX, dirZ);
            const yawErr = shortestAngleDelta(state.yaw, targetYaw);
            targetSteerLead = clamp(yawErr * 0.7, -0.65, 0.65);
            state.yaw += yawErr * Math.min(1, dt * 5.6);
            const maxAirSpeed = (sprinting ? 5.18 : 3.45) * lerp(0.75, 1, envSpeedFactor);
            const airSpeed = Math.max(state.jumpTakeoffSpeed * 0.94, maxAirSpeed * 0.88);
            desiredVx = dirX * Math.min(5.35, airSpeed);
            desiredVz = dirZ * Math.min(5.35, airSpeed);
          } else if (state.jumpTakeoffSpeed > 0) {
            desiredVx = state.jumpDirX * state.jumpTakeoffSpeed * 0.88;
            desiredVz = state.jumpDirZ * state.jumpTakeoffSpeed * 0.88;
          }
        } else {
          state.jumpLift = 0;
          if (moving) {
            const dirX = moveX / moveMag;
            const dirZ = moveZ / moveMag;
            const targetYaw = Math.atan2(dirX, dirZ);
            const yawErr = shortestAngleDelta(state.yaw, targetYaw);
            targetSteerLead = clamp(yawErr, -0.9, 0.9);
            state.yaw += yawErr * Math.min(1, dt * 9.5 * turnRateScale);
            // Plyometric roll-out: preserve ~78% horizontal speed through landing compression into next stride
            const landSpeed = (sprinting ? RUN_SPEED : WALK_SPEED) * 0.78 * envSpeedFactor;
            desiredVx = dirX * landSpeed;
            desiredVz = dirZ * landSpeed;
            if (ph >= 0.78) {
              rig.play(sprinting ? 'run' : 'walk');
            }
          } else if (state.crouched) {
            // Immediate drop-crouch upon touchdown absorbs landing directly into low squat
            rig.play('crouch');
          } else if (ph >= 0.93) {
            rig.play('stand');
          }
        }
      } else if (rig.motion.action === 'swing') {
        const motion = rig.motion;
        const gate = motion.stage === 1 ? combo.sweep : motion.stage === 2 ? combo.cleave : durations.swing;
        // Consume held input only at the end of this strike. A quick tap
        // starts one strike; further edges buffer at most the next one.
        if (swingHeld && motion.swingTime >= gate - 0.14) motion.attack();
        const done = motion.stage === motion.limit && motion.swingTime >= gate - (motion.stage === 3 ? 0.08 : 1e-8);
        const t = motion.swingTime + rig.nextStep(dt);
        state.wasAirborne = state.isAirborne;
        state.isAirborne = t > combo.release + 1e-8 && t < combo.touch - 1e-8;
        state.jumpLift = slamFlight(t) * PILGRIM_SCALE;

        if (done || ((moving || state.crouched) && motion.canRecover)) {
          rig.play(moving ? (sprinting ? 'run' : 'walk') : state.crouched ? 'crouch' : 'stand');
        } else if (state.isAirborne) {
          if (!state.wasAirborne) {
            state.jumpStartGroundY = state.groundY;
            state.jumpDirX = Math.sin(state.yaw);
            state.jumpDirZ = Math.cos(state.yaw);
            state.jumpTakeoffSpeed = 2.46 * envSpeedFactor;
            if (state.wadeDepth > 0.04) waterEffects?.notifyJumpSplash(state.x, state.z, state.wadeDepth, true);
          }
          desiredVx = state.jumpDirX * state.jumpTakeoffSpeed;
          desiredVz = state.jumpDirZ * state.jumpTakeoffSpeed;
        } else {
          // Allow directional steering during initial windup & inter-stage SSC coil windows;
          // lock world heading axis while executing active 360° pivot spins to prevent drift.
          const inSteerWindow =
            t < 0.25 || (t > 0.96 && t < 1.28) || (t > 2.06 && t < combo.release);
          if (moving && inSteerWindow) {
            const yawErr = shortestAngleDelta(state.yaw, Math.atan2(moveX, moveZ));
            targetSteerLead = clamp(yawErr * 0.45, -0.5, 0.5);
            state.yaw += yawErr * Math.min(1, dt * 5.2 * turnRateScale);
          }
          // Grounded step-in advancement (~0.41m per sweep+spin stage), then
          // explosive run-up thrust into the ~1.72m Stage-3 ballistic leap smash.
          let drive = 0;
          if (t > 0.08 && t < 0.46) drive = 1.68 * Math.sin((Math.PI * (t - 0.08)) / 0.38);
          else if (t > 1.12 && t < 1.50) drive = 1.68 * Math.sin((Math.PI * (t - 1.12)) / 0.38);
          else if (t > 2.34 && t <= combo.release) {
            drive = 2.46 * smooth01((t - 2.34) / (combo.release - 2.34));
          }
          desiredVx = Math.sin(state.yaw) * drive * envSpeedFactor;
          desiredVz = Math.cos(state.yaw) * drive * envSpeedFactor;
        }
      } else {
        state.wasAirborne = state.isAirborne;
        state.isAirborne = false;
        state.jumpLift = 0;

        if (moving) {
          const dirX = moveX / moveMag;
          const dirZ = moveZ / moveMag;
          const targetYaw = Math.atan2(dirX, dirZ);
          const yawErr = shortestAngleDelta(state.yaw, targetYaw);
          const absErr = Math.abs(yawErr);
          // Smooth soft-saturated gaze anticipation up to ~1.35 rad so large 120°–180° turns look over the shoulder
          targetSteerLead = Math.sign(yawErr) * (1.36 * Math.tanh(absErr * 0.92));

          // 1) Standing-start / slow-speed turn-in-place pivot initiation (prevents hovercraft backward drift!)
          if (absErr > 0.62 && state.speed < 1.35) {
            const pivNeed =
              smooth01((absErr - 0.52) / 1.75) * (1 - smooth01(state.speed / 1.45));
            if (pivNeed > Math.abs(state.pivotImpulse)) {
              state.pivotImpulse = pivNeed * (yawErr >= 0 ? 1 : -1);
            }
          }

          // 2) High-speed Plant-and-Cut / >95° reversal biomechanics (records outside braking foot side via cutDir!)
          if (absErr > 1.58 && state.speed > 1.45) {
            const rev = smooth01((absErr - 1.48) / 1.15) * sat(state.speed / 2.65);
            if (rev >= state.cutImpulse * 0.85) {
              state.cutDir = yawErr >= 0 ? 1 : -1;
            }
            state.cutImpulse = Math.max(state.cutImpulse, rev);
          }

          // 3) Stride-synchronized & speed-adaptive angular velocity:
          //    - Standing/slow pivot spins briskly while unloaded
          //    - Continuous curve-running respects centripetal speed coupling & pulses with single-support swing phase
          //    - Sharp plant-and-cut peaks pivot rate right inside the low-speed braking trough
          const lowSpeedPivotBoost = 1 + 0.58 * Math.abs(state.pivotImpulse);
          const cutPivotBoost = 1 + 0.68 * state.cutImpulse;
          const strideSyncMod = lerp(0.76, 1.22, state.strideMobility);
          const speedTurnDamp = sprinting && state.cutImpulse < 0.12 ? 0.86 : 1.0;
          const effTurnRate =
            11.4 * turnRateScale * lowSpeedPivotBoost * cutPivotBoost * strideSyncMod * speedTurnDamp;
          state.yaw += yawErr * (1 - Math.exp(-dt * effTurnRate));

          // 4) Heading-alignment propulsion gate & forward-arc velocity vectoring:
          //    Prevents moonwalking backward while turning from rest and carves smooth J-arcs into new headings!
          const liveErr = shortestAngleDelta(state.yaw, targetYaw);
          const headingCos = Math.cos(liveErr);
          const lowSpdWeight = 1 - smooth01(state.speed / 2.1);
          const alignGate = lerp(
            1.0,
            lerp(0.14, 1.0, smooth01((headingCos + 0.22) / 1.12)),
            lowSpdWeight
          );
          const cutSpeedMod = lerp(1.0, 0.22, state.cutImpulse);
          const curveDragMod = 1 - 0.08 * smooth01((absErr - 0.45) / 1.2);
          const targetSteadySpeed =
            (sprinting ? RUN_SPEED : WALK_SPEED) * moveMag * envSpeedFactor;
          const baseSpeed = targetSteadySpeed * cutSpeedMod * alignGate * curveDragMod;

          // Blend velocity direction along live body heading during initial standing/cut pivot so trajectory arcs naturally
          const arcFollow = clamp(
            0.68 * Math.abs(state.pivotImpulse) + 0.45 * state.cutImpulse,
            0,
            0.78
          );
          const faceX = Math.sin(state.yaw);
          const faceZ = Math.cos(state.yaw);
          let velDirX = lerp(dirX, faceX, arcFollow);
          let velDirZ = lerp(dirZ, faceZ, arcFollow);
          const vdLen = Math.hypot(velDirX, velDirZ) || 1;
          velDirX /= vdLen;
          velDirZ /= vdLen;

          desiredVx = velDirX * baseSpeed;
          desiredVz = velDirZ * baseSpeed;
          rig.play(sprinting ? 'run' : 'walk');
          // Couple stride cadence to live velocity + pivot/turn footwork activity so turning in place keeps lively stepping!
          const speedRatio = sat(state.speed / Math.max(0.5, targetSteadySpeed));
          const turnFootActivity = Math.max(speedRatio, 0.58 * Math.abs(state.pivotImpulse) + 0.45 * state.cutImpulse);
          const baseCadence = sprinting
            ? lerp(0.98, 1.38, turnFootActivity)
            : lerp(0.92, 1.28, turnFootActivity);
          animRate = baseCadence * lerp(0.82, 1, sat(envSpeedFactor));
        } else {
          rig.play(state.crouched ? 'crouch' : 'stand');
        }
      }

      // 4-tier causal cranio-caudal steering cascade (Gaze 38ms -> Neck 62ms -> Thorax 95ms -> Pelvis 165ms)
      state.steerGaze = lerp(state.steerGaze, targetSteerLead, 1 - Math.exp(-dt * 26));
      state.steerNeck = lerp(state.steerNeck, state.steerGaze, 1 - Math.exp(-dt * 16));
      state.steerThorax = lerp(state.steerThorax, state.steerNeck, 1 - Math.exp(-dt * 10.5));
      state.steerPelvis = lerp(state.steerPelvis, state.steerThorax, 1 - Math.exp(-dt * 6.0));
      state.steerLead = state.steerThorax;

      // Hydrodynamic added mass increases effective inertia in deep water;
      // airborne trajectory has lower horizontal traction to obey ballistic momentum conservation.
      const prevVx = state.vx;
      const prevVz = state.vz;
      const baseAccel = state.isAirborne ? 5.6 : moving ? 13.5 : 15.0;
      const accelRate = rig.motion.stage === 3 && state.isAirborne ? 1 / dt : baseAccel / addedMassFactor;
      state.vx = lerp(state.vx, desiredVx, Math.min(1, dt * accelRate));
      state.vz = lerp(state.vz, desiredVz, Math.min(1, dt * accelRate));

      tmpPos.x = state.x + state.vx * dt;
      tmpPos.z = state.z + state.vz * dt;

      const currentFootY = state.groundY + state.jumpLift;
      syncBridgeMembership(tmpPos.x, tmpPos.z);
      projectOutOfColliders(tmpPos, currentFootY);

      const actualDx = tmpPos.x - state.x;
      const actualDz = tmpPos.z - state.z;
      state.speed = Math.hypot(actualDx, actualDz) / Math.max(dt, 1e-4);
      state.x = tmpPos.x;
      state.z = tmpPos.z;
      syncBridgeMembership(state.x, state.z);

      const maxReachableRockTop = currentFootY + MAX_ROCK_STEP_UP;
      const sup = supportSurfaceAt(state.x, state.z, state.onBridge, maxReachableRockTop);
      state.standingRock = sup.rock;

      if (state.isAirborne) {
        const airT = rig.motion.stage
          ? sat((rig.motion.swingTime + rig.nextStep(dt) - combo.release) / (combo.touch - combo.release))
          : sat((rig.motion.phase - JUMP_RELEASE) / (JUMP_TOUCH - JUMP_RELEASE));
        state.groundY = lerp(state.jumpStartGroundY, sup.y, smooth01(airT));
      } else {
        state.groundY = lerp(state.groundY, sup.y, Math.min(1, dt * 18));
      }

      state.wadeDepth = waterDepthForSupportY(state.x, state.z, state.groundY, state.onBridge);
      state.justLanded = state.wasAirborne && !state.isAirborne;
      if (state.justLanded && state.wadeDepth > 0.03) {
        waterEffects?.notifyJumpSplash(state.x, state.z, state.wadeDepth, false, rig.motion.stage === 3);
      }

      // Capillary wet-line accumulation & fabric waterlogging transition
      const liveSubmerge = state.isAirborne
        ? Math.max(0, state.wadeDepth - state.jumpLift)
        : state.wadeDepth;
      if (liveSubmerge > 0.015) {
        state.wetHeight = Math.max(state.wetHeight, liveSubmerge + 0.035);
        state.wetness = lerp(state.wetness, 1.0, Math.min(1, dt * 7.5));
        state.waterlogSaturation = lerp(state.waterlogSaturation, 1.0, Math.min(1, dt * 0.75));
      } else {
        state.waterlogSaturation = lerp(state.waterlogSaturation, 0.0, Math.min(1, dt * 0.45));
        if (state.wetness > 0) {
          state.wetness *= Math.exp(-dt / 5.4);
          state.wetHeight = Math.max(0, state.wetHeight - 0.036 * dt);
          if (state.wetness < 0.008) {
            state.wetness = 0;
            state.wetHeight = 0;
          }
        }
      }

      // Smooth biomechanical gait blend weights
      const targetWadeGait = smooth01((liveSubmerge - 0.07) / 0.62);
      state.wadeGaitRatio = lerp(state.wadeGaitRatio, targetWadeGait, Math.min(1, dt * 7.5));

      const targetRiceGait = inRiceCanopy ? 1.0 : 0.0;
      state.riceGaitRatio = lerp(state.riceGaitRatio, targetRiceGait, Math.min(1, dt * 6.0));

      const targetLanternLift = smooth01((liveSubmerge - 0.2) / 0.55);
      state.lanternLift = lerp(state.lanternLift, targetLanternLift, Math.min(1, dt * 6.5));

      // Galilean relative water velocity (U_stream - V_actor) for drag lean & cloth trailing
      const streamVx = streamFlow.tx * STREAM_SPEED;
      const streamVz = streamFlow.tz * STREAM_SPEED;
      const fluidRelWorldX = streamVx - state.vx;
      const fluidRelWorldZ = streamVz - state.vz;
      const cosY = Math.cos(state.yaw);
      const sinY = Math.sin(state.yaw);
      const fluidRelLocalX = fluidRelWorldX * cosY - fluidRelWorldZ * sinY;
      const fluidRelLocalZ = fluidRelWorldX * sinY + fluidRelWorldZ * cosY;

      // Forward drag effort against chest/legs (positive when pushing forward against water)
      const headOnWaterSpeed = Math.max(0, -fluidRelLocalZ);
      state.hydroDragEffort = lerp(
        state.hydroDragEffort,
        clamp(headOnWaterSpeed / 3.0, 0, 1.35),
        Math.min(1, dt * 8.0)
      );
      // Lateral water load (+X left in local space -> character braces gently into incoming cross-flow)
      state.hydroCrossEffort = lerp(
        state.hydroCrossEffort,
        clamp(fluidRelLocalX / 1.8, -1.0, 1.0),
        Math.min(1, dt * 7.5)
      );

      const prevYawRate = state.yawRate;
      const instYawRate = shortestAngleDelta(prevYaw, state.yaw) / Math.max(dt, 1e-4);
      state.yawRate = lerp(state.yawRate, instYawRate, 1 - Math.exp(-dt * 22));
      const rawYawAccel = (state.yawRate - prevYawRate) / Math.max(dt, 1e-4);
      state.yawAccel = lerp(state.yawAccel, clamp(rawYawAccel, -45, 45), 1 - Math.exp(-dt * 16));

      const rawAx = (actualDx / Math.max(dt, 1e-4) - prevVx) / Math.max(dt, 1e-4);
      const rawAz = (actualDz / Math.max(dt, 1e-4) - prevVz) / Math.max(dt, 1e-4);
      const localAfwd = rawAx * sinY + rawAz * cosY;
      const localAlat = rawAx * cosY - rawAz * sinY;
      state.accelFwd = lerp(state.accelFwd, clamp(localAfwd, -18, 18), Math.min(1, dt * 11));
      state.accelLat = lerp(state.accelLat, clamp(localAlat, -15, 15), Math.min(1, dt * 11));

      const targetBank = state.isAirborne
        ? 0
        : clamp((state.speed * state.yawRate) / 13.5, -0.40, 0.40);
      state.turnBank = lerp(state.turnBank, targetBank, 1 - Math.exp(-dt * 11));
      const targetCurve = state.isAirborne ? 0 : clamp(state.yawRate / 4.2, -1.0, 1.0);
      state.turnCurve = lerp(state.turnCurve, targetCurve, 1 - Math.exp(-dt * 12));

      const submergeRatio = smooth01((liveSubmerge - 0.18) / 0.65);

      const windSample = wind?.sampleAt ? wind.sampleAt(state.x, state.z) : null;
      const rootTurn = rig.motion.value.turn || 0;
      const rootTurnVel = rig.motion.velocity?.turn || 0;
      const effYaw = state.yaw + rootTurn;
      const effCosY = Math.cos(effYaw);
      const effSinY = Math.sin(effYaw);
      const effFluidLocalX = fluidRelWorldX * effCosY - fluidRelWorldZ * effSinY;
      const effFluidLocalZ = fluidRelWorldX * effSinY + fluidRelWorldZ * effCosY;
      coupledWind.setContext({
        sample: windSample,
        charYaw: effYaw,
        yawRate: state.yawRate + rootTurnVel,
        yawAccel: state.yawAccel,
        submergeRatio,
        fluidRelLocalX: effFluidLocalX,
        fluidRelLocalZ: effFluidLocalZ,
      });

      // Step motion -> environmental kinematics -> 2-bone IK -> cloth physics!
      syncTransform();
      rig.step(dt * animRate);
      applyGarmentWaterBuoyancy(dt, effFluidLocalX, effFluidLocalZ, coupledWind.time);

      updateLimbWorldKinematics(dt);
      updateFootShadowsAndFootfalls();

      state.action = rig.motion.action;
      riceInteraction?.update(dt, state);
      waterEffects?.update(dt, state);
    },

    stageForRender(view = 'birdseye') {
      let x = PILGRIM_SPAWN.x;
      let z = PILGRIM_SPAWN.z;
      let yaw = PILGRIM_SPAWN.yaw;
      let action = 'walk';
      let phaseOffset = 0.14;
      let onBridge = false;

      if (view === 'closeup') {
        x = -8.65;
        z = getLane(x) + 0.08;
        const slope = (getLane(x + 0.2) - getLane(x - 0.2)) / 0.4;
        yaw = Math.atan2(1, slope);
        action = 'walk';
        phaseOffset = 0.62;
        onBridge = true;
      } else if (view === 'water') {
        z = 6.32;
        const mid = river(z);
        const spanW = width(z);
        x = mid + spanW * 0.44;
        for (let s = 0.25; s <= 0.78; s += 0.015) {
          const candX = mid + spanW * s;
          const sup = supportSurfaceAt(candX, z, false);
          const d = waterDepthForSupportY(candX, z, sup.y, false);
          if (!sup.rock && d >= 0.31 && d <= 0.39) {
            x = candX;
            break;
          }
        }
        yaw = -2.18;
        action = 'walk';
        phaseOffset = 0.64; // High-stepping swing foot lifting cleanly through water!
        onBridge = false;
      }

      state.x = x;
      state.z = z;
      state.yaw = yaw;
      state.onBridge = onBridge;
      state.crouched = false;
      state.isAirborne = false;
      state.jumpLift = 0;
      state.accelFwd = 0;
      state.accelLat = 0;
      state.turnBank = 0;
      state.turnCurve = 0;
      state.steerLead = 0;
      state.steerGaze = 0;
      state.steerNeck = 0;
      state.steerThorax = 0;
      state.steerPelvis = 0;
      state.cutImpulse = 0;
      state.cutDir = 1;
      state.pivotImpulse = 0;
      state.strideMobility = 1;
      const sup = supportSurfaceAt(x, z, onBridge);
      state.groundY = sup.y;
      state.standingRock = sup.rock;
      state.wadeDepth = waterDepthForSupportY(x, z, state.groundY, onBridge);
      state.wetHeight = state.wadeDepth > 0.02 ? state.wadeDepth + 0.04 : 0;
      state.wetness = state.wadeDepth > 0.02 ? 1.0 : 0;
      state.waterlogSaturation = state.wadeDepth > 0.02 ? 0.35 : 0;
      state.wadeGaitRatio = smooth01((state.wadeDepth - 0.07) / 0.62);
      state.riceGaitRatio =
        !onBridge && state.wadeDepth < 0.04 && riceInteraction?.isInRiceZone?.(x, z) ? 1.0 : 0.0;
      state.lanternLift = smooth01((state.wadeDepth - 0.2) / 0.55);
      state.speed = action === 'walk' ? 1.65 : 0;

      const streamFlow = streamFlowAt(z);
      const vx = Math.sin(yaw) * state.speed;
      const vz = Math.cos(yaw) * state.speed;
      const fluidRelWorldX = streamFlow.tx * STREAM_SPEED - vx;
      const fluidRelWorldZ = streamFlow.tz * STREAM_SPEED - vz;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const fluidRelLocalX = fluidRelWorldX * cosY - fluidRelWorldZ * sinY;
      const fluidRelLocalZ = fluidRelWorldX * sinY + fluidRelWorldZ * cosY;
      state.hydroDragEffort = clamp(Math.max(0, -fluidRelLocalZ) / 3.0, 0, 1.2);

      coupledWind.setContext({
        sample: {
          strength: 0.92,
          targetStrength: 0.92,
          dirX: 0.96,
          dirZ: -0.28,
          gust: 0.54,
          eddy: 0.61,
          gustEnv: 0.9,
        },
        charYaw: yaw,
        yawRate: 0,
        submergeRatio: smooth01((state.wadeDepth - 0.18) / 0.65),
        fluidRelLocalX,
        fluidRelLocalZ,
      });

      rig.motion.fade = null;
      rig.motion.action = action;
      rig.motion.phase = 0;
      rig.motion.turnBase = 0;
      const warmupSteps = Math.max(96, Math.round((durations[action] + phaseOffset * durations[action]) * 60));
      for (let i = 0; i < warmupSteps; i++) {
        rig.step(1 / 60, i === warmupSteps - 1);
      }
      applyGarmentWaterBuoyancy(0, fluidRelLocalX, fluidRelLocalZ, coupledWind.time);

      syncTransform();
      updateLimbWorldKinematics(0);
      updateFootShadowsAndFootfalls();

      if (view === 'water' && state.wadeDepth > 0.02) {
        waterEffects?.stageForWaterRender(
          x,
          z,
          yaw,
          state.wadeDepth,
          state.footLX,
          state.footLZ,
          state.footRX,
          state.footRZ,
          state.staffWaterX,
          state.staffWaterZ,
          state.staffSubDepth
        );
      } else if (view === 'birdseye' && riceInteraction) {
        riceInteraction.update(1 / 60, { ...state, vx, vz, speed: 2.2 });
      }
    },
  };
}
