# Three.js Studies

Interactive Three.js 3D visual studies and procedural rendering demos.

## Projects

### 1. Autumn Crossing (`秋渡`)

A stylized autumn rice field scene with procedural terrain, swaying rice stalks, maple trees, stream water, wind simulation, and interactive camera controls.

- Entry: [`index.html`](./index.html)
- In Pilgrim mode, press **J** or **K** or tap **挥棍** to swing the lantern staff. One press sweeps horizontally. Tap during the sweep to add a vertical cleave. Tap again during the cleave to catch the shaft with both hands, leap forward and smash it down from overhead. Hold for all three strikes.
- Offline render script: `npm run render` ([`render.mjs`](./render.mjs))

![Autumn Crossing Birdseye](./zelda-autumn-field-birdseye.png)

### 2. Cloud-Lantern Pilgrim 3D (`cloud-lantern-pilgrim-3d/`)

A stylized 3D character and lantern-staff prop study built procedurally in Three.js, featuring custom garments, cloth and wind physics, hand grip sculpting, character motions, and studio/sky showcase views.

- Entry: [`cloud-lantern-pilgrim-3d/index.html`](./cloud-lantern-pilgrim-3d/index.html)
- Select **Actions → 6 Swing** to loop the staff routine. [Watch the follow and studio cameras together](./cloud-lantern-pilgrim-3d/renders/staff-swing.mp4).
- Concept art & 3-view references: [`sky-concept/`](./sky-concept/)
- Offline renders & demo clips: [`cloud-lantern-pilgrim-3d/renders/`](./cloud-lantern-pilgrim-3d/renders/)
- Render script: `node cloud-lantern-pilgrim-3d/render.mjs`

![Cloud-Lantern Pilgrim Hero](./cloud-lantern-pilgrim-3d/renders/hero-3quarter.png)

## Getting Started

```bash
npm install
npm start
```

Then open in your browser:

- Autumn Crossing: `http://127.0.0.1:8080/`
- Cloud-Lantern Pilgrim 3D: `http://127.0.0.1:8080/cloud-lantern-pilgrim-3d/`
