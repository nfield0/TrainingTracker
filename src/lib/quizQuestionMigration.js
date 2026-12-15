const normalizeName = (value) => String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

function matchesQuiz(quiz, names) {
  const quizName = normalizeName(quiz.name);
  return names.some((name) => quizName === normalizeName(name));
}

function appendMissingQuestions(quiz, questions) {
  const currentQuestions = Array.isArray(quiz.questions) ? quiz.questions : [];
  const existingIds = new Set(currentQuestions.map((question) => question.id));
  const additions = questions
    .filter((question) => !existingIds.has(question.id))
    .map((question) => ({ ...question, images: [...(question.images || [])] }));

  if (additions.length === 0) return false;
  quiz.questions = [...currentQuestions, ...additions];
  return true;
}

export function applyQuizQuestionMigration(state, questionSets) {
  let changed = false;

  questionSets.forEach((questionSet) => {
    const names = [questionSet.name, ...(questionSet.aliases || [])];
    let matchedQuiz = false;

    (state.library || []).forEach((quiz) => {
      if (!matchesQuiz(quiz, names)) return;
      matchedQuiz = true;
      changed = appendMissingQuestions(quiz, questionSet.questions) || changed;
    });

    (state.sites || []).forEach((site) => {
      (site.components || []).forEach((quiz) => {
        if (!matchesQuiz(quiz, names)) return;
        matchedQuiz = true;
        changed = appendMissingQuestions(quiz, questionSet.questions) || changed;
      });
    });

    if (!matchedQuiz) {
      state.library = state.library || [];
      state.library.push({
        id: questionSet.id,
        name: questionSet.name,
        scored: true,
        questions: questionSet.questions.map((question) => ({
          ...question,
          images: [...(question.images || [])],
        })),
      });
      changed = true;
    }
  });

  return changed;
}
