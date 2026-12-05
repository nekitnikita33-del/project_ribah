import * as THREE from 'three';

// Псевдошум для естественного рельефа снега, берегов и гор
function hash2D(x, z) {
  const n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothNoise(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;

  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm(x, z, octaves = 4) {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    value += amp * (smoothNoise(x * freq, z * freq) * 2 - 1);
    freq *= 2.05;
    amp *= 0.5;
  }
  return value;
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Единая функция высоты поверхности (1 единица = 1 метр).
 * Старт игрока: (0, 0), взгляд вдоль -Z (220 метров до противоположного берега).
 */
export function getTerrainHeight(x, z) {
  // 1. Базовый снежный рельеф на льду (перемёты и неровности 0..0.35 м)
  const iceDrift = fbm(x * 0.045, z * 0.045, 3) * 0.22 + fbm(x * 0.16, z * 0.16, 2) * 0.06;
  let h = iceDrift;

  // 2. СЛЕВА (x < -75): крутая гора вдоль затона
  const leftShoreEdge = -72 + fbm(0, z * 0.015, 2) * 14;
  if (x < leftShoreEdge) {
    const dist = leftShoreEdge - x;
    const mountainFactor = smoothstep(0, 95, dist);
    const ridgeNoise = fbm(x * 0.02, z * 0.02, 4) * 6.5;
    h += mountainFactor * 46 + Math.max(0, ridgeNoise) * smoothstep(5, 40, dist);
  }

  // 3. СЗАДИ (z > 14): сначала небольшая относительно ровная площадка, а за ней гора
  const backShoreEdge = 14 + fbm(x * 0.02, 0, 2) * 6;
  if (z > backShoreEdge) {
    const distBack = z - backShoreEdge;
    // Участок ~32м с лёгким неровным рельефом (0.6 - 2.2 м)
    const flatTerrace = smoothstep(0, 10, distBack) * (1.1 + fbm(x * 0.04, z * 0.04, 3) * 0.65);
    h += flatTerrace;

    // Дальше за ровным участком (distBack > 32м) поднимается гора
    if (distBack > 32) {
      const mDist = distBack - 32;
      const backMountain = smoothstep(0, 90, mDist) * 52;
      const backDetail = fbm(x * 0.018, z * 0.018, 4) * 7 * smoothstep(0, 35, mDist);
      h += backMountain + backDetail;
    }
  }

  // 4. СПЕРЕДИ (z < -220): открытый берег с рельефом, без деревьев
  const frontShoreEdge = -220 + fbm(x * 0.014, 10, 2) * 16;
  if (z < frontShoreEdge) {
    const distFront = frontShoreEdge - z;
    // Плавный выход со льда на берег + холмистый рельеф поля
    const bankRise = smoothstep(0, 28, distFront) * 2.8;
    const rollingHills =
      smoothstep(8, 110, distFront) *
      (5.5 + fbm(x * 0.018, z * 0.018, 4) * 4.8 + fbm(x * 0.06, z * 0.06, 2) * 1.1);
    h += bankRise + rollingHills;
  }

  // 5. СПРАВА (x > 130): граница у выхода из затона (небольшие торосы/надувы)
  if (x > 125) {
    const rightRidge = smoothstep(125, 165, x) * (1.4 + Math.abs(fbm(x * 0.12, z * 0.12, 2)) * 1.5);
    h += rightRidge;
  }

  return h;
}

export function buildWorld(scene) {
  // Зимнее небо и мягкий туман вдаль
  const skyColor = new THREE.Color(0xc9d9e8);
  scene.background = skyColor;
  scene.fog = new THREE.FogExp2(0xc9d9e8, 0.0024);

  // Освещение
  const hemiLight = new THREE.HemisphereLight(0xeef6ff, 0x7f8fa6, 0.95);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff5e4, 1.35);
  sunLight.position.set(-140, 160, 90);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.width = 2048;
  sunLight.shadow.mapSize.height = 2048;
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 550;
  const d = 220;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0005;
  scene.add(sunLight);

  // Генерация меша ландшафта (560 x 680 метров)
  const width = 560;
  const depth = 680;
  const segX = 220;
  const segZ = 260;

  const geometry = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geometry.rotateX(-Math.PI / 2);
  // Сдвигаем центр геометрии так, чтобы область охватывала и 220м впереди, и горы вокруг
  geometry.translate(0, 0, -110);

  const pos = geometry.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const color = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = getTerrainHeight(x, z);
    pos.setY(i, y);

    // Окраска поверхности: ледяные проплешины в низинах затона и белый/голубоватый снег
    const isBay = z > -222 && z < 16 && x > -74 && x < 132;
    if (isBay && y < -0.04) {
      // Тёмно-голубой замёрзший лёд, где снег сдуло ветром
      color.setRGB(0.67, 0.77, 0.86);
    } else if (y > 8) {
      // Склоны гор с лёгким оттенком хвои/земли под снегом
      const shade = 0.84 + fbm(x * 0.08, z * 0.08, 2) * 0.06;
      color.setRGB(shade * 0.94, shade * 0.96, shade);
    } else {
      // Снежный покров
      const snowTone = 0.91 + fbm(x * 0.1, z * 0.1, 2) * 0.05;
      color.setRGB(snowTone * 0.96, snowTone * 0.98, Math.min(1, snowTone * 1.02));
    }

    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.05
  });

  const terrainMesh = new THREE.Mesh(geometry, terrainMat);
  terrainMesh.receiveShadow = true;
  scene.add(terrainMesh);

  // Деревья ТОЛЬКО на горе слева (x < -76)
  addLeftMountainTrees(scene);
}

