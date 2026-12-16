/* ==========================================================================
   rack.js - the rack of records in the hero.

   Real LP sleeves, in real three dimensions, leaning back the way records lean
   in a crate. The front one is whatever "Sada na gramofonu" is showing, so the
   rack and the line of text under the wordmark are never telling two different
   stories: the prev/next buttons move both.

   WHAT IS ACTUALLY LOADED

   One sleeve. assets/models/sleeve.glb is a single 700-triangle LP - 31.4 cm
   square, bevelled, correctly UV-mapped - pulled out of the pack the shop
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
   one of those cases the flat fallback stands in - real covers, real links, no
   three.js. The fallback is in the DOM before three.js is asked for, so the
   hero has records in it on the first frame and the 3D version replaces
   something rather than appearing out of nothing.
   ========================================================================== */

import { url, productUrl } from './paths.js';

/* How many sleeves the rack keeps. Five of them stand in the stack; the sixth
   waits one step in front of it, at nothing, so that stepping backwards has a
   record to bring in rather than a hole to show. */
const SLOTS = 6;

/* Which place holds the record on the deck: the front of the stack, nearest
   and lowest and left-most, the one whose cover you see whole. Place 0 is the
   spare in front of it. */
const DECK_PLACE = 1;

/* A stack, not a row.

   The records lean against each other in one corner of a crate: all square on
   and parallel, each one a step up and to the right of the one in front, each
   one covering most of the one behind. Nothing is turned - the whole figure is
   carried by the offset, which is what makes it read as a stack of cardboard
   rather than a hand of cards or a shelf.

   This was a row for a while, and before that an arc. The row is what a shelf
   looks like, which is honest but flat; the stack has a front, and a front is
   what lets one record be the one on the deck without having to be bigger or
   lit differently than the others.

   Distances are in sleeve widths. normalise() below makes a sleeve exactly one
   unit across whatever the modeller used, so these mean the same thing however
   the pack is re-exported. */

/* How far right each record stands from the one in front of it. */
const STACK_X = 0.22;

/* And how far up. Shallower than the sideways step, so the stack leans rather
   than climbs: the eye follows it off to the right, not out of the top. */
const STACK_Y = 0.115;

/* And how far back, which is also what sorts them: no z-index ladder, no
   render order to keep, the one in front is simply in front. */
const STACK_DEPTH = 0.06;

/* normalise() turns the geometry to stand the sleeve up, and the UV map rides
   along with it - so the cover comes out lying on its side, reading bottom to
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

/* --------------------------------------------------------------------------
   the card a record with no cover gets
   -------------------------------------------------------------------------- */

/**
 * Draw the shop's own placeholder onto a canvas, to go on a sleeve that has
 * no artwork yet.
 *
 * The rack used to give those sleeves a flat dark colour, which in a hero full
 * of them read as six black rectangles - a visitor could not tell whether the
 * shop had no covers or the page had failed. This is the same card the
 * catalogue below shows for a missing sleeve: the record's own name, set on
 * cardboard. It invents no artwork; it only typesets what the shop already
 * published about the record.
 */
