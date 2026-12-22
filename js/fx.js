// Эффекты сцены: один canvas на всё (частицы, вспышки умений, пыль земли) и цифры урона.
import { calm, h } from "./core.js";

const TAU = Math.PI * 2, rnd = (a, b) => a + Math.random() * (b - a);
const out = (k) => 1 - (1 - k) ** 3, MAX = 110;

/** Воздух земли: цвет, сколько, как летит (vx, vy в долях сцены за секунду), размер, вид. */
const AIR = {
  1: ["#b9e08a", 12, .012, -.02, 1.6, "glow"], 2: ["#e2a765", 10, .01, -.012, 1.4, "dot"], 3: ["#a9c0ff", 11, -.01, -.018, 1.5, "glow"],
  4: ["#ff9a4a", 16, .02, -.075, 1.6, "glow"], 5: ["#b78cff", 12, .008, -.03, 1.7, "glow"], 6: ["#eaf6ff", 22, -.05, .1, 1.7, "dot"],
  7: ["#9ff0ea", 13, .004, -.06, 2.4, "ring"], 8: ["#fff2c4", 12, .09, -.01, 1.4, "dot"], 9: ["#f3cd7c", 18, .13, .015, 1.3, "dot"],
  10: ["#f08fc6", 13, -.01, -.03, 1.8, "glow"], 99: ["#ff8a5c", 14, .012, -.06, 1.5, "glow"],
};

// насколько проредить частицы; решает скорость телефона и помнит до конца захода
let thin = 1, lag = 0;
const LITE = .3;
/** Кадры медленные: сначала меньше частиц, затем спокойный фон (класс is-lite) и canvas без запаса чёткости. */
function tooSlow(host) {
  lag = 0;
  if (thin <= .25) return false;
  thin = Math.max(.25, thin * .5);
  if (thin < LITE) host.parentNode?.classList.add("is-lite");
  return true;
}
export const isLite = () => thin < LITE;

