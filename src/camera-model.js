import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

const HALF_TURN = Math.PI;

function plate(parent, material, size, position, radius = 0.04) {
  const segments = radius >= .14 ? 3 : radius >= .065 ? 2 : 1;
  const mesh = new THREE.Mesh(new RoundedBoxGeometry(...size, segments, radius), material);
  mesh.position.set(...position);
  parent.add(mesh);
  return mesh;
}

function roundedShape(points, corner) {
  const shape = new THREE.Shape();
  const inset = (point, neighbor) => {
    const distance = Math.hypot(neighbor[0] - point[0], neighbor[1] - point[1]);
    const portion = Math.min(.35, corner / distance);
    return [point[0] + (neighbor[0] - point[0]) * portion, point[1] + (neighbor[1] - point[1]) * portion];
  };
  points.forEach((point, i) => {
    const start = inset(point, points[(i + points.length - 1) % points.length]);
    const end = inset(point, points[(i + 1) % points.length]);
    if (i) shape.lineTo(...start);
    else shape.moveTo(...start);
    shape.quadraticCurveTo(...point, ...end);
  });
  shape.closePath();
  return shape;
}

function profile(parent, material, points, depth, bevel, z, corner = .075) {
  const shape = roundedShape(points, corner);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 4
  });
  const mesh = new THREE.Mesh(toCreasedNormals(geometry, .55), material);
  mesh.position.z = z;
  parent.add(mesh);
  return mesh;
}

function rearPanel(parent, material, [width, height, depth], [x, y, z], corner) {
  const halfWidth = width / 2;
  const halfHeight = height / 2;
  const mesh = profile(parent, material, [
    [-halfWidth, -halfHeight], [-halfWidth, halfHeight], [halfWidth, halfHeight], [halfWidth, -halfHeight]
  ], depth, Math.min(.018, depth / 2), z - depth / 2, corner);
  mesh.position.x = x;
  mesh.position.y = y;
  return mesh;
}

function cylinder(parent, material, radius, depth, position, axis = 'z', sides) {
  sides ??= radius >= .75 ? 64 : radius >= .2 ? 36 : 20;
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, depth, sides), material);
  if (axis === 'z') mesh.rotation.x = HALF_TURN / 2;
  mesh.position.set(...position);
  parent.add(mesh);
  return mesh;
}

function ring(parent, material, radius, width, position) {
  const segments = radius >= .5 ? 64 : 24;
  const mesh = new THREE.Mesh(new THREE.TorusGeometry(radius, width, 6, segments), material);
  mesh.position.set(...position);
  parent.add(mesh);
  return mesh;
}

function face(parent, material, size, position, side = 'front') {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(...size), material);
  mesh.position.set(...position);
  if (side === 'rear') mesh.rotation.y = HALF_TURN;
  if (side === 'top') mesh.rotation.x = -HALF_TURN / 2;
  if (side === 'right') mesh.rotation.y = HALF_TURN / 2;
  if (side === 'left') mesh.rotation.y = -HALF_TURN / 2;
  parent.add(mesh);
  return mesh;
}

function texture(width, height, paint) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return null;
  paint(context, width, height);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

function printedFace(parent, size, position, side, paint, resolution = [384, 96]) {
  const map = texture(...resolution, paint);
  if (!map) return;
  return face(parent, new THREE.MeshBasicMaterial({
    map, transparent: true, depthWrite: false, toneMapped: false
  }), size, position, side);
}

