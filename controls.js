import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export function attachControls({ scene, camera, renderer, getHeight, getDeck, getLane, wind }) {
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  // Compute walkable ground height including the wooden arched bridge deck and water surface
  const surfaceHeight = (x, z) => {
    let y = getHeight(x, z);
    if (x >= -11.45 && x <= -2.55 && Math.abs(z - getLane(x)) < 1.35) {
      y = Math.max(y, getDeck(x) + 0.08);
    }
    return Math.max(y, 0.05);
  };

  // Responsive viewport setup
  camera.far = 260;
  const resize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
  };
  resize();
  window.addEventListener('resize', resize);

  // OrbitControls setup
  const orbit = new OrbitControls(camera, renderer.domElement);
  orbit.enableDamping = true;
  orbit.dampingFactor = 0.065;
  orbit.screenSpacePanning = false;
  orbit.rotateSpeed = 0.72;
  orbit.panSpeed = 0.85;
  orbit.zoomSpeed = 0.95;
  orbit.minDistance = 2.2;
  orbit.maxDistance = 95;
  orbit.maxPolarAngle = Math.PI * 0.495;
  orbit.target.set(0, 0, 0);
  orbit.update();

  // State
  let mode = 'orbit'; // 'orbit' | 'walk'
  const keys = new Set();
  const walk = {
    x: 3.8,
    z: 12.2,
    y: surfaceHeight(3.8, 12.2) + 1.82,
    vy: 0,
    grounded: true,
    yaw: 0.56,
    pitch: -0.07,
    eyeHeight: 1.82,
    dragging: false,
    lastX: 0,
    lastY: 0,
    pointerLocked: false,
  };

  // Smooth camera transition
  let transition = null;
  const startTransition = ({ pos, target, fov, nextMode, duration = 0.65 }) => {
    const currentTarget =
      mode === 'orbit'
        ? orbit.target.clone()
        : camera.position.clone().add(new T.Vector3(0, 0, -8).applyQuaternion(camera.quaternion));
    transition = {
      startTime: performance.now(),
      durationMs: duration * 1000,
      fromPos: camera.position.clone(),
      toPos: pos.clone(),
      fromTarget: currentTarget,
      toTarget: target.clone(),
      fromFov: camera.fov,
      toFov: fov,
      nextMode,
    };
  };

  const cancelTransition = () => {
    transition = null;
  };

  const presets = [
    {
      id: '1',
      label: '鸟瞰全景',
      mode: 'orbit',
      pos: () => new T.Vector3(0, 32, 46),
      target: () => new T.Vector3(0, 0, 0),
      fov: 30,
    },
    {
      id: '2',
      label: '田间步行',
      mode: 'walk',
      pos: () => new T.Vector3(3.8, surfaceHeight(3.8, 12.2) + 1.82, 12.2),
      target: () => new T.Vector3(-0.25, surfaceHeight(-0.25, 7.65) + 1.4, 7.2),
      fov: 58,
    },
    {
      id: '3',
      label: '稻草人',
      mode: 'orbit',
      pos: () => new T.Vector3(3.6, surfaceHeight(3.6, 11.4) + 2.5, 11.4),
      target: () => new T.Vector3(-0.25, surfaceHeight(-0.25, 7.65) + 1.8, 7.65),
      fov: 42,
    },
    {
      id: '4',
      label: '木桥溪流',
      mode: 'orbit',
      pos: () => new T.Vector3(-12.5, 4.8, 10.6),
      target: () => new T.Vector3(-6.8, 1.5, 3.6),
      fov: 45,
    },
    {
      id: '5',
      label: '农舍院落',
      mode: 'orbit',
      pos: () => new T.Vector3(2.4, 5.4, 3.8),
      target: () => new T.Vector3(8.8, 3.0, -5.8),
      fov: 45,
    },
  ];

  // Sync walk state from current camera pose
  const enterWalkFromCamera = (customPos, customTarget) => {
    const p = customPos ? customPos.clone() : camera.position.clone();
    walk.x = clamp(p.x, -34, 34);
    walk.z = clamp(p.z, -34, 21);
    const ground = surfaceHeight(walk.x, walk.z);
    walk.eyeHeight = 1.82;
    walk.y = ground + walk.eyeHeight;
    walk.vy = 0;
    walk.grounded = true;

    const dir = new T.Vector3();
    if (customTarget) {
      dir.copy(customTarget).sub(new T.Vector3(walk.x, walk.y, walk.z)).normalize();
    } else {
      camera.getWorldDirection(dir);
    }
    walk.yaw = Math.atan2(-dir.x, -dir.z);
    walk.pitch = clamp(Math.asin(clamp(dir.y, -0.95, 0.95)), -1.15, 1.15);
  };

  const setMode = (nextMode, { preservePose = true, pos, target } = {}) => {
    if (nextMode === 'walk') {
      mode = 'walk';
      orbit.enabled = false;
      enterWalkFromCamera(pos, target);
      if (preservePose) {
        camera.fov = 58;
        camera.updateProjectionMatrix();
      }
    } else {
      if (document.pointerLockElement === renderer.domElement) {
        document.exitPointerLock?.();
      }
      mode = 'orbit';
      orbit.enabled = true;
      if (pos && target) {
        camera.position.copy(pos);
        orbit.target.copy(target);
      } else if (preservePose) {
        const forward = new T.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
        orbit.target.copy(camera.position).addScaledVector(forward, 8);
        orbit.target.y = Math.max(orbit.target.y, surfaceHeight(orbit.target.x, orbit.target.z));
      }
      orbit.update();
    }
    updateUI();
  };

  const applyPreset = (preset) => {
    const pos = preset.pos();
    const target = preset.target();
    if (document.pointerLockElement === renderer.domElement) {
      document.exitPointerLock?.();
    }
    startTransition({
      pos,
      target,
      fov: preset.fov,
      nextMode: preset.mode,
    });
    activePresetId = preset.id;
    updateUI();
  };

  let activePresetId = '1';

  // HUD UI
  const style = document.createElement('style');
  style.textContent = `
    .hud-root {
      position: fixed;
      top: 16px;
      left: 16px;
      z-index: 20;
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", sans-serif;
      color: #fdf6e3;
      user-select: none;
      pointer-events: none;
    }
    .hud-panel {
      pointer-events: auto;
      width: 286px;
      padding: 12px 14px;
      border-radius: 14px;
      background: rgba(28, 22, 18, 0.74);
      border: 1px solid rgba(255, 217, 138, 0.24);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.28);
      transition: opacity 0.2s ease, transform 0.2s ease;
    }
    .hud-panel.hidden {
      opacity: 0;
      transform: translateY(-8px);
      pointer-events: none;
    }
    .hud-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 10px;
    }
    .hud-title {
      font-size: 13px;
      font-weight: 600;
      letter-spacing: 0.04em;
      color: #ffe29e;
    }
    .hud-coords {
      font-size: 11px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      color: rgba(253, 246, 227, 0.65);
    }
    .hud-modes {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
      margin-bottom: 10px;
    }
    .hud-btn {
      appearance: none;
      border: 1px solid rgba(255, 224, 160, 0.22);
      background-color: rgba(255, 244, 214, 0.09);
      color: #f8ecd0;
      border-radius: 9px;
      padding: 7px 9px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
    }
    .hud-btn:hover {
      background-color: rgba(255, 216, 130, 0.2);
      border-color: rgba(255, 216, 130, 0.45);
    }
    .hud-btn.active {
      background-color: #e69b35;
      border-color: rgba(255, 232, 168, 0.8);
      color: #1f140c;
      font-weight: 600;
    }
    .hud-presets {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      margin-bottom: 10px;
    }
    .hud-presets .hud-btn {
      padding: 5px 8px;
      font-size: 11.5px;
    }
    .hud-kbd {
      display: inline-block;
      min-width: 14px;
      margin-right: 4px;
      padding: 0 3px;
      border-radius: 4px;
      background: rgba(0, 0, 0, 0.28);
      font-size: 10px;
      text-align: center;
      color: inherit;
      opacity: 0.85;
    }
    .hud-lock-row {
      display: none;
      margin-bottom: 8px;
    }
    .hud-lock-row.visible {
      display: flex;
      gap: 6px;
    }
    .hud-lock-row .hud-btn {
      flex: 1;
      padding: 6px 8px;
      font-size: 11.5px;
    }
    .hud-wind-row {
      margin-bottom: 10px;
      padding-top: 8px;
      border-top: 1px solid rgba(255, 224, 160, 0.14);
    }
    .hud-wind-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 6px;
      font-size: 11.5px;
      color: rgba(253, 246, 227, 0.82);
    }
    .hud-wind-head .hud-btn {
      padding: 3px 8px;
      font-size: 11px;
    }
    .hud-wind-pills {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 5px;
    }
    .hud-wind-pills .hud-btn {
      padding: 5px 4px;
      font-size: 11px;
    }
    .hud-tips {
      font-size: 11px;
      line-height: 1.55;
      color: rgba(253, 246, 227, 0.78);
      border-top: 1px solid rgba(255, 224, 160, 0.14);
      padding-top: 8px;
    }
    .hud-tips b {
      color: #ffe29e;
      font-weight: 600;
    }
    .hud-toggle {
      pointer-events: auto;
      position: fixed;
      top: 16px;
      right: 16px;
      z-index: 21;
      border: 1px solid rgba(255, 217, 138, 0.28);
      background: rgba(28, 22, 18, 0.7);
      color: #ffe29e;
      border-radius: 999px;
      padding: 6px 12px;
      font-size: 12px;
      cursor: pointer;
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
    }
    .hud-toggle:hover {
      background: rgba(45, 34, 24, 0.88);
    }
    .hud-crosshair {
      position: fixed;
      top: 50%;
      left: 50%;
      width: 6px;
      height: 6px;
      margin: -3px 0 0 -3px;
      border-radius: 50%;
      background: rgba(255, 245, 214, 0.75);
      box-shadow: 0 0 6px rgba(0, 0, 0, 0.6);
      pointer-events: none;
      opacity: 0;
      transition: opacity 0.15s ease;
      z-index: 19;
    }
    .hud-crosshair.visible {
      opacity: 1;
    }
  `;
  document.head.append(style);

  const hudRoot = document.createElement('div');
  hudRoot.className = 'hud-root';
  hudRoot.innerHTML = `
    <div class="hud-panel" id="hud-panel">
      <div class="hud-header">
        <span class="hud-title">秋渡 · 漫游控制器</span>
        <span class="hud-coords" id="hud-coords">0.0, 32.0, 46.0</span>
      </div>
      <div class="hud-modes">
        <button class="hud-btn" id="btn-mode-orbit">自由轨道</button>
        <button class="hud-btn" id="btn-mode-walk">贴地步行</button>
      </div>
      <div class="hud-presets" id="hud-presets"></div>
      <div class="hud-lock-row" id="hud-lock-row">
        <button class="hud-btn" id="btn-pointer-lock">锁定鼠标环顾 (Esc 退出)</button>
      </div>
      <div class="hud-wind-row" id="hud-wind-row">
        <div class="hud-wind-head">
          <span>秋风强度 <span class="hud-kbd">V</span></span>
          <button class="hud-btn active" id="btn-wind-ribbons">风丝: 开</button>
        </div>
        <div class="hud-wind-pills" id="hud-wind-pills"></div>
      </div>
      <div class="hud-tips" id="hud-tips"></div>
    </div>
  `;
  document.body.append(hudRoot);

  const toggleBtn = document.createElement('button');
  toggleBtn.className = 'hud-toggle';
  toggleBtn.textContent = '隐藏面板 (H)';
  document.body.append(toggleBtn);

  const crosshair = document.createElement('div');
  crosshair.className = 'hud-crosshair';
  document.body.append(crosshair);

  const panelEl = hudRoot.querySelector('#hud-panel');
  const coordsEl = hudRoot.querySelector('#hud-coords');
  const btnOrbit = hudRoot.querySelector('#btn-mode-orbit');
  const btnWalk = hudRoot.querySelector('#btn-mode-walk');
  const presetsEl = hudRoot.querySelector('#hud-presets');
  const lockRowEl = hudRoot.querySelector('#hud-lock-row');
  const btnPointerLock = hudRoot.querySelector('#btn-pointer-lock');
  const windRowEl = hudRoot.querySelector('#hud-wind-row');
  const windPillsEl = hudRoot.querySelector('#hud-wind-pills');
  const btnWindRibbons = hudRoot.querySelector('#btn-wind-ribbons');
  const tipsEl = hudRoot.querySelector('#hud-tips');

  const windPresets = [
    { label: '静风', value: 0 },
    { label: '微风', value: 0.5 },
    { label: '秋风', value: 1.0 },
    { label: '疾风', value: 1.75 },
  ];
  let activeWindIdx = 2;
  const windButtons = [];

  if (wind) {
    windPresets.forEach((wp, idx) => {
      const b = document.createElement('button');
      b.className = 'hud-btn';
      b.textContent = wp.label;
      b.addEventListener('click', () => {
        activeWindIdx = idx;
        wind.setStrength(wp.value);
        updateUI();
      });
      windPillsEl.append(b);
      windButtons.push(b);
    });
    btnWindRibbons.addEventListener('click', () => {
      wind.setRibbons(!wind.getRibbons());
      updateUI();
    });
  } else {
    windRowEl.style.display = 'none';
  }

  const presetButtons = new Map();
  for (const preset of presets) {
    const b = document.createElement('button');
    b.className = 'hud-btn';
    b.innerHTML = `<span class="hud-kbd">${preset.id}</span>${preset.label}`;
    b.addEventListener('click', () => applyPreset(preset));
    presetsEl.append(b);
    presetButtons.set(preset.id, b);
  }

  let hudHidden = false;
  const setHudHidden = (hidden) => {
    hudHidden = hidden;
    panelEl.classList.toggle('hidden', hidden);
    toggleBtn.textContent = hidden ? '显示面板 (H)' : '隐藏面板 (H)';
  };

  toggleBtn.addEventListener('click', () => setHudHidden(!hudHidden));

  btnOrbit.addEventListener('click', () => {
    cancelTransition();
    activePresetId = null;
    if (mode !== 'orbit') {
      const target = camera.position
        .clone()
        .add(new T.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).multiplyScalar(8));
      const pos = camera.position.clone().add(new T.Vector3(0, 2.5, 4));
      startTransition({ pos, target, fov: 42, nextMode: 'orbit', duration: 0.45 });
    }
    updateUI();
  });

  btnWalk.addEventListener('click', () => {
    cancelTransition();
    activePresetId = null;
    if (mode !== 'walk') {
      const tx = clamp(orbit.target.x, -32, 32);
      const tz = clamp(orbit.target.z, -32, 20);
      const spawn = new T.Vector3(tx, surfaceHeight(tx, tz) + 1.82, tz);
      const lookDir = orbit.target.clone().sub(camera.position);
      lookDir.y = 0;
      if (lookDir.lengthSq() < 0.01) lookDir.set(0, 0, -1);
      lookDir.normalize();
      const target = spawn.clone().addScaledVector(lookDir, 6);
      startTransition({ pos: spawn, target, fov: 58, nextMode: 'walk', duration: 0.55 });
    }
    updateUI();
  });

  btnPointerLock.addEventListener('click', () => {
    if (mode === 'walk') {
      renderer.domElement.requestPointerLock?.();
    }
  });

  const updateUI = () => {
    btnOrbit.classList.toggle('active', mode === 'orbit');
    btnWalk.classList.toggle('active', mode === 'walk');
    lockRowEl.classList.toggle('visible', mode === 'walk');
    crosshair.classList.toggle('visible', mode === 'walk' && walk.pointerLocked);
    btnPointerLock.textContent = walk.pointerLocked ? '已锁定鼠标 (按 Esc 释放)' : '锁定鼠标环顾 (FPS)';
    for (const [id, b] of presetButtons.entries()) {
      b.classList.toggle('active', activePresetId === id);
    }
    if (wind) {
      windButtons.forEach((b, idx) => b.classList.toggle('active', idx === activeWindIdx));
      const ribOn = wind.getRibbons();
      btnWindRibbons.classList.toggle('active', ribOn);
      btnWindRibbons.textContent = ribOn ? '风丝: 开' : '风丝: 关';
    }
    if (mode === 'orbit') {
      tipsEl.innerHTML =
        '<b>左键拖拽</b> 旋转 · <b>右键拖拽</b> 平移 · <b>滚轮</b> 缩放<br>' +
        '<b>WASD / 方向键</b> 漫游 · <b>Q/E</b> 升降 · <b>Shift</b> 加速 · <b>R</b> 重置';
    } else {
      tipsEl.innerHTML =
        '<b>WASD / 方向键</b> 贴地行走（可上木桥）· <b>Shift</b> 奔跑<br>' +
        '<b>鼠标拖拽</b> 或 <b>FPS 锁定</b> 环顾 · <b>Space</b> 跳跃 · <b>C</b> 蹲下看稻穗';
    }
  };
  updateUI();

  // Pointer & keyboard handlers
  const canvas = renderer.domElement;
  canvas.style.cursor = 'grab';

  orbit.addEventListener('start', () => {
    cancelTransition();
    activePresetId = null;
    updateUI();
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (mode !== 'walk') {
      canvas.style.cursor = 'grabbing';
      return;
    }
    if (e.button === 0 && !walk.pointerLocked) {
      cancelTransition();
      walk.dragging = true;
      walk.lastX = e.clientX;
      walk.lastY = e.clientY;
      canvas.setPointerCapture?.(e.pointerId);
      canvas.style.cursor = 'grabbing';
    }
  });

  window.addEventListener('pointermove', (e) => {
    if (mode !== 'walk') return;
    if (walk.pointerLocked) {
      walk.yaw -= e.movementX * 0.0023;
      walk.pitch = clamp(walk.pitch - e.movementY * 0.0023, -1.2, 1.2);
    } else if (walk.dragging) {
      const dx = e.clientX - walk.lastX;
      const dy = e.clientY - walk.lastY;
      walk.lastX = e.clientX;
      walk.lastY = e.clientY;
      walk.yaw -= dx * 0.0042;
      walk.pitch = clamp(walk.pitch - dy * 0.0042, -1.2, 1.2);
    }
  });

  window.addEventListener('pointerup', (e) => {
    walk.dragging = false;
    if (canvas.hasPointerCapture?.(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }
    canvas.style.cursor = mode === 'walk' && walk.pointerLocked ? 'none' : 'grab';
  });

  canvas.addEventListener('wheel', (e) => {
    if (mode === 'walk') {
      e.preventDefault();
      camera.fov = clamp(camera.fov + Math.sign(e.deltaY) * 2.5, 32, 78);
      camera.updateProjectionMatrix();
    }
  }, { passive: false });

  document.addEventListener('pointerlockchange', () => {
    walk.pointerLocked = document.pointerLockElement === canvas;
    canvas.style.cursor = walk.pointerLocked ? 'none' : 'grab';
    updateUI();
  });

  window.addEventListener('keydown', (e) => {
    if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }

    if (!e.repeat) {
      if (code === 'KeyH') {
        setHudHidden(!hudHidden);
        return;
      }
      if (code === 'KeyR') {
        applyPreset(presets[0]);
        return;
      }
      if (code === 'KeyF') {
        if (mode === 'orbit') btnWalk.click();
        else btnOrbit.click();
        return;
      }
      if (code === 'KeyV' && wind) {
        activeWindIdx = (activeWindIdx + 1) % windPresets.length;
        wind.setStrength(windPresets[activeWindIdx].value);
        updateUI();
        return;
      }
      const preset = presets.find((p) => `Digit${p.id}` === code);
      if (preset) {
        applyPreset(preset);
        return;
      }
      if (code === 'Space' && mode === 'walk' && walk.grounded) {
        walk.vy = 6.2;
        walk.grounded = false;
      }
    }

    keys.add(code);
    if (
      [
        'KeyW',
        'KeyA',
        'KeyS',
        'KeyD',
        'KeyQ',
        'KeyE',
        'ArrowUp',
        'ArrowDown',
        'ArrowLeft',
        'ArrowRight',
      ].includes(code)
    ) {
      cancelTransition();
      activePresetId = null;
      updateUI();
    }
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  window.addEventListener('blur', () => {
    keys.clear();
    walk.dragging = false;
  });

  // Reusable vectors
  const fwd = new T.Vector3();
  const right = new T.Vector3();
  const move = new T.Vector3();
  const upVec = new T.Vector3(0, 1, 0);
  const euler = new T.Euler(0, 0, 0, 'YXZ');

  let lastTime = performance.now();
  let hudTick = 0;

  const animate = (now) => {
    requestAnimationFrame(animate);
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;

    if (transition) {
      const progress = Math.min(1, (now - transition.startTime) / transition.durationMs);
      const ease = 1 - Math.pow(1 - progress, 3);
      camera.position.lerpVectors(transition.fromPos, transition.toPos, ease);
      const look = new T.Vector3().lerpVectors(transition.fromTarget, transition.toTarget, ease);
      camera.fov = lerp(transition.fromFov, transition.toFov, ease);
      camera.updateProjectionMatrix();
      camera.lookAt(look);

      if (progress >= 1) {
        const done = transition;
        transition = null;
        setMode(done.nextMode, { preservePose: false, pos: done.toPos, target: done.toTarget });
      }
    } else if (mode === 'orbit') {
      const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 2.3 : 1;
      const distScale = clamp(camera.position.distanceTo(orbit.target) * 0.38, 4.5, 22);
      const speed = distScale * sprint * dt;

      camera.getWorldDirection(fwd);
      fwd.y = 0;
      if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1);
      fwd.normalize();
      right.crossVectors(fwd, upVec).normalize();

      move.set(0, 0, 0);
      if (keys.has('KeyW') || keys.has('ArrowUp')) move.add(fwd);
      if (keys.has('KeyS') || keys.has('ArrowDown')) move.sub(fwd);
      if (keys.has('KeyD') || keys.has('ArrowRight')) move.add(right);
      if (keys.has('KeyA') || keys.has('ArrowLeft')) move.sub(right);
      if (move.lengthSq() > 0) {
        move.normalize().multiplyScalar(speed);
        camera.position.add(move);
        orbit.target.add(move);
      }

      let lift = 0;
      if (keys.has('KeyE')) lift += 1;
      if (keys.has('KeyQ')) lift -= 1;
      if (lift !== 0) {
        const dy = lift * speed * 0.7;
        camera.position.y += dy;
        orbit.target.y += dy;
      }

      orbit.target.x = clamp(orbit.target.x, -35, 35);
      orbit.target.z = clamp(orbit.target.z, -38, 22);
      orbit.target.y = clamp(orbit.target.y, -0.5, 20);
      orbit.update();

      const minCamY = surfaceHeight(camera.position.x, camera.position.z) + 0.45;
      if (camera.position.y < minCamY) {
        camera.position.y = minCamY;
      }
    } else {
      // Walk mode
      const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 2.15 : 1;
      const crouching = keys.has('KeyC');
      const targetEye = crouching ? 1.02 : 1.82;
      walk.eyeHeight = lerp(walk.eyeHeight, targetEye, clamp(dt * 12, 0, 1));

      const baseSpeed = crouching ? 3.0 : 5.4;
      const speed = baseSpeed * sprint * dt;

      const sinY = Math.sin(walk.yaw);
      const cosY = Math.cos(walk.yaw);
      let mx = 0;
      let mz = 0;
      if (keys.has('KeyW') || keys.has('ArrowUp')) {
        mx -= sinY;
        mz -= cosY;
      }
      if (keys.has('KeyS') || keys.has('ArrowDown')) {
        mx += sinY;
        mz += cosY;
      }
      if (keys.has('KeyD') || keys.has('ArrowRight')) {
        mx += cosY;
        mz -= sinY;
      }
      if (keys.has('KeyA') || keys.has('ArrowLeft')) {
        mx -= cosY;
        mz += sinY;
      }
      const len = Math.hypot(mx, mz);
      if (len > 0) {
        walk.x = clamp(walk.x + (mx / len) * speed, -34, 34);
        walk.z = clamp(walk.z + (mz / len) * speed, -34, 21);
      }

      const ground = surfaceHeight(walk.x, walk.z);
      const minY = ground + walk.eyeHeight;
      if (!walk.grounded) {
        walk.vy -= 16.5 * dt;
        walk.y += walk.vy * dt;
        if (walk.y <= minY) {
          walk.y = minY;
          walk.vy = 0;
          walk.grounded = true;
        }
      } else {
        walk.y = lerp(walk.y, minY, clamp(dt * 14, 0, 1));
      }

      // Subtle walking head-bob while moving on ground
      const bob =
        len > 0 && walk.grounded ? Math.sin(now * (sprint > 1 ? 0.015 : 0.01)) * 0.045 : 0;
      camera.position.set(walk.x, walk.y + bob, walk.z);
      euler.set(walk.pitch, walk.yaw, 0, 'YXZ');
      camera.quaternion.setFromEuler(euler);
    }

    wind?.update(dt);
    renderer.render(scene, camera);

    hudTick += dt;
    if (hudTick > 0.12) {
      hudTick = 0;
      coordsEl.textContent = `${camera.position.x.toFixed(1)}, ${camera.position.y.toFixed(1)}, ${camera.position.z.toFixed(1)}`;
    }
  };

  requestAnimationFrame(animate);

  // Expose debug hook for automated checks or console inspection
  window.sceneControls = {
    applyPreset: (id) => {
      const p = presets.find((item) => item.id === String(id));
      if (p) applyPreset(p);
    },
    setMode,
    getMode: () => mode,
    camera,
    orbit,
    wind,
  };
}