export function createFx(host) {
  const cv = h("canvas", { class: "bfx", aria: { hidden: "true" } }), g = cv.getContext("2d");
  const nums = h("div", { class: "bnums", aria: { hidden: "true" } });
  host.append(cv, nums);
  let W = 0, H = 0, raf = 0, last = 0, dead = false, air = null, dust = [];
  let bits = [], acts = [];

  function size() {
    const d = isLite() ? 1 : Math.min(1.5, devicePixelRatio || 1), w = Math.max(1, host.clientWidth), y = Math.max(1, host.clientHeight);
    if (w === W && y === H && cv.width === Math.round(W * d)) return; // новый холст дорог, а наблюдатель зовёт и без нужды
    W = w;
    H = y;
    cv.width = Math.round(W * d);
    cv.height = Math.round(H * d);
    g.setTransform(d, 0, 0, d, 0, 0);
  }
  const ro = typeof ResizeObserver === "function" ? new ResizeObserver(size) : null;
  ro?.observe(host);
  size();

  function land(id) {
    air = AIR[id] ?? null;
    dust = [];
    if (air && !calm()) for (let i = 0; i < (isLite() ? 0 : air[1] * thin); i++) dust.push({ x: Math.random(), y: Math.random(), p: rnd(0, TAU), s: rnd(.6, 1.4) });
    wake();
  }

  const busy = () => bits.length > 0 || acts.length > 0;
  function wake() {
    if (raf || dead || document.hidden || !(busy() || dust.length)) return;
    last = 0;
    raf = requestAnimationFrame(frame);
  }
  function onHide() {
    if (!document.hidden) return wake();
    cancelAnimationFrame(raf);
    raf = 0;
    bits = [];
    acts = [];
    g.clearRect(0, 0, W, H);
  }
  document.addEventListener("visibilitychange", onHide);

  function frame(t) {
    raf = 0;
    const gap = last ? t - last : 16;
    // пыль без боя рисуем вполовину реже: батарея дороже
    if (!busy() && last && gap < 30) { raf = requestAnimationFrame(frame); return; }
    // слабый телефон: частиц вдвое меньше, затем пыль уходит совсем
    if (busy()) {
      lag = gap > 80 ? lag + 4 : gap > 26 ? lag + 1 : Math.max(0, lag - .5);
      if (lag > 16 && tooSlow(host)) { dust.length = isLite() ? 0 : dust.length >> 1; size(); }
    }
    last = t;
    const dt = Math.min(.05, gap / 1000);
    g.clearRect(0, 0, W, H);
    if (air) for (const d of dust) {
      d.x += (air[2] + Math.sin(t / 1400 + d.p) * .012) * d.s * dt;
      d.y += air[3] * d.s * dt;
      if (d.x < -.03) d.x = 1.02; else if (d.x > 1.03) d.x = -.02;
      if (d.y < -.03) d.y = 1.02; else if (d.y > 1.03) d.y = -.02;
      dot(d.x * W, d.y * H, air[4] * d.s, air[0], .28 + .28 * Math.sin(t / 700 + d.p), air[5]);
    }
    g.globalCompositeOperation = "lighter";
    acts = acts.filter((a) => {
      a.t += dt * 1000;
      if (a.t < 0) return true;
      const k = a.t / a.d;
      if (k >= 1) return false;
      g.save();
      a.f(k);
      g.restore();
      return true;
    });
    let n = 0;
    for (const b of bits) {
      b.t += dt;
      if (b.t >= b.d) continue;
      bits[n++] = b;
      if (b.t < 0) continue;
      const k = b.t / b.d;
      if (b.to) { // тянется к цели по дуге
        const e = k * k * (3 - 2 * k), w = Math.sin(k * Math.PI);
        b.x = b.x0 + (b.to.x - b.x0) * e + b.cx * w;
        b.y = b.y0 + (b.to.y - b.y0) * e + b.cy * w;
      } else {
        b.vy += b.g * dt;
        b.vx *= 1 - 1.6 * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
      }
      dot(b.x, b.y, b.r * (1 - .5 * k), b.c, 1 - k * k, b.k);
    }
    bits.length = n;
    g.globalAlpha = 1;
    g.globalCompositeOperation = "source-over";
    if (busy() || dust.length) raf = requestAnimationFrame(frame);
  }

  function dot(x, y, r, c, a, kind) {
    if (a <= 0) return;
    g.fillStyle = g.strokeStyle = c;
    g.globalAlpha = a;
    if (kind === "ring") { g.lineWidth = 1; g.beginPath(); g.arc(x, y, r, 0, TAU); g.stroke(); return; }
    if (kind === "cross") { g.fillRect(x - r * .35, y - r, r * .7, r * 2); g.fillRect(x - r, y - r * .35, r * 2, r * .7); return; }
    if (kind === "leaf") { g.beginPath(); g.ellipse(x, y, r * 1.7, r * .7, x * .05 + y * .03, 0, TAU); g.fill(); return; }
    if (kind === "glow") { g.globalAlpha = a * .28; g.beginPath(); g.arc(x, y, r * 2.8, 0, TAU); g.fill(); g.globalAlpha = a; }
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fill();
  }

  // ---------------- кирпичики ----------------

  const still = () => calm() || document.hidden;
  const act = (d, f, wait = 0) => { if (!still()) { acts.push({ t: -wait, d, f }); wake(); } };

  /** Разлёт частиц. */
  function burst(p, c, n, { v = 170, r = 2.4, d = .5, grav = 240, kind = "glow", wait = 0 } = {}) {
    if (still()) return;
    const list = Array.isArray(c) ? c : [c];
    for (let i = Math.round(n * thin); i > 0 && bits.length < MAX; i--) {
      const a = rnd(0, TAU), s = v * rnd(.3, 1);
      bits.push({ x: p.x, y: p.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r: r * rnd(.6, 1.3), d: d * rnd(.6, 1.2), t: -wait / 1000, c: list[i % list.length], g: grav, k: kind });
    }
    wake();
  }
  /** Поток от точки к точке. */
  function stream(a, b, c, n, { d = .45, spread = 40, r = 2.6, wait = 0, gap = 14 } = {}) {
    if (still()) return;
    for (let i = Math.round(n * thin); i > 0 && bits.length < MAX; i--) {
      const x0 = a.x + rnd(-1, 1) * spread * .7, y0 = a.y + rnd(-1, 1) * spread * .7;
      bits.push({ x: x0, y: y0, x0, y0, to: { x: b.x + rnd(-10, 10), y: b.y + rnd(-10, 10) }, cx: rnd(-spread, spread), cy: rnd(-spread, spread), r: r * rnd(.6, 1.3), d, t: -(wait + i * gap) / 1000, c, k: "glow" });
    }
    wake();
  }
  const ring = (p, c, R, { d = 380, w = 7, wait = 0, flat = 1 } = {}) => act(d, (k) => {
    g.globalAlpha = 1 - k;
    g.strokeStyle = c;
    g.lineWidth = w * (1 - k) + .6;
    g.beginPath();
    g.ellipse(p.x, p.y, R * out(k), R * out(k) * flat, 0, 0, TAU);
    g.stroke();
  }, wait);
  const glow = (p, c, R, { d = 300, a = .8, wait = 0 } = {}) => {
    const G = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, R);
    G.addColorStop(0, c);
    G.addColorStop(1, "rgba(0,0,0,0)");
    act(d, (k) => { g.globalAlpha = a * (1 - k); g.fillStyle = G; g.fillRect(p.x - R, p.y - R, R * 2, R * 2); }, wait);
  };
  /** Росчерк клинка: серп под углом. */
  const slash = (p, c, L, ang, { d = 220, w = 13, wait = 0, bend = .22 } = {}) => {
    const bow = (x) => (x * x / L) * bend * 4 - L * bend * .5;
    act(d, (k) => {
      const e = out(Math.min(1, k * 2.2)), f = k < .45 ? 0 : (k - .45) / .55, a = -L / 2 + L * f, b = -L / 2 + L * e, m = (a + b) / 2;
      g.translate(p.x, p.y);
      g.rotate(ang);
      for (const [col, ww, al] of [[c, w, .75], ["#fff", w * .4, 1]]) {
        g.globalAlpha = al * (1 - f * .6);
        g.fillStyle = col;
        g.beginPath();
        g.moveTo(a, bow(a));
        g.quadraticCurveTo(m, bow(m) - ww, b, bow(b));
        g.quadraticCurveTo(m, bow(m) + ww * .5, a, bow(a));
        g.fill();
      }
    }, wait);
  };
  /** Летящий снаряд с хвостом. */
  const shot = (a, b, c, { d = 170, r = 7, wait = 0, len = 50, thinLine = false } = {}) => act(d, (k) => {
    const dx = b.x - a.x, dy = b.y - a.y, n = Math.hypot(dx, dy) || 1, x = a.x + dx * k, y = a.y + dy * k, l = Math.min(len, n * k);
    const tx = x - dx / n * l, ty = y - dy / n * l, G = g.createLinearGradient(tx, ty, x, y);
    G.addColorStop(0, "rgba(0,0,0,0)");
    G.addColorStop(1, c);
    g.strokeStyle = G;
    g.lineCap = "round";
    g.lineWidth = thinLine ? 3 : r * 1.7;
    g.beginPath();
    g.moveTo(tx, ty);
    g.lineTo(x, y);
    g.stroke();
    g.fillStyle = "#fff";
    g.beginPath();
    g.arc(x, y, thinLine ? 2.4 : r * .75, 0, TAU);
    g.fill();
  }, wait);
  const bolt = (a, b, c, { d = 260, wait = 0 } = {}) => {
    const pts = Array.from({ length: 9 }, (_, i) => ({ x: a.x + (b.x - a.x) * i / 8 + (i % 8 ? rnd(-16, 16) : 0), y: a.y + (b.y - a.y) * i / 8 }));
    act(d, (k) => {
      g.globalAlpha = (1 - k) * (k > .2 && k < .35 ? .3 : 1);
      g.lineJoin = "round";
      for (const [col, w] of [[c, 9], ["#fff", 2.6]]) {
        g.strokeStyle = col;
        g.lineWidth = w;
        g.beginPath();
        pts.forEach((q, i) => i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y));
        g.stroke();
      }
    }, wait);
  };
  const beam = (p, c, w, { d = 420 } = {}) => act(d, (k) => {
    const e = Math.min(1, k * 4), ww = w * (k < .25 ? .3 + .7 * e : 1 - (k - .25) * .9), G = g.createLinearGradient(p.x - ww, 0, p.x + ww, 0);
    G.addColorStop(0, "rgba(0,0,0,0)");
    G.addColorStop(.5, c);
    G.addColorStop(1, "rgba(0,0,0,0)");
    g.globalAlpha = .95 * (1 - k) ** .8;
    g.fillStyle = G;
    g.fillRect(p.x - ww, 0, ww * 2, (p.y + 60) * e);
    g.fillStyle = "#fff";
    g.globalAlpha *= .7;
    g.fillRect(p.x - ww * .1, 0, ww * .2, (p.y + 60) * e);
  });
  /** Шипы веером вокруг точки. */
  const spikes = (p, c, R, { d = 420, n = 11 } = {}) => act(d, (k) => {
    const e = out(Math.min(1, k * 3)), r0 = R * .55, r1 = R * (.6 + .6 * e), at = (a, r) => [p.x + Math.cos(a) * r, p.y + Math.sin(a) * r];
    g.globalAlpha = 1 - k;
    g.fillStyle = c;
    for (let i = 0; i < n; i++) {
      const a = i / n * TAU + .2;
      g.beginPath();
      g.moveTo(...at(a - .09, r0));
      g.lineTo(...at(a, r1));
      g.lineTo(...at(a + .09, r0));
      g.fill();
    }
  });
  /** Корни из-под земли. */
  const roots = (p, R) => {
    const list = Array.from({ length: 6 }, (_, i) => ({ x: p.x + (i - 2.5) * R * .38, b: rnd(-1, 1) * R * .5, t: rnd(.6, 1.05) }));
    act(520, (k) => {
      const e = out(Math.min(1, k * 2.4)), y0 = p.y + R * .95;
      g.globalCompositeOperation = "source-over";
      g.globalAlpha = k > .6 ? (1 - k) / .4 : 1;
      g.lineCap = "round";
      for (const r of list) for (const [c, w] of [["#2c3d17", 9], ["#7fb84a", 3.4]]) {
        const y1 = y0 - R * 1.7 * r.t * e;
        g.strokeStyle = c;
        g.lineWidth = w * (1 - k * .4);
        g.beginPath();
        g.moveTo(r.x, y0);
        g.bezierCurveTo(r.x + r.b, y0 - R * .5 * e, r.x - r.b, y1 + R * .4 * e, r.x + (p.x - r.x) * .5 * e, y1);
        g.stroke();
      }
    });
  };

  // ---------------- умения классов: a - герой, b - враг, R - размер врага ----------------

  const SKILL = {
    /** щит с разбега: два кольца и звёзды оглушения */
    warrior(a, b, R) {
      shot(a, b, "#ffd48a", { d: 110, r: 12 });
      ring(b, "#ffd48a", R * 1.5, { wait: 110, w: 14 });
      ring(b, "#fff3d0", R * 1.1, { wait: 170, w: 6 });
      glow(b, "#ffb84d", R * 1.4, { wait: 110 });
      burst(b, ["#ffe9b0", "#ffb84d"], 16, { wait: 110, v: 260 });
      for (let i = -1; i < 2; i++) burst({ x: b.x + i * R * .5, y: b.y - R * .8 }, "#fff3b0", 2, { wait: 200, v: 40, grav: -10, d: .6, r: 3.4, kind: "cross" });
    },
    /** огненный шар: летит с хвостом и рвётся */
    mage(a, b, R) {
      glow(a, "#5fa8ff", 60, { d: 200 });
      shot(a, b, "#ff9b3d", { d: 130, r: 13, len: 90 });
      glow(b, "#ff7a2a", R * 1.9, { wait: 125, d: 420, a: 1 });
      ring(b, "#8fc4ff", R * 1.7, { wait: 125, w: 10 });
      burst(b, ["#ffd27a", "#ff7a2a", "#8fc4ff"], 30, { wait: 125, v: 300, d: .65, r: 3.2 });
    },
    /** две стрелы, одна за другой */
    ranger(a, b, R) {
      [-.35, .3].forEach((y, i) => {
        const q = { x: b.x + R * y * .6, y: b.y + R * y }, wait = 110 + i * 90;
        shot({ x: a.x, y: a.y - i * 24 }, q, "#c8f08a", { wait: i * 90, d: 110, len: 110, thinLine: true });
        burst(q, ["#eaffc0", "#9bd65a"], 11, { wait, v: 200 });
        ring(q, "#d8ff9a", R * .5, { wait, w: 4, d: 240 });
      });
    },
    /** столп света, часть его возвращается к герою */
    paladin(a, b, R) {
      beam(b, "#ffe08a", R * .8);
      glow(b, "#fff0b0", R * 1.5, { wait: 90, d: 380 });
      burst(b, ["#fff4c4", "#ffd35c"], 14, { wait: 100, v: 150, grav: -120, d: .7, kind: "cross", r: 4 });
      stream(b, a, "#ffe9a0", 12, { wait: 140, d: .36, gap: 8 });
      ring(a, "#ffe9a0", 50, { wait: 420, w: 4 });
    },
    /** три пореза из тени */
    rogue(a, b, R) {
      slash(b, "#b98cff", R * 2.5, -.75, { d: 180 });
      slash(b, "#8f6ce0", R * 2.5, .75, { d: 180, wait: 60 });
      slash(b, "#e6d4ff", R * 2.9, -.1, { d: 230, wait: 120, w: 17 });
      burst(b, ["#d8c0ff", "#ffffff"], 16, { wait: 120, v: 280, d: .4 });
      glow(b, "#4a2a80", R * 1.4, { d: 260 });
    },
    /** вихрь стягивает жизнь врага и несёт её герою */
    necro(a, b, R) {
      glow(b, "#4fe08a", R * 1.5, { d: 420, a: .7 });
      ring(b, "#8a5cff", R * 1.4);
      act(420, (k) => {
        g.globalAlpha = Math.sin(k * Math.PI) * .9;
        g.strokeStyle = "#7dffb4";
        g.lineWidth = 2.5;
        for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(b.x, b.y, Math.max(1, R * (1.2 - k * .8 - i * .12)), k * 6 + i * 2.1, k * 6 + i * 2.1 + 1.5); g.stroke(); }
      });
      stream(b, a, "#7dffb4", 22, { wait: 50, d: .38, spread: 60, r: 3, gap: 7 });
      ring(a, "#7dffb4", 46, { wait: 430, w: 4 });
    },
    /** корни оплетают, листья кружат */
    druid(a, b, R) {
      roots(b, R);
      burst(b, ["#a8e06a", "#5fae4a", "#e8f5a0"], 24, { wait: 70, v: 190, grav: 60, d: .8, r: 3.6, kind: "leaf" });
      ring({ x: b.x, y: b.y + R * .9 }, "#9be06a", R * 1.4, { flat: .3, w: 6 });
    },
    /** три рваных удара топора */
    berserk(a, b, R) {
      for (let i = -1; i < 2; i++) slash({ x: b.x + i * R * .36, y: b.y }, "#ff4a2e", R * 2.4, 1.15, { d: 260, wait: 40 + (i + 1) * 22, w: 16, bend: .1 });
      glow(b, "#ff2a1a", R * 1.7, { wait: 60, d: 320, a: .9 });
      burst(b, ["#ff6a4a", "#ffb08a", "#c41a14"], 24, { wait: 80, v: 320, r: 3 });
    },
  };

  return {
    land,
    skill: (cls, a, b, R) => (SKILL[cls] ?? SKILL.warrior)(a, b, R),
    hit(b, R, c, big) {
      slash(b, c, R * (big ? 2.7 : 2.1), Math.random() < .5 ? -.7 : .7, { w: big ? 19 : 12 });
      burst(b, ["#fff3d0", c], big ? 22 : 10, { wait: 50, v: big ? 290 : 190, d: .4 });
      if (big) { ring(b, "#ffe9b0", R * 1.4, { wait: 40, w: 9 }); glow(b, "#ffd27a", R * 1.3, { wait: 40 }); }
    },
    second(b, R, c) { slash(b, c, R * 2, .3, { w: 9, d: 180 }); burst(b, c, 6, { d: .35 }); },
    knife(a, b) { shot(a, b, "#dfe7f2", { d: 120, len: 70, thinLine: true }); burst(b, ["#fff", "#c8d4e6"], 10, { wait: 120, v: 200, d: .35 }); },
    scroll(a, b, R) {
      bolt({ x: b.x + R * .4, y: 0 }, b, "#86b8ff");
      bolt({ x: b.x - R * .5, y: 0 }, b, "#c49cff", { wait: 70 });
      burst(b, ["#cfe2ff", "#86b8ff"], 18, { wait: 60, v: 250, d: .45 });
      glow(b, "#6ea2ff", R * 1.5, { wait: 40 });
    },
    guard(a, strong) {
      const c = strong ? "#ffe2a0" : "#9fc0ee";
      act(520, (k) => {
        const r = 62 * out(Math.min(1, k * 3));
        g.strokeStyle = g.fillStyle = c;
        g.lineWidth = strong ? 5 : 3;
        for (const q of [1, .72]) {
          g.globalAlpha = 1 - k;
          g.beginPath();
          for (let i = 0; i < 6; i++) { const w = i / 6 * TAU + Math.PI / 6; g[i ? "lineTo" : "moveTo"](a.x + Math.cos(w) * r * q, a.y + Math.sin(w) * r * q); }
          g.closePath();
          g.stroke();
        }
        g.globalAlpha = (1 - k) * .22;
        g.fill();
      });
    },
    clang(a) { ring(a, "#ffe2a0", 74, { w: 9, d: 320 }); burst(a, ["#fff3d0", "#ffcf6a"], 16, { v: 260, d: .4 }); },
    potion(a) {
      for (let i = -1; i < 2; i++) burst({ x: a.x + i * 20, y: a.y + 14 }, ["#8ff0b4", "#d6ffe2"], 4, { v: 34, grav: -130, d: .75, kind: "cross", r: 4.4, wait: (i + 1) * 50 });
      ring(a, "#8ff0b4", 52, { w: 4 });
    },
    foeHeal(b, R) {
      for (let i = 0; i < 4; i++) burst({ x: b.x + (i - 1.5) * R * .5, y: b.y + R * .5 }, ["#8ff0b4", "#4fbf7a"], 4, { v: 34, grav: -190, d: .8, kind: "cross", r: 5, wait: i * 40 });
      ring(b, "#6fe09a", R * 1.2, { w: 6 });
    },
    claws(a, big, magic) {
      if (magic) { burst(a, ["#a98cff", "#e6dcff"], big ? 20 : 10, { v: big ? 260 : 170, d: .45 }); ring(a, "#a98cff", big ? 90 : 56, { w: big ? 12 : 6, d: 300 }); return; }
      for (let i = big ? 3 : 2; i > 0; i--) slash({ x: a.x + (i - 2) * 22, y: a.y - 6 }, "#ff6a4a", big ? 150 : 96, 1.1, { d: 240, wait: i * 16, w: big ? 15 : 8, bend: .1 });
    },
    throwAt(b, a, big) { shot(b, a, "#a98cff", { d: 110, r: big ? 14 : 8, len: 80 }); },
    spike(b, R) { spikes(b, "#c08cff", R * 1.15); ring(b, "#c08cff", R * 1.2, { w: 6 }); },
    frost(a, b, R) { for (const p of [a, b]) burst(p, ["#eaf6ff", "#8fc7ee"], 9, { v: 120, d: .6 }); ring(b, "#bfe4ff", R, { w: 5 }); },
    rewind(p, R) {
      for (let i = 0; i < 3; i++) act(420, (k) => {
        g.globalAlpha = 1 - k;
        g.strokeStyle = "#f3cd7c";
        g.lineWidth = 4;
        g.beginPath();
        g.arc(p.x, p.y, R * (1.5 - i * .25), -k * 9 + i, -k * 9 + i + 1.7);
        g.stroke();
      });
    },
    rage(b, R) { glow(b, "#ff4a1e", R * 2, { d: 620, a: .9 }); ring(b, "#ff7a3d", R * 1.9, { w: 14, d: 560 }); burst(b, ["#ff9a4a", "#ff4a1e"], 28, { v: 260, grav: -80, d: .9, r: 3 }); },
    die(b, R, c) {
      glow(b, c, R * 1.7, { d: 500 });
      burst(b, [c, "#fff3d0", "#c8863a"], 34, { v: 190, grav: -60, d: .95, r: 3.2 });
      ring({ x: b.x, y: b.y + R * .9 }, c, R * 1.5, { flat: .28, w: 6, d: 520 });
    },
    born(b, R, c) { ring(b, c, R * 1.25, { w: 5, d: 460 }); burst({ x: b.x, y: b.y + R * .8 }, c, 10, { v: 110, grav: -90, d: .7 }); },
    gift(a) { burst(a, ["#ffe9b0", "#ffcf6a"], 18, { v: 170, grav: -40, d: .8 }); ring(a, "#ffe2a0", 70, { w: 6 }); },

    /** Цифра или слово над точкой. kind: foe, me, heal, word. */
    number(p, text, kind = "foe", big = false) {
      const el = h("b", { class: "bnum bnum--" + kind + (big ? " is-big" : ""), text, style: { left: Math.max(48, Math.min(W - 48, p.x)) + "px", top: Math.max(30, p.y) + "px" } });
      while (nums.childElementCount > 5) nums.firstElementChild.remove();
      nums.append(el);
      const at = (y, s = 1) => `translate(-50%,${y}%) scale(${s})`;
      const an = el.animate(calm() ? [{ opacity: 1, transform: at(-50) }, { opacity: 1, transform: at(-50), offset: .7 }, { opacity: 0, transform: at(-50) }]
        : [{ opacity: 0, transform: at(-20, .5) }, { opacity: 1, transform: at(-70, 1.3), offset: .14 }, { opacity: 1, transform: at(-90), offset: .3 }, { opacity: 1, transform: at(-140), offset: .7 }, { opacity: 0, transform: at(-190) }],
      { duration: big ? 1050 : 850, easing: "ease-out", fill: "both" });
      an.onfinish = () => el.remove();
    },
    /** Пропуск: всё сразу убрать. */
    clear() { bits = []; acts = []; nums.replaceChildren(); },
    destroy() {
      dead = true;
      cancelAnimationFrame(raf);
      ro?.disconnect();
      document.removeEventListener("visibilitychange", onHide);
      cv.remove();
      nums.remove();
    },
  };
}
