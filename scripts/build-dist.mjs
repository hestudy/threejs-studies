import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const THREE_ROOT = path.join(ROOT, 'node_modules', 'three');

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });

function writeDistFile(relOut, content) {
  const dest = path.join(DIST, relOut);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, content);
}

function copyToDist(srcAbs, relOut) {
  const dest = path.join(DIST, relOut);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(srcAbs, dest);
}

// 1. Copy HTML entrypoints with rewritten importmaps pointing to vendor/three
const rootHtml = fs
  .readFileSync(path.join(ROOT, 'index.html'), 'utf8')
  .replaceAll('./node_modules/three/', './vendor/three/');
writeDistFile('index.html', rootHtml);

const subHtmlPath = path.join(ROOT, 'cloud-lantern-pilgrim-3d', 'index.html');
if (fs.existsSync(subHtmlPath)) {
  const subHtml = fs
    .readFileSync(subHtmlPath, 'utf8')
    .replaceAll('../node_modules/three/', '../vendor/three/');
  writeDistFile(path.join('cloud-lantern-pilgrim-3d', 'index.html'), subHtml);
}

// 2. Walk ES module graph from entry scripts and copy only runtime JS dependencies
const visited = new Set();

function extractSpecifiers(code) {
  const specs = new Set();
  const staticRe = /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;
  const dynamicRe = /import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const m of code.matchAll(staticRe)) specs.add(m[1]);
  for (const m of code.matchAll(dynamicRe)) specs.add(m[1]);
  return specs;
}

function mapOutputRel(srcAbs) {
  if (srcAbs.startsWith(THREE_ROOT + path.sep)) {
    return path.join('vendor', 'three', path.relative(THREE_ROOT, srcAbs));
  }
  return path.relative(ROOT, srcAbs);
}

function resolveSpecifier(spec, fromAbs) {
  if (spec === 'three') {
    return path.join(THREE_ROOT, 'build', 'three.module.js');
  }
  if (spec.startsWith('three/addons/')) {
    return path.join(THREE_ROOT, 'examples', 'jsm', spec.slice('three/addons/'.length));
  }
  if (spec.startsWith('./') || spec.startsWith('../')) {
    return path.resolve(path.dirname(fromAbs), spec);
  }
  return null;
}

function walkModule(srcAbs) {
  const norm = path.normalize(srcAbs);
  if (visited.has(norm)) return;
  if (!fs.existsSync(norm)) {
    throw new Error(`Missing runtime module: ${norm}`);
  }
  visited.add(norm);

  const outRel = mapOutputRel(norm);
  copyToDist(norm, outRel);

  const code = fs.readFileSync(norm, 'utf8');
  for (const spec of extractSpecifiers(code)) {
    const nextAbs = resolveSpecifier(spec, norm);
    if (nextAbs) walkModule(nextAbs);
  }
}

walkModule(path.join(ROOT, 'field.js'));
if (fs.existsSync(path.join(ROOT, 'cloud-lantern-pilgrim-3d', 'main.js'))) {
  walkModule(path.join(ROOT, 'cloud-lantern-pilgrim-3d', 'main.js'));
}

console.log(`Built ${visited.size + 2} runtime files into ${DIST}`);
