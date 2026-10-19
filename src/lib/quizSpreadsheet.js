const normalizeHeader = (value) =>
  String(value ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");

const normalizeAnswer = (value) =>
  String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ");

function parseCsv(text) {
  const rows = [];
  let row = [];
  let value = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        value += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        value += char;
      }
    } else if (char === '"' && value.length === 0) {
      quoted = true;
    } else if (char === ",") {
      row.push(value);
      value = "";
    } else if (char === "\n" || char === "\r") {
      row.push(value);
      if (row.some((cell) => String(cell).trim())) rows.push(row);
      row = [];
      value = "";
      if (char === "\r" && text[index + 1] === "\n") index += 1;
    } else {
      value += char;
    }
  }

  row.push(value);
  if (row.some((cell) => String(cell).trim())) rows.push(row);
  if (quoted) throw new Error("The CSV file has an unfinished quoted cell.");
  return rows;
}

function getCell(row, index) {
  return index === undefined ? "" : String(row[index] ?? "").trim();
}

function splitAnswers(value) {
  return String(value ?? "")
    .split(/[;\n|]/)
    .map((answer) => answer.trim())
    .filter(Boolean);
}

function optionIndex(answer, options) {
  const normalized = normalizeAnswer(answer);
  const byText = options.findIndex((option) => normalizeAnswer(option) === normalized);
  if (byText !== -1) return byText;

  if (/^\d+$/.test(normalized)) {
    const number = Number(normalized);
    const index = number === 0 ? 0 : number - 1;
    if (index >= 0 && index < options.length) return index;
  }
  return -1;
}

export function parseQuizRows(rows) {
  if (!Array.isArray(rows) || rows.length < 2) {
    throw new Error("The spreadsheet must include a header row and at least one question.");
  }

  const headers = rows[0].map(normalizeHeader);
  const questionColumn = ["question", "questiontext", "prompt"].find((header) => headers.includes(header));
  if (!questionColumn) throw new Error('Add a "Question" column to the first row.');

  const questionIndex = headers.indexOf(questionColumn);
  const typeIndex = headers.findIndex((header) => ["type", "questiontype", "answerformat"].includes(header));
  const optionsIndex = headers.findIndex((header) => ["options", "choices"].includes(header));
  const correctIndex = headers.findIndex((header) =>
    ["correctanswer", "correctanswers", "answer", "correctoption", "correctoptions"].includes(header)
  );
  const guidanceIndex = headers.findIndex((header) =>
    ["answerguidance", "referenceanswer", "gradingguidance", "guidance"].includes(header)
  );
  const optionColumns = headers
    .map((header, index) => ({ header, index, number: Number(header.match(/^(?:option|choice)(\d+)$/)?.[1]) }))
    .filter((column) => Number.isFinite(column.number) && column.number > 0)
    .sort((a, b) => a.number - b.number);

  const questions = [];
  rows.slice(1).forEach((row, index) => {
    const spreadsheetRow = index + 2;
    const text = getCell(row, questionIndex);
    if (!text) {
      if (row.some((cell) => String(cell ?? "").trim())) {
        throw new Error(`Row ${spreadsheetRow}: enter a question, or remove the other values in that row.`);
      }
      return;
    }

    const rawType = normalizeAnswer(getCell(row, typeIndex));
    let type = "choice";
    if (["checkbox", "checkboxes", "multiple select", "select all", "multi select"].includes(rawType)) {
      type = "checkboxes";
    } else if (["truefalse", "true false", "true/false", "true or false", "boolean"].includes(rawType)) {
      type = "truefalse";
    } else if (["text", "written", "written answer", "free response", "free text", "short answer"].includes(rawType)) {
      type = "text";
    } else if (rawType && !["choice", "single choice", "multiple choice", "radio"].includes(rawType)) {
      throw new Error(`Row ${spreadsheetRow}: unsupported question type "${getCell(row, typeIndex)}".`);
    }

    const options = optionColumns.length
      ? optionColumns.map((column) => getCell(row, column.index)).filter(Boolean)
      : splitAnswers(getCell(row, optionsIndex));
    const answerText = getCell(row, correctIndex);
    const guidance = getCell(row, guidanceIndex);
    const question = { id: `import-${Date.now()}-${spreadsheetRow}`, type, text, image: "" };

    if (type === "text") {
      question.answerReference = guidance || answerText;
    } else if (type === "truefalse") {
      const normalizedAnswer = normalizeAnswer(answerText);
      if (!["true", "false"].includes(normalizedAnswer)) {
        throw new Error(`Row ${spreadsheetRow}: a true/false question's correct answer must be True or False.`);
      }
      question.options = ["True", "False"];
      question.answer = normalizedAnswer === "true" ? 0 : 1;
    } else {
      if (options.length < 2) {
        throw new Error(`Row ${spreadsheetRow}: add at least two choices using Option 1/Option 2 columns (or an Options column separated by |).`);
      }
      const correctAnswers = splitAnswers(answerText);
      if (!correctAnswers.length) {
        throw new Error(`Row ${spreadsheetRow}: enter the correct answer using the exact option text.`);
      }
      const correctIndices = correctAnswers.map((answer) => optionIndex(answer, options));
      if (correctIndices.some((correctOption) => correctOption === -1)) {
        throw new Error(`Row ${spreadsheetRow}: each correct answer must match an option exactly, or use its 1-based option number.`);
      }
      if (type === "choice" && correctIndices.length !== 1) {
        throw new Error(`Row ${spreadsheetRow}: single-choice questions must have exactly one correct answer.`);
      }
      if (new Set(correctIndices).size !== correctIndices.length) {
        throw new Error(`Row ${spreadsheetRow}: the correct answer list contains duplicates.`);
      }
      question.options = options;
      if (type === "checkboxes") question.correctIndices = correctIndices;
      else question.answer = correctIndices[0];
    }

    questions.push(question);
  });

  if (questions.length === 0) throw new Error("No questions were found in the spreadsheet.");
  if (questions.length > 500) throw new Error("A quiz can contain no more than 500 questions.");
  return questions;
}

export async function readQuizSpreadsheet(file) {
  if (file.size > 10 * 1024 * 1024) {
    throw new Error("The spreadsheet must be smaller than 10 MB.");
  }

  const extension = file.name.split(".").pop()?.toLowerCase();
  if (extension === "csv") return parseQuizRows(parseCsv(await file.text()));
  if (extension !== "xlsx") throw new Error("Choose an .xlsx or .csv spreadsheet.");

  const { default: readXlsxFile } = await import("read-excel-file/browser");
  const rows = await readXlsxFile(file);
  return parseQuizRows(rows);
}

export function downloadQuizTemplate() {
  const contents = "\uFEFFQuestion Type,Question,Option 1,Option 2,Option 3,Correct Answer(s),Answer Guidance\r\nTrue/False,The equipment is safe to operate.,,,,True,\r\n";
  const blob = new Blob([contents], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "quiz-template.csv";
  link.click();
  URL.revokeObjectURL(url);
}
