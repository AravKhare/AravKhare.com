import { Mesh, Program, Renderer, Texture, Triangle } from 'ogl';

// React Bits MorphSlider with contained images and the camera's existing controls.
const vertexShader = `
attribute vec2 position;
attribute vec2 uv;
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

const fragmentShader = `
precision highp float;

uniform sampler2D tCurrent;
uniform sampler2D tNext;
uniform vec2 uResolution;
uniform vec2 uCurrentSize;
uniform vec2 uNextSize;
uniform float uProgress;
uniform float uDir;
uniform int uMode;
uniform float uIntensity;
uniform float uScale;
uniform float uAberration;
uniform float uDrift;
uniform float uTime;
uniform float uReduce;
uniform vec2 uPointer;
uniform vec3 uOverlay;

varying vec2 vUv;

const float PI = 3.14159265359;

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p *= 2.0;
    a *= 0.5;
  }
  return v;
}

mat2 rot(float a) {
  float s = sin(a);
  float c = cos(a);
  return mat2(c, -s, s, c);
}

vec2 containUV(vec2 uv, vec2 res, vec2 img) {
  float rA = res.x / max(res.y, 1.0);
  float iA = img.x / max(img.y, 1.0);
  vec2 s = vec2(1.0);
  float ratio = rA / max(iA, 0.0001);
  if (ratio > 1.0) {
    s.x = ratio;
  } else {
    s.y = 1.0 / ratio;
  }
  return (uv - 0.5) * s + 0.5;
}

