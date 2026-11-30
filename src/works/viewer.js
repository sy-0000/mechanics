// 小型作品預覽器(上傳頁、老師核准):教室風格的燈光(室內環境貼圖 + 暖色窗光 + 天光),滑鼠 / 手指拖曳旋轉。
// 也用來產生 512 × 512 的 WebP 縮圖。
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export function createViewer(canvas, { background = '#EDE7DA', autoRotate = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;
  const scene = new THREE.Scene(); scene.background = new THREE.Color(background);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = env; scene.environmentIntensity = 0.6;
  scene.add(new THREE.HemisphereLight('#FFF4E2', '#8C7B66', 0.9));
  const sun = new THREE.DirectionalLight('#FFE8C8', 2.0); sun.position.set(-1.2, 2, 1.4); scene.add(sun);
  const camera = new THREE.PerspectiveCamera(32, 1, 0.01, 50);
  const holder = new THREE.Group(); scene.add(holder);
  let obj = null, yaw = 0.6, pitch = 0.42, dist = 1, target = new THREE.Vector3(), raf = 0, spin = autoRotate;

  function frame() {
    const w = canvas.clientWidth || canvas.width, h = canvas.clientHeight || canvas.height;
    if (canvas.width !== Math.round(w * devicePixelRatio) || canvas.height !== Math.round(h * devicePixelRatio)) renderer.setSize(w, h, false);
    renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    camera.aspect = w / h; camera.updateProjectionMatrix();
    camera.position.set(target.x + dist * Math.cos(pitch) * Math.sin(yaw), target.y + dist * Math.sin(pitch), target.z + dist * Math.cos(pitch) * Math.cos(yaw));
    camera.lookAt(target);
    renderer.render(scene, camera);
  }
  /** 放一個物件(公尺);鏡頭自動對準包圍球。 */
  function setObject(o) {
    if (obj) holder.remove(obj);
    obj = o; if (!o) return frame();
    holder.add(o);
    const box = new THREE.Box3().setFromObject(o), sphere = box.getBoundingSphere(new THREE.Sphere());
    target.copy(sphere.center); dist = sphere.radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.08;
    frame();
  }
  // 拖曳旋轉
  let drag = null;
  canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY }; spin = false; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => { if (!drag) return; yaw -= (e.clientX - drag.x) * 0.01; pitch = THREE.MathUtils.clamp(pitch + (e.clientY - drag.y) * 0.01, -0.3, 1.3); drag = { x: e.clientX, y: e.clientY }; frame(); });
  canvas.addEventListener('pointerup', () => { drag = null; });
  const loop = () => { if (spin) { yaw += 0.006; frame(); } raf = requestAnimationFrame(loop); };
  raf = requestAnimationFrame(loop);

  /** 目前畫面存成 WebP(縮圖用)。 */
  async function snapshot(size = 512, quality = 0.85) {
    const prev = { w: canvas.style.width, h: canvas.style.height, s: spin };
    spin = false;
    const saveYaw = yaw, savePitch = pitch; yaw = 0.6; pitch = 0.42;
    renderer.setPixelRatio(1); renderer.setSize(size, size, false); camera.aspect = 1; camera.updateProjectionMatrix();
    camera.position.set(target.x + dist * Math.cos(pitch) * Math.sin(yaw), target.y + dist * Math.sin(pitch), target.z + dist * Math.cos(pitch) * Math.cos(yaw));
    camera.lookAt(target); renderer.render(scene, camera);
    const blob = await new Promise(r => canvas.toBlob(r, 'image/webp', quality));
    yaw = saveYaw; pitch = savePitch; spin = prev.s; canvas.style.width = prev.w; canvas.style.height = prev.h; frame();
    return blob;
  }
  return {
    setObject, frame, snapshot, renderer,
    dispose() { cancelAnimationFrame(raf); env.dispose(); pmrem.dispose(); renderer.dispose(); },
  };
}
