// Are answers marked the way a teacher would mark them?

import assert from "node:assert/strict";
import { after, test } from "node:test";
import {
  answerAlternates,
  chapter,
  chapters,
  rightAnswer,
  wrongAnswer,
} from "./curriculum.mjs";
import { createSchool, startPortal } from "./helpers.mjs";

const portal = await startPortal();
after(() => portal.stop());
const school = await createSchool(portal);
const { cookies } = school;

// A teacher may try every question of every chapter.
async function isMarkedRight(unitId, questionId, response) {
  const res = await school.answer(unitId, questionId, response, cookies.roy);
  assert.equal(res.status, 200, `${unitId} ${questionId}: ${res.text}`);
  return res.json.correct;
}

test("every right answer is marked right and a wrong one wrong", async () => {
  const problems = [];
  for (const c of chapters)
    for (const q of c.questions) {
      if (!(await isMarkedRight(c.id, q.id, rightAnswer(q))))
        problems.push(`${c.id} ${q.id}: the right answer is refused`);
      if (await isMarkedRight(c.id, q.id, wrongAnswer(q)))
        problems.push(`${c.id} ${q.id}: a wrong answer is accepted`);
      if (q.type !== "short") continue;
      for (const other of answerAlternates[`${c.id}:${q.id}`] || [])
        if (!(await isMarkedRight(c.id, q.id, other)))
          problems.push(`${c.id} ${q.id}: "${other}" is refused`);
    }
  assert.deepEqual(problems, []);
});

// Finds a typed question with this answer, so the checks below keep working
// when questions change.
function typedQuestion(answer) {
  for (const c of chapters)
    for (const q of c.questions)
      if (q.type === "short" && q.answer === answer) return [c.id, q.id];
  throw new Error(`No typed question has the answer ${answer} any more`);
}

for (const [answer, accepted, refused] of [
  [
    "30",
    [
      "30",
      " 30 ",
      "30.",
      "30 cm²",
      "30 cm2",
      "30 sq cm",
      "30 square units",
      "30.0",
      "= 30",
      "10 + 20 = 30",
    ],
    ["3", "300", "-30", "30x", "3O", ""],
  ],
  ["240", ["240 km", "240km"], ["2400", "24"]],
  ["3600", ["3,600", "3600 seconds"], ["36,00", "360"]],
  ["9999", ["9,999"], ["99,99"]],
  [
    "5",
    ["₹5", "Rs 5", "Rs. 5/-", "5/-", "five", "+5"],
    ["5x", "5k", "15", "not 5"],
  ],
  ["6", ["six", "Six faces", "6 faces"], ["sixteen", "sixty"]],
  ["-4", ["−4", "-4", "minus 4", "- 4"], ["4", "+4"]],
  ["0.5", [".5", "0.50"], ["5", "05"]],
  ["1/2", ["½", "1 / 2", "one half", "half", "a half"], ["2/1", "1/3"]],
  ["1/6", ["one sixth", "one-sixth", "1/6 "], ["1/16", "sixth of"]],
  ["3:15", ["3:15", "03:15", "3.15", "3:15 pm"], ["3:51", "15:3", "315"]],
  ["360", ["360°", "360 degrees"], ["36"]],
  ["2x+2", ["2x + 2", "2X+2", "2+2x"], ["2x-2", "4x"]],
  ["South", ["south", " SOUTH", "the south"], ["north", "southern"]],
])
  test(`typed answer ${answer}: fair spellings count, others do not`, async () => {
    const [unitId, questionId] = typedQuestion(answer);
    for (const text of accepted)
      assert.ok(
        await isMarkedRight(unitId, questionId, text),
        `"${text}" should be right`,
      );
    for (const text of refused)
      assert.ok(
        !(await isMarkedRight(unitId, questionId, text)),
        `"${text}" should be wrong`,
      );
  });

test("an empty or impossible answer is refused, not marked", async () => {
  for (const q of chapter("c5-ct-1").questions.filter(
    (x) => x.type !== "short",
  ))
    for (const nonsense of [
      null,
      undefined,
      "",
      "0",
      "true",
      99,
      -1,
      1.5,
      [],
      {},
    ]) {
      const res = await school.answer("c5-ct-1", q.id, nonsense, cookies.roy);
      assert.equal(
        res.status,
        400,
        `${q.id} ${JSON.stringify(nonsense)}: ${res.text}`,
      );
    }
});

test("trying questions as a teacher records nothing", async () => {
  const page = await portal.get("/dashboard/teacher", cookies.roy);
  assert.match(page.text, /Aarav Sharma/);
  assert.doesNotMatch(page.text.replace(/<!-- -->/g, ""), /[1-9]\d* \/ 15/);
});
