// Avaru ship viewer: a ship in the drafting room. Navy space, a 1 m blueprint grid on the floor that fades into
// the dark, soft studio light with a faint mint and purple edge, and a blueprint-style reveal in see-through line
// drawings made the way the blueprints are (outline, block edges, steps and creases, never the seams between
// armor blocks). On load the functional blocks assemble (fade in, slide and snap into place), then the hull is
// sketched over them and coloured in.
//
// Markup:
//   <div class="sv sv-page" data-model="assets/ships/models/eka/scene.gltf" data-light="assets/ships/models/eka.glb" data-name="Eka"></div>
// data-model is the full-detail model; data-light (optional) is the lighter one phones get, where a full set of
// textures may not fit in memory. With a <button class="sv-load"> inside, nothing loads until it is pressed.
// sv-page: the viewer is the whole page (the hangar), so touch turns the ship straight away and there is no full
// screen button; otherwise it sits in a page and phones tap to open it full screen.
// import { mountAll } from './ship-viewer.js'; mountAll();
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const NAVY = 0x0C0D1D, MINT = new THREE.Color(0x51FFC9), PURPLE = new THREE.Color(0xBC77FF);
// The reveal, in seconds. First the functional blocks assemble, one kind at a time in the order of KINDS: each
// block fades in and slides into place. ASSEMBLE: first start, time between kinds, spread of starts along the ship
// (tail first), random extra delay, each block's length. Then the hull (armor and decorative blocks) sketches in
// over them, then colours in from tail to nose ([start, length]).
const KINDS = [/cockpit/i, /batter/i, /gyro/i, /thruster/i];
const ASSEMBLE = [0.2, 0.85, 0.3, 0.1, 0.6], HULL_LINES = [4.0, 2.4], HULL_COLOUR = [5.9, 1.6];
const REVEAL_END = HULL_COLOUR[0] + HULL_COLOUR[1];
// For checking: ?svfreeze=0.4 holds the reveal at that point (0 = the start, 1 = skip it); ?svlines opens in the
// line drawing.
const QUERY = new URLSearchParams(location.search);
// Block types that assemble first; every other block reveals with the armor.
const FUNCTIONAL = /thruster|gyro|batter|cockpit/i;
// Orbit speed (OrbitControls units), and seconds untouched before the view drifts back home.
const ORBIT = 0.5, SETTLE = 2.5;
const FREEZE = parseFloat(QUERY.get('svfreeze')), LINES = QUERY.has('svlines');
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = () => matchMedia('(pointer: coarse)').matches;
const phone = () => coarse() && Math.min(screen.width, screen.height) < 820;
const ICONS = {
  lines: '<path d="M3 13l4-9 4 6 4-7" /><path d="M3 15h12" />',
  full: '<path d="M3 7V3h4M11 3h4v4M15 11v4h-4M7 15H3v-4" />',
  close: '<path d="M4 4l10 10M14 4L4 14" />',
};
const icon = name => `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

export function mountAll(root = document) {
  root.querySelectorAll('.sv[data-model]').forEach(el => {
    if (el.svMounted) return;
    el.svMounted = true;
    const button = el.querySelector('.sv-load');
    if (!hasWebGL()) {
      el.classList.add('sv-nogl');
      if (button) button.hidden = true;
      return;
    }
    const start = () => { if (!el.svViewer) el.svViewer = new Viewer(el); };
    button ? button.addEventListener('click', start, { once: true }) : start();
  });
}

function hasWebGL() {
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
}

const materialsOf = o => (Array.isArray(o.material) ? o.material : [o.material]);

class Viewer {
  constructor(el) {
    this.el = el;
    this.name = el.dataset.name || 'Ship';
    el.classList.add('sv-loading');
    el.setAttribute('aria-busy', 'true');
    this.page = el.classList.contains('sv-page');
    el.querySelector('.sv-load')?.remove();
    // The loading bar, filled by bytes received.
    this.status = document.createElement('div');
    this.status.className = 'sv-progress';
    this.status.setAttribute('role', 'progressbar');
    this.status.setAttribute('aria-label', 'Loading Hangar');
    this.status.setAttribute('aria-valuemin', '0');
    this.status.setAttribute('aria-valuemax', '100');
    this.status.innerHTML = '<span class="sv-progress-label">Loading Hangar</span><span class="sv-progress-track"><span class="sv-progress-fill"></span></span><span class="sv-progress-value">0%</span>';
    el.append(this.status);
    this.shown = 0;

    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.setClearColor(NAVY, 1);
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.localClippingEnabled = true;
    r.domElement.className = 'sv-canvas';
    r.domElement.setAttribute('aria-label', `${this.name}, 3D model. Drag to turn, scroll or pinch to zoom.`);
    r.domElement.setAttribute('role', 'img');

    this.scene = new THREE.Scene();
    this.scene.environment = this.studio();
    this.camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 1000);
    this.clock = new THREE.Clock(false);
    // During the reveal, the hull's colour shows on the tail side of this.
    this.hullPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);
    this.lineA = this.solidA = 0;
    const url = (phone() && el.dataset.light) || el.dataset.model;
    this.load(url);
  }

  // Reflections: a soft grey-navy room with a white panel overhead and a front fill; the mint and purple side
  // panels are faint, so they only catch the edges of metal.
  studio() {
    const room = new THREE.Scene();
    room.add(new THREE.Mesh(new THREE.BoxGeometry(20, 20, 20), new THREE.MeshBasicMaterial({ color: 0x2c2f45, side: THREE.BackSide })));
    const panel = (color, strength, w, h, pos) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength), side: THREE.DoubleSide }));
      m.position.set(...pos); m.lookAt(0, 0, 0); room.add(m);
    };
    panel(0xffffff, 3.0, 12, 7, [0, 9, 2]);
    panel(0xffffff, 1.2, 14, 4, [0, 1, 9]);
    panel(0x51FFC9, 0.15, 4, 8, [-9, 2, -3]);
    panel(0xBC77FF, 0.15, 4, 8, [9, 2, -3]);
    panel(0x9fb4ff, 0.6, 14, 14, [0, -9, 0]);   // a dim floor bounce, for the underside
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const env = pmrem.fromScene(room, 0.04).texture;
    pmrem.dispose();
    return env;
  }

  // Shows how far the download is, 0..1; never goes backwards.
  progress(f) {
    f = Math.max(this.shown, Math.min(1, f));
    if (f === this.shown && f > 0) return;
    this.shown = f;
    const pct = Math.floor(f * 100);
    this.status.style.setProperty('--sv-progress', f);
    this.status.querySelector('.sv-progress-value').textContent = pct + '%';
    this.status.setAttribute('aria-valuenow', String(pct));
  }

  // Downloads the model with a byte count for the bar, then hands it to GLTFLoader. A .gltf is fetched first,
  // then its buffers and images all at once; once every response has started the total is known (buffer sizes
  // from the .gltf, images from Content-Length), and the loader is given the downloaded copies. A .glb's size
  // comes from Content-Length, or data-light-bytes if the server compresses it.
  async load(url) {
    const blobs = [];
    try {
      const abs = u => new URL(u, location.href).href;
      const base = url.slice(0, url.lastIndexOf('/') + 1);
      let loaded = 0, total = 0;
      const start = (res, expected) => {
        if (!res.ok) throw new Error(`${res.url}: ${res.status}`);
        total += expected || +res.headers.get('content-length') || 0;
        return res;
      };
      const body = async res => {
        const reader = res.body.getReader(), parts = [];
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          parts.push(value);
          loaded += value.length;
          if (total) this.progress(loaded / total);
        }
        return new Blob(parts);
      };
      let gltf;
      if (url.endsWith('.glb')) {
        const res = start(await fetch(url), +this.el.dataset.lightBytes);
        gltf = await new GLTFLoader().parseAsync(await (await body(res)).arrayBuffer(), base);
      } else {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`${url}: ${res.status}`);
        const text = await res.text(), json = JSON.parse(text);
        const files = [...(json.buffers || []).map(b => [b.uri, b.byteLength]), ...(json.images || []).map(i => [i.uri, 0])]
          .filter(([u]) => u && !u.startsWith('data:'))
          .map(([u, n]) => [abs(base + u), n]);
        const responses = await Promise.all(files.map(async ([u, n]) => start(await fetch(u), n)));
        const urls = new Map();
        await Promise.all(responses.map(async (r, i) => {
          const blob = URL.createObjectURL(await body(r));
          blobs.push(blob);
          urls.set(files[i][0], blob);
        }));
        const manager = new THREE.LoadingManager();
        manager.setURLModifier(u => urls.get(abs(u)) || u);
        gltf = await new GLTFLoader(manager).parseAsync(text, base);
      }
      this.progress(1);
      blobs.forEach(b => URL.revokeObjectURL(b));
      this.ready(gltf);
    } catch (err) {
      console.error(err);
      blobs.forEach(b => URL.revokeObjectURL(b));
      this.el.classList.remove('sv-loading');
      this.el.classList.add('sv-failed');
      this.status.querySelector('.sv-progress-label').textContent = 'Could not load the hangar';
    }
  }

  ready(gltf) {
    const ship = gltf.scene;
    // Stand the ship on the floor, centred, nose towards +Z (the exporter's "front").
    const box = new THREE.Box3().setFromObject(ship), size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
    ship.position.set(-centre.x, -box.min.y, -centre.z);
    this.scene.add(ship);
    ship.updateMatrixWorld(true);
    this.size = size;
    this.radius = size.length() / 2;
    this.span = [-size.z / 2, size.z / 2];
    // Near and far planes fitted to the ship, for depth precision in the line drawing.
    this.camera.near = this.radius * 0.05;
    this.camera.far = this.radius * 20;
    this.camera.updateProjectionMatrix();

    // The game's lights come in as real lights; tone them down so they read as glow, not as floodlights.
    ship.traverse(o => { if (o.isLight) o.intensity *= 0.35; });

    // Lighting: a soft key from the front above, a fill, and a faint mint and purple edge from behind.
    this.scene.add(new THREE.HemisphereLight(0xe6ebff, 0x1a1c30, 1.0));
    const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(4, 9, 7);
    const fill = new THREE.DirectionalLight(0xdfe4ff, 0.6); fill.position.set(-6, 3, 5);
    const mint = new THREE.DirectionalLight(MINT, 0.2); mint.position.set(-8, 3, -6);
    const purple = new THREE.DirectionalLight(PURPLE, 0.2); purple.position.set(8, 3, -6);
    // A soft blue bounce from below, so the underside reads when the view dips under the floor.
    const under = new THREE.DirectionalLight(0xb8c8ff, 0.9); under.position.set(2, -8, 3);
    this.scene.add(key, fill, mint, purple, under);

    // The floor and the shadow are drawn first, on their own (layer 2), and the ship over them, so the ship can
    // be seen from below with the grid around it instead of across it.
    const floor = this.floor(), shadow = this.shadow(size);
    floor.layers.set(2); shadow.layers.set(2);
    this.scene.add(floor, shadow);
    this.scene.fog = new THREE.Fog(NAVY, this.radius * 3, this.radius * 9);

    // Two layers: the functional blocks (thrusters, gyroscopes, batteries, cockpits) and the hull: armor (the
    // exporter names its meshes "armor:<material>", its materials "Armor_...") plus every decorative block.
    // Each block is a node under the model's root, named after its type (subparts too: "Gyroscope50_..._S2").
    const json = gltf.parser.json;
    const meshName = o => {
      for (let p = o; p; p = p.parent) {
        const a = gltf.parser.associations.get(p);
        if (a && a.meshes !== undefined) return json.meshes[a.meshes]?.name || '';
      }
      return '';
    };
    const root = ship.children.length === 1 ? ship.children[0] : ship;
    this.blockOf = o => { while (o.parent && o.parent !== root) o = o.parent; return o; };
    this.meshes = [];
    this.armorMeshes = new Set();
    this.hullMeshes = new Set();
    this.hullMaterials = new Set();
    const copies = new Map();   // a material shared with functional blocks gets its own copy on the hull
    const blockMaterials = new Set();
    ship.traverse(o => { if (o.isMesh) this.meshes.push(o); });
    for (const o of this.meshes) {
      const mats = materialsOf(o);
      if (meshName(o).startsWith('armor:') || mats.every(m => (m.name || '').startsWith('Armor_'))) this.armorMeshes.add(o);
      if (this.armorMeshes.has(o) || !FUNCTIONAL.test(this.blockOf(o).name || '')) this.hullMeshes.add(o);
      else mats.forEach(m => blockMaterials.add(m));
    }
    for (const o of this.hullMeshes) {
      const swap = m => {
        if (!blockMaterials.has(m)) return m;
        if (!copies.has(m)) copies.set(m, m.clone());
        return copies.get(m);
      };
      o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
      materialsOf(o).forEach(m => this.hullMaterials.add(m));
    }
    this.assembly = this.assemblyPlan(size);
    this.sketch = this.sketchOrder(new THREE.Vector3(0, size.y * 0.5, this.span[0]));
    this.edgePass();

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    Object.assign(this.controls, {
      enableDamping: true, dampingFactor: 0.08, enablePan: false, rotateSpeed: 0.7,
      minDistance: this.radius * 1.3, maxDistance: this.radius * 4.5, maxPolarAngle: Math.PI * 0.82,
      autoRotate: !calm(), autoRotateSpeed: ORBIT,
    });
    this.controls.target.set(0, size.y * 0.45, 0);
    // Orbit: zooming leaves it turning; turning the ship by hand stops it. Left alone for a while, it speeds
    // back up into the slow orbit and the zoom and tilt drift back to the starting view.
    this.spin = 1;
    this.lastTouch = -Infinity;
    this.pointers = new Set();
    const canvas = this.renderer.domElement, touched = () => { this.lastTouch = performance.now() / 1000; };
    canvas.addEventListener('pointerdown', e => { this.pointers.add(e.pointerId); touched(); });
    const up = e => { this.pointers.delete(e.pointerId); touched(); };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointermove', e => {
      if (!this.pointers.has(e.pointerId) || !this.controls.enabled) return;
      touched();
      if (this.pointers.size === 1) this.spin = 0;   // one pointer turns the ship; two pinch to zoom
    });
    canvas.addEventListener('wheel', touched, { passive: true });
    this.home();

    new ResizeObserver(() => this.resize()).observe(this.el);
    new IntersectionObserver(([e]) => { this.visible = e.isIntersecting; }).observe(this.el);
    this.visible = true;

    this.el.prepend(this.renderer.domElement);
    this.resize();
    const show = () => {
      this.status.classList.add('sv-progress-done');
      setTimeout(() => this.status.remove(), 600);
      this.el.append(this.toolbar());
      this.el.classList.remove('sv-loading');
      this.el.classList.add('sv-ready');
      this.el.removeAttribute('aria-busy');
      if (coarse() && !this.page) {
        this.controls.enabled = false;
        const hint = document.createElement('button');
        hint.type = 'button'; hint.className = 'sv-tap'; hint.textContent = 'Tap to explore';
        hint.addEventListener('click', () => this.expand(true));
        this.el.append(hint);
      }
      if (LINES) this.el.querySelector('.sv-tool-lines').click();
      this.time = 0;
      this.clock.start();
      this.renderer.setAnimationLoop(() => this.frame());
    };
    // Compile every shader before the canvas shows, for both the finished ship and the reveal, and run the
    // assembly and line passes once: nothing compiles mid-reveal, and the reveal's clock starts with the first
    // frame on screen, so none of it plays behind the button.
    this.scene.traverse(o => { if (o.isLight) o.layers.enable(1); });   // fading blocks are lit too
    const compile = () => this.renderer.compileAsync ? this.renderer.compileAsync(this.scene, this.camera).catch(() => {}) : Promise.resolve();
    const start = calm() || FREEZE >= 1 ? null : 0;
    this.setReveal(null);
    compile()
      .then(() => { this.setReveal(start, true); this.drawAssembly(); this.drawEdges(); this.setReveal(start); show(); });
  }

  // The functional blocks' assembly: cockpit, then batteries, gyroscopes and thrusters (KINDS). Each block fades
  // in and slides in from a little outside the ship (out from the middle and up), eases to a stop just short of
  // its place, then is pulled the last bit in quickly, like a magnet. Within a kind, tail first with some
  // randomness; a subpart (propeller, gyroscope ring) moves with the block it sits in.
  // A block fades as one piece, windows and insides and all: while fading it is drawn on its own, solid, off
  // screen (layer 1), and laid over the frame at its opacity (drawAssembly). Placed blocks are in that drawing
  // as invisible depth masks, so they still hide what is behind them.
  assemblyPlan(size) {
    const centre = new THREE.Vector3(0, size.y * 0.45, 0);
    const nodes = new Map();
    for (const o of this.meshes) {
      if (this.hullMeshes.has(o)) continue;
      const b = this.blockOf(o);
      if (!nodes.has(b)) nodes.set(b, []);
      nodes.get(b).push(o);
    }
    const boxes = new Map([...nodes.keys()].map(b => [b, new THREE.Box3().setFromObject(b)]));
    const subpart = b => /_ServerComposition_/.test(b.name || '');
    const mains = [...nodes.keys()].filter(b => !subpart(b));
    const random = v => { const x = Math.sin(v.x * 12.9898 + v.y * 78.233 + v.z * 37.719) * 43758.5453; return x - Math.floor(x); };
    const plans = new Map(), list = [];
    const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false });
    for (const [b, meshes] of nodes) {
      let lead = b;
      if (subpart(b)) {
        const c = boxes.get(b).getCenter(new THREE.Vector3());
        lead = mains.find(m => boxes.get(m).containsPoint(c)) || b;
      }
      if (!plans.has(lead)) {
        const c = boxes.get(lead).getCenter(new THREE.Vector3());
        const along = THREE.MathUtils.clamp((c.z - this.span[0]) / (this.span[1] - this.span[0]), 0, 1);
        const dir = c.clone().sub(centre).setY(0).normalize().setY(0.6).normalize();
        const kind = Math.max(0, KINDS.findIndex(r => r.test(lead.name || '')));
        plans.set(lead, { start: ASSEMBLE[0] + ASSEMBLE[1] * kind + ASSEMBLE[2] * along + ASSEMBLE[3] * random(c), dir });
      }
      const { start, dir } = plans.get(lead);
      // The slide, in the block's parent's space.
      const toParent = b.parent.matrixWorld.clone().invert(), at = b.getWorldPosition(new THREE.Vector3());
      const offset = at.clone().addScaledVector(dir, this.radius * 0.1).applyMatrix4(toParent).sub(at.clone().applyMatrix4(toParent));
      const block = { node: b, base: b.position.clone(), offset, start, meshes, masks: [], fade: 0, p: -1 };
      // See-through and cut-out parts (cockpit glass is cut out with an alpha test, decals too) get no mask: a
      // mask would hide everything behind the whole pane, and the solid surfaces behind a decal have their own.
      const seeThrough = o => materialsOf(o).every(m => m.transparent || m.opacity < 1 || m.transmission > 0 || m.alphaTest > 0);
      for (const o of meshes) {
        o.onBeforeRender = (r, s, c, g, m) => { if (m === this.opacityMaterial) { m.uniforms.uOpacity.value = block.fade; m.uniformsNeedUpdate = true; } };
        if (seeThrough(o)) continue;
        const mask = new THREE.Mesh(o.geometry, depthOnly);
        mask.layers.set(1);
        o.add(mask);
        block.masks.push(mask);
        // The opacity image (drawAssembly): this block's opacity, or 0 where a placed block is in front.
        mask.onBeforeRender = (r, s, c, g, m) => { if (m === this.opacityMaterial) { m.uniforms.uOpacity.value = 0; m.uniformsNeedUpdate = true; } };
      }
      list.push(block);
    }
    return list;
  }

  // The order the hull's lines draw in during the reveal: like a pen, each line grows along its length, starting
  // only when a line meeting its end has got there, from a point at the back. The lines are the hull's edges where
  // the surface turns by more than 6 degrees or ends, joined across blocks wherever their corners meet; each
  // corner gets its distance from the start along them. Points on curved or flat surfaces away from any line take
  // the distance of the nearest line over the surface, and a part touching nothing starts when the front reaches
  // it in the air (a little slower). Returns, per hull mesh, a 0 to 1 value per vertex.
  sketchOrder(start) {
    const nodeOf = new Map(), px = [], py = [], pz = [], meshNodes = new Map(), tri = [];
    const v = new THREE.Vector3();
    for (const o of this.hullMeshes) {
      const p = o.geometry.attributes.position, nodes = new Int32Array(p.count);
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
        // Welded to the millimetre: corners of neighbouring blocks become one point.
        const key = ((Math.round(v.x * 1000) + 32768) * 65536 + (Math.round(v.y * 1000) + 32768)) * 65536 + (Math.round(v.z * 1000) + 32768);
        let n = nodeOf.get(key);
        if (n === undefined) { n = px.length; nodeOf.set(key, n); px.push(v.x); py.push(v.y); pz.push(v.z); }
        nodes[i] = n;
      }
      meshNodes.set(o, nodes);
      const index = o.geometry.index, count = index ? index.count : p.count;
      for (let i = 0; i + 2 < count; i += 3) {
        const a = nodes[index ? index.getX(i) : i], b = nodes[index ? index.getX(i + 1) : i + 1], c = nodes[index ? index.getX(i + 2) : i + 2];
        if (a !== b && b !== c && a !== c) tri.push(a, b, c);
      }
    }
    const N = px.length, len = (a, b) => Math.hypot(px[a] - px[b], py[a] - py[b], pz[a] - pz[b]);

    // Edges, with the first face's direction; an edge is a line if it ends the surface or the next face turns.
    const edgeOf = new Map(), ea = [], eb = [], line = [], fnx = [], fny = [], fnz = [];
    const crease = Math.cos(6 * Math.PI / 180);
    for (let t = 0; t < tri.length; t += 3) {
      const a = tri[t], b = tri[t + 1], c = tri[t + 2];
      const ux = px[b] - px[a], uy = py[b] - py[a], uz = pz[b] - pz[a], wx = px[c] - px[a], wy = py[c] - py[a], wz = pz[c] - pz[a];
      let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      const l = Math.hypot(nx, ny, nz);
      if (l < 1e-12) continue;
      nx /= l; ny /= l; nz /= l;
      for (const [s, e] of [[a, b], [b, c], [c, a]]) {
        const key = s < e ? s * N + e : e * N + s;
        const k = edgeOf.get(key);
        if (k === undefined) {
          edgeOf.set(key, ea.length);
          ea.push(s); eb.push(e); line.push(1); fnx.push(nx); fny.push(ny); fnz.push(nz);
        } else if (line[k] === 1) line[k] = Math.abs(fnx[k] * nx + fny[k] * ny + fnz[k] * nz) < crease ? 2 : 0;
        else if (line[k] === 0 && Math.abs(fnx[k] * nx + fny[k] * ny + fnz[k] * nz) < crease) line[k] = 2;
      }
    }
    // line: 1 = one face only (the surface ends), 2 = a turn, 0 = flat or smooth.
    const adjacency = only => {
      const deg = new Int32Array(N + 1);
      for (let k = 0; k < ea.length; k++) if (!only || line[k]) { deg[ea[k] + 1]++; deg[eb[k] + 1]++; }
      for (let i = 0; i < N; i++) deg[i + 1] += deg[i];
      const to = new Int32Array(deg[N]), w = new Float32Array(deg[N]), fill = deg.slice(0, N);
      for (let k = 0; k < ea.length; k++) if (!only || line[k]) {
        const d = len(ea[k], eb[k]);
        to[fill[ea[k]]] = eb[k]; w[fill[ea[k]]++] = d;
        to[fill[eb[k]]] = ea[k]; w[fill[eb[k]]++] = d;
      }
      return { start: deg, to, w };
    };
    const dist = new Float64Array(N).fill(Infinity);
    const run = (g, seeds, fixed) => {
      // Dijkstra with a binary heap of (distance, node), stale entries skipped.
      const hd = [], hn = [];
      const push = (d, n) => {
        let i = hd.length; hd.push(d); hn.push(n);
        while (i > 0) { const p = (i - 1) >> 1; if (hd[p] <= d) break; hd[i] = hd[p]; hn[i] = hn[p]; i = p; }
        hd[i] = d; hn[i] = n;
      };
      const pop = () => {
        const d = hd[0], n = hn[0], ld = hd.pop(), ln = hn.pop();
        if (hd.length) {
          let i = 0;
          for (;;) {
            let c = 2 * i + 1;
            if (c >= hd.length) break;
            if (c + 1 < hd.length && hd[c + 1] < hd[c]) c++;
            if (hd[c] >= ld) break;
            hd[i] = hd[c]; hn[i] = hn[c]; i = c;
          }
          hd[i] = ld; hn[i] = ln;
        }
        return [d, n];
      };
      for (const n of seeds) push(dist[n], n);
      while (hd.length) {
        const [d, n] = pop();
        if (d > dist[n]) continue;
        for (let j = g.start[n]; j < g.start[n + 1]; j++) {
          const m = g.to[j], nd = d + g.w[j];
          if (nd < dist[m] && !(fixed && fixed[m])) { dist[m] = nd; push(nd, m); }
        }
      }
    };
    const air = n => 1.4 * Math.hypot(px[n] - start.x, py[n] - start.y, pz[n] - start.z);
    // Along the lines: each separate piece starts at its point nearest the start.
    const lines = adjacency(true), onLine = new Uint8Array(N), parent = new Int32Array(N).map((_, i) => i);
    const find = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
    for (let k = 0; k < ea.length; k++) if (line[k]) { onLine[ea[k]] = onLine[eb[k]] = 1; parent[find(ea[k])] = find(eb[k]); }
    const nearest = new Map();
    for (let n = 0; n < N; n++) if (onLine[n]) {
      const r = find(n), best = nearest.get(r);
      if (best === undefined || air(n) < air(best)) nearest.set(r, n);
    }
    const seeds = [...nearest.values()];
    let first = seeds[0];
    for (const n of seeds) if (air(n) < air(first)) first = n;
    for (const n of seeds) dist[n] = n === first ? 0 : air(n);
    run(lines, seeds);
    // Then over the surfaces, from the lines.
    const lit = [];
    for (let n = 0; n < N; n++) if (onLine[n] && isFinite(dist[n])) lit.push(n);
    run(adjacency(false), lit, onLine);
    let max = 0;
    for (let n = 0; n < N; n++) { if (!isFinite(dist[n])) dist[n] = air(n); if (dist[n] > max) max = dist[n]; }
    const out = new Map();
    for (const [o, nodes] of meshNodes) out.set(o, Float32Array.from(nodes, n => dist[n] / (max || 1)));
    return out;
  }

  // The line drawing, found the way the blueprints find theirs: the ship is drawn off screen as flat region ids
  // (all armor one region, so paint and block seams draw nothing; every other block its own region, split by its
  // parts' colours), as depth and as surface direction, and a line goes wherever neighbouring pixels differ: the
  // outline (heavier), a change of region or a step in depth of 4 cm or more, or a crease where the surface turns
  // by more than 6 degrees (fine). Flat seams between blocks have the same direction on both sides, so they draw
  // nothing; shallow slopes meeting do. Lines are mint at the tail to purple at the nose.
  // The functional blocks and the hull are two separate drawings, so the blocks' lines show through the hull's:
  // the line drawing is see-through, though a surface's own far side stays hidden.
  // During the reveal the hull's lines draw in like a pen (sketchOrder): each surface point carries when the
  // lines reach it, so a line grows along its length as the stage passes.
  edgePass() {
    const blockOf = this.blockOf;
    // Stickers, lettering and buttons are printed on surfaces, not shape: left out, so the surface under them shows.
    const printed = m => /^Atlas(Font|Button|Decal_Stickers)/.test(m.name || '');
    // Cut-out materials (glass frames, trims) keep their holes.
    const cut = m => m.alphaTest > 0 && !!m.map;

    // A block's parts of about the same colour are one region (base colour times the texture's average).
    const probe = document.createElement('canvas');
    probe.width = probe.height = 16;
    const pg = probe.getContext('2d', { willReadFrequently: true });
    const average = new Map(), groups = [], groupOf = new Map();
    const averageColour = image => {
      if (!image) return [1, 1, 1];
      if (!average.has(image)) {
        let rgb = [1, 1, 1];
        try {
          pg.clearRect(0, 0, 16, 16);
          pg.drawImage(image, 0, 0, 16, 16);
          const d = pg.getImageData(0, 0, 16, 16).data, s = [0, 0, 0];
          let n = 0;
          for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 127) { s[0] += d[i]; s[1] += d[i + 1]; s[2] += d[i + 2]; n++; }
          if (n) rgb = s.map(v => v / n / 255);
        } catch { /* unreadable: white */ }
        average.set(image, rgb);
      }
      return average.get(image);
    };
    const colourGroup = m => {
      if (!groupOf.has(m)) {
        const base = m.color ? m.color.getRGB({}, THREE.SRGBColorSpace) : { r: 1, g: 1, b: 1 };
        const t = averageColour(m.map?.image);
        const c = [base.r * t[0], base.g * t[1], base.b * t[2]];
        let id = groups.findIndex(g => Math.hypot(g[0] - c[0], g[1] - c[1], g[2] - c[2]) < 0.09);
        if (id < 0) { id = groups.length; groups.push(c); }
        groupOf.set(m, id);
      }
      return groupOf.get(m);
    };

    const span = { value: new THREE.Vector2(this.span[0], this.span[1]) };
    // aDraw: when the hull's lines reach this point (sketchOrder); the functional blocks have none (0).
    // vZ: distance in front of the camera, for the depth image (exact per pixel, unlike some phones' depth buffers).
    const vertexShader = `uniform vec2 uSpan; attribute float aDraw; varying vec3 vN; varying float vT, vDraw, vZ; varying vec2 vUv;
      void main() { vec4 w = modelMatrix * vec4(position, 1.), e = viewMatrix * w; vT = (w.z - uSpan.x) / (uSpan.y - uSpan.x); vDraw = aDraw;
        vZ = -e.z; vN = normalize(normalMatrix * normal); vUv = uv; gl_Position = projectionMatrix * e; }`;
    const head = `varying vec3 vN; varying float vT, vDraw, vZ; varying vec2 vUv;
      #ifdef CUT
      uniform sampler2D uMap; uniform float uCut;
      #endif
      `;
    const clip = '\n#ifdef CUT\n if (texture2D(uMap, vUv).a < uCut) discard;\n#endif\n';
    // Faces of different blocks lying in one plane would fight pixel by pixel, which draws as noise; a fixed tiny
    // depth offset per region makes the same one win everywhere.
    const material = (m, offset, fragment, uniforms) => new THREE.ShaderMaterial({
      vertexShader, fragmentShader: head + fragment.replace('CLIP;', clip), side: THREE.DoubleSide,
      defines: cut(m) ? { CUT: '' } : {},
      polygonOffset: offset > 0, polygonOffsetFactor: 0, polygonOffsetUnits: -offset,
      uniforms: { uSpan: span, uMap: { value: cut(m) ? m.map : null }, uCut: { value: m.alphaTest || 0 }, ...uniforms },
    });
    const regionIds = new Map(), cache = new Map();
    const cached = (key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };
    const regionOf = (m, o) => {
      const region = this.armorMeshes.has(o) ? 'armor' : `${blockOf(o).id}:${colourGroup(m)}`;
      if (!regionIds.has(region)) regionIds.set(region, regionIds.size);
      return regionIds.get(region);
    };
    const offsetOf = (m, o) => this.armorMeshes.has(o) ? 0 : regionOf(m, o) % 8;
    // Region id in rgb; alpha 0.5 to 1 is the "drawn by" value (0 to 1), so any drawn pixel has alpha over 0.25.
    const idMaterial = (m, o) => {
      const id = regionOf(m, o);
      return cached(`id|${id}|${cut(m) ? m.uuid : ''}`, () => material(m, offsetOf(m, o),
        `uniform vec3 uId; void main() { CLIP; gl_FragColor = vec4(uId, .5 + .5 * clamp(vDraw, 0., 1.)); }`,
        { uId: { value: new THREE.Vector3((id % 255 + 1) / 255, (Math.floor(id / 255) % 256) / 255, Math.floor(id / 65280) / 255) } }));
    };
    const normalMaterial = (m, o) => {
      const offset = offsetOf(m, o);
      return cached(`n|${offset}|${cut(m) ? m.uuid : ''}`, () => material(m, offset,
        'void main() { CLIP; vec3 n = normalize(vN) * (gl_FrontFacing ? 1. : -1.); gl_FragColor = vec4(n * .5 + .5, clamp(vT, 0., 1.)); }'));
    };
    // Depth: the distance from the camera, from near (0) to far (1), packed into all four 8-bit channels (32 bits).
    // Hardware depth buffers are too coarse on some phones (Android and iPhone GPUs) and the step test drew stripes.
    const near = { value: 0.1 }, far = { value: 1000 };
    this.depthRange = { near, far };
    const depthMaterial = (m, o) => {
      const offset = offsetOf(m, o);
      return cached(`d|${offset}|${cut(m) ? m.uuid : ''}`, () => material(m, offset,
        `#include <packing>
        uniform float uNear, uFar;
        void main() { CLIP; gl_FragColor = packDepthToRGBA(clamp((vZ - uNear) / (uFar - uNear), 0., .9999)); }`,
        { uNear: near, uFar: far }));
    };
    const hidden = new THREE.MeshBasicMaterial({ visible: false });

    this.blockScene = new THREE.Scene();
    this.hullScene = new THREE.Scene();
    for (const o of this.meshes) {
      const mats = materialsOf(o);
      if (mats.every(printed)) continue;
      if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
      const pick = fn => { const list = mats.map(m => printed(m) ? hidden : fn(m, o)); return Array.isArray(o.material) ? list : list[0]; };
      // Hull meshes get their own geometry (sharing the original's data) to carry when their lines draw in: one
      // geometry can be used by several blocks, each at its own place in the order.
      let g = o.geometry;
      if (this.sketch.has(o)) {
        g = new THREE.BufferGeometry();
        g.index = o.geometry.index;
        for (const [k, a] of Object.entries(o.geometry.attributes)) g.setAttribute(k, a);
        g.groups = o.geometry.groups;
        g.boundingSphere = o.geometry.boundingSphere;
        g.setAttribute('aDraw', new THREE.BufferAttribute(this.sketch.get(o), 1));
      }
      const e = new THREE.Mesh(g);
      e.matrixAutoUpdate = false;
      e.matrix.copy(o.matrixWorld);
      e.userData.id = pick(idMaterial);
      e.userData.normal = pick(normalMaterial);
      e.userData.depth = pick(depthMaterial);
      (this.hullMeshes.has(o) ? this.hullScene : this.blockScene).add(e);
    }

    // Finds the lines in the off-screen images (into a buffer), then draws them over the frame without the specks.
    const srgb = c => new THREE.Vector3(...Object.values(c.getRGB({}, THREE.SRGBColorSpace)));
    const quad = (fragmentShader, uniforms, blend) => {
      const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
        transparent: blend, blending: blend ? THREE.NormalBlending : THREE.NoBlending, depthTest: false, depthWrite: false, uniforms, fragmentShader,
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      }));
      q.frustumCulled = false;
      const s = new THREE.Scene();
      s.add(q);
      return s;
    };
    this.edgeUniforms = {
      tIdF: { value: null }, tNF: { value: null }, tDF: { value: null }, tIdA: { value: null }, tNA: { value: null }, tDA: { value: null },
      uTexel: { value: new THREE.Vector2() }, uNear: this.depthRange.near, uFar: this.depthRange.far, uScale: { value: 1 },
      uSolidF: { value: 0 }, uSolidA: { value: 0 }, uDrawF: { value: 0 }, uDrawA: { value: 0 }, uTail: { value: srgb(MINT) }, uNose: { value: srgb(PURPLE) },
    };
    this.edgeScene = quad(`uniform sampler2D tIdF, tNF, tDF, tIdA, tNA, tDA; uniform vec2 uTexel;
      uniform float uNear, uFar, uScale, uSolidF, uSolidA, uDrawF, uDrawA; uniform vec3 uTail, uNose; varying vec2 vUv;
      #include <packing>
      float zOf(sampler2D t, vec2 p) { return uNear + (uFar - uNear) * unpackRGBAToDepth(texture2D(t, p)); }
      bool on(sampler2D tI, vec2 p) { return texture2D(tI, p).a > .25; }
      // Between pixels a and a + o: 0 nothing, 1 crease, 2 region change or depth step, 3 outline.
      float kind(sampler2D tI, sampler2D tN, sampler2D tD, vec2 a, vec2 o) {
        vec2 b = a + o;
        vec4 ia = texture2D(tI, a), ib = texture2D(tI, b);
        bool oa = ia.a > .25, ob = ib.a > .25;
        if (!oa && !ob) return 0.;
        if (oa != ob) return 3.;
        if (any(greaterThan(abs(ia.rgb - ib.rgb), vec3(.5 / 255.)))) return 2.;
        // A step in depth. 1 / distance changes evenly across a flat face on screen, however steeply it is seen, so
        // a jump only counts if it is out of line with the slope on both sides of it (then times distance squared
        // is the step in metres).
        float za = zOf(tD, a), wa = 1. / za, wb = 1. / zOf(tD, b), e = abs(wb - wa);
        if (on(tI, a - o)) e = min(e, abs(wb - 2. * wa + 1. / zOf(tD, a - o)));
        if (on(tI, b + o)) e = min(e, abs(wa - 2. * wb + 1. / zOf(tD, b + o)));
        if (e * za * za > .04) return 2.;
        vec3 na = texture2D(tN, a).xyz * 2. - 1., nb = texture2D(tN, b).xyz * 2. - 1.;
        if (dot(normalize(na), normalize(nb)) < ${Math.cos(6 * Math.PI / 180).toFixed(6)}) return 1.;
        return 0.;
      }
      // As on the blueprints: creases 1 px (one side of the edge), steps 2 px (both sides), the outline 3 px (one
      // more outside). s: the pixel of the surface the line belongs to.
      float edge(sampler2D tI, sampler2D tN, sampler2D tD, vec2 x, vec2 y, out vec2 s) {
        float k = max(kind(tI, tN, tD, vUv, x), kind(tI, tN, tD, vUv, y));
        float back = max(kind(tI, tN, tD, vUv, -x), kind(tI, tN, tD, vUv, -y));
        if (back >= 2.) k = max(k, back);
        bool here = on(tI, vUv);
        if (k < 3. && !here && (on(tI, vUv + 2. * x) || on(tI, vUv - 2. * x) || on(tI, vUv + 2. * y) || on(tI, vUv - 2. * y)
            || on(tI, vUv + x + y) || on(tI, vUv - x - y) || on(tI, vUv + x - y) || on(tI, vUv - x + y))) k = 3.;
        s = vUv;
        if (k > 0. && !here) {
          vec2 c[8]; c[0] = x; c[1] = -x; c[2] = y; c[3] = -y; c[4] = 2. * x; c[5] = -2. * x; c[6] = 2. * y; c[7] = -2. * y;
          for (int i = 0; i < 8; i++) if (on(tI, vUv + c[i])) { s = vUv + c[i]; break; }
        }
        return k;
      }
      // A line's colour (mint at the tail to purple at the nose), its weight, and how far it has sketched in:
      // it shows once the stage passes its point's "drawn by" value, white-hot at the pen's tip.
      vec4 ink(float k, float t, float drawnBy, float draw) {
        float r = (drawnBy - .5) * 2., d = draw - r;
        float flash = 1. - smoothstep(0., .03, d);
        vec3 c = mix(mix(uTail, uNose, t), vec3(1.), .55 * flash);
        return vec4(c, (k == 3. ? 1. : k == 2. ? .85 : .6) * step(0., d));
      }
      void main() {
        vec2 x = vec2(uTexel.x, 0.) * uScale, y = vec2(0., uTexel.y) * uScale, s;
        vec4 c = vec4(0.);
        // Hull lines on top, except behind a block standing in front of the hull; only where not yet coloured.
        float k = edge(tIdA, tNA, tDA, x, y, s), t = texture2D(tNA, s).a;
        if (k > 0. && t > uSolidA && !(on(tIdF, vUv) && zOf(tDF, vUv) < zOf(tDA, s) - .02))
          c = ink(k, t, texture2D(tIdA, s).a, uDrawA);
        if (c.a == 0.) {
          k = edge(tIdF, tNF, tDF, x, y, s); t = texture2D(tNF, s).a;
          if (k > 0. && t > uSolidF) c = ink(k, t, texture2D(tIdF, s).a, uDrawF);
        }
        gl_FragColor = c;
      }`, this.edgeUniforms, false);
    // Clean-up: a line pixel with fewer than four others near it is a speck (a sliver between blocks), not a line.
    this.inkUniforms = { tInk: { value: null }, uTexel: this.edgeUniforms.uTexel, uScale: this.edgeUniforms.uScale };
    this.inkScene = quad(`uniform sampler2D tInk; uniform vec2 uTexel; uniform float uScale; varying vec2 vUv;
      void main() {
        vec4 c = texture2D(tInk, vUv);
        if (c.a == 0.) discard;
        float n = 0.;
        for (int i = -2; i <= 2; i++) for (int j = -2; j <= 2; j++)
          if (texture2D(tInk, vUv + vec2(float(i), float(j)) * uTexel * uScale).a > 0.) n += 1.;
        if (n < 5.) discard;
        gl_FragColor = c;
      }`, this.inkUniforms, true);
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    // The assembly overlay (drawAssembly): the off-screen drawing of the fading blocks, at each block's opacity,
    // tone-mapped like the frame. The drawing starts fully transparent, so glass with nothing behind it in the
    // drawing keeps its own transparency (its alpha), and the real scene shows through it.
    this.opacityMaterial = new THREE.ShaderMaterial({
      uniforms: { uOpacity: { value: 1 } }, side: THREE.DoubleSide,
      vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: 'uniform float uOpacity; void main() { gl_FragColor = vec4(uOpacity, 0., 0., 1.); }',
    });
    this.assemblyUniforms = { tColour: { value: null }, tAlpha: { value: null } };
    this.assemblyScene = quad(`uniform sampler2D tColour, tAlpha; varying vec2 vUv;
      void main() {
        vec4 c = texture2D(tColour, vUv);
        float a = texture2D(tAlpha, vUv).r * c.a;
        if (a <= 0.) discard;
        gl_FragColor = vec4(c.rgb / max(c.a, 1e-4), a);   // glass over nothing is stored pre-multiplied: undo that
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`, this.assemblyUniforms, true);
  }

  // Off-screen images at the canvas's own resolution (remade when it changes size).
  edgeTargets() {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    if (this.targets && this.targets.ink.width === size.x && this.targets.ink.height === size.y) return;
    if (this.targets) for (const t of Object.values(this.targets)) t.dispose();
    const opts = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false };
    const target = () => new THREE.WebGLRenderTarget(size.x, size.y, opts);
    this.targets = { idF: target(), nF: target(), dF: target(), idA: target(), nA: target(), dA: target(), ink: target(),
      blockColour: new THREE.WebGLRenderTarget(size.x, size.y, { ...opts, type: THREE.HalfFloatType }), blockAlpha: target() };
    this.assemblyUniforms.tColour.value = this.targets.blockColour.texture;
    this.assemblyUniforms.tAlpha.value = this.targets.blockAlpha.texture;
    const u = this.edgeUniforms, t = this.targets;
    u.tIdF.value = t.idF.texture; u.tDF.value = t.dF.texture; u.tNF.value = t.nF.texture;
    u.tIdA.value = t.idA.texture; u.tDA.value = t.dA.texture; u.tNA.value = t.nA.texture;
    this.inkUniforms.tInk.value = t.ink.texture;
    u.uTexel.value.set(1 / size.x, 1 / size.y);
    // Lines keep their width in CSS pixels on high-density screens.
    u.uScale.value = Math.max(1, Math.round(this.renderer.getPixelRatio()));
  }

  drawEdges() {
    this.edgeTargets();
    const r = this.renderer, u = this.edgeUniforms, t = this.targets;
    const pass = (scene, key, target) => {
      for (const e of scene.children) e.material = e.userData[key];
      r.setRenderTarget(target);
      r.render(scene, this.camera);
    };
    u.uNear.value = this.camera.near;
    u.uFar.value = this.camera.far;
    r.setClearColor(0x000000, 0);
    pass(this.blockScene, 'id', t.idF); pass(this.blockScene, 'normal', t.nF); pass(this.blockScene, 'depth', t.dF);
    pass(this.hullScene, 'id', t.idA); pass(this.hullScene, 'normal', t.nA); pass(this.hullScene, 'depth', t.dA);
    u.uDrawF.value = this.lineMode ? 2 : -1;   // the functional blocks' lines only show in the line drawing
    u.uDrawA.value = this.lineMode ? 2 : this.lineA;
    u.uSolidF.value = -1;
    u.uSolidA.value = this.lineMode ? -1 : this.solidA;
    r.setRenderTarget(t.ink);
    r.render(this.edgeScene, this.quadCamera);
    r.setRenderTarget(null);
    r.setClearColor(NAVY, 1);
    r.autoClear = false;
    r.render(this.inkScene, this.quadCamera);
    r.autoClear = true;
  }

  // The floor: a 1 m grid (5 m lines stronger) in the blueprint's blue, fading out with distance.
  floor() {
    const size = this.radius * 24;
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,   // seen from below too
      uniforms: { uColor: { value: new THREE.Color(0x87BBE4) }, uFade: { value: this.radius * 5 } },
      vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }',
      fragmentShader: `uniform vec3 uColor; uniform float uFade; varying vec3 vW;
        float grid(float s, float w){ vec2 c = vW.xz / s; vec2 d = fwidth(c); vec2 g = abs(fract(c - .5) - .5) / d; return 1. - min(min(g.x, g.y) / w, 1.); }
        void main(){ float fade = 1. - smoothstep(uFade * .15, uFade, length(vW.xz));
          float a = max(grid(1., 1.) * .09, grid(5., 1.2) * .2) * fade;
          gl_FragColor = vec4(uColor, a); }`,
    });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(size, size), m);
    plane.rotation.x = -Math.PI / 2;
    plane.renderOrder = -1;
    return plane;
  }

  // A soft dark pool under the ship, so it sits on the floor.
  shadow(size) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(4,5,14,.75)'); grad.addColorStop(.55, 'rgba(4,5,14,.35)'); grad.addColorStop(1, 'rgba(4,5,14,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size.x * 1.5, size.z * 1.35),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.y = 0.01;
    return m;
  }

  // How far back the home view stands: framed by height in a wide view, by width in a tall one (a phone held
  // upright), so the whole ship is in frame either way.
  homeDistance() {
    const aspect = this.el.clientWidth / this.el.clientHeight || this.camera.aspect;
    const v = THREE.MathUtils.degToRad(this.camera.fov / 2), h = Math.atan(Math.tan(v) * aspect);
    const d = Math.max(this.radius / Math.sin(v) * 0.58, this.radius / Math.sin(h) * 0.8);
    this.controls.maxDistance = Math.max(this.radius * 4.5, d * 1.3);
    // The floor fades into the fog beyond the ship, wherever the camera stands.
    const far = Math.max(1, d / (this.radius * 2.24));
    this.scene.fog.near = this.radius * 3 * far;
    this.scene.fog.far = this.radius * 9 * far;
    return d;
  }

  // Three-quarter view from the front left, a little above, the whole ship in frame.
  home() {
    const d = this.homeDistance();
    const dir = new THREE.Vector3(-0.62, 0.38, 0.69).normalize();
    this.camera.position.copy(this.controls.target).addScaledVector(dir, d);
    this.camera.lookAt(this.controls.target);
    this.controls.update();
    this.homeView = new THREE.Spherical().setFromVector3(dir.multiplyScalar(d));
  }

  // After a while untouched: the orbit accelerates back up to speed, and the zoom and tilt ease back home.
  settle(dt) {
    if (calm() || this.pointers.size) return;
    const idle = performance.now() / 1000 - this.lastTouch - SETTLE;
    if (idle <= 0) return;
    this.spin = Math.min(1, this.spin + dt / 3);
    const offset = this.camera.position.clone().sub(this.controls.target);
    const s = new THREE.Spherical().setFromVector3(offset);
    const k = (1 - Math.exp(-dt * 0.7)) * Math.min(1, idle / 1.5);   // a gentle start, then an easy glide
    s.phi += (this.homeView.phi - s.phi) * k;
    s.radius += (this.homeView.radius - s.radius) * k;
    this.camera.position.copy(this.controls.target).add(offset.setFromSpherical(s));
  }

  // The reveal at `time` seconds, or null for the finished ship with no reveal parts: the functional blocks
  // assemble, then the hull's lines sketch in and its colour sweeps in from tail to nose. `all` shows every block
  // in its fading state (for compiling shaders).
  setReveal(time, all = false) {
    const on = time !== null && time < REVEAL_END;
    if (on !== this.revealing) {
      this.revealing = on;
      for (const m of this.hullMaterials) { m.clippingPlanes = on ? [this.hullPlane] : null; m.needsUpdate = true; }
    }
    const clamp = THREE.MathUtils.clamp;
    // Slide (0.6 s in all): glides in and slows to 12% short of home with only a short slow-down (a gentle
    // ease-out, not a long creeping tail), a blink of a pause, then is pulled in hard, accelerating, over the last
    // eighth of a second.
    const slide = p => p < 0.75 ? 0.88 * (1 - Math.pow(1 - p / 0.75, 1.6))
      : p < 0.79 ? 0.88
      : 0.88 + 0.12 * Math.pow((p - 0.79) / 0.21, 3);
    for (const b of this.assembly) {
      const p = on ? clamp((time - b.start) / ASSEMBLE[4], 0, 1) : 1;
      if (p === b.p && !all) continue;
      b.p = all ? NaN : p;   // after the all-blocks state, the next call redoes every block
      b.node.position.copy(b.base).addScaledVector(b.offset, 1 - slide(p));
      b.node.visible = all || p > 0;
      const fading = all || p < 1, fade = clamp(p / 0.5, 0, 1);
      b.fade = fade * fade * (3 - 2 * fade);
      for (const o of b.meshes) o.layers.set(fading ? 1 : 0);   // fading: drawn off screen, not in the frame
      for (const mask of b.masks) mask.visible = !fading;
    }
    this.assembling = all || this.assembly.some(b => b.p > 0 && b.p < 1);
    if (!on) return;
    const ease = k => k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    const k = ([start, length]) => clamp((time - start) / length, 0, 1);
    // Sketching: how far the "drawn by" values (0 to 1) have been passed; steady, so it reads as hand drawing.
    // (Most surfaces' values fall between about 0.1 and 0.9.)
    this.lineA = -0.01 + 1.02 * k(HULL_LINES);   // the pen's front, along the lines (0 = the start, 1 = the last)
    // Colour: the sweep's place along the ship (0 = the tail, 1 = the nose, a little to spare at both ends).
    this.solidA = -0.02 + 1.04 * ease(k(HULL_COLOUR));
    this.hullPlane.constant = this.span[0] + (this.span[1] - this.span[0]) * this.solidA;   // colour where z <= sweep
  }

  frame() {
    if (!this.visible) { this.clock.getDelta(); return; }
    // At most 1/30 s per frame, so a slow frame (shader warm-up, a busy page) can't skip the reveal.
    const dt = Math.min(this.clock.getDelta(), 1 / 30);
    if (this.revealing) {
      this.time += dt;
      this.setReveal(FREEZE >= 0 && FREEZE < 1 ? FREEZE * REVEAL_END : this.time);
    }
    this.settle(dt);
    this.controls.autoRotateSpeed = ORBIT * this.spin * this.spin * (3 - 2 * this.spin);   // eased up to speed
    this.controls.update();
    const r = this.renderer;
    this.camera.layers.set(2);
    r.render(this.scene, this.camera);   // the floor
    this.camera.layers.set(0);
    r.autoClear = false;
    r.clearDepth();
    r.render(this.scene, this.camera);   // the ship over it
    r.autoClear = true;
    if (this.assembling) this.drawAssembly();
    if (this.revealing || this.lineMode) this.drawEdges();
  }

  // Blocks fading in: drawn solid off screen (with the placed blocks as depth masks), then laid over the frame,
  // each at its own opacity, so a block fades as one piece.
  drawAssembly() {
    this.edgeTargets();
    const r = this.renderer, t = this.targets;
    this.camera.layers.set(1);
    r.setClearColor(0x000000, 0);
    r.setRenderTarget(t.blockColour);
    r.render(this.scene, this.camera);
    this.scene.overrideMaterial = this.opacityMaterial;
    r.setRenderTarget(t.blockAlpha);
    r.render(this.scene, this.camera);
    this.scene.overrideMaterial = null;
    r.setRenderTarget(null);
    r.setClearColor(NAVY, 1);
    this.camera.layers.set(0);
    r.autoClear = false;
    r.render(this.assemblyScene, this.quadCamera);
    r.autoClear = true;
  }

  resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.homeView) this.homeView.radius = this.homeDistance();   // the view glides to the new framing
  }

  toolbar() {
    const bar = document.createElement('div');
    bar.className = 'sv-tools';
    const add = (name, label, act, pressed) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'sv-tool sv-tool-' + name; b.innerHTML = icon(name);
      b.setAttribute('aria-label', label); b.title = label;
      if (pressed !== undefined) b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => act(b));
      bar.append(b);
      return b;
    };
    // The wireframe switch: labelled, with an on/off switch, so it reads as a view to turn on and off.
    const lines = add('lines', 'Wireframe view', b => {
      this.lineMode = !this.lineMode;
      b.setAttribute('aria-pressed', String(this.lineMode));
      if (this.revealing) this.setReveal(null);   // skip the rest of the reveal
      for (const o of this.meshes) o.visible = !this.lineMode;
    }, false);
    lines.removeAttribute('title');
    lines.insertAdjacentHTML('beforeend', '<span class="sv-tool-text">Wireframe</span><span class="sv-switch" aria-hidden="true"></span>');
    if (!this.page) this.fullButton = add('full', 'Full screen', () => this.expand(!this.el.classList.contains('sv-full')));
    return bar;
  }

  // Full screen as an overlay on the page (works the same on phones, where the Fullscreen API is patchy).
  expand(on) {
    this.el.classList.toggle('sv-full', on);
    document.documentElement.classList.toggle('sv-locked', on);
    this.fullButton.innerHTML = icon(on ? 'close' : 'full');
    this.fullButton.setAttribute('aria-label', on ? 'Close full screen' : 'Full screen');
    this.fullButton.title = this.fullButton.getAttribute('aria-label');
    if (coarse()) this.controls.enabled = on;
    if (on) {
      this.onKey = e => { if (e.key === 'Escape') this.expand(false); };
      addEventListener('keydown', this.onKey);
      this.fullButton.focus();
    } else if (this.onKey) removeEventListener('keydown', this.onKey);
    requestAnimationFrame(() => this.resize());
  }
}
