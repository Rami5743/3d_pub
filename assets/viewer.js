// The 3D viewer: one model at a time, free rotation, color modes.
import * as THREE from 'three';
import { TrackballControls } from 'three/addons/controls/TrackballControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

const loader = new GLTFLoader();
const cache = new Map();

// The box cuts of the cubic models are planes. Smoothing across a grid
// tube's rim casts long streaks over otherwise flat triangles.
function keepCubicCutsFlat(g) {
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  for (let i = 0; i < p.count; i += 3) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (Math.abs(x) === 5 && p.getX(i + 1) === x && p.getX(i + 2) === x) {
      for (let j = i; j < i + 3; ++j) n.setXYZ(j, Math.sign(x), 0, 0);
    } else if ((y === -10 || y === Math.fround(25 / 3)) && p.getY(i + 1) === y && p.getY(i + 2) === y) {
      for (let j = i; j < i + 3; ++j) n.setXYZ(j, 0, Math.sign(y), 0);
    } else if (Math.abs(z) === Math.fround(18.713355970129914) && p.getZ(i + 1) === z && p.getZ(i + 2) === z) {
      for (let j = i; j < i + 3; ++j) n.setXYZ(j, 0, 0, Math.sign(z));
    }
  }
}

// flip: the file has its floor on top, so turn it over
function loadGeometry(url, flip = false) {
  const id = url + (flip ? '#flip' : '');
  if (!cache.has(id)) {
    cache.set(id, loader.loadAsync(url).then(gltf => {
      // a file may hold a second mesh, "moving", which turns about the vertical axis through the origin
      // or meshes "part1", "part2", ..., which slide out of it
      let mesh = null, moving = null;
      const parts = [];
      gltf.scene.traverse(o => {
        if (!o.isMesh) return;
        if (o.name === 'moving') moving = o;
        else if (/^part\d+$/.test(o.name)) parts[+o.name.slice(4) - 1] = o;
        else if (!mesh) mesh = o;
      });
      const prep = src => {
        // flat where the surface folds sharply, smooth elsewhere
        const g = toCreasedNormals(src, Math.PI / 6);
        if (url.includes('/cubic-discriminant/')) keepCubicCutsFlat(g);
        if (flip) g.rotateX(Math.PI);
        const c = src.getAttribute('color');
        if (c) g.userData.original = g.getAttribute('color').clone();
        // colors with an alpha below 1: drawn see-through
        g.userData.glass = !!c && c.itemSize === 4 && c.getW(0) < 0.99;
        return g;
      };
      const g = prep(mesh.geometry), gm = moving ? prep(moving.geometry) : null;
      const gp = parts.map(o => prep(o.geometry));
      const box = new THREE.Box3().setFromBufferAttribute(g.getAttribute('position'));
      for (const x of [gm, ...gp]) if (x) box.union(new THREE.Box3().setFromBufferAttribute(x.getAttribute('position')));
      const c = box.getCenter(new THREE.Vector3());
      for (const x of [g, gm, ...gp]) if (x) { x.translate(-c.x, -c.y, -c.z); x.computeBoundingBox(); x.computeBoundingSphere(); }
      g.userData.parts = gp;
      g.userData.shift = c.clone();       // where the file's origin went
      g.userData.radius = box.getSize(new THREE.Vector3()).length() / 2;
      g.userData.moving = gm;
      g.userData.axis = new THREE.Vector3(-c.x, 0, -c.z);   // where the vertical axis through the origin went
      return g;
    }));
  }
  return cache.get(id);
}

