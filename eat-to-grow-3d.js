import * as THREE from './vendor/three/three.module.min.js';

const cube = new THREE.BoxGeometry(1, 1, 1);
const tileColors = ['#bf8873', '#9eacba', '#7cb6c4', '#c7a76d', '#ab95bc', '#829c85'];

function brickTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 16;
  const paint = canvas.getContext('2d');
  paint.fillStyle = '#8c8e94';
  paint.fillRect(0, 0, 16, 16);
  for (let row = 0; row < 2; row++) {
    for (let column = -1; column < 3; column++) {
      const x = column * 8 + (row ? 4 : 0);
      paint.fillStyle = (column + row) % 2 === 0 ? '#eeeeee' : '#d0d0d0';
      paint.fillRect(x, row * 8 + 1, 7, 7);
      paint.fillStyle = '#f8f8f8';
      paint.fillRect(x + 1, row * 8 + 2, 5, 1);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function part(parent, color, x, y, z, w, h, d) {
  const mesh = new THREE.Mesh(cube, new THREE.MeshLambertMaterial({ color }));
  mesh.position.set(x, y, z);
  mesh.scale.set(w, h, d);
  parent.add(mesh);
  return mesh;
}

function nameplate() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map:texture, depthWrite:false }));
  sprite.position.y = 2.05;
  sprite.scale.set(1.9, 0.475, 1);
  let previous;
  return {
    sprite,
    update(name, crowned) {
      const text = crowned ? '♛ ' + name : name;
      if (text === previous) return;
      previous = text;
      const paint = canvas.getContext('2d');
      paint.clearRect(0, 0, 256, 64);
      paint.font = 'bold 25px system-ui';
      paint.textAlign = 'center';
      paint.textBaseline = 'middle';
      paint.strokeStyle = '#10212c';
      paint.lineWidth = 7;
      paint.strokeText(text, 128, 32);
      paint.fillStyle = crowned ? '#ffdc71' : '#f8ffed';
      paint.fillText(text, 128, 32);
      texture.needsUpdate = true;
    }
  };
}

function person(titan) {
  const root = new THREE.Group();
  const skin = titan ? '#b77b67' : '#ecc098';
  const torso = part(root, '#90bd70', 0, 1.03, 0, 0.65, 0.56, 0.38);
  part(root, skin, 0, 1.56, 0, 0.50, 0.50, 0.46);
  part(root, titan ? '#774638' : '#53434a', 0, 1.79, 0, 0.51, 0.09, 0.47);
  for (const x of [-0.12, 0.12]) part(root, titan ? '#ffe76c' : '#292e39', x, 1.57, 0.235, 0.068, 0.065, 0.025);
  const limbs = [];
  for (const sign of [-1, 1]) {
    const arm = new THREE.Group(), leg = new THREE.Group();
    arm.position.set(sign * 0.43, 1.28, 0);
    leg.position.set(sign * 0.17, 0.77, 0);
    part(arm, skin, 0, -0.31, 0, 0.20, 0.53, 0.25);
    part(arm, '#7f989b', 0, -0.09, 0, 0.22, 0.18, 0.27);
    part(leg, '#394c6b', 0, -0.38, 0, 0.27, 0.76, 0.31);
    part(leg, '#29384b', 0, -0.72, 0.045, 0.275, 0.11, 0.40);
    root.add(arm, leg);
    limbs.push({ sign, arm, leg });
  }
  const crown = new THREE.Group();
  part(crown, '#f0bd48', 0, 1.88, 0, 0.56, 0.09, 0.49);
  for (const x of [-0.22, 0, 0.22]) part(crown, '#ffe37a', x, 1.98, 0.19, 0.08, x ? 0.13 : 0.20, 0.08);
  root.add(crown);
  const label = nameplate();
  root.add(label.sprite);
  return { root, torso, limbs, crown, label };
}

