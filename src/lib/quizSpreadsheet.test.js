import test from "node:test";
import assert from "node:assert/strict";
import { parseQuizRows, readQuizSpreadsheet } from "./quizSpreadsheet.js";

test("imports single-choice questions using option text as the correct answer", () => {
  const questions = parseQuizRows([
    ["Question Type", "Question", "Option 1", "Option 2", "Correct Answer(s)"],
    ["Single choice", "What is 2 + 2?", "3", "4", "4"],
  ]);

  assert.equal(questions.length, 1);
  assert.equal(questions[0].type, "choice");
  assert.deepEqual(questions[0].options, ["3", "4"]);
  assert.equal(questions[0].answer, 1);
});

test("imports checkbox answers and written-answer grading guidance", () => {
  const questions = parseQuizRows([
    ["Type", "Question", "Option 1", "Option 2", "Correct Answer(s)", "Answer Guidance"],
    ["Checkboxes", "Select hazards", "Fire", "Water", "Fire; Water", ""],
    ["Written answer", "Explain the process", "", "", "", "Look for the safety steps."],
  ]);

  assert.deepEqual(questions[0].correctIndices, [0, 1]);
  assert.equal(questions[1].type, "text");
  assert.equal(questions[1].answerReference, "Look for the safety steps.");
});

test("imports true/false questions with the selected boolean answer", () => {
  const questions = parseQuizRows([
    ["Question Type", "Question", "Correct Answer(s)"],
    ["True/False", "The equipment is safe to operate.", "False"],
  ]);

  assert.equal(questions[0].type, "truefalse");
  assert.deepEqual(questions[0].options, ["True", "False"]);
  assert.equal(questions[0].answer, 1);
});

test("imports true/false when the spreadsheet type includes a slash", () => {
  const questions = parseQuizRows([
    ["Question Type", "Question", "Option 1", "Option 2", "Option 3", "Correct Answer(s)", "Answer Guidance"],
    ["True/False", "The equipment is safe to operate.", "", "", "", "True", ""],
  ]);

  assert.equal(questions[0].answer, 0);
});

test("rejects true/false rows without a True or False correct answer", () => {
  assert.throws(
    () => parseQuizRows([
      ["Question Type", "Question", "Correct Answer"],
      ["True/False", "The equipment is safe to operate.", "Sometimes"],
    ]),
    /a true\/false question's correct answer must be True or False/
  );
});

test("reads an Excel-compatible CSV file and preserves quoted commas", async () => {
  const contents = [
    "Question Type,Question,Option 1,Option 2,Correct Answer(s)",
    'Single choice,"What is safe, practical?",Yes,No,Yes',
  ].join("\r\n");
  const questions = await readQuizSpreadsheet({
    name: "quiz.csv",
    size: contents.length,
    text: async () => contents,
  });

  assert.equal(questions[0].text, "What is safe, practical?");
});

test("reports spreadsheet rows with invalid answer keys", () => {
  assert.throws(
    () => parseQuizRows([
      ["Question", "Option 1", "Option 2", "Correct Answer"],
      ["Pick one", "First", "Second", "Third"],
    ]),
    /Row 2: each correct answer must match an option/
  );
});

test("requires a question column and at least one question", () => {
  assert.throws(() => parseQuizRows([["Name"], ["Question?"]]), /Add a "Question" column/);
  assert.throws(() => parseQuizRows([["Question"]]), /header row and at least one question/);
});
