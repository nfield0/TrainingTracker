import test from "node:test";
import assert from "node:assert/strict";
import { applyQuizQuestionMigration } from "./quizQuestionMigration.js";

test("adds questions to the library and assigned copies without changing attempts", () => {
  const existingQuestion = { id: "legacy-1", type: "choice", text: "Existing question", answer: 0 };
  const quiz = { id: "session-id", name: "Session Quiz", scored: true, questions: [existingQuestion] };
  const state = {
    library: [{ ...quiz, questions: [...quiz.questions] }],
    sites: [{ components: [{ ...quiz, questions: [...quiz.questions] }] }],
    records: { "Q|person|session-id": { date: "2026-01-01", score: 90 } },
  };
  const questionSets = [{
    id: "session",
    name: "Session Quiz",
    questions: [{ id: "session-01", type: "text", text: "New question" }],
  }];

  assert.equal(applyQuizQuestionMigration(state, questionSets), true);
  assert.deepEqual(state.library[0].questions.map((question) => question.id), ["legacy-1", "session-01"]);
  assert.deepEqual(state.sites[0].components[0].questions.map((question) => question.id), ["legacy-1", "session-01"]);
  assert.equal(state.records["Q|person|session-id"].score, 90);

  assert.equal(applyQuizQuestionMigration(state, questionSets), false);
  assert.equal(state.library[0].questions.length, 2);
  assert.equal(state.sites[0].components[0].questions.length, 2);
});

test("creates a quiz library entry when the saved state has no matching quiz", () => {
  const state = { library: [], sites: [] };
  const questionSets = [{
    id: "session",
    name: "Session Quiz",
    questions: [{ id: "session-01", type: "text", text: "New question" }],
  }];

  assert.equal(applyQuizQuestionMigration(state, questionSets), true);
  assert.equal(state.library[0].name, "Session Quiz");
  assert.equal(state.library[0].questions[0].id, "session-01");
});
