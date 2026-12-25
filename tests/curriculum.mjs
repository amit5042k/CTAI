// The curriculum as the checks need it: every chapter with all its questions
// (the first three live in data/curriculum.js, the rest in
// data/extra-exercises.js) and its slide content.

import { curriculum } from "../data/curriculum.js";
import { extraExercises } from "../data/extra-exercises.js";
import { answerAlternates } from "../data/answer-alternates.js";
import class3 from "../data/present/class3.js";
import class4 from "../data/present/class4.js";
import class5 from "../data/present/class5.js";
import class6 from "../data/present/class6.js";
import class7 from "../data/present/class7.js";
import class8 from "../data/present/class8.js";

const slides = {
  ...class3,
  ...class4,
  ...class5,
  ...class6,
  ...class7,
  ...class8,
};

export { answerAlternates };

export const chapters = curriculum.flatMap((c) =>
  c.units.map((unit) => ({
    ...unit,
    classLevel: c.classLevel,
    questions: [...unit.exercises, ...(extraExercises[unit.id] || [])],
    slides: slides[unit.id],
  })),
);

export function chapter(id) {
  return chapters.find((c) => c.id === id);
}

export function rightAnswer(question) {
  return question.type === "mcq" ? question.answerIndex : question.answer;
}

export function wrongAnswer(question) {
  if (question.type === "mcq")
    return (question.answerIndex + 1) % question.options.length;
  if (question.type === "tf") return !question.answer;
  return "certainly not this";
}