export function createCityView(source) {
  const renderer = new THREE.WebGLRenderer({ antialias:true, powerPreference:'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
  renderer.domElement.className = 'voxel-view';
  renderer.domElement.setAttribute('aria-hidden', 'true');
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#a3cbd6');
  scene.fog = new THREE.Fog('#a3cbd6', 39, 85);
  const camera = new THREE.PerspectiveCamera(66, 1, 0.08, 105);
  scene.add(new THREE.HemisphereLight('#ecfaff', '#71818a', 2.15));
  const sun = new THREE.DirectionalLight('#fff3d7', 2.3);
  sun.position.set(17, 40, -24);
  scene.add(sun);

  const groundMaterial = new THREE.MeshLambertMaterial({ color:'#53766d' });
  const roadMaterial = new THREE.MeshLambertMaterial({ color:'#455564' });
  const stripeMaterial = new THREE.MeshLambertMaterial({ color:'#a6a48e' });
  function slab(material, x, z, width, depth, y) {
    const mesh = new THREE.Mesh(cube, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(width, 0.04, depth);
    scene.add(mesh);
  }
  slab(groundMaterial, 250, 250, 500, 500, -0.04);
  for (let coordinate = 0; coordinate <= 500; coordinate += 24) {
    slab(roadMaterial, coordinate + 1, 250, 5, 500, -0.02);
    slab(roadMaterial, 250, coordinate + 1, 500, 5, -0.02);
    slab(stripeMaterial, coordinate + 1, 250, 0.13, 500, 0.01);
    slab(stripeMaterial, 250, coordinate + 1, 500, 0.13, 0.01);
  }
  slab(new THREE.MeshLambertMaterial({ color:'#876e69' }), 250, 250, 25, 25, 0.04);

  const walls = new THREE.InstancedMesh(cube, new THREE.MeshLambertMaterial({ map:brickTexture() }), 18000);
  walls.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  walls.frustumCulled = false;
  scene.add(walls);
  const drops = new THREE.InstancedMesh(cube, new THREE.MeshLambertMaterial(), 3100);
  drops.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  drops.frustumCulled = false;
  scene.add(drops);
  const temp = new THREE.Object3D();
  const color = new THREE.Color();
  const models = new Map();
  const point = new THREE.Vector3();
  let width, height, lastWallKey, lastVersion;

  function instance(mesh, index, x, y, z, scale, spin, tint) {
    temp.position.set(x, y, z);
    temp.rotation.set(spin * 0.4, spin, 0);
    temp.scale.setScalar(scale);
    temp.updateMatrix();
    mesh.setMatrixAt(index, temp.matrix);
    mesh.setColorAt(index, color.set(tint));
  }

  function wallsNear(player, lots, version) {
    const gridX = Math.floor(player.x / 12), gridZ = Math.floor(player.y / 12);
    const key = gridX + ':' + gridZ;
    if (key === lastWallKey && version === lastVersion) return;
    lastWallKey = key;
    lastVersion = version;
    let count = 0;
    for (const lot of lots) {
      if (Math.abs(lot.x - gridX * 12) > 54 || Math.abs(lot.y - gridZ * 12) > 54) continue;
      for (const cell of lot.cells) {
        for (let floor = 0; floor < cell.height && count < walls.instanceMatrix.count; floor++) {
          instance(walls, count++, cell.x, floor + 0.5, cell.y, 0.98, 0, tileColors[lot.color]);
        }
      }
    }
    walls.count = count;
    walls.instanceMatrix.needsUpdate = true;
    if (walls.instanceColor) walls.instanceColor.needsUpdate = true;
  }

  return {
    canvas:renderer.domElement,
    draw({ player, actors, boss, leader, blocks, lots, now, size, yaw, pitch, wallVersion, cellAt }) {
      const w = source.clientWidth, h = source.clientHeight;
      if (w !== width || h !== height) {
        width = w;
        height = h;
        renderer.setSize(w, h, false);
        camera.aspect = w / Math.max(1, h);
        camera.updateProjectionMatrix();
      }
      wallsNear(player, lots, wallVersion);
      let count = 0;
      for (const block of blocks) {
        if (Math.abs(block.x - player.x) > 46 || Math.abs(block.y - player.y) > 46 || count >= drops.instanceMatrix.count) continue;
        const diamond = block.kind === 'diamond', brick = block.kind === 'brick';
        const scale = diamond ? 0.52 : brick ? 0.41 : 0.24;
        const y = diamond ? 0.61 + Math.sin(now * 5 + block.x) * 0.13 : scale * 0.5;
        instance(drops, count++, block.x, y, block.y, scale, diamond ? now * 2.4 : 0, diamond ? '#31e4ef' : brick ? '#d88164' : '#ffdb69');
      }
      drops.count = count;
      drops.instanceMatrix.needsUpdate = true;
      if (drops.instanceColor) drops.instanceColor.needsUpdate = true;

      for (const actor of [...actors, boss]) {
        const titan = actor === boss;
        const key = titan ? 'boss' : actor.id;
        if (!models.has(key)) {
          const model = person(titan);
          models.set(key, model);
          scene.add(model.root);
        }
        const model = models.get(key);
        model.root.visible = !(actor.respawn > now) && (!titan || boss.health > 0);
        if (!model.root.visible) continue;
        const scale = titan ? 6.2 : size(actor);
        model.root.scale.setScalar(scale);
        model.root.position.set(actor.x, actor.jumpHeight || 0, actor.y);
        model.root.rotation.y = actor === player ? yaw : actor.heading || 0;
        model.torso.material.color.set(actor.flash > now ? '#ff7f65' : titan ? '#ad5549' : actor.color);
        model.crown.visible = actor === leader;
        model.label.update(titan ? 'BRICK TITAN' : actor.name, actor === leader);
        const gait = actor.walk > now ? Math.sin(now * 17 + actor.x) * 0.54 : 0;
        for (const { sign, arm, leg } of model.limbs) {
          arm.rotation.x = actor.swing > now ? -0.95 : -gait * sign;
          leg.rotation.x = gait * sign;
        }
      }

      const scale = size(player);
      const anchorY = (player.jumpHeight || 0) + scale * 1.25;
      const reach = 3.9 * scale + 1.2;
      const directionX = Math.sin(yaw), directionZ = Math.cos(yaw);
      const vertical = Math.sin(pitch) * reach + scale * 0.78;
      let cameraDistance = reach;
      for (let d = 0.6; d < reach; d += 0.35) {
        const cell = cellAt(player.x - directionX * d, player.y - directionZ * d);
        if (cell && cell.height + 0.16 > anchorY + vertical * d / reach) {
          cameraDistance = Math.max(0.5, d - 0.35);
          break;
        }
      }
      camera.position.set(player.x - directionX * cameraDistance,
        Math.max(0.3, anchorY + vertical * cameraDistance / reach), player.y - directionZ * cameraDistance);
      camera.lookAt(point.set(player.x + directionX * scale * 2.6, anchorY - Math.sin(pitch) * scale * 0.6,
        player.y + directionZ * scale * 2.6));
      renderer.render(scene, camera);
    }
  };
}
