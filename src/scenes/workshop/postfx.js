import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// 電腦預覽的後製鏈:Render → GTAO(環境遮蔽)→ 輕微 Bloom → Output(ACES + sRGB)。
// VR 模式完全不使用後製(直接 renderer.render),Bloom 與 SSAO 都關閉。
export function createPostFX(renderer, scene, camera) {
  const w = innerWidth, h = innerHeight;
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const gtao = new GTAOPass(scene, camera, w, h);
  gtao.updateGtaoMaterial({ radius: 0.35, distanceExponent: 1.5, thickness: 1.0, scale: 1.0, samples: 16 });
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
  gtao.blendIntensity = 0.9;
  composer.addPass(gtao);
  // 景深模糊(Bokeh)已拿掉(使用者回饋:電腦版畫面不要模糊)
  // 門檻 1.4(線性 HDR 值):只有燈具自發光與強烈高光會發亮,窗光照到的地板不會泛光
  const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.28, 0.45, 1.4);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  let allowed = true;
  return {
    composer, gtao, bloom,
    get active() { return allowed && !renderer.xr.isPresenting; },
    setAllowed(v) { allowed = v; },
    /** 景深已拿掉;保留介面給 views.js 呼叫。 */
    setDof() {},
    update() {},
    setSize(W, H) { composer.setSize(W, H); gtao.setSize(W, H); bloom.setSize(W, H); },
    render() { composer.render(); },
    dispose() { composer.dispose(); gtao.dispose(); bloom.dispose(); },
  };
}
