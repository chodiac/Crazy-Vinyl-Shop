/* ==========================================================================
   fan.js — the fan of records on the home page.

   A spread of real LP sleeves, in real three dimensions, carrying the real
   catalogue. It replaces two flat rails that used to say the same thing twice.

   WHAT IS ACTUALLY LOADED

   One sleeve. assets/models/sleeve.glb is a single 700-triangle LP — 31.4 cm
   square, 3 mm thick, bevelled, correctly UV-mapped — pulled out of the pack
   the shop supplied. Every card in the fan is that same geometry with a
   different cover on its face, so the fan costs 10 kB of model no matter how
   many records are in it.

   The covers are the shop's own, straight off the catalogue manifest. Nothing
   here invents artwork: a record with no cover gets a drawn label instead, the
   same way the rest of the site treats a missing sleeve.

   WHAT IT REFUSES TO DO

   Nothing loads until the fan is actually near the viewport, and nothing loads
   at all without WebGL, on a reduced-motion preference, or with ?motion=0. In
   every one of those cases the flat fallback stands in — real covers, real
   links, no three.js. The fallback is in the HTML from the start, so the
   section is never empty and never waits on the network to have content.
   ========================================================================== */

import { url, productUrl } from './paths.js';
import { loadProducts, loadImageManifest } from './store.js';

/* How many sleeves. More than this and they stop reading as individual
   records and start reading as texture. */
const COUNT = 9;

/* The arc. Degrees of spread across the whole fan, and how far the ends fall
   back from the middle. Tuned against the sleeve being 31.4 cm: these are
   centimetres and radians, not arbitrary units. */
const SPREAD_DEG = 62;
const DEPTH = 0.22;   // how far the ends of the fan fall back, in sleeve widths
const LIFT = 0.055;   // and how far they drop

/* Where the hand holds them: the pivot sits this far below each sleeve's
   centre, measured in sleeve widths. Lower gives a wider, lazier arc. */
const PIVOT = 1.35;

const prefersReducedMotion = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const motionOff = () =>
  new URLSearchParams(location.search).get('motion') === '0';

function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext
      && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch {
    return false;
  }
}

/* --------------------------------------------------------------------------
   choosing what to show
   -------------------------------------------------------------------------- */

/**
 * The records the fan carries: in stock, priced, and with a cover to show.
 *
 * Featured first because the shop said so, then newest, because a fan of
 * whatever happened to be first in the file is a fan of nothing in particular.
 */
async function pick(manifest) {
  const products = await loadProducts();
  const scored = products
    .filter((p) => p.available && p.price > 0)
    .map((p) => ({
      p,
      cover: manifest.get(p.slug)?.url || '',
      score: (p.featured ? 100 : 0) + (manifest.has(p.slug) ? 50 : 0),
    }))
    .sort((a, b) => (b.score - a.score)
      || String(b.p.addedAt).localeCompare(String(a.p.addedAt)));

  const withArt = scored.filter((x) => x.cover);
  // Prefer records that have a sleeve; fall back to the rest only to fill out
  // the arc, rather than showing a short fan.
  return [...withArt, ...scored.filter((x) => !x.cover)].slice(0, COUNT);
}

/* --------------------------------------------------------------------------
   the flat fallback, also the first thing anyone sees
   -------------------------------------------------------------------------- */

/**
 * Draw the fan as plain overlapping images.
 *
 * This is not only the no-WebGL path. It is what fills the section while
 * three.js is still arriving, so the fan has covers in it on the first frame
 * and the 3D version replaces something rather than appearing out of nothing.
 */
function renderFlat(host, picks) {
  const mid = (picks.length - 1) / 2;
  host.innerHTML = picks.map(({ p, cover }, i) => {
    const off = i - mid;
    const rot = (off / mid) * (SPREAD_DEG / 2);
    const art = cover
      ? `<img src="${cover}" alt="" loading="lazy" decoding="async">`
      : `<span class="fan__blank">${escapeHtml(p.artist || '')}</span>`;
    return `<a class="fan__card" href="${productUrl(p.slug)}"
        style="--i:${i};--rot:${rot.toFixed(2)}deg;--off:${off.toFixed(2)}"
        aria-label="${escapeHtml([p.artist, p.title].filter(Boolean).join(' – '))}">
      ${art}
    </a>`;
  }).join('');
}

const escapeHtml = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/* --------------------------------------------------------------------------
   the real thing
   -------------------------------------------------------------------------- */

/**
 * Put the sleeve where the fan expects it, whatever the pack did.
 *
 * The model came out of somebody else's scene: the sleeves were authored at an
 * angle and relied on each object's own rotation to lie flat, which exporting
 * does not reliably carry across, and the units are the modeller's rather than
 * ours. Rather than guess at Blender's axes and bake in an assumption that
 * breaks the next time the pack is re-exported, the site measures the geometry
 * it was actually given and corrects it.
 *
 * Afterwards the sleeve is exactly one unit across, centred on the origin, with
 * its face towards the camera — so the fan's spacing is in sleeve-widths and
 * means the same thing however the model was built.
 */
