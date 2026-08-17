import "./styles.css";

const W = 1280, H = 720, DT = 1 / 120, TAU = Math.PI * 2;
const STAR = { x: 640, y: 360, core: 30, halo: 120 };
const MU = 4_500_000;
const COLORS = {
  bg: "#060910", ship: "#6cf0ff", flame: "#ffd166", bullet: "#f2f5f7",
  rock: "#9aa7bd", core: "#ffd27a", halo: "#ff7b3d", saucer: "#ff5c8a",
  text: "#e6edf3", secondary: "#8a94a6", faint: "#4a5567", torpedo: "#b8ff5c",
};
const ROCK = {
  large: { radius: 46, min: 60, max: 110, score: 20, health: 3 },
  medium: { radius: 26, min: 90, max: 150, score: 50, health: 2 },
  small: { radius: 14, min: 130, max: 210, score: 100, health: 1 },
};

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const wrap = (n, max) => ((n % max) + max) % max;
const angNorm = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const vFrom = (a, s) => ({ x: Math.cos(a) * s, y: Math.sin(a) * s });
const speedOf = (o) => Math.hypot(o.vx, o.vy);
function wrapDelta(ax, ay, bx, by) {
  let dx = bx - ax, dy = by - ay;
  if (dx > W / 2) dx -= W; else if (dx < -W / 2) dx += W;
  if (dy > H / 2) dy -= H; else if (dy < -H / 2) dy += H;
  return { x: dx, y: dy };
}
const dist = (a, b) => { const d = wrapDelta(a.x, a.y, b.x, b.y); return Math.hypot(d.x, d.y); };
const randRange = (min, max) => min + state.rng() * (max - min);
const choice = (arr) => arr[Math.floor(state.rng() * arr.length)];

class AudioBus {
  constructor() { this.ctx = null; this.master = null; this.thrust = null; }
  ensure() {
    if (state.muted || this.ctx) return;
    try {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.055;
      this.master.connect(this.ctx.destination);
    } catch { this.ctx = null; }
  }
  blip(freq, dur, type = "square", glide = 0.45) {
    if (state.muted) return;
    this.ensure();
    if (!this.ctx) return;
    const now = this.ctx.currentTime, osc = this.ctx.createOscillator(), gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq * glide), now + dur);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.8, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain).connect(this.master);
    osc.start(now);
    osc.stop(now + dur + 0.03);
  }
  setThrust(on) {
    if (state.muted || !on) {
      if (this.thrust && this.ctx) {
        this.thrust.gain.gain.linearRampToValueAtTime(0.0001, this.ctx.currentTime + 0.04);
        this.thrust.osc.stop(this.ctx.currentTime + 0.06);
        this.thrust = null;
      }
      return;
    }
    this.ensure();
    if (!this.ctx || this.thrust) return;
    const osc = this.ctx.createOscillator(), gain = this.ctx.createGain();
    osc.type = "sawtooth"; osc.frequency.value = 74; gain.gain.value = 0.28;
    osc.connect(gain).connect(this.master); osc.start();
    this.thrust = { osc, gain };
  }
}
const audio = new AudioBus();

let state;
function freshState(seed = 12345) {
  return {
    rngSeed: seed, rng: mulberry32(seed), screen: "title", menuIndex: 0, pausedIndex: 0,
    gameOverIndex: 0, score: 0, nextLifeScore: 10000, lives: 3, wave: 0, pendingWave: 0,
    waveBanner: false, bannerTime: 0, bannerWave: 0, muted: false, autoStep: true,
    simTime: 0, debug: false, keys: new Set(),
    ship: { x: 640, y: 560, vx: 0, vy: 0, angle: -Math.PI / 2, radius: 14, thrusting: false, invuln: 0, fireCd: 0 },
    bullets: [], rocks: [], saucer: null, enemyBullets: [], torpedoes: [], particles: [],
    torpedoReady: true, torpedoRecharge: 1, saucerTimer: 18, titleRocks: [],
    message: "", messageTime: 0, finalScore: 0, finalWave: 0,
  };
}
state = freshState();
seedTitle();