function createLabels(parent) {
  const columns = 8;
  const rows = 4;
  const tileWidth = 256;
  const tileHeight = 128;
  const padding = 4;
  const map = texture(columns * tileWidth, rows * tileHeight, () => {});
  const context = map?.image.getContext('2d');
  const material = new THREE.MeshBasicMaterial({
    map, transparent: true, depthWrite: false, toneMapped: false
  });
  let nextTile = 0;

  function print(size, position, side, paint, resolution = [384, 96], target = parent) {
    if (!context) return;
    if (nextTile >= columns * rows) {
      return printedFace(target, size, position, side, paint, resolution);
    }
    const { width, height } = map.image;
    const x = nextTile % columns * tileWidth + padding;
    const y = Math.floor(nextTile / columns) * tileHeight + padding;
    const innerWidth = tileWidth - padding * 2;
    const innerHeight = tileHeight - padding * 2;
    nextTile++;

    context.save();
    context.translate(x, y);
    context.scale(innerWidth / resolution[0], innerHeight / resolution[1]);
    paint(context, ...resolution);
    context.restore();

    const mesh = face(target, material, size, position, side);
    const uv = mesh.geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (x + uv.getX(i) * innerWidth) / width, 1 - (y + (1 - uv.getY(i)) * innerHeight) / height);
    }
    return mesh;
  }

  function text(value, size, position, side = 'front', color = '#e6e4df', bold = true) {
    print(size, position, side, (ctx, width, height) => {
      ctx.fillStyle = color;
      ctx.font = `${bold ? 700 : 500} ${height * .66}px Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(value, width / 2, height * .52, width * .94);
    });
  }

  return { text, print };
}

function batchStaticMeshes(parent) {
  const byMaterial = new Map();
  for (const mesh of parent.children) {
    if (!mesh.isMesh || mesh.isInstancedMesh) continue;
    if (!byMaterial.has(mesh.material)) byMaterial.set(mesh.material, []);
    byMaterial.get(mesh.material).push(mesh);
  }

  for (const [material, meshes] of byMaterial) {
    if (meshes.length < 2) continue;
    const pieces = meshes.map(mesh => {
      mesh.updateMatrix();
      const geometry = mesh.geometry.index ? mesh.geometry.clone() : mergeVertices(mesh.geometry);
      return geometry.applyMatrix4(mesh.matrix);
    });
    const merged = mergeGeometries(pieces);
    pieces.forEach(geometry => geometry.dispose());
    if (!merged) continue;
    parent.remove(...meshes);
    meshes.forEach(mesh => mesh.geometry.dispose());
    parent.add(new THREE.Mesh(merged, material));
  }
}

function surfaceGrain(pebbled) {
  let state = 1949;
  const random = () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const cells = 28;
  const points = Array.from({ length: cells * cells }, () => [random(), random()]);
  const map = texture(192, 192, (ctx, width, height) => {
    const pixels = ctx.createImageData(width, height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let shade = 98 + random() * 59;
        if (pebbled) {
          const u = x * cells / width;
          const v = y * cells / height;
          const column = Math.floor(u);
          const row = Math.floor(v);
          let nearest = Infinity;
          let second = Infinity;
          for (let j = row - 1; j <= row + 1; j++) {
            for (let i = column - 1; i <= column + 1; i++) {
              const [dx, dy] = points[(i + cells) % cells + ((j + cells) % cells) * cells];
              const distance = (u - i - dx) ** 2 + (v - j - dy) ** 2;
              if (distance < nearest) {
                second = nearest;
                nearest = distance;
              } else if (distance < second) second = distance;
            }
          }
          const edge = Math.min(1, (second - nearest) * 4.2);
          shade = 34 + 178 * Math.pow(edge, .42) + shade * .16;
        }
        const offset = (y * width + x) * 4;
        pixels.data[offset] = pixels.data[offset + 1] = pixels.data[offset + 2] = shade;
        pixels.data[offset + 3] = 255;
      }
    }
    ctx.putImageData(pixels, 0, 0);
  });
  if (map) {
    map.colorSpace = THREE.NoColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.setScalar(pebbled ? 1.12 : 2.4);
  }
  return map;
}

function rubberColor(heightMap) {
  if (!heightMap) return null;
  const source = heightMap.image;
  const map = texture(source.width, source.height, (ctx, width, height) => {
    ctx.drawImage(source, 0, 0);
    const pixels = ctx.getImageData(0, 0, width, height);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const shade = 105 + pixels.data[i] * .64;
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = shade;
    }
    ctx.putImageData(pixels, 0, 0);
  });
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.copy(heightMap.repeat);
  return map;
}

function knurl(parent, material, radius, length, position, count, axis = 'z') {
  const ribs = new THREE.InstancedMesh(new THREE.BoxGeometry(.018, .023, length), material, count);
  const point = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const angle = i * 2 * HALF_TURN / count;
    point.rotation.z = angle;
    point.position.set(radius * Math.sin(angle), -radius * Math.cos(angle), 0);
    point.updateMatrix();
    ribs.setMatrixAt(i, point.matrix);
  }
  if (axis === 'y') ribs.rotation.x = HALF_TURN / 2;
  ribs.position.set(...position);
  parent.add(ribs);
}

function turnedLensPart(parent, material, points) {
  const geometry = new THREE.LatheGeometry(points.map(point => new THREE.Vector2(...point)), 96);
  geometry.rotateX(HALF_TURN / 2);
  parent.add(new THREE.Mesh(geometry, material));
}

function lensGrip(parent, material, radius, back, front, count) {
  const positions = [];
  const indices = [];
  const tooth = [[0, 0], [.17, 0], [.35, 1], [.69, 1], [.86, 0]];
  const cols = count * tooth.length;
  for (const [z, height] of [[back, 0], [back + .015, .014], [front - .015, .014], [front, 0]]) {
    for (let i = 0; i < count; i++) {
      for (const [offset, crest] of tooth) {
        const angle = (i + offset) * 2 * HALF_TURN / count;
        const distance = radius + height * crest;
        positions.push(distance * Math.cos(angle), distance * Math.sin(angle), z);
      }
    }
  }
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < cols; col++) {
      const a = row * cols + col;
      const b = row * cols + (col + 1) % cols;
      indices.push(a, b, a + cols, b, b + cols, a + cols);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  parent.add(new THREE.Mesh(geometry, material));
}

function glassElement(parent, material, radius, z, curvature) {
  const geometry = new THREE.RingGeometry(0, radius, 72, 16);
  const positions = geometry.attributes.position;
  const normals = geometry.attributes.normal;
  const normal = new THREE.Vector3();
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i) / radius;
    const y = positions.getY(i) / radius;
    positions.setZ(i, curvature * (1 - x * x - y * y));
    normal.set(2 * curvature * x / radius, 2 * curvature * y / radius, 1).normalize();
    normals.setXYZ(i, normal.x, normal.y, normal.z);
  }
  const element = new THREE.Mesh(geometry, material);
  element.position.z = z;
  parent.add(element);
}

function lensGlass(parent) {
  const inner = texture(384, 384, (ctx, width) => {
    const center = width / 2;
    const glass = ctx.createRadialGradient(center * .94, center * .99, 0, center, center, center);
    glass.addColorStop(0, '#102929');
    glass.addColorStop(.16, '#0a1b1a');
    glass.addColorStop(.39, '#06100f');
    glass.addColorStop(.45, '#183028');
    glass.addColorStop(.57, '#0a201b');
    glass.addColorStop(.76, '#102d23');
    glass.addColorStop(.93, '#0a1b18');
    glass.addColorStop(1, '#080f12');
    ctx.fillStyle = glass;
    ctx.fillRect(0, 0, width, width);
    for (const [radius, color] of [
      [.29, '#2c48383a'], [.45, '#2c483834'], [.57, '#38685461'], [.66, '#789b6d42'], [.76, '#386a6446'], [.91, '#27545634']
    ]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width * .005;
      ctx.beginPath();
      ctx.arc(center, center, center * radius, 0, 2 * HALF_TURN);
      ctx.stroke();
    }
    const glint = ctx.createRadialGradient(center * .93, center * .91, 0, center * .93, center * .91, center * .17);
    glint.addColorStop(0, '#90b4c1a0');
    glint.addColorStop(.24, '#407a9580');
    glint.addColorStop(1, '#407a9500');
    ctx.fillStyle = glint;
    ctx.fillRect(0, 0, width, width);
  });
  const coating = texture(512, 512, (ctx, width) => {
    const center = width / 2;
    const glass = ctx.createRadialGradient(center, center, 0, center, center, center);
    glass.addColorStop(0, '#03161500');
    glass.addColorStop(.43, '#05211b03');
    glass.addColorStop(.63, '#092b23a6');
    glass.addColorStop(.83, '#152723d9');
    glass.addColorStop(.96, '#182027ed');
    glass.addColorStop(1, '#0c111bed');
    ctx.fillStyle = glass;
    ctx.fillRect(0, 0, width, width);

    for (const [x, y, sizeX, sizeY, angle, color] of [
      [.32, .36, .48, .72, .55, '#75af8b39'],
      [.75, .73, .37, .43, .35, '#1f947823'],
      [.18, .51, .26, .72, .26, '#a476b930'],
      [.22, .39, .23, .48, .45, '#b5c4dc26']
    ]) {
      ctx.save();
      ctx.translate(width * x, width * y);
      ctx.rotate(angle);
      ctx.scale(width * sizeX, width * sizeY);
      const reflection = ctx.createRadialGradient(0, 0, 0, 0, 0, .5);
      reflection.addColorStop(0, color);
      reflection.addColorStop(1, color.slice(0, -2) + '00');
      ctx.fillStyle = reflection;
      ctx.fillRect(-.5, -.5, 1, 1);
      ctx.restore();
    }
  });

  glassElement(parent, new THREE.MeshStandardMaterial({
    map: inner, color: inner ? '#e5eee5' : '#10251f', roughness: .26, metalness: .09,
    emissive: '#719584', emissiveMap: inner, emissiveIntensity: .30
  }), .29, 1.227, .038);
  glassElement(parent, new THREE.MeshPhysicalMaterial({
    map: coating, color: coating ? '#e2e9ec' : '#1c3732', roughness: .19, metalness: .08,
    transparent: true, opacity: .78, depthWrite: false, clearcoat: .82, clearcoatRoughness: .19,
    specularIntensity: .32
  }), .445, 1.281, .054);
}

function rimText(ctx, width) {
  const center = width / 2;
  const radius = center * .866;
  const write = (text, angle, size, tracking) => {
    ctx.font = `500 ${width * size}px Arial, sans-serif`;
    const letters = [...text].map(letter => [letter, ctx.measureText(letter).width + width * tracking]);
    const length = letters.reduce((total, [, advance]) => total + advance, 0);
    let distance = -length / 2;
    for (const [letter, advance] of letters) {
      ctx.save();
      ctx.translate(center, center);
      ctx.rotate(angle + (distance + advance / 2) / radius);
      ctx.fillText(letter, 0, -radius);
      ctx.restore();
      distance += advance;
    }
  };
  ctx.fillStyle = '#d1cfc9';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  write('NIKKOR', 0, .040, .0015);
  write('Z DX 16–50mm 1:3.5–6.3 VR ⌀46', HALF_TURN, .036, .001);
}

function barrelPrint(parent, radius, back, front, angle, span, width, paint) {
  const map = texture(width, 96, paint);
  if (!map) return;
  const geometry = new THREE.CylinderGeometry(radius, radius, front - back, 36, 1, true, angle, span);
  geometry.rotateX(HALF_TURN / 2).translate(0, 0, (front + back) / 2);
  parent.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    map, transparent: true, depthWrite: false, toneMapped: false
  })));
}

function makeLens(parent, materials) {
  const lens = new THREE.Group();
  lens.name = 'NIKKOR Z DX 16–50mm f/3.5–6.3 VR';
  lens.position.set(.42, -.03, .048);
  lens.scale.z = .90;
  parent.add(lens);

  const barrel = new THREE.MeshStandardMaterial({ color: '#17181a', roughness: .49, metalness: .22 });
  const trim = new THREE.MeshStandardMaterial({ color: '#141517', roughness: .34, metalness: .30 });
  const ribbed = new THREE.MeshStandardMaterial({ color: '#17181a', roughness: .72, metalness: .05 });
  const baffle = new THREE.MeshStandardMaterial({ color: '#101213', roughness: .79, metalness: .04 });

  turnedLensPart(lens, materials.black, [
    [.912, .433], [.944, .46], [.952, .502], [.951, .559], [.932, .587], [.904, .609]
  ]);
  turnedLensPart(lens, trim, [[.930, .572], [.929, .589], [.917, .606], [.899, .613]]);
  turnedLensPart(lens, barrel, [
    [.902, .599], [.916, .631], [.916, .754], [.908, .785], [.885, .803], [.881, .824],
    [.887, .841], [.889, .984], [.887, 1.005], [.867, 1.018], [.867, 1.164],
    [.868, 1.183], [.874, 1.207], [.874, 1.411], [.872, 1.438], [.855, 1.453]
  ]);
  turnedLensPart(lens, trim, [
    [.872, 1.435], [.867, 1.448], [.856, 1.461], [.836, 1.465], [.816, 1.46],
    [.803, 1.45], [.793, 1.449], [.792, 1.459], [.77, 1.46], [.756, 1.454]
  ]);
  lensGrip(lens, ribbed, .891, .842, 1.003, 164);
  lensGrip(lens, ribbed, .876, 1.202, 1.43, 164);
  turnedLensPart(lens, barrel, [
    [.757, 1.454], [.742, 1.441], [.711, 1.427], [.638, 1.427], [.623, 1.414], [.624, 1.396]
  ]);
  turnedLensPart(lens, baffle, [
    [.625, 1.415], [.613, 1.411], [.603, 1.393], [.58, 1.386], [.565, 1.363], [.557, 1.36],
    [.547, 1.34], [.526, 1.333], [.512, 1.318], [.482, 1.311], [.469, 1.299],
    [.447, 1.296], [.439, 1.280], [.414, 1.257], [.348, 1.241], [.295, 1.236], [.29, 1.214]
  ]);
  turnedLensPart(lens, trim, [[.519, 1.328], [.508, 1.337], [.503, 1.333], [.5, 1.32]]);
  printedFace(lens, [1.56, 1.56], [0, 0, 1.431], 'front', rimText, [1024, 1024]);

  barrelPrint(lens, .870, 1.026, 1.156, 1.38, 1.68, 512, (ctx, width, height) => {
    ctx.font = '500 35px Arial, sans-serif';
    ctx.fillStyle = '#c8c7c0';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ['50', '35', '24', '16', '•'].forEach((number, index) => {
      ctx.fillText(number, width * (.10 + index * .20), height / 2);
    });
  });
  barrelPrint(lens, .919, .64, .758, 1.34, .48, 256, (ctx, width, height) => {
    ctx.font = '600 49px Arial, sans-serif';
    ctx.fillStyle = '#cbc9c3';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('NIKKOR', width / 2, height / 2);
  });
  const index = new THREE.Mesh(
    new THREE.SphereGeometry(.029, 16, 8),
    new THREE.MeshStandardMaterial({ color: '#e2ded1', roughness: .32, metalness: .06 })
  );
  index.scale.set(1, .37, .72);
  index.position.set(0, .917, .709);
  lens.add(index);
  lensGlass(lens);
}

function makeTop(parent, materials, labels) {
  const { shell, black, alloy, metal, seam, red } = materials;
  const finder = .417;
  profile(parent, shell, [
    [-.127, .69], [-.122, .934], [-.046, 1.146], [.102, 1.248],
    [.703, 1.248], [.862, 1.153], [.942, .932], [.951, .69]
  ], .64, .053, -.426, .112);

  const visor = profile(parent, materials.visor, [
    [-.116, 0], [-.086, .180], [.021, .454], [.135, .505],
    [.695, .505], [.800, .443], [.907, .169], [.943, -.005], [.730, .073], [.088, .073]
  ], .092, .044, .339, .098);
  visor.rotation.x = -.456;
  visor.position.y = .73;
  const logoPosition = visor.localToWorld(new THREE.Vector3(finder, .360, .140));
  const wordmark = nikonWordmark(labels, [.72, .192], logoPosition.toArray(), 'front');
  if (wordmark) wordmark.rotation.x = -.456;

  const flashLever = plate(parent, black, [.055, .128, .175], [.928, .854, .012], .024);
  flashLever.rotation.x = -.22;
  plate(parent, seam, [.052, .067, .135], [.961, .863, .020], .022);
  for (const z of [-.013, .020, .053]) {
    plate(parent, black, [.006, .045, .007], [.989, .862, z], .002);
  }

  plate(parent, black, [.642, .064, .477], [finder, 1.295, -.175], .017);
  plate(parent, metal, [.565, .032, .416], [finder, 1.328, -.172], .012);
  plate(parent, black, [.421, .036, .376], [finder, 1.343, -.182], .015);
  for (const side of [-1, 1]) {
    plate(parent, metal, [.061, .052, .383], [finder + side * .245, 1.354, -.183], .009);
    plate(parent, alloy, [.041, .013, .367], [finder + side * .236, 1.386, -.188], .005);
  }
  for (const x of [-.093, 0, .093]) {
    cylinder(parent, alloy, .016, .007, [finder + x, 1.366, -.23], 'y', 12);
  }
  cylinder(parent, metal, .024, .007, [finder, 1.366, -.31], 'y', 12);

  const modeX = -.528;
  const modeZ = -.130;
  cylinder(parent, black, .299, .052, [modeX, .773, modeZ], 'y');
  cylinder(parent, metal, .285, .106, [modeX, .837, modeZ], 'y', 64);
  knurl(parent, black, .286, .082, [modeX, .834, modeZ], 86, 'y');
  cylinder(parent, seam, .273, .017, [modeX, .895, modeZ], 'y', 64);
  labels.print([.54, .54], [modeX, .906, modeZ], 'top', (ctx, width) => {
    ctx.font = `600 ${width * .101}px Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ['S', 'A', 'M', 'EFCT', 'U2', 'U1', 'SCN', 'AUTO', 'P'].forEach((label, i, marks) => {
      const angle = i * 2 * HALF_TURN / marks.length;
      ctx.fillStyle = label === 'AUTO' ? '#8cb28a' : '#e4e1da';
      ctx.save();
      ctx.translate(width * (.5 + .36 * Math.sin(angle)), width * (.5 - .36 * Math.cos(angle)));
      ctx.rotate(angle);
      ctx.fillText(label, 0, 0, width * .24);
      ctx.restore();
    });
  }, [256, 256]);
  plate(parent, metal, [.213, .026, .091], [-.278, .780, -.430], .015);
  plate(parent, black, [.104, .024, .065], [-.295, .801, -.433], .012);
  labels.text('▣', [.083, .057], [-.405, .800, -.418], 'top');

  const shutterX = -1.173;
  const shutterZ = .569;
  cylinder(parent, black, .252, .058, [shutterX, .786, shutterZ], 'y', 48);
  cylinder(parent, metal, .217, .026, [shutterX, .827, shutterZ], 'y', 48);
  cylinder(parent, seam, .168, .039, [shutterX, .854, shutterZ], 'y', 48);
  cylinder(parent, black, .153, .022, [shutterX, .878, shutterZ], 'y', 48);
  plate(parent, seam, [.116, .042, .074], [-1.345, .830, .649], .017).rotation.y = -.48;
  labels.text('OFF   ON', [.224, .039], [shutterX, .842, shutterZ - .185], 'top', '#aaa9a4');

  for (const [x, z, mark] of [[-.928, .439, ''], [-1.145, .285, 'ISO'], [-1.322, .233, '±']]) {
    cylinder(parent, black, .071, .038, [x, .757, z], 'y', 30);
    cylinder(parent, shell, .059, .018, [x, .783, z], 'y', 30);
    if (mark) labels.text(mark, [.089, .050], [x, .794, z], 'top');
    else cylinder(parent, red, .023, .011, [x, .798, z], 'y', 20);
  }

  cylinder(parent, black, .238, .069, [-1.425, .748, -.344], 'y', 56);
  cylinder(parent, metal, .232, .077, [-1.425, .773, -.344], 'y', 56);
  knurl(parent, black, .232, .067, [-1.425, .773, -.344], 75, 'y');
  cylinder(parent, shell, .213, .019, [-1.425, .82, -.344], 'y', 56);

  for (const [x, z] of [[-1.622, .258], [1.607, .133]]) {
    const socket = plate(parent, metal, [.125, .141, .153], [x, .626, z], .041);
    socket.rotation.z = x > 0 ? -.19 : .19;
    const strap = ring(parent, alloy, .073, .021, [x * 1.052, .621, z + .014]);
    strap.rotation.set(.14, x > 0 ? .32 : -.32, x > 0 ? -.15 : .15);
    strap.scale.set(.91, 1.16, 1);
  }
  for (const [x, z] of [[1.284, .061], [1.342, .061], [1.313, .015], [1.37, .015], [1.34, -.034]]) {
    cylinder(parent, black, .017, .013, [x, .727, z], 'y', 14);
  }
}

