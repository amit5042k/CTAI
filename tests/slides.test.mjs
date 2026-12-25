// All slides of all chapters on a classroom-size screen: does everything fit,
// and does it still fit after a class has pressed every button many times?

import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openBrowser, visit } from "./browser.mjs";
import { chapters } from "./curriculum.mjs";
import { createSchool, startPortal } from "./helpers.mjs";

const portal = await startPortal();
const browser = await openBrowser(portal);
after(async () => {
  await browser.close();
  await portal.stop();
});
const { cookies } = await createSchool(portal);
const PRESSES = 40; // enough to reach every limit

// Runs in the browser. Positions are in slide units (1600 × 900).
function findProblems() {
  const slide = document.querySelector(".deck-fade");
  const frame = slide.getBoundingClientRect();
  const unit = frame.width / 1600;
  const box = (element) => {
    const r = element.getBoundingClientRect();
    return {
      left: (r.left - frame.left) / unit,
      right: (r.right - frame.left) / unit,
      top: (r.top - frame.top) / unit,
      bottom: (r.bottom - frame.top) / unit,
      empty: !r.width && !r.height,
    };
  };
  const overlap = (a, b) =>
    a.top < b.bottom - 4 &&
    a.bottom > b.top + 6 &&
    a.left < b.right &&
    a.right > b.left;
  const name = (e) =>
    `<${e.tagName.toLowerCase()}> ${(e.textContent || "").trim().slice(0, 30)}`;
  const found = new Set();

  const text = slide.innerText;
  const odd = text.match(
    /.{0,20}(NaN|undefined|Infinity|\[object|\d\.\d{4}).{0,20}/,
  );
  if (odd) found.add(`strange text: ${odd[0]}`);

  const title = slide.querySelector("h2");
  const footers = [...slide.children]
    .filter((e) => /^(Class \d ·|\d+ \/ \d+$)/.test(e.innerText || ""))
    .map(box);
  const picture = slide.querySelector("svg");
  const caption = picture?.parentElement?.nextElementSibling;
  for (const e of slide.querySelectorAll("*")) {
    if (["CANVAS", "SVG"].includes(e.tagName.toUpperCase())) continue;
    const b = box(e);
    if (b.empty) continue;
    if (b.left < -3 || b.right > 1603 || b.top < -3 || b.bottom > 903)
      found.add(`off the slide: ${name(e)}`);
    const drawn = e.namespaceURI?.endsWith("svg") && e.tagName !== "g";
    if (drawn && title && overlap(b, box(title)))
      found.add(`over the title: ${name(e)}`);
    if (drawn && caption && overlap(b, box(caption)))
      found.add(`over the caption: ${name(e)}`);
    if (e.tagName === "BUTTON" && footers.some((f) => overlap(b, f)))
      found.add(`over the footer: ${name(e)}`);
    const hidden = getComputedStyle(e).overflow !== "visible";
    if (hidden && e !== slide && e.scrollWidth > e.clientWidth + 3)
      found.add(`cut off: ${name(e)}`);
  }
  if (picture) {
    const p = box(picture);
    for (const t of picture.querySelectorAll("text")) {
      const b = box(t);
      if (
        b.left < p.left - 3 ||
        b.right > p.right + 3 ||
        b.top < p.top - 4 ||
        b.bottom > p.bottom + 4
      )
        found.add(`text outside its picture: ${name(t)}`);
      // A label drawn in a box must not be wider than the box. (Names on the
      // maps have a white edge and may.)
      if (t.hasAttribute("paint-order")) continue;
      const middle = [(b.left + b.right) / 2, (b.top + b.bottom) / 2];
      const around = [...picture.querySelectorAll("rect")]
        .map(box)
        .filter(
          (r) =>
            r.left < middle[0] &&
            r.right > middle[0] &&
            r.top < middle[1] &&
            r.bottom > middle[1],
        )
        .sort((x, y) => x.right - x.left - (y.right - y.left))[0];
      if (around && b.right - b.left > around.right - around.left + 2)
        found.add(`wider than its box: ${name(t)}`);
    }
  }
  return [...found].slice(0, 5);
}

// Opens every chapter's slides, a few at a time, and gathers the problems.
async function forEveryDeck(inspect) {
  const problems = [];
  const waiting = [...chapters];
  const worker = async () => {
    const page = await browser.pageFor(cookies.roy, {
      width: 1920,
      height: 1080,
      deviceScaleFactor: 0.5,
    });
    for (let c = waiting.shift(); c; c = waiting.shift()) {
      const report = (where, what) =>
        problems.push(`${c.id} ${where}: ${what}`);
      try {
        await visit(page, `/curriculum/${c.classLevel}/${c.id}/present`);
        await page.locator(".deck-fade").waitFor();
        // Judge the finished picture, not one half-way through moving.
        await page.addStyleTag({
          content: "*{transition:none!important;animation:none!important}",
        });
        await inspect(page, report);
      } catch (e) {
        report("could not be shown", e.message.split("\n")[0]);
      }
    }
    await page.context().close();
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return problems.sort();
}

test("all slides fit the screen, with examples and answers revealed", async () => {
  let slides = 0;
  const problems = await forEveryDeck(async (page, report) => {
    const counter = await page
      .locator("span", { hasText: /^\d+ \/ \d+$/ })
      .first()
      .textContent();
    const total = Number(counter.split("/")[1]);
    for (let n = 1; n <= total; n++, slides++) {
      const reveal = page.locator(
        '.deck-fade button:text-matches("^(Show solution|Reveal answer)$")',
      );
      if (await reveal.count()) await reveal.click();
      for (const what of await page.evaluate(findProblems))
        report(`slide ${n}`, what);
      if (n < total) await page.keyboard.press("ArrowRight");
      await page
        .locator("span", { hasText: `${Math.min(n + 1, total)} / ${total}` })
        .first()
        .waitFor();
    }
  });
  assert.deepEqual(problems, []);
  assert.ok(slides >= 800, `only ${slides} slides seen`);
  browser.assertNoErrors();
});

test("every button on the interactive slides can be pressed again and again", async () => {
  let presses = 0;
  const problems = await forEveryDeck(async (page, report) => {
    for (let n = 1; n < 4; n++) await page.keyboard.press("ArrowRight");
    await page.getByText("Explore together").first().waitFor();
    const inspect = async (when) => {
      for (const problem of await page.evaluate(findProblems))
        report(when, problem);
    };
    // Presses one button several times; says which, or nothing if there is
    // no such button (any more).
    const press = async (index, times) => {
      const [label, done] = await page.evaluate(
        async ([i, n]) => {
          const find = () =>
            document.querySelectorAll(".deck-fade [data-noswipe] button")[i];
          const text = find()?.textContent.slice(0, 24);
          let count = 0;
          while (count < n && find() && !find().disabled) {
            find().click();
            count++;
            await null; // let the slide redraw, as it does between two taps
          }
          return [text, count];
        },
        [index, times],
      );
      presses += done;
      return label && `after "${label}"`;
    };

    // Each button to its limit…
    for (let i = 0; ; i++) {
      const label = await press(i, 1);
      if (!label) break;
      await inspect(label);
      await press(i, 6);
      await inspect(label);
      await press(i, PRESSES);
      await inspect(`${label} many times`);
    }
    // …then all of them mixed, as a class would. The order looks random but
    // is the same on every run.
    const buttons = await page
      .locator(".deck-fade [data-noswipe] button")
      .count();
    for (let turn = 0, next = 7; buttons && turn < 24; turn++) {
      next = (next * 73 + 41) % 1009;
      await press(next % buttons, 1 + (next % 13));
      if (turn % 2) await inspect("after mixed presses");
    }
    // cells, bars, bulbs and shapes that can be tapped
    presses += await page.evaluate(() => {
      const shapes = [...document.querySelectorAll(".deck-fade svg *")]
        .filter((e) => getComputedStyle(e).cursor === "pointer")
        .slice(0, 40);
      for (const s of shapes)
        s.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      return shapes.length;
    });
    await inspect("after tapping the picture");
  });
  assert.deepEqual([...new Set(problems)], []);
  assert.ok(presses > 5000, `only ${presses} presses`);
  browser.assertNoErrors();
});
