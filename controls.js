import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export function attachControls({
  scene,
  camera,
  renderer,
  stageRoot,
  isMobileDevice = false,
  getHeight,
  getDeck,
  getLane,
  wind,
  pilgrim,
}) {
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  const rootEl = stageRoot || document.getElementById('stage-root') || document.body;
  const safeProbeEl = document.getElementById('safe-area-probe');

  // Compute safe camera floor height including terrain, arched wooden bridge deck, and water plane
  const surfaceHeight = (x, z) => {
    let y = getHeight(x, z);
    if (x >= -11.45 && x <= -2.55 && Math.abs(z - getLane(x)) < 1.35) {
      y = Math.max(y, getDeck(x) + 0.08);
    }
    return Math.max(y, 0.05);
  };

  // Device & touch-layout detection ('auto' | 'on' | 'off')
  let touchModePref = 'auto';
  let landscapeFlip = false;
  let lastPortraitViewport = null;

  const detectAutoTouch = () =>
    Boolean(
      isMobileDevice ||
        window.matchMedia?.('(pointer: coarse)').matches ||
        (navigator.maxTouchPoints > 0 &&
          Math.min(window.screen?.width || 9999, window.screen?.height || 9999) <= 920)
    );

  const computeIsTouchLayout = () => {
    if (touchModePref === 'on') return true;
    if (touchModePref === 'off') return false;
    return detectAutoTouch();
  };

  const readPhysicalSafeArea = () => {
    if (!safeProbeEl) return { top: 0, right: 0, bottom: 0, left: 0 };
    const cs = window.getComputedStyle(safeProbeEl);
    return {
      top: parseFloat(cs.paddingTop) || 0,
      right: parseFloat(cs.paddingRight) || 0,
      bottom: parseFloat(cs.paddingBottom) || 0,
      left: parseFloat(cs.paddingLeft) || 0,
    };
  };

  let viewState = {
    pw: Math.max(1, window.innerWidth || 1),
    ph: Math.max(1, window.innerHeight || 1),
    logicalW: Math.max(1, window.innerWidth || 1),
    logicalH: Math.max(1, window.innerHeight || 1),
    rotDeg: 0,
    isTouchLayout: computeIsTouchLayout(),
    isForcedLandscape: false,
  };

  // OrbitControls setup (desktop mouse orbit; touch & rotated states use logical-coordinate orbit controller)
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
  orbit.touches = { ONE: null, TWO: null };
  orbit.target.set(0, 0, 0);
  orbit.enabled = false;

  // Modes: 'pilgrim' (3rd-person character follow) | 'orbit' (free camera orbit)
  let mode = 'pilgrim';
  let activePresetId = '2';
  let transition = null;
  const keys = new Set();

  let pendingJump = false;
  let pendingCrouchToggle = false;
  let pendingSwing = false;

  const syncOrbitEnabled = () => {
    orbit.enabled = mode === 'orbit' && !transition && viewState.rotDeg === 0;
  };

  // Responsive viewport & forced-landscape stage transform
  camera.far = 260;
  let uiReady = false;

  const resize = () => {
    const pw = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 1);
    const ph = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 1);
    const touchLayout = computeIsTouchLayout();
    const isPortrait = pw < ph;

    if (lastPortraitViewport !== null && lastPortraitViewport !== isPortrait) {
      landscapeFlip = false;
    }
    lastPortraitViewport = isPortrait;

    let rotDeg = 0;
    if (touchLayout) {
      if (isPortrait) {
        rotDeg = landscapeFlip ? -90 : 90;
      } else {
        rotDeg = landscapeFlip ? 180 : 0;
      }
    }

    const rotated90 = rotDeg === 90 || rotDeg === -90;
    const logicalW = rotated90 ? ph : pw;
    const logicalH = rotated90 ? pw : ph;

    viewState = {
      pw,
      ph,
      logicalW,
      logicalH,
      rotDeg,
      isTouchLayout: touchLayout,
      isForcedLandscape: rotated90,
    };

    if (rootEl && rootEl.id === 'stage-root') {
      rootEl.style.width = `${logicalW}px`;
      rootEl.style.height = `${logicalH}px`;
      if (rotated90) {
        rootEl.style.left = `${(pw - ph) * 0.5}px`;
        rootEl.style.top = `${(ph - pw) * 0.5}px`;
        rootEl.style.transform = `rotate(${rotDeg}deg)`;
      } else {
        rootEl.style.left = '0px';
        rootEl.style.top = '0px';
        rootEl.style.transform = rotDeg === 180 ? 'rotate(180deg)' : 'none';
      }

      const sa = readPhysicalSafeArea();
      let st = sa.top;
      let sr = sa.right;
      let sb = sa.bottom;
      let sl = sa.left;
      if (rotDeg === 90) {
        st = sa.right;
        sr = sa.bottom;
        sb = sa.left;
        sl = sa.top;
      } else if (rotDeg === -90) {
        st = sa.left;
        sr = sa.top;
        sb = sa.right;
        sl = sa.bottom;
      } else if (rotDeg === 180) {
        st = sa.bottom;
        sr = sa.left;
        sb = sa.top;
        sl = sa.right;
      }
      rootEl.style.setProperty('--safe-top', `${st}px`);
      rootEl.style.setProperty('--safe-right', `${sr}px`);
      rootEl.style.setProperty('--safe-bottom', `${sb}px`);
      rootEl.style.setProperty('--safe-left', `${sl}px`);
      rootEl.classList.toggle('touch-layout', touchLayout);
    }

    camera.aspect = logicalW / logicalH;
    camera.updateProjectionMatrix();
    const maxDpr = isMobileDevice ? 1.5 : 2;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    renderer.setSize(logicalW, logicalH, false);
    syncOrbitEnabled();
    if (uiReady) {
      resetJoystickVisual();
      updateUI();
    }
  };

  // Map physical viewport client coordinates into logical landscape stage coordinates
  const toLogicalPoint = (clientX, clientY) => {
    const { pw, ph, rotDeg } = viewState;
    if (rotDeg === 90) return { x: clientY, y: pw - clientX };
    if (rotDeg === -90) return { x: ph - clientY, y: clientX };
    if (rotDeg === 180) return { x: pw - clientX, y: ph - clientY };
    return { x: clientX, y: clientY };
  };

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
  resize();
  {
    const startPos = computeFollowCameraPos(follow.focus);
    camera.fov = follow.fov;
    camera.updateProjectionMatrix();
    camera.position.copy(startPos);
    camera.lookAt(follow.focus);
  }

  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 40));
  window.visualViewport?.addEventListener('resize', resize);
  window.matchMedia?.('(pointer: coarse)')?.addEventListener?.('change', resize);

  // Prevent iOS Safari / WeChat browser pinch-zoom & rubber-band scroll
  document.addEventListener(
    'gesturestart',
    (e) => {
      e.preventDefault();
    },
    { passive: false }
  );
  rootEl.addEventListener('contextmenu', (e) => {
    if (viewState.isTouchLayout) {
      e.preventDefault();
    }
  });

  // Smooth camera transition between modes & presets
  const startTransition = ({ pos, target, fov, nextMode, duration = 0.62 }) => {
    const currentTarget = mode === 'orbit' ? orbit.target.clone() : follow.focus.clone();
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
      syncOrbitEnabled();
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

  // HUD & Mobile Touch UI Styles
  const style = document.createElement('style');
  style.textContent = `
    .hud-root {
      position: absolute;
      top: calc(var(--safe-top, 0px) + 16px);
      left: calc(var(--safe-left, 0px) + 16px);
      z-index: 20;
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", sans-serif;
      color: #fdf6e3;
      user-select: none;
      -webkit-user-select: none;
      pointer-events: none;
    }
    #stage-root.touch-layout .hud-root {
      top: calc(var(--safe-top, 0px) + 46px);
      bottom: calc(var(--safe-bottom, 0px) + 10px);
      left: calc(var(--safe-left, 0px) + 14px);
      right: calc(var(--safe-right, 0px) + 14px);
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      z-index: 26;
    }
    .hud-panel {
      pointer-events: auto;
      width: 294px;
      padding: 12px 14px;
      border-radius: 14px;
      background: rgba(28, 22, 18, 0.76);
      border: 1px solid rgba(255, 217, 138, 0.25);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.3);
      transition: opacity 0.18s ease, transform 0.18s ease;
    }
    #stage-root.touch-layout .hud-panel {
      width: min(338px, 100%);
      max-height: 100%;
      padding: 10px 12px;
      box-sizing: border-box;
      overflow-y: auto;
      overscroll-behavior: contain;
      touch-action: pan-y;
      background: rgba(26, 20, 16, 0.9);
    }
    #stage-root.touch-layout .hud-header {
      margin-bottom: 7px;
    }
    #stage-root.touch-layout .hud-presets {
      margin-bottom: 7px;
    }
    #stage-root.touch-layout .hud-actions-row {
      margin-bottom: 7px;
    }
    #stage-root.touch-layout .hud-wind-row {
      margin-bottom: 7px;
      padding-top: 6px;
    }
    #stage-root.touch-layout .hud-device-row {
      margin-bottom: 7px;
      padding-top: 6px;
    }
    #stage-root.touch-layout .hud-tips {
      padding-top: 6px;
      font-size: 10.5px;
      line-height: 1.42;
    }
    #stage-root.touch-layout .hud-panel::-webkit-scrollbar {
      width: 4px;
    }
    #stage-root.touch-layout .hud-panel::-webkit-scrollbar-thumb {
      background: rgba(255, 217, 138, 0.32);
      border-radius: 4px;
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
    #stage-root.touch-layout .hud-modes {
      display: none;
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
      touch-action: manipulation;
    }
    .hud-btn:hover {
      background-color: rgba(255, 216, 130, 0.2);
      border-color: rgba(255, 216, 130, 0.45);
    }
    .hud-btn:active {
      transform: scale(0.97);
    }
    .hud-btn.active {
      background-color: #e69b35;
      border-color: rgba(255, 232, 168, 0.85);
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
    #stage-root.touch-layout .hud-presets .hud-btn {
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
    #stage-root.touch-layout .hud-kbd {
      display: none;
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
    .hud-device-row {
      display: flex;
      gap: 6px;
      margin-bottom: 9px;
      padding-top: 8px;
      border-top: 1px solid rgba(255, 224, 160, 0.14);
    }
    .hud-device-row .hud-btn {
      flex: 1;
      padding: 6px 8px;
      font-size: 11.2px;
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
      position: absolute;
      top: calc(var(--safe-top, 0px) + 16px);
      right: calc(var(--safe-right, 0px) + 16px);
      z-index: 21;
      border: 1px solid rgba(255, 217, 138, 0.28);
      background: rgba(28, 22, 18, 0.72);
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
    #stage-root.touch-layout .hud-toggle {
      display: none;
    }

    /* Mobile compact top capsules */
    .mobile-topbar-left,
    .mobile-topbar-right {
      display: none;
      position: absolute;
      top: calc(var(--safe-top, 0px) + 10px);
      z-index: 25;
      align-items: center;
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", sans-serif;
      pointer-events: auto;
    }
    #stage-root.touch-layout .mobile-topbar-left {
      display: inline-flex;
      left: calc(var(--safe-left, 0px) + 14px);
      padding: 3px;
      gap: 3px;
      border-radius: 999px;
      background: rgba(28, 22, 18, 0.72);
      border: 1px solid rgba(255, 217, 138, 0.26);
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.22);
    }
    #stage-root.touch-layout .mobile-topbar-right {
      display: inline-flex;
      right: calc(var(--safe-right, 0px) + 14px);
      gap: 7px;
    }
    .m-pill-btn {
      appearance: none;
      border: none;
      background: transparent;
      color: #f6e8c8;
      font-size: 12px;
      font-weight: 500;
      padding: 6px 12px;
      border-radius: 999px;
      cursor: pointer;
      touch-action: manipulation;
      white-space: nowrap;
      line-height: 1.2;
    }
    .m-pill-btn.active {
      background: #e69b35;
      color: #1f140c;
      font-weight: 600;
      box-shadow: 0 2px 8px rgba(230, 155, 53, 0.35);
    }
    .m-icon-pill {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      border: 1px solid rgba(255, 217, 138, 0.28);
      background: rgba(28, 22, 18, 0.72);
      color: #ffe29e;
      border-radius: 999px;
      padding: 6px 11px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.22);
      touch-action: manipulation;
      white-space: nowrap;
      line-height: 1.2;
    }
    .m-icon-pill:active {
      transform: scale(0.96);
    }
    .m-icon-pill.active {
      background: #e69b35;
      border-color: rgba(255, 232, 168, 0.85);
      color: #1f140c;
      font-weight: 600;
    }

    /* Virtual Joystick & Action Buttons */
    .touch-controls-layer {
      display: none;
      position: absolute;
      inset: 0;
      z-index: 18;
      pointer-events: none;
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", sans-serif;
    }
    #stage-root.touch-layout .touch-controls-layer.visible {
      display: block;
    }
    .joy-base {
      position: absolute;
      width: 112px;
      height: 112px;
      margin-left: -56px;
      margin-top: -56px;
      border-radius: 50%;
      background: radial-gradient(circle, rgba(28, 22, 18, 0.34) 0%, rgba(28, 22, 18, 0.56) 72%, rgba(255, 214, 132, 0.14) 100%);
      border: 1.5px solid rgba(255, 221, 148, 0.34);
      box-shadow: 0 6px 22px rgba(0, 0, 0, 0.24), inset 0 0 12px rgba(255, 215, 130, 0.08);
      opacity: 0.62;
      transition: opacity 0.16s ease, border-color 0.16s ease, box-shadow 0.16s ease;
      pointer-events: none;
    }
    .joy-base::after {
      content: "";
      position: absolute;
      inset: 7px;
      border-radius: 50%;
      border: 1px dashed rgba(255, 221, 148, 0.24);
      pointer-events: none;
    }
    .joy-base.active {
      opacity: 0.96;
      border-color: rgba(255, 224, 152, 0.62);
    }
    .joy-base.sprinting {
      border-color: rgba(255, 196, 77, 0.96);
      box-shadow: 0 0 22px rgba(238, 158, 46, 0.55), inset 0 0 16px rgba(238, 158, 46, 0.28);
    }
    .joy-base.sprinting::after {
      border-style: solid;
      border-color: rgba(255, 210, 112, 0.72);
    }
    .joy-knob {
      position: absolute;
      top: 50%;
      left: 50%;
      width: 44px;
      height: 44px;
      margin-left: -22px;
      margin-top: -22px;
      border-radius: 50%;
      background: radial-gradient(circle at 35% 32%, rgba(255, 238, 194, 0.95), rgba(230, 162, 62, 0.88));
      border: 1.5px solid rgba(255, 246, 218, 0.85);
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35);
      transform: translate3d(0px, 0px, 0px);
      pointer-events: none;
    }
    .joy-base.sprinting .joy-knob {
      background: radial-gradient(circle at 35% 32%, #fff5d6, #f59f29);
      box-shadow: 0 0 14px rgba(245, 159, 41, 0.8);
    }
    .joy-sprint-badge {
      position: absolute;
      top: -22px;
      left: 50%;
      transform: translateX(-50%);
      padding: 1px 7px;
      border-radius: 999px;
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 0.04em;
      background: rgba(230, 155, 53, 0.92);
      color: #1f140c;
      opacity: 0;
      transition: opacity 0.14s ease;
      white-space: nowrap;
      pointer-events: none;
    }
    .joy-base.sprinting .joy-sprint-badge {
      opacity: 1;
    }

    .touch-actions {
      position: absolute;
      right: calc(var(--safe-right, 0px) + 24px);
      bottom: calc(var(--safe-bottom, 0px) + 20px);
      width: 150px;
      height: 146px;
      pointer-events: none;
      transition: opacity 0.16s ease;
    }
    .touch-actions.drawer-obscured {
      opacity: 0;
    }
    .touch-actions.drawer-obscured .touch-action-btn {
      pointer-events: none;
    }
    .touch-action-btn {
      appearance: none;
      position: absolute;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 2px;
      border-radius: 50%;
      border: 1.5px solid rgba(255, 222, 152, 0.42);
      background: rgba(28, 22, 18, 0.66);
      color: #fdf2d6;
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.3);
      cursor: pointer;
      pointer-events: auto;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
      transition: transform 0.1s ease, background-color 0.14s ease, border-color 0.14s ease;
    }
    .touch-action-btn svg {
      width: 18px;
      height: 18px;
      stroke: currentColor;
      fill: none;
      stroke-width: 2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .touch-action-btn span {
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.02em;
      line-height: 1;
    }
    .touch-action-btn.pressed {
      transform: scale(0.92);
      background: rgba(230, 155, 53, 0.85);
      border-color: rgba(255, 238, 190, 0.95);
      color: #1f140c;
    }
    .touch-action-btn.active {
      background: #e69b35;
      border-color: rgba(255, 238, 190, 0.95);
      color: #1f140c;
      box-shadow: 0 0 16px rgba(230, 155, 53, 0.48);
    }
    .btn-touch-jump {
      right: 0;
      bottom: 4px;
      width: 66px;
      height: 66px;
    }
    .btn-touch-swing {
      right: 12px;
      top: 0;
      width: 58px;
      height: 58px;
    }
    .btn-touch-swing svg {
      width: 17px;
      height: 17px;
    }
    .btn-touch-crouch {
      left: 0;
      bottom: 10px;
      width: 54px;
      height: 54px;
    }
    .btn-touch-crouch svg {
      width: 16px;
      height: 16px;
    }
    .btn-touch-crouch span {
      font-size: 10.5px;
    }

    .hud-crosshair {
      position: absolute;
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

  // Desktop / Drawer HUD Panel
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
        <button class="hud-btn" id="btn-swing-staff" title="连按或长按出招 · 横扫 → 竖劈 → 跳劈">挥棍<span class="hud-kbd" style="margin-left:4px;margin-right:0">J</span></button>
        <button class="hud-btn" id="btn-pointer-lock">锁定环顾</button>
        <button class="hud-btn" id="btn-reset-spawn">起点<span class="hud-kbd" style="margin-left:4px;margin-right:0">⇧R</span></button>
      </div>
      <div class="hud-wind-row" id="hud-wind-row">
        <div class="hud-wind-head">
          <span>秋风强度 <span class="hud-kbd">V</span></span>
          <button class="hud-btn active" id="btn-wind-ribbons">风丝: 开</button>
        </div>
        <div class="hud-wind-pills" id="hud-wind-pills"></div>
      </div>
      <div class="hud-device-row" id="hud-device-row">
        <button class="hud-btn" id="btn-touch-mode">触控界面: 自动</button>
        <button class="hud-btn" id="btn-drawer-flip" style="display:none">翻转朝向 180°</button>
      </div>
      <div class="hud-tips" id="hud-tips"></div>
    </div>
  `;
  rootEl.append(hudRoot);

  // Desktop HUD toggle pill
  const toggleBtn = document.createElement('button');
  toggleBtn.className = 'hud-toggle';
  toggleBtn.textContent = '隐藏面板 (H)';
  rootEl.append(toggleBtn);

  // Mobile Top-Left Mode Capsule
  const mobileTopLeft = document.createElement('div');
  mobileTopLeft.className = 'mobile-topbar-left';
  mobileTopLeft.innerHTML = `
    <button class="m-pill-btn active" id="m-btn-pilgrim">旅人</button>
    <button class="m-pill-btn" id="m-btn-orbit">自由视角</button>
  `;
  rootEl.append(mobileTopLeft);

  // Mobile Top-Right Utility Capsules
  const canFullscreen = Boolean(
    document.fullscreenEnabled || document.webkitFullscreenEnabled
  );
  const mobileTopRight = document.createElement('div');
  mobileTopRight.className = 'mobile-topbar-right';
  mobileTopRight.innerHTML = `
    <button class="m-icon-pill" id="m-btn-flip" title="翻转横屏朝向 180°">⇄ 翻转</button>
    <button class="m-icon-pill" id="m-btn-fullscreen" style="${canFullscreen ? '' : 'display:none'}" title="切换全屏">⛶ 全屏</button>
    <button class="m-icon-pill" id="m-btn-menu">☰ 菜单</button>
  `;
  rootEl.append(mobileTopRight);

  // Mobile Touch Controls Overlay (Floating Joystick + Jump/Crouch)
  const touchLayer = document.createElement('div');
  touchLayer.className = 'touch-controls-layer';
  touchLayer.innerHTML = `
    <div class="joy-base" id="joy-base">
      <div class="joy-sprint-badge">奔跑</div>
      <div class="joy-knob" id="joy-knob"></div>
    </div>
    <div class="touch-actions">
      <button class="touch-action-btn btn-touch-swing" id="btn-touch-swing" type="button" aria-label="挥棍演武">
        <svg viewBox="0 0 24 24"><path d="M5 19L19 5"/><path d="M14 4c4 1 6 3 7 7"/><path d="M3 14c1 4 3 6 7 7"/></svg>
        <span>挥棍</span>
      </button>
      <button class="touch-action-btn btn-touch-crouch" id="btn-touch-crouch" type="button" aria-label="切换蹲姿">
        <svg viewBox="0 0 24 24"><path d="M12 5a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z"/><path d="M9 10l3-2 4 3-3 3 3 5H9l-2-4 2-5Z"/></svg>
        <span>蹲姿</span>
      </button>
      <button class="touch-action-btn btn-touch-jump" id="btn-touch-jump" type="button" aria-label="跳跃">
        <svg viewBox="0 0 24 24"><path d="M12 19V6"/><path d="M6 12l6-6 6 6"/></svg>
        <span>跳跃</span>
      </button>
    </div>
  `;
  rootEl.append(touchLayer);

  const crosshair = document.createElement('div');
  crosshair.className = 'hud-crosshair';
  rootEl.append(crosshair);

  // Query DOM references
  const panelEl = hudRoot.querySelector('#hud-panel');
  const coordsEl = hudRoot.querySelector('#hud-coords');
  const btnPilgrim = hudRoot.querySelector('#btn-mode-pilgrim');
  const btnOrbit = hudRoot.querySelector('#btn-mode-orbit');
  const presetsEl = hudRoot.querySelector('#hud-presets');
  const btnSwingStaff = hudRoot.querySelector('#btn-swing-staff');
  const btnPointerLock = hudRoot.querySelector('#btn-pointer-lock');
  const btnResetSpawn = hudRoot.querySelector('#btn-reset-spawn');
  const windRowEl = hudRoot.querySelector('#hud-wind-row');
  const windPillsEl = hudRoot.querySelector('#hud-wind-pills');
  const btnWindRibbons = hudRoot.querySelector('#btn-wind-ribbons');
  const btnTouchMode = hudRoot.querySelector('#btn-touch-mode');
  const btnDrawerFlip = hudRoot.querySelector('#btn-drawer-flip');
  const tipsEl = hudRoot.querySelector('#hud-tips');

  const mBtnPilgrim = mobileTopLeft.querySelector('#m-btn-pilgrim');
  const mBtnOrbit = mobileTopLeft.querySelector('#m-btn-orbit');
  const mBtnFlip = mobileTopRight.querySelector('#m-btn-flip');
  const mBtnFullscreen = mobileTopRight.querySelector('#m-btn-fullscreen');
  const mBtnMenu = mobileTopRight.querySelector('#m-btn-menu');

  const joyBaseEl = touchLayer.querySelector('#joy-base');
  const joyKnobEl = touchLayer.querySelector('#joy-knob');
  const touchActionsEl = touchLayer.querySelector('.touch-actions');
  const btnTouchSwing = touchLayer.querySelector('#btn-touch-swing');
  const btnTouchJump = touchLayer.querySelector('#btn-touch-jump');
  const btnTouchCrouch = touchLayer.querySelector('#btn-touch-crouch');

  // Stop pointerdown bubbling on HUD controls so clicks never trigger canvas joystick/camera
  for (const uiBlock of [hudRoot, toggleBtn, mobileTopLeft, mobileTopRight]) {
    uiBlock.addEventListener('pointerdown', (e) => e.stopPropagation());
  }

  let desktopHudHidden = false;
  let mobileDrawerOpen = false;

  const setDrawerOpen = (open) => {
    mobileDrawerOpen = Boolean(open);
    updateUI();
  };

  const setHudHidden = (hidden) => {
    if (viewState.isTouchLayout) {
      setDrawerOpen(!hidden);
      return;
    }
    desktopHudHidden = Boolean(hidden);
    updateUI();
  };

  // Virtual Joystick State
  const JOY_MAX_R = 52;
  const JOY_DEADZONE = 0.1;
  const joystick = {
    active: false,
    pointerId: null,
    originX: 84,
    originY: 300,
    vecX: 0, // [-1, 1] logical right
    vecY: 0, // [-1, 1] logical down
    norm: 0, // [0, 1] analog deflection
    sprinting: false,
  };

  const getDefaultJoyOrigin = () => {
    const sa = rootEl.style;
    const safeLeft = parseFloat(sa.getPropertyValue('--safe-left')) || 0;
    const safeBottom = parseFloat(sa.getPropertyValue('--safe-bottom')) || 0;
    return {
      x: clamp(safeLeft + 84, 68, Math.max(76, viewState.logicalW * 0.42)),
      y: clamp(viewState.logicalH - safeBottom - 80, 68, Math.max(76, viewState.logicalH - 68)),
    };
  };

  function resetJoystickVisual() {
    if (joystick.active) return;
    const rest = getDefaultJoyOrigin();
    joystick.originX = rest.x;
    joystick.originY = rest.y;
    joyBaseEl.style.left = `${rest.x}px`;
    joyBaseEl.style.top = `${rest.y}px`;
    joyKnobEl.style.transform = 'translate3d(0px, 0px, 0px)';
    joyBaseEl.classList.remove('active', 'sprinting');
  }

  const releaseJoystick = () => {
    joystick.active = false;
    joystick.pointerId = null;
    joystick.vecX = 0;
    joystick.vecY = 0;
    joystick.norm = 0;
    joystick.sprinting = false;
    resetJoystickVisual();
  };

  const updateJoystickFromLogical = (lx, ly) => {
    const dx = lx - joystick.originX;
    const dy = ly - joystick.originY;
    const dist = Math.hypot(dx, dy);
    const clampedDist = Math.min(JOY_MAX_R, dist);
    const ux = dist > 1e-4 ? dx / dist : 0;
    const uy = dist > 1e-4 ? dy / dist : 0;

    joyKnobEl.style.transform = `translate3d(${(ux * clampedDist).toFixed(1)}px, ${(uy * clampedDist).toFixed(1)}px, 0px)`;

    const rawNorm = dist / JOY_MAX_R;
    if (joystick.sprinting) {
      if (rawNorm < 0.78) joystick.sprinting = false;
    } else if (rawNorm >= 0.84) {
      joystick.sprinting = true;
    }

    const norm =
      rawNorm <= JOY_DEADZONE
        ? 0
        : Math.min(1, (rawNorm - JOY_DEADZONE) / (1 - JOY_DEADZONE));

    joystick.norm = norm;
    joystick.vecX = ux * norm;
    joystick.vecY = uy * norm;
    joyBaseEl.classList.toggle('sprinting', joystick.sprinting && norm > 0);
  };

  // Multi-touch maps for Pilgrim camera & Orbit camera
  const cameraPointers = new Map();
  let lastPinchDist = 0;
  let lastPinchMid = null;
  let lastManualCamMs = -9999;
  let lastRightTap = { time: 0, x: 0, y: 0 };

  const orbitPointers = new Map();
  let lastOrbitPinchDist = 0;
  let lastOrbitPinchMid = null;
  const orbitSpherical = new T.Spherical();
  const orbitOffset = new T.Vector3();
  let orbitVelTheta = 0;
  let orbitVelPhi = 0;

  const clearAllTouchPointers = () => {
    releaseJoystick();
    cameraPointers.clear();
    orbitPointers.clear();
    lastPinchDist = 0;
    lastPinchMid = null;
    lastOrbitPinchDist = 0;
    lastOrbitPinchMid = null;
    orbitVelTheta = 0;
    orbitVelPhi = 0;
    follow.dragging = false;
    btnTouchSwing.classList.remove('pressed');
    btnTouchJump.classList.remove('pressed');
    btnTouchCrouch.classList.remove('pressed');
  };

  const setMode = (nextMode, { preservePose = true, pos, target } = {}) => {
    transition = null;
    clearAllTouchPointers();
    if (nextMode === 'pilgrim') {
      mode = 'pilgrim';
      syncOrbitEnabled();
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
      camera.lookAt(orbit.target);
      syncOrbitEnabled();
      orbit.update();
    }
    updateUI();
  };

  const flyToPilgrim = ({ behindCharacter = false } = {}) => {
    clearAllTouchPointers();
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

  const switchToOrbitSmooth = () => {
    activePresetId = null;
    clearAllTouchPointers();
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
  };

  const resetToSpawn = () => {
    clearAllTouchPointers();
    if (document.pointerLockElement === renderer.domElement && mode !== 'pilgrim') {
      document.exitPointerLock?.();
    }
    pilgrim?.resetToSpawn();
    pendingJump = false;
    pendingCrouchToggle = false;
    pendingSwing = false;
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
    clearAllTouchPointers();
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

  // Wind controls setup (keeps mobile drawer open on click so user can watch gusts live)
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

  // Presets buttons (auto-closes mobile drawer on selection)
  const presetButtons = new Map();
  for (const preset of presets) {
    const b = document.createElement('button');
    b.className = 'hud-btn';
    b.innerHTML = `<span class="hud-kbd">${preset.id}</span>${preset.label}`;
    b.addEventListener('click', () => {
      applyPreset(preset);
      if (viewState.isTouchLayout) {
        setDrawerOpen(false);
      }
    });
    presetsEl.append(b);
    presetButtons.set(preset.id, b);
  }

  // Desktop & Mobile Mode / Action buttons
  toggleBtn.addEventListener('click', () => setHudHidden(!desktopHudHidden));
  mBtnMenu.addEventListener('click', () => setDrawerOpen(!mobileDrawerOpen));

  btnPilgrim.addEventListener('click', () => {
    if ((transition ? transition.nextMode : mode) !== 'pilgrim') {
      flyToPilgrim({ behindCharacter: false });
    }
  });
  mBtnPilgrim.addEventListener('click', () => {
    if ((transition ? transition.nextMode : mode) !== 'pilgrim') {
      flyToPilgrim({ behindCharacter: false });
    }
    if (mobileDrawerOpen) setDrawerOpen(false);
  });

  btnOrbit.addEventListener('click', () => switchToOrbitSmooth());
  mBtnOrbit.addEventListener('click', () => {
    switchToOrbitSmooth();
    if (mobileDrawerOpen) setDrawerOpen(false);
  });

  const startSwing = () => {
    if ((transition ? transition.nextMode : mode) !== 'pilgrim') {
      flyToPilgrim({ behindCharacter: false });
    }
    pendingSwing = true;
    if (viewState.isTouchLayout) {
      setDrawerOpen(false);
    }
  };
  btnSwingStaff.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    btnSwingStaff.setPointerCapture(e.pointerId);
    btnSwingStaff.classList.add('pressed');
    startSwing();
  });
  btnSwingStaff.addEventListener('lostpointercapture', () => btnSwingStaff.classList.remove('pressed'));
  btnSwingStaff.addEventListener('click', (e) => {
    if (e.detail === 0) startSwing(); // keyboard and assistive activation
  });

  btnPointerLock.addEventListener('click', () => {
    if (mode !== 'pilgrim') {
      flyToPilgrim({ behindCharacter: false });
    }
    renderer.domElement.requestPointerLock?.();
  });

  btnResetSpawn.addEventListener('click', () => {
    resetToSpawn();
    if (viewState.isTouchLayout) {
      setDrawerOpen(false);
    }
  });

  const toggleLandscapeFlip = () => {
    landscapeFlip = !landscapeFlip;
    clearAllTouchPointers();
    resize();
  };
  mBtnFlip.addEventListener('click', toggleLandscapeFlip);
  btnDrawerFlip.addEventListener('click', toggleLandscapeFlip);

  const toggleFullscreen = async () => {
    const doc = document;
    const fsEl = doc.fullscreenElement || doc.webkitFullscreenElement;
    try {
      if (!fsEl) {
        const targetEl = doc.documentElement;
        if (targetEl.requestFullscreen) {
          await targetEl.requestFullscreen();
        } else if (targetEl.webkitRequestFullscreen) {
          targetEl.webkitRequestFullscreen();
        }
        screen.orientation?.lock?.('landscape').catch(() => {});
      } else if (doc.exitFullscreen) {
        await doc.exitFullscreen();
      } else if (doc.webkitExitFullscreen) {
        doc.webkitExitFullscreen();
      }
    } catch {
      // Ignore browser fullscreen restriction errors
    }
    updateUI();
  };
  mBtnFullscreen.addEventListener('click', toggleFullscreen);
  document.addEventListener('fullscreenchange', () => {
    resize();
    updateUI();
  });
  document.addEventListener('webkitfullscreenchange', () => {
    resize();
    updateUI();
  });

  const setTouchModePref = (nextPref) => {
    touchModePref = nextPref;
    clearAllTouchPointers();
    if (computeIsTouchLayout()) {
      if (document.pointerLockElement === renderer.domElement) {
        document.exitPointerLock?.();
      }
      mobileDrawerOpen = false;
    }
    resize();
    updateUI();
  };

  btnTouchMode.addEventListener('click', () => {
    // Toggle cleanly between active touch layout and desktop keyboard/mouse layout
    const nextOn = !viewState.isTouchLayout;
    setTouchModePref(nextOn ? 'on' : 'off');
  });

  // Mobile Jump & Crouch button handlers (fire immediately on pointerdown for zero input lag)
  const triggerTouchJump = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (mobileDrawerOpen) setDrawerOpen(false);
    const effective = transition ? transition.nextMode : mode;
    if (effective !== 'pilgrim') return;
    if (transition?.nextMode === 'pilgrim') {
      setMode('pilgrim', {
        preservePose: false,
        pos: transition.toPos,
        target: transition.toTarget,
      });
    }
    pendingJump = true;
    btnTouchJump.classList.add('pressed');
  };

  const triggerTouchCrouch = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (mobileDrawerOpen) setDrawerOpen(false);
    const effective = transition ? transition.nextMode : mode;
    if (effective !== 'pilgrim') return;
    if (transition?.nextMode === 'pilgrim') {
      setMode('pilgrim', {
        preservePose: false,
        pos: transition.toPos,
        target: transition.toTarget,
      });
    }
    pendingCrouchToggle = true;
    btnTouchCrouch.classList.add('pressed');
  };

  const triggerTouchSwing = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (mobileDrawerOpen) setDrawerOpen(false);
    const effective = transition ? transition.nextMode : mode;
    if (effective !== 'pilgrim') return;
    if (transition?.nextMode === 'pilgrim') {
      setMode('pilgrim', {
        preservePose: false,
        pos: transition.toPos,
        target: transition.toTarget,
      });
    }
    pendingSwing = true;
    btnTouchSwing.classList.add('pressed');
  };

  btnTouchSwing.addEventListener('pointerdown', triggerTouchSwing);
  btnTouchSwing.addEventListener('pointerup', () => btnTouchSwing.classList.remove('pressed'));
  btnTouchSwing.addEventListener('pointercancel', () => btnTouchSwing.classList.remove('pressed'));
  btnTouchSwing.addEventListener('pointerleave', () => btnTouchSwing.classList.remove('pressed'));

  btnTouchJump.addEventListener('pointerdown', triggerTouchJump);
  btnTouchJump.addEventListener('pointerup', () => btnTouchJump.classList.remove('pressed'));
  btnTouchJump.addEventListener('pointercancel', () => btnTouchJump.classList.remove('pressed'));
  btnTouchJump.addEventListener('pointerleave', () => btnTouchJump.classList.remove('pressed'));

  btnTouchCrouch.addEventListener('pointerdown', triggerTouchCrouch);
  btnTouchCrouch.addEventListener('pointerup', () => btnTouchCrouch.classList.remove('pressed'));
  btnTouchCrouch.addEventListener('pointercancel', () => btnTouchCrouch.classList.remove('pressed'));
  btnTouchCrouch.addEventListener('pointerleave', () => btnTouchCrouch.classList.remove('pressed'));

  function updateUI() {
    const effectiveMode = transition ? transition.nextMode : mode;
    const isTouch = viewState.isTouchLayout;

    // Panel visibility (desktop toggle vs mobile drawer)
    if (isTouch) {
      panelEl.classList.toggle('hidden', !mobileDrawerOpen);
      mBtnMenu.classList.toggle('active', mobileDrawerOpen);
      mBtnMenu.textContent = mobileDrawerOpen ? '✕ 收起' : '☰ 菜单';
    } else {
      panelEl.classList.toggle('hidden', desktopHudHidden);
      toggleBtn.textContent = desktopHudHidden ? '显示面板 (H)' : '隐藏面板 (H)';
    }

    btnPilgrim.classList.toggle('active', effectiveMode === 'pilgrim');
    btnOrbit.classList.toggle('active', effectiveMode === 'orbit');
    mBtnPilgrim.classList.toggle('active', effectiveMode === 'pilgrim');
    mBtnOrbit.classList.toggle('active', effectiveMode === 'orbit');

    // Hide desktop pointer-lock button in touch layout
    btnPointerLock.style.display = !isTouch && effectiveMode === 'pilgrim' ? '' : 'none';
    crosshair.classList.toggle('visible', !isTouch && effectiveMode === 'pilgrim' && follow.pointerLocked);
    btnPointerLock.textContent = follow.pointerLocked ? '已锁定 (Esc)' : '锁定环顾';

    // Touch controls layer visible only in touch layout + pilgrim mode
    touchLayer.classList.toggle('visible', isTouch && effectiveMode === 'pilgrim');
    touchActionsEl.classList.toggle('drawer-obscured', isTouch && mobileDrawerOpen);
    btnTouchCrouch.classList.toggle('active', Boolean(pilgrim?.crouched));
    btnTouchSwing.classList.toggle('active', Boolean(pilgrim?.isSwinging));
    btnSwingStaff.classList.toggle('active', Boolean(pilgrim?.isSwinging));

    // Device / orientation buttons
    btnTouchMode.classList.toggle('active', isTouch);
    btnTouchMode.textContent = isTouch ? '切回键鼠界面' : '触控操作模式';
    btnDrawerFlip.style.display = isTouch ? '' : 'none';
    mBtnFlip.classList.toggle('active', landscapeFlip);

    const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    mBtnFullscreen.classList.toggle('active', isFs);
    mBtnFullscreen.textContent = isFs ? '⛶ 退出' : '⛶ 全屏';

    for (const [id, b] of presetButtons.entries()) {
      b.classList.toggle('active', activePresetId === id);
    }
    if (wind) {
      windButtons.forEach((b, idx) => b.classList.toggle('active', idx === activeWindIdx));
      const ribOn = wind.getRibbons();
      btnWindRibbons.classList.toggle('active', ribOn);
      btnWindRibbons.textContent = ribOn ? '风丝: 开' : '风丝: 关';
    }

    if (isTouch) {
      if (effectiveMode === 'orbit') {
        tipsEl.innerHTML =
          '<b>单指划动</b> 旋转环绕 · <b>双指捏合</b> 远近缩放 · <b>双指拖动</b> 沿地面平移<br>' +
          '左上角可随时切回 <b>旅人</b> 第三人称操控';
      } else {
        tipsEl.innerHTML =
          '<b>左半屏摇杆</b> 移动（轻推慢走拂穗 · <b>推至外圈</b>自动奔跑）<br>' +
          '<b>右半屏划动</b> 转视角 · <b>双指捏合</b> 缩放 · <b>双击右半屏</b> 视角回正<br>' +
          '<b>右下角</b> 挥棍（连按或长按三段）、跳跃过石与切换蹲姿';
      }
    } else if (effectiveMode === 'orbit') {
      tipsEl.innerHTML =
        '<b>左键拖拽</b> 旋转 · <b>右键拖拽</b> 平移 · <b>滚轮</b> 缩放<br>' +
        '<b>WASD / Q E</b> 漫游升降 · <b>F / 2</b> 飞回旅人操控 · <b>⇧R</b> 回到起点';
    } else {
      tipsEl.innerHTML =
        '<b>WASD / 方向键</b> 移动（压稻浪 · 涉溪登石 · 过木桥）· <b>Shift</b> 奔跑<br>' +
        '<b>J</b> 挥棍（连按或长按三段）· <b>Space</b> 跳跃 · <b>C</b> 切换蹲姿<br>' +
        '<b>拖拽 / 滚轮</b> 环绕缩放 · <b>F</b> 切自由轨道 · <b>R</b> 鸟瞰 · <b>⇧R</b> 起点';
    }
  }

  uiReady = true;
  resetJoystickVisual();
  updateUI();

  // Reusable vectors for Orbit touch pan & keyboard roam
  const fwd = new T.Vector3();
  const right = new T.Vector3();
  const move = new T.Vector3();
  const upVec = new T.Vector3(0, 1, 0);
  const desiredFocus = new T.Vector3();

  const applyOrbitRotateAndDolly = (dTheta, dPhi, scaleFactor = 1, panX = 0, panY = 0) => {
    orbitOffset.copy(camera.position).sub(orbit.target);
    if (orbitOffset.lengthSq() < 1e-4) orbitOffset.set(0, 2, 4);
    orbitSpherical.setFromVector3(orbitOffset);
    orbitSpherical.theta += dTheta;
    orbitSpherical.phi = clamp(orbitSpherical.phi + dPhi, 0.06, orbit.maxPolarAngle);
    orbitSpherical.radius = clamp(
      orbitSpherical.radius * scaleFactor,
      orbit.minDistance,
      orbit.maxDistance
    );

    if (panX !== 0 || panY !== 0) {
      camera.getWorldDirection(fwd);
      fwd.y = 0;
      if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1);
      fwd.normalize();
      right.crossVectors(fwd, upVec).normalize();

      const panScale =
        ((2 * orbitSpherical.radius * Math.tan((camera.fov * Math.PI) / 360)) /
          Math.max(240, viewState.logicalH)) *
        orbit.panSpeed;
      orbit.target.addScaledVector(right, -panX * panScale);
      orbit.target.addScaledVector(fwd, panY * panScale);
      orbit.target.x = clamp(orbit.target.x, -35, 35);
      orbit.target.z = clamp(orbit.target.z, -38, 22);
      orbit.target.y = clamp(orbit.target.y, -0.5, 20);
    }

    orbitOffset.setFromSpherical(orbitSpherical);
    camera.position.copy(orbit.target).add(orbitOffset);
    const minCamY = surfaceHeight(camera.position.x, camera.position.z) + 0.45;
    if (camera.position.y < minCamY) {
      camera.position.y = minCamY;
    }
    camera.lookAt(orbit.target);
  };

  // Pointer & Multi-Touch Handlers on Canvas
  const canvas = renderer.domElement;
  canvas.style.cursor = 'grab';

  orbit.addEventListener('start', () => {
    if (mode === 'orbit') {
      cancelTransition();
      activePresetId = null;
      updateUI();
    }
  });

  const syncTwoFingerMetrics = (map) => {
    const pts = Array.from(map.values());
    if (pts.length < 2) return { dist: 0, mid: null };
    const [a, b] = pts;
    return {
      dist: Math.hypot(b.x - a.x, b.y - a.y),
      mid: { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 },
    };
  };

  const safeCapturePointer = (el, pointerId) => {
    try {
      el.setPointerCapture?.(pointerId);
    } catch {
      // Ignore synthetic or WebView active-pointer capture exceptions
    }
  };

  canvas.addEventListener('pointerdown', (e) => {
    const isTouchInput = viewState.isTouchLayout || e.pointerType === 'touch';
    const dismissedDrawer = viewState.isTouchLayout && mobileDrawerOpen;
    if (dismissedDrawer) {
      setDrawerOpen(false);
    }

    const pt = toLogicalPoint(e.clientX, e.clientY);
    const effectiveMode = transition ? transition.nextMode : mode;

    // 1. Touch / Rotated Orbit Mode gestures
    if (effectiveMode === 'orbit') {
      if (e.pointerType === 'touch' || viewState.rotDeg !== 0) {
        if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
        cancelTransition();
        if (mode !== 'orbit') {
          mode = 'orbit';
          syncOrbitEnabled();
        }
        activePresetId = null;
        updateUI();

        orbitPointers.set(e.pointerId, {
          x: pt.x,
          y: pt.y,
          button: e.button,
        });
        orbitVelTheta = 0;
        orbitVelPhi = 0;
        if (orbitPointers.size === 2) {
          const m = syncTwoFingerMetrics(orbitPointers);
          lastOrbitPinchDist = m.dist;
          lastOrbitPinchMid = m.mid;
        }
        safeCapturePointer(canvas, e.pointerId);
      } else {
        canvas.style.cursor = 'grabbing';
      }
      return;
    }

    // 2. Touch Layout Pilgrim Mode (Left Floating Joystick + Right Camera / Pinch / Double-Tap)
    if (isTouchInput) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      if (transition && transition.nextMode === 'pilgrim') {
        setMode('pilgrim', {
          preservePose: false,
          pos: transition.toPos,
          target: transition.toTarget,
        });
      }

      const inLeftHalf = pt.x < viewState.logicalW * 0.5;
      if (inLeftHalf && !joystick.active) {
        const sa = rootEl.style;
        const safeLeft = parseFloat(sa.getPropertyValue('--safe-left')) || 0;
        const safeTop = parseFloat(sa.getPropertyValue('--safe-top')) || 0;
        const safeBottom = parseFloat(sa.getPropertyValue('--safe-bottom')) || 0;
        const ox = clamp(pt.x, safeLeft + 62, Math.max(safeLeft + 66, viewState.logicalW * 0.5 - 24));
        const oy = clamp(
          pt.y,
          safeTop + 66,
          Math.max(safeTop + 72, viewState.logicalH - safeBottom - 62)
        );
        joystick.active = true;
        joystick.pointerId = e.pointerId;
        joystick.originX = ox;
        joystick.originY = oy;
        joystick.vecX = 0;
        joystick.vecY = 0;
        joystick.norm = 0;
        joystick.sprinting = false;
        joyBaseEl.style.left = `${ox}px`;
        joyBaseEl.style.top = `${oy}px`;
        joyKnobEl.style.transform = 'translate3d(0px, 0px, 0px)';
        joyBaseEl.classList.add('active');
        joyBaseEl.classList.remove('sprinting');
        safeCapturePointer(canvas, e.pointerId);
        return;
      }

      if (cameraPointers.size < 2) {
        cameraPointers.set(e.pointerId, {
          x: pt.x,
          y: pt.y,
          startX: pt.x,
          startY: pt.y,
          downTime: performance.now(),
          moved: false,
          dismissedDrawer,
          hadMultiTouch: cameraPointers.size > 0,
        });
        if (cameraPointers.size === 2) {
          for (const rec of cameraPointers.values()) rec.hadMultiTouch = true;
          const m = syncTwoFingerMetrics(cameraPointers);
          lastPinchDist = m.dist;
          lastPinchMid = m.mid;
        }
        lastManualCamMs = performance.now();
        safeCapturePointer(canvas, e.pointerId);
      }
      return;
    }

    // 3. Desktop Pilgrim Mouse Orbit
    if (e.button === 0 && !follow.pointerLocked) {
      if (transition && transition.nextMode === 'pilgrim') {
        setMode('pilgrim', {
          preservePose: false,
          pos: transition.toPos,
          target: transition.toTarget,
        });
      }
      follow.dragging = true;
      follow.lastX = pt.x;
      follow.lastY = pt.y;
      safeCapturePointer(canvas, e.pointerId);
      canvas.style.cursor = 'grabbing';
    }
  });

  window.addEventListener('pointermove', (e) => {
    const pt = toLogicalPoint(e.clientX, e.clientY);

    // 1. Touch / Rotated Orbit gestures
    if (orbitPointers.has(e.pointerId)) {
      const rec = orbitPointers.get(e.pointerId);
      const dlx = pt.x - rec.x;
      const dly = pt.y - rec.y;
      rec.x = pt.x;
      rec.y = pt.y;

      if (orbitPointers.size === 1) {
        if (e.pointerType === 'mouse' && rec.button === 2) {
          applyOrbitRotateAndDolly(0, 0, 1, dlx, dly);
        } else {
          const hSpan = Math.max(240, viewState.logicalH);
          const dTheta = -((2 * Math.PI * dlx) / hSpan) * orbit.rotateSpeed * 0.92;
          const dPhi = -((2 * Math.PI * dly) / hSpan) * orbit.rotateSpeed * 0.92;
          applyOrbitRotateAndDolly(dTheta, dPhi, 1, 0, 0);
          orbitVelTheta = lerp(orbitVelTheta, dTheta, 0.45);
          orbitVelPhi = lerp(orbitVelPhi, dPhi, 0.45);
        }
      } else if (orbitPointers.size >= 2) {
        const m = syncTwoFingerMetrics(orbitPointers);
        let scaleFactor = 1;
        if (lastOrbitPinchDist > 8 && m.dist > 8) {
          scaleFactor = clamp(lastOrbitPinchDist / m.dist, 0.75, 1.35);
        }
        let panX = 0;
        let panY = 0;
        if (lastOrbitPinchMid && m.mid) {
          panX = m.mid.x - lastOrbitPinchMid.x;
          panY = m.mid.y - lastOrbitPinchMid.y;
        }
        applyOrbitRotateAndDolly(0, 0, scaleFactor, panX, panY);
        lastOrbitPinchDist = m.dist;
        lastOrbitPinchMid = m.mid;
      }
      return;
    }

    // 2. Virtual Joystick pointer
    if (joystick.active && e.pointerId === joystick.pointerId) {
      updateJoystickFromLogical(pt.x, pt.y);
      return;
    }

    // 3. Touch Camera / Pinch pointers in Pilgrim mode
    if (cameraPointers.has(e.pointerId)) {
      const rec = cameraPointers.get(e.pointerId);
      const dlx = pt.x - rec.x;
      const dly = pt.y - rec.y;
      rec.x = pt.x;
      rec.y = pt.y;
      if (Math.hypot(pt.x - rec.startX, pt.y - rec.startY) > 12) {
        rec.moved = true;
      }
      lastManualCamMs = performance.now();

      if (mode !== 'pilgrim') return;

      if (cameraPointers.size === 1) {
        follow.yaw -= dlx * 0.0052;
        follow.pitch = clamp(follow.pitch + dly * 0.0044, -0.16, 1.18);
      } else if (cameraPointers.size >= 2) {
        const m = syncTwoFingerMetrics(cameraPointers);
        if (lastPinchDist > 8 && m.dist > 8) {
          const ratio = clamp(lastPinchDist / m.dist, 0.8, 1.25);
          follow.targetDist = clamp(follow.targetDist * ratio, 2.2, 9.5);
        }
        if (lastPinchMid && m.mid) {
          const mdx = m.mid.x - lastPinchMid.x;
          const mdy = m.mid.y - lastPinchMid.y;
          follow.yaw -= mdx * 0.0038;
          follow.pitch = clamp(follow.pitch + mdy * 0.0032, -0.16, 1.18);
        }
        lastPinchDist = m.dist;
        lastPinchMid = m.mid;
      }
      return;
    }

    // 4. Desktop Pilgrim pointer-lock & mouse drag
    if (mode !== 'pilgrim') return;
    if (follow.pointerLocked) {
      const d = toLogicalPoint(e.clientX + e.movementX, e.clientY + e.movementY);
      const base = toLogicalPoint(e.clientX, e.clientY);
      follow.yaw -= (d.x - base.x) * 0.0025;
      follow.pitch = clamp(follow.pitch + (d.y - base.y) * 0.0022, -0.16, 1.18);
    } else if (follow.dragging) {
      const dx = pt.x - follow.lastX;
      const dy = pt.y - follow.lastY;
      follow.lastX = pt.x;
      follow.lastY = pt.y;
      follow.yaw -= dx * 0.0045;
      follow.pitch = clamp(follow.pitch + dy * 0.0038, -0.16, 1.18);
    }
  });

  const handlePointerEnd = (e, isCancel = false) => {
    if (canvas.hasPointerCapture?.(e.pointerId)) {
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore stale capture errors
      }
    }

    if (orbitPointers.has(e.pointerId)) {
      orbitPointers.delete(e.pointerId);
      if (orbitPointers.size < 2) {
        lastOrbitPinchDist = 0;
        lastOrbitPinchMid = null;
      }
    }

    if (joystick.active && e.pointerId === joystick.pointerId) {
      releaseJoystick();
    }

    if (cameraPointers.has(e.pointerId)) {
      const rec = cameraPointers.get(e.pointerId);
      cameraPointers.delete(e.pointerId);
      if (cameraPointers.size < 2) {
        lastPinchDist = 0;
        lastPinchMid = null;
      }

      // Check double-tap on right half to re-center camera behind Pilgrim
      if (
        !isCancel &&
        !rec.moved &&
        !rec.hadMultiTouch &&
        !rec.dismissedDrawer &&
        cameraPointers.size === 0 &&
        mode === 'pilgrim' &&
        rec.startX >= viewState.logicalW * 0.5
      ) {
        const now = performance.now();
        if (now - rec.downTime < 260) {
          const dtTap = now - lastRightTap.time;
          const distTap = Math.hypot(rec.startX - lastRightTap.x, rec.startY - lastRightTap.y);
          if (dtTap < 320 && distTap < 42) {
            lastRightTap = { time: 0, x: 0, y: 0 };
            flyToPilgrim({ behindCharacter: true });
          } else {
            lastRightTap = { time: now, x: rec.startX, y: rec.startY };
          }
        }
      }
    }

    follow.dragging = false;
    canvas.style.cursor = mode === 'pilgrim' && follow.pointerLocked ? 'none' : 'grab';
  };

  window.addEventListener('pointerup', (e) => handlePointerEnd(e, false));
  window.addEventListener('pointercancel', (e) => handlePointerEnd(e, true));

  canvas.addEventListener(
    'wheel',
    (e) => {
      if (mode === 'pilgrim') {
        e.preventDefault();
        follow.targetDist = clamp(follow.targetDist + Math.sign(e.deltaY) * 0.55, 2.2, 9.5);
        lastManualCamMs = performance.now();
      } else if (mode === 'orbit' && viewState.rotDeg !== 0) {
        e.preventDefault();
        const factor = e.deltaY > 0 ? 1.08 : 0.92;
        applyOrbitRotateAndDolly(0, 0, factor, 0, 0);
      }
    },
    { passive: false }
  );

  document.addEventListener('pointerlockchange', () => {
    follow.pointerLocked = document.pointerLockElement === canvas;
    canvas.style.cursor = follow.pointerLocked ? 'none' : 'grab';
    updateUI();
  });

  // Keyboard handlers (remain active in both Desktop & Touch layouts)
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
        if (viewState.isTouchLayout) setDrawerOpen(!mobileDrawerOpen);
        else setHudHidden(!desktopHudHidden);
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
        else switchToOrbitSmooth();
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
      if ((code === 'KeyJ' || code === 'KeyK') && (mode === 'pilgrim' || transition?.nextMode === 'pilgrim')) {
        if (transition?.nextMode === 'pilgrim') {
          setMode('pilgrim', {
            preservePose: false,
            pos: transition.toPos,
            target: transition.toTarget,
          });
        }
        pendingSwing = true;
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
    clearAllTouchPointers();
  });

  let lastTime = performance.now();
  let hudTick = 0;
  let lastKnownCrouched = Boolean(pilgrim?.crouched);
  let lastKnownSwinging = Boolean(pilgrim?.isSwinging);
  let swingFrame = 0;
  let cleaveFrame = 0;
  let chargeFrame = 0;
  let lastStage = 0;
  const strikeNames = ['挥棍', '横扫', '竖劈', '跳劈'];

  const animate = (now) => {
    requestAnimationFrame(animate);
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;

    // 1. Advance global autumn wind system first so Pilgrim samples live gusts
    wind?.update(dt);

    // 2. Build Pilgrim input combining Keyboard (WASD/Arrows) + Analog Floating Joystick
    let pilgrimInput = null;
    if (!transition && mode === 'pilgrim') {
      const sinY = Math.sin(follow.yaw);
      const cosY = Math.cos(follow.yaw);

      let kFwd = 0;
      let kRight = 0;
      if (keys.has('KeyW') || keys.has('ArrowUp')) kFwd += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) kFwd -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) kRight += 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) kRight -= 1;
      const kLen = Math.hypot(kFwd, kRight);
      if (kLen > 0) {
        kFwd /= kLen;
        kRight /= kLen;
      }

      // Joystick: vecX is +right, vecY is +down (so forward is -vecY)
      const fwdIntent = kFwd + -joystick.vecY;
      const rightIntent = kRight + joystick.vecX;

      // Camera looks along (-sinY, -cosY); right vector is (+cosY, -sinY)
      let mx = fwdIntent * -sinY + rightIntent * cosY;
      let mz = fwdIntent * -cosY + rightIntent * -sinY;
      const mag = Math.hypot(mx, mz);
      // Preserve analog joystick sub-unit magnitude [0..1] for smooth stroll-to-walk speed; clamp >1
      if (mag > 1) {
        mx /= mag;
        mz /= mag;
      }

      const keySprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
      const joySprint = joystick.active && joystick.sprinting && joystick.norm > 0;

      pilgrimInput = {
        moveX: mx,
        moveZ: mz,
        sprint: keySprint || joySprint,
        jump: pendingJump,
        toggleCrouch: pendingCrouchToggle,
        swing: pendingSwing,
        swingHeld: keys.has('KeyJ') || keys.has('KeyK') || btnTouchSwing.classList.contains('pressed') || btnSwingStaff.classList.contains('pressed'),
      };

      // Soft horizontal camera auto-follow during single-handed touch joystick steering
      if (
        viewState.isTouchLayout &&
        joystick.active &&
        joystick.norm > 0.16 &&
        cameraPointers.size === 0 &&
        !follow.dragging &&
        !follow.pointerLocked &&
        now - lastManualCamMs > 850
      ) {
        const backwardDamp = 1 - Math.max(0, joystick.vecY) * 0.45;
        const speedWeight = joySprint ? 1.15 : joystick.norm;
        follow.yaw -= joystick.vecX * (0.62 * speedWeight * backwardDamp) * dt;
      }

      pendingJump = false;
      pendingCrouchToggle = false;
      pendingSwing = false;
    } else {
      pendingJump = false;
      pendingCrouchToggle = false;
      // A HUD strike can initiate the flight back from orbit view.
      if (transition?.nextMode !== 'pilgrim') pendingSwing = false;
    }

    pilgrim?.update(dt, pilgrimInput);

    // Keep mobile crouch & swing button highlights immediately synced with Pilgrim state
    const liveCrouched = Boolean(pilgrim?.crouched);
    if (liveCrouched !== lastKnownCrouched) {
      lastKnownCrouched = liveCrouched;
      btnTouchCrouch.classList.toggle('active', liveCrouched);
    }
    const liveSwinging = Boolean(pilgrim?.isSwinging);
    const stage = pilgrim?.swingStage ?? 0;
    if (stage !== lastStage) {
      lastStage = stage;
      btnSwingStaff.firstChild.nodeValue = strikeNames[stage];
      btnTouchSwing.querySelector('span').textContent = strikeNames[stage];
    }
    if (liveSwinging !== lastKnownSwinging) {
      lastKnownSwinging = liveSwinging;
      btnTouchSwing.classList.toggle('active', liveSwinging);
      btnSwingStaff.classList.toggle('active', liveSwinging);
    }

    // 3. Update active camera controller
    if (transition) {
      if (transition.nextMode === 'pilgrim' && pilgrim) {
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

      // Apply inertial damping glide after touch orbit swipe release
      if (orbitPointers.size === 0 && (Math.abs(orbitVelTheta) > 1e-4 || Math.abs(orbitVelPhi) > 1e-4)) {
        applyOrbitRotateAndDolly(orbitVelTheta, orbitVelPhi, 1, 0, 0);
        const decay = Math.exp(-dt * 11);
        orbitVelTheta *= decay;
        orbitVelPhi *= decay;
        if (Math.abs(orbitVelTheta) < 1e-4) orbitVelTheta = 0;
        if (Math.abs(orbitVelPhi) < 1e-4) orbitVelPhi = 0;
      }

      orbit.target.x = clamp(orbit.target.x, -35, 35);
      orbit.target.z = clamp(orbit.target.z, -38, 22);
      orbit.target.y = clamp(orbit.target.y, -0.5, 20);
      if (orbit.enabled) {
        orbit.update();
      } else {
        camera.lookAt(orbit.target);
      }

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
      // Give the extended crook room on both sides. Keep manual yaw and
      // zoom untouched and centre the turn in the space beside the HUD.
      swingFrame = lerp(swingFrame, liveSwinging ? 1 : 0, 1 - Math.exp(-dt * (liveSwinging ? 12 : 6)));
      // Shift over the staff-side shoulder for the sagittal strikes,
      // without changing player heading, movement axes or orbit settings.
      cleaveFrame = lerp(cleaveFrame, stage >= 2 ? 1 : 0, 1 - Math.exp(-dt * 5.2));
      // Look slightly up into the lift so both hands clear the crown
      // in projection. The horizon settles again before the landing.
      const charge = stage === 3 ? pilgrim.rig.motion.value.charge : 0;
      chargeFrame = lerp(chargeFrame, charge, 1 - Math.exp(-dt * 12));
      const viewYaw = follow.yaw - 0.31 * cleaveFrame - 0.65 * chargeFrame;
      const sidePanel = !viewState.isTouchLayout && !desktopHudHidden;
      const panelWidth = sidePanel ? panelEl.offsetWidth : 0;
      const freeWidth = Math.max(viewState.logicalW * 0.6, viewState.logicalW - panelWidth - 32);
      const minDist = Math.max(4.65, 6.2 * viewState.logicalH / freeWidth);
      const distance = lerp(follow.dist, Math.max(minDist, follow.dist), swingFrame);
      const pan = sidePanel ? swingFrame * Math.min(1.06, 0.43 * distance * panelWidth / viewState.logicalH) : 0;
      desiredFocus.x -= Math.cos(viewYaw) * pan;
      desiredFocus.z += Math.sin(viewYaw) * pan;
      desiredFocus.y += 0.12 * swingFrame + (stage === 3 ? 0.52 * pilgrim.jumpLift : 0) + 0.15 * chargeFrame;
      follow.focus.lerp(desiredFocus, clamp(dt * 14, 0, 1));

      const targetCamPos = computeFollowCameraPos(
        follow.focus,
        viewYaw,
        follow.pitch + 0.15 * swingFrame + 0.19 * cleaveFrame - 0.43 * chargeFrame,
        distance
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
    getTouchLayout: () => viewState.isTouchLayout,
    setTouchModePref,
    toggleLandscapeFlip,
    getViewportMetrics: () => ({ ...viewState, landscapeFlip, mobileDrawerOpen }),
    camera,
    orbit,
    follow,
    joystick,
    wind,
    pilgrim,
  };
}
