import * as THREE from 'three';
import type { SkinId } from '../core/meta';
import { World } from '../core/world';
import { Particles } from './Particles';
import { Shockwaves } from './Shockwaves';
import { WarlockView } from './WarlockView';

/**
 * Renders 3D warlock portraits (one per skin) into data URLs for the wardrobe UI.
 * Uses its own small offscreen WebGL context, created lazily and released after use.
 */
export class PortraitRenderer {
  private readonly cache = new Map<string, string>();

  render(skins: readonly SkinId[], colorIndex: number, size = 220): Map<SkinId, string> {
    const out = new Map<SkinId, string>();
    const todo = skins.filter((s) => !this.cache.has(`${s}:${colorIndex}`));
    if (todo.length) {
      const canvas = document.createElement('canvas');
      const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
      renderer.setPixelRatio(1);
      renderer.setSize(size, size, false);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      const scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(new THREE.Color(0.35, 0.42, 0.75), new THREE.Color(1.0, 0.38, 0.1), 1.5));
      const key = new THREE.DirectionalLight(new THREE.Color(0.8, 0.85, 1.0), 2.2);
      key.position.set(4, 6, 5);
      scene.add(key);
      const rim = new THREE.DirectionalLight(new THREE.Color(1.0, 0.5, 0.2), 2.4);
      rim.position.set(-5, 2, -4);
      scene.add(rim);
      const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
      const camPos = new THREE.Vector3(6.2, 3.4, 4.0);
      camera.position.copy(camPos);
      camera.lookAt(0, 2.15, 0);
      const particles = new Particles(64);
      const waves = new Shockwaves();
      const facing = Math.atan2(camPos.z, camPos.x) + 0.35;
      for (const skin of todo) {
        const w = new World({ seed: 1, count: 1, humanId: 0 }).warlocks[0]!;
        w.skin = skin;
        w.colorIndex = colorIndex;
        const v = new WarlockView(w, particles, waves);
        scene.add(v.root);
        for (let i = 0; i < 10; i++) v.update(w, 0, 0, facing, 1 / 30, 0.8 + i / 30, true);
        renderer.render(scene, camera);
        this.cache.set(`${skin}:${colorIndex}`, canvas.toDataURL('image/png'));
        scene.remove(v.root);
        v.dispose();
      }
      renderer.dispose();
      renderer.forceContextLoss();
    }
    for (const s of skins) out.set(s, this.cache.get(`${s}:${colorIndex}`)!);
    return out;
  }
}