function addLeftMountainTrees(scene) {
  const treePositions = [];

  // Расставляем деревья только на левой горе в пределах видимой части затона
  for (let i = 0; i < 650; i++) {
    const x = -78 - Math.random() * 145;
    const z = -230 + Math.random() * 290;
    const y = getTerrainHeight(x, z);

    // Ставим только на возвышенности левой горы
    if (y > 2.2) {
      const scale = 0.8 + Math.random() * 0.95;
      treePositions.push({ x, y, z, scale, rot: Math.random() * Math.PI * 2 });
    }
  }

  const count = treePositions.length;
  if (count === 0) return;

  // Стволы
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.32, 3.2, 6);
  trunkGeo.translate(0, 1.6, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x3b2d22, roughness: 0.95 });
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
  trunkInst.castShadow = true;

  // Хвоя (многоярусная конусная крона с зимним оттенком)
  const crownGeo = new THREE.ConeGeometry(2.1, 7.2, 7);
  crownGeo.translate(0, 5.4, 0);
  const crownMat = new THREE.MeshStandardMaterial({ color: 0x243b2c, roughness: 0.88 });
  const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, count);
  crownInst.castShadow = true;
  crownInst.receiveShadow = true;

  // Снежные шапки на верхушках деревьев
  const snowCapGeo = new THREE.ConeGeometry(1.55, 3.6, 7);
  snowCapGeo.translate(0, 7.25, 0);
  const snowCapMat = new THREE.MeshStandardMaterial({ color: 0xeaf2f8, roughness: 0.8 });
  const snowCapInst = new THREE.InstancedMesh(snowCapGeo, snowCapMat, count);

  const dummy = new THREE.Object3D();

  for (let i = 0; i < count; i++) {
    const t = treePositions[i];
    dummy.position.set(t.x, t.y - 0.15, t.z);
    dummy.rotation.set(0, t.rot, 0);
    dummy.scale.setScalar(t.scale);
    dummy.updateMatrix();

    trunkInst.setMatrixAt(i, dummy.matrix);
    crownInst.setMatrixAt(i, dummy.matrix);
    snowCapInst.setMatrixAt(i, dummy.matrix);
  }

  scene.add(trunkInst);
  scene.add(crownInst);
  scene.add(snowCapInst);
}