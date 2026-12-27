[![Regimental Warfare — Turn-based fantasy tactics](docs/images/banner.jpg)](https://regimental-warfare-engine.alvintoms2136.workers.dev/)

<p align="center">
  <strong><a href="https://regimental-warfare-engine.alvintoms2136.workers.dev/">Play in your browser</a></strong>
  &nbsp; · &nbsp;
  <a href="https://regimental-warfare-engine.alvintoms2136.workers.dev/?mode=solo_defender&amp;seed=1337">Jump into Red Gorge</a>
  &nbsp; · &nbsp;
  <a href="#run-locally">Run locally</a>
  &nbsp; · &nbsp;
  <a href="#under-the-hood">Explore the engine</a>
  &nbsp; · &nbsp;
  <a href="#licensing">Licensing</a>
</p>

Your Town Guard is down to half strength. Boar Riders have reached the river. Your Wand Battery has one shot this turn. Do you protect the guard or aim for the enemy commander?

**Regimental Warfare** is a turn-based tactics game on a hex grid. Play solo, pass the device to a friend, or lead the same companies through a four-chapter campaign. The browser preview is playable while balance and story testing continue.

[![Red Gorge on the first defender turn. The Wand Battery at B3 targets the Boar Riders at D5, with the damage forecast on the right.](docs/images/red-gorge.jpg)](https://regimental-warfare-engine.alvintoms2136.workers.dev/?mode=solo_defender&seed=1337)

## Your first turn

1. [Start Red Gorge with seed 1337](https://regimental-warfare-engine.alvintoms2136.workers.dev/?mode=solo_defender&seed=1337). Let the attackers move first. You command the three blue regiments.
2. Select the **Wand Battery** at **B3**, then the **Boar Riders** at **D5**. Compare the forecast with a shot at the **Field Commander** at **E6**. Checking the odds leaves the next roll untouched.
3. Choose your target and confirm the attack. Give your guards orders, then choose **End turn**. Hold the Signal Tower at **D2** through round five or defeat the Field Commander to win.

Press <kbd>T</kbd> to see enemy threats, <kbd>C</kbd> for the Tactical Codex, or <kbd>?</kbd> for keyboard controls.

## Beyond the gorge

| Battlefield | Your orders | Round limit |
| --- | --- | ---: |
| Red Gorge | Defend the Signal Tower with two guards and a battery. | 5 |
| Twin Fords | Choose a crossing and get infantry into the East Fort. | 8 |
| The Stone Gate | Push through the pass or flank through Timber Hollow to take the Gate Keep. | 7 |
| The Ashen Causeway | Split your column across three spans or concentrate on one approach to the Watch Citadel. | 8 |

All four maps are available from the start. Turn on **Veteran AI** for a tougher opponent or try **Resonance Magic** on supported maps.

- **Campaign** · Decide which survivors escort the convoy. The fate of the wagons and the outcome at the fort can differ. Export your save before starting a new campaign.
- **Daily Challenge** · Share the challenge code with a friend to play the same opening. **Puzzles** offer four short tactical drills with hints.
- **Replay Theater** · Step through orders with <kbd>←</kbd> and <kbd>→</kbd> and compare predicted losses with what actually happened.

## Run locally

From the repository root with **Node.js 24** and npm, run

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. Append `?mode=solo_defender&seed=1337` for the position above, or `?mode=local_two_player&seed=1337` for a shared game.

**Play offline** with `npm run build:offline`. Open `dist/Red-Gorge.html` directly in a browser. The single file includes the game, art and sound. Copy it out of `dist/` before rebuilding. Use JSON export and import to move a save between browsers.

## Under the hood

The [TypeScript engine](src/engine/) resolves movement, combat and victory independently of the [React and SVG interface](src/ui/). The [Red Gorge fixture](fixtures/red-gorge.v1.json) defines the terrain, roster and combat parameters. [Combat forecasts](src/engine/combat.ts) calculate the odds without rolling dice. [Replays](src/engine/replay.ts) reconstruct a battle from its seed and orders.

To run type checking, unit tests, the production build and Chromium browser tests, use

```sh
npm exec -- playwright install chromium
npm run check
```

<details>
<summary>Offline campaign checks and extended AI evaluation</summary>

```sh
npm run build:offline
node scripts/verify-campaign-offline.mjs
node scripts/verify-chapter3-offline.mjs
node scripts/verify-veteran-ai.mjs --spread
```

The extended evaluation plays 34,800 matches across six rulesets. See [AI implementation](src/ai/) and [engine tests](tests/engine/).

</details>

## Share a playtest

[Report a bug or share feedback](https://github.com/alvintoms2136/regimental-warfare/issues/new). Include the battlefield, mode, seed and round so another player can reproduce the situation. See the [contribution guide](CONTRIBUTING.md) before proposing changes.

## Licensing

Regimental Warfare is **source-available**. You can study the code and build the game locally for personal, noncommercial play, including offline and local two-player matches.

- **Software** — The [PolyForm Strict License 1.0.0](LICENSE) covers the project's original software, including the engine, interface code, scripts and tests. It permits noncommercial use and the other uses it lists. It grants no permission to modify or redistribute the software or create derivative works.
- **Game content** — The [asset license](ASSETS-LICENSE.md) covers the artwork, characters, maps, story, music, sound effects and branding separately. You can use these assets as part of the game. All other applicable rights are reserved.
- **Third-party materials** — Dependencies and other third-party works retain their own licenses.

For commercial licensing, asset reuse or collaboration, [request permission](CONTRIBUTING.md#request-permission).
