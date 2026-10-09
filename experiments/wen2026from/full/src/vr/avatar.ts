// Procedural embodied companion built from the predefined character's appearance.
import * as THREE from "three";
import type { Companion } from "../../shared/companions.ts";

export interface Avatar {
  group: THREE.Group;
  setSpeaking(on: boolean): void;
  pulseMouth(): void;
  update(t: number, lookAt: THREE.Vector3): void;
}

export function buildAvatar(c: Companion): Avatar {
  const a = c.appearance;
  const H = a.height;
  const mat = (color: string, rough = 0.8) => new THREE.MeshStandardMaterial({ color, roughness: rough });
  const skin = mat(a.skin, 0.6);
  const group = new THREE.Group();

  const legH = H * 0.47;
  const torsoH = H * 0.3;
  const headR = H * 0.065;

  // legs
  for (const x of [-0.09, 0.09]) {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, legH - 0.13, 6, 12), mat(a.bottom));
    leg.position.set(x * a.build, legH / 2, 0);
    group.add(leg);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.24), mat("#2a2420"));
    shoe.position.set(x * a.build, 0.03, 0.04);
    group.add(shoe);
  }

  // torso (breathes)
  const torso = new THREE.Group();
  torso.position.y = legH;
  group.add(torso);
  const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.16 * a.build, torsoH - 0.12, 8, 16), mat(a.top));
  chest.scale.set(1, 1, 0.62);
  chest.position.y = torsoH / 2;
  torso.add(chest);

  // arms
  const arms: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.2 * a.build, torsoH - 0.04, 0);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.42, 6, 12), mat(a.top));
    upper.position.y = -0.24;
    shoulder.add(upper);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.048, 16, 12), skin);
    hand.position.y = -0.5;
    shoulder.add(hand);
    shoulder.rotation.z = side * 0.08;
    torso.add(shoulder);
    arms.push(shoulder);
  }

  // neck + head
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.08, 12), skin);
  neck.position.y = torsoH + 0.03;
  torso.add(neck);
  const head = new THREE.Group();
  head.position.y = torsoH + 0.07 + headR;
  torso.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(headR, 32, 24), skin);
  skull.scale.set(0.92, 1.1, 1);
  head.add(skull);

  const eyeMat = mat("#1b1b1b", 0.3);
  const eyes: THREE.Mesh[] = [];
  for (const x of [-0.028, 0.028]) {
    const white = new THREE.Mesh(new THREE.SphereGeometry(0.014, 12, 8), mat("#f4f1ec", 0.3));
    white.position.set(x, 0.012, headR * 0.9);
    white.scale.z = 0.5;
    head.add(white);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.008, 12, 8), eyeMat);
    eye.position.set(x, 0.012, headR * 0.97);
    head.add(eye);
    eyes.push(white, eye);
  }
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.011, 0.03, 10), skin);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, -0.005, headR * 1.0);
  head.add(nose);
  const mouth = new THREE.Mesh(new THREE.SphereGeometry(0.018, 16, 8), mat("#7a3b3b", 0.5));
  mouth.scale.set(1.2, 0.25, 0.4);
  mouth.position.set(0, -0.04, headR * 0.9);
  head.add(mouth);

  // hair
  const hairMat = mat(a.hair, 0.9);
  if (a.hairStyle !== "bald") {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(headR * 1.06, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.5), hairMat);
    cap.scale.set(0.95, 1.12, 1.04);
    cap.rotation.x = -0.45; // tilt back: higher hairline at the front, fuller at the back
    head.add(cap);
  }
  if (a.hairStyle === "long") {
    const back = new THREE.Mesh(new THREE.CapsuleGeometry(headR * 0.85, 0.16, 6, 12), hairMat);
    back.scale.z = 0.5;
    back.position.set(0, -0.07, -headR * 0.55);
    head.add(back);
  } else if (a.hairStyle === "bun") {
    const bun = new THREE.Mesh(new THREE.SphereGeometry(headR * 0.45, 16, 12), hairMat);
    bun.position.set(0, headR * 0.7, -headR * 0.75);
    head.add(bun);
  } else if (a.hairStyle === "curly") {
    for (let i = 0; i < 18; i++) {
      const p = new THREE.Mesh(new THREE.SphereGeometry(headR * 0.32, 10, 8), hairMat);
      const th = (i / 18) * Math.PI * 2;
      p.position.set(Math.cos(th) * headR * 0.85, headR * 0.45 + Math.sin(i * 1.7) * 0.015, Math.sin(th) * headR * 0.8 - 0.01);
      if (p.position.z > headR * 0.5) p.position.y += headR * 0.35;
      head.add(p);
    }
  }

  // soft contact shadow
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.4, 32),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.005;
  group.add(shadow);

  let speaking = false;
  let mouthPulse = 0;
  let nextBlink = 2;
  const tmp = new THREE.Vector3();

  return {
    group,
    setSpeaking(on) { speaking = on; },
    pulseMouth() { mouthPulse = 1; },
    update(t, lookAt) {
      torso.scale.y = 1 + Math.sin(t * 1.4) * 0.008;
      arms.forEach((s, i) => (s.rotation.x = Math.sin(t * 0.7 + i) * 0.03 + (speaking ? Math.sin(t * 2.3 + i) * 0.08 : 0)));
      // head looks toward the user
      head.getWorldPosition(tmp);
      const dx = lookAt.x - tmp.x, dz = lookAt.z - tmp.z, dy = lookAt.y - tmp.y;
      const yaw = Math.atan2(dx, dz) - group.rotation.y;
      head.rotation.y += (THREE.MathUtils.clamp(yaw, -0.7, 0.7) - head.rotation.y) * 0.08;
      const pitch = -Math.atan2(dy, Math.hypot(dx, dz));
      head.rotation.x += (THREE.MathUtils.clamp(pitch, -0.4, 0.4) + (speaking ? Math.sin(t * 5) * 0.04 : 0) - head.rotation.x) * 0.1;
      mouthPulse *= 0.85;
      const open = speaking ? 0.25 + Math.abs(Math.sin(t * 13)) * 0.6 + mouthPulse * 0.4 : 0.25;
      mouth.scale.y += (open - mouth.scale.y) * 0.4;
      if (t > nextBlink) {
        eyes.forEach((e) => (e.scale.y = 0.1));
        if (t > nextBlink + 0.12) {
          eyes.forEach((e) => (e.scale.y = 1));
          nextBlink = t + 2 + Math.random() * 4;
        }
      }
    },
  };
}
