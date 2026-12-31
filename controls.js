import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export function attachControls({ scene, camera, renderer, getHeight, getDeck, getLane, wind, pilgrim }) {
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  // Compute safe camera floor height including terrain, arched wooden bridge deck, and water plane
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

  // OrbitControls setup (disabled initially because default mode is 3rd-person Pilgrim control)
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
  orbit.enabled = false;

  // Modes: 'pilgrim' (3rd-person character follow) | 'orbit' (free camera orbit)
  let mode = 'pilgrim';
  let activePresetId = '2';
  const keys = new Set();

  let pendingJump = false;
  let pendingCrouchToggle = false;

  const initialYaw = (pilgrim ? pilgrim.yaw : -2.86) + Math.PI + 0.12;
  const follow = {
    yaw: initialYaw,
    pitch: 0.21,
    dist: 4.25,
    targetDist: 4.25,
    fov: 50,
    focus: pilgrim ? pilgrim.getFocusTarget(new T.Vector3()) : new T.Vector3(5.55, 2.2, 12.2),
    dragging: false,
    lastX: 0,
    lastY: 0,
    pointerLocked: false,
  };

  const computeFollowCameraPos = (
    focusVec,
    yaw = follow.yaw,
    pitch = follow.pitch,
    dist = follow.dist
  ) => {
    const horiz = Math.cos(pitch) * dist;
    const ox = Math.sin(yaw) * horiz;
    const oy = Math.sin(pitch) * dist;
    const oz = Math.cos(yaw) * horiz;
    const pos = new T.Vector3(focusVec.x + ox, focusVec.y + oy, focusVec.z + oz);

    // Prevent terrain, hills, or bridge planks from clipping the follow camera
    const midX = focusVec.x + ox * 0.55;
    const midZ = focusVec.z + oz * 0.55;
    const midFloor = surfaceHeight(midX, midZ) + 0.28;
    const midY = focusVec.y + oy * 0.55;
    if (midY < midFloor) {
      pos.y += (midFloor - midY) * 1.35;
    }
    const endFloor = surfaceHeight(pos.x, pos.z) + 0.38;
    if (pos.y < endFloor) {
      pos.y = endFloor;
    }
    return pos;
  };

  // Place camera immediately in 3rd-person follow framing on startup
  {
    const startPos = computeFollowCameraPos(follow.focus);
    camera.fov = follow.fov;
    camera.updateProjectionMatrix();
    camera.position.copy(startPos);
    camera.lookAt(follow.focus);
  }

  // Smooth camera transition between modes & presets
  let transition = null;
  const startTransition = ({ pos, target, fov, nextMode, duration = 0.62 }) => {
    const currentTarget =
      mode === 'orbit'
        ? orbit.target.clone()
        : follow.focus.clone();
    orbit.enabled = false;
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
    if (!transition) return;
    const next = transition.nextMode;
    transition = null;
    if (next === 'orbit' && mode === 'orbit') {
      orbit.enabled = true;
    }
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
      label: '旅人跟拍',
      mode: 'pilgrim',
      pos: () => {
        const focus = pilgrim ? pilgrim.getFocusTarget(new T.Vector3()) : follow.focus.clone();
        follow.yaw = (pilgrim ? pilgrim.yaw : -2.33) + Math.PI + 0.17;
        follow.pitch = 0.22;
        follow.dist = 4.25;
        follow.targetDist = 4.25;
        return computeFollowCameraPos(focus, follow.yaw, follow.pitch, follow.dist);
      },
      target: () => (pilgrim ? pilgrim.getFocusTarget(new T.Vector3()) : follow.focus.clone()),
      fov: 50,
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

  const setMode = (nextMode, { preservePose = true, pos, target } = {}) => {
    transition = null;
    if (nextMode === 'pilgrim') {
      mode = 'pilgrim';
      orbit.enabled = false;
      const focus = target
        ? target.clone()
        : pilgrim
          ? pilgrim.getFocusTarget(new T.Vector3())
          : follow.focus.clone();
      follow.focus.copy(focus);
      if (pos) {
        camera.position.copy(pos);
      } else if (preservePose) {
        const dx = camera.position.x - focus.x;
        const dz = camera.position.z - focus.z;
        const horizDist = Math.hypot(dx, dz);
        if (horizDist > 0.35) {
          follow.yaw = Math.atan2(dx, dz);
        }
        follow.dist = clamp(camera.position.distanceTo(focus), 2.4, 8.5);
        follow.targetDist = follow.dist;
        camera.position.copy(computeFollowCameraPos(focus));
      }
      camera.fov = follow.fov;
      camera.updateProjectionMatrix();
      camera.lookAt(follow.focus);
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
        if (pilgrim) {
          pilgrim.getFocusTarget(orbit.target);
        } else {
          const forward = new T.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
          orbit.target.copy(camera.position).addScaledVector(forward, 8);
          orbit.target.y = Math.max(orbit.target.y, surfaceHeight(orbit.target.x, orbit.target.z));
        }
      }
      orbit.update();
    }
    updateUI();
  };

  const flyToPilgrim = ({ behindCharacter = false } = {}) => {
    const focus = pilgrim ? pilgrim.getFocusTarget(new T.Vector3()) : follow.focus.clone();
    if (behindCharacter || !pilgrim) {
      follow.yaw = (pilgrim ? pilgrim.yaw : -2.33) + Math.PI + 0.17;
      follow.pitch = 0.22;
      follow.dist = 4.25;
      follow.targetDist = 4.25;
    } else {
      const dx = camera.position.x - focus.x;
      const dz = camera.position.z - focus.z;
      if (Math.hypot(dx, dz) > 0.6) {
        follow.yaw = Math.atan2(dx, dz);
      } else {
        follow.yaw = pilgrim.yaw + Math.PI + 0.17;
      }
      follow.pitch = clamp(follow.pitch, 0.12, 0.48);
      follow.dist = clamp(follow.targetDist, 3.0, 6.2);
      follow.targetDist = follow.dist;
    }
    const pos = computeFollowCameraPos(focus, follow.yaw, follow.pitch, follow.dist);
    startTransition({
      pos,
      target: focus,
      fov: follow.fov,
      nextMode: 'pilgrim',
      duration: 0.55,
    });
    activePresetId = '2';
    updateUI();
  };

  const resetToSpawn = () => {
    if (document.pointerLockElement === renderer.domElement && mode !== 'pilgrim') {
      document.exitPointerLock?.();
    }
    pilgrim?.resetToSpawn();
    pendingJump = false;
    pendingCrouchToggle = false;
    const focus = pilgrim ? pilgrim.getFocusTarget(new T.Vector3()) : new T.Vector3(3.8, 2.2, 12.2);
    follow.yaw = (pilgrim ? pilgrim.yaw : -2.33) + Math.PI + 0.17;
    follow.pitch = 0.22;
    follow.dist = 4.25;
    follow.targetDist = 4.25;
    follow.focus.copy(focus);
    const pos = computeFollowCameraPos(focus, follow.yaw, follow.pitch, follow.dist);

    if (camera.position.distanceTo(pos) > 1.2) {
      startTransition({
        pos,
        target: focus,
        fov: follow.fov,
        nextMode: 'pilgrim',
        duration: 0.55,
      });
    } else {
      setMode('pilgrim', { preservePose: false, pos, target: focus });
    }
    activePresetId = '2';
    updateUI();
  };

  const applyPreset = (preset) => {
    if (preset.id === '2') {
      flyToPilgrim({ behindCharacter: true });
      return;
    }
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
      width: 294px;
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
    .hud-actions-row {
      display: flex;
      gap: 6px;
      margin-bottom: 9px;
    }
    .hud-actions-row .hud-btn {
      flex: 1;
      padding: 6px 7px;
      font-size: 11.2px;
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
        <span class="hud-title">秋渡 · 云灯旅人</span>
        <span class="hud-coords" id="hud-coords">5.6, 1.0, 12.2</span>
      </div>
      <div class="hud-modes">
        <button class="hud-btn" id="btn-mode-pilgrim">旅人操控</button>
        <button class="hud-btn" id="btn-mode-orbit">自由轨道</button>
      </div>
      <div class="hud-presets" id="hud-presets"></div>
      <div class="hud-actions-row" id="hud-actions-row">
        <button class="hud-btn" id="btn-pointer-lock">锁定鼠标环顾</button>
        <button class="hud-btn" id="btn-reset-spawn">回到起点 (⇧R)</button>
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
  const btnPilgrim = hudRoot.querySelector('#btn-mode-pilgrim');
  const btnOrbit = hudRoot.querySelector('#btn-mode-orbit');
  const presetsEl = hudRoot.querySelector('#hud-presets');
  const btnPointerLock = hudRoot.querySelector('#btn-pointer-lock');
  const btnResetSpawn = hudRoot.querySelector('#btn-reset-spawn');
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

  btnPilgrim.addEventListener('click', () => {
    if (mode !== 'pilgrim') {
      flyToPilgrim({ behindCharacter: false });
    }
  });

  btnOrbit.addEventListener('click', () => {
    activePresetId = null;
    if (mode !== 'orbit') {
      if (document.pointerLockElement === renderer.domElement) {
        document.exitPointerLock?.();
      }
      const target = pilgrim
        ? pilgrim.getFocusTarget(new T.Vector3())
        : follow.focus.clone();
      const offset = camera.position.clone().sub(target);
      if (offset.lengthSq() < 1) offset.set(0, 2.5, 4.5);
      offset.multiplyScalar(1.35);
      offset.y = Math.max(offset.y + 1.4, 2.2);
      const pos = target.clone().add(offset);
      startTransition({ pos, target, fov: 44, nextMode: 'orbit', duration: 0.48 });
    }
    updateUI();
  });

  btnPointerLock.addEventListener('click', () => {
    if (mode !== 'pilgrim') {
      flyToPilgrim({ behindCharacter: false });
    }
    renderer.domElement.requestPointerLock?.();
  });

  btnResetSpawn.addEventListener('click', () => {
    resetToSpawn();
  });

  const updateUI = () => {
    const effectiveMode = transition ? transition.nextMode : mode;
    btnPilgrim.classList.toggle('active', effectiveMode === 'pilgrim');
    btnOrbit.classList.toggle('active', effectiveMode === 'orbit');
    btnPointerLock.style.display = effectiveMode === 'pilgrim' ? '' : 'none';
    crosshair.classList.toggle('visible', effectiveMode === 'pilgrim' && follow.pointerLocked);
    btnPointerLock.textContent = follow.pointerLocked ? '已锁定鼠标 (Esc)' : '锁定鼠标环顾';
    for (const [id, b] of presetButtons.entries()) {
      b.classList.toggle('active', activePresetId === id);
    }
    if (wind) {
      windButtons.forEach((b, idx) => b.classList.toggle('active', idx === activeWindIdx));
      const ribOn = wind.getRibbons();
      btnWindRibbons.classList.toggle('active', ribOn);
      btnWindRibbons.textContent = ribOn ? '风丝: 开' : '风丝: 关';
    }
    if (effectiveMode === 'orbit') {
      tipsEl.innerHTML =
        '<b>左键拖拽</b> 旋转 · <b>右键拖拽</b> 平移 · <b>滚轮</b> 缩放<br>' +
        '<b>WASD / Q E</b> 漫游升降 · <b>F / 2</b> 飞回旅人操控 · <b>⇧R</b> 回到起点';
    } else {
      tipsEl.innerHTML =
        '<b>WASD / 方向键</b> 移动（压稻浪 · 涉溪登石 · 过木桥）· <b>Shift</b> 奔跑<br>' +
        '<b>Space</b> 跳跃 · <b>C</b> 切换蹲姿看稻穗 · <b>拖拽 / 滚轮</b> 环绕缩放<br>' +
        '<b>F</b> 切自由轨道 · <b>R</b> 鸟瞰全景 · <b>⇧R</b> 回到起点';
    }
  };
  updateUI();

  // Pointer & keyboard handlers
  const canvas = renderer.domElement;
  canvas.style.cursor = 'grab';

  orbit.addEventListener('start', () => {
    if (mode === 'orbit') {
      cancelTransition();
      activePresetId = null;
      updateUI();
    }
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (mode !== 'pilgrim') {
      canvas.style.cursor = 'grabbing';
      return;
    }
    if (e.button === 0 && !follow.pointerLocked) {
      if (transition && transition.nextMode === 'pilgrim') {
        setMode('pilgrim', {
          preservePose: false,
          pos: transition.toPos,
          target: transition.toTarget,
        });
      }
      follow.dragging = true;
      follow.lastX = e.clientX;
      follow.lastY = e.clientY;
      canvas.setPointerCapture?.(e.pointerId);
      canvas.style.cursor = 'grabbing';
    }
  });

  window.addEventListener('pointermove', (e) => {
    if (mode !== 'pilgrim') return;
    if (follow.pointerLocked) {
      follow.yaw -= e.movementX * 0.0025;
      follow.pitch = clamp(follow.pitch + e.movementY * 0.0022, -0.16, 1.18);
    } else if (follow.dragging) {
      const dx = e.clientX - follow.lastX;
      const dy = e.clientY - follow.lastY;
      follow.lastX = e.clientX;
      follow.lastY = e.clientY;
      follow.yaw -= dx * 0.0045;
      follow.pitch = clamp(follow.pitch + dy * 0.0038, -0.16, 1.18);
    }
  });

  window.addEventListener('pointerup', (e) => {
    follow.dragging = false;
    if (canvas.hasPointerCapture?.(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }
    canvas.style.cursor = mode === 'pilgrim' && follow.pointerLocked ? 'none' : 'grab';
  });

  canvas.addEventListener(
    'wheel',
    (e) => {
      if (mode === 'pilgrim') {
        e.preventDefault();
        follow.targetDist = clamp(follow.targetDist + Math.sign(e.deltaY) * 0.55, 2.2, 9.5);
      }
    },
    { passive: false }
  );

  document.addEventListener('pointerlockchange', () => {
    follow.pointerLocked = document.pointerLockElement === canvas;
    canvas.style.cursor = follow.pointerLocked ? 'none' : 'grab';
    updateUI();
  });

  const moveKeyCodes = new Set([
    'KeyW',
    'KeyA',
    'KeyS',
    'KeyD',
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
  ]);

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
        if (e.shiftKey) {
          resetToSpawn();
        } else {
          applyPreset(presets[0]);
        }
        return;
      }
      if (code === 'KeyF') {
        const current = transition ? transition.nextMode : mode;
        if (current === 'orbit') flyToPilgrim({ behindCharacter: false });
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
      if (code === 'Space' && (mode === 'pilgrim' || transition?.nextMode === 'pilgrim')) {
        if (transition?.nextMode === 'pilgrim') {
          setMode('pilgrim', {
            preservePose: false,
            pos: transition.toPos,
            target: transition.toTarget,
          });
        }
        pendingJump = true;
      }
      if (code === 'KeyC' && (mode === 'pilgrim' || transition?.nextMode === 'pilgrim')) {
        if (transition?.nextMode === 'pilgrim') {
          setMode('pilgrim', {
            preservePose: false,
            pos: transition.toPos,
            target: transition.toTarget,
          });
        }
        pendingCrouchToggle = true;
      }
    }

    keys.add(code);

    if (moveKeyCodes.has(code)) {
      if (transition) {
        if (transition.nextMode === 'pilgrim') {
          setMode('pilgrim', {
            preservePose: false,
            pos: transition.toPos,
            target: transition.toTarget,
          });
        } else {
          cancelTransition();
          activePresetId = null;
          updateUI();
        }
      } else if (mode === 'orbit') {
        activePresetId = null;
        updateUI();
      }
    } else if ((code === 'KeyQ' || code === 'KeyE') && mode === 'orbit') {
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
    follow.dragging = false;
  });

  // Reusable vectors
  const fwd = new T.Vector3();
  const right = new T.Vector3();
  const move = new T.Vector3();
  const upVec = new T.Vector3(0, 1, 0);
  const desiredFocus = new T.Vector3();

  let lastTime = performance.now();
  let hudTick = 0;

  const animate = (now) => {
    requestAnimationFrame(animate);
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;

    // 1. Advance global autumn wind system first so Pilgrim samples live gusts
    wind?.update(dt);

    // 2. Build Pilgrim input when in 3rd-person control mode; otherwise idle gracefully
    let pilgrimInput = null;
    if (!transition && mode === 'pilgrim') {
      const sinY = Math.sin(follow.yaw);
      const cosY = Math.cos(follow.yaw);
      let mx = 0;
      let mz = 0;
      // Camera looks along (-sinY, -cosY); right vector is (+cosY, -sinY)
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
        mx /= len;
        mz /= len;
      }
      pilgrimInput = {
        moveX: mx,
        moveZ: mz,
        sprint: keys.has('ShiftLeft') || keys.has('ShiftRight'),
        jump: pendingJump,
        toggleCrouch: pendingCrouchToggle,
      };
      pendingJump = false;
      pendingCrouchToggle = false;
    } else {
      pendingJump = false;
      pendingCrouchToggle = false;
    }

    pilgrim?.update(dt, pilgrimInput);

    // 3. Update active camera controller
    if (transition) {
      if (transition.nextMode === 'pilgrim' && pilgrim) {
        // Keep destination locked to live breathing/settling Pilgrim focus
        pilgrim.getFocusTarget(transition.toTarget);
        transition.toPos.copy(
          computeFollowCameraPos(transition.toTarget, follow.yaw, follow.pitch, follow.dist)
        );
      }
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
      // 3rd-person Pilgrim follow camera
      follow.dist = lerp(follow.dist, follow.targetDist, clamp(dt * 10, 0, 1));
      if (pilgrim) {
        pilgrim.getFocusTarget(desiredFocus);
      } else {
        desiredFocus.copy(follow.focus);
      }
      follow.focus.lerp(desiredFocus, clamp(dt * 14, 0, 1));

      const targetCamPos = computeFollowCameraPos(
        follow.focus,
        follow.yaw,
        follow.pitch,
        follow.dist
      );
      camera.position.lerp(targetCamPos, clamp(dt * 16, 0, 1));
      const safeFloor = surfaceHeight(camera.position.x, camera.position.z) + 0.36;
      if (camera.position.y < safeFloor) {
        camera.position.y = safeFloor;
      }
      camera.lookAt(follow.focus);
    }

    renderer.render(scene, camera);

    hudTick += dt;
    if (hudTick > 0.12) {
      hudTick = 0;
      if (mode === 'pilgrim' && pilgrim) {
        coordsEl.textContent = `${pilgrim.x.toFixed(1)}, ${pilgrim.y.toFixed(1)}, ${pilgrim.z.toFixed(1)}`;
      } else {
        coordsEl.textContent = `${camera.position.x.toFixed(1)}, ${camera.position.y.toFixed(1)}, ${camera.position.z.toFixed(1)}`;
      }
    }
  };

  requestAnimationFrame(animate);

  // Expose debug & automation hook
  window.sceneControls = {
    applyPreset: (id) => {
      const p = presets.find((item) => item.id === String(id));
      if (p) applyPreset(p);
    },
    setMode,
    getMode: () => mode,
    resetToSpawn,
    camera,
    orbit,
    follow,
    wind,
    pilgrim,
  };
}