function seedTitle() {
  state.titleRocks = [];
  for (let i = 0; i < 7; i++) {
    state.titleRocks.push(makeRock(choice(["large", "medium", "small"]), {
      x: randRange(80, W - 80), y: randRange(80, H - 80), vx: randRange(-20, 20), vy: randRange(-14, 14),
    }));
  }
}
function makeRock(size, over = {}) {
  const cfg = ROCK[size], pts = [], verts = size === "large" ? 14 : size === "medium" ? 11 : 8;
  for (let i = 0; i < verts; i++) pts.push(0.74 + state.rng() * 0.42);
  return {
    size, x: over.x ?? 0, y: over.y ?? 0, vx: over.vx ?? 0, vy: over.vy ?? 0,
    radius: cfg.radius, health: over.health ?? cfg.health, maxHealth: cfg.health,
    angle: randRange(0, TAU), spin: randRange(-1.2, 1.2), pts, flash: 0,
  };
}
function spawnRock(size, waveScale = 1) {
  const cfg = ROCK[size];
  let x = 80, y = 80;
  for (let tries = 0; tries < 200; tries++) {
    x = randRange(60, W - 60); y = randRange(60, H - 60);
    if (Math.hypot(x - state.ship.x, y - state.ship.y) >= 300 && Math.hypot(x - STAR.x, y - STAR.y) >= 200) break;
  }
  const a = randRange(0, TAU), s = randRange(cfg.min, cfg.max) * waveScale;
  return makeRock(size, { x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s });
}
function recycleRock(r) {
  const edge = Math.floor(randRange(0, 4));
  let x, y, a;
  if (edge === 0) { x = -r.radius - 2; y = randRange(0, H); a = randRange(-0.65, 0.65); }
  else if (edge === 1) { x = W + r.radius + 2; y = randRange(0, H); a = Math.PI + randRange(-0.65, 0.65); }
  else if (edge === 2) { x = randRange(0, W); y = -r.radius - 2; a = Math.PI / 2 + randRange(-0.65, 0.65); }
  else { x = randRange(0, W); y = H + r.radius + 2; a = -Math.PI / 2 + randRange(-0.65, 0.65); }
  const cfg = ROCK[r.size], s = randRange(cfg.min, cfg.max);
  r.x = wrap(x, W); r.y = wrap(y, H); r.vx = Math.cos(a) * s; r.vy = Math.sin(a) * s;
}

function resetShip(invuln = true) {
  Object.assign(state.ship, { x: 640, y: 560, vx: 0, vy: 0, angle: -Math.PI / 2, thrusting: false, invuln: invuln ? 2.5 : 0, fireCd: 0 });
  state.torpedoReady = true; state.torpedoRecharge = 1; state.torpedoes = [];
}
function startGame() {
  const seed = state.rngSeed, autoStep = state.autoStep;
  state = freshState(seed);
  state.autoStep = autoStep;
  state.screen = "playing";
  resetShip(false);
  state.wave = 1;
  spawnWave(1);
}
function beginWave(n) {
  state.wave = n; state.pendingWave = n; state.waveBanner = true; state.bannerWave = n; state.bannerTime = 1.5;
}
function spawnWave(n) {
  state.rocks = [];
  const scale = Math.min(1.4, 1 + (n - 1) * 0.04);
  for (let i = 0; i < 3 + n; i++) state.rocks.push(spawnRock("large", scale));
  state.waveBanner = false; state.pendingWave = 0;
}
function fireBullet() {
  if (state.screen !== "playing" || state.bullets.length >= 4 || state.ship.fireCd > 0) return;
  const nose = vFrom(state.ship.angle, 22), vel = vFrom(state.ship.angle, 520);
  state.bullets.push({ x: wrap(state.ship.x + nose.x, W), y: wrap(state.ship.y + nose.y, H), vx: state.ship.vx + vel.x, vy: state.ship.vy + vel.y, radius: 3, life: 1.5, trail: [] });
  state.ship.fireCd = 22; audio.blip(620, 0.07, "square", 1.5);
}
function fireTorpedo() {
  if (state.screen !== "playing" || !state.torpedoReady || state.torpedoes.length) return;
  const nose = vFrom(state.ship.angle, 25), vel = vFrom(state.ship.angle, 420);
  state.torpedoes.push({ x: wrap(state.ship.x + nose.x, W), y: wrap(state.ship.y + nose.y, H), vx: vel.x, vy: vel.y, heading: state.ship.angle, radius: 6, life: 3.5, trail: [] });
  state.torpedoReady = false; state.torpedoRecharge = 0; audio.blip(180, 0.16, "sawtooth", 2.2);
}

