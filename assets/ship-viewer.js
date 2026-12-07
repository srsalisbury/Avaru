// Avaru ship viewer: a ship in the drafting room. Navy space, a 1 m blueprint grid on the floor that fades into
// the dark, mint and purple rim light, and a line-drawing reveal swept from tail to nose when the model loads.
//
// Markup (nothing loads until the button is pressed):
//   <div class="sv" data-model="assets/ships/models/eka.glb" data-name="Eka">
//     <img class="sv-poster" src="..." alt="">            (optional still)
//     <button type="button" class="sv-load">Load 3D model</button>
//   </div>
// import { mountAll } from './ship-viewer.js'; mountAll();
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const NAVY = 0x0C0D1D, MINT = new THREE.Color(0x51FFC9), PURPLE = new THREE.Color(0xBC77FF);
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = () => matchMedia('(pointer: coarse)').matches;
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

class Viewer {
  constructor(el) {
    this.el = el;
    this.name = el.dataset.name || 'Ship';
    el.classList.add('sv-loading');
    el.setAttribute('aria-busy', 'true');
    this.status = el.querySelector('.sv-load');
    if (this.status) { this.status.disabled = true; this.status.textContent = 'Loading 0%'; }

    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.setClearColor(NAVY, 1);
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.localClippingEnabled = true;
    r.domElement.className = 'sv-canvas';
    r.domElement.setAttribute('aria-label', `${this.name}, 3D model. Drag to turn, scroll or pinch to zoom.`);
    r.domElement.setAttribute('role', 'img');

    this.scene = new THREE.Scene();
    this.scene.environment = this.studio();
    this.camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 1000);
    this.clock = new THREE.Clock();
    this.sweep = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);
    this.load(el.dataset.model);
  }

  // Reflections: a dark navy room with a soft white panel overhead and mint and purple panels either side, so
  // metal picks up the site's colours without any glow in the picture itself.
  studio() {
    const room = new THREE.Scene();
    room.add(new THREE.Mesh(new THREE.BoxGeometry(20, 20, 20), new THREE.MeshBasicMaterial({ color: 0x2a2d48, side: THREE.BackSide })));
    const panel = (color, strength, w, h, pos, look) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength), side: THREE.DoubleSide }));
      m.position.set(...pos); m.lookAt(...look); room.add(m);
    };
    panel(0xffffff, 3.2, 12, 7, [0, 9, 2], [0, 0, 0]);
    panel(0x51FFC9, 1.1, 4, 8, [-9, 2, -3], [0, 0, 0]);
    panel(0xBC77FF, 1.1, 4, 8, [9, 2, -3], [0, 0, 0]);
    panel(0xffffff, 1.2, 14, 4, [0, 1, 9], [0, 0, 0]);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const env = pmrem.fromScene(room, 0.04).texture;
    pmrem.dispose();
    return env;
  }

  load(url) {
    new GLTFLoader().load(url, gltf => this.ready(gltf.scene), e => {
      if (this.status && e.total) this.status.textContent = `Loading ${Math.round(e.loaded / e.total * 100)}%`;
    }, err => {
      console.error(err);
      this.el.classList.remove('sv-loading');
      this.el.classList.add('sv-failed');
      if (this.status) { this.status.disabled = false; this.status.textContent = 'Could not load the model'; }
    });
  }

  ready(ship) {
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

    // Lighting: a soft key from the front above, mint and purple rims from behind.
    this.scene.add(new THREE.HemisphereLight(0xdfe6ff, 0x1a1c33, 1.1));
    const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(4, 9, 7);
    const mint = new THREE.DirectionalLight(MINT, 1.1); mint.position.set(-8, 3, -6);
    const purple = new THREE.DirectionalLight(PURPLE, 1.1); purple.position.set(8, 3, -6);
    this.scene.add(key, mint, purple);

    this.scene.add(this.floor(), this.shadow(size));
    this.scene.fog = new THREE.Fog(NAVY, this.radius * 3, this.radius * 9);

    // Line drawing of the ship (also the reveal): every hard edge, mint at the tail to purple at the nose.
    this.lines = new THREE.Group();
    this.lineMaterial = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uA: { value: MINT }, uB: { value: PURPLE }, uSpan: { value: new THREE.Vector2(...this.span) }, uOpacity: { value: 1 } },
      vertexShader: 'varying float vZ; void main(){ vec4 w = modelMatrix * vec4(position,1.); vZ = w.z; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'uniform vec3 uA; uniform vec3 uB; uniform vec2 uSpan; uniform float uOpacity; varying float vZ; void main(){ float t = clamp((vZ-uSpan.x)/(uSpan.y-uSpan.x),0.,1.); gl_FragColor = vec4(mix(uA,uB,t), uOpacity); }',
    });
    this.meshes = [];
    ship.traverse(o => {
      if (!o.isMesh) return;
      this.meshes.push(o);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 28), this.lineMaterial);
      edges.matrixAutoUpdate = false;
      edges.matrix.copy(o.matrixWorld);
      this.lines.add(edges);
    });
    this.lines.visible = false;
    this.scene.add(this.lines);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    Object.assign(this.controls, {
      enableDamping: true, dampingFactor: 0.08, enablePan: false, rotateSpeed: 0.7,
      minDistance: this.radius * 1.3, maxDistance: this.radius * 4.5, maxPolarAngle: Math.PI * 0.49,
      autoRotate: !calm(), autoRotateSpeed: 0.5,
    });
    this.controls.target.set(0, size.y * 0.45, 0);
    this.controls.addEventListener('start', () => { this.controls.autoRotate = false; });
    this.home();

    this.el.querySelector('.sv-poster')?.remove();
    this.status?.remove();
    this.el.prepend(this.renderer.domElement);
    this.el.append(this.toolbar());
    this.el.classList.remove('sv-loading');
    this.el.classList.add('sv-ready');
    this.el.removeAttribute('aria-busy');

    // Phones: the inline viewer doesn't take touches (the page keeps scrolling); a tap opens it full screen.
    if (coarse()) {
      this.controls.enabled = false;
      const hint = document.createElement('button');
      hint.type = 'button'; hint.className = 'sv-tap'; hint.textContent = 'Tap to explore';
      hint.addEventListener('click', () => this.expand(true));
      this.el.append(hint);
    }

    new ResizeObserver(() => this.resize()).observe(this.el);
    new IntersectionObserver(([e]) => { this.visible = e.isIntersecting; }).observe(this.el);
    this.visible = true;
    this.resize();
    this.reveal();
    this.renderer.setAnimationLoop(() => this.frame());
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
          float a = max(grid(1., 1.) * .10, grid(5., 1.2) * .22) * fade;
          gl_FragColor = vec4(uColor, a); }`,
    });
    m.extensions = { derivatives: true };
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

  // Lines first, then the ship fills in behind a plane swept from tail to nose, then the lines fade away.
  reveal() {
    if (calm()) return;
    const [z0, z1] = this.span;
    this.meshes.forEach(o => (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.clippingPlanes = [this.sweep]; m.needsUpdate = true; }));
    this.lines.visible = true;
    this.anim = { t0: this.clock.getElapsedTime(), z0, z1 };
    this.sweep.constant = z0;
  }

  frame() {
    if (!this.visible) return;
    const t = this.clock.getElapsedTime();
    if (this.anim) {
      const k = (t - this.anim.t0 - 0.35) / 1.4;              // 0.35 s of lines alone, then a 1.4 s sweep
      const e = k <= 0 ? 0 : k >= 1 ? 1 : 1 - Math.pow(1 - k, 3);
      this.sweep.constant = this.anim.z0 + (this.anim.z1 - this.anim.z0 + 0.5) * e;
      if (!this.lineMode) this.lineMaterial.uniforms.uOpacity.value = k < 1 ? 1 : Math.max(0, 1 - (k - 1) * 3);
      if (k >= 1.35) {
        this.meshes.forEach(o => (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.clippingPlanes = null; m.needsUpdate = true; }));
        this.lines.visible = !!this.lineMode;
        this.lineMaterial.uniforms.uOpacity.value = 1;
        this.anim = null;
      }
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
      this.meshes.forEach(o => { o.visible = !this.lineMode; });
      this.lines.visible = this.lineMode || !!this.anim;
      this.lineMaterial.uniforms.uOpacity.value = 1;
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
