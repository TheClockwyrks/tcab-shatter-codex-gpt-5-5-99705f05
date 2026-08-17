import { createServer } from "node:http";
import { readFile, mkdir, cp } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { chromium } from "playwright";

const root = resolve("dist");
const proof = resolve("proof");
const types = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".png", "image/png"],
  [".webm", "video/webm"],
]);

await mkdir(proof, { recursive: true });

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", "http://localhost");
    const pathname = url.pathname === "/" ? "/index.html" : url.pathname;
    const file = join(root, decodeURIComponent(pathname));
    const data = await readFile(file);
    res.writeHead(200, { "content-type": types.get(extname(file)) ?? "application/octet-stream" });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end("not found");
  }
});
await new Promise((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
const port = server.address().port;
const url = `http://127.0.0.1:${port}/`;

const browser = await chromium.launch({ args: ["--no-sandbox"] });

async function pageIn(context = browser) {
  const page = context === browser
    ? await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
    : await context.newPage();
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForFunction(() => window.__shatter);
  return page;
}

async function screenshot(name, setup) {
  const page = await pageIn();
  if (setup) await page.evaluate(setup);
  await page.waitForTimeout(80);
  await page.screenshot({ path: join(proof, name) });
  await page.close();
}

await screenshot("title.png");

await screenshot("gameplay.png", () => {
  const s = window.__shatter;
  s.reset({ seed: 7 });
  s.startGame();
  s.clearRocks();
  s.removeSaucer();
  s.setShip({ x: 355, y: 520, vx: 85, vy: -12, angle: -0.2 });
  s.addRock("large", { x: 850, y: 250, vx: -36, vy: 70, health: 3 });
  s.addRock("large", { x: 1010, y: 590, vx: -70, vy: -30, health: 2 });
  s.addRock("medium", { x: 540, y: 170, vx: 80, vy: 15, health: 2 });
  s.addRock("small", { x: 760, y: 460, vx: -30, vy: -92, health: 1 });
  s.addBullet({ x: 470, y: 500, vx: 520, vy: -42, life: 1.4 });
  s.step(30);
});

await screenshot("game-over.png", () => {
  const s = window.__shatter;
  s.reset({ seed: 11 });
  s.startGame();
  s.clearRocks();
  s.setScore(1240);
  s.setLives(1);
  s.setInvuln(0);
  s.setShip({ x: 640, y: 560, vx: 0, vy: 0, angle: -Math.PI / 2 });
  s.addRock("large", { x: 640, y: 560, vx: 0, vy: 0, health: 3 });
  s.step(1);
});

await screenshot("warhead.png", () => {
  const s = window.__shatter;
  s.reset({ seed: 21 });
  s.startGame();
  s.clearRocks();
  s.removeSaucer();
  s.setShip({ x: 245, y: 520, vx: 0, vy: 0, angle: 0 });
  s.addRock("large", { x: 520, y: 515, vx: -12, vy: 0, health: 1 });
  s.addRock("medium", { x: 790, y: 548, vx: -20, vy: 0, health: 2 });
  s.addRock("small", { x: 1020, y: 235, vx: -35, vy: 45, health: 1 });
  s.setTorpedoReady(true);
  s.press("KeyF");
  s.step(36);
});

async function record(name, setup, waitMs) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    recordVideo: { dir: proof, size: { width: 1280, height: 720 } },
  });
  const page = await pageIn(context);
  await page.evaluate(setup);
  await page.waitForTimeout(waitMs);
  await page.close();
  const videoPath = await page.video().path();
  await context.close();
  await cp(videoPath, join(proof, name));
}

await record("gravity.webm", () => {
  const s = window.__shatter;
  s.reset({ seed: 33 });
  s.startGame();
  s.clearRocks();
  s.removeSaucer();
  s.setShip({ x: 220, y: 355, vx: 0, vy: 0, angle: 0 });
  s.addRock("large", { x: 895, y: 168, vx: -110, vy: 80, health: 2 });
  s.addRock("medium", { x: 820, y: 575, vx: -75, vy: -100, health: 1 });
  s.addBullet({ x: 310, y: 318, vx: 540, vy: 0, life: 1.5 });
  s.setAutoStep(true);
}, 2600);

await record("torpedo.webm", () => {
  const s = window.__shatter;
  s.reset({ seed: 44 });
  s.startGame();
  s.clearRocks();
  s.removeSaucer();
  s.setShip({ x: 210, y: 520, vx: 0, vy: 0, angle: 0 });
  s.addRock("large", { x: 810, y: 550, vx: -18, vy: 0, health: 3 });
  s.addRock("medium", { x: 1040, y: 250, vx: -70, vy: 28, health: 2 });
  s.setTorpedoReady(true);
  s.press("KeyF");
  s.setAutoStep(true);
}, 2300);

await browser.close();
server.close();
