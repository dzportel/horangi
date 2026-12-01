import * as THREE from 'three';

export interface CutePalette {
  fur: number;
  light: number;
  accent: number;
}

export interface CharacterSpecies {
  name: string;
  emoji: string;
  palette: CutePalette;
  kind: 'bunny' | 'tiger';
}

export const PINK_TIGER: CharacterSpecies = {
  name: 'Ttoengi Tiger',
  emoji: '🐯',
  kind: 'tiger',
  palette: { fur: 0xdb2777, light: 0xfce7f3, accent: 0x9d174d }
};

export const SKY_BUNNY: CharacterSpecies = {
  name: 'Hoppang Bunny',
  emoji: '🐰',
  kind: 'bunny',
  palette: { fur: 0x8ed3f5, light: 0xdff3ff, accent: 0xfeb6cc }
};

export function cuteCharacter(species: CharacterSpecies): THREE.Group {
  return species.kind === 'bunny' ? createBunny(species.palette) : createTiger(species.palette);
}

export function createBunny(p: CutePalette): THREE.Group {
  const mat = (color: number, roughness = 0.6) => new THREE.MeshStandardMaterial({ color, roughness });
  const g = new THREE.Group();
  const fur = mat(p.fur);
  const light = mat(p.light);
  const pink = mat(p.accent);
  const dark = mat(0x1e293b, 0.3);

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.22, 20, 16), fur);
  body.scale.set(1, 1.1, 0.9);
  body.position.y = 0.24;
  body.castShadow = true;
  g.add(body);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 20, 16), fur);
  head.position.y = 0.62;
  head.castShadow = true;
  g.add(head);

  [-0.11, 0.11].forEach(ex => {
    const ear = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.26, 4, 10), fur);
    ear.position.set(ex, 0.94, -0.02);
    ear.rotation.z = ex > 0 ? -0.12 : 0.12;
    ear.castShadow = true;
    g.add(ear);
    const inner = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.15, 4, 8), light);
    inner.position.set(ex, 0.93, 0.035);
    inner.rotation.z = ex > 0 ? -0.12 : 0.12;
    g.add(inner);
  });

  [-0.09, 0.09].forEach(ex => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), dark);
    eye.position.set(ex, 0.66, 0.22);
    g.add(eye);
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 8), pink);
    cheek.position.set(ex * 1.9, 0.58, 0.18);
    g.add(cheek);
  });
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 8), pink);
  nose.position.set(0, 0.6, 0.25);
  g.add(nose);

  [-0.1, 0.1].forEach(ex => {
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), light);
    foot.position.set(ex, 0.06, 0.06);
    g.add(foot);
  });
  const tail = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), light);
  tail.position.set(0, 0.24, -0.2);
  g.add(tail);

  return g;
}

export function createTiger(p: CutePalette): THREE.Group {
  const mat = (color: number, roughness = 0.6) => new THREE.MeshStandardMaterial({ color, roughness });
  const g = new THREE.Group();
  const fur = mat(p.fur);
  const light = mat(p.light);
  const stripe = mat(p.accent, 0.5);
  const dark = mat(0x1e293b, 0.3);

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.22, 20, 16), fur);
  body.scale.set(1, 1.1, 0.9);
  body.position.y = 0.24;
  body.castShadow = true;
  g.add(body);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 20, 16), fur);
  head.position.y = 0.62;
  head.castShadow = true;
  g.add(head);

  const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), light);
  muzzle.scale.set(1.2, 0.8, 0.6);
  muzzle.position.set(0, 0.56, 0.2);
  g.add(muzzle);

  [-0.16, 0.16].forEach(ex => {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), fur);
    ear.position.set(ex, 0.88, 0);
    ear.castShadow = true;
    g.add(ear);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), stripe);
    tip.position.set(ex * 1.12, 0.93, 0);
    g.add(tip);
  });

  [-0.09, 0.09].forEach(ex => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), dark);
    eye.position.set(ex, 0.66, 0.22);
    g.add(eye);
  });
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 8), stripe);
  nose.position.set(0, 0.58, 0.27);
  g.add(nose);

  [0.16, 0.3].forEach(by => {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.022, 8, 24), stripe);
    band.rotation.x = Math.PI / 2;
    band.position.y = by;
    g.add(band);
  });
  [-0.06, 0.06].forEach(ex => {
    const mark = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.1, 0.02), stripe);
    mark.position.set(ex, 0.74, 0.22);
    mark.rotation.z = ex > 0 ? -0.4 : 0.4;
    g.add(mark);
  });

  [-0.1, 0.1].forEach(ex => {
    const paw = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), fur);
    paw.position.set(ex, 0.06, 0.06);
    g.add(paw);
  });
  const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.22, 4, 10), stripe);
  tail.position.set(0, 0.22, -0.24);
  tail.rotation.x = 0.7;
  g.add(tail);

  return g;
}
