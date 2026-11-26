import { createTimeline } from 'animejs';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createCameraModel } from './camera-model.js';

const frameSize = 1024;
const frameCount = 48;

function createTurn(pose) {
  return createTimeline({ autoplay: false, defaults: { ease: 'inOutSine' } })
    .add(pose, { yaw: -.18, pitch: .23, roll: -.10, depth: .12, size: .99, duration: 190 }, 55)
    .add(pose, { yaw: -1.54, pitch: .29, roll: .15, depth: .42, size: 1.045, duration: 285, ease: 'inQuad' }, 245)
    .add(pose, { yaw: -3.23, pitch: -.07, roll: -.045, depth: -.04, size: 1.02, duration: 315, ease: 'outCubic' }, 530)
    .add(pose, { yaw: -Math.PI, pitch: .012, roll: 0, depth: 0, size: 1.03, duration: 125 }, 845);
}

// Bake studio-lit frames so the scroll turn doesn't reserve a WebGL context on visitors' devices.
export async function renderCameraFrames(saveFrame) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(frameSize, frameSize, false);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, .1, 42);
  camera.position.z = 11;
  const { object, screen, screenControl, playbackControls } = createCameraModel();
  screen.material.color.set('#131517');
  scene.add(object);

  const studio = new RoomEnvironment();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const reflections = pmrem.fromScene(studio, .07);
  scene.environment = reflections.texture;
  scene.environmentIntensity = .55;
  studio.dispose();
  pmrem.dispose();
  for (const [color, intensity, position] of [
    [0xfff6e9, 2.16, [-3, 5, 6]],
    [0xe8efff, 1.42, [4, 2, -5]],
    [0xffffff, 1.18, [-4, 3, -4]],
    [0xe8f2ff, .58, [4, 1, 3]]
  ]) {
    const light = new THREE.DirectionalLight(color, intensity);
    light.position.set(...position);
    scene.add(light);
  }
  scene.add(new THREE.HemisphereLight(0xecf1fa, 0x77727b, .7));

  const pose = { yaw: -.32, pitch: .14, roll: -.047, depth: 0, size: 1 };
  const turn = createTurn(pose);
  const frames = [];
  const scale = 1.28;

  try {
    for (let index = 0; index < frameCount; index++) {
      turn.seek(index / (frameCount - 1) * 1000, true);
      object.position.z = pose.depth * scale;
      object.rotation.set(pose.pitch, pose.yaw, pose.roll, 'YXZ');
      object.scale.setScalar(scale * pose.size);
      renderer.render(scene, camera);

      const filename = `${String(index).padStart(2, '0')}.webp`;
      const still = index === 0 || index === frameCount - 1;
      await saveFrame(filename, renderer.domElement.toDataURL('image/webp', still ? .95 : .92));
      frames.push(filename);
    }

    const project = point => {
      point.project(camera);
      return [(point.x * .5 + .5) * frameSize, (-point.y * .5 + .5) * frameSize]
        .map(value => Number(value.toFixed(3)));
    };
    const { width, height } = screen.geometry.parameters;
    const bounds = new THREE.Box3().setFromObject(object);
    const projectControl = control => project(control.getWorldPosition(new THREE.Vector3()));
    return {
      width: frameSize,
      height: frameSize,
      frames,
      rearBottom: project(new THREE.Vector3(0, bounds.min.y, bounds.max.z))[1],
      screenAspect: width / height,
      screen: [[-1, 1], [1, 1], [1, -1], [-1, -1]]
        .map(([x, y]) => project(screen.localToWorld(new THREE.Vector3(x * width / 2, y * height / 2, 0)))),
      control: projectControl(screenControl),
      playbackControls: Object.fromEntries(Object.entries(playbackControls)
        .map(([name, control]) => [name, projectControl(control)]))
    };
  } finally {
    turn.cancel();
    reflections.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}

// Load each generated frame as a CanvasImageSource and save the sheet as a WebP data URL.
export async function packCameraFrames(manifest, loadFrame, saveAtlas) {
  const { frames, ...camera } = manifest;
  const { width, height } = camera;
  const cellWidth = Math.round(width * .625);
  const cellHeight = Math.round(height * .625);
  const columns = 3;
  const rows = 4;
  const framesPerSheet = columns * rows;
  const canvas = document.createElement('canvas');
  canvas.width = cellWidth * columns;
  canvas.height = cellHeight * rows;
  const context = canvas.getContext('2d');
  context.imageSmoothingQuality = 'high';
  const preview = { file: 'preview.webp', columns: 8 };
  const previewWidth = Math.round(width * .21875);
  const previewHeight = Math.round(height * .21875);
  const previewCanvas = document.createElement('canvas');
  previewCanvas.width = preview.columns * previewWidth;
  previewCanvas.height = Math.ceil(frames.length / preview.columns) * previewHeight;
  const previewContext = previewCanvas.getContext('2d');
  previewContext.imageSmoothingQuality = 'high';
  const atlases = [];

  for (let start = 0; start < frames.length; start += framesPerSheet) {
    context.clearRect(0, 0, canvas.width, canvas.height);
    const sheet = frames.slice(start, start + framesPerSheet);
    for (const [index, name] of sheet.entries()) {
      const column = index % columns;
      const row = Math.floor(index / columns);
      const frame = await loadFrame(name);
      context.drawImage(frame, column * cellWidth, row * cellHeight, cellWidth, cellHeight);
      const previewIndex = start + index;
      const previewX = previewIndex % preview.columns * previewWidth;
      const previewY = Math.floor(previewIndex / preview.columns) * previewHeight;
      previewContext.drawImage(frame, previewX, previewY, previewWidth, previewHeight);
    }
    const filename = `atlas-${atlases.length}.webp`;
    await saveAtlas(filename, canvas.toDataURL('image/webp', .90));
    atlases.push(filename);
  }

  await saveAtlas(preview.file, previewCanvas.toDataURL('image/webp', .8));
  return {
    ...camera, frameCount: frames.length, lens: frames[0], rear: frames.at(-1), preview, atlases, columns, rows,
    revision: 3
  };
}
