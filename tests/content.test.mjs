// Questions, examples, slides and teacher notes: is everything complete,
// consistent and correctly calculated?

import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { answerAlternates, chapters } from "./curriculum.mjs";
import { ROOT } from "./helpers.mjs";

// Collects problems from every chapter and fails with the full list, so one
// run shows everything there is to fix.
function check(name, inspect) {
  test(name, () => {
    const problems = [];
    for (const c of chapters)
      inspect(c, (where, what) => problems.push(`${c.id} ${where}: ${what}`));
    assert.deepEqual(problems, []);
  });
}

const blank = (text) => typeof text !== "string" || text.trim() === "";

test("there are 80 chapters, each with its own id", () => {
  assert.equal(chapters.length, 80);
  assert.equal(new Set(chapters.map((c) => c.id)).size, 80);
});

check(
  "every chapter has an introduction, outcomes, two examples, ten questions, teacher notes and slides",
  (c, report) => {
    if (blank(c.intro)) report("introduction", "missing");
    if (!c.outcomes?.length) report("outcomes", "missing");
    if (!c.activities?.length) report("activities", "missing");
    if (!(c.examples?.length >= 2)) report("examples", "fewer than 2");
    if (c.questions.length < 10) report("questions", "fewer than 10");
    if (!c.teacherNotes?.lessonPlan?.length) report("teacher notes", "missing");
    if (!c.slides) report("slides", "missing");
    for (const e of c.examples)
      if ([e.title, e.problem, e.solution].some(blank))
        report(e.id, "title, problem or solution is empty");
  },
);

check("every question can be answered and marked", (c, report) => {
  const ids = c.questions.map((q) => q.id);
  if (new Set(ids).size !== ids.length)
    report("questions", "an id is used twice");
  for (const q of c.questions) {
    if (blank(q.prompt)) report(q.id, "no question text");
    if (blank(q.explanation)) report(q.id, "no explanation");
    if (q.type === "mcq") {
      if (q.options?.length !== 4 || q.options.some(blank))
        report(q.id, "needs four options");
      else if (new Set(q.options.map((o) => o.trim())).size !== 4)
        report(q.id, "two options are the same");
      if (!q.options?.[q.answerIndex]) report(q.id, "no right option marked");
    } else if (q.type === "tf") {
      if (typeof q.answer !== "boolean")
        report(q.id, "answer must be true or false");
    } else if (q.type === "short") {
      if (blank(q.answer)) report(q.id, "no answer");
    } else report(q.id, `unknown kind of question "${q.type}"`);
  }
});

// "Both", "All of these" and the like mark a child wrong for picking an
// option that is right.
check("no option makes another right option wrong", (c, report) => {
  for (const q of c.questions)
    for (const option of q.options || [])
      if (
        /^(both( .+ and .+)?|either|(all|any) of (these|them|the above))$/i.test(
          option.trim(),
        )
      )
        report(q.id, `option "${option}"`);
});

check("a hint never gives the answer away", (c, report) => {
  for (const q of c.questions) {
    const hint = q.prompt.match(/\blike ([^)]+)\)/)?.[1];
    if (
      hint &&
      q.type === "short" &&
      hint.replace(/\s/g, "") === q.answer.replace(/\s/g, "")
    )
      report(q.id, q.prompt);
  }
});

check(
  "no question, example or class check is repeated within a chapter",
  (c, report) => {
    const plain = (text) =>
      text
        .toLowerCase()
        .replace(/^true or false:?/, "")
        .replace(/[^\p{L}\p{N}()=+×÷/−-]+/gu, " ")
        .trim();
    const seen = new Map();
    const add = (where, prompt, options = []) => {
      // Two questions may share their wording if the options differ
      // ("Which is the smallest?").
      const key = [plain(prompt), ...options.map(plain).sort()].join(" | ");
      if (seen.has(key)) report(where, `same as ${seen.get(key)}: ${prompt}`);
      else seen.set(key, where);
    };
    for (const e of c.examples) add(e.id, e.problem);
    for (const q of c.questions) add(q.id, q.prompt, q.options);
    c.slides.checks.forEach((k, i) =>
      add(`class check ${i + 1}`, k.q, k.options),
    );
  },
);

check("every chapter's slides are complete", (c, report) => {
  const registry = fs.readFileSync(
    `${ROOT}/components/present/visuals/index.js`,
    "utf8",
  );
  const known = new Set(
    [...registry.matchAll(/^ {2}(\w+): [NGML]\./gm)].map((m) => m[1]),
  );
  const s = c.slides;
  if (blank(s.bigIdea)) report("slides", "no big idea");
  if (blank(s.prompt)) report("slides", "no prompt for Explore together");
  if (!s.keyWords?.length) report("slides", "no key words");
  for (const picture of [s.visual, s.explore].filter(Boolean))
    if (!known.has(picture.type))
      report("slides", `unknown picture "${picture.type}"`);
  if (!s.visual) report("slides", "no picture");
  if (s.checks?.length !== 2) report("slides", "needs two class checks");
  s.checks?.forEach((k, i) => {
    if (blank(k.q)) report(`class check ${i + 1}`, "no question");
    if (new Set(k.options).size !== 4)
      report(`class check ${i + 1}`, "needs four different options");
    if (!k.options[k.answer])
      report(`class check ${i + 1}`, "no right option marked");
  });
});

test("extra accepted answers belong to a typed question and add something", () => {
  const problems = [];
  for (const [key, answers] of Object.entries(answerAlternates)) {
    const [unitId, questionId] = key.split(":");
    const q = chapters
      .find((c) => c.id === unitId)
      ?.questions.find((x) => x.id === questionId);
    if (q?.type !== "short") problems.push(`${key}: no such typed question`);
    else if (answers.includes(q.answer))
      problems.push(`${key}: repeats the answer itself`);
  }
  assert.deepEqual(problems, []);
});