function normalise(THREE, mesh) {
  const g = mesh.geometry;
  g.computeBoundingBox();
  const size = new THREE.Vector3();
  g.boundingBox.getSize(size);

  // The thinnest axis is the one through the card. Turn it to face +Z.
  const axes = [size.x, size.y, size.z];
  const thin = axes.indexOf(Math.min(...axes));
  if (thin === 0) g.rotateY(Math.PI / 2);
  else if (thin === 1) g.rotateX(Math.PI / 2);

  g.computeBoundingBox();
  g.boundingBox.getSize(size);

  // Stand it the right way up: the taller of the two remaining axes is the
  // sleeve's height, and on a square sleeve either answer is correct.
  if (size.x > size.y * 1.02) g.rotateZ(Math.PI / 2);

  g.center();
  g.computeBoundingBox();
  g.boundingBox.getSize(size);
  const across = Math.max(size.x, size.y) || 1;
  g.scale(1 / across, 1 / across, 1 / across);

  mesh.position.set(0, 0, 0);
  mesh.rotation.set(0, 0, 0);
  mesh.scale.set(1, 1, 1);
}

async function build3D(root, host, picks) {
  // Resolved through the import map the home page carries in its head; the
  // addon loader imports "three" by name and cannot find it otherwise.
  const [THREE, { GLTFLoader }] = await Promise.all([
    import('three'),
    import('three/addons/loaders/GLTFLoader.js'),
  ]);

  const canvas = document.createElement('canvas');
  canvas.className = 'fan__canvas';
  root.appendChild(canvas);

  const renderer = new THREE.WebGLRenderer({
    canvas, antialias: true, alpha: true, powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  camera.position.set(0, 0.04, 3.0);

  /* Light it like a shop window: one key from the front left, a warm fill from
     the right so the bevels on the far side do not go flat black, and enough
     ambient that a dark sleeve is still a sleeve. */
  scene.add(new THREE.AmbientLight(0xffffff, 1.35));
  const key = new THREE.DirectionalLight(0xfff4e2, 2.1);
  key.position.set(-0.6, 0.8, 1.2);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xffd9a0, 0.75);
  fill.position.set(1.1, -0.2, 0.6);
  scene.add(fill);

  // The model carries the same version query the modules do. Without it a
  // browser that has the file keeps it for ever, and a re-exported sleeve
  // never reaches anybody who has already been to the site.
  const VER = new URL(import.meta.url).search;
  const gltf = await new GLTFLoader()
    .loadAsync(url('assets/models/sleeve.glb') + VER);
  let proto = null;
  gltf.scene.traverse((o) => { if (o.isMesh && !proto) proto = o; });
  if (!proto) throw new Error('sleeve.glb has no mesh');

  normalise(THREE, proto);

  const loader = new THREE.TextureLoader();
  loader.setCrossOrigin('anonymous');
  const group = new THREE.Group();
  scene.add(group);

  const mid = (picks.length - 1) / 2;
  const cards = [];

  picks.forEach(({ p, cover }, i) => {
    const mesh = proto.clone();
    mesh.material = Array.isArray(proto.material)
      ? proto.material.map((m) => m.clone())
      : proto.material.clone();

    // The face material is the one the pack left without an image; the other
    // is the card edge and keeps its paper.
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const face = mats[0];
    // A record with no cover is still a record: give it a card that reads as
    // one rather than a black hole in the middle of the fan. The site treats a
    // missing sleeve this way everywhere else too.
    face.color = new THREE.Color(0x2c2c34);
    face.roughness = 0.82;
    face.metalness = 0;

    if (cover) {
      loader.load(cover, (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
        face.map = tex;
        face.color = new THREE.Color(0xffffff);
        face.needsUpdate = true;
      });
    }

    const off = i - mid;

    // A hand of cards does not turn about each card's middle — it turns about
    // the point where your thumb holds them, below the cards. Rotating the
    // sleeves in place gives a row of stepped squares; hanging each one off a
    // pivot underneath is what makes a fan a fan.
    const pivot = new THREE.Group();
    mesh.position.set(0, PIVOT, 0);
    pivot.add(mesh);
    pivot.userData = {
      slug: p.slug,
      mesh,
      label: [p.artist, p.title].filter(Boolean).join(' – '),
      base: {
        rot: -(off / mid) * (SPREAD_DEG / 2) * Math.PI / 180,
        y: -PIVOT - Math.abs(off) * LIFT,
        z: -Math.abs(off) * DEPTH,
      },
    };
    group.add(pivot);
    cards.push(pivot);
  });

  /* ---- placement ------------------------------------------------------- */

  let spread = 1;      // 0 = closed stack, 1 = fully fanned
  let hovered = -1;

  function place() {
    cards.forEach((pv, i) => {
      const b = pv.userData.base;
      const lift = i === hovered ? 0.16 : 0;
      pv.rotation.z = b.rot * spread;
      // A little yaw as well, so the ends of the fan turn away from the viewer
      // the way a real spread does rather than staying face-on.
      pv.rotation.y = b.rot * 0.3 * spread;
      pv.position.set(0, b.y, b.z * spread + lift);
      pv.userData.mesh.position.y = PIVOT + lift * 0.5;
    });
  }

  /* ---- interaction ----------------------------------------------------- */

  const pointer = new THREE.Vector2();
  const ray = new THREE.Raycaster();
  let tiltX = 0, tiltY = 0, aimX = 0, aimY = 0;

  function onPointer(ev) {
    const r = root.getBoundingClientRect();
    const nx = ((ev.clientX - r.left) / r.width) * 2 - 1;
    const ny = -(((ev.clientY - r.top) / r.height) * 2 - 1);
    pointer.set(nx, ny);
    aimX = ny * 0.12;
    aimY = nx * 0.22;

    ray.setFromCamera(pointer, camera);
    const hit = ray.intersectObjects(cards, true)[0];
    const idx = hit
      ? cards.findIndex((pv) => pv.userData.mesh === hit.object) : -1;
    if (idx !== hovered) {
      hovered = idx;
      root.style.cursor = idx >= 0 ? 'pointer' : '';
      root.setAttribute('aria-label', idx >= 0
        ? cards[idx].userData.label : 'Lepeza ploča iz kataloga');
    }
  }

  function onClick() {
    if (hovered >= 0) location.href = productUrl(cards[hovered].userData.slug);
  }

  root.addEventListener('pointermove', onPointer);
  root.addEventListener('click', onClick);
  root.addEventListener('pointerleave', () => {
    hovered = -1; aimX = 0; aimY = 0; root.style.cursor = '';
  });

  /* The fan opens as it comes up the page: closed as a stack when it is still
     below the fold, fully spread once it is centred. Done against the host's
     own position rather than with ScrollTrigger, so the fan does not depend on
     GSAP having loaded. */
  let targetSpread = 1;
  function onScroll() {
    const r = root.getBoundingClientRect();
    const centre = r.top + r.height / 2;
    const t = 1 - Math.min(1, Math.max(0,
      (centre - innerHeight * 0.3) / (innerHeight * 0.75)));
    targetSpread = 0.18 + t * 0.82;
  }

  /* ---- size ------------------------------------------------------------ */

  function resize() {
    const r = root.getBoundingClientRect();
    if (!r.width || !r.height) return;
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / r.height;
    // Pull back on narrow screens, or the ends of the fan walk off the sides.
    camera.position.z = r.width < 700 ? 4.4 : 3.0;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(root);
  addEventListener('scroll', onScroll, { passive: true });
  resize();
  onScroll();

  /* ---- loop ------------------------------------------------------------ */

  let running = true;
  const io = new IntersectionObserver(([en]) => { running = en.isIntersecting; });
  io.observe(root);

  function frame() {
    requestAnimationFrame(frame);
    if (!running) return;
    spread += (targetSpread - spread) * 0.07;
    tiltX += (aimX - tiltX) * 0.06;
    tiltY += (aimY - tiltY) * 0.06;
    group.rotation.x = tiltX;
    group.rotation.y = tiltY;
    place();
    renderer.render(scene, camera);
  }
  frame();

  root.dataset.fan = 'ready';
  host.setAttribute('aria-hidden', 'true');
  host.classList.add('is-replaced');
}

/* --------------------------------------------------------------------------
   entry
   -------------------------------------------------------------------------- */

export async function initFan(root) {
  if (!root) return;
  const host = root.querySelector('.fan__flat');
  if (!host) return;

  let manifest;
  try {
    manifest = await loadImageManifest();
  } catch {
    manifest = new Map();
  }
  const picks = await pick(manifest);
  if (!picks.length) { root.hidden = true; return; }

  renderFlat(host, picks);

  if (motionOff() || prefersReducedMotion() || !hasWebGL()) {
    root.dataset.fan = 'flat';
    return;
  }

  // Only pay for three.js once the fan is worth drawing.
  const near = new IntersectionObserver(async (entries, obs) => {
    if (!entries[0].isIntersecting) return;
    obs.disconnect();
    try {
      await build3D(root, host, picks);
    } catch (err) {
      // The flat fan is already on screen and already works; a failure here
      // costs the depth, not the section.
      console.warn('[fan] 3D nije uspeo, ostaje ravna lepeza:', err);
      root.dataset.fan = 'flat';
    }
  }, { rootMargin: '300px' });
  near.observe(root);
}

export default initFan;