function onKeyDown(code) {
  audio.ensure();
  if (state.keys.has(code)) return;
  state.keys.add(code);
  if (code === "Backquote") state.debug = !state.debug;
  if (code === "KeyM") { state.muted = !state.muted; audio.setThrust(false); }
  if (state.screen === "title") {
    if (code === "ArrowUp" || code === "KeyW") state.menuIndex = (state.menuIndex + 1) % 2;
    if (code === "ArrowDown" || code === "KeyS") state.menuIndex = (state.menuIndex + 1) % 2;
    if (code === "Enter" || code === "Space") state.menuIndex === 0 ? startGame() : (state.screen = "howto");
  } else if (state.screen === "howto") {
    if (["Escape", "Enter", "Space"].includes(code)) state.screen = "title";
  } else if (state.screen === "playing") {
    if (code === "Space") fireBullet();
    if (code === "KeyF") fireTorpedo();
    if (code === "Escape" || code === "KeyP") { state.screen = "paused"; state.pausedIndex = 0; audio.setThrust(false); }
  } else if (state.screen === "paused") {
    if (code === "ArrowUp" || code === "KeyW") state.pausedIndex = (state.pausedIndex + 2) % 3;
    if (code === "ArrowDown" || code === "KeyS") state.pausedIndex = (state.pausedIndex + 1) % 3;
    if (code === "Escape") state.screen = "playing";
    if (code === "Enter" || code === "Space") {
      if (state.pausedIndex === 0) state.screen = "playing";
      if (state.pausedIndex === 1) startGame();
      if (state.pausedIndex === 2) { state = freshState(state.rngSeed); seedTitle(); }
    }
  } else if (state.screen === "gameover") {
    if (["ArrowUp", "KeyW", "ArrowDown", "KeyS"].includes(code)) state.gameOverIndex = (state.gameOverIndex + 1) % 2;
    if (code === "Enter" || code === "Space") state.gameOverIndex === 0 ? startGame() : (state = freshState(state.rngSeed), seedTitle());
    if (code === "Escape") { state = freshState(state.rngSeed); seedTitle(); }
  }
}
function onKeyUp(code) { state.keys.delete(code); }
window.addEventListener("keydown", (e) => { onKeyDown(e.code); if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault(); });
window.addEventListener("keyup", (e) => onKeyUp(e.code));

function applyGravity(b) {
  const dx = STAR.x - b.x, dy = STAR.y - b.y, d = Math.max(1, Math.hypot(dx, dy));
  const a = MU / (Math.max(d, 90) ** 2);
  b.vx += (dx / d) * a * DT; b.vy += (dy / d) * a * DT;
}
function moveWrap(b) { b.x = wrap(b.x + b.vx * DT, W); b.y = wrap(b.y + b.vy * DT, H); }
const starHit = (b) => Math.hypot(b.x - STAR.x, b.y - STAR.y) <= STAR.core + (b.radius ?? 0);