// ---------- sums ----------

const RAISED = {
  "⁰": 0,
  "¹": 1,
  "²": 2,
  "³": 3,
  "⁴": 4,
  "⁵": 5,
  "⁶": 6,
  "⁷": 7,
  "⁸": 8,
  "⁹": 9,
};
const NUMBER = "\\d[\\d,]*(?:\\.\\d+)?[⁰¹²³⁴⁵⁶⁷⁸⁹]*";
const TERM = `\\(*−?${NUMBER}\\)*`;
const SIDE = `${TERM}(?: ?[+×÷/−-] ?${TERM})*`;
const EQUATION = new RegExp(
  // not in the middle of a longer expression such as "x + 3 = 5"
  "(?<![\\w.,√(]|[+×÷/−-] ?)" +
    `${SIDE}(?: ?= ?${SIDE})+` +
    // not "= 2x" or part of a longer number
    "(?![\\d.,]*[\\w(⁰¹²³⁴⁵⁶⁷⁸⁹])" +
    // not "= 2 m 50 cm", "= 4 remainder 3" or "= 10 lakhs"
    "(?! (?:m|km|kg|l|h|r) \\d| (?:with )?remainder| lakh| crore)",
  "gu",
);

function calculate(side) {
  let sum = side
    .replace(/(\d),(?=\d)/g, "$1")
    .replace(/−/g, "-")
    .replace(/×/g, "*")
    .replace(/÷/g, "/")
    .replace(
      /([\d.]+)([⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g,
      (_, base, power) =>
        `(${base}**${[...power].map((d) => RAISED[d]).join("")})`,
    );
  // The whole equation may stand in brackets: "(3 × 5 = 15)".
  const extra = sum.split("(").length - sum.split(")").length;
  if (extra > 0) sum = sum.replace(/^\(/, "");
  if (extra < 0) sum = sum.replace(/\)$/, "");
  if (!/^[\d\s+\-*/.()]+$/.test(sum)) return NaN;
  try {
    return Function(`"use strict"; return (${sum});`)();
  } catch {
    return NaN; // brackets that do not match up
  }
}

// The sums written out in a text, e.g. "3 × 5 = 15", and whether each is right.
function sumsIn(text) {
  const tidy = text
    .replace(/(\d)\(/g, "$1 × (") // 2(7 + 3)
    .replace(/(\d+)\/(\d+)/g, "($1/$2)"); // 4/5 ÷ 2/5
  return [...tidy.matchAll(EQUATION)]
    .map((m) => m[0])
    .filter((sum) => /[+×÷/−-]/.test(sum.slice(1)))
    .map((sum) => ({
      sum,
      values: sum.split("=").map((side) => calculate(side.trim())),
    }))
    .filter(({ values }) => values.every(Number.isFinite))
    .map(({ sum, values }) => ({
      sum,
      right: values.every((v) => Math.abs(v - values[0]) < 1e-9),
    }));
}

const wrongSums = (text) =>
  sumsIn(text)
    .filter((x) => !x.right)
    .map((x) => x.sum);

test("the sum checker itself finds mistakes", () => {
  assert.deepEqual(
    wrongSums("3 × 5 = 15 and 2(7 + 3) = 20 cm, 4/5 ÷ 2/5 = 2"),
    [],
  );
  assert.deepEqual(
    wrongSums("9 × 11 = 99; 23 ÷ 5 = 4 with remainder 3; 6 = 2 × 3"),
    [],
  );
  assert.deepEqual(
    wrongSums("x + 3 = 5, 250 ÷ 100 = 2 m 50 cm, (8 × 7 = 56)"),
    [],
  );
  assert.equal(wrongSums("So 3 × 5 = 16.").length, 1);
  assert.equal(wrongSums("2³ + 1 = 7").length, 1);
  assert.equal(wrongSums("Total = 1,250 + 750 = 1,900 ml").length, 1);
  assert.equal(wrongSums("(8 × 7 = 54)").length, 1);
});

test("every sum in the examples, questions, slides and notes is right", () => {
  const problems = [];
  let checked = 0;
  const inspect = (where, value) => {
    if (typeof value === "string") {
      checked += sumsIn(value).length;
      for (const sum of wrongSums(value)) problems.push(`${where}: ${sum}`);
    } else if (value && typeof value === "object")
      for (const [k, v] of Object.entries(value)) inspect(`${where} ${k}`, v);
  };
  for (const c of chapters) {
    inspect(`${c.id} introduction`, c.intro);
    inspect(`${c.id} example`, c.examples);
    inspect(`${c.id} teacher notes`, c.teacherNotes);
    inspect(`${c.id} slides`, c.slides);
    for (const q of c.questions) {
      inspect(`${c.id} ${q.id}`, q.explanation);
      if (q.type !== "tf") continue;
      // "True or False: 5 × 0 = 5" must be right exactly when the answer is
      // True. Statements with words in them cannot be checked this way.
      const statement = q.prompt
        .replace(/^True or False: /, "")
        .replace(/\.$/, "");
      const [first] = sumsIn(statement);
      if (first && !/[a-z]/i.test(statement) && first.right !== q.answer)
        problems.push(`${c.id} ${q.id}: marked ${q.answer}, but ${statement}`);
    }
  }
  assert.deepEqual(problems, []);
  assert.ok(
    checked > 300,
    `only ${checked} sums found: is the checker still working?`,
  );
});