function blankCanvas(p, rect) {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const x = c.getContext('2d');

  // Cardboard edge to edge, not only inside the rect: geometry at the very
  // rim of the sleeve samples a little past the face's own patch, and a
  // transparent border there would read as a sleeve with its edges missing.
  x.fillStyle = '#d8cbb5';
  x.fillRect(0, 0, S, S);

  /* Everything below is drawn inside the patch of this image that the
     sleeve's front face actually samples - which is not the whole of it, and
     is not a number anybody should be typing in by hand. See faceUvRect(). */
  const left = rect.x * S;
  const top = rect.y * S;
  const w = rect.w * S;
  const h = rect.h * S;
  const mid = left + w / 2;

  x.strokeStyle = 'rgba(40, 30, 22, .3)';
  x.lineWidth = 2;
  x.strokeRect(left + w * .055, top + h * .055, w * .89, h * .89);

  x.textAlign = 'center';
  x.fillStyle = 'rgba(40, 30, 22, .5)';
  x.font = `600 ${Math.round(h * .042)}px ui-monospace, "Courier New", monospace`;
  x.fillText('OMOT / ARTWORK', mid, top + h * .15);

  // Artist above, title below, each wrapped to the card rather than running
  // off its edge - some of these names are long.
  const lines = [];
  const push = (text, size, weight) => {
    if (!text) return;
    x.font = `${weight} ${size}px "Helvetica Neue", Arial, sans-serif`;
    let line = '';
    for (const word of String(text).split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (x.measureText(next).width > w * .8 && line) {
        lines.push({ text: line, size, weight });
        line = word;
      } else {
        line = next;
      }
    }
    if (line) lines.push({ text: line, size, weight });
  };
  push(p.artist, Math.round(h * .105), 700);
  push(p.title, Math.round(h * .065), 400);
  if (!lines.length) return c;

  const total = lines.reduce((sum, l) => sum + l.size * 1.3, 0);
  let y = top + h / 2 - total / 2;
  for (const l of lines) {
    y += l.size * 1.3;
    x.font = `${l.weight} ${l.size}px "Helvetica Neue", Arial, sans-serif`;
    x.fillStyle = l.weight === 700 ? '#2a2018' : 'rgba(42, 32, 24, .75)';
    x.fillText(l.text, mid, y);
  }

  return c;
}

/**
 * Which patch of a cover image the sleeve's front face actually shows.
 *
 * The pack's UV island is not the whole square, and the texture transform
 * every cover gets turns it again on the way in - so the middle of a drawn
 * card is not the middle of the sleeve, and text laid out on the canvas comes
 * out squashed against one edge. A photograph hid this completely: any crop of
 * a photograph still looks like a photograph. Typesetting a name on it does
 * not.
 *
 * Only the flat face counts, not the bevels: those run off the edge of the
 * image on purpose, and including them would widen the answer to something
 * nobody sees.
 *
 * Returned in image coordinates - x, y, w, h as fractions of the canvas -
 * ready to draw into.
 */
