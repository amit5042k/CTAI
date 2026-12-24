import { curriculum } from "@/data/curriculum";
import { extraExercises } from "@/data/extra-exercises";
import { answerAlternates } from "@/data/answer-alternates";

// ---------- marking typed answers ----------
//
// Children type the right answer in many ways. These helpers accept what a
// teacher would accept ("30 cm²", "₹5/-", "3,600", "six", "½", "3.15" for
// quarter past three) and still reject what is really wrong ("36,00",
// "5x" for the number 5, "2400" for 240).

// Plain text: ignores case, spacing, a leading "a/an/the", ×/*/x
// differences, unicode minus and fraction signs, hyphens inside words and
// punctuation at the end.
function normalise(s) {
  return String(s ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .trim()
    .replace(/^(a|an|the)\s+/, "")
    .replace(/[−–—]/g, "-")
    .replace(/[\u2044\u2215]/g, "/")
    .replace(/[×*]/g, "x")
    .replace(/(?<=[a-z])-(?=[a-z])/g, "")
    .replace(/[\s^"'`’‘“”]/g, "")
    .replace(/[.!?]+$/, "");
}

const NUMERIC = /^-?\d+(\.\d+)?$/;
const FRACTION = /^\d+\/\d+$/;
const TIME = /^(\d{1,2}):(\d{2})$/;

const NUMBER_WORDS = Object.fromEntries(
  (
    "zero one two three four five six seven eight nine ten eleven twelve " +
    "thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty"
  )
    .split(" ")
    .map((w, i) => [w, i]),
);
const PART_WORDS = {
  half: 2, halve: 2, third: 3, quarter: 4, fourth: 4, fifth: 5, sixth: 6,
  seventh: 7, eighth: 8, ninth: 9, tenth: 10, twelfth: 12,
};

// What may follow a number: nothing, "/-", a squared or cubed unit, or
// words and unit signs. A lone algebra letter is part of the answer, not a
// unit, and "k" means thousand.
function isUnit(text) {
  if (text === "" || text === "/-") return true;
  if (/^(mm|cm|dm|m|km)\s*\^?\s*[23]$/.test(text)) return true;
  if (/^[abknpqrxyz]$/.test(text)) return false;
  return /^[a-z°%₹][a-z°%₹\s./-]*$/.test(text);
}

// The number in a typed answer, or null if it is not a plain number.
function readNumber(raw) {
  let s = String(raw ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[−–—]/g, "-")
    .split("=")
    .pop()
    .trim()
    .replace(/[.!?]+$/, "")
    .replace(/^(minus|negative)\s+/, "-")
    .replace(/^(rs\.?|₹)\s*/, "");
  const word = s.match(/^(-?)([a-z]+)\b(.*)$/);
  if (word && NUMBER_WORDS[word[2]] !== undefined)
    s = `${word[1]}${NUMBER_WORDS[word[2]]}${word[3]}`;
  const m = s.match(/^([+-]?)\s*(\d[\d,]*(?:\.\d+)?|\.\d+)\s*(.*)$/);
  if (!m || !isUnit(m[3].trim())) return null;
  let digits = m[2];
  if (digits.includes(",")) {
    const whole = digits.split(".")[0];
    const international = /^\d{1,3}(,\d{3})+$/.test(whole);
    const indian = /^\d{1,2}(,\d{2})*,\d{3}$/.test(whole);
    if (!international && !indian) return null;
    digits = digits.replace(/,/g, "");
  }
  return Number(`${m[1] === "-" ? "-" : ""}${digits}`);
}

// "one sixth", "three-eighths", "half", "a quarter" -> "1/6", "3/8", ...
function readFractionWords(raw) {
  const m = String(raw ?? "")
    .toLowerCase()
    .trim()
    .replace(/[.!?]+$/, "")
    .match(/^(?:(an?|[a-z]+)[\s-]+)?([a-z]+?)s?$/);
  const bottom = m && PART_WORDS[m[2]];
  if (!bottom) return null;
  const top = !m[1] || /^an?$/.test(m[1]) ? 1 : NUMBER_WORDS[m[1]];
  return top ? `${top}/${bottom}` : null;
}

function shortAnswerMatches(response, expected) {
  if (normalise(response) === "") return false;
  if (normalise(response) === normalise(expected)) return true;
  const key = String(expected).trim();
  if (NUMERIC.test(key)) return readNumber(response) === Number(key);
  if (FRACTION.test(key)) return readFractionWords(response) === key;
  const time = key.match(TIME);
  if (time) {
    const m = String(response)
      .toLowerCase()
      .trim()
      .match(/^(\d{1,2})\s*[:.]\s*(\d{2})\s*(?:[ap]\.?\s?m\.?)?$/);
    return !!m && Number(m[1]) === Number(time[1]) && m[2] === time[2];
  }
  return false;
}

function mergeExercises(unitId, baseExercises) {
  const extras = extraExercises[unitId] || [];
  return [...(baseExercises || []), ...extras];
}

export function findUnit(unitId) {
  for (const cls of curriculum) {
    const unit = cls.units.find((u) => u.id === unitId);
    if (unit) {
      const merged = {
        ...unit,
        exercises: mergeExercises(unitId, unit.exercises),
      };
      return { unit: merged, classLevel: cls.classLevel };
    }
  }
  return null;
}

// Number of graded questions a chapter exposes — sums the in-source
// exercises with any extras from data/extra-exercises.js.
export function getExerciseCount(unitId, baseExercises) {
  return mergeExercises(unitId, baseExercises).length;
}

// Strip server-only fields (answers, explanations) from exercises before
// sending the unit to the client.
export function publicUnit(unit) {
  if (!unit) return unit;
  return {
    ...unit,
    exercises: (unit.exercises || []).map(
      ({ answerIndex, answer, explanation, ...rest }) => rest,
    ),
  };
}

export function checkAnswer(unitId, exerciseId, response) {
  const found = findUnit(unitId);
  if (!found) return { ok: false, error: "Unknown unit" };
  const ex = (found.unit.exercises || []).find((e) => e.id === exerciseId);
  if (!ex) return { ok: false, error: "Unknown exercise" };

  let correct = false;
  let correctAnswer = null;
  // An empty or malformed response is refused, never marked: null would
  // otherwise count as option A and a missing value as "False".
  if (ex.type === "mcq") {
    if (!Number.isInteger(response) || !ex.options[response])
      return { ok: false, error: "Choose one of the options" };
    correct = response === ex.answerIndex;
    correctAnswer = ex.answerIndex;
  } else if (ex.type === "tf") {
    if (typeof response !== "boolean")
      return { ok: false, error: "Choose True or False" };
    correct = response === ex.answer;
    correctAnswer = ex.answer;
  } else if (ex.type === "short") {
    const accepted = [ex.answer, ...(answerAlternates[`${unitId}:${exerciseId}`] || [])];
    correct = accepted.some((a) => shortAnswerMatches(response, a));
    correctAnswer = ex.answer;
  }
  return {
    ok: true,
    correct,
    correctAnswer,
    explanation: ex.explanation || "",
  };
}

// Why someone may not open a chapter's examples and practice, or null when
// they may. Visitors must sign in: otherwise signing out would be a way
// round every lock. Students need the chapter to be in their own class, to
// be in a section, and that section's teacher to have unlocked it. Staff can
// open everything.
export function chapterBlockReason(user, classLevel, unitId, isUnlocked) {
  if (!user) return "signed_out";
  if (user.role !== "student") return null;
  if (user.classLevel !== classLevel) return "other_class";
  if (!user.sectionId) return "no_section";
  if (!isUnlocked(user.sectionId, unitId)) return "locked";
  return null;
}