function makeRear(parent, materials, labels) {
  const { shell, black, rubber, metal, seam } = materials;
  rearPanel(parent, black, [2.379, 1.452, .136], [.394, -.228, -.522], .136);
  rearPanel(parent, seam, [2.362, 1.431, .065], [.393, -.229, -.585], .130);
  rearPanel(parent, shell, [2.327, 1.398, .044], [.393, -.229, -.615], .109);
  rearPanel(parent, black, [2.212, 1.324, .018], [.407, -.233, -.641], .077);
  rearPanel(parent, materials.lcdGlass, [2.194, 1.305, .011], [.407, -.233, -.650], .062);
  const displayMap = texture(192, 128, (ctx, width, height) => {
    const glass = ctx.createLinearGradient(0, height, width, 0);
    glass.addColorStop(0, '#10151c');
    glass.addColorStop(.66, '#1c222a');
    glass.addColorStop(1, '#353b42');
    ctx.fillStyle = glass;
    ctx.fillRect(0, 0, width, height);
  });
  const screen = face(parent, new THREE.MeshBasicMaterial({ map: displayMap, color: '#ffffff', toneMapped: false }),
    [1.765, 1.185], [.515, -.257, -.665], 'rear');
  screen.name = 'Rear monitor';
  nikonWordmark(labels, [.354, .087], [.42, -.869, -.666], 'rear');
  labels.text('DISP', [.145, .069], [-.581, -.611, -.666], 'rear', '#cfcdc7', false);
  for (const [y, character] of [[.235, '+'], [-.107, '−']]) {
    labels.print([.189, .095], [-.573, y, -.666], 'rear', (ctx, width, height) => {
      const center = width * .43;
      ctx.strokeStyle = '#d8d7d2';
      ctx.lineWidth = height * .055;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(center, height * .43, height * .24, 0, 2 * HALF_TURN);
      ctx.moveTo(center + height * .16, height * .61);
      ctx.lineTo(center + height * .31, height * .77);
      ctx.stroke();
      ctx.fillStyle = '#d8d7d2';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `600 ${height * .42}px Arial, sans-serif`;
      ctx.fillText(character, center, height * .44);
      if (character === '−') ctx.fillText('?', width * .76, height * .48);
    });
  }

  profile(parent, rubber, [
    [-1.576, -.872], [-1.538, -.845], [-1.533, -.433], [-1.500, -.179], [-1.470, -.066],
    [-1.375, .040], [-1.262, .073], [-1.018, .081], [-.943, .124], [-.950, .385],
    [-1.036, .444], [-1.548, .460], [-1.634, .415], [-1.664, .292], [-1.648, .115], [-1.603, -.057]
  ], .048, .010, -.541, .088);
  const eyecupX = .411;
  profile(parent, materials.eyecup, [
    [-.073, .588], [-.124, .714], [-.114, 1.084], [-.014, 1.217],
    [.119, 1.248], [.701, 1.248], [.831, 1.205], [.919, 1.071], [.925, .725], [.872, .579]
  ], .254, .050, -.714, .133);
  rearPanel(parent, black, [.947, .634, .063], [eyecupX, .915, -.768], .191);
  rearPanel(parent, materials.eyecup, [.854, .560, .063], [eyecupX, .919, -.799], .160);
  rearPanel(parent, black, [.704, .451, .033], [eyecupX, .925, -.833], .120);
  rearPanel(parent, shell, [.528, .362, .020], [eyecupX, .950, -.849], .083);
  rearPanel(parent, black, [.429, .313, .019], [eyecupX, .962, -.865], .074);
  rearPanel(parent, materials.finder, [.386, .258, .013], [eyecupX, .974, -.874], .064);
  printedFace(parent, [.381, .252], [eyecupX, .974, -.890], 'rear', (ctx, width, height) => {
    const glass = ctx.createRadialGradient(width * .48, height * .45, width * .04, width * .48, height * .49, width * .56);
    glass.addColorStop(0, '#090907ee');
    glass.addColorStop(.51, '#19170ec2');
    glass.addColorStop(.77, '#64512d4c');
    glass.addColorStop(1, '#201a12ea');
    ctx.fillStyle = glass;
    ctx.beginPath();
    ctx.roundRect(0, 0, width, height, height * .19);
    ctx.fill();
    ctx.strokeStyle = '#b4984d38';
    ctx.lineWidth = height * .033;
    ctx.beginPath();
    ctx.roundRect(width * .10, height * .12, width * .80, height * .76, height * .18);
    ctx.stroke();
  }, [192, 128]);
  plate(parent, black, [.154, .076, .025], [eyecupX, .730, -.871], .013);
  cylinder(parent, metal, .122, .094, [-.175, .914, -.565], 'z', 48);
  knurl(parent, black, .122, .087, [-.175, .914, -.563], 33);
  plate(parent, black, [.230, .115, .029], [1.267, .642, -.501], .048);
  plate(parent, shell, [.182, .082, .021], [1.267, .645, -.522], .034);
  labels.print([.127, .057], [1.267, .644, -.536], 'rear', (ctx, width, height) => {
    ctx.strokeStyle = '#d4d2cd';
    ctx.lineWidth = height * .075;
    ctx.strokeRect(width * .25, height * .14, width * .50, height * .72);
    for (const x of [.14, .86]) {
      ctx.beginPath();
      ctx.moveTo(width * x, height * .30);
      ctx.lineTo(width * x, height * .70);
      ctx.stroke();
    }
  });

  const buttonX = -1.20;
  const buttonY = -.160;
  cylinder(parent, black, .258, .049, [buttonX, buttonY, -.547], 'z', 64);
  ring(parent, seam, .232, .014, [buttonX, buttonY, -.574]);
  cylinder(parent, metal, .220, .039, [buttonX, buttonY, -.585], 'z', 64);
  ring(parent, black, .210, .012, [buttonX, buttonY, -.612]);
  cylinder(parent, black, .113, .022, [buttonX, buttonY, -.615], 'z', 48);
  cylinder(parent, shell, .077, .035, [buttonX, buttonY, -.650], 'z', 48);
  labels.text('OK', [.144, .098], [buttonX, buttonY, -.671], 'rear');

  const playbackControls = {};
  for (const [index, name] of [[0, 'previous'], [1, 'up'], [2, 'next'], [3, 'down']]) {
    const angle = index * HALF_TURN / 2;
    const x = buttonX + .163 * Math.cos(angle);
    const y = buttonY + .163 * Math.sin(angle);
    const anchor = new THREE.Group();
    anchor.position.set(x, y, -.617);
    anchor.name = `Rear multi-selector ${name}`;
    parent.add(anchor);
    plate(parent, seam, [.022, .083, .014], [x, y, -.610], .005).rotation.z = angle;
    if (index % 2 === 0) playbackControls[name] = anchor;
  }

  plate(parent, black, [.501, .226, .061], [-1.199, -.754, -.528], .088);
  for (const [mark, x, y, radius, print] of [
    ['AE-L', -.923, .624, .087], ['i', -1.044, -.527, .078], ['MENU', -1.332, -.527, .080],
    ['playback', -1.049, -.758, .079, rearPlaybackMark],
    ['delete', -1.333, -.758, .079, rearDeleteMark]
  ]) {
    cylinder(parent, black, radius + .017, .031, [x, y, -.544], 'z', 36);
    cylinder(parent, seam, radius, .024, [x, y, -.570], 'z', 36);
    cylinder(parent, metal, radius - .012, .019, [x, y, -.586], 'z', 36);
    const size = [radius * 1.65, mark.length > 2 ? .089 : .142];
    if (print) labels.print([.111, .116], [x, y, -.598], 'rear', print, [144, 144]);
    else labels.text(mark, size, [x, y, -.599], 'rear');
  }
  labels.text('AF-L', [.109, .051], [-.923, .593, -.600], 'rear');
  cylinder(parent, black, .026, .014, [-.984, -.419, -.547], 'z', 24);
  cylinder(parent, materials.led, .013, .010, [-.984, -.419, -.557], 'z', 24);

  const screenControl = new THREE.Object3D();
  screenControl.name = 'Rear multi-selector';
  screenControl.position.set(buttonX, buttonY, -.660);
  parent.add(screenControl);
  return { screen, screenControl, playbackControls };
}

