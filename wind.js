import * as T from 'three';
import { mapleLeaf } from './trees.js';

function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Match GLSL wHash / wNoise so JS entities react to the exact same gust pockets as the GPU straw shader
function fract(x) {
  return x - Math.floor(x);
}
function wHash(x, y) {
  return fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453);
}
function wNoise(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let fx = x - ix;
  let fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const a = wHash(ix, iy);
  const b = wHash(ix + 1, iy);
  const c = wHash(ix, iy + 1);
  const d = wHash(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}
function noise1D(t, seed = 0) {
  return wNoise(t, seed * 13.7 + 1.9);
}

// Build dedicated scarecrow scarf mesh sharing exact rest pose & vertex colors
export function createScarfMesh(scene, x, y, z, material) {
  const pos = [];
  const col = [];
  const c1 = new T.Color(0xf03517);
  const c2 = new T.Color(0xe62a12);
  const pt = (i, t) => [x + i * 0.143, y + 2.34 + 0.15 * Math.sin(0.66 * i) + i * 0.029 + t, z - 0.12 - i * 0.04];

  for (let j = 0; j < 12; j++) {
    pos.push(...pt(j, 0), ...pt(j, 0.2), ...pt(j + 1, 0.2));
    for (let k = 0; k < 3; k++) col.push(c1.r, c1.g, c1.b);
    pos.push(...pt(j, 0), ...pt(j + 1, 0.2), ...pt(j + 1, 0));
    for (let k = 0; k < 3; k++) col.push(c2.r, c2.g, c2.b);
  }

  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();

  const mesh = new T.Mesh(g, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
  return { mesh, origin: { x, y, z } };
}

export function createWindSystem({ scene, getHeight, windUniforms, scarf }) {
  const rand = mulberry32(20261230);
  const rr = (a, b) => a + (b - a) * rand();
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];

  let targetWind = windUniforms.uWind.value;
  let currentWind = targetWind;
  let ribbonsEnabled = true;
  let elapsed = 0;
  let windTime = 0;

  // Shifting wind direction & intermittent organic gust bursts
  const baseAngle = Math.atan2(-0.28, 0.96);
  let dirX = Math.cos(baseAngle);
  let dirZ = Math.sin(baseAngle);
  let offsetAx = 0;
  let offsetAz = 0;
  let offsetBx = 0;
  let offsetBz = 0;

  // Intermittent gust burst scheduler (natural calm lulls + unscheduled surges)
  let gustEnv = 0.85;
  let burstValue = 0;
  let burstState = 'lull'; // 'lull' | 'rise' | 'hold' | 'fall'
  let burstTimer = rr(1.2, 3.2);
  let burstTarget = 0;
  let burstPeak = 0.6;

  const updateGustEnvelope = (dt) => {
    burstTimer -= dt;
    if (burstTimer <= 0) {
      if (burstState === 'lull') {
        burstState = 'rise';
        burstPeak = rr(0.45, 1.05);
        burstTarget = burstPeak;
        burstTimer = rr(0.7, 1.7);
      } else if (burstState === 'rise') {
        burstState = 'hold';
        burstTarget = burstPeak * rr(0.8, 1.05);
        burstTimer = rr(0.8, 2.4);
      } else if (burstState === 'hold') {
        burstState = 'fall';
        burstTarget = 0;
        burstTimer = rr(1.5, 3.4);
      } else {
        burstState = 'lull';
        burstTarget = 0;
        burstTimer = rr(2.0, 5.8);
      }
    }
    const rate = burstState === 'rise' ? 2.4 : burstState === 'fall' ? 1.15 : 1.5;
    burstValue += (burstTarget - burstValue) * Math.min(1, dt * rate);

    // Combine slow non-periodic breathing noise with burst surges
    const slowBreath =
      0.34 +
      0.34 * noise1D(elapsed * 0.14, 1) +
      0.2 * noise1D(elapsed * 0.37, 2);
    gustEnv = Math.max(0.22, Math.min(1.75, slowBreath + burstValue * 0.78));
  };

  // Sample exact local gust & eddy at world (x, z) matching GPU straw shader
  const sampleField = (x, z) => {
    const qx = wNoise(x * 0.095 - offsetBx, z * 0.095 - offsetBz);
    const qy = wNoise(x * 0.095 - offsetBx + 5.2, z * 0.095 - offsetBz + 1.3);
    const pocket = wNoise(x * 0.068 - offsetAx + (qx - 0.5) * 1.75, z * 0.068 - offsetAz + (qy - 0.5) * 1.75);
    const eddy = wNoise(x * 0.185 - offsetBx * 1.35 + 2.7, z * 0.185 - offsetBz * 1.35 + 8.4);
    const raw = smoothstep(0.26, 0.88, pocket * 0.72 + eddy * 0.28);
    return { gust: raw * raw * gustEnv, eddy };
  };

  // 1. Drifting autumn leaves (320 instances driven by turbulent field)
  const leafCount = 320;
  const leafGeom = mapleLeaf();

  const leafMat = new T.MeshLambertMaterial({
    side: T.DoubleSide,
    stencilWrite: true,
    stencilRef: 0,
    stencilFunc: T.AlwaysStencilFunc,
    stencilZPass: T.ReplaceStencilOp,
  });
  const leafInst = new T.InstancedMesh(leafGeom, leafMat, leafCount);
  leafInst.frustumCulled = false;

  const leafPalette = [0xffb323, 0xf17b12, 0xd34913, 0xe86117, 0xffd147, 0xb83014];
  const leaves = [];
  const tmpColor = new T.Color();
  const tmpObj = new T.Object3D();

  const spawnLeaf = (leaf, initial = false) => {
    if (initial) {
      leaf.x = rr(-31, 30);
      leaf.z = rr(-28, 21);
    } else {
      // Spawn either upwind or shaking loose from random autumn canopy spots
      const fromEdge = rand() < 0.55;
      if (fromEdge) {
        const perpX = -dirZ;
        const perpZ = dirX;
        const spread = rr(-26, 26);
        leaf.x = -dirX * rr(20, 32) + perpX * spread;
        leaf.z = -dirZ * rr(20, 32) + perpZ * spread - 4;
      } else {
        leaf.x = rr(-26, 22);
        leaf.z = rr(-22, 19);
      }
    }
    const ground = getHeight(leaf.x, leaf.z);
    leaf.y = ground + (initial ? rr(0.4, 8.2) : rr(2.2, 8.6));
    leaf.vx = 0;
    leaf.vy = 0;
    leaf.vz = 0;
    leaf.speed = rr(2.1, 4.6);
    leaf.sink = rr(0.32, 0.68);
    leaf.flutterFreq = rr(1.3, 3.1);
    leaf.phase = rr(0, Math.PI * 2);
    leaf.rx = rr(0, Math.PI * 2);
    leaf.ry = rr(0, Math.PI * 2);
    leaf.rz = rr(0, Math.PI * 2);
    leaf.spinX = rr(-3.4, 3.4);
    leaf.spinY = rr(-2.8, 2.8);
    leaf.spinZ = rr(-3.6, 3.6);
    leaf.scale = rr(0.72, 1.45);
  };

  for (let i = 0; i < leafCount; i++) {
    const leaf = {};
    spawnLeaf(leaf, true);
    leaves.push(leaf);
    tmpColor.setHex(pick(leafPalette)).multiplyScalar(rr(0.92, 1.12));
    leafInst.setColorAt(i, tmpColor);
  }
  leafInst.instanceColor.needsUpdate = true;
  scene.add(leafInst);

  // 2. Dynamic non-repeating Zelda wind ribbons (10-slot live pool)
  const RIBBON_SEGS = 44;
  const RIBBON_POOL = 10;
  const ribbonVertShader = `
    attribute vec2 aUv;
    uniform float uTime;
    uniform float uWind;
    uniform float uSeed;
    varying vec2 vUv;
    void main() {
      vUv = aUv;
      vec3 p = position;
      float sway = sin(uTime * 2.1 + aUv.x * 6.5 + uSeed) * 0.12 * uWind;
      p.y += sway;
      p.z += cos(uTime * 1.65 + aUv.x * 5.2 + uSeed * 1.4) * 0.1 * uWind;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    }
  `;
  const ribbonFragShader = `
    uniform float uProgress;
    uniform float uAlpha;
    uniform float uTailLen;
    varying vec2 vUv;
    void main() {
      if (uAlpha < 0.005) discard;
      float head = mix(-0.22, 1.24, uProgress);
      float distBehind = head - vUv.x;
      float trail = smoothstep(0.0, 0.09, distBehind) * (1.0 - smoothstep(uTailLen * 0.25, uTailLen, distBehind));
      float pathFade = sin(clamp(vUv.x, 0.0, 1.0) * 3.14159265);
      float edgeFade = pow(1.0 - abs(vUv.y), 1.65);
      float a = trail * pathFade * edgeFade * uAlpha;
      if (a < 0.01) discard;
      vec3 col = mix(vec3(0.98, 0.96, 0.88), vec3(1.0, 0.995, 0.96), edgeFade);
      gl_FragColor = vec4(col, a);
    }
  `;

  const ribbonIndices = [];
  const baseUvs = [];
  for (let i = 0; i <= RIBBON_SEGS; i++) {
    const u = i / RIBBON_SEGS;
    baseUvs.push(u, 1, u, -1);
    if (i < RIBBON_SEGS) {
      const a = i * 2;
      ribbonIndices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }

  const ribbons = [];
  const ribbonPoolGroup = new T.Group();
  scene.add(ribbonPoolGroup);

  const rebuildRibbonGeometry = (slot) => {
    const posAttr = slot.geom.attributes.position;
    const isHigh = rand() < 0.52;
    const sx = rr(-24, 10);
    const sz = rr(-19, 17);
    const alt = isHigh ? rr(4.2, 8.2) : rr(1.55, 3.1);
    const len = isHigh ? rr(16, 25) : rr(11, 18);
    const width = isHigh ? rr(0.18, 0.25) : rr(0.09, 0.13);
    const hasCurl = rand() < 0.58;
    const curlAmp = hasCurl ? rr(0.5, 1.25) : 0;
    const curlCenter = rr(0.38, 0.74);
    const curlSign = rand() < 0.5 ? 1 : -1;
    const waveAmp = rr(0.35, 0.85);
    const waveFreq = rr(1.4, 2.5);
    const wavePhase = rr(0, Math.PI * 2);

    // Follow live wind direction with a slight organic angle jitter per ribbon
    const ang = Math.atan2(dirZ, dirX) + rr(-0.18, 0.18);
    const rx = Math.cos(ang);
    const rz = Math.sin(ang);
    const px = -rz;
    const pz = rx;

    const pts = [];
    for (let i = 0; i <= RIBBON_SEGS; i++) {
      const u = i / RIBBON_SEGS;
      const d = u * len;
      const curlBell = curlAmp > 0 ? Math.exp(-Math.pow((u - curlCenter) / 0.15, 2)) : 0;
      const curlAngle = (u - curlCenter) * 14.5;
      const lateral =
        Math.sin(u * Math.PI * waveFreq + wavePhase) * waveAmp +
        curlBell * Math.sin(curlAngle) * curlAmp * 0.5 * curlSign;
      const lift =
        Math.sin(u * Math.PI * 1.35 + wavePhase * 0.5) * 0.42 +
        curlBell * (1 - Math.cos(curlAngle)) * curlAmp * 0.4;

      const wx = sx + rx * d + px * lateral;
      const wz = sz + rz * d + pz * lateral;
      const wy = Math.max(getHeight(wx, wz), 0.1) + alt + lift;
      pts.push(new T.Vector3(wx, wy, wz));
    }

    const side = new T.Vector3();
    const tangent = new T.Vector3();
    let idx = 0;
    for (let i = 0; i <= RIBBON_SEGS; i++) {
      const u = i / RIBBON_SEGS;
      const p = pts[i];
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(RIBBON_SEGS, i + 1)];
      tangent.copy(next).sub(prev).normalize();
      side.set(-tangent.z, 0.44, tangent.x).normalize();
      const taper = Math.sin(u * Math.PI) * width;

      posAttr.setXYZ(idx++, p.x + side.x * taper, p.y + side.y * taper, p.z + side.z * taper);
      posAttr.setXYZ(idx++, p.x - side.x * taper, p.y - side.y * taper, p.z - side.z * taper);
    }
    posAttr.needsUpdate = true;

    slot.duration = rr(2.1, 4.1) / Math.max(0.55, 0.6 + 0.45 * currentWind * Math.min(1.4, gustEnv));
    slot.age = 0;
    slot.maxAlpha = rr(0.42, 0.64);
    slot.uniforms.uTailLen.value = rr(0.24, 0.42);
    slot.uniforms.uSeed.value = rr(0, 6.2831);
    slot.active = true;
    slot.mesh.visible = true;
  };

  for (let i = 0; i < RIBBON_POOL; i++) {
    const geom = new T.BufferGeometry();
    geom.setAttribute('position', new T.Float32BufferAttribute(new Float32Array((RIBBON_SEGS + 1) * 2 * 3), 3));
    geom.setAttribute('aUv', new T.Float32BufferAttribute(baseUvs, 2));
    geom.setIndex(ribbonIndices);

    const uniforms = {
      uTime: { value: 0 },
      uWind: { value: currentWind },
      uSeed: { value: rr(0, 6.2831) },
      uProgress: { value: 0 },
      uAlpha: { value: 0 },
      uTailLen: { value: 0.32 },
    };

    const mat = new T.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      vertexShader: ribbonVertShader,
      fragmentShader: ribbonFragShader,
    });

    const mesh = new T.Mesh(geom, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;
    mesh.visible = false;
    ribbonPoolGroup.add(mesh);

    ribbons.push({
      geom,
      mesh,
      uniforms,
      active: false,
      age: 0,
      duration: 3,
      maxAlpha: 0.5,
      cooldown: rr(0.2, 4.8),
    });
  }

  let ribbonVisFade = 1;

  const updateRibbons = (dt) => {
    const targetVis = ribbonsEnabled && currentWind > 0.08 ? 1 : 0;
    ribbonVisFade += (targetVis - ribbonVisFade) * Math.min(1, dt * 5);

    const windMask = smoothstep(0.08, 0.45, currentWind) * ribbonVisFade;
    for (const slot of ribbons) {
      if (slot.active) {
        slot.age += dt;
        const progress = slot.age / slot.duration;
        if (progress >= 1) {
          slot.active = false;
          slot.mesh.visible = false;
          // Longer quiet cooldown in calm lulls, shorter during gusts
          slot.cooldown = rr(1.4, 6.2) / Math.max(0.4, gustEnv * (0.6 + 0.5 * currentWind));
        } else {
          slot.uniforms.uTime.value = elapsed;
          slot.uniforms.uWind.value = currentWind;
          slot.uniforms.uProgress.value = progress;
          slot.uniforms.uAlpha.value = slot.maxAlpha * windMask * Math.min(1.2, 0.65 + 0.4 * currentWind);
        }
      } else if (targetVis > 0.5) {
        slot.cooldown -= dt * (0.65 + 0.55 * gustEnv);
        if (slot.cooldown <= 0) {
          rebuildRibbonGeometry(slot);
        }
      }
    }
  };

  // 3. Scarecrow scarf with turbulent inertia (droops in lulls, whips unevenly in gusts)
  let scarfEnergy = 0.4;
  let scarfFlutterPhase = 0;

  const updateScarf = (dt) => {
    if (!scarf) return;
    const { mesh, origin } = scarf;
    const { x, y, z } = origin;
    const posAttr = mesh.geometry.attributes.position;
    const { gust, eddy } = sampleField(x, z);
    const w = currentWind;

    // Asymmetric cloth inertia: gusts snap scarf taut quickly, lulls let it relax gently
    const targetEnergy = w * (0.14 * gustEnv + 0.95 * gust);
    const inertiaRate = targetEnergy > scarfEnergy ? 6.5 : 2.1;
    scarfEnergy += (targetEnergy - scarfEnergy) * Math.min(1, dt * inertiaRate);
    scarfFlutterPhase += dt * (2.6 + 4.4 * Math.min(1.8, scarfEnergy));

    // Slight scarf direction drift following live wind angle
    const angleDelta = Math.atan2(dirZ, dirX) - baseAngle;
    const cosD = Math.cos(angleDelta * 0.45);
    const sinD = Math.sin(angleDelta * 0.45);

    const pt = (i, t) => {
      const pin = i / 12;
      const pinSq = pin * pin;
      const bx = i * 0.143;
      const bz = -0.12 - i * 0.04;
      const rx = bx * cosD - bz * sinD;
      const rz = bx * sinD + bz * cosD;

      const restWave = 0.15 * Math.sin(0.66 * i);
      // Incommensurate multi-harmonic cloth ripple (non-periodic)
      const ripple =
        0.52 * Math.sin(i * 0.68 - scarfFlutterPhase) +
        0.31 * Math.sin(i * 1.19 - scarfFlutterPhase * 1.618 + 1.3) +
        0.17 * Math.sin(i * 1.93 - scarfFlutterPhase * 2.41 + 2.7);
      const sideWave =
        0.6 * Math.sin(i * 0.54 - scarfFlutterPhase * 0.77 + 0.8) +
        0.4 * Math.sin(i * 1.07 - scarfFlutterPhase * 1.31 + 2.1);

      // Gentle droop during calm lulls, taut horizontal stretch during gusts
      const lullDroop = -pinSq * 0.24 * Math.max(0, 0.5 - scarfEnergy) * Math.min(1, w * 3);
      const dynY = pin * (0.04 + 0.13 * scarfEnergy) * ripple + pinSq * 0.08 * scarfEnergy + lullDroop;
      const dynZ = pinSq * (0.18 * scarfEnergy * sideWave + (eddy - 0.5) * 0.28 * scarfEnergy);
      const dynX = pin * 0.16 * Math.min(1.6, scarfEnergy);

      return [x + rx + dynX, y + 2.34 + restWave + i * 0.029 + dynY + t, z + rz + dynZ];
    };

    let idx = 0;
    for (let j = 0; j < 12; j++) {
      const a = pt(j, 0);
      const b = pt(j, 0.2);
      const c = pt(j + 1, 0.2);
      const d = pt(j + 1, 0);
      posAttr.setXYZ(idx++, a[0], a[1], a[2]);
      posAttr.setXYZ(idx++, b[0], b[1], b[2]);
      posAttr.setXYZ(idx++, c[0], c[1], c[2]);
      posAttr.setXYZ(idx++, a[0], a[1], a[2]);
      posAttr.setXYZ(idx++, c[0], c[1], c[2]);
      posAttr.setXYZ(idx++, d[0], d[1], d[2]);
    }
    posAttr.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
  };

  // 4. Turbulent leaf dynamics
  const updateLeaves = (dt) => {
    const w = currentWind;
    const active = w > 0.015;
    leafInst.visible = active;
    if (!active) return;

    const perpX = -dirZ;
    const perpZ = dirX;

    for (let i = 0; i < leafCount; i++) {
      const lf = leaves[i];
      const { gust, eddy } = sampleField(lf.x, lf.z);

      // Desired turbulent wind velocity at this leaf
      const push = lf.speed * w * (0.22 * gustEnv + 1.35 * gust);
      const swirl = ((eddy - 0.5) * 2.4 + Math.sin(elapsed * lf.flutterFreq + lf.phase) * 0.55) * w * (0.4 + gust);
      const targetVx = dirX * push + perpX * swirl;
      const targetVz = dirZ * push + perpZ * swirl;
      const targetVy =
        -lf.sink +
        gust * 1.55 * w +
        (eddy - 0.45) * 0.75 * w +
        Math.cos(elapsed * lf.flutterFreq * 1.37 + lf.phase) * 0.28;

      // Smooth aerodynamic drag so leaves accelerate and bank organically
      const drag = Math.min(1, dt * 3.8);
      lf.vx += (targetVx - lf.vx) * drag;
      lf.vy += (targetVy - lf.vy) * drag;
      lf.vz += (targetVz - lf.vz) * drag;

      lf.x += lf.vx * dt;
      lf.y += lf.vy * dt;
      lf.z += lf.vz * dt;

      const spinScale = 0.28 + 0.95 * w * (0.35 + gust);
      lf.rx += lf.spinX * spinScale * dt;
      lf.ry += lf.spinY * spinScale * dt;
      lf.rz += lf.spinZ * spinScale * dt;

      const ground = Math.max(getHeight(lf.x, lf.z), 0.05);
      if (lf.x > 34 || lf.x < -35 || lf.z < -34 || lf.z > 25 || lf.y < ground + 0.14 || lf.y > ground + 13) {
        spawnLeaf(lf, false);
      }

      tmpObj.position.set(lf.x, lf.y, lf.z);
      tmpObj.rotation.set(lf.rx, lf.ry, lf.rz);
      tmpObj.scale.setScalar(lf.scale * Math.min(1, w * 3.5));
      tmpObj.updateMatrix();
      leafInst.setMatrixAt(i, tmpObj.matrix);
    }
    leafInst.instanceMatrix.needsUpdate = true;
  };

  updateLeaves(0.016);

  return {
    setStrength(v) {
      targetWind = Math.max(0, Math.min(2.2, v));
    },
    getStrength() {
      return targetWind;
    },
    setRibbons(enabled) {
      ribbonsEnabled = Boolean(enabled);
    },
    getRibbons() {
      return ribbonsEnabled;
    },
    sampleAt(x, z) {
      const { gust, eddy } = sampleField(x, z);
      return {
        strength: currentWind,
        targetStrength: targetWind,
        dirX,
        dirZ,
        gust,
        eddy,
        gustEnv,
      };
    },
    update(dt) {
      elapsed += dt;
      currentWind += (targetWind - currentWind) * Math.min(1, dt * 4.0);
      updateGustEnvelope(dt);

      // Slow organic wind-direction drift (±24° around prevailing autumn breeze)
      const angleShift =
        (noise1D(elapsed * 0.075, 4) - 0.5) * 0.62 +
        (noise1D(elapsed * 0.19, 7) - 0.5) * 0.24;
      const angle = baseAngle + angleShift;
      dirX = Math.cos(angle);
      dirZ = Math.sin(angle);

      // Advect two independent noise planes smoothly along shifting wind direction
      const advSpeed = (0.28 + 0.58 * currentWind * (0.55 + 0.55 * gustEnv)) * dt;
      offsetAx += dirX * advSpeed;
      offsetAz += dirZ * advSpeed;

      // Second noise layer drifts at +23° offset speed so gust pockets constantly morph & dissolve
      const angB = angle + 0.4;
      const advSpeedB = advSpeed * 0.78;
      offsetBx += Math.cos(angB) * advSpeedB;
      offsetBz += Math.sin(angB) * advSpeedB;

      windTime += dt * (0.48 + 0.62 * currentWind * (0.55 + 0.45 * gustEnv));

      windUniforms.uTime.value = windTime;
      windUniforms.uWind.value = currentWind;
      windUniforms.uWindDir.value.set(dirX, dirZ);
      windUniforms.uOffsetA.value.set(offsetAx, offsetAz);
      windUniforms.uOffsetB.value.set(offsetBx, offsetBz);
      windUniforms.uGustEnv.value = gustEnv;

      updateScarf(dt);
      updateLeaves(dt);
      updateRibbons(dt);
    },
  };
}
