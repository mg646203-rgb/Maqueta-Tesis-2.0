// Escena 3D del recinto (cancha, cerco, acceso con puerta pivotada, focos,
// caseta del lector QR y marcador). No contiene lógica de negocio: solo expone
// funciones para mover la puerta, cambiar las luces y actualizar el marcador.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export function createScene(host) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x091722);
  scene.fog = new THREE.Fog(0x091722, 35, 85);

  const camera = new THREE.PerspectiveCamera(42, host.clientWidth / host.clientHeight, 0.1, 200);
  camera.position.set(23, 20, 27);
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(host.clientWidth, host.clientHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  host.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI / 2.05;
  controls.minDistance = 8;
  controls.maxDistance = 55;

  scene.add(new THREE.HemisphereLight(0xb8d8e8, 0x263b2c, 2));
  const sun = new THREE.DirectionalLight(0xffffff, 2.1);
  sun.position.set(-12, 25, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  scene.add(sun);

  const mat = (color, roughness = 0.8, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  function box(w, h, d, m, x, y, z, parent = scene) {
    const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    o.position.set(x, y, z);
    o.castShadow = true;
    o.receiveShadow = true;
    parent.add(o);
    return o;
  }

  // Terreno, césped y líneas
  box(48, 0.35, 36, mat(0x263b35), 0, -0.35, 0);
  box(32, 0.12, 20, mat(0x287b42), 0, -0.08, 0);
  for (let i = 0; i < 8; i += 1) box(4, 0.012, 20, mat(i % 2 ? 0x2c8548 : 0x26763e), -14 + i * 4, -0.012, 0);
  const white = mat(0xeaf2e8, 0.65);
  box(0.12, 0.025, 19.6, white, 0, 0, 0);
  box(31.7, 0.025, 0.12, white, 0, 0, 9.8);
  box(31.7, 0.025, 0.12, white, 0, 0, -9.8);
  box(0.12, 0.025, 19.6, white, -15.9, 0, 0);
  box(0.12, 0.025, 19.6, white, 15.9, 0, 0);
  const circle = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.055, 8, 64), white);
  circle.rotation.x = Math.PI / 2;
  circle.position.y = 0.02;
  scene.add(circle);

  // Arcos: en los extremos de la cancha (líneas de fondo en x = ±15,9),
  // centrados en el ancho y con la red hacia afuera.
  function goal(x) {
    const g = new THREE.Group();
    const frame = mat(0xf0f4ed, 0.45, 0.2);
    box(0.13, 2.1, 0.13, frame, x, 1.05, -1.5, g);
    box(0.13, 2.1, 0.13, frame, x, 1.05, 1.5, g);
    box(0.13, 0.13, 3.1, frame, x, 2.1, 0, g);
    const net = new THREE.Mesh(
      new THREE.BoxGeometry(0.8, 2, 3),
      new THREE.MeshBasicMaterial({ color: 0xd5e1df, wireframe: true, transparent: true, opacity: 0.28 })
    );
    net.position.set(x + Math.sign(x) * 0.4, 1, 0);
    g.add(net);
    scene.add(g);
  }
  goal(-15.85);
  goal(15.85);

  // Cerco perimetral con vano de acceso (x = -17, z entre 7 y 10.2)
  const GATE_Z0 = 7;
  const GATE_Z1 = 10.2;
  const fenceMat = mat(0x60747b, 0.6, 0.55);
  for (let x = -17; x <= 17; x += 2) for (const z of [-11.3, 11.3]) box(0.12, 2.6, 0.12, fenceMat, x, 1.25, z);
  for (let z = -11; z <= 11; z += 2) {
    for (const x of [-17, 17]) {
      if (x === -17 && z > GATE_Z0 && z < GATE_Z1) continue;
      box(0.12, 2.6, 0.12, fenceMat, x, 1.25, z);
    }
  }
  box(0.2, 2.9, 0.2, fenceMat, -17, 1.4, GATE_Z0);
  box(0.2, 2.9, 0.2, fenceMat, -17, 1.4, GATE_Z1 + 0.08);
  const meshMat = new THREE.MeshBasicMaterial({ color: 0x9bb2b8, wireframe: true, transparent: true, opacity: 0.17 });
  for (const z of [-11.3, 11.3]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(34, 2.5, 0.025), meshMat);
    m.position.set(0, 1.25, z);
    scene.add(m);
  }
  const meshSide = (x, z0, z1) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.025, 2.5, z1 - z0), meshMat);
    m.position.set(x, 1.25, (z0 + z1) / 2);
    scene.add(m);
  };
  meshSide(17, -11.3, 11.3);
  meshSide(-17, -11.3, GATE_Z0);
  meshSide(-17, GATE_Z1 + 0.08, 11.3);

  // Puerta pivotada: cerrada bloquea el vano; abierta gira 90° hacia afuera.
  const gatePivot = new THREE.Group();
  gatePivot.position.set(-17, 0, GATE_Z0);
  scene.add(gatePivot);
  const gateMetal = mat(0x9caeb5, 0.35, 0.65);
  box(0.16, 0.16, 3.2, gateMetal, 0, 1.05, 1.6, gatePivot);
  box(0.12, 0.12, 3.2, gateMetal, 0, 2.05, 1.6, gatePivot);
  for (let i = 0; i <= 8; i += 1) box(0.07, 2.1, 0.07, mat(0x82969d, 0.4, 0.5), 0, 1.05, i * 0.4, gatePivot);
  box(0.1, 0.45, 0.1, mat(0xf0c64b, 0.4, 0.3), 0, 1.3, 3.05, gatePivot);

  // Camino de acceso y caseta del lector QR
  box(7, 0.12, 3.4, mat(0x727d80), -20.5, -0.08, 8.6);
  box(1.1, 2, 0.75, mat(0x263d4a), -20, 1, 5.6);
  box(0.78, 0.65, 0.04, mat(0x10212c), -20, 1.35, 5.99);
  box(0.36, 0.36, 0.035, mat(0xe9f0ed), -20, 1.38, 6.03);
  const qrLed = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), new THREE.MeshBasicMaterial({ color: 0x3a4a52 }));
  qrLed.position.set(-20, 1.85, 6.0);
  scene.add(qrLed);
  const qrPattern = new THREE.Group();
  qrPattern.position.set(-20, 1.38, 6.06);
  scene.add(qrPattern);
  for (let i = 0; i < 5; i += 1) {
    for (let j = 0; j < 5; j += 1) {
      if ((i * j + i + j) % 3 !== 1) box(0.045, 0.045, 0.012, mat(0x15232a), -0.18 + i * 0.09, -0.18 + j * 0.09, 0, qrPattern);
    }
  }

  // Marcador con texto dinámico
  box(4.5, 1.35, 0.25, mat(0x172a36), 0, 2.4, -13);
  const scoreCanvas = document.createElement('canvas');
  scoreCanvas.width = 512;
  scoreCanvas.height = 128;
  const ctx = scoreCanvas.getContext('2d');
  const scoreTex = new THREE.CanvasTexture(scoreCanvas);
  scoreTex.colorSpace = THREE.SRGBColorSpace;
  const score = new THREE.Mesh(new THREE.PlaneGeometry(4.15, 0.92), new THREE.MeshBasicMaterial({ map: scoreTex }));
  score.position.set(0, 2.43, -12.86);
  scene.add(score);
  function setScoreboard(line2, color = '#eaf5f4') {
    ctx.fillStyle = '#0a1b25';
    ctx.fillRect(0, 0, 512, 128);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#7df0b0';
    ctx.font = 'bold 46px Arial';
    ctx.fillText('CANCHA SMART', 256, 52);
    ctx.fillStyle = color;
    ctx.font = 'bold 26px Arial';
    ctx.fillText(line2, 256, 96);
    scoreTex.needsUpdate = true;
  }
  setScoreboard('CANCHA DISPONIBLE', '#91a8b5');

  // Torres de iluminación (5 focos por torre)
  const lamps = [];
  function floodlight(x, z) {
    box(0.22, 9, 0.22, mat(0x647780, 0.4, 0.7), x, 4.5, z);
    box(1.8, 0.22, 0.55, mat(0x465d67, 0.4, 0.65), x, 9, z);
    for (let i = -2; i <= 2; i += 1) {
      const bulb = box(0.24, 0.12, 0.08, mat(0x657078, 0.25, 0.1), x + i * 0.3, 8.88, z - 0.2);
      const glow = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8), new THREE.MeshBasicMaterial({ color: 0x555b60 }));
      glow.position.set(x + i * 0.3, 8.85, z - 0.26);
      scene.add(glow);
      const light = new THREE.SpotLight(0xffe8b0, 0, 28, Math.PI / 3, 0.5, 1.4);
      light.position.set(x + i * 0.3, 8.7, z);
      light.target.position.set(x * 0.55, 0, z * 0.45);
      scene.add(light, light.target);
      lamps.push({ light, glow, bulb });
    }
  }
  floodlight(-18, -8);
  floodlight(-18, 8);
  floodlight(18, -8);
  floodlight(18, 8);

  // Decoración: árboles, banca y tribuna
  const trunk = mat(0x60452e);
  const leaf = mat(0x245b3c);
  for (const [x, z] of [[-22, -12], [-23, 0], [22, -13], [23, 0], [22, 13]]) {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 1.8, 8), trunk);
    t.position.set(x, 0.8, z);
    scene.add(t);
    const l = new THREE.Mesh(new THREE.SphereGeometry(1.05, 12, 10), leaf);
    l.position.set(x, 2.1, z);
    l.scale.set(1, 1.15, 1);
    l.castShadow = true;
    scene.add(l);
  }
  const standBase = mat(0x344c5b, 0.8, 0.15);
  const seatBlue = mat(0x24617b, 0.65, 0.1);
  for (let row = 0; row < 3; row += 1) {
    const y = 0.35 + row * 0.42;
    const z = 14.1 + row * 0.72;
    box(19, 0.42, 1.05, standBase, 0, y, z);
    for (let col = 0; col < 24; col += 1) box(0.58, 0.2, 0.42, seatBlue, -8.8 + col * 0.77, y + 0.3, z - 0.12);
  }
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), mat(0x101f29));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.56;
  ground.receiveShadow = true;
  scene.add(ground);

  // ---- API de la escena ----
  let doorAnim = null;
  function setDoor(open) {
    doorAnim = { from: gatePivot.rotation.y, to: open ? -Math.PI / 2 : 0, start: performance.now(), duration: 850 };
  }
  function setLights(on) {
    lamps.forEach((o) => {
      o.light.intensity = on ? 5.5 : 0;
      o.glow.material.color.set(on ? 0xfff0bd : 0x555b60);
      o.bulb.material.color.set(on ? 0xffe6a0 : 0x657078);
    });
  }
  let ledTimer = null;
  function flashReader(color) {
    clearTimeout(ledTimer);
    qrLed.material.color.set(color);
    ledTimer = setTimeout(() => qrLed.material.color.set(0x3a4a52), 1800);
  }
  function cameraTo(pos, target) {
    camera.position.set(...pos);
    controls.target.set(...target);
    controls.update();
  }

  function animate(now) {
    requestAnimationFrame(animate);
    if (doorAnim) {
      const t = Math.min(1, (now - doorAnim.start) / doorAnim.duration);
      const e = t * t * (3 - 2 * t);
      gatePivot.rotation.y = doorAnim.from + (doorAnim.to - doorAnim.from) * e;
      if (t >= 1) doorAnim = null;
    }
    controls.update();
    renderer.render(scene, camera);
  }
  requestAnimationFrame(animate);

  new ResizeObserver(() => {
    camera.aspect = host.clientWidth / host.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(host.clientWidth, host.clientHeight);
  }).observe(host);

  return { setDoor, setLights, flashReader, setScoreboard, cameraTo };
}
