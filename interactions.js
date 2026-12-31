import * as T from 'three';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const sat = (x) => Math.max(0, Math.min(1, x));
const smooth01 = (x) => {
  const t = sat(x);
  return t * t * (3 - 2 * t);
};

function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ============================================================================
// 1. Spatial Stone & Outcrop Registry
//    - Eliminates stone <-> rice/grass root & wind-sway clipping
//    - Provides 3D domed rock top elevations for step-up (<=0.32m) & jump-up
// ============================================================================
export function createStoneRegistry() {
  const CELL = 2.0;
  const stones = [];
  const buckets = new Map();

  const keyOf = (ix, iz) => `${ix},${iz}`;

  function add({
    x,
    z,
    rx,
    rz = rx,
    angle = 0,
    yBase = 0,
    yTop = 0,
    climbable = true,
    repelWeight = 1,
  }) {
    const maxR = Math.max(rx, rz);
    if (maxR < 0.045) return;
    const item = {
      id: stones.length,
      x,
      z,
      rx,
      rz,
      cosA: Math.cos(angle),
      sinA: Math.sin(angle),
      maxR,
      yBase,
      yTop,
      groundY: undefined,
      climbable,
      repelWeight,
    };
    stones.push(item);

    const reach = maxR + 1.05;
    const x0 = Math.floor((x - reach) / CELL);
    const x1 = Math.floor((x + reach) / CELL);
    const z0 = Math.floor((z - reach) / CELL);
    const z1 = Math.floor((z + reach) / CELL);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const k = keyOf(ix, iz);
        let list = buckets.get(k);
        if (!list) {
          list = [];
          buckets.set(k, list);
        }
        list.push(item);
      }
    }
  }

  function nearby(x, z) {
    return buckets.get(keyOf(Math.floor(x / CELL), Math.floor(z / CELL))) || [];
  }

  function ellipseMetrics(st, x, z) {
    const dx = x - st.x;
    const dz = z - st.z;
    const lx = dx * st.cosA - dz * st.sinA;
    const lz = dx * st.sinA + dz * st.cosA;
    const q = Math.hypot(lx / st.rx, lz / st.rz);
    const approxEdgeDist = (q - 1) * st.maxR;
    return { dx, dz, lx, lz, q, approxEdgeDist };
  }

  function queryFoliage(x, z, terrainY, isVerge = false) {
    const list = nearby(x, z);
    if (!list.length) {
      return { culled: false, scaleMul: 1, offsetX: 0, offsetZ: 0, repelX: 0, repelZ: 0 };
    }

    let scaleMul = 1;
    let offsetX = 0;
    let offsetZ = 0;
    let repelX = 0;
    let repelZ = 0;

    const cullPad = isVerge ? 0.08 : 0.19;
    const taperSpan = isVerge ? 0.3 : 0.56;
    const repelSpan = isVerge ? 0.42 : 0.88;

    for (let i = 0; i < list.length; i++) {
      const st = list[i];
      const protrusion = st.yTop - terrainY;
      if (protrusion < 0.025) continue;

      const { dx, dz, approxEdgeDist } = ellipseMetrics(st, x, z);
      if (approxEdgeDist < cullPad) {
        return { culled: true, scaleMul: 0, offsetX: 0, offsetZ: 0, repelX: 0, repelZ: 0 };
      }

      const dLen = Math.hypot(dx, dz) || 1;
      const nx = dx / dLen;
      const nz = dz / dLen;

      if (approxEdgeDist < cullPad + taperSpan) {
        const t = smooth01((approxEdgeDist - cullPad) / taperSpan);
        const minScale = isVerge ? 0.46 : 0.58;
        scaleMul = Math.min(scaleMul, lerp(minScale, 1.0, t));
        const nudge = (1 - t) * (isVerge ? 0.06 : 0.1);
        offsetX += nx * nudge;
        offsetZ += nz * nudge;
      }

      if (approxEdgeDist < repelSpan && st.repelWeight > 0) {
        const heightWeight = smooth01((protrusion - 0.03) / 0.18) * st.repelWeight;
        const proximity = 1 - smooth01(approxEdgeDist / repelSpan);
        const strength = proximity * heightWeight * (isVerge ? 0.34 : 0.62);
        repelX += nx * strength;
        repelZ += nz * strength;
      }
    }

    const rMag = Math.hypot(repelX, repelZ);
    if (rMag > 0.85) {
      repelX = (repelX / rMag) * 0.85;
      repelZ = (repelZ / rMag) * 0.85;
    }

    return { culled: false, scaleMul, offsetX, offsetZ, repelX, repelZ };
  }

  function rockHeightAt(x, z, terrainY, maxAllowedTop = Infinity, getHeight = null) {
    const list = nearby(x, z);
    let bestY = -Infinity;
    let bestRock = null;
    for (let i = 0; i < list.length; i++) {
      const st = list[i];
      if (!st.climbable || st.yTop <= terrainY + 0.04) continue;
      if (st.groundY === undefined && getHeight) st.groundY = getHeight(st.x, st.z);
      const rockProtrusion = st.groundY !== undefined ? st.yTop - st.groundY : st.yTop - terrainY;
      if (rockProtrusion > 0.32 && st.yTop > maxAllowedTop) continue;
      const { q } = ellipseMetrics(st, x, z);
      if (q <= 1.06) {
        const dome = Math.sqrt(Math.max(0, 1 - Math.min(1, q * 0.94) ** 2));
        const base = Math.min(terrainY, st.yBase);
        const surfY = lerp(terrainY, st.yTop, smooth01(dome * 1.18));
        if (surfY > bestY && surfY >= base) {
          bestY = surfY;
          bestRock = st;
        }
      }
    }
    return { y: bestY, rock: bestRock };
  }

  function projectTallRocks(pos, currentFootY, charRadius, maxStepUp = 0.32, getHeight) {
    const list = nearby(pos.x, pos.z);
    if (!list.length) return;

    for (let i = 0; i < list.length; i++) {
      const st = list[i];
      if (st.groundY === undefined) {
        st.groundY = getHeight(st.x, st.z);
      }
      const rockProtrusion = st.yTop - st.groundY;
      if (st.climbable && rockProtrusion <= maxStepUp) continue;
      if (!st.climbable && rockProtrusion < 0.22) continue;

      const stepNeeded = st.yTop - currentFootY;
      if (st.climbable && stepNeeded <= maxStepUp) {
        continue;
      }

      const dx = pos.x - st.x;
      const dz = pos.z - st.z;
      const lx = dx * st.cosA - dz * st.sinA;
      const lz = dx * st.sinA + dz * st.cosA;
      const ex = st.rx * 0.92 + charRadius;
      const ez = st.rz * 0.92 + charRadius;
      const q = Math.hypot(lx / ex, lz / ez);
      if (q < 1) {
        if (q > 1e-4) {
          const nlx = lx / q;
          const nlz = lz / q;
          pos.x = st.x + nlx * st.cosA + nlz * st.sinA;
          pos.z = st.z - nlx * st.sinA + nlz * st.cosA;
        } else {
          pos.x += ex;
        }
      }
    }
  }

  return {
    stones,
    add,
    queryFoliage,
    rockHeightAt,
    projectTallRocks,
  };
}

