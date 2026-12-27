import type { Page } from "@playwright/test";
import { neighbors } from "../../src/engine/hex";
import { exportSave, importSave } from "../../src/engine/replay";
import { redGorgeResonance } from "../../src/engine/resonance";
import { redGorge, twinFords } from "../../src/engine/scenario";
import { openScene } from "../../src/ui/qaScenes";
import { expect, test } from "./browser";

const inspect = (page: Page) => page.evaluate(() => window.__RWE_INSPECT__!);
const unit = (page: Page, id: string) => page.locator(`[data-unit="${id}"]`);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true });

async function pause(page: Page) {
  const now = new Date("2026-12-19T01:00:00Z");
  await page.clock.install({ time: now });
  await page.clock.pauseAt(new Date(now.getTime() + 5000));
}

// Chromium can round shadow pixels differently when recompositing the board.
// Compare decoded channels so PNG encoding and tiny variations don't mask a stuck overlay.
async function boardDifference(page: Page, before: Buffer, after: Buffer) {
  return page.evaluate(async images => {
    const [a, b] = await Promise.all(images.map(async encoded => {
      const image = new Image();
      image.src = "data:image/png;base64," + encoded;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(image, 0, 0);
      return ctx.getImageData(0, 0, image.width, image.height).data;
    }));
    if (a.length !== b.length) return 1;
    let changed = 0;
    for (let i = 0; i < a.length; i += 4) {
      if (Math.abs(a[i] - b[i]) > 8 || Math.abs(a[i + 1] - b[i + 1]) > 8 ||
          Math.abs(a[i + 2] - b[i + 2]) > 8) changed++;
    }
    return changed / (a.length / 4);
  }, [before.toString("base64"), after.toString("base64")]);
}

test("the inspector returns immutable snapshots, tracks rejection and clears on success", async ({ page }) => {
  await page.goto("/?scene=res-ward-burn-zero");
  const initial = await inspect(page);
  expect(await page.evaluate(() => {
    const value = window.__RWE_INSPECT__!;
    const guard = value.units.find(u => u.id === "G1")!;
    return [
      Reflect.set(window, "__RWE_INSPECT__", null), Reflect.set(value, "seed", 0),
      Reflect.set(value.tower, "remainingPoints", 0), Reflect.set(value.quartz!, "defender", 0),
      Reflect.set(value.units, "length", 0), Reflect.set(guard, "strength", 0),
      Reflect.set(guard.ward!, "stars", 2), Object.values(value).some(entry => typeof entry === "function"),
    ];
  })).toEqual(Array(8).fill(false));
  expect(await inspect(page)).toEqual(initial);
  await page.getByLabel("Import match file").setInputFiles({
    name: "rejected.json", mimeType: "application/json", buffer: Buffer.from("{}"),
  });
  await expect(page.getByRole("status")).toHaveText("Save is for a different scenario");
  expect(await inspect(page)).toEqual({ ...initial, lastCommandError: "Save is for a different scenario" });
  await page.getByTestId("end-turn-btn").click();
  expect((await inspect(page)).lastCommandError).toBeNull();
  await page.goto("/?scene=unknown&scenario=twin-fords&seed=17");
  expect(await inspect(page)).toMatchObject({
    scenarioId: twinFords.scenarioId, variantId: null, quartz: null, seed: 17, commandCount: 0,
  });
});

