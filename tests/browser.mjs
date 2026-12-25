// Opens a real browser for the checks that need one.

import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

// Playwright is deliberately not in package.json: the web host would have to
// install it for nothing. GitHub installs it itself (.github/workflows).
let playwright;
try {
  playwright = require("playwright");
} catch {
  throw new Error(
    "These checks need a browser. Install it once with: " +
      "npm install --no-save playwright && npx playwright install chromium",
  );
}

// Opens an address and waits until the page reacts to clicks and typing: it
// is visible a moment earlier.
export async function visit(page, address) {
  await page.goto(address);
  await page.waitForFunction(() =>
    [...document.querySelectorAll("a, button, input")].some((element) =>
      Object.keys(element).some((key) => key.startsWith("__reactProps")),
    ),
  );
}

export async function openBrowser(portal) {
  const browser = await playwright.chromium.launch();
  let errors = [];
  return {
    close: () => browser.close(),

    // Fails if a page reported an error in its console since last time.
    assertNoErrors() {
      const found = errors;
      errors = [];
      assert.deepEqual(found, [], "errors in the browser console");
    },

    // A page for one person, signed in unless they are a visitor. Any
    // "Are you sure?" is answered with yes.
    async pageFor(
      cookie,
      { width = 1280, height = 900, phone = false, onMessage, ...more } = {},
    ) {
      const context = await browser.newContext({
        baseURL: portal.url,
        viewport: { width, height },
        ...(phone ? { isMobile: true, hasTouch: true } : {}),
        ...more,
      });
      if (cookie) {
        const [name, value] = cookie.split(/=(.*)/s);
        await context.addCookies([{ name, value, url: portal.url }]);
      }
      const page = await context.newPage();
      page.setDefaultTimeout(20_000);
      const note = (text) =>
        errors.push(`${new URL(page.url()).pathname}: ${text.slice(0, 300)}`);
      page.on("pageerror", (e) => note(e.message));
      page.on("console", (m) => {
        // Refused requests (wrong password, locked chapter) are normal, and
        // ERR_FAILED is a test cutting the line on purpose.
        if (
          m.type() === "error" &&
          !/status of 4\d\d|ERR_FAILED/.test(m.text())
        )
          note(m.text());
      });
      page.on("dialog", (d) => {
        onMessage?.(d.message());
        d.accept();
      });
      return page;
    },
  };
}
