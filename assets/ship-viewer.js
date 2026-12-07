// Avaru ship viewer: a ship in the drafting room. Navy space, a 1 m blueprint grid on the floor that fades into
// the dark, soft studio light with a faint mint and purple edge, and a blueprint-style reveal: the hull drawn as
// see-through line drawing (all armor merged, so only its real edges and creases show, and the other blocks
// fainter), then the
// ship filling in from tail to nose.
//
// Markup (nothing loads until the button is pressed):
//   <div class="sv" data-model="assets/ships/models/eka/scene.gltf" data-light="assets/ships/models/eka.glb" data-name="Eka">
//     <button type="button" class="sv-load">Load 3D model</button>
//   </div>
// data-model is the full-detail model; data-light (optional) is the lighter one phones get, where a full set of
// textures may not fit in memory.
// import { mountAll } from './ship-viewer.js'; mountAll();
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const NAVY = 0x0C0D1D, MINT = new THREE.Color(0x51FFC9), PURPLE = new THREE.Color(0xBC77FF);
const HOLD = 0.9, SWEEP = 2.6;   // seconds: line drawing alone, then the tail-to-nose fill
// For checking the reveal: ?svfreeze=0.4 holds it at that point (0 = all line drawing, 1 = skip to the end).
const FREEZE = parseFloat(new URLSearchParams(location.search).get('svfreeze'));
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = () => matchMedia('(pointer: coarse)').matches;
const phone = () => coarse() && Math.min(screen.width, screen.height) < 820;
const ICONS = {
  reset: '<path d="M4 9a5 5 0 1 0 1.6-3.7M4 4v3.3h3.3" />',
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

// The edges of a triangle soup (world-space xyz per corner, 3 corners per triangle) where the surface really
// turns: vertices welded to the millimetre, and an edge drawn only if the faces meeting there lie in planes more
// than `angle` degrees apart, or if only one face has it (an outline). A face and its back count as one plane, so
// flipped or double-sided armor faces and the diagonals of flat quads draw nothing.
function hullEdges(tri, angle) {
  const key = (x, y, z) => `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
  const ids = new Map(), pts = [];
  const id = i => {
    const k = key(tri[i], tri[i + 1], tri[i + 2]);
    let v = ids.get(k);
    if (v === undefined) { v = pts.length / 3; ids.set(k, v); pts.push(tri[i], tri[i + 1], tri[i + 2]); }
    return v;
  };
  const edges = new Map(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < tri.length; t += 9) {
    const v = [id(t), id(t + 3), id(t + 6)];
    if (v[0] === v[1] || v[1] === v[2] || v[0] === v[2]) continue;   // degenerate
    a.fromArray(tri, t); b.fromArray(tri, t + 3); c.fromArray(tri, t + 6);
    const n = b.sub(a).cross(c.sub(a));
    if (n.lengthSq() < 1e-12) continue;
    n.normalize();
    for (let e = 0; e < 3; e++) {
      const i = v[e], j = v[(e + 1) % 3], k = i < j ? `${i}_${j}` : `${j}_${i}`;
      let list = edges.get(k);
      if (!list) edges.set(k, list = [i, j]);
      list.push(n.x, n.y, n.z);
    }
  }
  const cos = Math.cos(THREE.MathUtils.degToRad(angle)), out = [];
  const dot = (l, f, g) => l[2 + f * 3] * l[2 + g * 3] + l[3 + f * 3] * l[3 + g * 3] + l[4 + f * 3] * l[4 + g * 3];
  for (const list of edges.values()) {
    const faces = (list.length - 2) / 3;
    // Faces that sit back to back (opposite normals on one edge: two blocks touching inside the hull, a
    // double-sided face, or a flipped triangle in a flat panel) cancel out; only the faces left shape the surface.
    const left = [];
    for (let f = 0; f < faces; f++) {
      const twin = left.findIndex(g => dot(list, f, g) < -0.999);
      twin >= 0 ? left.splice(twin, 1) : left.push(f);
    }
    let draw = left.length === 1;   // an open border of the hull
    for (let i = 0; i < left.length && !draw; i++)
      for (let j = i + 1; j < left.length && !draw; j++)
        if (Math.abs(dot(list, left[i], left[j])) < cos) draw = true;   // a real crease
    if (draw) out.push(pts[list[0] * 3], pts[list[0] * 3 + 1], pts[list[0] * 3 + 2], pts[list[1] * 3], pts[list[1] * 3 + 1], pts[list[1] * 3 + 2]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  return g;
}

class Viewer {
  constructor(el) {
    this.el = el;
    this.name = el.dataset.name || 'Ship';
    el.classList.add('sv-loading');
    el.setAttribute('aria-busy', 'true');
    this.status = el.querySelector('.sv-load');
    if (this.status) { this.status.disabled = true; this.status.textContent = 'Loading'; }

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
    // The fill shows on the tail side of the sweep, the line drawing on the nose side.
    this.solidPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);
    this.ghostPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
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
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const env = pmrem.fromScene(room, 0.04).texture;
    pmrem.dispose();
    return env;
  }

  load(url) {
    const manager = new THREE.LoadingManager();
    manager.onProgress = (_, done, total) => {
      if (this.status && total > 1) this.status.textContent = `Loading ${Math.round(done / total * 100)}%`;
    };
    const loader = new GLTFLoader(manager);
    loader.load(url, gltf => this.ready(gltf), e => {
      if (this.status && e.total && url.endsWith('.glb')) this.status.textContent = `Loading ${Math.round(e.loaded / e.total * 100)}%`;
    }, err => {
      console.error(err);
      this.el.classList.remove('sv-loading');
      this.el.classList.add('sv-failed');
      if (this.status) { this.status.disabled = false; this.status.textContent = 'Could not load the model'; }
    });
  }

  ready(gltf) {
    const ship = gltf.scene;
    if (this.status) this.status.textContent = 'Preparing';
    // Stand the ship on the floor, centred, nose towards +Z (the exporter's "front").
    const box = new THREE.Box3().setFromObject(ship), size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
    ship.position.set(-centre.x, -box.min.y, -centre.z);
    this.scene.add(ship);
    ship.updateMatrixWorld(true);
    this.size = size;
    this.radius = size.length() / 2;
    this.span = [-size.z / 2, size.z / 2];

    // The game's lights come in as real lights; tone them down so they read as glow, not as floodlights.
    ship.traverse(o => { if (o.isLight) o.intensity *= 0.35; });

    // Lighting: a soft key from the front above, a fill, and a faint mint and purple edge from behind.
    this.scene.add(new THREE.HemisphereLight(0xe6ebff, 0x1a1c30, 1.0));
    const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(4, 9, 7);
    const fill = new THREE.DirectionalLight(0xdfe4ff, 0.6); fill.position.set(-6, 3, 5);
    const mint = new THREE.DirectionalLight(MINT, 0.2); mint.position.set(-8, 3, -6);
    const purple = new THREE.DirectionalLight(PURPLE, 0.2); purple.position.set(8, 3, -6);
    this.scene.add(key, fill, mint, purple);

    this.scene.add(this.floor(), this.shadow(size));
    this.scene.fog = new THREE.Fog(NAVY, this.radius * 3, this.radius * 9);

    // Meshes, split into armor (the exporter names those meshes "armor:<material>") and the rest.
    const json = gltf.parser.json;
    const meshName = o => {
      const a = gltf.parser.associations.get(o);
      return a && a.meshes !== undefined ? json.meshes[a.meshes]?.name || '' : '';
    };
    this.meshes = [];
    const armor = [];
    ship.traverse(o => {
      if (!o.isMesh) return;
      this.meshes.push(o);
      let isArmor = meshName(o).startsWith('armor:');
      for (let p = o; !isArmor && p; p = p.parent) isArmor = (p.name || '').startsWith('armor:');
      if (isArmor) armor.push(o);
    });

    // Blueprint layer: line drawings of the armor hull (merged into one) and of the other blocks (merged too,
    // fainter). The meshes are drawn into the depth buffer only, invisible, so the drawing is see-through but
    // lines behind the ship stay hidden.
    this.ghostMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, clippingPlanes: [this.ghostPlane] });
    this.ghosts = new THREE.Group();
    for (const o of this.meshes) {
      const g = new THREE.Mesh(o.geometry, this.ghostMaterial);
      g.matrixAutoUpdate = false;
      g.matrix.copy(o.matrixWorld);
      this.ghosts.add(g);
    }
    const rest = this.meshes.filter(o => !armor.includes(o));
    this.lineMaterial = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95, clippingPlanes: [this.ghostPlane] });
    this.detailMaterial = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.45, clippingPlanes: [this.ghostPlane] });
    this.lines = new THREE.Group();
    if (armor.length) this.lines.add(this.hullLines(armor, this.lineMaterial));
    if (rest.length) this.lines.add(this.hullLines(rest, armor.length ? this.detailMaterial : this.lineMaterial));
    this.scene.add(this.ghosts, this.lines);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    Object.assign(this.controls, {
      enableDamping: true, dampingFactor: 0.08, enablePan: false, rotateSpeed: 0.7,
      minDistance: this.radius * 1.3, maxDistance: this.radius * 4.5, maxPolarAngle: Math.PI * 0.49,
      autoRotate: !calm(), autoRotateSpeed: 0.5,
    });
    this.controls.target.set(0, size.y * 0.45, 0);
    this.controls.addEventListener('start', () => { this.controls.autoRotate = false; });
    this.home();

    new ResizeObserver(() => this.resize()).observe(this.el);
    new IntersectionObserver(([e]) => { this.visible = e.isIntersecting; }).observe(this.el);
    this.visible = true;

    // Set the reveal's starting state, compile every shader for it, and only then show the canvas: the reveal's
    // clock starts with the first frame on screen, so none of it plays behind the loading button.
    this.setReveal(calm() || FREEZE >= 1 ? null : 0);
    this.el.prepend(this.renderer.domElement);
    this.resize();
    const show = () => {
      this.status?.remove();
      this.el.append(this.toolbar());
      this.el.classList.remove('sv-loading');
      this.el.classList.add('sv-ready');
      this.el.removeAttribute('aria-busy');
      if (coarse()) {
        this.controls.enabled = false;
        const hint = document.createElement('button');
        hint.type = 'button'; hint.className = 'sv-tap'; hint.textContent = 'Tap to explore';
        hint.addEventListener('click', () => this.expand(true));
        this.el.append(hint);
      }
      this.time = 0;
      this.clock.start();
      this.renderer.setAnimationLoop(() => this.frame());
    };
    (this.renderer.compileAsync ? this.renderer.compileAsync(this.scene, this.camera) : Promise.resolve()).then(show, show);
  }

  // One line drawing for the hull: the armor meshes merged in world space (positions only), so the shared faces
  // between blocks vanish and only edges where the surface really turns are drawn. Coloured mint at the tail to
  // purple at the nose.
  hullLines(meshes, material) {
    const parts = [];
    for (const o of meshes) {
      const src = o.geometry, pos = src.attributes.position, idx = src.index;
      const count = idx ? idx.count : pos.count, out = new Float32Array(count * 3), v = new THREE.Vector3();
      for (let i = 0; i < count; i++) {
        const k = idx ? idx.getX(i) : i;
        v.set(pos.getX(k), pos.getY(k), pos.getZ(k)).applyMatrix4(o.matrixWorld);
        out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(out, 3));
      parts.push(g);
    }
    const merged = mergeGeometries(parts);
    const edges = hullEdges(merged.attributes.position.array, 30);
    merged.dispose(); parts.forEach(g => g.dispose());
    const p = edges.attributes.position, colors = new Float32Array(p.count * 3), c = new THREE.Color();
    const [z0, z1] = this.span;
    for (let i = 0; i < p.count; i++) {
      c.copy(MINT).lerp(PURPLE, THREE.MathUtils.clamp((p.getZ(i) - z0) / (z1 - z0), 0, 1));
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    }
    edges.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return new THREE.LineSegments(edges, material);
  }

  // The floor: a 1 m grid (5 m lines stronger) in the blueprint's blue, fading out with distance.
  floor() {
    const size = this.radius * 24;
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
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

  // Three-quarter view from the front left, a little above, the whole ship in frame.
  home() {
    const d = this.radius / Math.sin(THREE.MathUtils.degToRad(this.camera.fov / 2)) * 0.58;
    const dir = new THREE.Vector3(-0.62, 0.38, 0.69).normalize();
    this.camera.position.copy(this.controls.target).addScaledVector(dir, d);
    this.camera.lookAt(this.controls.target);
    this.controls.update();
  }

  // Reveal progress k (0 = all line drawing, 1 = all ship), or null for the finished ship with no reveal parts.
  setReveal(k) {
    const on = k !== null && k < 1;
    if (on !== this.revealing) {
      this.revealing = on;
      for (const o of this.meshes) for (const m of materialsOf(o)) { m.clippingPlanes = on ? [this.solidPlane] : null; m.needsUpdate = true; }
    }
    if (on) {
      const [z0, z1] = this.span, z = z0 - 0.05 + (z1 - z0 + 0.1) * k;
      this.solidPlane.constant = z;     // solid where z <= sweep
      this.ghostPlane.constant = -z;    // drawing where z >= sweep
    }
    this.ghosts.visible = on || !!this.lineMode;
    this.lines.visible = on || !!this.lineMode;
    if (this.lineMode) { this.ghostPlane.constant = Infinity; }
  }

  frame() {
    if (!this.visible) { this.clock.getDelta(); return; }
    // At most 1/30 s per frame, so a slow frame (shader warm-up, a busy page) can't skip the reveal.
    const dt = Math.min(this.clock.getDelta(), 1 / 30);
    if (this.revealing && FREEZE >= 0 && FREEZE < 1) this.setReveal(FREEZE);
    else if (this.revealing) {
      this.time += dt;
      const k = Math.max(0, (this.time - HOLD) / SWEEP);
      const e = k >= 1 ? 1 : k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;   // ease in and out
      this.setReveal(k >= 1 ? null : e);
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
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
    add('reset', 'Reset view', () => { this.controls.autoRotate = false; this.home(); });
    add('lines', 'Line drawing', b => {
      this.lineMode = !this.lineMode;
      b.setAttribute('aria-pressed', String(this.lineMode));
      if (this.lineMode && this.revealing) this.setReveal(null);   // skip the rest of the reveal
      this.revealing = false;
      for (const o of this.meshes) o.visible = !this.lineMode;
      this.ghostPlane.constant = Infinity;
      this.ghosts.visible = this.lines.visible = this.lineMode;
    }, false);
    this.fullButton = add('full', 'Full screen', () => this.expand(!this.el.classList.contains('sv-full')));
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