for (const [scene, seed, commands, actor, target] of [
  ["res-tower-clock", 26, 10, "WB", "S1"],
  ["res-wb-dilemma", 1337, 5, "WB", "B1"],
  ["res-ward-burn-zero", 9, 3, "G1", "B1"],
  ["bridge-clash", 1337, 1, "S1", "G1"],
] as const) {
  test(`${scene} reconstructs a legal save and previews the decision without spending it`, async ({ page }) => {
    await pause(page);
    await page.goto(`/?scene=${scene}&seed=71&mode=solo_attacker`);
    const scenario = scene === "bridge-clash" ? redGorge : redGorgeResonance;
    const decision = await inspect(page);
    expect(decision).toMatchObject({
      schemaVersion: "1.0.0", scenarioId: scenario.scenarioId, variantId: scenario.resonance?.variantId ?? null,
      mode: "local_two_player", seed, rngState: seed, commandCount: commands, playback: null, lastCommandError: null,
    });
    await expect(page.getByLabel("Match seed")).toHaveValue(String(seed));
    await expect(unit(page, actor)).toHaveAttribute("data-selected", "true");
    await expect(page.getByTestId("attack-telegraph")).toHaveAttribute("data-target", target);
    await button(page, "Save").click();
    const json = await page.evaluate(() => localStorage.getItem(localStorage.key(0)!)!);
    const replay = importSave(scenario, json);
    if (!replay.ok) throw Error(replay.error);
    const { units, tower, quartz, round, activeSide } = replay.state;
    expect(decision).toMatchObject({ units, tower, quartz: quartz ?? null, round, activeSide });
    await page.reload();
    expect(await inspect(page)).toEqual(decision);
    if (scene === "res-wb-dilemma") {
      await expect(button(page, /^Cast Fracture Note/)).toBeEnabled();
      await expect(button(page, /Wait \(Tune\)/)).toBeEnabled();
      await page.locator('[data-hex="B2"]').click();
      await expect(button(page, "Move + Wait")).toBeEnabled();
      expect(await inspect(page)).toEqual(decision);
      return;
    }
    await button(page, scene === "res-tower-clock" ? /^Cast Fracture Note/ : /^Attack /).click();
    const committed = await inspect(page);
    expect(committed.commandCount).toBe(commands + 1);
    expect(committed.rngState).not.toBe(seed);
    if (scene === "res-ward-burn-zero") {
      await page.clock.runFor(665);
      expect((await inspect(page)).playback).toMatchObject({ type: "strike", retaliation: true, wardBurned: true });
      await expect(page.getByTestId("board-strike")).toHaveAttribute("data-loss", "0");
    } else if (scene === "res-tower-clock") {
      expect(committed.tower.remainingPoints).toBe(12);
      expect(committed.units.find(u => u.id === "S1")).toMatchObject({ strength: 4, readiness: "scattered", ward: null });
    } else {
      expect(committed.playback).toMatchObject({ type: "move", unitId: "S1" });
    }
    await button(page, "Skip animation").click();
    expect(await inspect(page)).toEqual({ ...committed, playback: null });
  });
}

test("the Tower pulse, counter and inspected frame follow the capture in the Solo log", async ({ page }) => {
  await pause(page);
  await page.goto("/?seed=2");
  // Resume the same legal round-two opening used by the video audit.
  const commands = openScene("res-tower-clock")!.match.commands;
  const capture = commands.findIndex(c => c.type === "unit_action" && c.action === "capture");
  expect(capture).toBeGreaterThan(0);
  const json = exportSave(redGorgeResonance, 2, "solo_defender", commands.slice(0, capture));
  await page.getByLabel("Import match file").setInputFiles({
    name: "round-two.json", mimeType: "application/json", buffer: Buffer.from(json),
  });
  await button(page, "Run Attacker turn").click();
  const committed = await inspect(page);
  expect(committed.tower.remainingPoints).toBe(12);
  const log = page.getByTestId("combat-log");
  const changes: number[] = [];
  for (let index = 0; index < 20; index++) {
    const { playback, ...state } = await inspect(page);
    expect({ ...state, playback: null }).toEqual({ ...committed, playback: null });
    if (!playback) break;
    const captured = (await log.innerText()).includes("reduced the Signal Tower");
    const points = captured ? 12 : 20;
    if (points !== changes.at(-1)) changes.push(points);
    expect(playback.towerPoints).toBe(points);
    await expect(log.getByRole("listitem")).toHaveCount(playback.eventsShown);
    await expect(page.getByTestId("tower-cp")).toContainText(`${points} / 20`);
    await expect(page.locator(".tower-card")).toHaveAttribute("data-contested", String(captured));
    await expect(page.locator('[data-hex="D2"][data-contested="true"]')).toHaveCount(captured ? 1 : 0);
    await page.clock.runFor(playback.durationMs);
  }
  expect(changes).toEqual([20, 12]);
  expect(await inspect(page)).toEqual({ ...committed, playback: null });
});

test("Twin Fords shows the Defender's actual round until playback ends or is skipped", async ({ page }) => {
  await pause(page);
  await page.goto("/?mode=solo_attacker&seed=1337");
  await unit(page, "N1").click();
  await page.locator('[data-hex="F3"]').click();
  await button(page, "Move & wait").click();
  await button(page, "Skip animation").click();
  await page.getByTestId("end-turn-btn").click();
  const committed = await inspect(page);
  expect(committed).toMatchObject({ round: 2, activeSide: "attacker", playback: { round: 1, side: "defender" } });
  const status = page.getByTestId("round-indicator");
  await expect(status).toContainText("Round 1 / 8");
  await expect(status).toContainText("Defenders");
  await page.keyboard.press("Escape");
  await expect(status).toContainText("Round 2 / 8");
  await expect(status).toContainText("Attackers");
  expect(await inspect(page)).toEqual({ ...committed, playback: null });
});

