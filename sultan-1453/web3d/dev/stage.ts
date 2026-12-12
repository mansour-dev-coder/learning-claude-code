// Dev harness: a few rigged courtiers on a plain stage, for checking dress, poses and bows.
import * as THREE from 'three';
import { loadCourt, applySky } from '../../src/client3d/assets';
import { setCourtRig, createActor, type Act } from '../../src/client3d/palace/actors';
import type { Dress } from '../../src/client3d/palace/people';

(async () => {
  const r = new THREE.WebGLRenderer({ antialias: true });
  r.setSize(innerWidth, innerHeight); r.shadowMap.enabled = true; r.toneMapping = THREE.ACESFilmicToneMapping;
  document.body.append(r.domElement);
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 0.1, 100);
  const q = new URLSearchParams(location.search);
  const view = q.get('view') ?? 'front';
  if (view === 'side') cam.position.set(6, 1.4, 0.5); else if (view === 'close') cam.position.set(-1.5, 1.6, 2.2); else cam.position.set(0, 1.5, 6.5);
  cam.lookAt(view === 'close' ? -1.5 : 0, view === 'close' ? 1.4 : 1.0, 0);
  scene.add(new THREE.HemisphereLight('#fff', '#665', 1.2));
  const sun = new THREE.DirectionalLight('#ffe8c8', 2.5); sun.position.set(3, 6, 5); sun.castShadow = true; scene.add(sun);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#8a7f70' })); floor.receiveShadow = true; scene.add(floor);
  await applySky(r, scene);
  setCourtRig(await loadCourt());
  const cast: [Dress, Act, boolean][] = [['vizier', 'idle', false], ['agha', 'talk', false], ['sultan', 'sit', false], ['scholar', 'idle', true], ['lady', 'walk', false]];
  const actors = cast.map(([d, act, bow], i) => {
    const a = createActor(d); a.obj.position.x = (i - 2) * 1.3; scene.add(a.obj); a.set(act);
    if (bow) setTimeout(() => a.bow(), 600);
    return a;
  });
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.45, 0.5), new THREE.MeshStandardMaterial({ color: '#7a2a20' })); seat.position.set(0, 0.225, -0.15); scene.add(seat);
  const clock = new THREE.Clock();
  (window as any).ready = true;
  const loop = () => { requestAnimationFrame(loop); const dt = Math.min(0.05, clock.getDelta()); for (const a of actors) a.update(dt, clock.elapsedTime); r.render(scene, cam); };
  loop();
})();
