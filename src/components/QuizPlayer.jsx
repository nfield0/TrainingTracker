import React, { useEffect, useState, useRef } from "react";

export default function QuizPlayer({ site, person, comp, onClose, onSave }) {
  const questions = comp.questions || [
    { id: 1, text: "What is 2 + 2?", options: ["3", "4", "5"], answer: 1 },
    { id: 2, text: "Select the colour of the sky.", options: ["Green", "Blue", "Red"], answer: 1 },
    { id: 3, text: "Is safety important?", options: ["No", "Yes"], answer: 1 },
  ];

  const timeLimitMinutes = Math.max(0, Number(comp.timeLimit) || 0);
  const initialSeconds = timeLimitMinutes > 0 ? timeLimitMinutes * 60 : null;

  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState({});
  const [lostFocus, setLostFocus] = useState(false);
  const [fullscreenLost, setFullscreenLost] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(initialSeconds);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    // Attempt fullscreen for focus mode
    const goFullscreen = async () => {
      try {
        if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
      } catch (e) {
        // ignore
      }
    };
    goFullscreen();

    const onVisibility = () => {
      if (document.hidden) {
        setLostFocus(true);
        setFullscreenLost(true);
      }
    };
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) {
        setLostFocus(true);
        setFullscreenLost(true);
      }
    };
    const onBlur = () => {
      if (!document.hidden) {
        setLostFocus(true);
        setFullscreenLost(true);
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    window.addEventListener("blur", onBlur);

    return () => {
      mounted.current = false;
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      window.removeEventListener("blur", onBlur);
      // exit fullscreen
      try {
        if (document.fullscreenElement) document.exitFullscreen?.();
      } catch (e) {}
    };
  }, []);

  useEffect(() => {
    if (fullscreenLost) {
      exitEarly();
    }
  }, [fullscreenLost]);

  useEffect(() => {
    if (secondsLeft === null) return;
    if (secondsLeft <= 0) {
      exitEarly();
      return;
    }
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [secondsLeft]);

  const q = questions[index];
  const total = questions.length;

  const select = (optIdx) => {
    setAnswers((a) => ({ ...a, [q.id]: optIdx }));
  };

  const submit = () => {
  const detailedAnswers = questions.map((qq) => ({
    questionId: qq.id,
    text: qq.text,
    image: qq.image || "",
    options: qq.options,
    correctIndex: qq.answer,
    selected: answers[qq.id] !== undefined ? answers[qq.id] : null,
    correct: answers[qq.id] === qq.answer,
  }));
  const correct = detailedAnswers.filter((a) => a.correct).length;
  const score = Math.round((correct / total) * 100);
  const isoDate = new Date().toISOString().slice(0, 10);
  const patch = { date: isoDate, score, exited: !!lostFocus, reviewed: false, answers: detailedAnswers };
  onSave(patch);
  onClose();
};

  const exitEarly = () => {
    const isoDate = new Date().toISOString().slice(0, 10);
    const patch = { date: isoDate, score: null, exited: true, reviewed: false };
    onSave(patch);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-white flex flex-col">
      <div className="px-4 py-3 border-b flex items-center justify-between">
        <div>
          <div className="font-semibold">{comp.name} · {person.name} · {site.name}</div>
          <div className="text-xs text-slate-500">Focused quiz mode — close will mark as exited</div>
        </div>
        <div className="flex items-center gap-2">
          {lostFocus && <div className="text-sm text-rose-600">Left page during quiz</div>}
          <button className="px-3 py-1 rounded bg-rose-50 text-rose-700" onClick={exitEarly}>Exit quiz</button>
        </div>
      </div>

      <div className="flex-1 p-6 overflow-auto">
        <div className="max-w-2xl mx-auto">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-2 text-sm text-slate-500">
            <div>Question {index + 1} / {total}</div>
            <div className="flex items-center gap-3">
              {initialSeconds !== null && (
                <span className="font-medium text-rose-600">Time left: {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}</span>
              )}
              <span className="text-slate-400">Fullscreen locked</span>
            </div>
          </div>
          <div className="mb-4 text-lg font-medium">{q.text}</div>
          {q.image && (
            <div className="mb-4">
              <img src={q.image} alt={`Question ${index + 1}`} className="max-w-full rounded-xl border border-slate-200" />
            </div>
          )}
          <div className="space-y-2">
            {q.options.map((opt, i) => (
              <button
                key={i}
                onClick={() => select(i)}
                className={`w-full text-left rounded-lg border px-4 py-3 ${answers[q.id] === i ? 'bg-emerald-50 border-emerald-300' : 'bg-white border-slate-200'}`}>
                {opt}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="p-4 border-t flex items-center justify-between">
        <div className="text-sm text-slate-500">Progress: {Math.round(((index+1)/total)*100)}%</div>
        <div className="flex gap-2">
          <button className="px-3 py-1 rounded border" disabled={index === 0} onClick={() => setIndex((i) => Math.max(0, i - 1))}>Back</button>
          {index < total - 1 ? (
            <button className="px-3 py-1 rounded bg-slate-900 text-white" onClick={() => setIndex((i) => Math.min(total - 1, i + 1))}>Next</button>
          ) : (
            <button className="px-3 py-1 rounded bg-emerald-600 text-white" onClick={submit}>Submit</button>
          )}
        </div>
      </div>
    </div>
  );
}
