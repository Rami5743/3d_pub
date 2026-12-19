// The 3D viewer: one model at a time, orbit controls, color modes.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

const loader = new GLTFLoader();
const cache = new Map();

function loadGeometry(url) {
  if (!cache.has(url)) {
    cache.set(url, loader.loadAsync(url).then(gltf => {
      let mesh = null;
      gltf.scene.traverse(o => { if (o.isMesh && !mesh) mesh = o; });
      const src = mesh.geometry;
      const hasColor = !!src.getAttribute('color');
      // flat where the surface folds sharply, smooth elsewhere
      const g = toCreasedNormals(src, Math.PI / 6);
      g.computeBoundingBox();
      g.computeBoundingSphere();
      const c = g.boundingSphere.center.clone();
      g.translate(-c.x, -c.y, -c.z);
      g.computeBoundingBox();
      g.computeBoundingSphere();
      if (hasColor) g.userData.original = g.getAttribute('color').clone();
      return g;
    }));
  }
  return cache.get(url);
}

// Colors of the height gradient, bottom to top.
const RAMP = ['#2c3e91', '#2a8fbd', '#4fb38a', '#e3c44b', '#d9663a'].map(c => new THREE.Color(c));

function heightColors(g) {
  const pos = g.getAttribute('position');
  const { min, max } = g.boundingBox;
  const h = max.y - min.y || 1;
  const a = new Float32Array(pos.count * 3);
  const col = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) - min.y) / h * (RAMP.length - 1);
    const k = Math.min(RAMP.length - 2, Math.floor(t));
    col.copy(RAMP[k]).lerp(RAMP[k + 1], t - k);
    a[3 * i] = col.r; a[3 * i + 1] = col.g; a[3 * i + 2] = col.b;
  }
  return new THREE.BufferAttribute(a, 3);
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
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.scene.add(this.mesh);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.autoRotate = autoRotate;
    this.controls.autoRotateSpeed = 1.2;

    this.colorMode = { kind: 'solid', value: '#d9a441' };
    new ResizeObserver(() => this.resize()).observe(el);
    this.resize();
    const tick = () => { this.controls.update(); this.renderer.render(this.scene, this.camera); this.raf = requestAnimationFrame(tick); };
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
  }

  async load(url) {
    this.el.classList.add('loading');
    try {
      const g = await loadGeometry(url);
      this.mesh.geometry = g;
      this.hasOriginalColors = !!g.userData.original;
      this.applyColor();
      this.frame();
    } finally {
      this.el.classList.remove('loading');
    }
  }

  frame() {
    const r = this.mesh.geometry.boundingSphere.radius;
    // fit the bounding sphere in the narrower of the two fields of view
    const vfov = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const hfov = Math.atan(Math.tan(vfov) * this.camera.aspect);
    const d = r / Math.sin(Math.min(vfov, hfov)) * 1.05;
    // direction of the camera: azimuth and elevation in degrees
    const { az = 37, el = 25, zoom = 1 } = this.view || {};
    const a = THREE.MathUtils.degToRad(az), e = THREE.MathUtils.degToRad(el), dz = d / zoom;
    this.camera.position.set(dz * Math.cos(e) * Math.sin(a), dz * Math.sin(e), dz * Math.cos(e) * Math.cos(a));
    this.camera.near = d / 100;
    this.camera.far = d * 10;
    this.camera.updateProjectionMatrix();
    this.controls.target.set(0, 0, 0);
    this.controls.update();
  }

  // kind: 'original' | 'solid' | 'height'
  setColor(kind, value) {
    this.colorMode = { kind, value };
    this.applyColor();
  }

  applyColor() {
    const g = this.mesh.geometry;
    if (!g.getAttribute('position')) return;  // nothing loaded yet
    let { kind, value } = this.colorMode;
    if (kind === 'original' && !g.userData.original) kind = 'solid', value = value || '#d9a441';
    if (kind === 'original') {
      g.setAttribute('color', g.userData.original);
      this.material.vertexColors = true;
      this.material.color.set(0xffffff);
    } else if (kind === 'height') {
      if (!g.userData.height) g.userData.height = heightColors(g);
      g.setAttribute('color', g.userData.height);
      this.material.vertexColors = true;
      this.material.color.set(0xffffff);
    } else {
      this.material.vertexColors = false;
      this.material.color.set(value);
    }
    this.material.needsUpdate = true;
  }

  set autoRotate(on) { this.controls.autoRotate = on; }
  get autoRotate() { return this.controls.autoRotate; }
}
