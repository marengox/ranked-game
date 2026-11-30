// Dev page: /pages/env.html?theme=haunted&scheme=dark|light[&az=0.6&pol=1.1&dist=12][&sky=dusk&weather=rain&intensity=0.8]. Orbit one environment with stand-in
// billboards on its stage spots (3 players, 1 boss), at the real world scale.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createEnvironment, hasEnvironment } from './index.js';
import { THEMES } from '../game/world.js';
import { VOXEL, BOSS_VOXEL } from '../voxel/contract.js';
import { previewSky, skyForScheme } from '../game/sky.js';

const q = new URLSearchParams(location.search);
const theme = THEMES[q.get('theme')] ? q.get('theme') : 'haunted';
// ?sky=night|dawn|day|dusk&daylight=0..1&weather=clear|cloudy|rain|snow|fog|storm&intensity=0..1 (docs/ranked-game.md "Sky"); ?scheme=dark|light alone means night / day
const forced = previewSky(q), sky = forced?.sky ?? skyForScheme(q.get('scheme') === 'light' ? 'light' : 'dark', forced?.weather), scheme = sky.scheme;
const link = (over, label, current) => { const p = new URLSearchParams(q); p.set('theme', theme); for (const [k, v] of Object.entries(over)) v == null ? p.delete(k) : p.set(k, v); return `<a href="?${p}"${current ? ' style="font-weight:700"' : ''}>${label}</a>`; };
document.getElementById('bar').innerHTML = Object.keys(THEMES).map((x) => link({ theme: x }, x + (hasEnvironment(x) ? '' : ' (placeholder)'), x === theme)).join(' ')
  + ' · ' + ['night', 'dawn', 'day', 'dusk'].map((p) => link({ sky: p, scheme: null }, p, sky.phase === p)).join(' ')
  + ' · ' + ['clear', 'cloudy', 'rain', 'snow', 'fog', 'storm'].map((w) => link({ weather: w, intensity: w === 'clear' ? null : (q.get('intensity') ?? '0.7') }, w, sky.weather === w)).join(' ');

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 200);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const env = createEnvironment(theme, { THREE, renderer, scene, camera, colorScheme: scheme, sky, reducedMotion, quality: 'high' });
scene.add(env.root);
if (env.background != null) scene.background = new THREE.Color(env.background);
const takeFog = () => { if (env.fog !== undefined) scene.fog = env.fog ?? null; }; // an env may replace its fog object when the sky changes
takeFog();
if (env.setSky) env.setSky(sky); else env.setColorScheme?.(scheme);
takeFog();

const stand = (w, h, color, pos) => {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85 }));
  m.position.set(pos.x, pos.y + h / 2, pos.z); scene.add(m); return m;
};
const boards = [
  ...env.stage.players.map((p, i) => stand(48 * VOXEL * 0.6, 64 * VOXEL * 0.85, [0xe2622a, 0x8664e2, 0x4aaa66][i], p)),
  stand(48 * BOSS_VOXEL, 48 * BOSS_VOXEL, 0xff6a8c, env.stage.boss),
];

const c = env.stage.camera, controls = new OrbitControls(camera, canvas);
controls.target.set(c.target.x, c.target.y, c.target.z);
// ?az=<radians around y, 0 = default front>&pol=<radians from straight up>&dist=<units> for screenshots from other angles
const az = Number(q.get('az') ?? 0), pol = Number(q.get('pol') ?? c.polar ?? Math.PI / 2 - 0.35), dist = Number(q.get('dist') ?? c.distance);
camera.position.set(c.target.x + Math.sin(pol) * Math.sin(az) * dist, c.target.y + Math.cos(pol) * dist, c.target.z + Math.sin(pol) * Math.cos(az) * dist);
Object.assign(controls, { minDistance: c.minDistance, maxDistance: c.maxDistance, minPolarAngle: c.minPolar, maxPolarAngle: c.maxPolar, enableDamping: true });
if (c.minAzimuth != null) Object.assign(controls, { minAzimuthAngle: c.minAzimuth, maxAzimuthAngle: c.maxAzimuth });

const resize = () => { const w = canvas.clientWidth, h = canvas.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); };
addEventListener('resize', resize); resize();
const start = performance.now();
let last = start;
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.1, (now - last) / 1000), t = (now - start) / 1000;
  last = now;
  env.update(dt, t);
  for (const b of boards) b.quaternion.copy(camera.quaternion);
  controls.update();
  renderer.render(scene, camera);
});
window.__env = { env, scene, camera, renderer };