function stepOne() {
  if (state.screen !== "playing") return;
  state.simTime += DT;
  if (state.messageTime > 0) state.messageTime -= DT;
  if (state.bannerTime > 0) {
    state.bannerTime -= DT;
    if (state.bannerTime <= 0 && state.pendingWave) spawnWave(state.pendingWave);
  }
  const ship = state.ship, left = state.keys.has("ArrowLeft") || state.keys.has("KeyA"), right = state.keys.has("ArrowRight") || state.keys.has("KeyD"), thrust = state.keys.has("ArrowUp") || state.keys.has("KeyW");
  if (left) ship.angle -= Math.PI * 300 / 180 * DT;
  if (right) ship.angle += Math.PI * 300 / 180 * DT;
  ship.angle = angNorm(ship.angle); ship.thrusting = thrust; audio.setThrust(thrust);
  if (thrust) { ship.vx += Math.cos(ship.angle) * 480 * DT; ship.vy += Math.sin(ship.angle) * 480 * DT; }
  const drag = Math.pow(0.5, DT / 3); ship.vx *= drag; ship.vy *= drag;
  const sp = speedOf(ship); if (sp > 680) { ship.vx = ship.vx / sp * 680; ship.vy = ship.vy / sp * 680; }
  moveWrap(ship); if (starHit(ship)) slideShipOnStar();
  if (ship.invuln > 0) ship.invuln = Math.max(0, ship.invuln - DT);
  if (ship.fireCd > 0) ship.fireCd--;
  if (state.keys.has("Space") && ship.fireCd <= 0) fireBullet();
  if (!state.torpedoReady) {
    state.torpedoRecharge = Math.min(1, state.torpedoRecharge + DT / 10);
    if (state.torpedoRecharge >= 1) state.torpedoReady = true;
  }
  for (const b of state.bullets) { b.trail.push({ x: b.x, y: b.y }); if (b.trail.length > 18) b.trail.shift(); applyGravity(b); moveWrap(b); b.life -= DT; }
  state.bullets = state.bullets.filter((b) => b.life > 0 && !starHit(b));
  for (const eb of state.enemyBullets) { applyGravity(eb); moveWrap(eb); eb.life -= DT; }
  state.enemyBullets = state.enemyBullets.filter((b) => b.life > 0 && !starHit(b));
  for (const r of state.rocks) { applyGravity(r); moveWrap(r); r.angle += r.spin * DT; r.flash = Math.max(0, r.flash - DT); if (starHit(r)) recycleRock(r); }
  updateTorpedoes(); updateSaucer(); collide();
  state.particles = state.particles.filter((p) => (p.life -= DT) > 0);
  for (const p of state.particles) { p.x = wrap(p.x + p.vx * DT, W); p.y = wrap(p.y + p.vy * DT, H); }
  if (!state.waveBanner && state.rocks.length === 0) beginWave(state.wave + 1);
}
function slideShipOnStar() {
  const s = state.ship;
  let dx = s.x - STAR.x, dy = s.y - STAR.y, d = Math.hypot(dx, dy);
  if (d < 0.001) { dx = 0; dy = 1; d = 1; }
  const nx = dx / d, ny = dy / d; s.x = STAR.x + nx * 44; s.y = STAR.y + ny * 44;
  const inward = s.vx * -nx + s.vy * -ny; if (inward > 0) { s.vx += nx * inward; s.vy += ny * inward; }
}
function updateTorpedoes() {
  const targets = [...state.rocks, ...(state.saucer ? [state.saucer] : [])];
  for (const t of state.torpedoes) {
    let best = null, bestD = Infinity;
    for (const target of targets) {
      const d = wrapDelta(t.x, t.y, target.x, target.y), bearing = Math.atan2(d.y, d.x);
      if (Math.abs(angNorm(bearing - t.heading)) <= Math.PI / 12) {
        const m = Math.hypot(d.x, d.y); if (m < bestD) { bestD = m; best = bearing; }
      }
    }
    if (best !== null) t.heading = angNorm(t.heading + clamp(angNorm(best - t.heading), -160 * Math.PI / 180 * DT, 160 * Math.PI / 180 * DT));
    t.vx = Math.cos(t.heading) * 420; t.vy = Math.sin(t.heading) * 420;
    t.trail.push({ x: t.x, y: t.y }); if (t.trail.length > 12) t.trail.shift();
    moveWrap(t); t.life -= DT;
  }
  state.torpedoes = state.torpedoes.filter((t) => t.life > 0 && !starHit(t));
}
function updateSaucer() {
  if (!state.saucer) { state.saucerTimer -= DT; if (state.saucerTimer <= 0) spawnSaucer(); return; }
  const s = state.saucer; s.age += DT; s.weave -= DT; s.fire -= DT; s.distance += Math.abs(s.vx) * DT;
  if (s.weave <= 0) { s.weave = randRange(0.8, 1.3); s.vy = randRange(-85, 85); }
  const dy = s.y - STAR.y, d = Math.hypot(s.x - STAR.x, dy); if (d < 95) s.vy += (dy >= 0 ? 1 : -1) * 380 * DT;
  moveWrap(s);
  if (s.fire <= 0) {
    const dship = wrapDelta(s.x, s.y, state.ship.x, state.ship.y), a = Math.atan2(dship.y, dship.x) + randRange(-10, 10) * Math.PI / 180, v = vFrom(a, 300);
    state.enemyBullets.push({ x: s.x, y: s.y, vx: s.vx + v.x, vy: s.vy + v.y, radius: 3, life: 1.4 });
    s.fire = 1.6;
  }
  if (s.age > 12 || s.distance > W * 1.5) { state.saucer = null; state.saucerTimer = randRange(25, 35); }
}
function spawnSaucer() {
  if (state.saucer) return;
  const side = state.rng() < 0.5 ? -1 : 1;
  state.saucer = { x: side < 0 ? 0 : W, y: randRange(80, H - 80), vx: side < 0 ? 140 : -140, vy: randRange(-50, 50), radius: 18, age: 0, weave: 1, fire: 1.1, distance: 0 };
  audio.blip(260, 0.32, "triangle", 0.55);
}
function collide() {
  for (let bi = state.bullets.length - 1; bi >= 0; bi--) {
    const b = state.bullets[bi];
    if (state.saucer && dist(b, state.saucer) <= b.radius + state.saucer.radius) { killSaucer(); state.bullets.splice(bi, 1); continue; }
    for (let ri = state.rocks.length - 1; ri >= 0; ri--) if (dist(b, state.rocks[ri]) <= b.radius + state.rocks[ri].radius) { state.bullets.splice(bi, 1); hitRock(ri, b, false); break; }
  }
  for (let ti = state.torpedoes.length - 1; ti >= 0; ti--) {
    const t = state.torpedoes[ti];
    if (state.saucer && dist(t, state.saucer) <= t.radius + state.saucer.radius) { killSaucer(); state.torpedoes.splice(ti, 1); continue; }
    for (let ri = state.rocks.length - 1; ri >= 0; ri--) if (dist(t, state.rocks[ri]) <= t.radius + state.rocks[ri].radius) { hitRock(ri, t, true); state.torpedoes.splice(ti, 1); break; }
  }
  if (state.ship.invuln <= 0) {
    for (const r of state.rocks) if (dist(state.ship, r) <= state.ship.radius + r.radius) return killShip();
    if (state.saucer && dist(state.ship, state.saucer) <= state.ship.radius + state.saucer.radius) return killShip();
    for (const eb of state.enemyBullets) if (dist(state.ship, eb) <= state.ship.radius + eb.radius) return killShip();
  }
}
function hitRock(index, hitter, torpedo) {
  const r = state.rocks[index];
  if (!torpedo) { r.health -= 1; r.flash = 0.1; if (r.health > 0) { audio.blip(360, 0.06, "triangle", 0.75); return; } }
  state.rocks.splice(index, 1); state.score += ROCK[r.size].score; checkExtraLife(); shatterRock(r, hitter, torpedo);
  audio.blip(torpedo ? 95 : 140, torpedo ? 0.28 : 0.16, "sawtooth", 0.4);
}
function shatterRock(r, hitter, torpedo) {
  for (let i = 0; i < 18; i++) state.particles.push({ x: r.x, y: r.y, vx: randRange(-160, 160), vy: randRange(-160, 160), life: randRange(0.25, 0.75), color: COLORS.rock });
  const next = r.size === "large" ? "medium" : r.size === "medium" ? "small" : null; if (!next) return;
  if (torpedo) {
    for (const side of [-0.65, 0.65]) { const kick = vFrom(hitter.heading + side, 240); state.rocks.push(makeRock(next, { x: r.x, y: r.y, vx: r.vx + kick.x, vy: r.vy + kick.y })); }
  } else {
    const a = Math.atan2(hitter.vy, hitter.vx) + Math.PI / 2;
    for (const side of [-1, 1]) { const kick = vFrom(a, 90 * side); state.rocks.push(makeRock(next, { x: r.x, y: r.y, vx: r.vx + kick.x, vy: r.vy + kick.y })); }
  }
}
function checkExtraLife() {
  while (state.score >= state.nextLifeScore) { state.lives += 1; state.nextLifeScore += 10000; state.message = "EXTRA SHIP"; state.messageTime = 1.2; }
}
function killSaucer() { state.score += 200; checkExtraLife(); state.saucer = null; state.saucerTimer = randRange(25, 35); audio.blip(110, 0.25, "square", 0.45); }
function killShip() {
  if (state.screen !== "playing") return;
  state.lives -= 1; audio.blip(70, 0.42, "sawtooth", 0.2);
  if (state.lives <= 0) { state.screen = "gameover"; state.finalScore = state.score; state.finalWave = state.wave; audio.setThrust(false); return; }
  resetShip(true);
}

