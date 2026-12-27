// Run after npm run build. Play real orders against dist without a QA-only game entry point.
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
import { preview } from "vite";

const desktop = { width: 1440, height: 900 };
const wide = { width: 1920, height: 1080 };
const phone = { width: 390, height: 844 };
const frames = [];
const errors = [];
const server = await preview({ preview: { host: "127.0.0.1", port: 0, open: false } });
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 2 });
  const origin = server.resolvedUrls.local[0];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
  const unit = id => page.locator(`[data-unit="${id}"]`);
  const select = id => unit(id).click();
  const hex = id => page.locator(`[data-hex="${id}"]`).click();
  const click = name => page.getByRole("button", { name, exact: true }).click();
  const pass = () => page.getByTestId("end-turn-btn").click();
  const skip = () => click("Skip animation");
  const cancel = () => page.keyboard.press("Escape");
  const now = new Date("2026-12-19T00:00:00Z");
  await page.clock.install({ time: now });
  await page.clock.pauseAt(new Date(now.getTime() + 5000));

  async function open(size, { seed = 1337, magic = false, menu = false, reduce = false } = {}) {
    await page.setViewportSize(size);
    await page.emulateMedia({ reducedMotion: reduce ? "reduce" : "no-preference" });
    await page.goto(menu ? origin : `${origin}?seed=${seed}`);
    await page.getByTestId("game-shell").waitFor();
    if (magic) {
      await page.getByRole("checkbox", { name: "Resonance Magic" }).check();
      await click("Start match");
    }
  }

  async function capture(scene, focus, secondView) {
    const { width, height } = page.viewportSize();
    const seed = await page.getByTestId("game-shell").getAttribute("data-seed");
    const reduced = await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
    await page.mouse.move(1, 1);
    await page.evaluate(async () => {
      await document.fonts.ready;
      for (const animation of document.getAnimations()) {
        animation.pause();
        animation.currentTime = 145;
      }
    });
    let clip;
    if (focus) {
      const box = await focus.boundingBox();
      const w = Math.min(width, Math.max(320, box.width * 1.2, box.height * 1.85));
      const h = w / 1.6;
      clip = {
        x: Math.max(0, Math.min(width - w, box.x + (box.width - w) / 2)),
        y: Math.max(0, Math.min(height - h, box.y + (box.height - h) / 2)),
        width: w, height: h,
      };
    }
    const image = await page.screenshot({ clip, scale: focus ? "device" : "css" });
    const images = [image];
    if (secondView) {
      await secondView.evaluate(el => el.scrollIntoView({ block: "center" }));
      images.push(await page.screenshot({ scale: "css" }));
    }
    frames.push({ scene, detail: `${width}×${height}   /   seed ${seed}   /   reducedMotion ${reduced}`,
      images: images.map(buffer => `data:image/png;base64,${buffer.toString("base64")}`) });
  }

  await open(desktop, { menu: true });
  await capture("title-menu");
  await open(wide);
  await capture("opening-board");
  await open(desktop);
  await select("S1");
  await hex("D5");
  await capture("bridge-path   ·   S1 → D5");
  await select("G1");
  await click(/^Attack /);
  await page.clock.runFor(400);
  await page.getByTestId("board-strike").waitFor();
  await capture("bridge-strike");
  await skip();
  await select("WB");
  await page.getByTestId("inspector").waitFor();
  await capture("inspection   ·   WB");
  await open(desktop, { reduce: true });
  for (let turn = 0; turn < 10; turn++) await pass();
  await page.getByTestId("result-modal").waitFor();
  await capture("result   ·   hold signal");

  await open(desktop, { magic: true });
  await select("SC");
  await select("G1");
  await page.getByTestId("fracture-ev").waitFor();
  await capture("ranged-arc   ·   SC → G1");
  await capture("ordinary-vs-fracture   ·   detail", page.getByTestId("forecast-panel"));
  await cancel();
  await select("S1");
  await click(/Wait \(Tune\)/);
  await skip();
  await select("S2");
  await page.getByLabel("Shelter target").selectOption("FC");
  await click(/^Cast Shelter Chord/);
  await skip();
  await select("SC");
  await select("G1");
  await click(/^Cast Fracture Note/);
  await skip();
  await page.locator('[data-readiness="scattered"]').first().waitFor();
  await page.addStyleTag({ content: "body { filter: grayscale(1) }" });
  await capture("grayscale   ·   Tuned / Neutral / Scattered / Ward");

  await open(phone, { magic: true, reduce: true });
  await select("S1");
  await hex("D5");
  await page.evaluate(() => window.scrollTo(0, 0));
  await capture("phone   ·   board & Shelter", null, page.getByTestId("shelter-preview"));
  await open(desktop, { magic: true, seed: 9, reduce: true });
  await select("B1");
  await hex("D5");
  await click("Move + Wait");
  await pass();
  await select("G2");
  await hex("D4");
  await page.getByLabel("Shelter target").selectOption("G1");
  await click(/^Cast Shelter Chord/);
  await skip();
  await select("G1");
  await select("B1");
  await capture("warded-guard   ·   detail", unit("G1"));
  await click(/^Attack /);
  await page.clock.runFor(665);
  await page.getByTestId("ward-burn").waitFor();
  await page.locator('[data-loss="0"][data-retaliation="true"]').waitFor();
  await capture("ward-burn   ·   zero loss", unit("G1"));
  if (errors.length) throw Error(errors.join("\n"));

  // Composite in a clean Chromium page so no image library or intermediate files are needed.
  const sheet = await browser.newPage({ viewport: { width: 2520, height: 92 + Math.ceil(frames.length / 3) * 574 } });
  await sheet.setContent(`<style>
    * { box-sizing: border-box } body { margin: 0; background: #101717; color: #f1dfbc; font: 17px system-ui }
    header, figcaption { display:flex; align-items:center; justify-content:space-between }
    header { padding: 0 20px; height: 78px; border-bottom: 1px solid #66583c; margin-bottom: 6px }
    h1 { font: 34px Georgia,serif } main { display:grid; grid-template-columns:repeat(3, 840px) }
    figure { margin:0; padding:0 10px } figcaption { height:52px; font-weight:650 }
    small { font-weight:400; color:#b4c9c1; font-size:15px }
    section { display:flex; gap:8px; justify-content:center; background:#080e0f }
    img { min-width:0; height:512px; object-fit:contain }
  </style><header><h1>Regimental Warfare &nbsp; / &nbsp; Red Gorge</h1>Resonance Magic &nbsp; · &nbsp; Chromium capture atlas</header><main></main>`);
  await sheet.evaluate(async tiles => {
    for (const [i, tile] of tiles.entries()) {
      const figure = document.createElement("figure");
      const caption = document.createElement("figcaption");
      caption.textContent = String(i + 1).padStart(2, "0") + "   " + tile.scene;
      const detail = document.createElement("small");
      detail.textContent = tile.detail;
      caption.append(detail);
      const row = document.createElement("section");
      for (const src of tile.images) {
        const image = new Image();
        image.src = src;
        await image.decode();
        row.append(image);
      }
      figure.append(caption, row);
      document.querySelector("main").append(figure);
    }
  }, frames);
  await mkdir("test-results", { recursive: true });
  await sheet.screenshot({ path: "test-results/qa-atlas.png" });
  console.log(`${frames.length} frames → test-results/qa-atlas.png`);
} finally {
  await browser?.close();
  await server.close();
}
