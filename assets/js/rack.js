/* ==========================================================================
   rack.js — the rack of records in the hero.

   Real LP sleeves, in real three dimensions, leaning back the way records lean
   in a crate. The front one is whatever "Sada na gramofonu" is showing, so the
   rack and the line of text under the wordmark are never telling two different
   stories: the prev/next buttons move both.

   WHAT IS ACTUALLY LOADED

   One sleeve. assets/models/sleeve.glb is a single 700-triangle LP — 31.4 cm
   square, bevelled, correctly UV-mapped — pulled out of the pack the shop
   supplied. Every sleeve in the rack is that same geometry with a different
   cover on its face, so the rack costs 54 kB of model however many records
   pass through it.

   SIX SLEEVES, NOT TWO HUNDRED AND SIXTY-TWO

   The catalogue is far too big to hand to the scene, and the rack only ever
   shows a handful. So six meshes exist and the catalogue moves through them:
   stepping forward slides the whole rack by one place, and the sleeve that
   falls off the front is re-textured and put back on the end. Nothing is
   created or destroyed while the page is open, and a visitor who sits there
   through the whole catalogue costs the same six meshes as one who glances.

   The covers are the shop's own, straight off the catalogue manifest. Nothing
   here invents artwork: a record with no cover gets a plain card, the same way
   the rest of the site treats a missing sleeve.

   WHAT IT REFUSES TO DO

   Nothing loads until the hero is near the viewport, and nothing loads at all
   without WebGL, on a reduced-motion preference, or with ?motion=0. In every
   one of those cases the flat fallback stands in — real covers, real links, no
   three.js. The fallback is in the DOM before three.js is asked for, so the
   hero has records in it on the first frame and the 3D version replaces
   something rather than appearing out of nothing.
   ========================================================================== */

import { url, productUrl } from './paths.js';

/* How many sleeves stand in the rack. Six is what fits before the ones at the
   back are two slivers of cardboard nobody can identify. */
const SLOTS = 6;

/* Where each sleeve sits, as a function of its place in the rack: 0 is the one
   in front, 1 the one behind it, and so on. The numbers are in sleeve widths,
   because normalise() below makes a sleeve exactly one unit across whatever
   the modeller used — so these mean the same thing however the pack is
   re-exported. Records in a crate lean away and to the side; they do not line
   up like books. */
const STEP_X = 0.30;
const STEP_Y = 0.15;
const STEP_Z = -0.30;

/* How far the whole rack is turned away from the viewer. A sleeve face-on is a
   picture of a sleeve; a sleeve at an angle is a record standing somewhere. */
const LEAN_Y = -0.40;
const LEAN_Z = 0.035;

/* normalise() turns the geometry to stand the sleeve up, and the UV map rides
   along with it — so the cover comes out lying on its side, reading bottom to
   top. Turning the texture back is the cheap half of that trade: the
   alternative is baking an assumption about the pack's axes into the model,
   which is exactly what normalise() exists to avoid. */
const COVER_TURN = -Math.PI / 2;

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

const escapeHtml = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const label = (p) => [p.artist, p.title].filter(Boolean).join(' – ');

/* --------------------------------------------------------------------------
   the flat fallback, also the first thing anyone sees
   -------------------------------------------------------------------------- */

/**
 * Draw the rack as plain overlapping images.
 *
 * Not only the no-WebGL path: this is what fills the hero while three.js is
 * still arriving. The transforms mirror the 3D placement closely enough that
 * the swap is not a jump.
 */
function renderFlat(host, pool, at) {
  host.innerHTML = Array.from({ length: SLOTS }, (_, k) => {
    const p = pool[(at + k) % pool.length];
    const art = p.cover
      ? `<img src="${p.cover}" alt="" loading="${k ? 'lazy' : 'eager'}" decoding="async">`
      : `<span class="rack__blank">${escapeHtml(p.artist || '')}</span>`;
    // Reversed, so the front sleeve is last in the DOM and paints on top
    // without anybody having to maintain a z-index ladder.
    return { k, html: `<a class="rack__card" href="${productUrl(p.slug)}"
        style="--k:${k}"
        aria-label="${escapeHtml(label(p))}"${k ? ' tabindex="-1"' : ''}>
      ${art}
    </a>` };
  }).reverse().map((x) => x.html).join('');
}