function render() {
  ctx.clearRect(0, 0, W, H); ctx.fillStyle = COLORS.bg; ctx.fillRect(0, 0, W, H);
  drawStars(); drawStar();
  if (state.screen === "title" || state.screen === "howto") {
    for (const r of state.titleRocks) drawRock(r, 0.23);
    drawShip({ ...state.ship, x: 640, y: 505, angle: -Math.PI / 2, thrusting: false, invuln: 0 }, 0.5);
  } else { drawWorld(); drawHud(); }
  if (state.screen === "title") drawTitle();
  if (state.screen === "howto") drawHowTo();
  if (state.screen === "paused") drawMenuPanel("PAUSED", ["RESUME", "RESTART", "QUIT TO MENU"], state.pausedIndex);
  if (state.screen === "gameover") drawGameOver();
  if (state.debug) drawDebug();
}
function drawStars() {
  ctx.save(); ctx.globalAlpha = 0.32; ctx.fillStyle = "#253044";
  for (let i = 0; i < 90; i++) { const x = (i * 157.33) % W, y = (i * 89.71) % H; ctx.fillRect(x, y, i % 5 === 0 ? 2 : 1, i % 5 === 0 ? 2 : 1); }
  ctx.restore();
}
function drawStar() {
  const g = ctx.createRadialGradient(STAR.x, STAR.y, 12, STAR.x, STAR.y, STAR.halo);
  g.addColorStop(0, "rgba(255,210,122,0.85)"); g.addColorStop(0.26, "rgba(255,123,61,0.42)"); g.addColorStop(1, "rgba(255,123,61,0)");
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(STAR.x, STAR.y, STAR.halo, 0, TAU); ctx.fill();
  glow(COLORS.core, 24); ctx.fillStyle = COLORS.core; ctx.beginPath(); ctx.arc(STAR.x, STAR.y, STAR.core, 0, TAU); ctx.fill(); ctx.shadowBlur = 0;
  ctx.strokeStyle = "rgba(255,255,255,0.25)"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(STAR.x, STAR.y, 44, 0, TAU); ctx.stroke();
}
function drawWorld() {
  for (const p of state.particles) { ctx.globalAlpha = clamp(p.life, 0, 1); ctx.fillStyle = p.color; ctx.fillRect(p.x, p.y, 2, 2); ctx.globalAlpha = 1; }
  for (const b of state.bullets) { drawTrail(b.trail, COLORS.bullet, 5); drawWrap(b, drawBullet); }
  for (const t of state.torpedoes) { drawTrail(t.trail, COLORS.torpedo, 7); drawWrap(t, drawTorpedo); }
  for (const r of state.rocks) drawWrap(r, drawRock);
  if (state.saucer) drawWrap(state.saucer, drawSaucer);
  for (const eb of state.enemyBullets) drawWrap(eb, drawEnemyBullet);
  drawWrap(state.ship, drawShip);
}
function drawWrap(o, fn) {
  for (const ox of [-W, 0, W]) for (const oy of [-H, 0, H]) {
    if (o.x + ox > -90 && o.x + ox < W + 90 && o.y + oy > -90 && o.y + oy < H + 90) fn({ ...o, x: o.x + ox, y: o.y + oy });
  }
}
function glow(color, blur = 16) { ctx.shadowBlur = blur; ctx.shadowColor = color; }
function drawTrail(points, color, width) {
  if (points.length < 2) return;
  ctx.save(); ctx.lineCap = "round";
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i]; if (Math.abs(a.x - b.x) > W / 2 || Math.abs(a.y - b.y) > H / 2) continue;
    const t = i / points.length; ctx.globalAlpha = t * 0.75; ctx.strokeStyle = color; ctx.lineWidth = width * t; glow(color, 10);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  ctx.restore(); ctx.globalAlpha = 1; ctx.shadowBlur = 0;
}
function drawBullet(b) { glow(COLORS.bullet, 12); ctx.fillStyle = COLORS.bullet; ctx.beginPath(); ctx.arc(b.x, b.y, 3, 0, TAU); ctx.fill(); ctx.shadowBlur = 0; }
function drawEnemyBullet(b) { glow(COLORS.saucer, 10); ctx.fillStyle = COLORS.saucer; ctx.beginPath(); ctx.arc(b.x, b.y, 3, 0, TAU); ctx.fill(); ctx.shadowBlur = 0; }
function drawTorpedo(t) {
  ctx.save(); ctx.translate(t.x, t.y); ctx.rotate(t.heading); glow(COLORS.torpedo, 16); ctx.strokeStyle = COLORS.torpedo; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(9, 0); ctx.lineTo(-6, -4); ctx.lineTo(-4, 0); ctx.lineTo(-6, 4); ctx.closePath(); ctx.stroke();
  ctx.globalAlpha = 0.75; ctx.strokeStyle = COLORS.flame; ctx.beginPath(); ctx.moveTo(-8, 0); ctx.lineTo(-19, 0); ctx.stroke();
  ctx.restore(); ctx.shadowBlur = 0; ctx.globalAlpha = 1;
}
function drawRock(r, alpha = 1) {
  ctx.save(); ctx.translate(r.x, r.y); ctx.rotate(r.angle); ctx.globalAlpha = alpha;
  const damage = 1 - r.health / r.maxHealth; glow(r.flash > 0 ? COLORS.bullet : COLORS.rock, r.flash > 0 ? 28 : 12);
  ctx.strokeStyle = r.flash > 0 ? COLORS.bullet : COLORS.rock; ctx.lineWidth = 2 + damage * 2; ctx.beginPath();
  for (let i = 0; i < r.pts.length; i++) {
    const a = i / r.pts.length * TAU, rad = r.radius * r.pts[i] * (1 + damage * (i % 2 ? 0.12 : -0.04)), x = Math.cos(a) * rad, y = Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath(); ctx.stroke();
  if (damage > 0) {
    ctx.globalAlpha = alpha * 0.68; ctx.lineWidth = 1;
    for (let i = 0; i < Math.ceil(damage * 5); i++) { const a = (i * 2.1) % TAU; ctx.beginPath(); ctx.moveTo(Math.cos(a) * r.radius * 0.25, Math.sin(a) * r.radius * 0.25); ctx.lineTo(Math.cos(a + 0.4) * r.radius * 0.75, Math.sin(a + 0.4) * r.radius * 0.75); ctx.stroke(); }
  }
  ctx.restore(); ctx.globalAlpha = 1; ctx.shadowBlur = 0;
}
function drawShip(s, alpha = 1) {
  if (s.invuln > 0 && Math.floor(state.simTime * 12) % 2 === 0) return;
  ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.angle); ctx.globalAlpha = alpha; glow(COLORS.ship, 18);
  ctx.strokeStyle = COLORS.ship; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(19, 0); ctx.lineTo(-15, -13); ctx.lineTo(-9, 0); ctx.lineTo(-15, 13); ctx.closePath(); ctx.stroke();
  if (s.thrusting) { ctx.strokeStyle = COLORS.flame; glow(COLORS.flame, 20); ctx.beginPath(); ctx.moveTo(-13, 0); ctx.lineTo(-30 - Math.sin(state.simTime * 55) * 5, 0); ctx.stroke(); }
  ctx.restore(); ctx.globalAlpha = 1; ctx.shadowBlur = 0;
}
function drawSaucer(s) {
  ctx.save(); ctx.translate(s.x, s.y); glow(COLORS.saucer, 18); ctx.strokeStyle = COLORS.saucer; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.ellipse(0, 0, 26, 8, 0, 0, TAU); ctx.stroke(); ctx.beginPath(); ctx.moveTo(-14, -2); ctx.quadraticCurveTo(0, -17, 14, -2); ctx.stroke();
  ctx.restore(); ctx.shadowBlur = 0;
}
function drawHud() {
  ctx.font = "44px ui-monospace, monospace"; ctx.fillStyle = COLORS.text; ctx.fillText(String(state.score).padStart(2, "0"), 40, 62);
  for (let i = 0; i < Math.max(0, state.lives - 1); i++) drawShip({ x: 54 + i * 34, y: 104, angle: -Math.PI / 2, thrusting: false, invuln: 0 }, 0.8);
  ctx.fillStyle = state.torpedoReady ? COLORS.torpedo : COLORS.faint; ctx.font = "16px ui-monospace, monospace"; ctx.fillText("TORPEDO", 44, 147);
  ctx.strokeStyle = COLORS.torpedo; ctx.strokeRect(44, 158, 92, 6); ctx.fillStyle = COLORS.torpedo; ctx.globalAlpha = state.torpedoReady ? 1 : 0.55; ctx.fillRect(44, 158, 92 * state.torpedoRecharge, 6); ctx.globalAlpha = 1;
  if (state.waveBanner) centerText(`WAVE ${state.bannerWave}`, 64, 360, COLORS.text);
  if (state.messageTime > 0) centerText(state.message, 28, 430, COLORS.torpedo);
}
function centerText(text, size, y, color) { ctx.font = `${size}px ui-monospace, monospace`; ctx.textAlign = "center"; ctx.fillStyle = color; glow(color, 18); ctx.fillText(text, W / 2, y); ctx.textAlign = "left"; ctx.shadowBlur = 0; }
function drawTitle() {
  centerText("SHATTER", 96, 205, COLORS.text); centerText("GRAVITY WELL SHOOTER", 24, 248, COLORS.secondary); drawMenu(["PLAY", "HOW TO PLAY"], state.menuIndex, 345);
  ctx.font = "16px ui-monospace, monospace"; ctx.fillStyle = COLORS.faint; ctx.textAlign = "center"; ctx.fillText("ARROWS/WASD FLY  SPACE FIRE  F TORPEDO  M MUTE", W / 2, 650); ctx.textAlign = "left";
}
function drawMenu(items, selected, y) {
  ctx.font = "30px ui-monospace, monospace"; ctx.textAlign = "center";
  items.forEach((it, i) => { ctx.fillStyle = i === selected ? COLORS.ship : COLORS.secondary; if (i === selected) glow(COLORS.ship, 16); ctx.fillText(it, W / 2, y + i * 48); ctx.shadowBlur = 0; });
  ctx.textAlign = "left";
}
function drawHowTo() {
  centerText("HOW TO PLAY", 54, 105, COLORS.text);
  const lines = [
    "Turn with Left/Right or A/D. Thrust with Up or W. Momentum carries you.",
    "Space fires white rounds. Bullets and rocks curve around the central gravity well.",
    "Large rocks take 3 bullet hits, Medium rocks take 2, Small rocks take 1.",
    "Damaged rocks glow brighter and crack. Shoot them down to split and score.",
    "F launches one guided torpedo. It ignores gravity, homes inside a narrow forward cone,",
    "destroys any rock outright, and blasts fragments outward. It recharges in 10 seconds.",
    "Avoid rocks, saucer bullets, and the saucer. The star core is solid but not lethal.",
    "Esc or Enter returns.",
  ];
  ctx.font = "21px ui-monospace, monospace"; ctx.fillStyle = COLORS.secondary; ctx.textAlign = "center";
  lines.forEach((l, i) => ctx.fillText(l, W / 2, 185 + i * 42)); ctx.textAlign = "left";
}
function drawMenuPanel(title, items, idx) { ctx.fillStyle = "rgba(6,9,16,0.72)"; ctx.fillRect(0, 0, W, H); centerText(title, 62, 210, COLORS.text); drawMenu(items, idx, 320); }
function drawGameOver() {
  drawMenuPanel("GAME OVER", ["PLAY AGAIN", "MENU"], state.gameOverIndex);
  ctx.font = "24px ui-monospace, monospace"; ctx.textAlign = "center"; ctx.fillStyle = COLORS.secondary;
  ctx.fillText(`FINAL SCORE ${state.finalScore ?? state.score}`, W / 2, 260); ctx.fillText(`WAVE REACHED ${state.finalWave ?? state.wave}`, W / 2, 288); ctx.textAlign = "left";
}
function drawDebug() {
  const sn = snapshot(), lines = [
    `screen ${sn.screen} score ${sn.score} lives ${sn.lives} wave ${sn.wave} banner ${sn.waveBanner}`,
    `ship ${sn.ship.x.toFixed(1)},${sn.ship.y.toFixed(1)} v ${sn.ship.vx.toFixed(1)},${sn.ship.vy.toFixed(1)} sp ${sn.ship.speed.toFixed(1)} a ${sn.ship.angle.toFixed(2)}`,
    `bullets ${sn.bullets.length} rocks ${sn.rocks.length} saucer ${sn.saucer ? `${sn.saucer.x.toFixed(0)},${sn.saucer.y.toFixed(0)}` : "none"}`,
    `invuln ${sn.invuln.toFixed(2)} torpedo ${sn.torpedoReady ? "ready" : sn.torpedoRecharge.toFixed(2)} auto ${state.autoStep}`,
  ];
  ctx.fillStyle = "rgba(0,0,0,0.68)"; ctx.fillRect(16, 520, 610, 128); ctx.font = "15px ui-monospace, monospace"; ctx.fillStyle = COLORS.text;
  lines.forEach((l, i) => ctx.fillText(l, 28, 546 + i * 24));
}

