import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import scenario from "../../fixtures/red-gorge.v1.json";
import { App } from "../../src/ui/App";

test("the scenario shell renders the fixture name as its main heading", () => {
  const markup = renderToStaticMarkup(<App />);
  expect(markup).toMatch(/<h1[^>]*>The Red Gorge Redoubt<\/h1>/);
  expect(markup).toContain(scenario.name);
});
