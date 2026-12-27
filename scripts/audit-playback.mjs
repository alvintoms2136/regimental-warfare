// After npm run build, run with Node and FFmpeg on PATH. No server or microphone required.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { chromium } from "playwright";
import { preview } from "vite";

const desktop = { width: 1440, height: 900 };
const mobile = { width: 390, height: 844 };
const output = "test-results";
const errors = [];
const button = (page, name) => page.getByRole("button", { name, exact: true });
function watch(page) {
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
}

async function probe(browser, origin, viewport) {
  const page = await browser.newPage({ viewport, reducedMotion: "no-preference" });
  watch(page);
  const samples = [];
  const phaseSamples = { march: 0, strike: 0, shake: 0 };
  // Exclude page loads, idle time and gaps between plays. Repeat if a slow
  // renderer supplies fewer than 90 intervals in one bridge exchange.
  for (let play = 0; samples.length < 90 && play < 6; play++) {
    await page.goto(origin + "?scene=bridge-clash");
    await button(page, /^Attack /).click();
    const run = await page.evaluate(limit => new Promise((resolve, reject) => {
      const board = document.querySelector(".tactical-board");
      const stage = board.querySelector(".board-stage");
      const intervals = [];
      const counts = { march: 0, strike: 0, shake: 0 };
      const timeout = setTimeout(() => reject(new Error("Bridge playback stalled")), 10000);
      let previous;
      function tick(now) {
        if (intervals.length === limit || board.getAttribute("aria-busy") !== "true") {
          clearTimeout(timeout);
          resolve({ intervals, counts });
          return;
        }
        if (previous !== undefined) {
          intervals.push(now - previous);
          if (board.querySelector(".unit-marching")) counts.march++;
          if (board.querySelector(".strike-cue")) counts.strike++;
          // Shake overlaps a strike. Exclude animations still waiting for hit-stop.
          if (stage.getAnimations().some(a => a.effect.getComputedTiming().progress !== null)) counts.shake++;
        }
        previous = now;
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    }), 90 - samples.length);
    samples.push(...run.intervals);
    for (const phase of Object.keys(phaseSamples)) phaseSamples[phase] += run.counts[phase];
  }
  assert.equal(samples.length, 90);
  assert.equal(phaseSamples.march + phaseSamples.strike, samples.length);
  for (const [phase, count] of Object.entries(phaseSamples)) assert.ok(count, `No ${phase} in the measured intervals`);
  const sorted = samples.toSorted((a, b) => a - b);
  const pct = p => sorted[Math.ceil(p * sorted.length) - 1];
  const round = n => Math.round(n * 100) / 100;
  const result = {
    viewport, frames: samples.length, phases: Object.keys(phaseSamples), phaseSamples,
    meanMs: round(samples.reduce((a, b) => a + b) / samples.length),
    p95Ms: round(pct(.95)), p99Ms: round(pct(.99)),
    intervalsMs: samples.map(round),
  };
  // Diagnostic flag only. Headless Chromium is a relative reference, not a device benchmark.
  if (viewport === mobile && (result.p95Ms > 33.4 || result.p99Ms > 50)) {
    // A settled board omits transient filters such as the path shadow. Inspect
    // a separate march and strike so style reads cannot skew the measured run.
    const shadows = () => page.locator(".tactical-board, .tactical-board *").evaluateAll(nodes =>
      [...new Set(nodes.filter(el => getComputedStyle(el).filter.includes("drop-shadow"))
        .map(el => el.getAttribute("class") || el.tagName))]);
    await page.goto(origin + "?scene=bridge-clash");
    await button(page, /^Attack /).click();
    await page.getByTestId("committed-path").waitFor({ state: "attached" });
    const march = await shadows();
    await page.getByTestId("board-strike").waitFor();
    result.reviewDropShadows = [...new Set([...march, ...await shadows()])];
  }
  await page.close();
  return result;
}

const ffmpeg = (...args) => execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", ...args],
  { maxBuffer: 16 * 1024 * 1024, windowsHide: true });