function rearPlaybackMark(ctx, width, height) {
  ctx.strokeStyle = '#d6d6d3';
  ctx.fillStyle = '#d6d6d3';
  ctx.lineWidth = width * .065;
  ctx.strokeRect(width * .12, height * .22, width * .76, height * .56);
  ctx.beginPath();
  ctx.moveTo(width * .39, height * .34);
  ctx.lineTo(width * .67, height * .50);
  ctx.lineTo(width * .39, height * .66);
  ctx.fill();
}

function rearDeleteMark(ctx, width, height) {
  ctx.strokeStyle = '#d6d6d3';
  ctx.lineWidth = width * .065;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(width * .23, height * .29);
  ctx.lineTo(width * .77, height * .29);
  ctx.moveTo(width * .37, height * .28);
  ctx.lineTo(width * .42, height * .17);
  ctx.lineTo(width * .58, height * .17);
  ctx.lineTo(width * .63, height * .28);
  ctx.moveTo(width * .30, height * .32);
  ctx.lineTo(width * .38, height * .83);
  ctx.lineTo(width * .62, height * .83);
  ctx.lineTo(width * .70, height * .32);
  ctx.moveTo(width * .50, height * .42);
  ctx.lineTo(width * .50, height * .73);
  ctx.stroke();
}

