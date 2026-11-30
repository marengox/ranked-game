// Fallback environment: a plain disc and a light. Shows the stage contract every theme fills in.
// It follows the Sky (setSky: daylight dims or brightens the light and the backdrop, weather dims and fogs it), as a model for the others.
import { combatLayout, PLINTH } from './combat.js';

export function createEnvironment({ THREE, scene, sky }) {
  const root = new THREE.Group();
  const ground = new THREE.Mesh(new THREE.CylinderGeometry(9, 9.5, 0.5, 32), new THREE.MeshStandardMaterial({ color: 0x4a4458 }));
  ground.position.y = -0.25;
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(4, 8, 6);
  const hemi = new THREE.HemisphereLight(0xdde4ff, 0x302838, 1.6);
  root.add(ground, hemi, sun);
  // the stage contract (docs/ranked-game.md "Environment module"): the boss at the middle, a plain plinth per place in its own group (the scene moves them)
  const LAYOUT = combatLayout({ x: 0, z: 0, boss: 0 });
  const plinths = LAYOUT.plinths.map((p) => {
    const g = new THREE.Group(), box = new THREE.Mesh(new THREE.BoxGeometry(PLINTH.w, p.h, PLINTH.d), new THREE.MeshStandardMaterial({ color: 0x6a6280 }));
    box.position.y = p.h / 2; g.add(box); g.position.set(p.x, 0, p.z); root.add(g); return g;
  });
  const NIGHT = new THREE.Color(0x1a1424), DAY = new THREE.Color(0x9cc2e6), GLOOM = new THREE.Color(0x707884);
  const WARM = new THREE.Color(0xffc890), WHITE = new THREE.Color(0xffffff);
  const bg = new THREE.Color(), tmp = new THREE.Color();
  const env = {
    root,
    background: 0x1a1424,
    stage: {
      players: LAYOUT.players, plinths,
      boss: LAYOUT.boss,
      camera: { target: { x: 0, y: 1.4, z: 0 }, distance: 15, polar: 1.0, minDistance: 8, maxDistance: 20, minPolar: 0.6, maxPolar: 1.4, minAzimuth: -1.2, maxAzimuth: 1.2 },
    },
    setSky(s) {
      const d = s.daylight, wet = s.weather === 'clear' ? 0 : s.intensity * (s.weather === 'cloudy' ? 0.5 : 1);
      bg.copy(NIGHT).lerp(DAY, d).lerp(tmp.copy(GLOOM).multiplyScalar(0.25 + 0.75 * d), wet * 0.6);
      if (scene?.background?.isColor) scene.background.copy(bg);
      hemi.intensity = (0.7 + 1.1 * d) * (1 - 0.3 * wet);
      sun.intensity = (0.3 + 1.3 * d) * (1 - 0.6 * wet);
      sun.color.copy(WHITE).lerp(WARM, s.phase === 'dawn' || s.phase === 'dusk' ? 0.8 : 0);
      if (scene) scene.fog = s.weather === 'fog' || s.weather === 'rain' || s.weather === 'snow' || s.weather === 'storm' ? new THREE.Fog(bg.clone(), 8, 34 - 22 * s.intensity * (s.weather === 'fog' ? 1 : 0.5)) : null;
    },
    setColorScheme(scheme) { env.setSky({ phase: scheme === 'light' ? 'day' : 'night', daylight: scheme === 'light' ? 1 : 0, weather: 'clear', intensity: 0, scheme }); },
    update() {},
    dispose() { root.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); },
  };
  return env;
}