// ============================================================================
// 2. Viscoelastic Cantilever Rice Canopy System (Oryza sativa Mechanics)
//    - Two-zone bilateral wake: narrow sole-stepped basal lodging track +
//      wide lateral garment/thigh V-furrow parting
//    - Two-mode recovery:
//      (a) Fast underdamped cantilever whip-back oscillation (~1.35 Hz, zeta~0.23)
//          excited upon unloading when legs/skirt/brushing hand release stalks
//      (b) Slow viscoelastic basal internode creep recovery (10-15s, wind-assisted)
//    - Live free-hand panicle brushing ("拂穗") at panicle-head elevation
// ============================================================================
export function createRiceInteraction({ scene, getHeight, road, bank, wind }) {
  const TEX_SIZE = 256;
  const MIN_X = -34.0;
  const SPAN_X = 68.0;
  const MIN_Z = -34.0;
  const SPAN_Z = 56.0;
  const TOTAL = TEX_SIZE * TEX_SIZE;

  const pixels = new Uint8Array(TOTAL * 4);
  const dirXBuf = new Float32Array(TOTAL);
  const dirZBuf = new Float32Array(TOTAL);
  // Slow viscoelastic basal internode creep/lodging [0..1]
  const amtBuf = new Float32Array(TOTAL);
  // Fast underdamped cantilever recoil displacement [-1..1] & velocity
  const oscDispBuf = new Float32Array(TOTAL);
  const oscVelBuf = new Float32Array(TOTAL);
  // Tracks live contact load so unloading (contact -> release) fires elastic whip-back impulse!
  const contactBuf = new Float32Array(TOTAL);

  for (let i = 0; i < TOTAL; i++) {
    pixels[i * 4] = 128;
    pixels[i * 4 + 1] = 128;
    pixels[i * 4 + 2] = 0;
    pixels[i * 4 + 3] = 128; // 128 = 0.0 signed oscillation
  }

  const trampleTex = new T.DataTexture(pixels, TEX_SIZE, TEX_SIZE, T.RGBAFormat, T.UnsignedByteType);
  trampleTex.magFilter = T.LinearFilter;
  trampleTex.minFilter = T.LinearFilter;
  trampleTex.wrapS = T.ClampToEdgeWrapping;
  trampleTex.wrapT = T.ClampToEdgeWrapping;
  trampleTex.needsUpdate = true;

  const uniforms = {
    uTrampleMap: { value: trampleTex },
    uTrampleBounds: { value: new T.Vector4(MIN_X, MIN_Z, SPAN_X, SPAN_Z) },
    // Body envelope: (x, z, liveRadius, liveStrength)
    uActorRice: { value: new T.Vector4(999, 999, 0.75, 0) },
    // (moveDirX, moveDirZ, crouchNestStrength, rustleEnergy)
    uActorRiceMotion: { value: new T.Vector4(0, 0, 0, 0) },
    // Right-hand panicle brushing ("拂穗"): (handX, handZ, handRadius, brushEnergy)
    uHandRice: { value: new T.Vector4(999, 999, 0.35, 0) },
    // Jump-landing radial wave: (originX, originZ, currentRadius, waveStrength)
    uRiceShockwave: { value: new T.Vector4(999, 999, 0, 0) },
  };

  let hasActiveCells = false;
  let shockwave = null;
  let huskSpawnAccum = 0;

  function isInRiceZone(x, z) {
    return bank(x, z) > 0.35 && road(x, z) > 0.25 && !(x > 13 && x < 19 && z < -8 && z > -14);
  }

  // Bilateral two-zone canopy stamping:
  // - Central sole/foot core compresses forward-and-downward into basal lodging
  // - Lateral leg/garment shoulders part stalks outward into a V-furrow and store elastic recoil
  function stampBilateralWake({
    wx,
    wz,
    footLX,
    footLZ,
    footRX,
    footRZ,
    outerRadius,
    lodgingPeak,
    elasticPeak,
    mdx,
    mdz,
    isCrouch = false,
  }) {
    const cellW = SPAN_X / TEX_SIZE;
    const cellH = SPAN_Z / TEX_SIZE;
    const cx = ((wx - MIN_X) / SPAN_X) * (TEX_SIZE - 1);
    const cz = ((wz - MIN_Z) / SPAN_Z) * (TEX_SIZE - 1);
    const rx = Math.ceil(outerRadius / cellW) + 1;
    const rz = Math.ceil(outerRadius / cellH) + 1;

    const i0 = Math.max(0, Math.floor(cx - rx));
    const i1 = Math.min(TEX_SIZE - 1, Math.ceil(cx + rx));
    const j0 = Math.max(0, Math.floor(cz - rz));
    const j1 = Math.min(TEX_SIZE - 1, Math.ceil(cz + rz));

    const perpX = -mdz;
    const perpZ = mdx;
    let touched = false;

    for (let j = j0; j <= j1; j++) {
      const pz = MIN_Z + (j / (TEX_SIZE - 1)) * SPAN_Z;
      for (let i = i0; i <= i1; i++) {
        const px = MIN_X + (i / (TEX_SIZE - 1)) * SPAN_X;
        const dx = px - wx;
        const dz = pz - wz;
        const dist = Math.hypot(dx, dz);
        if (dist >= outerRadius) continue;

        const idx = j * TEX_SIZE + i;

        // Distance to actual left/right boot soles for basal internode trampling
        const dFootL = Math.hypot(px - footLX, pz - footLZ);
        const dFootR = Math.hypot(px - footRX, pz - footRZ);
        const dSole = Math.min(dFootL, dFootR);
        const soleCore = isCrouch ? 0 : 1 - smooth01(dSole / 0.34);

        const outerFalloff = 1 - smooth01(dist / outerRadius);
        const lateralSigned = dx * perpX + dz * perpZ;
        const lateralSide = lateralSigned >= 0 ? 1 : -1;

        let pushX;
        let pushZ;
        if (isCrouch) {
          // Radial nest outward around crouched robes
          pushX = dist > 0.03 ? dx / dist : mdx;
          pushZ = dist > 0.03 ? dz / dist : mdz;
        } else {
          // Sole core bends stalks forward along stride; lateral shoulders part stalks sideways in V-furrow!
          const radX = dist > 0.03 ? dx / dist : perpX * lateralSide;
          const radZ = dist > 0.03 ? dz / dist : perpZ * lateralSide;
          const vFurrowX = perpX * lateralSide * 0.72 + mdx * 0.34 + radX * 0.25;
          const vFurrowZ = perpZ * lateralSide * 0.72 + mdz * 0.34 + radZ * 0.25;
          pushX = lerp(vFurrowX, mdx * 0.82 + radX * 0.18, soleCore * 0.75);
          pushZ = lerp(vFurrowZ, mdz * 0.82 + radZ * 0.18, soleCore * 0.75);
        }
        const pLen = Math.hypot(pushX, pushZ) || 1;
        pushX /= pLen;
        pushZ /= pLen;

        // Basal creep lodging is strongest under boot soles, moderate under brushing hem
        const targetLodge = clamp(
          lodgingPeak * (0.46 * Math.pow(outerFalloff, 0.9) + 0.68 * soleCore),
          0,
          1
        );
        // Elastic deflection held while body/skirt is in contact (fires cantilever whip-back on release!)
        const targetContact = clamp(elasticPeak * Math.pow(outerFalloff, 0.7), 0, 1);

        if (targetLodge > 0.005 || targetContact > 0.01) {
          const prev = amtBuf[idx];
          if (targetLodge >= prev * 0.8) {
            const blend = prev < 0.02 ? 1 : clamp((targetLodge / (prev + targetLodge)) * 1.35, 0.22, 1);
            let nx = lerp(dirXBuf[idx], pushX, blend);
            let nz = lerp(dirZBuf[idx], pushZ, blend);
            const nLen = Math.hypot(nx, nz) || 1;
            dirXBuf[idx] = nx / nLen;
            dirZBuf[idx] = nz / nLen;
            amtBuf[idx] = Math.min(1, Math.max(prev, targetLodge));
          }
          // Pin outward elastic deflection while actively in contact with passing body/garment;
          // the instant the character moves past, the stalk releases freely into underdamped whip-back!
          if (targetContact > contactBuf[idx]) {
            contactBuf[idx] = targetContact;
          }
          touched = true;
        }
      }
    }
    if (touched) hasActiveCells = true;
  }

  // Right-hand panicle skimming ("拂穗"): excites delicate elastic oscillation with minimal basal lodging
  function stampHandBrush(hx, hz, radius, brushSpeed, hvx, hvz) {
    const cellW = SPAN_X / TEX_SIZE;
    const cellH = SPAN_Z / TEX_SIZE;
    const cx = ((hx - MIN_X) / SPAN_X) * (TEX_SIZE - 1);
    const cz = ((hz - MIN_Z) / SPAN_Z) * (TEX_SIZE - 1);
    const rx = Math.ceil(radius / cellW) + 1;
    const rz = Math.ceil(radius / cellH) + 1;
    const i0 = Math.max(0, Math.floor(cx - rx));
    const i1 = Math.min(TEX_SIZE - 1, Math.ceil(cx + rx));
    const j0 = Math.max(0, Math.floor(cz - rz));
    const j1 = Math.min(TEX_SIZE - 1, Math.ceil(cz + rz));

    for (let j = j0; j <= j1; j++) {
      const pz = MIN_Z + (j / (TEX_SIZE - 1)) * SPAN_Z;
      for (let i = i0; i <= i1; i++) {
        const px = MIN_X + (i / (TEX_SIZE - 1)) * SPAN_X;
        const dx = px - hx;
        const dz = pz - hz;
        const dist = Math.hypot(dx, dz);
        if (dist >= radius) continue;
        const prox = 1 - smooth01(dist / radius);
        const idx = j * TEX_SIZE + i;
        if (amtBuf[idx] < 0.12) {
          const rxDir = dist > 0.02 ? dx / dist : hvx;
          const rzDir = dist > 0.02 ? dz / dist : hvz;
          const bx = rxDir * 0.65 + hvx * 0.35;
          const bz = rzDir * 0.65 + hvz * 0.35;
          const bLen = Math.hypot(bx, bz) || 1;
          dirXBuf[idx] = bx / bLen;
          dirZBuf[idx] = bz / bLen;
        }
        // Excite underdamped panicle sway velocity directly!
        oscVelBuf[idx] = clamp(oscVelBuf[idx] + prox * brushSpeed * 1.9, -6.5, 6.5);
        hasActiveCells = true;
      }
    }
  }

  function stampShockRing(wx, wz, ringRadius, ringWidth, strength) {
    const cellW = SPAN_X / TEX_SIZE;
    const cellH = SPAN_Z / TEX_SIZE;
    const outer = ringRadius + ringWidth;
    const cx = ((wx - MIN_X) / SPAN_X) * (TEX_SIZE - 1);
    const cz = ((wz - MIN_Z) / SPAN_Z) * (TEX_SIZE - 1);
    const rx = Math.ceil(outer / cellW) + 1;
    const rz = Math.ceil(outer / cellH) + 1;

    const i0 = Math.max(0, Math.floor(cx - rx));
    const i1 = Math.min(TEX_SIZE - 1, Math.ceil(cx + rx));
    const j0 = Math.max(0, Math.floor(cz - rz));
    const j1 = Math.min(TEX_SIZE - 1, Math.ceil(cz + rz));

    for (let j = j0; j <= j1; j++) {
      const pz = MIN_Z + (j / (TEX_SIZE - 1)) * SPAN_Z;
      for (let i = i0; i <= i1; i++) {
        const px = MIN_X + (i / (TEX_SIZE - 1)) * SPAN_X;
        const dx = px - wx;
        const dz = pz - wz;
        const dist = Math.hypot(dx, dz);
        const band = 1 - smooth01(Math.abs(dist - ringRadius) / ringWidth);
        if (band <= 0.01) continue;
        const targetAmt = strength * band;
        const idx = j * TEX_SIZE + i;
        const inv = 1 / Math.max(0.04, dist);
        if (targetAmt > amtBuf[idx] * 0.68) {
          dirXBuf[idx] = lerp(dirXBuf[idx], dx * inv, 0.78);
          dirZBuf[idx] = lerp(dirZBuf[idx], dz * inv, 0.78);
          const nLen = Math.hypot(dirXBuf[idx], dirZBuf[idx]) || 1;
          dirXBuf[idx] /= nLen;
          dirZBuf[idx] /= nLen;
          amtBuf[idx] = Math.min(1, Math.max(amtBuf[idx], targetAmt));
        }
        // Impact shockwave excites outward-then-inward cantilever recoil wave
        oscVelBuf[idx] = clamp(oscVelBuf[idx] + band * strength * 4.2, -7.0, 7.0);
        hasActiveCells = true;
      }
    }
  }

  // Golden grain husks / chaff particle pool
  const HUSK_COUNT = 64;
  const rand = mulberry32(90210);
  const rr = (a, b) => a + (b - a) * rand();
  const huskGeo = new T.ConeGeometry(0.014, 0.055, 4);
  huskGeo.rotateX(Math.PI * 0.5);
  const huskMat = new T.MeshLambertMaterial({
    side: T.DoubleSide,
    stencilWrite: true,
    stencilRef: 0,
    stencilFunc: T.AlwaysStencilFunc,
    stencilZPass: T.ReplaceStencilOp,
  });
  const huskMesh = new T.InstancedMesh(huskGeo, huskMat, HUSK_COUNT);
  huskMesh.frustumCulled = false;

  const huskPalette = [0xffe484, 0xf6be3b, 0xe39e24, 0xfff3b8];
  const husks = [];
  const tmpObj = new T.Object3D();
  const tmpCol = new T.Color();

  for (let i = 0; i < HUSK_COUNT; i++) {
    husks.push({
      active: false,
      age: 0,
      life: 1,
      x: 0,
      y: -99,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      spinX: 0,
      spinY: 0,
      scale: 1,
    });
    tmpCol.setHex(huskPalette[i % huskPalette.length]);
    huskMesh.setColorAt(i, tmpCol);
    tmpObj.position.set(0, -99, 0);
    tmpObj.scale.setScalar(0.0001);
    tmpObj.updateMatrix();
    huskMesh.setMatrixAt(i, tmpObj.matrix);
  }
  huskMesh.instanceColor.needsUpdate = true;
  scene.add(huskMesh);

  function emitHusks(wx, wz, count, burstSpeed = 1.6) {
    if (!isInRiceZone(wx, wz)) return;
    const baseH = getHeight(wx, wz) + 0.65;
    let spawned = 0;
    for (let i = 0; i < HUSK_COUNT && spawned < count; i++) {
      const h = husks[i];
      if (h.active && h.age < h.life * 0.75) continue;
      const ang = rr(0, Math.PI * 2);
      const spd = rr(0.45, 1.15) * burstSpeed;
      h.active = true;
      h.age = 0;
      h.life = rr(0.95, 1.75);
      h.x = wx + Math.cos(ang) * rr(0.08, 0.38);
      h.z = wz + Math.sin(ang) * rr(0.08, 0.38);
      h.y = baseH + rr(-0.18, 0.32);
      h.vx = Math.cos(ang) * spd;
      h.vz = Math.sin(ang) * spd;
      h.vy = rr(1.15, 2.55) * Math.sqrt(burstSpeed);
      h.rx = rr(0, 6.28);
      h.ry = rr(0, 6.28);
      h.rz = rr(0, 6.28);
      h.spinX = rr(-8, 8);
      h.spinY = rr(-8, 8);
      h.scale = rr(0.75, 1.35);
      spawned++;
    }
  }

  function updateHusks(dt) {
    let anyVisible = false;
    const ws = wind?.sampleAt ? wind.sampleAt(0, 0) : null;
    const windVx = ws ? ws.dirX * ws.strength * 2.1 : 0.8;
    const windVz = ws ? ws.dirZ * ws.strength * 2.1 : -0.25;

    for (let i = 0; i < HUSK_COUNT; i++) {
      const h = husks[i];
      if (!h.active) continue;
      h.age += dt;
      if (h.age >= h.life) {
        h.active = false;
        tmpObj.position.set(0, -99, 0);
        tmpObj.scale.setScalar(0.0001);
        tmpObj.updateMatrix();
        huskMesh.setMatrixAt(i, tmpObj.matrix);
        anyVisible = true;
        continue;
      }
      anyVisible = true;
      h.vy -= 4.4 * dt;
      h.vx = lerp(h.vx, windVx, Math.min(1, dt * 2.8));
      h.vz = lerp(h.vz, windVz, Math.min(1, dt * 2.8));
      h.x += h.vx * dt;
      h.y += h.vy * dt;
      h.z += h.vz * dt;
      h.rx += h.spinX * dt;
      h.ry += h.spinY * dt;

      const fade = 1 - Math.pow(h.age / h.life, 2);
      tmpObj.position.set(h.x, h.y, h.z);
      tmpObj.rotation.set(h.rx, h.ry, h.rz);
      tmpObj.scale.setScalar(h.scale * fade);
      tmpObj.updateMatrix();
      huskMesh.setMatrixAt(i, tmpObj.matrix);
    }
    if (anyVisible) {
      huskMesh.instanceMatrix.needsUpdate = true;
    }
  }

  function triggerLandingShockwave(wx, wz, slam = false) {
    if (!isInRiceZone(wx, wz)) return;
    shockwave = { x: wx, z: wz, age: 0, duration: slam ? 0.58 : 0.44, maxRadius: slam ? 3.05 : 2.1 };
    stampBilateralWake({
      wx,
      wz,
      footLX: wx - 0.12,
      footLZ: wz,
      footRX: wx + 0.12,
      footRZ: wz,
      outerRadius: slam ? 1.24 : 0.88,
      lodgingPeak: 0.92,
      elasticPeak: 1.0,
      mdx: 0,
      mdz: 1,
      isCrouch: true,
    });
    emitHusks(wx, wz, slam ? 34 : 18, slam ? 2.25 : 1.55);
  }

  function update(dt, actorState) {
    if (!(dt > 0 && Number.isFinite(dt))) return;

    // 1. Live bilateral body/sole/hand interaction
    if (actorState && !actorState.onBridge && actorState.wadeDepth < 0.08) {
      const {
        x,
        z,
        vx,
        vz,
        speed,
        action,
        crouched,
        isAirborne,
        justLanded,
        footLX = x,
        footLZ = z,
        footRX = x,
        footRZ = z,
        handRX,
        handRY,
        handRZ,
        staffTipX,
        staffTipY,
        staffTipZ,
        staffTipVx = 0,
        staffTipVz = 0,
        staffTipSpeed = 0,
        staffMidX,
        staffMidY,
        staffMidZ,
      } = actorState;
      const moveLen = Math.hypot(vx, vz);
      const mdx = moveLen > 0.05 ? vx / moveLen : Math.sin(actorState.yaw);
      const mdz = moveLen > 0.05 ? vz / moveLen : Math.cos(actorState.yaw);

      if (justLanded) {
        triggerLandingShockwave(x, z, action === 'swing');
      }

      if (isAirborne) {
        uniforms.uActorRice.value.set(x, z, 0.58, 0.32);
        uniforms.uActorRiceMotion.value.set(mdx, mdz, 0, 0.35);
        uniforms.uHandRice.value.set(999, 999, 0.3, 0);
      } else if (crouched) {
        uniforms.uActorRice.value.set(x, z, 1.22, 0.94);
        uniforms.uActorRiceMotion.value.set(mdx, mdz, 1.0, 0.16);
        uniforms.uHandRice.value.set(999, 999, 0.3, 0);
        stampBilateralWake({
          wx: x,
          wz: z,
          footLX,
          footLZ,
          footRX,
          footRZ,
          outerRadius: 0.96,
          lodgingPeak: 0.78,
          elasticPeak: 0.55,
          mdx,
          mdz,
          isCrouch: true,
        });
      } else if (action === 'swing') {
        // Wide martial bow/horse stance parts rice canopy around planted boots
        uniforms.uActorRice.value.set(x, z, 0.92, 0.88);
        uniforms.uActorRiceMotion.value.set(mdx, mdz, 0.22, clamp(0.35 + staffTipSpeed * 0.14, 0.35, 1.25));
        stampBilateralWake({
          wx: x,
          wz: z,
          footLX,
          footLZ,
          footRX,
          footRZ,
          outerRadius: 0.78,
          lodgingPeak: 0.68,
          elasticPeak: 0.86,
          mdx,
          mdz,
        });
      } else if (action === 'run' || speed > 3.2) {
        uniforms.uActorRice.value.set(x, z, 0.96, 1.0);
        uniforms.uActorRiceMotion.value.set(mdx, mdz, 0, clamp(speed / 4.6, 0.35, 1.2));
        stampBilateralWake({
          wx: x,
          wz: z,
          footLX,
          footLZ,
          footRX,
          footRZ,
          outerRadius: 0.84,
          lodgingPeak: 0.93,
          elasticPeak: 0.95,
          mdx,
          mdz,
        });

        huskSpawnAccum += dt * speed * 4.2;
        if (huskSpawnAccum >= 1) {
          const n = Math.min(4, Math.floor(huskSpawnAccum));
          huskSpawnAccum -= n;
          emitHusks(x, z, n, 1.18);
        }
      } else if (speed > 0.16) {
        uniforms.uActorRice.value.set(x, z, 0.74, 0.76);
        uniforms.uActorRiceMotion.value.set(mdx, mdz, 0, clamp(speed / 2.4, 0.22, 0.7));
        stampBilateralWake({
          wx: x,
          wz: z,
          footLX,
          footLZ,
          footRX,
          footRZ,
          outerRadius: 0.62,
          lodgingPeak: 0.62,
          elasticPeak: 0.72,
          mdx,
          mdz,
        });
      } else {
        uniforms.uActorRice.value.set(x, z, 0.6, 0.56);
        uniforms.uActorRiceMotion.value.set(mdx, mdz, 0, 0.08);
        stampBilateralWake({
          wx: x,
          wz: z,
          footLX,
          footLZ,
          footRX,
          footRZ,
          outerRadius: 0.44,
          lodgingPeak: 0.36,
          elasticPeak: 0.32,
          mdx,
          mdz,
        });
      }

      // Martial arts staff sweep ("棍扫稻浪") or free right-hand panicle brushing ("拂穗")
      if (
        !isAirborne &&
        action === 'swing' &&
        staffTipX !== undefined &&
        (isInRiceZone(staffTipX, staffTipZ) || (staffMidX !== undefined && isInRiceZone(staffMidX, staffMidZ)))
      ) {
        const tipGround = getHeight(staffTipX, staffTipZ);
        const relTipY = staffTipY - tipGround;
        if (relTipY >= -0.05 && relTipY <= 1.88 && staffTipSpeed > 0.85) {
          const tLen = Math.hypot(staffTipVx, staffTipVz);
          const tvx = tLen > 0.08 ? staffTipVx / tLen : mdx;
          const tvz = tLen > 0.08 ? staffTipVz / tLen : mdz;
          // Direct low horizontal sweep parts stalks strongly; slightly elevated
          // 360° spin return fans a softer aerodynamic vortex ring all around Pilgrim.
          const heightAtten = 1 - 0.44 * smooth01((relTipY - 1.34) / 0.56);
          const sweepEnergy = clamp((staffTipSpeed / 4.2) * heightAtten, 0.34, 1.38);
          // At full extension the lantern can cross a metre between
          // rendered frames. Fill the sweep instead of leaving isolated dots.
          const steps = Math.min(6, Math.ceil(tLen * dt / 0.27));
          for (let i = 1; i < steps; i++) {
            const t = dt * i / steps;
            const bx = staffTipX - staffTipVx * t;
            const bz = staffTipZ - staffTipVz * t;
            if (isInRiceZone(bx, bz)) stampHandBrush(bx, bz, 0.47, sweepEnergy, tvx, tvz);
          }
          uniforms.uHandRice.value.set(staffTipX, staffTipZ, 0.64, sweepEnergy);
          if (isInRiceZone(staffTipX, staffTipZ)) {
            stampHandBrush(staffTipX, staffTipZ, 0.58, sweepEnergy, tvx, tvz);
          }
          if (staffMidX !== undefined && isInRiceZone(staffMidX, staffMidZ)) {
            const relMidY = staffMidY - getHeight(staffMidX, staffMidZ);
            if (relMidY <= 1.48) {
              stampHandBrush(staffMidX, staffMidZ, 0.46, sweepEnergy * 0.88, tvx, tvz);
            }
          }
          if (staffTipSpeed > 2.8 && isInRiceZone(staffTipX, staffTipZ)) {
            huskSpawnAccum += dt * staffTipSpeed * 3.8;
            if (huskSpawnAccum >= 1) {
              const n = Math.min(6, Math.floor(huskSpawnAccum));
              huskSpawnAccum -= n;
              emitHusks(staffTipX, staffTipZ, n, clamp(staffTipSpeed * 0.28, 1.15, 1.85));
            }
          }
        } else {
          uniforms.uHandRice.value.set(999, 999, 0.35, 0);
        }
      } else if (!isAirborne && !crouched && handRX !== undefined && isInRiceZone(handRX, handRZ)) {
        const localGround = getHeight(handRX, handRZ);
        const relHandY = handRY - localGround;
        if (relHandY >= 0.55 && relHandY <= 1.28) {
          const brushEnergy = clamp(0.25 + speed * 0.28, 0.25, 1.1);
          uniforms.uHandRice.value.set(handRX, handRZ, 0.38, brushEnergy);
          if (speed > 0.2) {
            stampHandBrush(handRX, handRZ, 0.36, clamp(speed / 3.2, 0.25, 1.1), mdx, mdz);
          }
        } else {
          uniforms.uHandRice.value.set(999, 999, 0.35, 0);
        }
      } else {
        uniforms.uHandRice.value.set(999, 999, 0.35, 0);
      }
    } else {
      uniforms.uActorRice.value.set(999, 999, 0.7, 0);
      uniforms.uActorRiceMotion.value.set(0, 0, 0, 0);
      uniforms.uHandRice.value.set(999, 999, 0.35, 0);
    }

    // 2. Expanding jump-landing shockwave
    if (shockwave) {
      shockwave.age += dt;
      const p = shockwave.age / shockwave.duration;
      if (p >= 1) {
        shockwave = null;
        uniforms.uRiceShockwave.value.set(999, 999, 0, 0);
      } else {
        const rad = lerp(0.32, shockwave.maxRadius, 1 - Math.pow(1 - p, 2));
        const str = (1 - p) * 0.92;
        uniforms.uRiceShockwave.value.set(shockwave.x, shockwave.z, rad, str);
        stampShockRing(shockwave.x, shockwave.z, rad, 0.32, str * 0.88);
      }
    }

    // 3. Viscoelastic basal recovery + 2nd-order underdamped cantilever whip-back solver
    if (hasActiveCells) {
      const windStr = wind?.getStrength ? wind.getStrength() : 1.0;
      // Slow viscoelastic creep relaxation (10-15s, gently accelerated by wind shaking)
      const tau = lerp(14.8, 9.8, sat(windStr / 1.75));
      const creepDecay = Math.exp(-dt / tau);

      // Tip-heavy Oryza sativa cantilever natural frequency: omega_n = 8.2 rad/s (~1.31 Hz), zeta = 0.20
      const omega = 8.2;
      const zeta = 0.19 + 0.04 * sat(windStr / 1.5);
      const kDt = omega * omega * dt;
      const denom = 1 + dt * (2 * zeta * omega + kDt);

      let stillActive = false;
      for (let i = 0; i < TOTAL; i++) {
        let a = amtBuf[i];
        let xOsc = oscDispBuf[i];
        let vOsc = oscVelBuf[i];
        const pinned = contactBuf[i];

        if (a <= 0.002 && Math.abs(xOsc) <= 0.004 && Math.abs(vOsc) <= 0.01 && pinned <= 0.004) {
          if (a !== 0 || xOsc !== 0) {
            amtBuf[i] = 0;
            oscDispBuf[i] = 0;
            oscVelBuf[i] = 0;
            contactBuf[i] = 0;
            const p = i * 4;
            pixels[p] = 128;
            pixels[p + 1] = 128;
            pixels[p + 2] = 0;
            pixels[p + 3] = 128;
          }
          continue;
        }

        const heldDisp = pinned * 0.74;
        contactBuf[i] = 0;
        if (heldDisp > xOsc && heldDisp > 0.03) {
          // Unilateral contact constraint: leg/garment pushes stalk outward to peak deflection,
          // never glues it while receding — releasing immediately from peak deflection!
          xOsc = heldDisp;
          vOsc = Math.min(vOsc, -heldDisp * 2.4);
        } else {
          // Free 2nd-order underdamped cantilever whip-back oscillation!
          vOsc = (vOsc - kDt * xOsc) / denom;
          xOsc = clamp(xOsc + vOsc * dt, -1, 1);
        }
        oscVelBuf[i] = vOsc;
        oscDispBuf[i] = xOsc;

        a *= creepDecay;
        if (a <= 0.0025 && Math.abs(xOsc) <= 0.004 && Math.abs(vOsc) <= 0.012) {
          amtBuf[i] = 0;
          oscDispBuf[i] = 0;
          oscVelBuf[i] = 0;
          const p = i * 4;
          pixels[p] = 128;
          pixels[p + 1] = 128;
          pixels[p + 2] = 0;
          pixels[p + 3] = 128;
        } else {
          amtBuf[i] = a;
          stillActive = true;
          const p = i * 4;
          pixels[p] = clamp(Math.round((dirXBuf[i] * 0.5 + 0.5) * 255), 0, 255);
          pixels[p + 1] = clamp(Math.round((dirZBuf[i] * 0.5 + 0.5) * 255), 0, 255);
          pixels[p + 2] = clamp(Math.round(a * 255), 0, 255);
          pixels[p + 3] = clamp(Math.round((xOsc * 0.5 + 0.5) * 255), 0, 255);
        }
      }
      hasActiveCells = stillActive;
      trampleTex.needsUpdate = true;
    }

    updateHusks(dt);
  }

  function clear() {
    dirXBuf.fill(0);
    dirZBuf.fill(0);
    amtBuf.fill(0);
    oscDispBuf.fill(0);
    oscVelBuf.fill(0);
    contactBuf.fill(0);
    for (let i = 0; i < TOTAL; i++) {
      pixels[i * 4] = 128;
      pixels[i * 4 + 1] = 128;
      pixels[i * 4 + 2] = 0;
      pixels[i * 4 + 3] = 128;
    }
    hasActiveCells = false;
    shockwave = null;
    uniforms.uRiceShockwave.value.set(999, 999, 0, 0);
    uniforms.uHandRice.value.set(999, 999, 0.35, 0);
    trampleTex.needsUpdate = true;
  }

  function sampleFlattenAt(wx, wz) {
    const u = clamp((wx - MIN_X) / SPAN_X, 0, 1) * (TEX_SIZE - 1);
    const v = clamp((wz - MIN_Z) / SPAN_Z, 0, 1) * (TEX_SIZE - 1);
    const idx = Math.round(v) * TEX_SIZE + Math.round(u);
    return amtBuf[idx] || 0;
  }

  function sampleOscillationAt(wx, wz) {
    const u = clamp((wx - MIN_X) / SPAN_X, 0, 1) * (TEX_SIZE - 1);
    const v = clamp((wz - MIN_Z) / SPAN_Z, 0, 1) * (TEX_SIZE - 1);
    const idx = Math.round(v) * TEX_SIZE + Math.round(u);
    return oscDispBuf[idx] || 0;
  }

  return {
    uniforms,
    isInRiceZone,
    triggerLandingShockwave,
    sampleFlattenAt,
    sampleOscillationAt,
    update,
    clear,
  };
}