function faceUvRect(THREE, g) {
  const whole = { x: 0, y: 0, w: 1, h: 1 };
  const uv = g.getAttribute('uv');
  const normal = g.getAttribute('normal');
  if (!uv || !normal) return whole;

  const index = g.getIndex();
  const group = (g.groups || []).find((x) => x.materialIndex === 0);
  const start = group ? group.start : 0;
  const count = group ? group.count : (index ? index.count : uv.count);
  const end = Math.min(start + count, index ? index.count : uv.count);

  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  let found = false;
  for (let i = start; i < end; i++) {
    const vi = index ? index.getX(i) : i;
    // Square on to the camera, so: the face, not the bevel round it.
    if (normal.getZ(vi) < 0.9) continue;
    const u = uv.getX(vi);
    const v = uv.getY(vi);
    if (u < u0) u0 = u;
    if (u > u1) u1 = u;
    if (v < v0) v0 = v;
    if (v > v1) v1 = v;
    found = true;
  }
  if (!found || u1 <= u0 || v1 <= v0) return whole;

  // Through the same transform the covers go through, so the answer is where
  // the face lands on the canvas rather than where it sits in UV space.
  const m = new THREE.Matrix3().setUvTransform(0, 0, 1, 1, COVER_TURN, 0.5, 0.5);
  const pts = [[u0, v0], [u1, v0], [u0, v1], [u1, v1]]
    .map(([u, v]) => new THREE.Vector2(u, v).applyMatrix3(m));
  const xs = pts.map((q) => q.x);
  const ys = pts.map((q) => q.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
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
  const n = pool.length;
  host.innerHTML = Array.from({ length: SLOTS - 1 }, (_, k) => {
    // Counted back from the front, like the real stack: the record on the deck
    // is the one in front and the catalogue goes on behind it. The spare place
    // the real rack keeps in front has nothing to draw until it moves.
    const slot = k;
    const p = pool[(((at + slot) % n) + n) % n];
    const art = p.cover
      ? `<img src="${p.cover}" alt="" loading="${slot ? 'lazy' : 'eager'}" decoding="async">`
      : `<span class="rack__blank">${escapeHtml(p.artist || '')}</span>`;
    return { slot, html: `<a class="rack__card" href="${productUrl(p.slug)}"
        style="--k:${slot}"
        aria-label="${escapeHtml(label(p))}"${slot ? ' tabindex="-1"' : ''}>
      ${art}
    </a>` };
  })
    // Back of the stack first, front last: the record on the deck paints on
    // top, and nobody has to maintain a z-index ladder to make it so.
    .sort((a, b) => b.slot - a.slot)
    .map((x) => x.html).join('');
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
     the camera, and getting it wrong does not show the cardboard - the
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

/**
 * Make the cover face own the whole texture.
 *
 * sleeve.glb lays its two faces out side by side on one UV sheet: the cover
 * takes u 0.51..1.00 and the back of the sleeve takes u 0.00..0.51. A cover
 * image stretched over the whole sheet therefore lands half on the front and
 * half on a face nobody ever sees - which is why the sleeves showed the left
 * half of every cover, pulled to twice its width, and why the right half was
 * nowhere. The giveaway is subtle: a square cover stretched 2:1 still reads
 * as a cover, just a wrong one, and on a record standing at an angle behind
 * another record it is easy to look at and not see.
 *
 * So rescale the model's own UVs, once, on the prototype: the cover island
 * becomes 0..1 and everything else moves with it. The back of the sleeve
 * ends up off the sheet, which costs nothing - the row only ever shows
 * fronts, and the material clamps to its edge pixels anyway.
 *
 * Call it after normalise(), which is what turns the cover face towards +Z.
 *
 * @returns {boolean} false if the model has no usable UVs, in which case the
 *   geometry is left exactly as it was.
 */
function fitCoverUv(g) {
  const uv = g.getAttribute('uv');
  const normal = g.getAttribute('normal');
  if (!uv || !normal || uv.count !== normal.count) return false;

  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  let found = false;
  for (let i = 0; i < uv.count; i++) {
    // Square on to the camera: the cover, not the back and not the bevels.
    if (normal.getZ(i) < 0.9) continue;
    const u = uv.getX(i);
    const v = uv.getY(i);
    if (u < u0) u0 = u;
    if (u > u1) u1 = u;
    if (v < v0) v0 = v;
    if (v > v1) v1 = v;
    found = true;
  }
  const w = u1 - u0;
  const h = v1 - v0;
  if (!found || w < 1e-6 || h < 1e-6) return false;
  // Already the whole sheet: a model packed the obvious way needs nothing.
  if (w > 0.999 && h > 0.999) return true;

  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (uv.getX(i) - u0) / w, (uv.getY(i) - v0) / h);
  }
  uv.needsUpdate = true;
  return true;
}