async function recordTurn(browser, origin, dir) {
  const context = await browser.newContext({
    viewport: desktop, reducedMotion: "no-preference", recordVideo: { dir, size: desktop },
  });
  const page = await context.newPage();
  watch(page);
  const video = page.video();
  await page.goto(origin + "?scene=res-tower-clock");
  // Reuse the legal opening up to the beginning of Attacker round 2.
  await button(page, "Save").click();
  const save = await page.evaluate(() => JSON.parse(localStorage.getItem(localStorage.key(0))));
  const capture = save.commands.findIndex(command => command.action === "capture");
  assert.equal(save.commands[capture - 1]?.type, "end_turn");
  save.commands = save.commands.slice(0, capture);
  save.mode = "solo_defender";
  save.seed = 2;
  await page.getByLabel("Import match file").setInputFiles({
    name: "turn.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(save)),
  });
  await button(page, "Run Attacker turn").waitFor();
  await button(page, "Dismiss notice").click();
  const cp = page.getByTestId("tower-cp");
  assert.match(await cp.innerText(), /^20 /);

  // Playwright video is silent. Tap the game's final compressor in this page
  // alone, leaving the normal audio destination connected. A brief magenta
  // leader marks the start of the Web Audio track for frame-accurate trimming.
  await page.evaluate(() => {
    const connect = AudioNode.prototype.connect;
    DynamicsCompressorNode.prototype.connect = function (destination, ...args) {
      if (destination === this.context.destination) {
        const tap = this.context.createMediaStreamDestination();
        connect.call(this, tap);
        window.mixRecorder = new MediaRecorder(tap.stream, { mimeType: "audio/webm;codecs=opus" });
      }
      return connect.call(this, destination, ...args);
    };
    const leader = document.createElement("div");
    leader.id = "sync-leader";
    leader.style.cssText = "position:fixed;inset:0;z-index:999;background:magenta;pointer-events:none";
    document.body.append(leader);
  });
  await button(page, "Sound effects").click();
  await button(page, "Music").click();
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    delete DynamicsCompressorNode.prototype.connect;
    window.mixRecorder.start();
    document.querySelector("#sync-leader").remove();
  });
  await page.waitForTimeout(500);
  await button(page, "Run Attacker turn").click();
  await page.mouse.move(1, 1);
  const objective = page.locator('[data-hex="D2"]');
  await page.getByTestId("committed-path").waitFor({ state: "attached" });
  await page.locator('[data-retaliation="true"]').waitFor();
  assert.match(await cp.innerText(), /^20 /);
  assert.equal(await objective.getAttribute("data-contested"), null);
  await cp.filter({ hasText: /^12 / }).waitFor();
  assert.equal(await objective.getAttribute("data-contested"), "true");
  await page.getByTestId("ward-badge").waitFor();
  await page.locator('.tactical-board[aria-busy="false"]').waitFor();
  const { activeSide, tower, units } = await page.evaluate(() => window.__RWE_INSPECT__);
  assert.equal(activeSide, "defender");
  assert.equal(tower.remainingPoints, 12);
  assert.equal(units.find(unit => unit.id === "S1").ward.stars, 1);
  assert.match(await page.getByTestId("combat-log").innerText(), /retaliated/);
  await page.waitForTimeout(950);
  const audio = await page.evaluate(() => new Promise(resolve => {
    window.mixRecorder.ondataavailable = async event => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(",")[1]);
      reader.readAsDataURL(event.data);
    };
    window.mixRecorder.stop();
  }));
  await context.close();
  const raw = await video.path();
  const mix = join(dir, "mix.webm");
  await writeFile(mix, Buffer.from(audio, "base64"));
  const pixels = ffmpeg("-i", raw, "-vf", "fps=25,crop=16:16:0:0,scale=1:1", "-pix_fmt", "rgb24", "-f", "rawvideo", "-");
  const magenta = i => pixels[i] > 200 && pixels[i + 1] < 50 && pixels[i + 2] > 200;
  let start = 0;
  for (let i = 3; i < pixels.length; i += 3) {
    if (magenta(i - 3) && !magenta(i)) start = i / 3 / 25;
  }
  assert.ok(start > 0, "Missing video sync leader");
  const path = join(output, "solo-turn.webm");
  ffmpeg("-y", "-ss", String(start), "-i", raw, "-i", mix, "-map", "0:v", "-map", "1:a",
    "-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "5", "-b:v", "4M",
    "-c:a", "copy", "-shortest", path);
  const data = ffmpeg("-i", path, "-vn", "-ac", "1", "-ar", "48000", "-f", "f32le", "-");
  const samples = new Float32Array(data.buffer, data.byteOffset, data.length / 4);
  let peak = 0, energy = 0;
  for (const sample of samples) {
    peak = Math.max(peak, Math.abs(sample));
    energy += sample * sample;
  }
  assert.ok(samples.length > 4 * 48000 && peak > .001, "Missing or silent playback mix");
  const db = n => Number((20 * Math.log10(n)).toFixed(1));
  return { path, seed: 2, round: 2, towerCP: [20, 12], peakDbFS: db(peak), rmsDbFS: db(Math.sqrt(energy / samples.length)) };
}

await mkdir(output, { recursive: true });
const dir = await mkdtemp(join(tmpdir(), "rwe-turn-"));
const server = await preview({ preview: { host: "127.0.0.1", port: 0, open: false } });
let browser;
try {
  browser = await chromium.launch();
  const origin = server.resolvedUrls.local[0];
  const results = [];
  for (const size of [desktop, mobile]) {
    const result = await probe(browser, origin, size);
    results.push(result);
    const { intervalsMs, ...summary } = result;
    console.log(summary);
  }
  const playback = await recordTurn(browser, origin, dir);
  console.log(playback);
  assert.deepEqual(errors, []);
  await writeFile(join(output, "svg-timing.json"), JSON.stringify({ chromium: browser.version(), results, playback }, null, 2) + "\n");
} finally {
  await browser?.close();
  await server.close();
  if (dirname(resolve(dir)) === resolve(tmpdir()) && /^rwe-turn-\w{6}$/.test(basename(dir))) {
    await rm(dir, { recursive: true, force: true });
  }
}