test("two Wards expire one cue at a time before the next side becomes ready", async ({ page }) => {
  await pause(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?seed=1337");
  await page.getByRole("checkbox", { name: "Resonance Magic" }).check();
  await button(page, "Start match").click();
  for (const id of ["S1", "S2"]) {
    await unit(page, id).click();
    await page.getByLabel("Shelter target").selectOption(id);
    await button(page, /^Cast Shelter Chord/).click();
    await button(page, "Skip animation").click();
  }
  await page.getByTestId("end-turn-btn").click();
  await page.getByTestId("end-turn-btn").click();
  const committed = await inspect(page);
  expect(committed.units.find(unit => unit.id === "S2")).toMatchObject({ acted: false, ward: null });
  expect(await page.evaluate(() => {
    const frame = window.__RWE_INSPECT__!.playback!;
    return [frame, frame.quartz, frame.units, frame.units.find(u => u.id === "S2")?.ward].every(Object.isFrozen);
  })).toBe(true);
  for (const [id, remaining] of [["S1", 1], ["S2", 0]] as const) {
    const frame = (await inspect(page)).playback!;
    expect(frame).toMatchObject({ cue: "Ward expired", round: 1, unitId: id });
    expect(frame.units.filter(unit => unit.ward)).toHaveLength(remaining);
    await expect(page.getByTestId("ward-badge")).toHaveCount(remaining);
    await expect(unit(page, id)).toHaveAttribute("data-ward-stars", "0");
    await expect(unit(page, "S2")).toHaveAttribute("data-acted", "true");
    await expect(page.getByTestId("round-indicator")).toContainText("Round 1 / 5");
    await page.clock.runFor(frame.durationMs);
  }
  await expect(unit(page, "S2")).toHaveAttribute("data-acted", "false");
  await expect(page.getByTestId("round-indicator")).toContainText("Round 2 / 5");
  expect(await inspect(page)).toEqual({ ...committed, playback: null });
});

test.describe("touch playback", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: "reduce" });

  test("the Tower hit and Ward cue stay visible after tapping a scrolled forecast", async ({ page }, info) => {
    await pause(page);
    await page.goto("/?scene=res-tower-clock");
    const cast = button(page, /^Cast Fracture Note/);
    await cast.evaluate(el => el.scrollIntoView({ block: "center" }));
    const tower = page.locator('[data-hex="D2"]');
    await expect(tower).not.toBeInViewport();
    await cast.tap();
    // Fractional SVG bounds can yield an intersection ratio just below 1.
    // Check each edge directly so even a partially clipped cue fails.
    for (const element of [tower, page.getByTestId("board-strike"), page.getByTestId("ward-burn")]) {
      await expect(element).toBeVisible();
      const { x, y, width, height } = (await element.boundingBox())!;
      expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
      expect(x + width).toBeLessThanOrEqual(page.viewportSize()!.width);
      expect(y + height).toBeLessThanOrEqual(page.viewportSize()!.height);
    }
    await expect(unit(page, "S1")).toHaveAttribute("data-readiness", "scattered");
    await page.screenshot({ path: info.outputPath("phone-tower-impact.png") });
  });
});