// ============================================================================
// 3. Open-Channel Bluff-Body Hydrodynamics & Lagrangian Wake Advection System
//    - Models each submerged leg (L/R), staff ferrule, and deep-water robe hem
//      as surface-piercing obstacles in open-channel flow U_flow_rel = U_stream - V_obs
//    - Sheds 14 Lagrangian turbulent wake parcels that advect along curved river
//      streamlines, diffuse as sqrt(age), and decay with C2 compact support
// ============================================================================
export function createWaterEffects({ scene, getHeight, river }) {
  const PACKET_SLOTS = 10;
  const TRAIL_SLOTS = 14;
  const wavePackets = Array.from({ length: PACKET_SLOTS }, () => new T.Vector4(0, 0, -99, 0));
  // (x, z, currentRadius, vorticityEnergy)
  const wakeTrail = Array.from({ length: TRAIL_SLOTS }, () => new T.Vector4(999, 999, 0.15, 0));
  const trailState = Array.from({ length: TRAIL_SLOTS }, () => ({
    active: false,
    age: 0,
    maxAge: 1.5,
    x: 999,
    z: 999,
    vx: 0,
    vz: 0,
    r0: 0.11,
    energy0: 0,
  }));

  let packetCursor = 0;
  let trailCursor = 0;
  let trailEmitAccum = 0;
  let trailSideToggle = 1;
  let wakeTime = 0;
  let dripTimer = 0;
  let swingSprayCooldownL = 0;
  let swingSprayCooldownR = 0;
  let staffSplashCooldown = 0;

  const uniforms = {
    uWakeTime: { value: 0 },
    // Body/robe center summary: (x, z, submergedDepth, speed)
    uActorWater: { value: new T.Vector4(999, 999, 0, 0) },
    uActorWaterDir: { value: new T.Vector2(0, 1) },
    // Twin submerged leg cylinders: (legX, legZ, subDepth, effectiveRadius)
    uLegL: { value: new T.Vector4(999, 999, 0, 0.095) },
    uLegR: { value: new T.Vector4(999, 999, 0, 0.095) },
    // Incoming fluid direction past each leg U_in = U_stream - V_leg:
    // (+xy points DOWNSTREAM into separated wake; -xy points UPSTREAM to stagnation bow!)
    // z = |U_in| relative flow speed, w = cylinder Froude number Fr_D = |U_in| / sqrt(g * D)
    uLegFlowL: { value: new T.Vector4(0, 1, 0.56, 0.52) },
    uLegFlowR: { value: new T.Vector4(0, 1, 0.56, 0.52) },
    // Surface-skimming floating skirt/cape envelope in deep water (>0.26m):
    // uBodyWake = (centerX, centerZ, skimmingSubDepth, hemRadius)
    // uBodyFlow = (inDirX, inDirZ, inSpeed, frD)
    uBodyWake: { value: new T.Vector4(999, 999, 0, 0) },
    uBodyFlow: { value: new T.Vector4(0, 1, 0.56, 0.35) },
    // Lantern staff lower ferrule intersection with y=0: (x, z, subDepth, relSpeed)
    uStaffWater: { value: new T.Vector4(999, 999, 0, 0) },
    uWakeTrail: { value: wakeTrail },
    uWavePackets: { value: wavePackets },
  };

  function streamVelocityAt(z) {
    if (!river) return { vx: 0, vz: 0.56 };
    const slope = (river(z + 0.1) - river(z - 0.1)) / 0.2;
    const inv = 1 / Math.hypot(slope, 1);
    const speed = 0.56;
    return { vx: slope * inv * speed, vz: inv * speed };
  }

  function emitWavePacket(wx, wz, strength = 1.0, ageOffset = 0) {
    wavePackets[packetCursor].set(wx, wz, wakeTime - ageOffset, strength);
    packetCursor = (packetCursor + 1) % PACKET_SLOTS;
  }

  function emitTrailParcel(wx, wz, r0, energy, entrainedVx, entrainedVz, preAge = 0) {
    const st = trailState[trailCursor];
    st.active = true;
    st.age = preAge;
    st.maxAge = lerp(1.15, 1.65, sat(energy));
    st.x = wx;
    st.z = wz;
    st.vx = entrainedVx;
    st.vz = entrainedVz;
    st.r0 = r0;
    st.energy0 = energy;
    trailCursor = (trailCursor + 1) % TRAIL_SLOTS;
  }

  // Sparkling water droplet & wet-hem drip pool
  const DROP_COUNT = 96;
  const rand = mulberry32(77341);
  const rr = (a, b) => a + (b - a) * rand();
  const dropGeo = new T.IcosahedronGeometry(0.022, 0);
  const dropMat = new T.MeshBasicMaterial({
    color: 0xeaffff,
    transparent: true,
    opacity: 0.86,
    depthWrite: false,
  });
  const dropMesh = new T.InstancedMesh(dropGeo, dropMat, DROP_COUNT);
  dropMesh.frustumCulled = false;
  dropMesh.renderOrder = 4;

  const drops = [];
  const tmpObj = new T.Object3D();
  const tmpCol = new T.Color();
  const dropTints = [0xffffff, 0xd9fbff, 0xbef5ee, 0xfff9e6];

  for (let i = 0; i < DROP_COUNT; i++) {
    drops.push({
      active: false,
      age: 0,
      life: 0.8,
      x: 0,
      y: -99,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      scale: 1,
      isDrip: false,
    });
    tmpCol.setHex(dropTints[i % dropTints.length]);
    dropMesh.setColorAt(i, tmpCol);
    tmpObj.position.set(0, -99, 0);
    tmpObj.scale.setScalar(0.0001);
    tmpObj.updateMatrix();
    dropMesh.setMatrixAt(i, tmpObj.matrix);
  }
  dropMesh.instanceColor.needsUpdate = true;
  scene.add(dropMesh);

  function spawnSplash(wx, wz, count, energy = 1.0, baseY = 0.03, biasVx = 0, biasVz = 0) {
    let spawned = 0;
    for (let i = 0; i < DROP_COUNT && spawned < count; i++) {
      const d = drops[i];
      if (d.active && d.age < d.life * 0.72) continue;
      const ang = rr(0, Math.PI * 2);
      const radSpd = rr(0.55, 1.95) * energy;
      d.active = true;
      d.isDrip = false;
      d.age = 0;
      d.life = rr(0.45, 0.92);
      d.x = wx + Math.cos(ang) * rr(0.04, 0.2);
      d.z = wz + Math.sin(ang) * rr(0.04, 0.2);
      d.y = baseY + rr(0.01, 0.12);
      d.vx = Math.cos(ang) * radSpd + biasVx * 0.32;
      d.vz = Math.sin(ang) * radSpd + biasVz * 0.32 + 0.22;
      d.vy = rr(1.35, 3.35) * energy;
      d.scale = rr(0.65, 1.35);
      spawned++;
    }
  }

  function spawnHemDrip(wx, groundY, wz, wetHeight) {
    for (let i = 0; i < DROP_COUNT; i++) {
      const d = drops[i];
      if (d.active) continue;
      const ang = rr(0, Math.PI * 2);
      const rad = rr(0.12, 0.28);
      d.active = true;
      d.isDrip = true;
      d.age = 0;
      d.life = 0.55;
      d.x = wx + Math.cos(ang) * rad;
      d.z = wz + Math.sin(ang) * rad;
      d.y = groundY + clamp(wetHeight * rr(0.5, 0.95), 0.18, 0.65);
      d.vx = rr(-0.12, 0.12);
      d.vz = rr(-0.12, 0.12);
      d.vy = -0.15;
      d.scale = rr(0.55, 0.85);
      break;
    }
  }

  function updateDrops(dt) {
    let dirty = false;
    for (let i = 0; i < DROP_COUNT; i++) {
      const d = drops[i];
      if (!d.active) continue;
      dirty = true;
      d.age += dt;
      const floorY = d.isDrip ? getHeight(d.x, d.z) : 0.0;
      if (d.age >= d.life || (d.vy < 0 && d.y <= floorY)) {
        d.active = false;
        tmpObj.position.set(0, -99, 0);
        tmpObj.scale.setScalar(0.0001);
        tmpObj.updateMatrix();
        dropMesh.setMatrixAt(i, tmpObj.matrix);
        continue;
      }
      d.vy -= 9.4 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;

      const fade = 1 - Math.pow(d.age / d.life, 2);
      tmpObj.position.set(d.x, d.y, d.z);
      tmpObj.scale.set(d.scale * fade, d.scale * fade * 1.35, d.scale * fade);
      tmpObj.updateMatrix();
      dropMesh.setMatrixAt(i, tmpObj.matrix);
    }
    if (dirty) {
      dropMesh.instanceMatrix.needsUpdate = true;
    }
  }

  function notifyFootstep(wx, wz, legVx, legVz, speed, wadeDepth) {
    const sv = streamVelocityAt(wz);
    const relSpeed = Math.hypot(legVx - sv.vx, legVz - sv.vz);
    const str = clamp(0.32 + wadeDepth * 0.48 + relSpeed * 0.12, 0.32, 0.95);
    emitWavePacket(wx, wz, str);
    if (relSpeed > 2.1 || (speed > 1.6 && wadeDepth > 0.24)) {
      const cnt = relSpeed > 3.2 ? 9 : 4;
      spawnSplash(wx, wz, cnt, clamp(0.5 + relSpeed * 0.13, 0.5, 1.1), 0.03, legVx, legVz);
    }
  }

  function notifyJumpSplash(wx, wz, wadeDepth, isTakeoff = false, slam = false) {
    const str = clamp(0.98 + wadeDepth * 0.85, 0.98, 1.78);
    emitWavePacket(wx, wz, slam ? 1.5 * str : str);
    spawnSplash(wx, wz, isTakeoff ? 14 : slam ? 46 : 26, isTakeoff ? 1.05 : slam ? 1.92 : 1.4);
  }

  function update(dt, actorState) {
    if (!(dt > 0 && Number.isFinite(dt))) return;
    wakeTime += dt;
    uniforms.uWakeTime.value = wakeTime;
    swingSprayCooldownL = Math.max(0, swingSprayCooldownL - dt);
    swingSprayCooldownR = Math.max(0, swingSprayCooldownR - dt);
    staffSplashCooldown = Math.max(0, staffSplashCooldown - dt);

    // 1. Advect discrete dispersive wave rings downstream with creek flow
    for (let i = 0; i < PACKET_SLOTS; i++) {
      const pkt = wavePackets[i];
      const age = wakeTime - pkt.z;
      if (pkt.w > 0.01 && age >= 0 && age < 2.2) {
        const sv = streamVelocityAt(pkt.y);
        pkt.x += sv.vx * dt * 0.76;
        pkt.y += sv.vz * dt * 0.76;
      }
    }

    // 2. Advect & diffuse Lagrangian separated-wake parcels along curved river streamlines
    for (let i = 0; i < TRAIL_SLOTS; i++) {
      const st = trailState[i];
      if (!st.active) {
        wakeTrail[i].set(999, 999, 0.15, 0);
        continue;
      }
      st.age += dt;
      if (st.age >= st.maxAge) {
        st.active = false;
        wakeTrail[i].set(999, 999, 0.15, 0);
        continue;
      }
      const sv = streamVelocityAt(st.z);
      // Entrained leg momentum relaxes exponentially into the ambient river current
      st.vx = lerp(st.vx, sv.vx, Math.min(1, dt * 4.2));
      st.vz = lerp(st.vz, sv.vz, Math.min(1, dt * 4.2));
      st.x += st.vx * dt;
      st.z += st.vz * dt;

      // Turbulent shear-layer spreading R(t) = R_0 + k * sqrt(t) and C2 smooth decay
      const u = st.age / st.maxAge;
      const life = (1 - u) * (1 - u);
      const radius = st.r0 + 0.25 * Math.sqrt(st.age);
      wakeTrail[i].set(st.x, st.z, radius, st.energy0 * life);
    }

    if (actorState && !actorState.onBridge && actorState.wadeDepth > 0.015) {
      const {
        x,
        z,
        vx,
        vz,
        speed,
        wadeDepth,
        isAirborne,
        footLX = x,
        footLZ = z,
        footLY = actorState.groundY,
        footLVx = vx,
        footLVz = vz,
        footRX = x,
        footRZ = z,
        footRY = actorState.groundY,
        footRVx = vx,
        footRVz = vz,
        staffWaterX,
        staffWaterZ,
        staffSubDepth = 0,
      } = actorState;

      const effDepth = isAirborne ? Math.max(0, wadeDepth - actorState.jumpLift) : wadeDepth;
      uniforms.uActorWater.value.set(x, z, effDepth, speed);
      const vLen = Math.hypot(vx, vz);
      if (vLen > 0.06) {
        uniforms.uActorWaterDir.value.set(vx / vLen, vz / vLen);
      } else {
        uniforms.uActorWaterDir.value.set(Math.sin(actorState.yaw), Math.cos(actorState.yaw));
      }

      const sv = streamVelocityAt(z);
      const legRadius = 0.094;
      const cylDiam = legRadius * 2.0;

      const subL = Math.max(0, -footLY + 0.02);
      const subR = Math.max(0, -footRY + 0.02);

      // Incoming flow past cylinder: U_in = U_stream - V_leg
      // (+U_in points downstream into wake cavity; -U_in points upstream to stagnation bow!)
      const inLx = sv.vx - footLVx;
      const inLz = sv.vz - footLVz;
      const inLSpd = Math.hypot(inLx, inLz);
      const inRx = sv.vx - footRVx;
      const inRz = sv.vz - footRVz;
      const inRSpd = Math.hypot(inRx, inRz);

      const cCyl = Math.sqrt(9.81 * cylDiam);
      const frDL = inLSpd / cCyl;
      const frDR = inRSpd / cCyl;

      uniforms.uLegL.value.set(footLX, footLZ, subL, legRadius);
      uniforms.uLegR.value.set(footRX, footRZ, subR, legRadius);
      uniforms.uLegFlowL.value.set(
        inLSpd > 1e-4 ? inLx / inLSpd : 0,
        inLSpd > 1e-4 ? inLz / inLSpd : 1,
        inLSpd,
        frDL
      );
      uniforms.uLegFlowR.value.set(
        inRSpd > 1e-4 ? inRx / inRSpd : 0,
        inRSpd > 1e-4 ? inRz / inRSpd : 1,
        inRSpd,
        frDR
      );

      // Floating skirt/cape hem surface-skimming bluff envelope when water reaches hem height (>0.26m)
      const hemContact = smooth01((effDepth - 0.26) / 0.22);
      if (hemContact > 0.02) {
        const inBx = sv.vx - vx;
        const inBz = sv.vz - vz;
        const inBSpd = Math.hypot(inBx, inBz);
        const bDirX = inBSpd > 1e-4 ? inBx / inBSpd : 0;
        const bDirZ = inBSpd > 1e-4 ? inBz / inBSpd : 1;
        const hemR = lerp(0.22, 0.33, hemContact);
        const frDB = inBSpd / Math.sqrt(9.81 * hemR * 2.0);
        // Buoyant cape flares slightly toward downstream relative flow
        const hemCx = x + bDirX * 0.055 * hemContact;
        const hemCz = z + bDirZ * 0.055 * hemContact;
        uniforms.uBodyWake.value.set(hemCx, hemCz, hemContact * 0.34, hemR);
        uniforms.uBodyFlow.value.set(bDirX, bDirZ, inBSpd, frDB);
      } else {
        uniforms.uBodyWake.value.set(999, 999, 0, 0);
      }

      if (staffSubDepth > 0.01 && staffWaterX !== undefined) {
        const inStaffSpd = actorState.action === 'swing'
          ? Math.min(7, actorState.staffTipSpeed)
          : Math.hypot(sv.vx - vx, sv.vz - vz);
        uniforms.uStaffWater.value.set(staffWaterX, staffWaterZ, staffSubDepth, inStaffSpd);
      } else {
        uniforms.uStaffWater.value.set(999, 999, 0, 0);
      }

      // Swing-leg free-surface slicing spray: when a submerged shin swings rapidly through shallow/mid water
      if (!isAirborne && speed > 1.35) {
        if (subL > 0.03 && subL < 0.34 && inLSpd > 2.65 && swingSprayCooldownL <= 0) {
          swingSprayCooldownL = 0.32;
          spawnSplash(footLX, footLZ, 4, clamp(inLSpd * 0.22, 0.48, 0.92), 0.025, footLVx, footLVz);
        }
        if (subR > 0.03 && subR < 0.34 && inRSpd > 2.65 && swingSprayCooldownR <= 0) {
          swingSprayCooldownR = 0.32;
          spawnSplash(footRX, footRZ, 4, clamp(inRSpd * 0.22, 0.48, 0.92), 0.025, footRVx, footRVz);
        }
      }

      // Shed soft Lagrangian turbulent wake parcels from outer separated shoulders
      const meanRel = 0.5 * (inLSpd + inRSpd);
      if (effDepth > 0.03 && meanRel > 0.18) {
        trailEmitAccum += dt * (2.5 + speed * 2.6);
        if (trailEmitAccum >= 1) {
          trailEmitAccum -= 1;
          trailSideToggle = -trailSideToggle;
          const useL = trailSideToggle > 0;
          const inBx = sv.vx - vx;
          const inBz = sv.vz - vz;
          const inBLen = Math.hypot(inBx, inBz) || 1;
          const perpX = -inBz / inBLen;
          const perpZ = inBx / inBLen;
          const shoulderR = hemContact > 0.05 ? lerp(0.16, 0.27, hemContact) : 0;
          const sx = hemContact > 0.15 ? x + perpX * trailSideToggle * shoulderR : useL ? footLX : footRX;
          const sz = hemContact > 0.15 ? z + perpZ * trailSideToggle * shoulderR : useL ? footLZ : footRZ;
          const sSub = hemContact > 0.15 ? effDepth : useL ? subL : subR;
          const lvx = useL ? footLVx : footRVx;
          const lvz = useL ? footLVz : footRVz;
          const sRel = useL ? inLSpd : inRSpd;
          if (sSub > 0.02) {
            const evx = lerp(sv.vx, lvx, 0.22);
            const evz = lerp(sv.vz, lvz, 0.22);
            const energy = clamp(0.26 + sSub * 0.48 + sRel * 0.17, 0.24, 0.96);
            const parcelR0 = lerp(legRadius * 1.25, 0.19, hemContact);
            emitTrailParcel(sx, sz, parcelR0, energy, evx, evz);
          }
        }
      }
    } else {
      uniforms.uActorWater.value.set(999, 999, 0, 0);
      uniforms.uLegL.value.set(999, 999, 0, 0.095);
      uniforms.uLegR.value.set(999, 999, 0, 0.095);
      uniforms.uBodyWake.value.set(999, 999, 0, 0);
      uniforms.uStaffWater.value.set(999, 999, 0, 0);
      if (actorState && actorState.wetness > 0.22 && actorState.wadeDepth <= 0.01) {
        dripTimer -= dt * (0.8 + actorState.speed * 0.6) * actorState.wetness;
        if (dripTimer <= 0) {
          dripTimer = 0.16;
          spawnHemDrip(actorState.x, actorState.groundY, actorState.z, actorState.wetHeight);
        }
      }
    }

    // Martial staff cleave / horizontal sweep skimming creek free surface ("棍击溪流、激水成花")
    if (
      actorState &&
      !actorState.onBridge &&
      actorState.action === 'swing' &&
      actorState.staffTipX !== undefined &&
      staffSplashCooldown <= 0
    ) {
      const crossesWater = actorState.staffSubDepth > 0;
      const tx = crossesWater ? actorState.staffWaterX : actorState.staffTipX;
      const ty = actorState.staffTipY;
      const tz = crossesWater ? actorState.staffWaterZ : actorState.staffTipZ;
      const tSpd = actorState.staffTipSpeed || 0;
      const bedY = getHeight(tx, tz);
      const lowAirVortex = actorState.wadeDepth > 0.03 && ty <= 1.15 && tSpd > 3.8;
      if (bedY < -0.025 && (crossesWater || (ty <= 0.08 && ty >= bedY - 0.08) || lowAirVortex) && tSpd > 2.1) {
        staffSplashCooldown = lowAirVortex && !crossesWater ? 0.16 : 0.11;
        const atten = lowAirVortex && !crossesWater ? 0.62 : 1.0;
        const energy = clamp(tSpd * 0.17 * atten, 0.42, 1.25);
        emitWavePacket(tx, tz, clamp((0.45 + tSpd * 0.12) * atten, 0.36, 1.15));
        const bias = Math.min(1, 5 / tSpd);
        spawnSplash(tx, tz, lowAirVortex && !crossesWater ? 5 : tSpd > 4.2 ? 12 : 5, energy, 0.03,
          (actorState.staffTipVx || 0) * bias, (actorState.staffTipVz || 0) * bias);
      }
    }

    updateDrops(dt);
  }

  function stageForWaterRender(wx, wz, yaw, wadeDepth, footLX, footLZ, footRX, footRZ, staffX, staffZ, staffSub = 0) {
    wakeTime = 6.0;
    uniforms.uWakeTime.value = wakeTime;
    const dx = Math.sin(yaw);
    const dz = Math.cos(yaw);
    const walkSpd = 1.65;
    const sv = streamVelocityAt(wz);
    const inVx = sv.vx - dx * walkSpd;
    const inVz = sv.vz - dz * walkSpd;
    const inSpd = Math.hypot(inVx, inVz);
    const legR = 0.094;
    const frD = inSpd / Math.sqrt(9.81 * legR * 2.0);
    const hemContact = smooth01((wadeDepth - 0.26) / 0.22);

    const lx = footLX ?? wx - dz * 0.09;
    const lz = footLZ ?? wz + dx * 0.09;
    const rx = footRX ?? wx + dz * 0.09;
    const rz = footRZ ?? wz - dx * 0.09;

    uniforms.uActorWater.value.set(wx, wz, wadeDepth, walkSpd);
    uniforms.uActorWaterDir.value.set(dx, dz);
    uniforms.uLegL.value.set(lx, lz, wadeDepth, legR);
    uniforms.uLegR.value.set(rx, rz, wadeDepth * 0.65, legR);
    uniforms.uLegFlowL.value.set(inVx / inSpd, inVz / inSpd, inSpd, frD);
    uniforms.uLegFlowR.value.set(inVx / inSpd, inVz / inSpd, inSpd, frD);
    if (hemContact > 0.02) {
      const hemR = lerp(0.22, 0.33, hemContact);
      const frDB = inSpd / Math.sqrt(9.81 * hemR * 2.0);
      uniforms.uBodyWake.value.set(
        wx + (inVx / inSpd) * 0.055 * hemContact,
        wz + (inVz / inSpd) * 0.055 * hemContact,
        hemContact * 0.34,
        hemR
      );
      uniforms.uBodyFlow.value.set(inVx / inSpd, inVz / inSpd, inSpd, frDB);
    } else {
      uniforms.uBodyWake.value.set(999, 999, 0, 0);
    }
    if (staffSub > 0.01 && staffX !== undefined) {
      uniforms.uStaffWater.value.set(staffX, staffZ, staffSub, inSpd);
    }

    // Pre-populate curved river-advected Lagrangian wake trail parcels behind her separated shoulders
    const shoulderOff = lerp(0.11, 0.24, hemContact);
    for (let k = 0; k < 8; k++) {
      const age = 0.12 + k * 0.16;
      const side = k % 2 === 0 ? 1 : -1;
      const px = wx - dx * walkSpd * age + dz * side * shoulderOff + sv.vx * age * 0.82;
      const pz = wz - dz * walkSpd * age - dx * side * shoulderOff + sv.vz * age * 0.82;
      emitTrailParcel(px, pz, lerp(legR * 1.25, 0.18, hemContact), 0.78, sv.vx, sv.vz, age);
    }
    for (let i = 0; i < TRAIL_SLOTS; i++) {
      const st = trailState[i];
      if (!st.active) continue;
      const u = st.age / st.maxAge;
      wakeTrail[i].set(st.x, st.z, st.r0 + 0.25 * Math.sqrt(st.age), st.energy0 * (1 - u) * (1 - u));
    }

    const ages = [0.22, 0.68, 1.22];
    ages.forEach((age, idx) => {
      const side = idx % 2 === 0 ? 1 : -1;
      const px = wx - dx * age * 1.15 + dz * side * 0.1 + sv.vx * age * 0.76;
      const pz = wz - dz * age * 1.15 - dx * side * 0.1 + sv.vz * age * 0.76;
      emitWavePacket(px, pz, lerp(0.76, 0.4, idx / ages.length), age);
    });
  }

  function clear() {
    for (const pkt of wavePackets) pkt.set(0, 0, -99, 0);
    for (let i = 0; i < TRAIL_SLOTS; i++) {
      trailState[i].active = false;
      wakeTrail[i].set(999, 999, 0.15, 0);
    }
    uniforms.uActorWater.set?.(999, 999, 0, 0);
    uniforms.uActorWater.value.set(999, 999, 0, 0);
    uniforms.uLegL.value.set(999, 999, 0, 0.095);
    uniforms.uLegR.value.set(999, 999, 0, 0.095);
    uniforms.uBodyWake.value.set(999, 999, 0, 0);
    uniforms.uStaffWater.value.set(999, 999, 0, 0);
  }

  return {
    uniforms,
    streamVelocityAt,
    emitWavePacket,
    notifyFootstep,
    notifyJumpSplash,
    stageForWaterRender,
    update,
    clear,
  };
}
