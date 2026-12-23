// The marketing page's few moving parts: pixel moons for the month, the day and season tabs, and
// fireflies drifting round the jar in the hero painting.

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

/** Pixel moons, 16×16: phase 0.25 first quarter, 0.5 full, 0.75 last quarter, 1 new. */
function drawMoons() {
  for (const canvas of document.querySelectorAll<HTMLCanvasElement>('canvas.moon')) {
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    const phase = Number(canvas.dataset.phase);
    const r = 6.6;
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const dx = x + 0.5 - 8;
        const dy = y + 0.5 - 8;
        if (dx * dx + dy * dy > r * r) continue;
        // The terminator is an ellipse across the disc; waxing lights the right, waning the left.
        const half = Math.sqrt(r * r - dy * dy);
        const k = Math.cos(phase * 2 * Math.PI);
        const lit = phase === 1 ? false : phase === 0.5 ? true : phase < 0.5 ? dx > half * k : dx < -half * k;
        const rim = dx * dx + dy * dy > (r - 1.2) * (r - 1.2);
        ctx.fillStyle = lit ? (rim ? '#c9b98a' : (x + y) % 5 === 0 ? '#e9dcae' : '#f4ead0') : rim ? '#4b3f6e' : '#2c2447';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
}

/** A tab row that swaps one picture and one line of text, as the game's phase bar does. */
function tabs(list: Element | null, panelId: string, textSel: string) {
  if (!list) return;
  const buttons = [...list.querySelectorAll<HTMLButtonElement>('button[role="tab"]')];
  const panel = document.getElementById(panelId);
  const img = panel?.querySelector('img');
  const text = document.querySelector(textSel);
  if (!panel || !img || !text) return;
  // Fetch the other pictures once the page is idle, so switching is instant.
  window.addEventListener('load', () => buttons.forEach((b) => (new Image().src = `shots/${b.dataset.shot}.webp`)));
  const select = (b: HTMLButtonElement, focus = false) => {
    for (const other of buttons) {
      other.setAttribute('aria-selected', String(other === b));
      other.tabIndex = other === b ? 0 : -1;
    }
    panel.setAttribute('aria-labelledby', b.id);
    img.src = `shots/${b.dataset.shot}.webp`;
    img.alt = b.dataset.alt ?? '';
    text.textContent = b.dataset.text ?? '';
    if (focus) b.focus();
  };
  buttons.forEach((b, i) => {
    b.tabIndex = b.getAttribute('aria-selected') === 'true' ? 0 : -1;
    b.addEventListener('click', () => select(b));
    b.addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      select(buttons[(i + step + buttons.length) % buttons.length]!, true);
    });
  });
}

type Fly = { x: number; y: number; vx: number; vy: number; t: number; life: number; max: number; glow: number };

/** Fireflies round the jar, drawn at the painting's own pixel size so they match it. */
function fireflies() {
  const hero = document.querySelector<HTMLElement>('.hero');
  const art = document.querySelector<HTMLImageElement>('.hero-art');
  const canvas = document.querySelector<HTMLCanvasElement>('.fireflies');
  const ctx = canvas?.getContext('2d');
  if (!hero || !art || !canvas || !ctx) return;

  const SRC_W = 640;
  const SRC_H = 360;
  let scale = 1;
  let offX = 0;
  let offY = 0;
  const flies: Fly[] = [];

  const spawn = (): Fly => {
    // Over the long grass round the jar and the near edge of the lake, in the painting's pixels,
    // clear of the headline and buttons on the right.
    return {
      x: Math.random() * 330,
      y: 225 + Math.random() * 125,
      vx: (Math.random() - 0.3) * 0.12,
      vy: -0.04 - Math.random() * 0.1,
      t: Math.random() * 100,
      life: 0,
      max: 600 + Math.random() * 900,
      glow: 0.5 + Math.random() * 0.5,
    };
  };

  const fit = () => {
    const box = art.getBoundingClientRect();
    const heroBox = hero.getBoundingClientRect();
    const pos = getComputedStyle(art).objectPosition.split(' ').map((v) => parseFloat(v) / 100);
    scale = Math.max(box.width / SRC_W, box.height / SRC_H);
    offX = (box.width - SRC_W * scale) * (pos[0] ?? 0.5);
    offY = (box.height - SRC_H * scale) * (pos[1] ?? 0.5);
    canvas.style.left = `${box.left - heroBox.left}px`;
    canvas.style.top = `${box.top - heroBox.top}px`;
    canvas.style.width = `${box.width}px`;
    canvas.style.height = `${box.height}px`;
    canvas.width = Math.ceil(box.width / scale);
    canvas.height = Math.ceil(box.height / scale);
  };

  const draw = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const ox = offX / scale;
    const oy = offY / scale;
    for (const f of flies) {
      const fade = Math.min(1, f.life / 60, (f.max - f.life) / 120);
      const pulse = 0.55 + 0.45 * Math.sin(f.t * 0.05);
      const a = Math.max(0, fade * pulse * f.glow);
      const x = Math.round(f.x + ox);
      const y = Math.round(f.y + oy);
      // A soft plus of light round a bright core, like the game's own particles.
      ctx.fillStyle = `rgba(242, 193, 78, ${a * 0.18})`;
      ctx.fillRect(x - 2, y - 1, 5, 3);
      ctx.fillRect(x - 1, y - 2, 3, 5);
      ctx.fillStyle = `rgba(250, 214, 110, ${a * 0.5})`;
      ctx.fillRect(x - 1, y, 3, 1);
      ctx.fillRect(x, y - 1, 1, 3);
      ctx.fillStyle = `rgba(255, 236, 160, ${a})`;
      ctx.fillRect(x, y, 1, 1);
    }
  };

  const step = () => {
    for (let i = 0; i < flies.length; i++) {
      const f = flies[i]!;
      f.t += 1;
      f.life += 1;
      f.x += f.vx + Math.sin(f.t * 0.021) * 0.08;
      f.y += f.vy + Math.cos(f.t * 0.017) * 0.05;
      if (f.life > f.max) flies[i] = spawn();
    }
  };

  for (let i = 0; i < 30; i++) {
    const f = spawn();
    f.life = Math.random() * f.max * 0.8;
    for (let k = 0; k < f.life; k++) {
      f.x += f.vx;
      f.y += f.vy;
    }
    flies.push(f);
  }

  const ready = () => {
    fit();
    draw();
  };
  if (art.complete) ready();
  else art.addEventListener('load', ready);
  new ResizeObserver(ready).observe(hero);

  let visible = true;
  new IntersectionObserver(([e]) => (visible = e?.isIntersecting ?? true)).observe(hero);
  let last = 0;
  const loop = (now: number) => {
    requestAnimationFrame(loop);
    // 30 steps a second is plenty for something this slow.
    if (!visible || reduceMotion.matches || now - last < 33) return;
    last = now;
    step();
    draw();
  };
  requestAnimationFrame(loop);
}

drawMoons();
tabs(document.querySelector('.phases'), 'p-day', '.phase-text');
tabs(document.querySelector('.season-tabs'), 'p-season', '.season-text');
fireflies();