for (const scenario of [redGorge, twinFords]) {
  test(`${scenario.name} varies crops by cell and places banks only at land-water edges`, async ({ page }) => {
    const terrain = () => page.locator("[data-surface]").evaluateAll(elements => elements.map(el => ({
      view: el.querySelector("svg")!.getAttribute("viewBox")!,
      mirror: el.querySelector("svg")!.getAttribute("transform") === "scale(-1 1)",
      banks: Array.from(el.querySelectorAll("[data-bank-toward]"), bank => bank.getAttribute("data-bank-toward")),
    })));
    await page.goto(`/?scenario=${scenario.scenarioId}&seed=12`);
    const tiles = await terrain();
    expect(tiles).toHaveLength(scenario.cells.length);
    // Measure the rendered SVG, so a broken rotation or translation can't
    // pass simply by pointing the data attribute at the correct river hex.
    const offsets = await page.locator("[data-bank-toward]").evaluateAll(banks => {
      const center = (el: Element) => new DOMPoint().matrixTransform((el as SVGGraphicsElement).getCTM()!);
      return banks.map(bank => {
        const land = center(bank.closest("[data-surface]")!);
        const water = center(document.querySelector(`[data-hex="${bank.getAttribute("data-bank-toward")}"]`)!);
        const edge = center(bank);
        return Math.hypot(edge.x - (land.x + water.x) / 2, edge.y - (land.y + water.y) / 2);
      });
    });
    expect(offsets.length).toBeGreaterThan(0);
    expect(Math.max(...offsets)).toBeLessThan(.01);
    for (const [index, cell] of scenario.cells.entries()) {
      const expected = ["river", "bridge"].includes(cell.terrain) ? [] :
        neighbors(scenario, cell).filter(adjacent => adjacent.terrain === "river").map(adjacent => adjacent.id);
      expect(tiles[index].banks).toEqual(expected);
    }
    for (const kind of ["woods", "ridge"]) {
      const samples = tiles.filter((_, i) => scenario.cells[i].terrain === kind);
      expect(new Set(samples.map(t => t.view)).size).toBe(samples.length);
      expect(new Set(samples.map(t => t.mirror)).size).toBe(2);
      for (const { view } of samples) {
        const [x, y, width, height] = view.split(" ").map(Number);
        expect(Math.floor(x / 512)).toBe(kind === "woods" ? 1 : 2);
        expect(Math.min(x % 512, y, 512 - (x % 512 + width), 512 - (y + height))).toBeGreaterThanOrEqual(5);
      }
    }
    await page.goto(`/?scenario=${scenario.scenarioId}&seed=987`);
    expect(await terrain()).toEqual(tiles);
  });
}

test("fixed frames show Resonance, reversible hover and matching reduced-motion impacts", async ({ page }, info) => {
  await pause(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  async function frame(name: string) {
    // page.clock freezes the order timers. Seek CSS and WAAPI separately.
    await page.evaluate(async () => {
      await document.fonts.ready;
      for (const animation of document.getAnimations()) {
        animation.pause();
        animation.currentTime = 140;
      }
    });
    return page.screenshot({ path: info.outputPath(`${name}.png`) });
  }
  await page.goto("/?seed=1337");
  await unit(page, "SC").click();
  await page.mouse.move(1, 1);
  const off = await frame("01-base");
  await page.getByRole("checkbox", { name: "Resonance Magic" }).check();
  await button(page, "Start match").click();
  await unit(page, "SC").click();
  await page.mouse.move(1, 1);
  await expect(page.locator(".readiness-mark")).not.toHaveCount(0);
  expect((await frame("02-resonance")).equals(off)).toBe(false);
  const initial = await inspect(page);
  const board = page.getByTestId("tactical-board");
  const bounds = await board.boundingBox();
  const before = await board.screenshot();
  await unit(page, "G1").hover();
  const arc = page.getByTestId("attack-telegraph");
  await expect(arc).toHaveAttribute("data-target", "G1");
  const hover = await frame("03-hover-in");
  expect(await boardDifference(page, before, await board.screenshot())).toBeGreaterThan(.0005);
  expect(await board.boundingBox()).toEqual(bounds);
  await page.mouse.move(1, 1);
  await expect(arc).toHaveCount(0);
  expect((await frame("04-hover-out")).equals(hover)).toBe(false);
  expect(await board.boundingBox()).toEqual(bounds);
  expect(await boardDifference(page, before, await board.screenshot())).toBeLessThan(.00005);
  expect(await inspect(page)).toEqual(initial);

  async function impact(reduce: boolean) {
    await page.emulateMedia({ reducedMotion: reduce ? "reduce" : "no-preference" });
    await page.goto("/?scene=bridge-clash");
    await button(page, /^Attack /).click();
    if (!reduce) await page.clock.runFor(370);
    await expect(page.getByTestId("board-strike")).toHaveAttribute("data-source", "S1");
    await frame(reduce ? "06-reduced" : "05-motion");
    const stage = page.getByTestId("board-stage");
    const animations = await stage.evaluate(el => {
      const active = el.getAnimations();
      for (const animation of active) animation.id = "original-impact";
      return active.length;
    });
    expect(animations).toBe(reduce ? 0 : 1);
    await page.getByLabel("Match seed").fill("55");
    expect(await stage.evaluate(el => el.getAnimations().map(animation => animation.id)))
      .toEqual(reduce ? [] : ["original-impact"]);
    return inspect(page);
  }
  const normal = await impact(false);
  expect(await impact(true)).toEqual(normal);
});
