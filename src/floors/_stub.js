import * as THREE from 'three';
import { World } from '../core/world.js';
import { createLanding } from '../core/landing.js';
import { skyDome } from './common.js';

/** Placeholder environment used until a floor is built. */
export function stubFloor(meta, ctx, { top = 0x1a3a6a, horizon = 0x8fa8c8, ground = 0x3a3a3a } = {}) {
  const world = new World(meta.id, { movement: 'walk', exposure: 1, bounds: 60 });
  world.add(skyDome({ top: new THREE.Color(top), horizon: new THREE.Color(horizon), bottom: new THREE.Color(ground) }));
  const g = new THREE.Mesh(new THREE.CircleGeometry(80, 48), new THREE.MeshStandardMaterial({ color: ground, roughness: 0.9 }));
  g.rotation.x = -Math.PI / 2; g.receiveShadow = true;
  world.add(g);
  const sun = new THREE.DirectionalLight(0xffffff, 2.5); sun.position.set(10, 20, -5);
  world.add(sun, new THREE.HemisphereLight(0xbcd4ff, 0x404040, 0.8));
  for (let i = 0; i < 30; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1 + Math.random() * 4, 1), new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(Math.random(), 0.4, 0.5) }));
    const a = Math.random() * Math.PI * 2, r = 6 + Math.random() * 30;
    m.position.set(Math.cos(a) * r, m.geometry.parameters.height / 2, Math.sin(a) * r - 5);
    world.add(m);
  }
  world.landing = createLanding(world, new THREE.Matrix4(), { label: meta.label });
  ctx.audio.registerWorld(world, {});
  return world;
}