export class Viewer {
  constructor(el, { background = null, autoRotate = false, thumbnail = false } = {}) {
    this.el = el;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: !background, preserveDrawingBuffer: thumbnail });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    if (background) this.scene.background = new THREE.Color(background);
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.1, 5000);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x9a948a, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 1.9);
    key.position.set(1.2, 2, 1.5);
    this.camera.add(key);
    const rim = new THREE.DirectionalLight(0xffffff, 0.6);
    rim.position.set(-1.5, -0.5, -1);
    this.camera.add(rim);
    this.scene.add(this.camera);

    this.material = new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.5, metalness: 0.05, side: THREE.DoubleSide });
    // for the parts whose colors are see-through
    this.glass = new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0, side: THREE.DoubleSide, transparent: true, depthWrite: false });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.scene.add(this.mesh);
    // the part that the slider turns: a pivot on the axis, holding the moving mesh
    this.pivot = new THREE.Group();
    this.moving = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.pivot.add(this.moving);
    this.mesh.add(this.pivot);
    this.partMeshes = [];       // the parts that slide out (see setOffsets)

    // Trackball controls turn the model freely in every direction: unlike
    // orbit controls they do not stop at the top and the bottom.
    this.controls = new TrackballControls(this.camera, this.renderer.domElement);
    this.controls.rotateSpeed = 3;
    this.controls.zoomSpeed = 1.2;
    this.controls.dynamicDampingFactor = 0.15;
    this._autoRotate = autoRotate;

    this.colorMode = { kind: 'solid', value: '#d9a441' };
    new ResizeObserver(() => this.resize()).observe(el);
    this.resize();
    const tick = () => {
      if (this._autoRotate) this.mesh.rotation.y += 0.006;  // the model turns about its vertical axis
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
      this.raf = requestAnimationFrame(tick);
    };
    tick();
  }

  resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.controls) this.controls.handleResize();
  }

  async load(url, { flip = false } = {}) {
    this.el.classList.add('loading');
    try {
      const g = await loadGeometry(url, flip);
      this.mesh.geometry = g;
      this.mesh.material = g.userData.glass ? this.glass : this.material;
      const gm = g.userData.moving;
      this.moving.geometry = gm || new THREE.BufferGeometry();
      this.moving.visible = !!gm;
      if (gm) { this.pivot.position.copy(g.userData.axis); this.moving.position.copy(g.userData.axis).negate(); }
      this.setTurn(0, 0);
      for (const m of this.partMeshes) this.mesh.remove(m);
      this.partMeshes = (g.userData.parts || []).map(x => { const m = new THREE.Mesh(x, x.userData.glass ? this.glass : this.material); this.mesh.add(m); return m; });
      this.hasOriginalColors = !!g.userData.original;
      this.applyColor();
      this.frame();
    } finally {
      this.el.classList.remove('loading');
    }
  }

  frame() {
    const g = this.mesh.geometry;
    let r = g.userData.radius || g.boundingSphere.radius;
    const center = new THREE.Vector3();
    if (this.reach && (g.userData.parts || []).length) {
      // parts that slide out: frame the whole motion, from in place (offset 0) to out (this.reach)
      const box = g.boundingBox.clone();
      g.userData.parts.forEach((x, i) => {
        box.union(x.boundingBox);
        box.union(x.boundingBox.clone().translate(new THREE.Vector3(...(this.reach[i] || [0, 0, 0]))));
      });
      box.getCenter(center);
      r = box.getSize(new THREE.Vector3()).length() / 2;
    }
    // fit the bounding sphere in the narrower of the two fields of view
    const vfov = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const hfov = Math.atan(Math.tan(vfov) * this.camera.aspect);
    const d = r / Math.sin(Math.min(vfov, hfov)) * 1.05;
    // direction of the camera: azimuth and elevation in degrees
    const { az = 37, el = 25, zoom = 1 } = this.view || {};
    const a = THREE.MathUtils.degToRad(az), e = THREE.MathUtils.degToRad(el), dz = d / zoom;
    this.camera.position.set(dz * Math.cos(e) * Math.sin(a), dz * Math.sin(e), dz * Math.cos(e) * Math.cos(a)).add(center);
    this.camera.near = d / 100;
    this.camera.far = d * 10;
    this.camera.updateProjectionMatrix();
    this.camera.up.set(0, 1, 0);
    this.mesh.rotation.set(0, 0, 0);
    this.controls.target.copy(center);
    this.controls.minDistance = d / 20;
    this.controls.maxDistance = d * 5;
    this.camera.lookAt(center);
    this.controls.update();
  }

  // keep the whole model in view, from where the camera looks now (for parts that move far)
  follow() {
    this.mesh.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.mesh);
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2;
    const vfov = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const hfov = Math.atan(Math.tan(vfov) * this.camera.aspect);
    const d = r / Math.sin(Math.min(vfov, hfov)) * 1.05 / ((this.view || {}).zoom || 1);
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    this.controls.target.copy(c);
    this.camera.position.copy(c).addScaledVector(dir, d);
    this.camera.far = Math.max(this.camera.far, d * 10);
    this.camera.updateProjectionMatrix();
    this.controls.maxDistance = Math.max(this.controls.maxDistance, d * 5);
    this.controls.update();
  }

  // kind: 'original' | 'solid'
  setColor(kind, value) {
    this.colorMode = { kind, value };
    this.applyColor();
  }

  // the moving part: turned by deg degrees about the axis, and lifted by lift
  setTurn(deg, lift = 0) {
    this.pivot.rotation.y = THREE.MathUtils.degToRad(deg);
    this.pivot.position.y = (this.mesh.geometry.userData.axis || { y: 0 }).y + lift;
  }

  // the parts: each moved by its own vector [x, y, z]
  // each entry: a translation [x, y, z], or { t: [x, y, z], turn: { center, axis, angle } }, where the
  // turn (about an axis through center, in the file's frame) comes first and then the translation
  setOffsets(list) {
    const shift = this.mesh.geometry.userData.shift || new THREE.Vector3();
    this.partMeshes.forEach((m, i) => {
      const o = list[i] || [0, 0, 0];
      if (Array.isArray(o)) { m.position.set(...o); m.quaternion.identity(); return; }
      m.quaternion.identity(); m.position.set(...o.t);
      if (o.turn) {
        const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...o.turn.axis).normalize(), o.turn.angle);
        const c = new THREE.Vector3(...o.turn.center).sub(shift);
        m.quaternion.copy(q);
        m.position.add(c.clone().sub(c.clone().applyQuaternion(q)));
      }
    });
  }

  applyColor() {
    const g = this.mesh.geometry;
    if (!g.getAttribute('position')) return;  // nothing loaded yet
    let { kind, value } = this.colorMode;
    if (kind === 'original' && !g.userData.original) kind = 'solid', value = value || '#d9a441';
    if (kind === 'original') {
      g.setAttribute('color', g.userData.original);
      for (const x of [g.userData.moving, ...(g.userData.parts || [])])
        if (x && x.userData.original) x.setAttribute('color', x.userData.original);
      for (const m of [this.material, this.glass]) { m.vertexColors = true; m.color.set(0xffffff); }
      this.glass.opacity = 1;                 // the alpha is in the colors
    } else {
      for (const m of [this.material, this.glass]) { m.vertexColors = false; m.color.set(value); }
      this.glass.opacity = 0.3;
    }
    this.material.needsUpdate = true;
    this.glass.needsUpdate = true;
  }

  set autoRotate(on) { this._autoRotate = on; }
  get autoRotate() { return this._autoRotate; }
}