function nikonWordmark(labels, size, position, side) {
  return labels.print(size, position, side, (ctx, width, height) => {
    ctx.fillStyle = '#f0efeb';
    ctx.font = `italic 900 ${height * .79}px Arial Black, Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Nikon', width * .50, height * .535, width * .93);
  });
}

function gripMesh(parent, material, contour) {
  const sides = 48;
  const positions = [];
  const uvs = [];
  const indices = [];
  const easedOutline = value => Math.sign(value) * Math.abs(value) ** .74;

  contour.forEach(([y, x, z, radiusX, radiusZ], row) => {
    for (let i = 0; i <= sides; i++) {
      const turn = i / sides;
      const angle = turn * 2 * HALF_TURN;
      positions.push(x + radiusX * easedOutline(Math.cos(angle)), y, z + radiusZ * easedOutline(Math.sin(angle)));
      const height = (y - contour[0][0]) / (contour.at(-1)[0] - contour[0][0]);
      uvs.push(turn * 2.1, height * 1.63);
      if (row && i < sides) {
        const top = row * (sides + 1) + i;
        const bottom = top - sides - 1;
        indices.push(bottom, top, bottom + 1, bottom + 1, top, top + 1);
      }
    }
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const normals = geometry.attributes.normal;
  const shared = new THREE.Vector3();
  const edge = new THREE.Vector3();
  for (let row = 0; row < contour.length; row++) {
    const start = row * (sides + 1);
    shared.fromBufferAttribute(normals, start).add(edge.fromBufferAttribute(normals, start + sides)).normalize();
    normals.setXYZ(start, shared.x, shared.y, shared.z);
    normals.setXYZ(start + sides, shared.x, shared.y, shared.z);
  }
  parent.add(new THREE.Mesh(geometry, material));
}

function makeFront(parent, materials, labels) {
  const { shell, black, rubber, metal, seam, red } = materials;
  profile(parent, rubber, [
    [-.984, -.864], [-.987, .317], [-.876, .553], [-.747, .574],
    [.997, .580], [1.474, .572], [1.592, .461], [1.595, -.826], [1.504, -.894]
  ], .050, .016, .436, .090);
  gripMesh(parent, rubber, [
    [-.951, -1.29, .379, .266, .312], [-.924, -1.285, .411, .321, .369],
    [-.843, -1.289, .423, .347, .414], [-.659, -1.31, .422, .346, .431],
    [-.360, -1.329, .423, .338, .45], [-.083, -1.331, .424, .354, .458],
    [.138, -1.31, .425, .371, .462], [.335, -1.274, .414, .406, .469],
    [.477, -1.24, .397, .442, .478], [.541, -1.222, .405, .435, .445],
    [.577, -1.220, .408, .435, .422], [.606, -1.222, .412, .409, .411]
  ]);
  gripMesh(parent, shell, [
    [.561, -1.219, .407, .433, .422], [.593, -1.222, .411, .435, .425],
    [.648, -1.226, .412, .424, .397], [.705, -1.233, .397, .391, .361],
    [.744, -1.235, .381, .317, .313], [.767, -1.235, .373, .196, .235],
    [.777, -1.235, .365, .072, .103], [.779, -1.235, .365, .007, .013]
  ]);
  plate(parent, black, [.625, .051, .637], [-1.280, -.940, .397], .023);
  const accent = profile(parent, red, [
    [-1.658, .491], [-1.608, .530], [-1.322, .514], [-1.523, .493], [-1.671, .463]
  ], .015, .005, .785, .042);
  accent.rotation.y = -.054;

  const dialX = -1.226;
  plate(parent, black, [.437, .106, .047], [dialX, .616, .820], .022);
  cylinder(parent, metal, .175, .073, [dialX, .616, .673], 'y', 56);
  knurl(parent, black, .173, .053, [dialX, .616, .674], 65, 'y');

  plate(parent, black, [.112, .174, .050], [-.659, .578, .456], .046);
  plate(parent, metal, [.082, .144, .036], [-.659, .578, .484], .038);
  plate(parent, materials.afLamp, [.064, .114, .033], [-.659, .578, .503], .030);

  for (const [mark, x, y, rotation, labelOffsetY] of [
    ['Fn1', -.609, -.125, .18, -.168], ['Fn2', -.507, -.609, .57, .153]
  ]) {
    plate(parent, black, [.186, .287, .082], [x, y, .498], .062).rotation.z = rotation;
    plate(parent, seam, [.115, .217, .047], [x, y + .004, .550], .042).rotation.z = rotation;
    plate(parent, black, [.078, .162, .044], [x, y + .008, .567], .028).rotation.z = rotation;
    labels.text(mark, [.164, .092], [x - .029, y + labelOffsetY, .543], 'front');
  }
  plate(parent, black, [.228, .375, .109], [1.454, -.052, .489], .085);
  plate(parent, metal, [.162, .297, .064], [1.454, -.052, .545], .061);
  plate(parent, shell, [.121, .251, .046], [1.454, -.052, .581], .048);
  for (const x of [1.431, 1.454, 1.477]) {
    plate(parent, seam, [.008, .140, .014], [x, -.052, .602], .004);
  }

  plate(parent, black, [.201, .286, .019], [1.455, -.690, .513], .030);
  labels.print([.178, .252], [1.455, -.691, .525], 'front', (ctx, width, height) => {
    ctx.fillStyle = '#e5e0d8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `italic 700 ${height * .53}px Arial, sans-serif`;
    ctx.fillText('Z', width * .49, height * .31);
    ctx.font = `700 ${height * .34}px Arial, sans-serif`;
    ctx.fillText('50', width * .50, height * .77);
  }, [128, 192]);
}

function makePorts(parent, materials, labels) {
  const { shell, black, rubber, metal, seam } = materials;
  plate(parent, rubber, [.105, 1.38, .19], [1.579, -.208, .317], .047);
  for (const [y, height, top, bottom] of [[.085, .544, 'MIC'], [-.501, .588, 'USB', 'HDMI']]) {
    plate(parent, black, [.035, height + .034, .417], [1.620, y, -.012], .016);
    plate(parent, shell, [.050, height, .392], [1.635, y, -.012], .022);
    plate(parent, seam, [.051, height * .37, .062], [1.652, y, -.203], .017);
    plate(parent, black, [.025, .011, .175], [1.666, y, .004], .004);
    labels.text(top, [.248, .079], [1.664, y + .150, .018], 'right', '#75777a');
    if (bottom) labels.text(bottom, [.233, .078], [1.664, y - .146, .018], 'right', '#75777a', false);
  }
  labels.text('Wi-Fi', [.176, .058], [1.648, .437, .036], 'right', '#76787a');
  plate(parent, metal, [.124, .920, .160], [1.556, -.296, -.408], .049);
  plate(parent, seam, [.102, .211, .171], [1.555, .254, -.401], .039);
  const enclosureScrew = cylinder(parent, black, .029, .013, [1.652, .441, -.100], 'z', 20);
  enclosureScrew.rotation.y = HALF_TURN / 2;
  plate(parent, seam, [.015, .009, .037], [1.660, .441, -.1], .004).rotation.x = -.38;
  plate(parent, black, [.025, .084, .232], [1.576, -.843, -.187], .012);
}

export function createCameraModel() {
  const object = new THREE.Group();
  object.name = 'Z 50 camera';
  const labels = createLabels(object);
  const casingGrain = surfaceGrain(false);
  const gripGrain = surfaceGrain(true);
  const materials = {
    shell: new THREE.MeshStandardMaterial({ color: '#191b1e', roughness: .65, metalness: .13, bumpMap: casingGrain, bumpScale: .006 }),
    visor: new THREE.MeshStandardMaterial({ color: '#111315', roughness: .81, metalness: .05, bumpMap: casingGrain, bumpScale: .004 }),
    black: new THREE.MeshStandardMaterial({ color: '#0d0f10', roughness: .59, metalness: .09 }),
    rubber: new THREE.MeshStandardMaterial({ color: '#262a2d', map: rubberColor(gripGrain), roughness: .62, bumpMap: gripGrain, bumpScale: .043 }),
    eyecup: new THREE.MeshStandardMaterial({ color: '#141517', roughness: .71, metalness: .03, bumpMap: casingGrain, bumpScale: .002 }),
    alloy: new THREE.MeshStandardMaterial({ color: '#97999c', roughness: .29, metalness: .67 }),
    metal: new THREE.MeshStandardMaterial({ color: '#24262a', roughness: .41, metalness: .38 }),
    seam: new THREE.MeshStandardMaterial({ color: '#25282b', roughness: .53, metalness: .22 }),
    red: new THREE.MeshStandardMaterial({ color: '#b72224', roughness: .61, metalness: .06 }),
    afLamp: new THREE.MeshPhysicalMaterial({ color: '#858681', roughness: .50, metalness: .20, clearcoat: .43 }),
    led: new THREE.MeshStandardMaterial({ color: '#4c6046', roughness: .32, emissive: '#859b73', emissiveIntensity: .10 }),
    finder: new THREE.MeshPhysicalMaterial({ color: '#29251d', roughness: .27, metalness: .45, clearcoat: .71 }),
    lcdGlass: new THREE.MeshStandardMaterial({ color: '#17191c', roughness: .32, metalness: .25 })
  };
  const { shell, black } = materials;

  profile(object, shell, [
    [-1.609, -.895], [-1.613, .231], [-1.646, .416], [-1.611, .575], [-1.487, .683],
    [-.728, .708], [-.232, .723], [.857, .711], [1.452, .685], [1.584, .583],
    [1.622, .463], [1.615, -.822], [1.568, -.926], [-1.517, -.951]
  ], .876, .043, -.452, .114);
  plate(object, black, [3.233, .083, .907], [-.005, -.920, -.008], .039);
  plate(object, materials.seam, [3.185, .027, .89], [-.006, -.882, -.014], .013);
  plate(object, shell, [3.205, 1.221, .111], [-.017, -.294, -.451], .053);

  makeFront(object, materials, labels);
  makeTop(object, materials, labels);
  makePorts(object, materials, labels);
  makeLens(object, materials);
  const playback = makeRear(object, materials, labels);
  batchStaticMeshes(object);
  return { object, ...playback };
}