let last = performance.now(), acc = 0;
function frame(now = performance.now()) {
  const elapsed = Math.min(0.05, (now - last) / 1000); last = now;
  if (state.autoStep && state.screen === "playing") { acc += elapsed; while (acc >= DT) { stepOne(); acc -= DT; } }
  render(); requestAnimationFrame(frame);
}

function snapshot() {
  return {
    version: 1, screen: state.screen, menuIndex: state.screen === "paused" ? state.pausedIndex : state.screen === "gameover" ? state.gameOverIndex : state.menuIndex,
    score: state.score, lives: state.lives, wave: state.wave, waveBanner: state.waveBanner, muted: state.muted, invuln: state.ship.invuln,
    ship: { x: state.ship.x, y: state.ship.y, vx: state.ship.vx, vy: state.ship.vy, angle: state.ship.angle, speed: speedOf(state.ship), thrusting: state.ship.thrusting },
    bullets: state.bullets.map(({ x, y, vx, vy, life }) => ({ x, y, vx, vy, life })),
    rocks: state.rocks.map(({ x, y, vx, vy, size, radius, health }) => ({ x, y, vx, vy, size, radius, health })),
    saucer: state.saucer ? { x: state.saucer.x, y: state.saucer.y, vx: state.saucer.vx, vy: state.saucer.vy } : null,
    enemyBullets: state.enemyBullets.map(({ x, y, vx, vy, life }) => ({ x, y, vx, vy, life })),
    torpedoes: state.torpedoes.map(({ x, y, vx, vy, heading, life }) => ({ x, y, vx, vy, heading, life })),
    torpedoReady: state.torpedoReady, torpedoRecharge: state.torpedoRecharge, simTime: state.simTime,
  };
}
function apiReset(options = {}) { state = freshState(typeof options.seed === "number" ? options.seed : 12345); seedTitle(); state.autoStep = false; }
window.__shatter = {
  version: 1,
  reset: apiReset,
  step(ticks) { if (!Number.isInteger(ticks) || ticks < 0) throw new Error("step(ticks) requires a non-negative integer"); state.autoStep = false; for (let i = 0; i < ticks; i++) stepOne(); },
  setAutoStep(enabled) { state.autoStep = !!enabled; },
  snapshot,
  startGame,
  setScore(n) { state.score = Number(n); },
  setLives(n) { state.lives = Number(n); },
  setInvuln(seconds) { state.ship.invuln = Math.max(0, Number(seconds)); },
  setShip(s) { for (const k of ["x", "y", "vx", "vy", "angle"]) if (k in s) state.ship[k] = Number(s[k]); },
  clearRocks() { state.rocks = []; },
  addRock(size, s = {}) { const r = makeRock(size, s); state.rocks.push(r); return state.rocks.length - 1; },
  addBullet(s = {}) { state.bullets.push({ x: s.x ?? state.ship.x, y: s.y ?? state.ship.y, vx: s.vx ?? 0, vy: s.vy ?? 0, radius: 3, life: s.life ?? 1.5, trail: [] }); },
  spawnSaucer,
  setSaucer(s) { if (state.saucer) for (const k of ["x", "y", "vx", "vy"]) if (k in s) state.saucer[k] = Number(s[k]); },
  removeSaucer() { state.saucer = null; },
  setTorpedoReady(ready) { state.torpedoReady = !!ready; state.torpedoRecharge = ready ? 1 : 0; },
  keyDown: onKeyDown,
  keyUp: onKeyUp,
  press(code) { onKeyDown(code); onKeyUp(code); },
};

requestAnimationFrame(frame);