void main() {
  float p = clamp(uProgress, 0.0, 1.0);
  float env = sin(p * PI);

  vec2 uv = vUv;

  uv += vec2(sin(uTime * 0.25 + uv.y * 4.0), cos(uTime * 0.22 + uv.x * 4.0)) * uDrift * 0.008;
  uv = (uv - 0.5) * (1.0 - uDrift * 0.02 * sin(uTime * 0.4)) + 0.5;

  vec2 uvC = uv;
  vec2 uvN = uv;
  float m = smoothstep(0.0, 1.0, p);

  if (uReduce < 0.5) {
    if (uMode == 3) {
      vec2 c = uv - 0.5;
      float r = length(c);
      float ang = env * uIntensity * 3.5 * (1.0 - r);
      uvC = rot(ang) * c + 0.5;
      uvN = rot(-ang) * c + 0.5;
      m = smoothstep(0.0, 1.0, p);
    } else if (uMode == 1) {
      float d = distance(uv, uPointer);
      float ring = p * 1.6;
      float wave = sin((d - ring) * 30.0) * env;
      vec2 dir = normalize(uv - uPointer + 1e-4);
      vec2 disp = dir * wave * uIntensity * 0.25;
      uvC = uv + disp;
      uvN = uv + disp * 0.6;
      m = 1.0 - smoothstep(ring - 0.03, ring + 0.03, d);
    } else if (uMode == 2) {
      float slices = 14.0;
      float row = floor(uv.y * slices);
      float rnd = hash11(row);
      vec2 disp = vec2((rnd - 0.5) * env * uIntensity * 0.6, 0.0);
      uvC = uv + disp;
      uvN = uv + disp;
      float localX = uDir > 0.0 ? uv.x : 1.0 - uv.x;
      float th = p * 1.5 - 0.25 + (rnd - 0.5) * 0.25;
      m = 1.0 - smoothstep(th - 0.06, th + 0.06, localX);
    } else {
      float nn = fbm(uv * uScale + uTime * 0.03);
      float warp = fbm(uv * uScale * 1.7 - uTime * 0.02);
      vec2 g = vec2(nn, warp) - 0.5;
      uvC = uv + g * uIntensity * 0.5 * p;
      uvN = uv - g * uIntensity * 0.5 * (1.0 - p);
      m = smoothstep(nn - 0.15, nn + 0.15, p);
    }
  }

  vec2 sC = containUV(uvC, uResolution, uCurrentSize);
  vec2 sN = containUV(uvN, uResolution, uNextSize);

  float ca = uReduce < 0.5 ? uAberration * env * 0.03 : 0.0;

  vec3 colC = vec3(
    texture2D(tCurrent, sC + vec2(ca, 0.0)).r,
    texture2D(tCurrent, sC).g,
    texture2D(tCurrent, sC - vec2(ca, 0.0)).b
  );
  vec3 colN = vec3(
    texture2D(tNext, sN + vec2(ca, 0.0)).r,
    texture2D(tNext, sN).g,
    texture2D(tNext, sN - vec2(ca, 0.0)).b
  );

  vec2 insideC = step(vec2(0.0), sC) * step(sC, vec2(1.0));
  vec2 insideN = step(vec2(0.0), sN) * step(sN, vec2(1.0));
  vec3 matte = vec3(0.0745, 0.0824, 0.0902);
  colC = mix(matte, colC, insideC.x * insideC.y);
  colN = mix(matte, colN, insideN.x * insideN.y);
  vec3 col = mix(colC, colN, m);

  float vig = (1.0 - smoothstep(0.25, 1.25, length(uv - 0.5)));
  col = mix(col, uOverlay, (1.0 - vig) * env * 0.12);

  gl_FragColor = vec4(col, 1.0);
}
`;

export function createLCDMorph(screen) {
  const canvas = document.createElement('canvas');
  const attributes = { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' };
  if (!canvas.getContext('webgl', attributes)) return null;

  const renderer = new Renderer({ ...attributes, canvas, webgl: 1, dpr: 1 });
  const { gl } = renderer;
  const currentTexture = new Texture(gl, { generateMipmaps: false });
  const nextTexture = new Texture(gl, { generateMipmaps: false });
  const uniforms = {
    tCurrent: { value: currentTexture },
    tNext: { value: nextTexture },
    uCurrentSize: { value: [1, 1] },
    uNextSize: { value: [1, 1] },
    uProgress: { value: 0 },
    uDir: { value: 1 },
    uResolution: { value: [1, 1] },
    uMode: { value: 0 },
    uIntensity: { value: 0.55 },
    uScale: { value: 2.4 },
    uAberration: { value: 0.35 },
    uDrift: { value: 0 },
    uTime: { value: 0 },
    uReduce: { value: 0 },
    uPointer: { value: [0.5, 0.5] },
    uOverlay: { value: [0, 0, 0] }
  };
  const program = new Program(gl, { vertex: vertexShader, fragment: fragmentShader, uniforms, depthTest: false, depthWrite: false });
  const mesh = new Mesh(gl, { geometry: new Triangle(gl), program });
  canvas.className = 'camera-lcd-morph';
  canvas.setAttribute('aria-hidden', 'true');

  let frame = 0;
  let failed = false;
  const stop = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    canvas.remove();
  };
  canvas.addEventListener('webglcontextlost', () => {
    failed = true;
    stop();
  });

  return {
    stop,
    play(previous, next, direction) {
      if (failed) return false;
      stop();
      const width = Math.min(screen.clientWidth, 384);
      const height = Math.round(width * screen.clientHeight / screen.clientWidth);
      if (!(width > 0 && height > 0)) return false;
      renderer.setSize(width, height);
      canvas.style.width = '100%';
      canvas.style.height = '100%';
      currentTexture.image = previous;
      nextTexture.image = next;
      uniforms.uResolution.value = [parseFloat(screen.style.width), parseFloat(screen.style.height)];
      uniforms.uCurrentSize.value = [previous.naturalWidth, previous.naturalHeight];
      uniforms.uNextSize.value = [next.naturalWidth, next.naturalHeight];
      uniforms.uDir.value = direction;
      uniforms.uTime.value = performance.now() * 0.001;
      uniforms.uProgress.value = 0;
      try {
        renderer.render({ scene: mesh });
      } catch {
        failed = true;
        return false;
      }
      screen.append(canvas);

      const start = performance.now();
      const tick = now => {
        const progress = (now - start) / 650;
        if (progress >= 1 || screen.hidden || document.hidden) {
          stop();
          return;
        }
        uniforms.uProgress.value = progress * progress * (3 - 2 * progress);
        renderer.render({ scene: mesh });
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
      return true;
    }
  };
}