async function build3D(root, host, pool, state, onPick) {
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
  fitCoverUv(proto.geometry);
  const faceRect = faceUvRect(THREE, proto.geometry);

  /* ---- the six sleeves ------------------------------------------------- */


  /* One texture per cover, not per appearance. The catalogue loops through six
     meshes, so without this a visitor who sits through it twice downloads and
     uploads every sleeve twice. */
  const textures = new Map();
  // Drawn cards for records with no artwork, one per record rather than one
  // per appearance - the catalogue loops.
  const blanks = new Map();

  function faceOf(mesh) {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    return mats[0];
  }

  /** Give a texture the UV treatment every sleeve face needs. */
  function dressTexture(tex) {
    /* glTF lays its UVs out with the origin at the top left; TextureLoader
       assumes the opposite and flips every image it loads. Applying one to
       the other mirrors the cover vertically - and once the turn below is
       applied, that vertical mirror reads as a horizontal one, which is why
       the sleeves came out with their titles running backwards. */
    tex.flipY = false;
    // About the middle, not the corner: rotating about (0,0) would swing the
    // cover off the sleeve instead of turning it in place.
    tex.center.set(0.5, 0.5);
    tex.rotation = COVER_TURN;
    return tex;
  }

  function dress(mesh, p, index) {
    const face = faceOf(mesh);
    mesh.userData.slug = p.slug;
    mesh.userData.label = label(p);
    // Which record this sleeve is carrying right now. Read back on a click:
    // working it out from the rack's position instead would be wrong for the
    // whole of a slide, which is exactly when somebody is likely to click.
    mesh.userData.index = index;

    if (!p.cover) {
      let blank = blanks.get(p.slug);
      if (!blank) {
        blank = dressTexture(new THREE.CanvasTexture(blankCanvas(p, faceRect)));
        blank.colorSpace = THREE.SRGBColorSpace;
        blanks.set(p.slug, blank);
      }
      face.map = blank;
      face.color.setHex(0xffffff);
      face.needsUpdate = true;
      return;
    }
    let tex = textures.get(p.cover);
    if (!tex) {
      /* Drawn into the face, not stretched over the sheet. The flat front
         of the sleeve covers only part of its UV island (the rest runs onto
         the bevels), so a cover laid over the whole sheet lost a strip off
         its edge. The image goes in twice: once over everything, so the
         bevels carry its colours, then exactly into the face rectangle, so
         the whole cover is on the front. The same rectangle the blank cards
         are typeset into. */
      const size = 1024;
      const cv = document.createElement('canvas');
      cv.width = size;
      cv.height = size;
      tex = dressTexture(new THREE.CanvasTexture(cv));
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      img.onload = () => {
        const ctx = cv.getContext('2d');
        ctx.drawImage(img, 0, 0, size, size);
        ctx.drawImage(img, faceRect.x * size, faceRect.y * size,
          faceRect.w * size, faceRect.h * size);
        tex.needsUpdate = true;
      };
      img.src = p.cover;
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
    const n = pool.length;
    order.forEach((meshIndex, placeNo) => {
      // The deck's record stands at the front; the catalogue queues behind it.
      const at = (((state.shown + placeNo - DECK_PLACE) % n) + n) % n;
      dress(sleeves[meshIndex], pool[at], at);
    });
  }
  redress();

  /* ---- placement ------------------------------------------------------- */

  /* `slide` is where the rack is between two records: 0 sitting still, 1 one
     whole place along. Animating it and then rotating `order` at the end is
     what makes the step continuous instead of a jump. */
  let slide = 0;
  let dir = 1;
  /* Which place in the rack the cursor is over, or -1. A place, not a mesh:
     the meshes rotate through the rack, and a sleeve should stay lit because
     the cursor is still on that spot, not because it is still that object. */
  let hoverPlace = -1;

  /* `measuring` is for frameRack() only: it pins the spare place on top of the
     deck's so the camera is sized to the stack somebody actually sees, not to
     the empty step kept in front of it for records coming back. */
  function place(measuring = false) {
    order.forEach((meshIndex, placeNo) => {
      const mesh = sleeves[meshIndex];

      // Counted back from the deck, so 0 is the record in front, 1 the one
      // behind it, and -1 the step in front that is normally at nothing.
      let t = (placeNo - DECK_PLACE) - slide * dir;
      if (measuring) t = Math.max(0, t);

      // Any record the cursor is on comes forward out of the stack, and down
      // and left a little with it - the way you tip one up by the corner to
      // see what it is without taking it out of the crate.
      const held = (placeNo === hoverPlace);
      const out = held ? 0.16 : 0;

      mesh.position.set(
        STACK_X * t - out * 0.2,
        STACK_Y * t - out * 0.12,
        -t * STACK_DEPTH + out,
      );
      mesh.rotation.set(0, 0, 0);

      /* The record leaving the front fades rather than popping out of
         existence, and the one arriving at the back fades in the same way.

         The two ends fade at different rates on purpose. The one leaving goes
         down and to the left, across the clear ground in front of the stack
         and straight over the record that is taking its place, so it has to
         be gone by half a step - any slower and every turn of the deck drags
         a ghost over the cover somebody is reading. The one at the back has
         four records in front of it and can take its time; left soft, it
         reads as the stack carrying on into the dark. */
      const backmost = SLOTS - 1 - DECK_PLACE;
      const edge = Math.max(0, Math.min(1,
        Math.min((t + 0.5) / 0.5, (backmost + 0.6 - t) / 0.7)));
      const face = faceOf(mesh);
      face.opacity = edge;
      face.transparent = edge < 1;
      mesh.visible = edge > 0.02;
    });
  }

  /* ---- interaction ----------------------------------------------------- */

  const pointer = new THREE.Vector2();
  const ray = new THREE.Raycaster();
  let tiltX = 0, tiltY = 0, aimX = 0, aimY = 0;

  /* Which place in the rack is under this event, or -1.

     Every sleeve, nearest first - not just the one in front. The rack is a
     crate the visitor can reach into; being able to look at a record but not
     touch it unless it happens to be the front one is the sort of rule a page
     knows and a person does not. */
  function placeUnder(ev) {
    const box = root.getBoundingClientRect();
    if (ev.clientX < box.left || ev.clientX > box.right
      || ev.clientY < box.top || ev.clientY > box.bottom) return -1;
    // the canvas bleeds past the box, and the projection covers the canvas
    const r = canvas.getBoundingClientRect();
    const nx = ((ev.clientX - r.left) / r.width) * 2 - 1;
    const ny = -(((ev.clientY - r.top) / r.height) * 2 - 1);
    pointer.set(nx, ny);
    ray.setFromCamera(pointer, camera);
    const hit = ray.intersectObjects(sleeves.filter((m) => m.visible), false)[0];
    return hit ? order.indexOf(sleeves.indexOf(hit.object)) : -1;
  }

  function onPointer(ev) {
    const r = root.getBoundingClientRect();
    // A little parallax, so the rack acknowledges the cursor without becoming
    // a toy that has to be played with before the page can be read.
    aimX = -(((ev.clientY - r.top) / r.height) * 2 - 1) * 0.08;
    aimY = (((ev.clientX - r.left) / r.width) * 2 - 1) * 0.14;

    const at = placeUnder(ev);
    if (at !== hoverPlace) {
      hoverPlace = at;
      stage.style.cursor = at >= 0 ? 'pointer' : '';
      root.title = at >= 0 ? (sleeves[order[at]].userData.label || '') : '';
    }
  }

  function onClick(ev) {
    /* Worked out from the click itself, not read off the last hover. A finger
       produces no hover - whether a tap lands on a record would otherwise
       depend on whether the browser happened to send a move first, which is
       not a thing to leave to chance on half the visits. */
    const at = placeUnder(ev);
    if (at < 0) return;   // not a record - leave the event to whatever is under it
    ev.preventDefault();
    ev.stopPropagation();
    const mesh = sleeves[order[at]];

    /* The record already on the deck opens; any other one is put on the deck
       first. Two meanings for one click, but they are the two a person
       already expects: the first click reaches for the record, the second
       one plays it. Sending somebody to a product page they have only
       glanced at from the back of the rack would be the surprising reading. */
    /* Ask the record which one it is, not which place it is standing in.

       Standing in the middle is only the same thing as being on the deck
       while the row is still. Through a slide the row is between places, so
       the record under the middle of the frame is one the array still files
       a place to the side - and the record filed in the middle is visibly
       off to the side. Reading the place meant both clicks went wrong for as
       long as the slide lasted: the record a visitor had just put on the
       deck, and was reaching for again to open, was read as a fresh pick and
       put on the deck it was already on, which does nothing at all.

       state.at is what the deck is showing, which is the question being
       asked. state.shown is only how far the row has walked towards it. */
    if (mesh.userData.index === state.at) {
      location.href = productUrl(mesh.userData.slug);
      return;
    }
    onPick?.(mesh.userData.index);
  }

  /* Listened for on the hero, not on the rack.

     The rack has to be big to read as records rather than as thumbnails, and
     at that size its box reaches across the words. A canvas is a rectangle
     even where it is drawing nothing, so a rack that caught its own events
     would be a sheet of glass over the left column - the sleeves would work
     and the text under them would quietly stop. (That is the same fault, the
     other way round, as the wordmark's own block lying over the rack and
     swallowing every click meant for a record.)

     So the rack catches nothing at all, and the hero asks the scene whether a
     record was actually under the pointer. Anything that is not a record is
     somebody else's event and is left alone - which is why the click handler
     runs on the way down and claims the event only when it has a sleeve. */
  const stage = root.closest('.hero-stage') || root;

  stage.addEventListener('pointermove', onPointer);
  stage.addEventListener('click', onClick, true);
  stage.addEventListener('pointerleave', () => {
    hoverPlace = -1; aimX = 0; aimY = 0; stage.style.cursor = ''; root.title = '';
  });

  /* ---- size ------------------------------------------------------------ */

  /* How much of the frame the rack should fill. Not 1: a sleeve touching the
     edge of its box reads as cut off even when every pixel of it is there. */
  const FILL = 0.97;

  /* Framed by measurement, not by arithmetic.

     The row is seven sleeves turned to seven different angles at seven
     different distances, so how wide it lands on screen is not something you
     get from the step sizes - the near ones are magnified and the far ones
     are not, and the turn makes each one a shape no formula here owns. An
     earlier version worked it out from the step sizes and the aspect ratio and
     was wrong in both directions: too much air at one size, the front sleeve
     clipped at another.

     So: put the camera somewhere, project the corners of the rack's real
     bounding box, see how far past the edges they land, and move the camera by
     that ratio. Projected size is very nearly inversely proportional to
     distance, so this lands on the answer in a few passes, and it stays right
     if the steps or the model ever change. */
  const fitBox = new THREE.Box3();
  const fitCentre = new THREE.Vector3();
  const corners = Array.from({ length: 8 }, () => new THREE.Vector3());

  function frameRack() {
    camera.clearViewOffset();
    // Measure the rack at rest and square on. Measuring it mid-slide, or part
    // way through a tilt, would size the hero to a moment rather than to the
    // thing itself.
    const keepSlide = slide;
    const keepHover = hoverPlace;
    const keepX = group.rotation.x;
    const keepY = group.rotation.y;
    slide = 0;
    hoverPlace = -1;
    group.rotation.set(0, 0, 0);
    place(true);
    group.updateMatrixWorld(true);

    fitBox.setFromObject(group);
    fitBox.getCenter(fitCentre);
    for (let i = 0; i < 8; i++) {
      corners[i].set(
        (i & 1) ? fitBox.max.x : fitBox.min.x,
        (i & 2) ? fitBox.max.y : fitBox.min.y,
        (i & 4) ? fitBox.max.z : fitBox.min.z,
      );
    }

    /* Square on, dead centre - on the stack's own middle, which is up and to
       the right of the record in front of it. The stack is read as one figure
       leaning across its box, so it is the figure that gets centred, not the
       front record. An angled camera would turn the parallel offsets into a
       perspective fan, which is the arrangement this one replaced. */
    const offX = 0;
    const offY = 0;

    let dist = 3;
    for (let pass = 0; pass < 6; pass++) {
      camera.position.set(fitCentre.x + offX, fitCentre.y + offY, fitCentre.z + dist);
      camera.lookAt(fitCentre.x, fitCentre.y, fitCentre.z);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);

      let reach = 0;
      for (const corner of corners) {
        const v = corner.clone().project(camera);
        reach = Math.max(reach, Math.abs(v.x), Math.abs(v.y));
      }
      if (!Number.isFinite(reach) || reach <= 0.001) break;
      dist *= reach / FILL;
    }

    slide = keepSlide;
    hoverPlace = keepHover;
    group.rotation.x = keepX;
    group.rotation.y = keepY;
  }

  /* The canvas reaches past the box on every side. The rack is framed to the
     box at rest, but a record that tilts toward the pointer or slides out of
     the stack swings past that frame, and a canvas the size of the box cut
     it off with a straight edge. The camera keeps the box's framing (a view
     offset maps the box onto the middle of the bigger canvas), so the
     records are exactly as big as before; they just have room to move. */
  const BLEED = 0.2;

  function resize() {
    const r = root.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const b = Math.round(r.height * BLEED);
    const w = r.width + 2 * b;
    const h = r.height + 2 * b;
    Object.assign(canvas.style, {
      left: `${-b}px`, top: `${-b}px`, width: `${w}px`, height: `${h}px`,
    });
    renderer.setSize(w, h, false);
    camera.aspect = r.width / r.height;
    camera.updateProjectionMatrix();
    frameRack();
    camera.setViewOffset(r.width, r.height, -b, -b, w, h);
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
 *              same order - otherwise the sleeve in front and the line of text
 *              under the wordmark are two different records.
 * @param onPick called with a catalogue index when the visitor clicks a
 *              sleeve that is not already on the deck. The rack does not move
 *              itself: it reports the pick and waits to be told, so there is
 *              one place that decides what is playing.
 * @returns a function to call when the current index changes.
 */
export async function initRack(root, pool, { onPick } = {}) {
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
      await build3D(root, host, pool, state, onPick);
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