/* --------------------------------------------------------------------------
   the real thing
   -------------------------------------------------------------------------- */

/**
 * Put the sleeve where the rack expects it, whatever the pack did.
 *
 * The model came out of somebody else's scene: the sleeves were authored at an
 * angle and relied on each object's own rotation to lie flat, which exporting
 * does not reliably carry across, and the units are the modeller's rather than
 * ours. Rather than guess at Blender's axes and bake in an assumption that
 * breaks the next time the pack is re-exported, the site measures the geometry
 * it was actually given and corrects it.
 *
 * Afterwards the sleeve is exactly one unit across, centred on the origin, with
 * its face towards the camera.
 */
/**
 * Which way the faces of one material slot are pointing, averaged, along Z.
 *
 * Positive means that slot's surface is looking at the camera.
 */
function faceNormalZ(g, materialIndex) {
  const normal = g.getAttribute('normal');
  if (!normal) return 1;
  const group = (g.groups || []).find((x) => x.materialIndex === materialIndex);
  const index = g.getIndex();
  const start = group ? group.start : 0;
  const count = group ? group.count : (index ? index.count : normal.count);
  const end = Math.min(start + count, index ? index.count : normal.count);

  let sum = 0;
  let n = 0;
  for (let i = start; i < end; i++) {
    sum += normal.getZ(index ? index.getX(i) : i);
    n++;
  }
  return n ? sum / n : 1;
}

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

  /* Which of the two faces carries the artwork? The pack puts the cover on
     material slot 0 and the plain cardboard on slot 1. Turning the thin axis
     towards +Z above is a coin flip about which of them ends up looking at
     the camera, and getting it wrong does not show the cardboard — the
     material is double-sided, so the cover renders through the card, upright
     but mirrored, which is the kind of wrong that is easy to look at and not
     see. So: ask the geometry which way the cover faces, and turn the sleeve
     round if it is facing away. */
  if (faceNormalZ(g, 0) < 0) g.rotateY(Math.PI);

  g.center();
  g.computeBoundingBox();
  g.boundingBox.getSize(size);
  const across = Math.max(size.x, size.y) || 1;
  g.scale(1 / across, 1 / across, 1 / across);

  mesh.position.set(0, 0, 0);
  mesh.rotation.set(0, 0, 0);
  mesh.scale.set(1, 1, 1);
}

