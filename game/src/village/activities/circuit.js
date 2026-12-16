import * as THREE from 'three';
import { action, node, status } from './ui.js';

// Pixel pennant faces the camera even when the walker orbits the course.
// One shared texture; redraw only at a checkpoint, not on every step.
const digits = [
  ['010', '110', '010', '010', '111'],
  ['111', '001', '111', '100', '111'],
  ['111', '001', '111', '001', '111'],
];
function number(texture, index) {
  const data = texture.image.data;
  for (let y = 0; y < 12; y++) for (let x = 0; x < 9; x++) {
    const edge = Math.min(x, 8 - x, y, 11 - y, y - 3 + Math.min(x, 8 - x));
    const ink = digits[index][8 - y]?.[x - 3] === '1';
    if (edge < 0) continue;
    data.set(!edge || ink ? [44, 25, 40, 255] : [255, 208, 72, 255], (y * 9 + x) * 4);
  }
  texture.needsUpdate = true;
}

function beacon(scene, district, reducedMotion) {
  const marker = new THREE.Group();
  marker.name = 'Brook circuit';
  const gold = new THREE.MeshBasicMaterial({ color: 0xffcc43, fog: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.12, 1.3, 8), gold);
  ring.rotation.x = -Math.PI / 2;
  const map = new THREE.DataTexture(new Uint8Array(9 * 12 * 4), 9, 12);
  map.colorSpace = THREE.SRGBColorSpace;
  const badge = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, depthWrite: false, fog: false }));
  badge.renderOrder = 10;
  badge.scale.set(0.86, 1.15, 1);
  marker.add(ring, badge);

  // A chevron just ahead of the walker still points to off-screen turns.
  const shape = new THREE.Shape();
  shape.moveTo(-0.48, 0.32);
  shape.lineTo(0, -0.18);
  shape.lineTo(0.48, 0.32);
  shape.lineTo(0.48, 0.02);
  shape.lineTo(0, -0.48);
  shape.lineTo(-0.48, 0.02);
  const arrow = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), gold);
  scene.add(marker, arrow);

  return {
    move(point, index) {
      marker.position.set(point.x, district.height(point.x, point.z) + 0.06, point.z);
      number(map, index);
    },
    update(pose, time) {
      badge.position.y = 2.35 + (reducedMotion ? 0 : 0.08 * Math.sin(time / 240));
      const dx = marker.position.x - pose.x, dz = marker.position.z - pose.z;
      const distance = Math.hypot(dx, dz);
      arrow.visible = distance > 2.5;
      if (arrow.visible) {
        const x = pose.x + dx / distance * 1.55, z = pose.z + dz / distance * 1.55;
        arrow.position.set(x, district.height(x, z) + 0.1, z);
        arrow.rotation.y = Math.atan2(dx, dz);
      }
      return distance;
    },
    dispose() {
      scene.remove(marker, arrow);
      map.dispose();
      badge.material.dispose();
      ring.geometry.dispose();
      arrow.geometry.dispose();
      gold.dispose();
    },
  };
}

export function startCircuit({ root, scene, district, venue, pose, audience, now, reducedMotion, cancel, finish, notify }) {
  const square = { x: venue.x < 0 ? -3 : 3, z: 0 };
  const route = [square, district.bridges[0], venue];
  const stops = ['Square', 'Bridge', 'Guild'];
  const cue = node('div', 'box va-run');
  const next = status(''), clock = node('span', 'va-time');
  cue.append(next, clock, action('Leave run', cancel), audience);
  root.append(cue);
  const start = Math.ceil((now() + 500) / 5000) * 5000;
  const sign = beacon(scene, district, reducedMotion);
  let index = 0, x = pose.x, z = pose.z;
  sign.move(route[index], index);
  function update(player) {
    const time = now(), elapsed = time - start;
    // Movement is capped at 0.4 cells per frame on foot. A discontinuity
    // can't collect the checkpoint, even if it lands inside the ring.
    if (Math.hypot(player.x - x, player.z - z) > 1.5 ||
      (elapsed < 0 && Math.hypot(player.x - pose.x, player.z - pose.z) > 0.85)) {
      cancel();
      notify(elapsed < 0 ? 'False start. Join again at the Guild.' : 'Run ended.');
      return;
    }
    x = player.x;
    z = player.z;
    let distance = sign.update(player, time);
    if (elapsed >= 0 && distance <= 1.3) {
      index++;
      if (index === route.length) {
        const ms = Math.max(1, Math.round(elapsed));
        cancel();
        finish('race', { ms });
        notify('Brook circuit · ' + (ms / 1000).toFixed(2) + 's');
        return;
      }
      sign.move(route[index], index);
      distance = sign.update(player, time);
    }
    const go = elapsed < 1000 ? 'Go! ' : '';
    const text = elapsed < 0 ? 'Hold here' : `${go}${index + 1}/3 · ${stops[index]} · ${Math.ceil(distance)} steps`;
    const timer = elapsed < 0 ? `Start in ${Math.ceil(-elapsed / 1000)}s` : (elapsed / 1000).toFixed(1) + 's';
    if (next.textContent !== text) next.textContent = text;
    if (clock.textContent !== timer) clock.textContent = timer;
  }
  update(pose);
  return {
    update,
    dispose() {
      cue.remove();
      sign.dispose();
    },
  };
}
