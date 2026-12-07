// Avaru ship viewer: a ship in the drafting room. Navy space, a 1 m blueprint grid on the floor that fades into
// the dark, soft studio light with a faint mint and purple edge, and a blueprint-style reveal: the hull drawn as
// see-through line drawing made the way the blueprints are (outline, block edges, steps and creases, never the
// seams between armor blocks), then the ship filling in from tail to nose.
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

    this.meshes = [];
    ship.traverse(o => { if (o.isMesh) this.meshes.push(o); });

    // The unrevealed part of the ship is see-through: drawn into the depth buffer only, so it hides the finished
    // part behind it and the background shows instead. The line drawing goes over it (edgePass).
    this.ghostMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, clippingPlanes: [this.ghostPlane] });
    this.ghosts = new THREE.Group();
    for (const o of this.meshes) {
      const g = new THREE.Mesh(o.geometry, this.ghostMaterial);
      g.matrixAutoUpdate = false;
      g.matrix.copy(o.matrixWorld);
      this.ghosts.add(g);
    }
    this.scene.add(this.ghosts);
    this.edgePass(ship, gltf);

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
    // The line passes' shaders compile on their first use: run them once here, while the button still covers it.
    const warm = () => { this.sweepT = this.sweepT ?? 0; this.drawEdges(); show(); };
    (this.renderer.compileAsync ? this.renderer.compileAsync(this.scene, this.camera) : Promise.resolve()).then(warm, warm);
  }

  // The line drawing, found the way the blueprints find theirs: the ship is drawn off screen as flat region ids
  // (all armor one region, so paint and block seams draw nothing; every other block its own region, split by its
  // parts' colours), as depth and as surface direction, and a line goes wherever neighbouring pixels differ: the
  // outline (heavier), a change of region or a step in depth of 4 cm or more, or a crease where the surface turns
  // by more than 6 degrees (fine). Flat seams between blocks have the same direction on both sides, so they draw
  // nothing; shallow slopes meeting do. Lines are mint at the tail to purple at the nose.
  edgePass(ship, gltf) {
    const root = ship.children.length === 1 ? ship.children[0] : ship;
    const blockOf = o => { while (o.parent && o.parent !== root) o = o.parent; return o; };
    const json = gltf.parser.json;
    const meshName = o => {
      for (let p = o; p; p = p.parent) {
        const a = gltf.parser.associations.get(p);
        if (a && a.meshes !== undefined) return json.meshes[a.meshes]?.name || '';
      }
      return '';
    };
    const isArmor = (m, o) => (m.name || '').startsWith('Armor_') || meshName(o).startsWith('armor:');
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
    const vertexShader = `uniform vec2 uSpan; varying vec3 vN; varying float vT; varying vec2 vUv;
      void main() { vec4 w = modelMatrix * vec4(position, 1.); vT = (w.z - uSpan.x) / (uSpan.y - uSpan.x);
        vN = normalize(normalMatrix * normal); vUv = uv; gl_Position = projectionMatrix * viewMatrix * w; }`;
    const head = `varying vec3 vN; varying float vT; varying vec2 vUv;
      #ifdef CUT
      uniform sampler2D uMap; uniform float uCut;
      #endif
      `;
    const discardCut = '\n#ifdef CUT\n if (texture2D(uMap, vUv).a < uCut) discard;\n#endif\n';
    const material = (m, fragment, uniforms) => new THREE.ShaderMaterial({
      vertexShader, fragmentShader: head + fragment.replace('CUT;', discardCut), side: THREE.DoubleSide,
      defines: cut(m) ? { CUT: '' } : {},
      uniforms: { uSpan: span, uMap: { value: cut(m) ? m.map : null }, uCut: { value: m.alphaTest || 0 }, ...uniforms },
    });
    const regionIds = new Map(), idMaterials = new Map(), normalMaterials = new Map();
    const idMaterial = (m, o) => {
      const region = isArmor(m, o) ? 'armor' : `${blockOf(o).id}:${colourGroup(m)}`;
      if (!regionIds.has(region)) regionIds.set(region, regionIds.size);
      const key = cut(m) ? `${region}|${m.uuid}` : region;
      if (!idMaterials.has(key)) {
        const id = regionIds.get(region);
        idMaterials.set(key, material(m, 'uniform vec3 uId; void main() { CUT; gl_FragColor = vec4(uId, 1.); }',
          { uId: { value: new THREE.Vector3((id % 255 + 1) / 255, (Math.floor(id / 255) % 256) / 255, Math.floor(id / 65280) / 255) } }));
      }
      return idMaterials.get(key);
    };
    const normalMaterial = m => {
      const key = cut(m) ? m.uuid : '';
      if (!normalMaterials.has(key))
        normalMaterials.set(key, material(m, 'void main() { CUT; vec3 n = normalize(vN) * (gl_FrontFacing ? 1. : -1.); gl_FragColor = vec4(n * .5 + .5, clamp(vT, 0., 1.)); }'));
      return normalMaterials.get(key);
    };
    const hidden = new THREE.MeshBasicMaterial({ visible: false });

    this.edgeScene = new THREE.Scene();
    for (const o of this.meshes) {
      const mats = materialsOf(o);
      if (mats.every(printed)) continue;
      if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
      const pick = fn => { const list = mats.map(m => printed(m) ? hidden : fn(m)); return Array.isArray(o.material) ? list : list[0]; };
      const e = new THREE.Mesh(o.geometry);
      e.matrixAutoUpdate = false;
      e.matrix.copy(o.matrixWorld);
      e.userData.id = pick(m => idMaterial(m, o));
      e.userData.normal = pick(normalMaterial);
      this.edgeScene.add(e);
    }

    // Finds the lines in the off-screen images and draws them over the frame.
    const srgb = c => new THREE.Vector3(...Object.values(c.getRGB({}, THREE.SRGBColorSpace)));
    this.edgeQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false,
      uniforms: {
        tId: { value: null }, tNrm: { value: null }, tDepth: { value: null }, uTexel: { value: new THREE.Vector2() },
        uNear: { value: 0.1 }, uFar: { value: 1000 }, uScale: { value: 1 }, uPx: { value: 0.001 }, uSweep: { value: 0 },
        uTail: { value: srgb(MINT) }, uNose: { value: srgb(PURPLE) },
      },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `uniform sampler2D tId, tNrm, tDepth; uniform vec2 uTexel; uniform float uNear, uFar, uPx, uSweep, uScale;
        uniform vec3 uTail, uNose; varying vec2 vUv;
        bool on(vec2 p) { return texture2D(tId, p).a > .5; }
        float dist(vec2 p) { float d = texture2D(tDepth, p).x; return uNear * uFar / (uFar - (uFar - uNear) * d); }
        // 0 nothing, 1 crease, 2 region change or depth step, 3 outline.
        float kind(vec2 a, vec2 b) {
          vec4 ia = texture2D(tId, a), ib = texture2D(tId, b);
          bool oa = ia.a > .5, ob = ib.a > .5;
          if (!oa && !ob) return 0.;
          if (oa != ob) return 3.;
          if (any(greaterThan(abs(ia.rgb - ib.rgb), vec3(.5 / 255.)))) return 2.;
          float za = dist(a), zb = dist(b);
          if (abs(za - zb) > max(.04, za * uPx * 4.)) return 2.;
          vec3 na = texture2D(tNrm, a).xyz * 2. - 1., nb = texture2D(tNrm, b).xyz * 2. - 1.;
          if (dot(normalize(na), normalize(nb)) < ${Math.cos(6 * Math.PI / 180).toFixed(6)}) return 1.;
          return 0.;
        }
        void main() {
          vec2 x = vec2(uTexel.x, 0.) * uScale, y = vec2(0., uTexel.y) * uScale;
          // As on the blueprints: creases 1 px (one side of the edge), steps 2 px (both sides), the outline 3 px
          // (one more outside the ship).
          float k = max(kind(vUv, vUv + x), kind(vUv, vUv + y));
          float back = max(kind(vUv, vUv - x), kind(vUv, vUv - y));
          if (back >= 2.) k = max(k, back);
          bool here = on(vUv);
          if (k < 3. && !here && (on(vUv + 2. * x) || on(vUv - 2. * x) || on(vUv + 2. * y) || on(vUv - 2. * y)
              || on(vUv + x + y) || on(vUv - x - y) || on(vUv + x - y) || on(vUv - x + y))) k = 3.;
          if (k == 0.) discard;
          // The surface the line belongs to: this pixel's, or for an outline outside the ship, the nearest inside.
          vec2 s = vUv;
          if (!here) {
            vec2 c[8]; c[0] = x; c[1] = -x; c[2] = y; c[3] = -y; c[4] = 2. * x; c[5] = -2. * x; c[6] = 2. * y; c[7] = -2. * y;
            for (int i = 0; i < 8; i++) if (on(vUv + c[i])) { s = vUv + c[i]; break; }
          }
          float t = texture2D(tNrm, s).a;
          if (t < uSweep) discard;   // that part is already filled in
          gl_FragColor = vec4(mix(uTail, uNose, t), k == 3. ? 1. : k == 2. ? .85 : .6);
        }`,
    }));
    this.edgeQuad.frustumCulled = false;
    this.quadScene = new THREE.Scene();
    this.quadScene.add(this.edgeQuad);
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }

  // Off-screen images at the canvas's own resolution (remade when it changes size).
  edgeTargets() {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    if (this.idTarget && this.idTarget.width === size.x && this.idTarget.height === size.y) return;
    if (this.idTarget) { this.idTarget.depthTexture.dispose(); this.idTarget.dispose(); this.normalTarget.dispose(); }
    const opts = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false };
    this.idTarget = new THREE.WebGLRenderTarget(size.x, size.y, { ...opts, depthTexture: new THREE.DepthTexture(size.x, size.y) });
    this.normalTarget = new THREE.WebGLRenderTarget(size.x, size.y, opts);
    const u = this.edgeQuad.material.uniforms;
    u.tId.value = this.idTarget.texture;
    u.tDepth.value = this.idTarget.depthTexture;
    u.tNrm.value = this.normalTarget.texture;
    u.uTexel.value.set(1 / size.x, 1 / size.y);
    // Lines keep their width in CSS pixels on high-density screens.
    u.uScale.value = Math.max(1, Math.round(this.renderer.getPixelRatio()));
    u.uPx.value = 2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) / size.y * u.uScale.value;
  }

  drawEdges() {
    this.edgeTargets();
    const r = this.renderer, u = this.edgeQuad.material.uniforms;
    const use = key => { for (const e of this.edgeScene.children) e.material = e.userData[key]; };
    r.setClearColor(0x000000, 0);
    use('id'); r.setRenderTarget(this.idTarget); r.render(this.edgeScene, this.camera);
    use('normal'); r.setRenderTarget(this.normalTarget); r.render(this.edgeScene, this.camera);
    r.setRenderTarget(null);
    r.setClearColor(NAVY, 1);
    u.uNear.value = this.camera.near;
    u.uFar.value = this.camera.far;
    u.uSweep.value = this.lineMode ? -1 : this.sweepT;
    r.autoClear = false;
    r.render(this.quadScene, this.quadCamera);
    r.autoClear = true;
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
      this.sweepT = (z - z0) / (z1 - z0);
    }
    this.ghosts.visible = on || !!this.lineMode;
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
    if (this.revealing || this.lineMode) this.drawEdges();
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
      this.ghosts.visible = this.lineMode;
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