async function build3D(root, host, pool, state) {
  // Resolved through the import map every page carries in its head; the addon
  // loader imports "three" by name and cannot find it otherwise.
  const [THREE, { GLTFLoader }] = await Promise.all([
    import('three'),
    import('three/addons/loaders/GLTFLoader.js'),
  ]);

  const canvas = document.createElement('canvas');
  canvas.className = 'rack__canvas';
  root.appendChild(canvas);

  const renderer = new THREE.WebGLRenderer({
    canvas, antialias: true, alpha: true, powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);

  /* Light it like a shop window: a key from the front left, a warm fill from
     the right so the bevels on the far side do not go flat black, and enough
     ambient that a dark sleeve is still a sleeve. */
  scene.add(new THREE.AmbientLight(0xffffff, 1.3));
  const key = new THREE.DirectionalLight(0xfff4e2, 2.2);
  key.position.set(-0.7, 0.9, 1.4);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xffd9a0, 0.8);
  fill.position.set(1.2, -0.1, 0.5);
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

  /* ---- the six sleeves ------------------------------------------------- */

  const texLoader = new THREE.TextureLoader();
  texLoader.setCrossOrigin('anonymous');

  /* One texture per cover, not per appearance. The catalogue loops through six
     meshes, so without this a visitor who sits through it twice downloads and
     uploads every sleeve twice. */
  const textures = new Map();
  const BLANK = new THREE.Color(0x241f1c);

  function faceOf(mesh) {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    return mats[0];
  }

  function dress(mesh, p) {
    const face = faceOf(mesh);
    mesh.userData.slug = p.slug;
    mesh.userData.label = label(p);

    if (!p.cover) {
      face.map = null;
      face.color.copy(BLANK);
      face.needsUpdate = true;
      return;
    }
    let tex = textures.get(p.cover);
    if (!tex) {
      tex = texLoader.load(p.cover, (t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = renderer.capabilities.getMaxAnisotropy();
        t.needsUpdate = true;
      });
      /* glTF lays its UVs out with the origin at the top left; TextureLoader
         assumes the opposite and flips every image it loads. Applying one to
         the other mirrors the cover vertically — and once the turn below is
         applied, that vertical mirror reads as a horizontal one, which is why
         the sleeves came out with their titles running backwards. */
      tex.flipY = false;

      // About the middle, not the corner: rotating about (0,0) would swing the
      // cover off the sleeve instead of turning it in place.
      tex.center.set(0.5, 0.5);
      tex.rotation = COVER_TURN;
      textures.set(p.cover, tex);
    }
    face.map = tex;
    face.color.setHex(0xffffff);
    face.needsUpdate = true;
  }

  const group = new THREE.Group();
  scene.add(group);

  const sleeves = Array.from({ length: SLOTS }, () => {
    const mesh = proto.clone();
    mesh.material = Array.isArray(proto.material)
      ? proto.material.map((m) => m.clone())
      : proto.material.clone();
    const face = faceOf(mesh);
    face.roughness = 0.8;
    face.metalness = 0;
    group.add(mesh);
    return mesh;
  });

  /* `order` says which mesh is currently in which place in the rack. Stepping
     forward rotates this array rather than moving meshes between positions,
     which is what lets the same six objects carry an endless catalogue. */
  let order = sleeves.map((_, k) => k);

  function redress() {
    order.forEach((meshIndex, place) => {
      dress(sleeves[meshIndex], pool[(state.at + place) % pool.length]);
    });
  }
  redress();

  /* ---- placement ------------------------------------------------------- */

  /* `slide` is where the rack is between two records: 0 sitting still, 1 one
     whole place along. Animating it and then rotating `order` at the end is
     what makes the step continuous instead of a jump. */
  let slide = 0;
  let dir = 1;
  let hovered = false;

  function place() {
    order.forEach((meshIndex, placeNo) => {
      const mesh = sleeves[meshIndex];
      const t = placeNo - slide * dir;
      const lift = (placeNo === 0 && hovered) ? 0.07 : 0;

      mesh.position.set(STEP_X * t, STEP_Y * t + lift, STEP_Z * t);
      mesh.rotation.set(0, LEAN_Y, LEAN_Z * (1 + t * 0.35));

      // The one leaving the front fades rather than popping out of existence,
      // and the one arriving at the back fades in the same way.
      const edge = t < 0 ? 1 + t : (t > SLOTS - 1.5 ? Math.max(0, SLOTS - 0.5 - t) : 1);
      const face = faceOf(mesh);
      face.opacity = Math.max(0, Math.min(1, edge));
      face.transparent = face.opacity < 1;
      mesh.visible = face.opacity > 0.02;
    });
  }

  /* ---- interaction ----------------------------------------------------- */

  const pointer = new THREE.Vector2();
  const ray = new THREE.Raycaster();
  let tiltX = 0, tiltY = 0, aimX = 0, aimY = 0;

  function front() {
    return sleeves[order[0]];
  }

  function onPointer(ev) {
    const r = root.getBoundingClientRect();
    const nx = ((ev.clientX - r.left) / r.width) * 2 - 1;
    const ny = -(((ev.clientY - r.top) / r.height) * 2 - 1);
    pointer.set(nx, ny);
    // A little parallax, so the rack acknowledges the cursor without becoming
    // a toy that has to be played with before the page can be read.
    aimX = ny * 0.08;
    aimY = nx * 0.14;

    ray.setFromCamera(pointer, camera);
    const hit = ray.intersectObject(front(), false).length > 0;
    if (hit !== hovered) {
      hovered = hit;
      root.style.cursor = hit ? 'pointer' : '';
    }
  }

  function onClick() {
    if (hovered) location.href = productUrl(front().userData.slug);
  }

  root.addEventListener('pointermove', onPointer);
  root.addEventListener('click', onClick);
  root.addEventListener('pointerleave', () => {
    hovered = false; aimX = 0; aimY = 0; root.style.cursor = '';
  });

  /* ---- size ------------------------------------------------------------ */

  /* Where the rack actually sits, derived rather than guessed: the sleeves run
     from the front one at the origin to the last one five places back, so the
     middle of the whole arrangement is half of that. Aiming the camera at a
     number somebody nudged until it looked right on one screen is how the
     front sleeve ends up clipped on the next one. */
  const SPAN = SLOTS - 1;
  const MID_X = (STEP_X * SPAN) / 2;
  const MID_Y = (STEP_Y * SPAN) / 2;
  const MID_Z = (STEP_Z * SPAN) / 2;

  function resize() {
    const r = root.getBoundingClientRect();
    if (!r.width || !r.height) return;
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / r.height;

    // Far enough back that the rack clears the frame at this aspect. A wide
    // short box needs more distance than a tall one, so it follows the box
    // rather than a breakpoint.
    const need = Math.max(STEP_X * SPAN + 1.2, (STEP_Y * SPAN + 1.2) * camera.aspect);
    const dist = need / (2 * Math.tan((camera.fov * Math.PI / 180) / 2) * camera.aspect);

    // Slightly left of and below the middle: a rack seen dead-on is a row of
    // rectangles, and the lean only reads from an angle.
    camera.position.set(MID_X - 0.22, MID_Y - 0.12, dist + MID_Z);
    camera.lookAt(MID_X, MID_Y, MID_Z);
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(root);
  resize();

  /* ---- loop ------------------------------------------------------------ */

  let running = true;
  new IntersectionObserver(([en]) => { running = en.isIntersecting; }).observe(root);

  function frame() {
    requestAnimationFrame(frame);
    if (!running) return;

    // Catch up with whatever "now playing" is showing. One place per step, so
    // holding the next button walks the rack rather than teleporting it.
    if (state.at !== state.shown) {
      const n = pool.length;
      const forward = ((state.at - state.shown) % n + n) % n;
      dir = forward <= n / 2 ? 1 : -1;
      slide += (1 - slide) * 0.14;
      if (slide > 0.985) {
        slide = 0;
        if (dir === 1) { order.push(order.shift()); state.shown = (state.shown + 1) % n; }
        else { order.unshift(order.pop()); state.shown = (state.shown - 1 + n) % n; }
        redress();
      }
    } else if (slide !== 0) {
      slide = 0;
    }

    tiltX += (aimX - tiltX) * 0.07;
    tiltY += (aimY - tiltY) * 0.07;
    group.rotation.x = tiltX;
    group.rotation.y = tiltY;
    place();
    renderer.render(scene, camera);
  }
  frame();

  root.dataset.rack = 'ready';
  host.setAttribute('aria-hidden', 'true');
  host.classList.add('is-replaced');
}

/* --------------------------------------------------------------------------
   entry
   -------------------------------------------------------------------------- */

/**
 * @param root  the hero's rack element
 * @param pool  the same list "Sada na gramofonu" is stepping through, in the
 *              same order — otherwise the sleeve in front and the line of text
 *              under the wordmark are two different records.
 * @returns a function to call when the current index changes.
 */
export async function initRack(root, pool) {
  if (!root || !Array.isArray(pool) || pool.length < SLOTS) return null;

  const host = document.createElement('div');
  host.className = 'rack__flat';
  root.appendChild(host);

  const state = { at: 0, shown: 0 };
  renderFlat(host, pool, 0);
  root.dataset.rack = 'flat';

  const goFlat = (at) => {
    state.at = at; state.shown = at;
    renderFlat(host, pool, at);
  };
  let onChange = goFlat;

  if (motionOff() || prefersReducedMotion() || !hasWebGL()) return onChange;

  // Only pay for three.js once the rack is worth drawing.
  const near = new IntersectionObserver(async (entries, obs) => {
    if (!entries[0].isIntersecting) return;
    obs.disconnect();
    try {
      await build3D(root, host, pool, state);
      // From here the loop animates its way to whatever index it is given.
      onChange = (at) => { state.at = at; };
    } catch (err) {
      // The flat rack is already on screen and already works; a failure here
      // costs the depth, not the hero.
      console.warn('[rack] 3D nije uspeo, ostaje ravan stalak:', err);
      root.dataset.rack = 'flat';
    }
  }, { rootMargin: '200px' });
  near.observe(root);

  // The closure is what callers hold, so swapping `onChange` above rewires
  // them without anybody having to hand the new function back.
  return (at) => onChange(at);
}

export default initRack;
