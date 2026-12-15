import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  getStageOneQuizQuestionSets,
  STAGE_ONE_QUIZ_QUESTION_SETS,
} from "./stageOneQuizQuestions.js";

const publicDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../public");

test("includes all Stage 1 question sets and preserves their documented question counts", () => {
  const expectedCounts = new Map([
    ["Session Quiz", 16],
    ["Hydraulic Shuttle Quiz", 10],
    ["Conveyor Quiz", 17],
    ["Lift Quiz", 23],
    ["Safety Quiz", 30],
    ["Support Stage 1 Quiz", 69],
  ]);

  assert.deepEqual(
    new Map(STAGE_ONE_QUIZ_QUESTION_SETS.map((set) => [set.name, set.questions.length])),
    expectedCounts
  );

  const allIds = STAGE_ONE_QUIZ_QUESTION_SETS.flatMap((set) => set.questions.map((question) => question.id));
  assert.equal(new Set(allIds).size, allIds.length);
});

test("keeps supplied options available for manual grading and bundles referenced images", () => {
  const questions = STAGE_ONE_QUIZ_QUESTION_SETS.flatMap((set) => set.questions);

  questions.forEach((question) => {
    assert.ok(["text", "manualChoice"].includes(question.type), question.id);
    if (question.type === "manualChoice") {
      assert.ok(question.options.length >= 2, question.id);
      assert.equal(Object.hasOwn(question, "answer"), false, question.id);
    }
    question.images.forEach((image) => {
      assert.ok(image.startsWith("/images/quizzes/stage1/"), image);
      assert.ok(existsSync(path.join(publicDirectory, image.slice(1))), image);
    });
  });

  test("resolves image paths under the configured deployment base URL", () => {
    const shuttleQuiz = getStageOneQuizQuestionSets("/TrainingTracker/")
      .find((set) => set.name === "Hydraulic Shuttle Quiz");
    assert.equal(
      shuttleQuiz.questions[0].images[0],
      "/TrainingTracker/images/quizzes/stage1/shuttle-image1.png"
    );
  });
});
