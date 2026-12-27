import { readFile, writeFile } from "node:fs/promises";

// Package the already-built Vite app, including all CSS and SVG image references.
const read = path => readFile("dist" + path, "utf8");
const template = await read("/index.html");
const script = template.match(/<script type="module"[^>]*src="(\/assets\/[^"]+\.js)"[^>]*><\/script>/);
const style = template.match(/<link rel="stylesheet"[^>]*href="(\/assets\/[^"]+\.css)"[^>]*>/);
if (!script || !style) throw new Error("Build the Vite app before creating the portable edition.");

const code = (await read(script[1])).replaceAll("</script", "<\\/script");
const css = await read(style[1]);
let html = template
  .replace(script[0], () => "<script type=\"module\">" + code + "</script>")
  .replace(style[0], () => "<style>" + css + "</style>");

const images = new Set(html.match(/\/assets\/[\w-]+\.webp/g));
for (const image of images) {
  const data = await readFile("dist" + image, "base64");
  html = html.replaceAll(image, "data:image/webp;base64," + data);
}
if (!images.size || html.includes("/assets/")) throw new Error("Unexpected external resources in the game.");
const redGorgeLandscape = await readFile("src/ui/art/red-gorge.webp", "base64");
const twinFordsLandscape = await readFile("src/ui/art/twin-fords.webp", "base64");
const campaignRoadLandscape = await readFile("src/ui/art/campaign-road.webp", "base64");
const stoneGateLandscape = await readFile("src/ui/art/stone-gate.webp", "base64");
const ashenCausewayLandscape = await readFile("src/ui/art/ashen-causeway.webp", "base64");
if (html.split(redGorgeLandscape).length !== 2) throw new Error("Expected exactly one embedded Red Gorge landscape.");
if (html.split(twinFordsLandscape).length !== 2) throw new Error("Expected exactly one embedded Twin Fords landscape.");
if (html.split(campaignRoadLandscape).length !== 2) throw new Error("Expected exactly one embedded Campaign Road landscape.");
if (html.split(stoneGateLandscape).length !== 2) throw new Error("Expected exactly one embedded Stone Gate landscape.");
if (html.split(ashenCausewayLandscape).length !== 2) throw new Error("Expected exactly one embedded Ashen Causeway landscape.");
await writeFile("dist/Red-Gorge.html", html);
console.log(`${Buffer.byteLength(html)} bytes, 5 unique landscapes, 0 external asset paths.`);
console.log("Packed " + images.size + " images and the game into dist/Red-Gorge.html.");
