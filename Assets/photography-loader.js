(() => {
  const loader = document.getElementById('photo-loader');
  const canvas = loader.querySelector('canvas');
  const context = canvas.getContext('2d');
  if (!context) return;

  const root = document.documentElement;
  const status = loader.querySelector('[role="status"]');
  const counter = loader.querySelector('.photo-loader-counter');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const events = new AbortController();
  const { signal } = events;
  const started = performance.now();
  const exitDuration = 1480;
  const tau = 2 * Math.PI;
  const rad = Math.PI / 180;
  const dots = Array.from({ length: 96 }, (_, index) => {
    const angle = index * tau / 96 - Math.PI / 2;
    return [Math.cos(angle), Math.sin(angle)];
  });
  const brackets = new Path2D('M-107-89v-18h18 M89-107h18v18 M107 89v18H89 M-89 107h-18V89');
  const clamp = value => Math.max(0, Math.min(1, value));
  const out = value => 1 - (1 - clamp(value)) ** 4;
  const ease = value => {
    const t = clamp(value);
    return t * t * (3 - 2 * t);
  };

  let frame, timer, width, height, lensSize;
  let lockTime = 0;
  let opening = false;
  let exposureTime = 0;
  let targetProgress = 0;
  let ringProgress = 0;
  let lastFrame = started;

  function resize() {
    width = loader.clientWidth;
    height = loader.clientHeight;
    const ratio = Math.min(devicePixelRatio || 1, 1.25, Math.sqrt(900_000 / Math.max(1, width * height)));
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    lensSize = Math.min(.77 * Math.min(width, height), 512) / 384;
  }

  function circle(x, y, radius, color, stroke = false) {
    context.beginPath();
    context.arc(x, y, radius, 0, tau);
    if (stroke) {
      context.strokeStyle = color;
      context.stroke();
    } else {
      context.fillStyle = color;
      context.fill();
    }
  }

  function dottedRing(radius, count, color) {
    context.fillStyle = color;
    context.beginPath();
    for (let index = 0; index < count; index++) {
      const [dx, dy] = dots[index];
      context.moveTo(radius * dx + 1.55, radius * dy);
      context.arc(radius * dx, radius * dy, 1.55, 0, tau);
    }
    context.fill();
  }

  function draw(now) {
    if (signal.aborted) return;
    const age = now - started;
    const sinceLock = lockTime ? now - lockTime : 0;
    const delta = Math.max(0, now - lastFrame);
    // Paint the intermediate poses even if the browser drops a frame during startup.
    if (opening) exposureTime += Math.min(delta, 65);
    const t = exposureTime;
    if (opening && t >= exitDuration) return finish();

    const quiet = motion.matches;
    const hunt = Math.sin((age % 875) / 875 * Math.PI) ** 2;
    const angle = opening
      ? -68 * out(t / 275) - 2.5 * Math.sin(Math.PI * clamp((t - 95) / 230))
      : lockTime ? -2.8 * (1 - out(sinceLock / 140)) : -5 * hunt;
    // The open heptagon contains a circle of radius 124 in the 384-unit viewBox.
    const endScale = (Math.hypot(width, height) / 2 + 28) / 124;
    const scale = lensSize + (endScale - lensSize) * ease((t - 340) / (exitDuration - 340));
    const recoil = opening && !quiet && t < 300 ? Math.sin(t / 15) * Math.exp(-t / 78) * 8 : 0;
    const x = width / 2 + recoil;
    const y = height / 2 - recoil * .47;
    const glow = opening ? 1 - out((t - 40) / 275) : 1;
    const flash = opening && !quiet ? Math.sin(Math.PI * clamp(t / 142)) ** 2 : 0;
    const burst = opening && !quiet ? clamp(t / 375) : 1;
    ringProgress += (targetProgress - ringProgress) * (1 - Math.exp(-delta / 74));
    lastFrame = now;

    context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    context.clearRect(0, 0, width, height);
    context.beginPath();
    context.rect(0, 0, width, height);
    context.moveTo(x + 145 * scale, y);
    context.arc(x, y, 145 * scale, 0, tau);
    context.fillStyle = '#080808';
    context.fill('evenodd');

    context.save();
    context.translate(x, y);
    context.scale(scale, scale);
    context.rotate(-recoil * .12 * rad);
    context.save();
    context.beginPath();
    context.arc(0, 0, 146, 0, tau);
    context.clip();
    if (glow > .01) {
      const core = context.createRadialGradient(0, 0, 0, 0, 0, 146);
      core.addColorStop(0, '#ff5145');
      core.addColorStop(.38, '#8e0705');
      core.addColorStop(1, '#210202');
      context.globalAlpha = glow;
      context.fillStyle = core;
      context.fillRect(-146, -146, 292, 292);
      context.globalAlpha = 1;
    }
    for (let index = 0; index < 7; index++) {
      context.save();
      context.rotate(index * tau / 7);
      context.translate(0, -141);
      context.rotate(angle * rad);
      context.fillStyle = index % 2 ? '#18181a' : '#1d1d1f';
      context.fillRect(-4, -350, 354, 700);
      context.fillStyle = '#a41310';
      context.fillRect(-4, -350, .9, 700);
      context.restore();
    }
    context.restore();

    context.lineWidth = 5;
    circle(0, 0, 148, '#270707', true);
    context.lineWidth = 1.25;
    circle(0, 0, 145.5, '#b81611', true);
    for (let index = 0; index < 7; index++) {
      const angle = index * tau / 7 - Math.PI / 2;
      const pinX = 141 * Math.cos(angle);
      const pinY = 141 * Math.sin(angle);
      circle(pinX, pinY, 5, '#151517');
      circle(pinX, pinY, 5, '#b41511', true);
      circle(pinX, pinY, 1.4, '#ed3329');
    }
    context.globalAlpha = .15 + .85 * out(age / 420);
    dottedRing(170, 96, '#50100e');
    dottedRing(170, opening ? 96 : Math.round(ringProgress * 96), lockTime && !opening ? '#ff786d' : '#f5231a');
    if (burst < 1) {
      context.globalAlpha = .88 * (1 - burst);
      dottedRing(170 + 47 * out(burst), 96, '#ff655b');
    }
    if (flash > .01) {
      context.globalAlpha = .9 * flash;
      context.lineWidth = 2;
      circle(0, 0, 145.5, '#ffe5dc', true);
    }
    const focusOpacity = opening ? 1 - out(t / 230) : 1;
    if (focusOpacity > .01) {
      const focus = lockTime ? 1.07 - .12 * out(sinceLock / 180) : 1.095 - .15 * hunt;
      context.globalAlpha = focusOpacity * (lockTime ? 1 : .52 + .35 * hunt);
      context.strokeStyle = lockTime ? '#ff4d40' : '#aa342b';
      context.lineWidth = 1.7;
      context.scale(focus, focus);
      context.stroke(brackets);
    }
    context.restore();
    frame = requestAnimationFrame(draw);
  }

  function finish() {
    const returnFocus = document.activeElement === loader;
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    events.abort();
    root.classList.remove('photo-loading');
    loader.remove();
    document.dispatchEvent(new Event('photography:intro-end'));
    if (returnFocus) document.getElementById('page-title')?.focus({ preventScroll: true });
  }

  function open() {
    opening = true;
    lastFrame = performance.now();
    root.classList.add('photo-loader-handoff');
    loader.dataset.phase = 'opening';
    cancelAnimationFrame(frame);
    draw(lastFrame);
    timer = setTimeout(finish, 4400);
  }

  function lock() {
    if (signal.aborted || lockTime) return;
    clearTimeout(timer);
    lockTime = performance.now();
    targetProgress = 1;
    loader.dataset.phase = 'locked';
    status.textContent = 'Locked';
    counter.textContent = '100%';
    timer = setTimeout(open, 220);
  }

  addEventListener('resize', resize, { passive: true, signal });
  addEventListener('pagehide', finish, { signal });
  addEventListener('keydown', event => {
    if (event.key === 'Escape') finish();
    if (event.key === 'Tab') {
      event.preventDefault();
      loader.focus({ preventScroll: true });
    }
  }, { signal });

  root.classList.add('photo-loading');
  loader.hidden = false;
  resize();
  draw(started);
  timer = setTimeout(lock, 4500);

  document.addEventListener('DOMContentLoaded', async () => {
    const poster = document.querySelector('.photo-camera-poster');
    const assets = [poster?.decode?.(), document.fonts?.load('700 1rem "Doto Round"')];
    let ready = 0;
    await Promise.allSettled(assets.map(async asset => {
      try { await asset; }
      finally {
        if (!signal.aborted && !lockTime && ++ready === 1) {
          targetProgress = .5;
          counter.textContent = '50%';
        }
      }
    }));
    if (signal.aborted || lockTime) return;
    clearTimeout(timer);
    timer = setTimeout(lock, Math.max(0, 920 - (performance.now() - started)));
  }, { once: true, signal });
})();
