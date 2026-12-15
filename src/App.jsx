import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { isPasswordRecoveryRedirect, supabase } from "./lib/supabase.js";
import { applyQuizThreshold, clampThreshold, getQuizPassThreshold } from "./lib/thresholds.js";
import logoMoffett from "../images/logo-moffett.svg";
import logoMoffettDark from "../images/logo-moffett-dark.svg";
import QuizPlayer from "./components/QuizPlayer.jsx";
import AuthForm from "./components/AuthForm.jsx";
import TrackingView from "./components/TrackingView.jsx";
import { downloadQuizTemplate, readQuizSpreadsheet } from "./lib/quizSpreadsheet.js";
import { applyQuizQuestionMigration } from "./lib/quizQuestionMigration.js";
import { getStageOneQuizQuestionSets } from "./data/stageOneQuizQuestions.js";

const STAGE_ONE_QUIZ_QUESTION_SETS = getStageOneQuizQuestionSets(import.meta.env.BASE_URL);

/* ───────────────────────── Persistence ─────────────────────────
   Uses the artifact storage API when available, falls back to
   in-memory only (data still works for the session). One key,
   debounced writes. */
const STORAGE_KEY = "moffett-site-training-tracker:v1";

async function loadState() {
  if (typeof window !== "undefined" && window.storage) {
    const r = await window.storage.get(STORAGE_KEY);
    if (r && r.value) return JSON.parse(r.value);
  }
  return null;
}
async function persistState(state) {
  try {
    if (typeof window !== "undefined" && window.storage) {
      await window.storage.set(STORAGE_KEY, JSON.stringify(state));
      return true;
    }
  } catch (e) {
    return false;
  }
  return false;
}

/* ───────────────────────── Helpers ───────────────────────── */
const uid = () => Math.random().toString(36).slice(2, 9);
// Trained is per-site; every other quiz is a person-level competency shared across sites.
const key = (siteId, personId, compId) =>
  compId === "trained" ? `T|${siteId}|${personId}` : `Q|${personId}|${compId}`;
const recHasData = (r) => !!(r && (r.date || (r.score !== null && r.score !== undefined && r.score !== "")));

function fmtDate(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

function getRetrainingDate(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return "";
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCFullYear(dt.getUTCFullYear() + 1);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

/* ───────────────────────── Seed data ─────────────────────────
   Transcribed from the training sheet. Every site gets the four
   shared quizzes by default; Conveyor / Lift are in the library to
   add per site. The original per-site training dates are seeded
   into the "Trained" column. */
const TRAINED = { id: "trained", name: "Trained", scored: false };
const RETRAINING = { id: "retraining", name: "Retraining", scored: false };
const COMMON_QUIZZES = [
  { id: "safety", name: "Safety Quiz", scored: true },
  { id: "ss1", name: "Support Stage 1 Quiz", scored: true },
  { id: "ss2", name: "Support Stage 2 Quiz", scored: true },
  { id: "ss3", name: "Support Stage 3 Quiz", scored: true },
];
const EQUIPMENT_QUIZZES = [
  { id: "conveyor", name: "Conveyor Quiz", scored: true },
  { id: "lift", name: "Lift Quiz", scored: true },
  { id: "hydraulic-taxi", name: "Hydraulic Taxi Quiz", scored: true },
];
const DEFAULT_LIBRARY = [...EQUIPMENT_QUIZZES, ...COMMON_QUIZZES];

const DEFAULT_STAGES = [
  { id: "stage1", name: "Stage 1", color: "#FCE4D6" },
  { id: "stage2", name: "Stage 2", color: "#D9D9D9" },
  { id: "stage3", name: "Stage 3", color: "#E4B7E5" },
  { id: "stage4", name: "Stage 4", color: "#7030A0" },
  { id: "stage5", name: "Stage 5", color: "#F8CBAD" },
];

const DEFAULT_TRAINING_MILESTONES = [
  { id: "onboarding", name: "Stage 1 - Onboarding", durationWeeks: 1 },
  { id: "basic-support", name: "Stage 2 - Basic Support", durationWeeks: 2 },
  { id: "supported-ownership", name: "Stage 3 - Supported Ownership", durationWeeks: 3 },
  { id: "independent", name: "Stage 4 - Independent", durationWeeks: 2 },
  { id: "ready-for-sign-off", name: "Stage 5 - Ready for Sign off", durationWeeks: 1 },
];

const SEED_SITES = [
  ["axus", "Axus", "#FCE4D6", "stage1"],
  ["3m", "3M", "#FCE4D6", "stage1"],
  ["total-packaging", "Total Packaging", "#FCE4D6", "stage1"],
  ["hilton", "Hilton", "#D9D9D9", "stage2"],
  ["dew-valley", "Dew Valley", "#9DC3E6", "stage2"],
  ["cm", "CM", "#9DC3E6", "stage2"],
  ["drt", "DRT", "#9DC3E6", "stage2"],
  ["ifm", "IFM", "#9DC3E6", "stage2"],
  ["pandriks", "Pandriks", "#9DC3E6", "stage2"],
  ["kolios", "Kolios", "#9DC3E6", "stage2"],
  ["unide", "UNIDE", "#E4B7E5", "stage3"],
  ["yaya", "Yaya", "#FFC000", "stage3"],
  ["dixon", "Dixon", "#FFC000", "stage3"],
  ["jice", "JICE", "#FFC000", "stage3"],
  ["leclerc", "Leclerc", "#7030A0", "stage4"],
  ["cfuk", "CFUK", "#FFFF00", "stage4"],
  ["diageo", "Diageo", "#92D050", "stage4"],
  ["saltoki", "Saltoki", "#F8CBAD", "stage5"],
  ["asafe", "Asafe", "#000000", "stage5"],
];

const SEED_PEOPLE = [
  ["adriaan", "Adriaan", ""],
  ["connor", "Connor", ""],
  ["grainne", "Grainne", ""],
  ["jack", "Jack", ""],
  ["kevin", "Kevin", "Nathan Field"],
  ["kyle", "Kyle", ""],
  ["luke", "Luke", ""],
  ["nathan", "Nathan", ""],
  ["nico", "Nico", ""],
  ["pedro", "Pedro", "Nathan Field"],
  ["peter", "Peter", ""],
  ["precious", "Precious", "Nathan Field"],
  ["viktoras", "Viktoras", "Nathan Field"],
];

// [siteId, personId, isoDate] for the "Trained" column
const SEED_TRAINED = [
  // Connor
  ["axus", "connor", "2024-11-01"], ["hilton", "connor", "2024-11-04"],
  ["dew-valley", "connor", "2024-11-05"], ["unide", "connor", "2024-11-11"],
  ["yaya", "connor", "2024-11-12"], ["leclerc", "connor", "2024-11-15"],
  ["cfuk", "connor", "2024-11-16"], ["diageo", "connor", "2024-11-17"],
  ["saltoki", "connor", "2024-11-18"], ["asafe", "connor", "2024-11-19"],
  // Nico (trained on every site)
  ["axus", "nico", "2024-11-01"], ["3m", "nico", "2024-11-02"],
  ["total-packaging", "nico", "2024-11-03"], ["hilton", "nico", "2024-11-04"],
  ["dew-valley", "nico", "2024-11-05"], ["cm", "nico", "2024-11-06"],
  ["drt", "nico", "2024-11-07"], ["ifm", "nico", "2024-11-08"],
  ["pandriks", "nico", "2024-11-09"], ["kolios", "nico", "2024-11-10"],
  ["unide", "nico", "2024-11-11"], ["yaya", "nico", "2024-11-12"],
  ["dixon", "nico", "2024-11-13"], ["jice", "nico", "2024-11-14"],
  ["leclerc", "nico", "2024-11-15"], ["cfuk", "nico", "2024-11-16"],
  ["diageo", "nico", "2024-11-17"], ["saltoki", "nico", "2024-11-18"],
  ["asafe", "nico", "2024-11-19"],
  // Kevin
  ["cfuk", "kevin", "2026-01-15"], ["diageo", "kevin", "2026-02-04"],
  ["asafe", "kevin", "2026-01-27"],
  // Pedro
  ["unide", "pedro", "2026-02-19"], ["diageo", "pedro", "2026-02-05"],
  // Precious
  ["cfuk", "precious", "2026-04-03"], ["asafe", "precious", "2026-04-01"],
  // Viktoras
  ["cfuk", "viktoras", "2026-01-14"], ["diageo", "viktoras", "2026-02-03"],
  ["asafe", "viktoras", "2026-01-27"],
];

function buildSeed() {
  const sites = SEED_SITES.map(([id, name, color, stageId]) => ({
    id,
    name,
    color,
    stageId,
    components: [
      { ...TRAINED },
      { ...RETRAINING },
      ...COMMON_QUIZZES.map((c) => ({ ...c })),
    ],
  }));
  const people = SEED_PEOPLE.map(([id, name, trainer]) => ({
    id,
    name,
    trainer,
    trainingStartDate: "",
    milestoneCompletions: {},
  }));
  const records = {};
  SEED_TRAINED.forEach(([s, p, date]) => {
    records[key(s, p, "trained")] = { date, score: null };
  });
  const seed = {
    sites,
    people,
    records,
    library: DEFAULT_LIBRARY.map((c) => ({ ...c })),
    settings: { passThreshold: 80 },
    stages: DEFAULT_STAGES.map((s) => ({ ...s })),
    milestones: DEFAULT_TRAINING_MILESTONES.map((milestone) => ({ ...milestone })),
    users: [],
  };
  applyQuizQuestionMigration(seed, STAGE_ONE_QUIZ_QUESTION_SETS);
  return seed;
}

/* Convert legacy `siteId|personId|compId` records to the new scheme:
   Trained stays per-site (T|site|person); all other quizzes collapse to
   person-level (Q|person|comp), shared across every site that has them. */
function migrateRecords(s) {
  const old = s.records || {};
  const next = {};
  let changed = false;
  Object.entries(old).forEach(([k, v]) => {
    if (k.startsWith("T|") || k.startsWith("Q|")) {
      next[k] = v;
      return;
    }
    const parts = k.split("|");
    if (parts.length === 3) {
      const [si, pi, ci] = parts;
      const nk = ci === "trained" ? `T|${si}|${pi}` : `Q|${pi}|${ci}`;
      changed = true;
      if (!(nk in next) || (!recHasData(next[nk]) && recHasData(v))) next[nk] = v;
    } else {
      next[k] = v;
    }
  });
  if (changed) s.records = next;
  return s;
}

/* Ensure older saved states gain the shared library + defaults. */
function normalize(s) {
  if (!Array.isArray(s.milestones) || s.milestones.length === 0) {
    s.milestones = DEFAULT_TRAINING_MILESTONES.map((milestone) => ({ ...milestone }));
  } else {
    s.milestones = s.milestones.map((milestone, index) => ({
      id: milestone.id || `milestone-${index + 1}`,
      name: milestone.name || `Stage ${index + 1}`,
      durationWeeks: Math.max(0, Number(milestone.durationWeeks) || 0),
    }));
  }
  (s.people || []).forEach((person) => {
    person.trainingStartDate = person.trainingStartDate || "";
    if (!person.milestoneCompletions || typeof person.milestoneCompletions !== "object") {
      person.milestoneCompletions = {};
    }
  });
  if (!s.settings) s.settings = { passThreshold: 80 };
  migrateRecords(s);
  Object.entries(s.records || {}).forEach(([k, rec]) => {
    s.records[k] = ensureRecordHistory(rec);
  });
  if (!Array.isArray(s.library)) {
    const seen = new Set();
    const lib = [];
    DEFAULT_LIBRARY.forEach((c) => {
      seen.add(c.id);
      lib.push({ ...c });
    });
    s.sites.forEach((site) =>
      site.components.forEach((c) => {
        if (c.id !== "trained" && c.id !== "retraining" && !seen.has(c.id)) {
          seen.add(c.id);
          lib.push({ id: c.id, name: c.name, scored: c.scored });
        }
      })
    );
    s.library = lib;
  } else {
    DEFAULT_LIBRARY.forEach((c) => {
      if (!s.library.some((x) => x.id === c.id)) s.library.push({ ...c });
    });
  }

  // Initialize stages if missing
  if (!Array.isArray(s.stages)) {
    s.stages = DEFAULT_STAGES.map((st) => ({ ...st }));
  } else {
    DEFAULT_STAGES.forEach((st) => {
      if (!s.stages.some((x) => x.id === st.id)) s.stages.push({ ...st });
    });
  }

  s.sites.forEach((site) => {
    if (!site.components) site.components = [];
    // Migrate old category field to stageId
    if (site.category && !site.stageId) {
      const categoryStage = s.stages.find((st) => st.name === site.category);
      site.stageId = categoryStage?.id || s.stages[0]?.id || "stage1";
      delete site.category;
    } else if (!site.stageId) {
      site.stageId = s.stages[0]?.id || "stage1";
    }
    
    const trainedIndex = site.components.findIndex((c) => c.id === TRAINED.id);
    if (trainedIndex === -1) {
      site.components.unshift({ ...TRAINED });
    }
    if (!site.components.some((c) => c.id === RETRAINING.id)) {
      const insertIndex = site.components.findIndex((c) => c.id === TRAINED.id);
      site.components.splice(insertIndex >= 0 ? insertIndex + 1 : site.components.length, 0, { ...RETRAINING });
    }
  });

  applyQuizQuestionMigration(s, STAGE_ONE_QUIZ_QUESTION_SETS);
  return s;
}

function ensureRecordHistory(rec) {
  if (!rec || typeof rec !== "object") return rec;
  const history = Array.isArray(rec.history) ? [...rec.history] : [];
  if (history.length === 0 && recHasData(rec)) {
    history.push({ date: rec.date || "", score: rec.score ?? null, at: new Date().toISOString() });
  }
  if (history.length) rec.history = history;
  return rec;
}

function appendRecordHistory(cur, merged) {
  const prevDate = cur?.date || "";
  const prevScore = cur?.score ?? null;
  const nextDate = merged?.date || "";
  const nextScore = merged?.score ?? null;
  if (prevDate === nextDate && prevScore === nextScore) return merged;
  const history = Array.isArray(cur?.history) ? [...cur.history] : [];
  if (history.length === 0 && recHasData(cur)) {
    history.push({ date: prevDate, score: prevScore, at: new Date().toISOString() });
  }
  history.push({ date: nextDate, score: nextScore, at: new Date().toISOString() });
  merged.history = history;
  return merged;
}

function getLastRecordHistory(rec) {
  const history = Array.isArray(rec?.history) ? rec.history.filter(recHasData) : [];
  if (history.length <= 1) return null;
  return history[history.length - 2];
}

function getUserAccount(state, authUser) {
  if (!state?.users || !authUser) return null;
  const normalizedEmail = authUser.email?.toLowerCase();
  return (
    state.users.find((user) => {
      if (authUser.id && user.id && user.id === authUser.id) return true;
      return normalizedEmail && user.email?.toLowerCase() === normalizedEmail;
    }) || null
  );
}

function getAssignedPersonIds(state, authUser) {
  if (!state || !authUser || authUser.role === "admin") return [];
  const account = getUserAccount(state, authUser);
  if (!account) return [];
  return Array.isArray(account.personIds) ? account.personIds : [];
}

function isPersonVisibleToUser(person, state, authUser) {
  if (!person || !authUser || authUser.role === "admin") return true;
  const assignedIds = getAssignedPersonIds(state, authUser);
  if (!assignedIds.length) return false;
  return assignedIds.includes(person.id);
}

function canTakeQuiz(rec) {
  if (!rec || typeof rec !== "object") return true;
  const hasPendingWrittenAnswer =
    !rec.reviewed &&
    Array.isArray(rec.answers) &&
    rec.answers.some((answer) => answer.requiresReview || answer.type === "text");
  return !hasPendingWrittenAnswer;
}

/* ───────────────────────── Status logic ───────────────────────── */
function cellStatus(comp, rec, threshold) {
  if (!comp.scored) {
    return rec && rec.date ? "done" : "empty";
  }
  if (!rec || rec.score === null || rec.score === undefined || rec.score === "") return "empty";
  const passThreshold = comp.passThreshold ?? threshold;
  return Number(rec.score) >= passThreshold ? "pass" : "fail";
}

const STATUS_STYLE = {
  pass: "bg-emerald-100 text-emerald-800 border-emerald-200",
  fail: "bg-rose-100 text-rose-800 border-rose-200",
  done: "bg-sky-100 text-sky-800 border-sky-200",
  empty: "bg-slate-50 text-slate-400 border-slate-200",
};

/* readable text colour against an arbitrary site colour */
function textOn(hex) {
  if (!hex) return "#0f172a";
  const c = hex.replace("#", "");
  const r = parseInt(c.slice(0, 2), 16);
  const g = parseInt(c.slice(2, 4), 16);
  const b = parseInt(c.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.6 ? "#0f172a" : "#ffffff";
}

/* ───────────────────────── Small UI pieces ───────────────────────── */
function Swatch({ color, size = 14 }) {
  return (
    <span
      className="inline-block rounded-sm border border-slate-300 shrink-0"
      style={{ width: size, height: size, backgroundColor: color }}
    />
  );
}

function AccessEmptyState({ title, message }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-8 text-center text-sm text-slate-500">
      <p className="font-semibold text-slate-700">{title}</p>
      <p className="mt-2">{message}</p>
    </div>
  );
}

function ProgressBar({ value }) {
  return (
    <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
      <div
        className="h-full rounded-full bg-emerald-500 transition-all"
        style={{ width: `${Math.round(value * 100)}%` }}
      />
    </div>
  );
}

function Modal({ title, onClose, children, wide, scrollable = false }) {
  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 ${scrollable ? "overflow-y-auto" : ""}`}
      onClick={onClose}
    >
      <div
        className={`bg-white rounded-xl shadow-xl border border-slate-200 w-full ${wide ? "max-w-2xl" : "max-w-md"} ${scrollable ? "flex max-h-[calc(100vh-2rem)] flex-col overflow-hidden" : ""}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between px-5 py-3 border-b border-slate-100">
          <h3 className="font-semibold text-slate-800">{title}</h3>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 text-xl leading-none px-1"
            aria-label="Close"
          >
            ×
          </button>
        </div>
        <div className={`p-5 ${scrollable ? "min-h-0 flex-1 overflow-y-auto" : ""}`}>{children}</div>
      </div>
    </div>
  );
}

const btn =
  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors";
const btnPrimary = `${btn} bg-slate-900 text-white hover:bg-slate-700`;
const btnGhost = `${btn} text-slate-600 hover:bg-slate-100`;
const btnDanger = `${btn} text-rose-600 hover:bg-rose-50`;
const input =
  "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-400";

/* ───────────────────────── Main App ───────────────────────── */
export default function App() {
  const [state, setState] = useState(null);
  const [stateLoadError, setStateLoadError] = useState("");
  const stateRef = useRef(state);
  stateRef.current = state;
  const [view, setView] = useState("sites");
  const [selectedSite, setSelectedSite] = useState(null);
  const [saveStatus, setSaveStatus] = useState("idle"); // idle | saving | saved | local
  const [authUser, setAuthUser] = useState(null); // { id, email, role }
  const [authError, setAuthError] = useState("");
  const [authChecking, setAuthChecking] = useState(true);
  const [passwordRecovery, setPasswordRecovery] = useState(isPasswordRecoveryRedirect);
  const passwordRecoveryPending = useRef(isPasswordRecoveryRedirect);
  const saveTimer = useRef(null);
  const fileInput = useRef(null);
  const isDirty = useRef(false);

  // local password hashing helper
  const hashPassword = async (pwd) => {
    if (!pwd) return "";
    const enc = new TextEncoder();
    const data = enc.encode(pwd);
    const hash = await crypto.subtle.digest("SHA-256", data);
    const arr = Array.from(new Uint8Array(hash));
    return arr.map((b) => b.toString(16).padStart(2, "0")).join("");
  };

  const upsertLocalUser = useCallback((email, role, hashValue, id) => {
    setState((prev) => {
      const next = structuredClone(prev || buildSeed());
      const normalizedEmail = email.toLowerCase();
      const existing = next.users?.find((u) => u.email === normalizedEmail);
      if (existing) {
        existing.role = role;
        existing.personIds = Array.isArray(existing.personIds) ? existing.personIds : [];
        if (hashValue) existing.hash = hashValue;
        if (id) existing.id = id;
      } else {
        next.users = next.users || [];
        next.users.push({ id, email: normalizedEmail, role, hash: hashValue || "", personIds: [] });
      }
      return next;
    });
  }, []);

  const syncAuthUser = useCallback(async (sessionUser, profileRole = "team") => {
    if (!sessionUser) {
      setAuthUser(null);
      return;
    }
    const normalizedEmail = sessionUser.email?.toLowerCase() || "";
    const savedAccount = stateRef.current?.users?.find((user) =>
      (sessionUser.id && user.id === sessionUser.id) ||
      user.email?.toLowerCase() === normalizedEmail
    );
    const resolvedRole = savedAccount?.role === "admin" ? "admin" : savedAccount ? "team" : profileRole;
    const nextUser = { id: sessionUser.id, email: normalizedEmail, role: resolvedRole };
    setAuthUser(nextUser);
    upsertLocalUser(normalizedEmail, resolvedRole, "", sessionUser.id);
  }, [upsertLocalUser]);

  const signUpLocal = async (email, password, requestedRole = "team") => {
    const h = await hashPassword(password);
    let role = requestedRole === "admin" ? "admin" : "team";
    setState((prev) => {
      const next = structuredClone(prev || buildSeed());
      const exists = next.users?.some((u) => u.email === email.toLowerCase());
      if (exists) throw new Error("User already exists");
      role = next.users && next.users.length === 0 ? "admin" : requestedRole === "admin" ? "admin" : "team";
      next.users = next.users || [];
      next.users.push({ email: email.toLowerCase(), hash: h, role, personIds: [] });
      return next;
    });
    setAuthUser({ email: email.toLowerCase(), role });
  };

  const signInLocal = async (email, password) => {
    const h = await hashPassword(password);
    const user = state?.users?.find((u) => u.email === email.toLowerCase());
    if (!user || user.hash !== h) throw new Error("Invalid credentials");
    setAuthUser({ id: user.id, email: user.email, role: user.role });
  };

  const createAccount = useCallback(async (email, password, role = "team") => {
    const normalizedEmail = email.toLowerCase();
    const resolvedRole = role === "admin" ? "admin" : "team";

    if (!supabase) {
      await signUpLocal(normalizedEmail, password, resolvedRole);
      return;
    }

    const { data, error } = await supabase.auth.signUp({
      email: normalizedEmail,
      password,
      options: {
        emailRedirectTo: typeof window !== "undefined" ? window.location.origin : undefined,
      },
    });

    if (error) throw error;

    const createdUser = data.user;

    if (createdUser) {
      try {
        await supabase.from("app_users").upsert({ id: createdUser.id, email: normalizedEmail, role: resolvedRole }, { onConflict: "id" });
      } catch (profileError) {
        console.warn("Unable to write app_users profile", profileError);
      }
      if (data.session?.user) {
        await syncAuthUser(data.session.user, resolvedRole);
      } else {
        upsertLocalUser(normalizedEmail, resolvedRole, "", createdUser.id);
      }
    }
  }, [syncAuthUser, upsertLocalUser]);

  const createUserFromAdmin = useCallback(async (email, password, role = "team") => {
    if (!supabase) {
      const normalizedEmail = email.toLowerCase();
      if (state?.users?.some((user) => user.email === normalizedEmail)) {
        throw new Error("User already exists");
      }
      const hash = await hashPassword(password);
      upsertLocalUser(normalizedEmail, role === "admin" ? "admin" : "team", hash, "");
      return;
    }

    await createAccount(email, password, role);
    const normalizedEmail = email.toLowerCase();
    upsertLocalUser(normalizedEmail, role === "admin" ? "admin" : "team", "", "");
  }, [createAccount, hashPassword, state, upsertLocalUser]);

  const signIn = useCallback(async (email, password) => {
    const normalizedEmail = email.toLowerCase();
    if (!supabase) {
      await signInLocal(normalizedEmail, password);
      return;
    }

    const { data, error } = await supabase.auth.signInWithPassword({ email: normalizedEmail, password });
    if (error) throw error;

    const profileResult = await supabase.from("app_users").select("email, role").eq("id", data.user.id).maybeSingle();
    const role = profileResult.data?.role === "admin" ? "admin" : "team";
    await syncAuthUser(data.user, role);
  }, [syncAuthUser]);

  const requestPasswordReset = useCallback(async (email) => {
    if (!supabase) {
      throw new Error("Password reset requires Supabase authentication.");
    }
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) throw new Error("Enter your email address.");

    const emailRedirectTo = `${window.location.origin}${import.meta.env.BASE_URL || "/"}`;
    const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
      redirectTo: emailRedirectTo,
    });
    if (error) throw error;
  }, []);

  const updatePassword = useCallback(async (password) => {
    if (!supabase) throw new Error("Password reset requires Supabase authentication.");
    if (!password) throw new Error("Enter a new password.");

    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    await supabase.auth.signOut();
    passwordRecoveryPending.current = false;
    setPasswordRecovery(false);
  }, []);

  const signOut = useCallback(async () => {
    if (supabase) {
      await supabase.auth.signOut();
    }
    setAuthUser(null);
  }, []);

  const applyLoadedState = useCallback((loaded) => {
    const s = normalize(loaded || buildSeed());
    setStateLoadError("");
    setState((prev) => {
      const prevJson = JSON.stringify(prev);
      const nextJson = JSON.stringify(s);
      return prevJson === nextJson ? prev : s;
    });
    setSelectedSite((prev) => prev ?? s.sites[0]?.id ?? null);
  }, []);

  // load once
  useEffect(() => {
    let alive = true;
    loadState()
      .then((loaded) => {
        if (!alive) return;
        applyLoadedState(loaded);
      })
      .catch((error) => {
        console.warn("Failed to load tracker state", error);
        if (!alive) return;
        setStateLoadError("Saved tracker data could not be loaded. No default data was loaded or saved. Restore or reconnect the Supabase state before continuing.");
      });
    return () => {
      alive = false;
    };
  }, [applyLoadedState]);

  useEffect(() => {
    let mounted = true;
    const initAuth = async () => {
      if (!supabase) {
        setAuthChecking(false);
        return;
      }

      if (passwordRecoveryPending.current) setPasswordRecovery(true);

      try {
        const { data } = await supabase.auth.getSession();
        if (!mounted) return;
        if (data.session?.user && !passwordRecoveryPending.current) {
          const profileResult = await supabase.from("app_users").select("email, role").eq("id", data.session.user.id).maybeSingle();
          const role = profileResult.data?.role === "admin" ? "admin" : "team";
          await syncAuthUser(data.session.user, role);
        }
      } catch (error) {
        console.warn("Auth initialization failed", error);
      } finally {
        if (mounted) setAuthChecking(false);
      }
    };

    initAuth();

    const authListener = supabase
      ? supabase.auth.onAuthStateChange((event, session) => {
          if (!mounted) return;
          if (event === "PASSWORD_RECOVERY") {
            passwordRecoveryPending.current = true;
            setPasswordRecovery(true);
            setAuthUser(null);
            return;
          }
          if (passwordRecoveryPending.current) return;
          if (session?.user) {
            window.setTimeout(async () => {
              if (!mounted || passwordRecoveryPending.current) return;
              const profileResult = await supabase.from("app_users").select("email, role").eq("id", session.user.id).maybeSingle();
              if (!mounted || passwordRecoveryPending.current) return;
              const role = profileResult.data?.role === "admin" ? "admin" : "team";
              await syncAuthUser(session.user, role);
            }, 0);
          } else {
            setAuthUser(null);
          }
        })
      : null;

    return () => {
      mounted = false;
      authListener?.data?.subscription?.unsubscribe?.();
    };
  }, [syncAuthUser]);
  // stay in sync with Supabase updates from other browsers/tabs
  useEffect(() => {
    if (!supabase) return undefined;

    const channel = supabase.channel("tracker-sync");
    channel.on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "tracker_state",
        filter: `key=eq.${STORAGE_KEY}`,
      },
      () => {
        if (isDirty.current) return;
        loadState()
          .then((loaded) => applyLoadedState(loaded))
          .catch((error) => {
            console.warn("Tracker state refresh failed; keeping the last loaded state.", error);
          });
      }
    );

    channel.subscribe();

    const intervalId = window.setInterval(() => {
      if (isDirty.current) return;
      loadState()
        .then((loaded) => applyLoadedState(loaded))
        .catch((error) => {
          console.warn("Tracker state refresh failed; keeping the last loaded state.", error);
        });
    }, 2000);

    return () => {
      supabase.removeChannel(channel);
      window.clearInterval(intervalId);
    };
  }, [applyLoadedState]);

// debounced save on change
  useEffect(() => {
    if (!state) return;
    isDirty.current = true;
    setSaveStatus("saving");
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      const ok = await persistState(state);
      setSaveStatus(ok ? "saved" : "local");
      isDirty.current = false;
    }, 500);
    return () => saveTimer.current && clearTimeout(saveTimer.current);
  }, [state]);

  const threshold = state?.settings?.passThreshold ?? 80;
  const account = getUserAccount(state, authUser);
  const isAdmin = account
    ? account.role === "admin"
    : authUser?.role === "admin" || (!state?.users?.length && Boolean(authUser));
  const visiblePeople = useMemo(() => {
    if (!state?.people) return [];
    if (isAdmin) return state.people;
    return state.people.filter((person) => isPersonVisibleToUser(person, state, authUser));
  }, [authUser, isAdmin, state]);

  /* ── derived stats ── */
  const stats = useMemo(() => {
    if (!state) return null;
    const { sites, people, records } = state;
    const personSites = {}; // personId -> count trained
    const personLast = {}; // personId -> last iso
    const personScoreAverages = {};
    const siteScoreAverages = {};
    const quizScoreAverages = {};
    const quizNames = {};
    let totalScored = 0;
    let totalPassed = 0;

    const sitePct = {};
    sites.forEach((site) => {
      const scored = site.components.filter((c) => c.scored);
      let cells = 0,
        passed = 0;
      const siteScores = [];
      people.forEach((p) => {
        scored.forEach((c) => {
          cells++;
          totalScored++;
          const r = records[key(site.id, p.id, c.id)];
          if (cellStatus(c, r, threshold) === "pass") {
            passed++;
            totalPassed++;
          }
          if (r && r.score !== null && r.score !== undefined && r.score !== "") {
            siteScores.push(Number(r.score));
          }
        });
        const tr = records[key(site.id, p.id, "trained")];
        if (tr && tr.date) {
          personSites[p.id] = (personSites[p.id] || 0) + 1;
          if (!personLast[p.id] || tr.date > personLast[p.id]) personLast[p.id] = tr.date;
        }
      });
      sitePct[site.id] = cells ? passed / cells : 0;
      siteScoreAverages[site.id] = siteScores.length
        ? siteScores.reduce((sum, value) => sum + value, 0) / siteScores.length
        : null;
    });

    const personPct = {};
    people.forEach((p) => {
      let cells = 0,
        passed = 0;
      const personScores = [];
      sites.forEach((site) => {
        site.components
          .filter((c) => c.scored)
          .forEach((c) => {
            cells++;
            const r = records[key(site.id, p.id, c.id)];
            if (cellStatus(c, r, threshold) === "pass") passed++;
            if (r && r.score !== null && r.score !== undefined && r.score !== "") {
              personScores.push(Number(r.score));
            }
          });
      });
      personPct[p.id] = cells ? passed / cells : 0;
      personScoreAverages[p.id] = personScores.length
        ? personScores.reduce((sum, value) => sum + value, 0) / personScores.length
        : null;
    });

    sites.forEach((site) => {
      site.components.forEach((component) => {
        if (!component.scored) return;
        quizNames[component.id] = component.name;
      });
    });

    sites.forEach((site) => {
      const scored = site.components.filter((c) => c.scored);
      scored.forEach((component) => {
        const values = quizScoreAverages[component.id] || [];
        people.forEach((p) => {
          const r = records[key(site.id, p.id, component.id)];
          if (r && r.score !== null && r.score !== undefined && r.score !== "") {
            values.push(Number(r.score));
          }
        });
        quizScoreAverages[component.id] = values;
      });
    });

    Object.entries(quizScoreAverages).forEach(([quizId, values]) => {
      quizScoreAverages[quizId] = values.length
        ? values.reduce((sum, value) => sum + value, 0) / values.length
        : null;
    });

    return {
      sitePct,
      personPct,
      personSites,
      personLast,
      personScoreAverages,
      siteScoreAverages,
      quizScoreAverages,
      quizNames,
      overall: totalScored ? totalPassed / totalScored : 0,
      totalScored,
      totalPassed,
    };
  }, [state, threshold]);

  /* ── mutators ── */
  const update = useCallback((fn) => {
    setState((prev) => {
      const next = structuredClone(prev);
      fn(next);
      return next;
    });
  }, []);

  const setRecord = (siteId, personId, compId, patch) =>
    update((d) => {
      const person = d.people.find((p) => p.id === personId);
      if (!isAdmin && !isPersonVisibleToUser(person, d, authUser)) return;

      const k = key(siteId, personId, compId);
      const cur = d.records[k] || { date: "", score: null };
      const merged = appendRecordHistory(cur, { ...cur, ...patch });
      if (!merged.date && (merged.score === null || merged.score === "")) delete d.records[k];
      else d.records[k] = merged;

      if (compId !== "trained") {
        const affectedSites = d.sites.filter((site) => site.components.some((c) => c.id === compId));
        affectedSites.forEach((site) => {
          let latestDate = "";
          site.components.forEach((component) => {
            if (component.id === "trained") return;
            const rec = d.records[key(site.id, personId, component.id)] || {};
            if (rec.date && (!latestDate || rec.date > latestDate)) latestDate = rec.date;
          });

          const trainingKey = key(site.id, personId, "trained");
          if (latestDate) {
            d.records[trainingKey] = { ...(d.records[trainingKey] || { date: "", score: null }), date: latestDate, score: null };
          } else {
            delete d.records[trainingKey];
          }
        });
      }
    });

  const exportJSON = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "site-training-tracker.json";
    a.click();
    URL.revokeObjectURL(url);
  };
  const importJSON = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const obj = JSON.parse(reader.result);
        if (obj.sites && obj.people) {
          const s = normalize(obj);
          setState(s);
          setSelectedSite(s.sites[0]?.id ?? null);
        }
      } catch (_) {
        /* ignore bad file */
      }
    };
    reader.readAsText(f);
    e.target.value = "";
  };

  if (!authUser && !authChecking) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4 py-8">
        <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 shadow-lg p-8 text-slate-800">
          <div className="mb-6 text-center">
            <img src={logoMoffett} alt="Moffett logo" className="mx-auto mb-4 h-14 w-auto" />
            <h1 className="text-2xl font-semibold">{passwordRecovery ? "Reset your password" : "Sign in or create account"}</h1>
            <p className="mt-2 text-sm text-slate-500">
              {passwordRecovery ? "Enter a new password for your account." : "Use your work email and password to access the tracker."}
            </p>
          </div>
          <AuthForm
            onSignIn={async (email, pass) => {
              try {
                await signIn(email, pass);
                setAuthError("");
              } catch (e) {
                setAuthError(e.message || String(e));
              }
            }}
            onSignUp={async (email, pass) => {
              try {
                await createAccount(email, pass, "team");
                setAuthError("Account created. Please sign in after confirmation if needed.");
              } catch (e) {
                setAuthError(e.message || String(e));
              }
            }}
            onForgotPassword={async (email) => {
              setAuthError("");
              await requestPasswordReset(email);
            }}
            onUpdatePassword={async (password) => {
              await updatePassword(password);
              setAuthError("Password updated. Please sign in.");
            }}
            passwordRecovery={passwordRecovery}
          />
          {authError && <p className="text-sm text-rose-600 mt-2">{authError}</p>}
        </div>
      </div>
    );
  }

  if (!state || !stats) {
    return (
      <div className={`mx-auto mt-12 max-w-xl rounded-xl border p-6 text-sm ${stateLoadError ? "border-rose-200 bg-rose-50 text-rose-800" : "border-slate-200 bg-white text-slate-500"}`} role={stateLoadError ? "alert" : undefined}>
        {stateLoadError || "Loading tracker…"}
      </div>
    );
  }

  const saveLabel = {
    idle: "",
    saving: "Saving…",
    saved: "Saved",
    local: "Session only",
  }[saveStatus];

  return (
    <div className="font-sans text-slate-800 bg-slate-50 min-h-screen">
      {/* Header */}
      <header className="bg-slate-900 text-white">
        <div className="px-5 py-3 flex items-center gap-4 flex-wrap">
          <div className="flex items-center gap-2.5">
            <img src={logoMoffettDark} alt="Moffett logo" className="h-8 w-auto" />
            <div>
              <h1 className="text-base font-semibold leading-tight">Site Training Tracker</h1>
              <p className="text-xs text-slate-400 leading-tight">
                Quiz scores &amp; training dates by site
              </p>
            </div>
          </div>
          <nav className="flex gap-1 ml-2">
            {(
              isAdmin
                ? [
                  ["tracking", "Tracking"],
                    ["sites", "Sites"],
                    ["quizzes", "Quizzes"],
                    ["people", "People"],
                    ["accounts", "Accounts"],
                    ["stages", "Stages"],
                    ["overview", "Overview"],
                  ]
                : [["tracking", "Tracking"], ["sites", "Sites"]]
            ).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setView(id)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                  view === id ? "bg-white text-slate-900" : "text-slate-300 hover:bg-slate-800"
                }`}
              >
                {label}
              </button>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            {saveLabel && (
              <span className="text-xs text-slate-400 flex items-center gap-1">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    saveStatus === "saving" ? "bg-amber-400" : saveStatus === "local" ? "bg-slate-500" : "bg-emerald-400"
                  }`}
                />
                {saveLabel}
              </span>
            )}
            {isAdmin && (
              <>
                <button onClick={exportJSON} className="text-xs text-slate-300 hover:text-white">
                  Export
                </button>
                <button onClick={() => fileInput.current?.click()} className="text-xs text-slate-300 hover:text-white">
                  Import
                </button>
              </>
            )}
            {authUser && (
              <div className="flex items-center gap-2 rounded-full bg-slate-800/80 px-3 py-1.5 text-xs text-slate-200 ml-4">
                <span className="font-medium">{authUser.email}</span>
                <span className={`rounded-full px-2 py-0.5 ${isAdmin ? "bg-emerald-500/20 text-emerald-300" : "bg-sky-500/20 text-sky-300"}`}>
                  {isAdmin ? "Admin" : "Team"}
                </span>
                <button className="ml-1 text-rose-200 hover:text-rose-100" onClick={signOut}>Sign out</button>
              </div>
            )}
            <input
              ref={fileInput}
              type="file"
              accept="application/json"
              onChange={importJSON}
              className="hidden"
            />
          </div>
        </div>
      </header>

      <main className="p-5">
        {view === "tracking" && (
          <TrackingView
            state={state}
            people={visiblePeople}
            update={update}
            isAdmin={isAdmin}
          />
        )}
        {view === "sites" && (
          <SitesView
            state={state}
            stats={stats}
            threshold={threshold}
            selectedSite={selectedSite}
            setSelectedSite={setSelectedSite}
            update={update}
            setRecord={setRecord}
            isAdmin={isAdmin}
            authUser={authUser}
          />
        )}
        {view === "quizzes" && (
          <QuizzesView state={state} update={update} isAdmin={isAdmin} />
        )}
        {view === "people" && isAdmin && (
          <PeopleView state={state} stats={stats} update={update} />
        )}
        {view === "accounts" && isAdmin && (
          <AccountsView
            state={state}
            update={update}
            authUser={authUser}
            createUser={createUserFromAdmin}
          />
        )}
        {view === "stages" && isAdmin && (
          <StagesView state={state} update={update} />
        )}
        {view === "overview" && isAdmin && (
          <OverviewView
            state={state}
            stats={stats}
            threshold={threshold}
            update={update}
            onResetSeed={() => {
              const s = buildSeed();
              setState(s);
              setSelectedSite(s.sites[0]?.id ?? null);
            }}
          />
        )}
      </main>
    </div>
  );
}

/* ───────────────────────── Sites View ───────────────────────── */
function SitesView({ state, stats, threshold, selectedSite, setSelectedSite, update, setRecord, isAdmin, authUser }) {
  const [search, setSearch] = useState("");
  const [siteModal, setSiteModal] = useState(null); // {mode:'add'|'edit', site}
  const [cellEdit, setCellEdit] = useState(null); // {siteId, personId, comp}
  const [quizPending, setQuizPending] = useState(null); // {siteId, personId, comp}
  const [quizSession, setQuizSession] = useState(null); // {siteId, personId, comp}
  const [addComp, setAddComp] = useState(false);
  const [personModal, setPersonModal] = useState(null); // {mode:'add'}
  const [historyEdit, setHistoryEdit] = useState(null); // {siteId, personId, comp}

  {historyEdit && (
  <HistoryModal
    state={state}
    edit={historyEdit}
    threshold={threshold}
    onClose={() => setHistoryEdit(null)}
  />
)}
  const visiblePeople = useMemo(() => {
    if (!state?.people) return [];
    if (isAdmin) return state.people;
    return state.people.filter((person) => isPersonVisibleToUser(person, state, authUser));
  }, [authUser, isAdmin, state]);
  const showAccessMessage = !isAdmin && visiblePeople.length === 0;

  const site = state.sites.find((s) => s.id === selectedSite) || null;
  const filtered = state.sites.filter((s) =>
    s.name.toLowerCase().includes(search.toLowerCase())
  );
  
  // Group sites by stage
  const grouped = filtered.reduce((acc, s) => {
    const stageId = s.stageId || "uncategorized";
    if (!acc[stageId]) acc[stageId] = [];
    acc[stageId].push(s);
    return acc;
  }, {});
  
  // Sort stages in order
  const stages = state.stages || [];
  const stageOrder = stages.map((st) => st.id);
  const sortedStages = Object.keys(grouped).sort((a, b) => {
    const aIdx = stageOrder.indexOf(a);
    const bIdx = stageOrder.indexOf(b);
    return (aIdx === -1 ? Infinity : aIdx) - (bIdx === -1 ? Infinity : bIdx);
  });

  return (
    <div className="flex gap-5 items-start flex-col lg:flex-row">
      {/* Site list */}
      <aside className="w-full lg:w-72 shrink-0 bg-white rounded-xl border border-slate-200">
        <div className="p-3 border-b border-slate-100 space-y-2">
          <input
            className={input}
            placeholder="Search sites"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {isAdmin && (
            <button className={`${btnPrimary} w-full justify-center`} onClick={() => setSiteModal({ mode: "add" })}>
              + Add site
            </button>
          )}
        </div>
        <ul className="max-h-[70vh] overflow-y-auto py-1">
          {sortedStages.map((stageId) => {
            const stage = stages.find((st) => st.id === stageId);
            const stageName = stage?.name || "Uncategorized";
            return (
              <li key={stageId}>
                <div className="px-3 py-2 text-xs font-semibold text-slate-600 bg-slate-50 sticky top-0 z-10">
                  {stageName}
                </div>
                <ul>
                  {grouped[stageId].map((s) => {
                    const pct = stats.sitePct[s.id] ?? 0;
                    const active = s.id === selectedSite;
                    return (
                      <li key={s.id}>
                        <button
                          onClick={() => setSelectedSite(s.id)}
                          className={`w-full text-left px-3 py-2 flex items-center gap-2.5 ${
                            active ? "bg-slate-100" : "hover:bg-slate-50"
                          }`}
                        >
                          <Swatch color={s.color} />
                          <span className="flex-1 min-w-0">
                            <span className="block text-sm font-medium truncate">{s.name}</span>
                            <span className="mt-1 block">
                              <ProgressBar value={pct} />
                            </span>
                          </span>
                          <span className="text-xs text-slate-400 tabular-nums">{Math.round(pct * 100)}%</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ul>
      </aside>

      {/* Site detail */}
      <section className="flex-1 min-w-0 bg-white rounded-xl border border-slate-200">
        {showAccessMessage ? (
          <AccessEmptyState
            title="No people assigned to your account yet"
            message="Ask an admin to assign people to your account so your training data appears here."
          />
        ) : !site ? (
          <div className="p-10 text-center text-slate-400 text-sm">Select a site to view its quizzes.</div>
        ) : (
          <>
              <div
                className="px-5 py-4 rounded-t-xl flex items-center gap-3"
                style={{ backgroundColor: site.color, color: textOn(site.color) }}
              >
              <div className="flex-1 min-w-0">
                <h2 className="text-lg font-bold truncate">{site.name}</h2>
                {site.stageId && (
                  <p className="text-xs opacity-80">
                    {state.stages?.find((st) => st.id === site.stageId)?.name || site.stageId}
                  </p>
                )}
              </div>
              {isAdmin && (
                <div className="flex items-center gap-2">
                  <button
                    className="rounded-lg border border-white/70 bg-white/90 px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-white"
                    onClick={() => setPersonModal({ mode: "add" })}
                  >
                    + Add person
                  </button>
                  <button
                    className="rounded-lg px-3 py-1.5 text-sm font-medium bg-white/80 text-slate-800 hover:bg-white"
                    onClick={() => setSiteModal({ mode: "edit", site })}
                  >
                    Edit
                  </button>
                </div>
              )}
            </div>

            {/* component chips */}
              <div className="px-5 py-3 border-b border-slate-100 flex items-center gap-2 flex-wrap">
              {site.components.map((c) => (
                <span
                  key={c.id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-600"
                >
                  {c.name}
                  {c.id !== "trained" && c.id !== "retraining" && (
                      isAdmin ? (
                        <button
                          className="text-slate-400 hover:text-rose-500"
                          title="Remove from site"
                          onClick={() =>
                            update((d) => {
                              const tgt = d.sites.find((x) => x.id === site.id);
                              tgt.components = tgt.components.filter((x) => x.id !== c.id);
                            })
                          }
                        >
                          ×
                        </button>
                      ) : null
                  )}
                </span>
              ))}
              {isAdmin && (
                <button className={`${btnGhost} text-xs px-2 py-1`} onClick={() => setAddComp(true)}>
                  + Component
                </button>
              )}
            </div>

            {/* matrix */}
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="text-slate-500">
                    <th className="sticky left-0 z-10 bg-white text-left font-medium px-4 py-2 border-b border-slate-100 min-w-40">
                      Person
                    </th>
                    {site.components.map((c) => (
                      <th
                        key={c.id}
                        className="text-left font-medium px-3 py-2 border-b border-slate-100 whitespace-nowrap"
                      >
                        {c.name}
                        {c.scored && (
                          <span className="ml-1 text-slate-300 font-normal">·score</span>
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visiblePeople.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/60">
                      <td className="sticky left-0 z-10 bg-white px-4 py-2 border-b border-slate-50">
                        <div className="font-medium">{p.name}</div>
                        {p.trainer && (
                          <div className="text-xs text-slate-400">{p.trainer}</div>
                        )}
                      </td>
                      {site.components.map((c) => {
                        const rec = c.id === "retraining"
                          ? { date: getRetrainingDate(state.records[key(site.id, p.id, "trained")]?.date || "") }
                          : state.records[key(site.id, p.id, c.id)] || {};
                        const st = cellStatus(c, rec, threshold);
                        const lastHistory = c.scored ? getLastRecordHistory(rec) : null;
                        const needsManualReview = !rec.reviewed &&
                          Array.isArray(rec.answers) &&
                          rec.answers.some((answer) => answer.requiresReview || answer.type === "text");
                        return (
                          <td key={c.id} className="px-3 py-2 border-b border-slate-50">
                            {c.id === "retraining" ? (
                              <div className={`w-full rounded-md border px-2 py-1.5 text-xs leading-tight min-w-24 ${STATUS_STYLE[st]}`}>
                                {rec.date ? (
                                  <span className="font-medium tabular-nums">{fmtDate(rec.date)}</span>
                                ) : (
                                  <span className="opacity-60">—</span>
                                )}
                              </div>
                            ) : (
                              <div className="flex items-center gap-2">
                                <button
                                  onClick={() => isAdmin && setCellEdit({ siteId: site.id, personId: p.id, comp: c })}
                                  className={`flex-1 text-left rounded-md border px-2 py-1.5 text-xs leading-tight min-w-24 ${STATUS_STYLE[st]} hover:brightness-95`}
                                >
                                  {c.scored ? (
                                    rec && rec.score !== null && rec.score !== undefined && rec.score !== "" ? (
                                      <>
                                        <span className="font-semibold tabular-nums">{rec.score}%</span>
                                        {rec.date && (
                                          <span className="block opacity-70 tabular-nums">{fmtDate(rec.date)}</span>
                                        )}
                                        {lastHistory && (
                                          <span className="block mt-1 text-[11px] text-slate-500">
                                            Last: {lastHistory.score}% · {fmtDate(lastHistory.date)}
                                          </span>
                                        )}
                                      </>
                                    ) : (
                                      needsManualReview && isAdmin ? (
                                        <span className="font-medium text-amber-800">Review answers</span>
                                      ) : (
                                        <span className="opacity-60">—</span>
                                      )
                                    )
                                  ) : rec && rec.date ? (
                                    <span className="font-medium tabular-nums">{fmtDate(rec.date)}</span>
                                  ) : (
                                    <span className="opacity-60">—</span>
                                  )}
                                </button>
                                {c.scored && !isAdmin && (() => {
                                  const canTake = canTakeQuiz(rec);
                                  return (
                                    <button
                                      className={`rounded px-2 py-1 text-xs ${canTake ? "bg-emerald-600 text-white hover:bg-emerald-500" : "bg-slate-200 text-slate-500 cursor-not-allowed"}`}
                                      onClick={() => canTake && setQuizPending({ siteId: site.id, personId: p.id, comp: c })}
                                      disabled={!canTake}
                                      title={canTake ? "Start quiz" : rec?.reviewed ? "Reviewed" : "Already completed and awaiting review"}
                                    >
                                      {canTake ? "Take" : rec?.reviewed ? "Reviewed" : "Pending"}
                                    </button>
                                  );
                                })()}
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {personModal && (
        <PersonModal
          mode={personModal.mode}
          person={personModal.person}
          onClose={() => setPersonModal(null)}
          onSave={(data) => {
            update((d) => d.people.push({ id: uid(), name: data.name || "New person", trainer: data.trainer }));
            setPersonModal(null);
          }}
          onDelete={null}
        />
      )}

      {siteModal && (
        <SiteModal
          mode={siteModal.mode}
          site={siteModal.site}
          stages={state?.stages || []}
          onClose={() => setSiteModal(null)}
          onSave={(data) => {
            if (siteModal.mode === "add") {
              const id = uid();
              update((d) =>
                d.sites.push({
                  id,
                  name: data.name || "New Site",
                  color: data.color,
                  stageId: data.stageId,
                  components: [{ ...TRAINED }, { ...RETRAINING }, ...COMMON_QUIZZES.map((c) => ({ ...c }))],
                })
              );
              setSelectedSite(id);
            } else {
              update((d) => {
                const t = d.sites.find((x) => x.id === siteModal.site.id);
                t.name = data.name;
                t.color = data.color;
                t.stageId = data.stageId;
              });
            }
            setSiteModal(null);
          }}
          onDelete={
            siteModal.mode === "edit"
              ? () => {
                  update((d) => {
                    d.sites = d.sites.filter((x) => x.id !== siteModal.site.id);
                    Object.keys(d.records).forEach((k) => {
                      const p = k.split("|");
                      if (p[0] === "T" && p[1] === siteModal.site.id) delete d.records[k];
                    });
                  });
                  setSelectedSite(state.sites[0]?.id ?? null);
                  setSiteModal(null);
                }
              : null
          }
        />
      )}

      {addComp && site && (
        <AddComponentModal
          site={site}
          library={state.library}
          onClose={() => setAddComp(false)}
          onAdd={(comp) => {
            update((d) => {
              if (!d.library.some((c) => c.id === comp.id)) d.library.push({ ...comp });
              const t = d.sites.find((x) => x.id === site.id);
              if (!t.components.some((c) => c.id === comp.id)) t.components.push(comp);
            });
            setAddComp(false);
          }}
        />
      )}

      {cellEdit && (() => {
  const cellRec = state.records[key(cellEdit.siteId, cellEdit.personId, cellEdit.comp.id)];
  const hasAnswers = Array.isArray(cellRec?.answers) && cellRec.answers.length > 0;

  return hasAnswers ? (
    <QuizReviewModal
  state={state}
  edit={cellEdit}
  threshold={threshold}
  onClose={() => setCellEdit(null)}
  onSave={(patch) => {
    setRecord(cellEdit.siteId, cellEdit.personId, cellEdit.comp.id, patch);
    setCellEdit(null);
  }}
  onViewHistory={() => setHistoryEdit(cellEdit)}

    />
  ) : (
    <CellEditModal
      state={state}
      edit={cellEdit}
      threshold={threshold}
      onClose={() => setCellEdit(null)}
      onSave={(patch) => {
        setRecord(cellEdit.siteId, cellEdit.personId, cellEdit.comp.id, patch);
        setCellEdit(null);
      }}
      onClear={() => {
        update((d) => {
          delete d.records[key(cellEdit.siteId, cellEdit.personId, cellEdit.comp.id)];
        });
        setCellEdit(null);
      }}
      onViewHistory={() => setHistoryEdit(cellEdit)}
    />
  );
})()}
      {quizPending && (
        <Modal title="Start quiz" onClose={() => setQuizPending(null)} wide>
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              You are about to start the quiz for <span className="font-semibold">{state.people.find((p) => p.id === quizPending.personId)?.name}</span> at <span className="font-semibold">{state.sites.find((s) => s.id === quizPending.siteId)?.name}</span>.
            </p>
            <p className="text-sm text-slate-600">
              This quiz will launch in fullscreen mode and leaving fullscreen or switching tabs will end the quiz immediately.
            </p>
            {quizPending.comp.timeLimit > 0 ? (
              <p className="text-sm text-slate-600">Time limit: <span className="font-semibold">{quizPending.comp.timeLimit} minute(s)</span>.</p>
            ) : (
              <p className="text-sm text-slate-600">No time limit is set for this quiz.</p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button className={btnGhost} onClick={() => setQuizPending(null)}>Cancel</button>
              <button className={btnPrimary} onClick={() => { setQuizSession(quizPending); setQuizPending(null); }}>
                Start quiz
              </button>
            </div>
          </div>
        </Modal>
      )}
      {quizSession && (
        <QuizPlayer
          site={state.sites.find((s) => s.id === quizSession.siteId)}
          person={state.people.find((p) => p.id === quizSession.personId)}
          comp={quizSession.comp}
          onClose={() => setQuizSession(null)}
          onSave={(patch) => {
            setRecord(quizSession.siteId, quizSession.personId, quizSession.comp.id, patch);
            setQuizSession(null);
          }}
        />
      )}
    </div>
  );
}

const PALETTE = [
  "#FCE4D6", "#F8CBAD", "#D9D9D9", "#9DC3E6", "#E4B7E5",
  "#FFC000", "#7030A0", "#FFFF00", "#92D050", "#000000",
];

function SiteModal({ mode, site, stages, onClose, onSave, onDelete }) {
  const [name, setName] = useState(site?.name ?? "");
  const [color, setColor] = useState(site?.color ?? "#9DC3E6");
  const [stageId, setStageId] = useState(site?.stageId ?? stages[0]?.id ?? "stage1");
  return (
    <Modal title={mode === "add" ? "Add site" : "Edit site"} onClose={onClose}>
      <div className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Site name</label>
          <input className={input} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Stage</label>
          <select
            className={input}
            value={stageId}
            onChange={(e) => setStageId(e.target.value)}
          >
            {stages.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Colour</label>
          <div className="flex items-center gap-2 flex-wrap">
            {PALETTE.map((c) => (
              <button
                key={c}
                onClick={() => setColor(c)}
                className={`h-7 w-7 rounded-md border-2 ${color === c ? "border-slate-900" : "border-slate-200"}`}
                style={{ backgroundColor: c }}
              />
            ))}
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="h-7 w-9 rounded border border-slate-200 bg-white"
            />
          </div>
        </div>
        <div className="flex items-center justify-between pt-1">
          {onDelete ? (
            <button className={btnDanger} onClick={onDelete}>
              Delete site
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button className={btnGhost} onClick={onClose}>
              Cancel
            </button>
            <button className={btnPrimary} onClick={() => onSave({ name, color, stageId })}>
              Save
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function AddComponentModal({ site, library, onClose, onAdd }) {
  const existing = new Set(site.components.map((c) => c.id));
  const available = library.filter((c) => !existing.has(c.id));
  const [customName, setCustomName] = useState("");
  return (
    <Modal title="Add component" onClose={onClose}>
      <div className="space-y-4">
        <div>
          <p className="text-xs font-medium text-slate-500 mb-2">From quiz library</p>
          {available.length === 0 ? (
            <p className="text-sm text-slate-400">All library quizzes already added.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {available.map((c) => (
                <button key={c.id} className={btnGhost} onClick={() => onAdd({ ...c })}>
                  + {c.name}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="border-t border-slate-100 pt-4">
          <p className="text-xs font-medium text-slate-500 mb-2">Custom quiz (unique to this site)</p>
          <div className="flex gap-2">
            <input
              className={input}
              placeholder="Quiz name"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
            />
            <button
              className={btnPrimary}
              disabled={!customName.trim()}
              onClick={() => onAdd({ id: uid(), name: customName.trim(), scored: true })}
            >
              Add
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function QuizReviewModal({ state, edit, threshold, onClose, onSave, onViewHistory }) {
  const rec = state.records[key(edit.siteId, edit.personId, edit.comp.id)] || {};
  const site = state.sites.find((s) => s.id === edit.siteId);
  const person = state.people.find((p) => p.id === edit.personId);
  const passThreshold = edit.comp.passThreshold ?? threshold;
  const answers = rec.answers || [];
  const total = answers.length;

  const [overrides, setOverrides] = useState(() => {
    const o = {};
    answers.forEach((a, i) => {
      o[i] = typeof a.overrideCorrect === "boolean" ? a.overrideCorrect : null;
    });
    return o;
  });
  const [reviewed, setReviewed] = useState(Boolean(rec.reviewed));

  const requiresReview = answers.some((answer) => answer.requiresReview || answer.type === "text");
  const reviewComplete = answers.every((answer, index) =>
    !(answer.requiresReview || answer.type === "text") || typeof overrides[index] === "boolean"
  );
  const correctCount = answers.reduce((sum, a, i) => {
    const effective = overrides[i] === null || overrides[i] === undefined ? a.correct === true : overrides[i];
    return sum + (effective ? 1 : 0);
  }, 0);
  const computedScore = total && reviewComplete ? Math.round((correctCount / total) * 100) : (requiresReview ? null : rec.score);
  const passing = computedScore !== null && computedScore !== undefined && Number(computedScore) >= passThreshold;

  const setOverride = (i, value) => setOverrides((prev) => ({ ...prev, [i]: value }));
  const clearOverride = (i) => setOverrides((prev) => ({ ...prev, [i]: null }));

  const handleSave = () => {
    const updatedAnswers = answers.map((a, i) => ({
      ...a,
      overrideCorrect: overrides[i] === null || overrides[i] === undefined ? undefined : overrides[i],
    }));
    onSave({ score: computedScore, reviewed: reviewed && reviewComplete, answers: updatedAnswers });
  };

  return (
    <Modal title={`Review · ${person.name} — ${edit.comp.name}`} onClose={onClose} wide>
      <div className="mb-4 flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
        <div className="text-sm text-slate-600 flex items-center gap-1.5">
          <Swatch color={site.color} /> {site.name} · attempted {fmtDate(rec.date)}
        </div>
        {computedScore === null || computedScore === undefined ? (
          <span className="rounded bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-800">
            Awaiting manual grading
          </span>
        ) : (
          <span className={`text-xs font-semibold px-2 py-1 rounded ${passing ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"}`}>
            {computedScore}% {passing ? "Pass" : "Below"} (need ≥{passThreshold}%)
          </span>
        )}
      </div>

      {total === 0 ? (
        <p className="text-sm text-slate-400">
          No per-question data was recorded for this attempt (legacy or manually entered score). Use "Edit score" instead.
        </p>
      ) : (
        <div className="space-y-3 max-h-[55vh] overflow-y-auto pr-1">
          {answers.map((a, i) => {
            const effective = overrides[i] === null || overrides[i] === undefined ? a.correct : overrides[i];
            const isOverridden = overrides[i] !== null && overrides[i] !== undefined && overrides[i] !== a.correct;
            const statusStyle = effective === true
              ? "border-emerald-200 bg-emerald-50/40"
              : effective === false
                ? "border-rose-200 bg-rose-50/40"
                : "border-amber-200 bg-amber-50/40";
            return (
              <div key={i} className={`rounded-lg border px-3 py-3 ${statusStyle}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="text-sm font-medium text-slate-800">{i + 1}. {a.text}</div>
                  <span className={`shrink-0 text-xs font-semibold px-2 py-0.5 rounded ${
                    effective === true ? "bg-emerald-100 text-emerald-700" : effective === false ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-800"
                  }`}>
                    {effective === true ? "Correct" : effective === false ? "Incorrect" : "Needs grading"}{isOverridden ? " (overridden)" : ""}
                  </span>
                </div>
                {(a.images?.length > 0 || a.image) && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {(a.images?.length ? a.images : [a.image]).map((src) => (
                      <img key={src} src={src} alt="" className="max-w-xs rounded-lg border border-slate-200" />
                    ))}
                  </div>
                )}
                {a.type === "text" ? (
                  <div className="mt-2 space-y-2">
                    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm whitespace-pre-wrap">
                      {a.response || <span className="italic text-slate-400">No answer provided</span>}
                    </div>
                    {a.answerReference && (
                      <div className="rounded-lg bg-white/70 px-3 py-2 text-xs text-slate-600">
                        <span className="font-semibold">Reference / guidance: </span>{a.answerReference}
                      </div>
                    )}
                    <p className="text-xs text-slate-500">Review the response and mark it correct or incorrect to include it in the score.</p>
                  </div>
                ) : (
                  <div className="mt-2 space-y-1">
                    {(a.options || []).map((option, optionIndex) => {
                      const selected = a.type === "checkboxes"
                        ? (a.selected || []).includes(optionIndex)
                        : optionIndex === a.selected;
                      const correct = a.type === "checkboxes"
                        ? (a.correctIndices || []).includes(optionIndex)
                        : a.type !== "manualChoice" && optionIndex === a.correctIndex;
                      return (
                        <div
                          key={optionIndex}
                          className={`text-xs rounded px-2 py-1 border ${
                            a.type === "manualChoice" && selected
                              ? "border-sky-300 bg-sky-50 text-sky-800"
                              : correct
                              ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                              : selected
                                ? "border-rose-300 bg-rose-50 text-rose-800"
                                : "border-slate-100 text-slate-500"
                          }`}
                        >
                          {option}
                          {correct && <span className="ml-1 font-medium">(correct answer)</span>}
                          {selected && <span className="ml-1 font-medium">(selected)</span>}
                        </div>
                      );
                    })}
                    {((a.type === "checkboxes" && !(a.selected || []).length) || (a.type !== "checkboxes" && a.selected === null)) && (
                      <div className="text-xs italic text-slate-400">No answer selected</div>
                    )}
                  </div>
                )}
                <div className="mt-2 flex gap-2">
                  <button
                    className={`text-xs rounded px-2 py-1 border ${overrides[i] === true ? "bg-emerald-600 text-white border-emerald-600" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                    onClick={() => setOverride(i, true)}
                  >
                    Mark correct
                  </button>
                  <button
                    className={`text-xs rounded px-2 py-1 border ${overrides[i] === false ? "bg-rose-600 text-white border-rose-600" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                    onClick={() => setOverride(i, false)}
                  >
                    Mark incorrect
                  </button>
                  {overrides[i] !== null && overrides[i] !== undefined && (
                    <button className="text-xs text-slate-400 hover:text-slate-600" onClick={() => clearOverride(i)}>
                      {a.requiresReview || a.type === "text" ? "Clear grade" : "Reset to auto"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4">
  <div className="flex items-center gap-3">
    <label className="flex items-center gap-2 text-sm text-slate-600">
      <input
        type="checkbox"
        checked={reviewed}
        disabled={!reviewComplete}
        onChange={(e) => setReviewed(e.target.checked)}
      />
      Mark as reviewed
    </label>
    {requiresReview && !reviewComplete && (
      <span className="text-xs text-amber-700">Grade every answer requiring review to calculate the final score.</span>
    )}
    <button className={btnGhost} onClick={onViewHistory}>History</button>
  </div>
  <div className="flex gap-2">
    <button className={btnGhost} onClick={onClose}>Cancel</button>
    <button className={btnPrimary} onClick={handleSave}>Save review</button>
  </div>
</div>
    </Modal>
  );
}

function HistoryModal({ state, edit, threshold, onClose }) {
  const rec = state.records[key(edit.siteId, edit.personId, edit.comp.id)] || {};
  const person = state.people.find((p) => p.id === edit.personId);
  const passThreshold = edit.comp.passThreshold ?? threshold;
  const scored = edit.comp.scored;

  // Full history plus the current live record as the most recent entry
  const entries = [
    ...(Array.isArray(rec.history) ? rec.history : []),
  ].filter(recHasData);

  const sorted = [...entries].sort((a, b) => {
    const at = a.at || a.date || "";
    const bt = b.at || b.date || "";
    return bt.localeCompare(at); // most recent first
  });

  return (
    <Modal title={`History · ${person.name} — ${edit.comp.name}`} onClose={onClose}>
      {sorted.length === 0 ? (
        <p className="text-sm text-slate-400">No past attempts recorded yet.</p>
      ) : (
        <ul className="space-y-2 max-h-96 overflow-y-auto pr-1">
          {sorted.map((h, i) => {
            const isLatest = i === 0;
            const passing = scored && h.score !== null && h.score !== undefined && h.score !== "" && Number(h.score) >= passThreshold;
            return (
              <li
                key={i}
                className={`flex items-center justify-between rounded-lg border px-3 py-2 text-sm ${
                  isLatest ? "border-slate-300 bg-slate-50" : "border-slate-100"
                }`}
              >
                <div>
                  <div className="font-medium text-slate-700">
                    {h.date ? fmtDate(h.date) : "—"}
                    {isLatest && <span className="ml-2 text-xs text-slate-400 font-normal">(current)</span>}
                  </div>
                  {h.at && (
                    <div className="text-xs text-slate-400">
                      Recorded {new Date(h.at).toLocaleString()}
                    </div>
                  )}
                </div>
                {scored ? (
                  h.score !== null && h.score !== undefined && h.score !== "" ? (
                    <span
                      className={`text-xs font-semibold px-2 py-1 rounded ${
                        passing ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"
                      }`}
                    >
                      {h.score}% {passing ? "Pass" : "Below"}
                    </span>
                  ) : (
                    <span className="text-xs text-slate-400">No score</span>
                  )
                ) : (
                  <span className="text-xs text-slate-400">Signed off</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div className="mt-4 flex justify-end">
        <button className={btnGhost} onClick={onClose}>Close</button>
      </div>
    </Modal>
  );
}

function CellEditModal({ state, edit, threshold, onClose, onSave, onClear, onViewHistory }) {
  const rec = state.records[key(edit.siteId, edit.personId, edit.comp.id)] || {};
  const site = state.sites.find((s) => s.id === edit.siteId);
  const person = state.people.find((p) => p.id === edit.personId);
  const [date, setDate] = useState(rec.date || "");
  const [score, setScore] = useState(rec.score ?? "");
  const [reviewed, setReviewed] = useState(Boolean(rec.reviewed));
  const scored = edit.comp.scored;
  const shared = edit.comp.id !== "trained";
  const passThreshold = edit.comp.passThreshold ?? threshold;
  const otherSites = shared
    ? state.sites.filter((s) => s.id !== site.id && s.components.some((c) => c.id === edit.comp.id)).length
    : 0;
  const passing = scored && score !== "" && Number(score) >= passThreshold;
  const lastHistory = scored ? getLastRecordHistory(rec) : null;
  return (
    <Modal title={`${person.name} — ${edit.comp.name}`} onClose={onClose}>
      <p className="text-xs text-slate-400 mb-2 flex items-center gap-1.5">
        <Swatch color={site.color} /> {site.name}
      </p>
      {shared && otherSites > 0 && (
        <p className="text-xs text-sky-700 bg-sky-50 border border-sky-100 rounded-lg px-3 py-2 mb-4">
          This is a shared quiz — saving updates {person.name}'s result on {otherSites} other{" "}
          {otherSites === 1 ? "site" : "sites"} too.
        </p>
      )}
      <div className="space-y-4">
        {scored && (
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">
              Score (%) · pass ≥ {passThreshold}
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min="0"
                max="100"
                className={input}
                value={score}
                onChange={(e) => setScore(e.target.value)}
                autoFocus
              />
              {score !== "" && (
                <span
                  className={`text-xs font-medium px-2 py-1 rounded ${
                    passing ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"
                  }`}
                >
                  {passing ? "Pass" : "Below"}
                </span>
              )}
            </div>
            {lastHistory && (
              <div className="mt-2 text-xs text-slate-500">
                Last score: {lastHistory.score}% on {fmtDate(lastHistory.date)}
              </div>
            )}
          </div>
        )}
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">
            {scored ? "Date taken" : "Date trained"}
          </label>
          <input type="date" className={input} value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="rounded-lg border border-slate-200 px-3 py-2">
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />
            Reviewed
          </label>
        </div>
        <div className="flex items-center justify-between pt-1">
  <div className="flex gap-2">
    <button className={btnDanger} onClick={onClear}>Clear</button>
    <button className={btnGhost} onClick={onViewHistory}>History</button>
  </div>
  <div className="flex gap-2">
    <button className={btnGhost} onClick={onClose}>Cancel</button>
    <button
      className={btnPrimary}
      onClick={() =>
        onSave({ date, score: scored ? (score === "" ? null : Number(score)) : null, reviewed })
      }
    >
      Save
    </button>
  </div>
</div>
      </div>
    </Modal>
  );
}

/* ───────────────────────── People View ───────────────────────── */
function PeopleView({ state, stats, update, isAdmin }) {
  const [modal, setModal] = useState(null); // {mode, person}
  const [personAssignModal, setPersonAssignModal] = useState(null); // {person}
  return (
    <div className="bg-white rounded-xl border border-slate-200">
      <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between">
        <div>
          <h2 className="font-semibold text-slate-800">People</h2>
          <p className="text-xs text-slate-400">Manage training records and access for your team.</p>
        </div>
        <div className="flex items-center gap-2">
          {isAdmin && (
            <button className={btnPrimary} onClick={() => setModal({ mode: "add" })}>
              + Add person
            </button>
          )}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-slate-500 text-left">
              <th className="px-5 py-2 font-medium">Name</th>
              <th className="px-3 py-2 font-medium">Trainer</th>
              <th className="px-3 py-2 font-medium">Sites trained</th>
              <th className="px-3 py-2 font-medium">Last trained</th>
              <th className="px-3 py-2 font-medium">Next retraining</th>
              <th className="px-3 py-2 font-medium w-48">Quiz pass rate</th>
              <th className="px-3 py-2 font-medium" />
            </tr>
          </thead>
          <tbody>
            {state.people.map((p) => {
              const trained = stats.personSites[p.id] || 0;
              const last = stats.personLast[p.id];
              const nextRetraining = last ? getRetrainingDate(last) : "";
              const pct = stats.personPct[p.id] ?? 0;
              return (
                <tr key={p.id} className="border-t border-slate-50 hover:bg-slate-50/60">
                  <td className="px-5 py-2.5 font-medium">{p.name}</td>
                  <td className="px-3 py-2.5 text-slate-600">{p.trainer || "—"}</td>
                  <td className="px-3 py-2.5">
                    {trained === 0 ? (
                      <span className="text-xs font-medium text-rose-600 bg-rose-50 rounded px-1.5 py-0.5">
                        Not trained
                      </span>
                    ) : (
                      <span className="tabular-nums">
                        {trained}
                        <span className="text-slate-400"> / {state.sites.length}</span>
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 tabular-nums text-slate-600">{last ? fmtDate(last) : "—"}</td>
                  <td className="px-3 py-2.5 tabular-nums text-slate-600">{nextRetraining ? fmtDate(nextRetraining) : "—"}</td>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <div className="flex-1">
                        <ProgressBar value={pct} />
                      </div>
                      <span className="text-xs text-slate-400 tabular-nums w-9 text-right">
                        {Math.round(pct * 100)}%
                      </span>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <div className="flex justify-end gap-2">
                      <button className={`${btnGhost} text-xs`} onClick={() => setPersonAssignModal({ person: p })}>
                        Assign account
                      </button>
                      <button className={`${btnGhost} text-xs`} onClick={() => setModal({ mode: "edit", person: p })}>
                        Edit
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {modal && (
        <PersonModal
          mode={modal.mode}
          person={modal.person}
          onClose={() => setModal(null)}
          onSave={(data) => {
            if (modal.mode === "add") {
              update((d) => d.people.push({ id: uid(), name: data.name || "New person", trainer: data.trainer }));
            } else {
              update((d) => {
                const t = d.people.find((x) => x.id === modal.person.id);
                t.name = data.name;
                t.trainer = data.trainer;
              });
            }
            setModal(null);
          }}
          onDelete={
            modal.mode === "edit"
              ? () => {
                  update((d) => {
                    d.people = d.people.filter((x) => x.id !== modal.person.id);
                    Object.keys(d.records).forEach((k) => {
                      const p = k.split("|");
                      if ((p[0] === "T" && p[2] === modal.person.id) || (p[0] === "Q" && p[1] === modal.person.id))
                        delete d.records[k];
                    });
                  });
                  setModal(null);
                }
              : null
          }
        />
      )}

      {personAssignModal && (
        <AssignPersonToUserModal
          person={personAssignModal.person}
          users={state.users || []}
          onClose={() => setPersonAssignModal(null)}
          onSave={(userEmail) => {
            update((d) => {
              const target = d.users.find((u) => u.email === userEmail);
              if (!target) return;
              const personId = personAssignModal.person.id;
              if (!Array.isArray(target.personIds)) target.personIds = [];
              if (!target.personIds.includes(personId)) target.personIds.push(personId);
              d.users.forEach((u) => {
                if (u.email !== userEmail && Array.isArray(u.personIds)) {
                  u.personIds = u.personIds.filter((id) => id !== personId);
                }
              });
            });
            setPersonAssignModal(null);
          }}
        />
      )}
    </div>
  );
}

function AccountsView({ state, update, authUser, createUser }) {
  const [query, setQuery] = useState("");
  const [userModal, setUserModal] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [createError, setCreateError] = useState("");
  const users = state.users || [];
  const adminCount = users.filter((user) => user.role === "admin").length;
  const filteredUsers = users.filter((user) => user.email.toLowerCase().includes(query.toLowerCase()));

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div>
          <h2 className="font-semibold text-slate-800">Account manager</h2>
          <p className="text-xs text-slate-500">Review account roles and the people each team account can access.</p>
        </div>
        <button className={btnPrimary} onClick={() => { setCreateError(""); setUserModal(true); }}>
          + Create account
        </button>
      </div>

      <div className="grid gap-3 border-b border-slate-100 bg-slate-50 px-5 py-3 sm:grid-cols-3">
        <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
          <div className="text-xs text-slate-500">Accounts</div>
          <div className="text-lg font-semibold tabular-nums">{users.length}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
          <div className="text-xs text-slate-500">Administrators</div>
          <div className="text-lg font-semibold tabular-nums">{adminCount}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
          <div className="text-xs text-slate-500">Team accounts with assigned people</div>
          <div className="text-lg font-semibold tabular-nums">
            {users.filter((user) => user.role !== "admin" && user.personIds?.length).length}
          </div>
        </div>
      </div>

      <div className="border-b border-slate-100 px-5 py-3">
        <label className="sr-only" htmlFor="account-search">Search accounts</label>
        <input
          id="account-search"
          className={`${input} max-w-md`}
          placeholder="Search by email"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      {users.length === 0 ? (
        <div className="px-5 py-10 text-center text-sm text-slate-500">
          No accounts yet. Create the first account to get started.
        </div>
      ) : filteredUsers.length === 0 ? (
        <div className="px-5 py-10 text-center text-sm text-slate-500">No accounts match that search.</div>
      ) : (
        <div className="divide-y divide-slate-100">
          {filteredUsers.map((user) => {
            const assignedPeople = (user.personIds || [])
              .map((personId) => state.people.find((person) => person.id === personId)?.name)
              .filter(Boolean);
            const isCurrentUser = user.email.toLowerCase() === authUser?.email?.toLowerCase();
            const isLastAdmin = user.role === "admin" && adminCount <= 1;

            return (
              <div key={user.email} className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-slate-800">{user.email}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium uppercase ${
                      user.role === "admin" ? "bg-emerald-100 text-emerald-800" : "bg-sky-100 text-sky-800"
                    }`}>
                      {user.role}
                    </span>
                    {isCurrentUser && <span className="text-xs text-slate-400">You</span>}
                  </div>
                  <div className="mt-1 text-sm text-slate-500">
                    {user.role === "admin"
                      ? "Administrator access"
                      : assignedPeople.length
                        ? `${assignedPeople.length} assigned: ${assignedPeople.join(", ")}`
                        : "No people assigned"}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button className={`${btnGhost} text-xs`} onClick={() => setEditingUser(user)}>
                    Edit account
                  </button>
                  <button
                    className={`${btnDanger} text-xs`}
                    disabled={isCurrentUser || isLastAdmin}
                    title={isCurrentUser ? "You cannot remove your own account" : isLastAdmin ? "At least one administrator is required" : "Remove this account's tracker access entry"}
                    onClick={() => {
                      if (!window.confirm(`Remove ${user.email} from tracker access? Their Supabase login itself is managed separately.`)) return;
                      update((draft) => {
                        draft.users = draft.users.filter((item) => item.email !== user.email);
                      });
                    }}
                  >
                    Remove access
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {userModal && (
        <CreateUserModal
          onClose={() => setUserModal(false)}
          onCreate={async ({ email, password, role }) => {
            try {
              await createUser(email, password, role);
              setUserModal(false);
              setCreateError("");
            } catch (error) {
              setCreateError(error.message || String(error));
            }
          }}
        />
      )}

      {editingUser && (
        <EditAccountModal
          user={editingUser}
          people={state.people}
          isCurrentUser={editingUser.email.toLowerCase() === authUser?.email?.toLowerCase()}
          isLastAdmin={editingUser.role === "admin" && adminCount <= 1}
          onClose={() => setEditingUser(null)}
          onSave={({ role, personIds }) => {
            update((draft) => {
              const target = draft.users.find((user) => user.email === editingUser.email);
              if (!target) return;
              target.role = role;
              draft.users.forEach((user) => {
                if (user.email === editingUser.email) {
                  user.personIds = personIds;
                } else {
                  user.personIds = (user.personIds || []).filter((personId) => !personIds.includes(personId));
                }
              });
            });
            setEditingUser(null);
          }}
        />
      )}

      {createError && (
        <div className="fixed bottom-4 right-4 z-[60] max-w-md rounded-lg border border-rose-200 bg-white px-4 py-3 text-sm text-rose-700 shadow-lg" role="alert">
          Account creation failed: {createError}
        </div>
      )}
    </div>
  );
}

function EditAccountModal({ user, people, isCurrentUser, isLastAdmin, onClose, onSave }) {
  const [role, setRole] = useState(user.role === "admin" ? "admin" : "team");
  const [personIds, setPersonIds] = useState(Array.isArray(user.personIds) ? user.personIds : []);
  const cannotDemote = role === "team" && user.role === "admin" && (isCurrentUser || isLastAdmin);

  const togglePerson = (personId) => {
    setPersonIds((selected) =>
      selected.includes(personId)
        ? selected.filter((id) => id !== personId)
        : [...selected, personId]
    );
  };

  return (
    <Modal title={`Edit account · ${user.email}`} onClose={onClose}>
      <div className="space-y-4">
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-500" htmlFor="account-role">Role</label>
          <select
            id="account-role"
            className={input}
            value={role}
            onChange={(event) => setRole(event.target.value)}
            disabled={isCurrentUser}
          >
            <option value="team">Team</option>
            <option value="admin">Admin</option>
          </select>
          {isCurrentUser && <p className="mt-1 text-xs text-slate-500">You cannot change your own role.</p>}
          {!isCurrentUser && isLastAdmin && role === "team" && (
            <p className="mt-1 text-xs text-rose-600">At least one administrator must remain.</p>
          )}
        </div>

        {role === "team" && (
          <fieldset>
            <legend className="mb-2 text-xs font-medium text-slate-500">People this account can access</legend>
            <div className="max-h-64 space-y-2 overflow-auto">
              {people.length === 0 ? (
                <p className="text-sm text-slate-500">No people are available to assign.</p>
              ) : people.map((person) => (
                <label key={person.id} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={personIds.includes(person.id)}
                    onChange={() => togglePerson(person.id)}
                  />
                  <span>{person.name}</span>
                </label>
              ))}
            </div>
            <p className="mt-2 text-xs text-slate-500">Each person can be assigned to only one team account.</p>
          </fieldset>
        )}

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <button className={btnGhost} onClick={onClose}>Cancel</button>
          <button
            className={btnPrimary}
            disabled={cannotDemote}
            onClick={() => onSave({ role, personIds: role === "team" ? personIds : user.personIds || [] })}
          >
            Save changes
          </button>
        </div>
      </div>
    </Modal>
  );
}

function AssignPersonToUserModal({ person, users, onClose, onSave }) {
  const [selectedEmail, setSelectedEmail] = useState("");
  return (
    <Modal title={`Assign ${person.name} to a user`} onClose={onClose}>
      <div className="space-y-3">
        <p className="text-sm text-slate-500">Choose which account should see this person.</p>
        <select className={input} value={selectedEmail} onChange={(e) => setSelectedEmail(e.target.value)}>
          <option value="">Select an account</option>
          {users.map((user) => (
            <option key={user.email} value={user.email}>{user.email} ({user.role})</option>
          ))}
        </select>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <button className={btnGhost} onClick={onClose}>Cancel</button>
        <button className={btnPrimary} onClick={() => onSave(selectedEmail)} disabled={!selectedEmail}>Save</button>
      </div>
    </Modal>
  );
}

function CreateUserModal({ onClose, onCreate }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("team");
  return (
    <Modal title="Create user" onClose={onClose}>
      <div className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Email</label>
          <input className={input} value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Temporary password</label>
          <input type="password" className={input} value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Role</label>
          <select className={input} value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="team">Team</option>
            <option value="admin">Admin</option>
          </select>
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button className={btnGhost} onClick={onClose}>Cancel</button>
          <button className={btnPrimary} onClick={() => onCreate({ email, password, role })}>Create user</button>
        </div>
      </div>
    </Modal>
  );
}

function PersonModal({ mode, person, onClose, onSave, onDelete }) {
  const [name, setName] = useState(person?.name ?? "");
  const [trainer, setTrainer] = useState(person?.trainer ?? "");
  return (
    <Modal title={mode === "add" ? "Add person" : "Edit person"} onClose={onClose}>
      <div className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Name</label>
          <input className={input} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Trainer (optional)</label>
          <input className={input} value={trainer} onChange={(e) => setTrainer(e.target.value)} />
        </div>
        <div className="flex items-center justify-between pt-1">
          {onDelete ? (
            <button className={btnDanger} onClick={onDelete}>
              Delete
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button className={btnGhost} onClick={onClose}>
              Cancel
            </button>
            <button className={btnPrimary} onClick={() => onSave({ name, trainer })}>
              Save
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/* ───────────────────────── Quizzes View (bulk assign) ───────────────────────── */
function QuizzesView({ state, update, isAdmin }) {
  const [addType, setAddType] = useState(false);
  const [editingThresholdId, setEditingThresholdId] = useState(null);
  const [editingQuizId, setEditingQuizId] = useState(null);
  const [bulkImport, setBulkImport] = useState(false);
  const [templateImport, setTemplateImport] = useState(false);
  const { library, sites } = state;
  const editingThreshold = library.find((comp) => comp.id === editingThresholdId) || null;
  const editingQuiz = library.find((comp) => comp.id === editingQuizId) || null;

  const isAssigned = (siteId, compId) =>
    sites.find((s) => s.id === siteId)?.components.some((c) => c.id === compId);

  const setAssign = (siteId, comp, on) =>
    update((d) => {
      const site = d.sites.find((s) => s.id === siteId);
      if (on) {
        if (!site.components.some((c) => c.id === comp.id)) site.components.push({ ...comp });
      } else {
        site.components = site.components.filter((c) => c.id !== comp.id);
      }
    });

  const toggleOne = (siteId, comp) => setAssign(siteId, comp, !isAssigned(siteId, comp.id));

  const assignAll = (comp) =>
    update((d) =>
      d.sites.forEach((site) => {
        if (!site.components.some((c) => c.id === comp.id)) site.components.push({ ...comp });
      })
    );

  const clearAll = (comp) =>
    update((d) =>
      d.sites.forEach((site) => {
        site.components = site.components.filter((c) => c.id !== comp.id);
      })
    );

  const deleteQuiz = (comp) => {
    if (!window.confirm(`Delete quiz “${comp.name}” from all sites and remove its records?`)) return;
    update((d) => {
      d.library = d.library.filter((item) => item.id !== comp.id);
      d.sites.forEach((site) => {
        site.components = site.components.filter((c) => c.id !== comp.id);
      });
      Object.keys(d.records).forEach((keyName) => {
        const parts = keyName.split("|");
        if (parts[0] === "Q" && parts[2] === comp.id) delete d.records[keyName];
      });
    });
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
      <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between flex-wrap gap-2">
        <div>
          <h2 className="font-semibold text-slate-800">Quizzes</h2>
          <p className="text-xs text-slate-400">Tick a row to assign a quiz to many sites at once.</p>
        </div>
        <div className="flex items-center gap-2">
          {isAdmin && (
            <>
              <button className={btnPrimary} onClick={() => setAddType(true)}>
                + New quiz
              </button>
              <button className="rounded-lg border px-3 py-1.5 text-sm font-medium hover:bg-slate-50" onClick={() => setTemplateImport(true)}>
                Import Excel template
              </button>
              <button className="rounded-lg px-3 py-1.5 text-sm font-medium border" onClick={() => setBulkImport(true)}>
                Bulk import
              </button>
            </>
          )}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="text-xs border-collapse">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 bg-white px-4 py-2 text-left font-medium text-slate-500 min-w-52 border-b border-slate-100">
                Quiz
              </th>
              {sites.map((s) => (
                <th
                  key={s.id}
                  className="px-1.5 py-2 font-medium text-slate-500 border-b border-slate-100"
                  title={s.name}
                >
                  <div className="h-24 flex flex-col items-center justify-end gap-1">
                    <span className="whitespace-nowrap" style={{ writingMode: "vertical-rl", transform: "rotate(180deg)" }}>
                      {s.name}
                    </span>
                    <Swatch color={s.color} size={10} />
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {library.map((comp) => {
              const count = sites.filter((s) => isAssigned(s.id, comp.id)).length;
              return (
                <tr key={comp.id} className="hover:bg-slate-50/50">
                  <td className="sticky left-0 z-10 bg-white px-4 py-2 border-t border-slate-50">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="font-medium text-slate-700">{comp.name}</div>
                        <div className="text-slate-400">
                          {count}/{sites.length} sites • pass ≥ {getQuizPassThreshold(comp, state.settings?.passThreshold ?? 80)}%
                        </div>
                      </div>
                      {isAdmin && (
                        <div className="flex gap-1 shrink-0">
                          <button
                            className="rounded px-1.5 py-0.5 text-xs text-slate-600 hover:bg-slate-100"
                            onClick={() => setEditingQuizId(comp.id)}
                          >
                            Edit
                          </button>
                          {comp.scored && (
                            <button
                              className="rounded px-1.5 py-0.5 text-xs text-slate-600 hover:bg-slate-100"
                              onClick={() => setEditingThresholdId(comp.id)}
                            >
                              Threshold
                            </button>
                          )}
                          <button
                            className="rounded px-1.5 py-0.5 text-xs text-emerald-700 hover:bg-emerald-50"
                            onClick={() => assignAll(comp)}
                          >
                            All
                          </button>
                          <button
                            className="rounded px-1.5 py-0.5 text-xs text-rose-600 hover:bg-rose-50"
                            onClick={() => clearAll(comp)}
                          >
                            None
                          </button>
                          <button
                            className="rounded px-1.5 py-0.5 text-xs text-rose-700 hover:bg-rose-100"
                            onClick={() => deleteQuiz(comp)}
                          >
                            Delete
                          </button>
                        </div>
                      )}
                    </div>
                  </td>
                  {sites.map((s) => {
                    const on = isAssigned(s.id, comp.id);
                    return (
                      <td key={s.id} className="px-1 py-1 border-t border-slate-50 text-center">
                        {isAdmin ? (
                          <button
                            onClick={() => toggleOne(s.id, comp)}
                            className={`h-6 w-6 mx-auto rounded-md border flex items-center justify-center transition-colors ${
                              on
                                ? "bg-emerald-500 border-emerald-500 text-white"
                                : "bg-white border-slate-300 text-transparent hover:border-slate-400"
                            }`}
                            title={`${comp.name} · ${s.name}`}
                          >
                            ✓
                          </button>
                        ) : (
                          <div className="h-6 w-6 mx-auto rounded-md border bg-white border-slate-100" />
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {editingThreshold && (
        <Modal title={`Pass threshold · ${editingThreshold.name}`} onClose={() => setEditingThresholdId(null)}>
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Pass threshold (%)</label>
              <input
                type="number"
                min="0"
                max="100"
                className={input}
                value={getQuizPassThreshold(editingThreshold, state.settings?.passThreshold ?? 80)}
                onChange={(e) =>
                  update((d) => {
                    applyQuizThreshold(d, editingThreshold.id, clampThreshold(e.target.value, state.settings?.passThreshold ?? 80));
                  })
                }
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button className={btnGhost} onClick={() => setEditingThresholdId(null)}>
                Close
              </button>
            </div>
          </div>
        </Modal>
      )}

      {editingQuiz && (
        <EditQuizModal
          quiz={editingQuiz}
          onClose={() => setEditingQuizId(null)}
          onSave={(data) => {
            update((d) => {
              const q = d.library.find((x) => x.id === editingQuiz.id);
              if (!q) return;
              q.name = data.name;
              q.scored = data.scored;
              q.passThreshold = clampThreshold(data.passThreshold, d.settings?.passThreshold ?? 80);
              q.timeLimit = Math.max(0, Number(data.timeLimit) || 0);
              q.questions = data.questions;
            });
            setEditingQuizId(null);
          }}
        />
      )}

      {bulkImport && (
        <BulkImportModal
          adminPassword={adminPassword}
          autoUnlocked={isAdmin}
          onClose={() => setBulkImport(false)}
          onImport={(quizzes, assignAll) => {
            // quizzes: array of quiz objects
            update((d) => {
              quizzes.forEach((q) => {
                const nid = q.id || uid();
                if (!d.library.some((x) => x.id === nid)) {
                  const comp = { id: nid, name: q.name || `Quiz ${nid}`, scored: q.scored !== false, passThreshold: clampThreshold(q.passThreshold ?? 80, d.settings?.passThreshold ?? 80), questions: q.questions || [] };
                  d.library.push(comp);
                  if (assignAll) {
                    d.sites.forEach((site) => {
                      if (!site.components.some((c) => c.id === comp.id)) site.components.push({ ...comp });
                    });
                  }
                }
              });
            });
            setBulkImport(false);
          }}
        />
      )}

      {addType && (
        <AddQuizTypeModal
          state={state}
          onClose={() => setAddType(false)}
          onAdd={({ name, scored, passThreshold, timeLimit, applyAll }) => {
            const comp = {
              id: uid(),
              name: name.trim(),
              scored,
              passThreshold: clampThreshold(passThreshold, state.settings?.passThreshold ?? 80),
              timeLimit: Math.max(0, Number(timeLimit) || 0),
            };
            update((d) => {
              d.library.push(comp);
              if (applyAll)
                d.sites.forEach((site) => {
                  if (!site.components.some((c) => c.id === comp.id)) site.components.push({ ...comp });
                });
            });
            setAddType(false);
          }}
        />
      )}
      {templateImport && (
        <ImportQuizTemplateModal
          onClose={() => setTemplateImport(false)}
          onImport={({ name, questions }) => {
            const comp = {
              id: uid(),
              name,
              scored: true,
              passThreshold: clampThreshold(80, state.settings?.passThreshold ?? 80),
              timeLimit: 0,
              questions,
            };
            update((draft) => draft.library.push(comp));
            setTemplateImport(false);
            setEditingQuizId(comp.id);
          }}
        />
      )}
    </div>
  );
}

function ImportQuizTemplateModal({ onClose, onImport }) {
  const [name, setName] = useState("");
  const [questions, setQuestions] = useState([]);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);

  const handleFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setReading(true);
    setError("");
    setQuestions([]);
    try {
      const importedQuestions = await readQuizSpreadsheet(file);
      setQuestions(importedQuestions);
      setFileName(file.name);
      setName(file.name.replace(/\.(xlsx|csv)$/i, "").replace(/[-_]+/g, " ").trim());
    } catch (importError) {
      setError(importError.message || String(importError));
    } finally {
      setReading(false);
    }
  };

  return (
    <Modal title="Import quiz from Excel" onClose={onClose}>
      <div className="space-y-4">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
          <p className="font-medium text-slate-700">Spreadsheet columns</p>
          <p className="mt-1">Question Type, Question, Option 1, Option 2, Option 3, Correct Answer(s), Answer Guidance.</p>
          <p className="mt-2 text-xs">Use Single choice, Checkboxes, True/False, or Written answer. Enter True or False as the correct answer for true/false questions. For other choice questions, enter the exact correct option text; separate checkbox answers with semicolons. Written answers are graded by an admin.</p>
          <button className="mt-3 text-xs font-medium text-slate-700 underline" onClick={downloadQuizTemplate}>
            Download blank Excel-compatible CSV template
          </button>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-500" htmlFor="quiz-spreadsheet">
            Excel workbook (.xlsx) or CSV
          </label>
          <input
            id="quiz-spreadsheet"
            className={input}
            type="file"
            accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
            onChange={handleFile}
            disabled={reading}
          />
        </div>

        {reading && <p className="text-sm text-slate-500">Reading spreadsheet…</p>}
        {error && <p className="text-sm text-rose-600" role="alert">{error}</p>}
        {questions.length > 0 && (
          <>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
              Imported {questions.length} questions from {fileName}. You can add photos and make changes in the quiz editor next.
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500" htmlFor="imported-quiz-name">Quiz name</label>
              <input
                id="imported-quiz-name"
                className={input}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
          </>
        )}

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <button className={btnGhost} onClick={onClose}>Cancel</button>
          <button
            className={btnPrimary}
            disabled={reading || questions.length === 0 || !name.trim()}
            onClick={() => onImport({ name: name.trim(), questions })}
          >
            Import and edit quiz
          </button>
        </div>
      </div>
    </Modal>
  );
}

function AddQuizTypeModal({ onClose, onAdd }) {
  const [name, setName] = useState("");
  const [scored, setScored] = useState(true);
  const [passThreshold, setPassThreshold] = useState(80);
  const [timeLimit, setTimeLimit] = useState(0);
  const [applyAll, setApplyAll] = useState(false);
  return (
    <Modal title="New quiz" onClose={onClose}>
      <div className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Quiz name</label>
          <input
            className={input}
            value={name}
            placeholder="e.g. Hydraulic Taxi Quiz"
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={scored} onChange={(e) => setScored(e.target.checked)} />
          Records a score (uncheck for a date-only sign-off)
        </label>
        {scored && (
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Pass threshold (%)</label>
            <input
              type="number"
              min="0"
              max="100"
              className={input}
              value={passThreshold}
              onChange={(e) => setPassThreshold(e.target.value)}
            />
          </div>
        )}
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Time limit (minutes)</label>
          <input
            type="number"
            min="0"
            className={input}
            value={timeLimit}
            onChange={(e) => setTimeLimit(Number(e.target.value))}
          />
          <p className="text-xs text-slate-400 mt-1">Zero means no timer.</p>
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={applyAll} onChange={(e) => setApplyAll(e.target.checked)} />
          Assign to every site now
        </label>
        <div className="flex justify-end gap-2 pt-1">
          <button className={btnGhost} onClick={onClose}>
            Cancel
          </button>
          <button className={btnPrimary} disabled={!name.trim()} onClick={() => onAdd({ name, scored, passThreshold, timeLimit, applyAll })}>
            Add quiz
          </button>
        </div>
      </div>
    </Modal>
  );
}

function EditQuizModal({ quiz, onClose, onSave }) {
  const [name, setName] = useState(quiz?.name ?? "");
  const [scored, setScored] = useState(quiz?.scored ?? true);
  const [passThreshold, setPassThreshold] = useState(quiz?.passThreshold ?? 80);
  const [timeLimit, setTimeLimit] = useState(quiz?.timeLimit ?? 0);
  const [questions, setQuestions] = useState((quiz?.questions || []).map((q, i) => ({ ...q })));

  useEffect(() => {
    setName(quiz?.name ?? "");
    setScored(quiz?.scored ?? true);
    setPassThreshold(quiz?.passThreshold ?? 80);
    setTimeLimit(quiz?.timeLimit ?? 0);
    setQuestions((quiz?.questions || []).map((q) => ({ ...q })));
  }, [quiz]);

  const addQuestion = () => {
    setQuestions((q) => [
      ...q,
      { id: Date.now(), type: "choice", text: "", options: ["", ""], answer: 0, correctIndices: [], image: "" },
    ]);
  };

  const updateQuestion = (idx, patch) => setQuestions((q) => q.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  const removeQuestion = (idx) => setQuestions((q) => q.filter((_, i) => i !== idx));
  const hasUnkeyedCheckboxQuestion = questions.some(
    (question) => question.type === "checkboxes" && !(question.correctIndices || []).length
  );

  const handleQuestionImage = (idx, file) => {
    if (!file || !file.type.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = () => {
      updateQuestion(idx, { image: String(reader.result), images: [] });
    };
    reader.readAsDataURL(file);
  };

  return (
    <Modal title={`Edit quiz · ${quiz.name}`} onClose={onClose} wide scrollable>
      <div className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Quiz name</label>
          <input className={input} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={scored} onChange={(e) => setScored(e.target.checked)} />
          Records a score (uncheck for date-only)
        </label>
        {scored && (
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Pass threshold (%)</label>
            <input type="number" min="0" max="100" className={input} value={passThreshold} onChange={(e) => setPassThreshold(e.target.value)} />
          </div>
        )}
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Time limit (minutes)</label>
          <input type="number" min="0" className={input} value={timeLimit} onChange={(e) => setTimeLimit(Number(e.target.value))} />
          <p className="text-xs text-slate-400 mt-1">Zero means no time limit.</p>
        </div>

        <div className="border-t pt-4">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium">Questions</div>
            <button className={btnPrimary} onClick={addQuestion}>+ Add question</button>
          </div>
          <div className="space-y-3 mt-3">
            {questions.length === 0 && <div className="text-sm text-slate-400">No questions yet.</div>}
            {questions.map((q, idx) => (
              <div key={q.id} className="border rounded-lg p-3 bg-white">
                <div className="flex items-start gap-3">
                  <div className="flex-1">
                    <label className="block text-xs text-slate-500">Question text</label>
                    <input className={input} value={q.text} onChange={(e) => updateQuestion(idx, { text: e.target.value })} />
                    <div className="mt-3">
                      <label className="block text-xs text-slate-500 mb-1">Answer format</label>
                      <select
                        className={input}
                        value={q.type || "choice"}
                        onChange={(e) => updateQuestion(idx, e.target.value === "truefalse"
                          ? { type: "truefalse", options: ["True", "False"], answer: 0 }
                          : { type: e.target.value })}
                      >
                        <option value="choice">Single choice</option>
                        <option value="checkboxes">Multiple choice (checkboxes)</option>
                        <option value="manualChoice">Single choice (admin reviewed)</option>
                        <option value="truefalse">True or false</option>
                        <option value="text">Written answer (admin scored)</option>
                      </select>
                    </div>
                    <div className="mt-3">
                      <label className="block text-xs text-slate-500 mb-1">Question image</label>
                      <div
                        className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 text-sm text-slate-500"
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          const file = e.dataTransfer.files?.[0];
                          if (file) handleQuestionImage(idx, file);
                        }}
                      >
                        {q.images?.length > 0 || q.image ? (
                          <div className="space-y-3">
                            {(q.images?.length ? q.images : [q.image]).map((src) => (
                              <img key={src} src={src} alt={`Question ${idx + 1}`} className="max-w-full rounded-lg border border-slate-200" />
                            ))}
                            <button className={btnGhost} onClick={() => updateQuestion(idx, { image: "", images: [] })}>
                              Remove image
                            </button>
                          </div>
                        ) : (
                          <div className="text-center">
                            <p className="mb-2">Drag and drop an image here, or <label className="text-slate-700 underline cursor-pointer">
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  if (file) handleQuestionImage(idx, file);
                                }}
                              />choose a file</label>.
                            </p>
                            <div className="text-xs text-slate-400">Supported image files: PNG, JPG, GIF.</div>
                          </div>
                        )}
                      </div>
                    </div>
                    {q.type === "text" ? (
                      <div className="mt-4">
                        <label className="block text-xs text-slate-500 mb-1">Reference answer or grading guidance (optional)</label>
                        <textarea
                          className={input}
                          rows={3}
                          value={q.answerReference || ""}
                          onChange={(e) => updateQuestion(idx, { answerReference: e.target.value })}
                          placeholder="Visible to administrators when they review the response"
                        />
                      </div>
                    ) : q.type === "truefalse" ? (
                      <div className="mt-4">
                        <label className="block text-xs text-slate-500">Correct answer</label>
                        {["True", "False"].map((option, optionIndex) => (
                          <label key={option} className="mt-2 flex items-center gap-2 text-sm text-slate-700">
                            <input
                              type="radio"
                              name={`ans-${q.id}`}
                              checked={(q.answer ?? 0) === optionIndex}
                              onChange={() => updateQuestion(idx, { answer: optionIndex, options: ["True", "False"] })}
                            />
                            {option}
                          </label>
                        ))}
                      </div>
                    ) : (
                      <div className="mt-4">
                        <label className="block text-xs text-slate-500">
                          Options · {q.type === "checkboxes"
                            ? "select every correct answer"
                            : q.type === "manualChoice"
                              ? "administrator will review the answer"
                              : "choose the correct answer"}
                        </label>
                        {(q.options || []).map((opt, i) => (
                          <div key={i} className="flex items-center gap-2 mt-1">
                            <input className={input} value={opt} onChange={(e) => {
                              const opts = [...(q.options || [])]; opts[i] = e.target.value; updateQuestion(idx, { options: opts });
                            }} />
                            {q.type !== "manualChoice" && (
                              <>
                                <label className="text-xs">Correct</label>
                                <input
                                  type={q.type === "checkboxes" ? "checkbox" : "radio"}
                                  name={`ans-${q.id}`}
                                  checked={q.type === "checkboxes"
                                    ? (q.correctIndices || []).includes(i)
                                    : (q.answer ?? 0) === i}
                                  onChange={() => {
                                    if (q.type === "checkboxes") {
                                      const correctIndices = q.correctIndices || [];
                                      updateQuestion(idx, {
                                        correctIndices: correctIndices.includes(i)
                                          ? correctIndices.filter((correctIndex) => correctIndex !== i)
                                          : [...correctIndices, i],
                                      });
                                    } else {
                                      updateQuestion(idx, { answer: i });
                                    }
                                  }}
                                />
                              </>
                            )}
                            <button className="text-xs text-rose-600" onClick={() => {
                              const opts = (q.options || []).filter((__, id) => id !== i);
                              const answer = Math.min(q.answer ?? 0, Math.max(0, opts.length - 1));
                              const correctIndices = (q.correctIndices || [])
                                .filter((correctIndex) => correctIndex !== i)
                                .map((correctIndex) => correctIndex > i ? correctIndex - 1 : correctIndex);
                              updateQuestion(idx, { options: opts, answer, correctIndices });
                            }}>Delete option</button>
                          </div>
                        ))}
                        <div className="mt-2">
                          <button className={btnGhost} onClick={() => {
                            updateQuestion(idx, { options: [...(q.options || []), ""] });
                          }}>+ Option</button>
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col gap-2">
                    <button className={btnDanger} onClick={() => removeQuestion(idx)}>Delete Q</button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button className={btnGhost} onClick={onClose}>Cancel</button>
          <button
            className={btnPrimary}
            disabled={hasUnkeyedCheckboxQuestion || questions.length === 0}
            onClick={() => onSave({ name: name.trim(), scored, passThreshold, timeLimit, questions })}
          >
            Save quiz
          </button>
        </div>
        {hasUnkeyedCheckboxQuestion && (
          <p className="text-right text-xs text-rose-600">Select at least one correct option for every checkbox question.</p>
        )}
        {questions.length === 0 && (
          <p className="text-right text-xs text-rose-600">Add at least one question before saving.</p>
        )}
      </div>
    </Modal>
  );
}

function BulkImportModal({ autoUnlocked = false, onClose, onImport }) {
  const [pwd, setPwd] = useState("");
  const [unlocked, setUnlocked] = useState(!!autoUnlocked);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [assignAll, setAssignAll] = useState(false);

  const tryUnlock = () => {
    if (autoUnlocked) {
      setUnlocked(true);
      setError("");
      return;
    }
    if (pwd === "") {
      setError("Enter admin password");
      return;
    }
    setError("Incorrect admin password");
  };

  const handleFile = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => setText(String(r.result));
    r.readAsText(f);
  };

  const doImport = () => {
    try {
      const parsed = JSON.parse(text);
      const arr = Array.isArray(parsed) ? parsed : parsed.quizzes || parsed;
      if (!Array.isArray(arr)) throw new Error("JSON must be an array of quizzes or { quizzes: [...] }");
      onImport(arr, assignAll);
    } catch (e) {
      setError("Invalid JSON: " + (e.message || e));
    }
  };

  return (
    <Modal title="Bulk import quizzes" onClose={onClose} wide>
      <div className="space-y-4">
        {!unlocked ? (
          <div>
            <p className="text-sm text-slate-500 mb-2">Enter admin password to unlock bulk import.</p>
            <input className={input} type="password" value={pwd} onChange={(e) => setPwd(e.target.value)} />
            {error && <div className="text-sm text-rose-600 mt-2">{error}</div>}
            <div className="flex justify-end gap-2 pt-2">
              <button className={btnGhost} onClick={onClose}>Cancel</button>
              <button className={btnPrimary} onClick={tryUnlock}>Unlock</button>
            </div>
          </div>
        ) : (
          <div>
            <p className="text-sm text-slate-500">Paste JSON or upload a file containing an array of quizzes.</p>
            <div className="flex gap-2 mt-2">
              <input type="file" accept="application/json" onChange={handleFile} />
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={assignAll} onChange={(e) => setAssignAll(e.target.checked)} /> Assign to every site</label>
            </div>
            <textarea className="w-full h-40 mt-3 border rounded p-2 text-sm" value={text} onChange={(e) => setText(e.target.value)} />
            {error && <div className="text-sm text-rose-600 mt-2">{error}</div>}
            <div className="flex justify-end gap-2 pt-2">
              <button className={btnGhost} onClick={onClose}>Cancel</button>
              <button className={btnPrimary} onClick={doImport}>Import</button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

/* ───────────────────────── Overview View ───────────────────────── */
function StagesView({ state, update }) {
  const [stageModal, setStageModal] = useState(null); // {mode, stage}
  
  return (
    <div className="bg-white rounded-xl border border-slate-200">
      <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between">
        <h2 className="font-semibold text-slate-800">Stages</h2>
        <button className={btnPrimary} onClick={() => setStageModal({ mode: "add" })}>
          + Add stage
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-slate-500 text-left">
              <th className="px-5 py-2 font-medium">Name</th>
              <th className="px-3 py-2 font-medium">Color</th>
              <th className="px-3 py-2 font-medium">Sites</th>
              <th className="px-3 py-2 font-medium" />
            </tr>
          </thead>
          <tbody>
            {state.stages.map((stage) => {
              const siteCount = state.sites.filter((s) => s.stageId === stage.id).length;
              return (
                <tr key={stage.id} className="border-t border-slate-50 hover:bg-slate-50/60">
                  <td className="px-5 py-2.5 font-medium">{stage.name}</td>
                  <td className="px-3 py-2.5">
                    <Swatch color={stage.color} size={20} />
                  </td>
                  <td className="px-3 py-2.5 text-slate-600">{siteCount}</td>
                  <td className="px-3 py-2.5 text-right">
                    <button className={`${btnGhost} text-xs`} onClick={() => setStageModal({ mode: "edit", stage })}>
                      Edit
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {stageModal && (
        <StageModal
          mode={stageModal.mode}
          stage={stageModal.stage}
          onClose={() => setStageModal(null)}
          onSave={(data) => {
            if (stageModal.mode === "add") {
              update((d) => d.stages.push({ id: uid(), name: data.name || "New stage", color: data.color }));
            } else {
              update((d) => {
                const t = d.stages.find((x) => x.id === stageModal.stage.id);
                t.name = data.name;
                t.color = data.color;
              });
            }
            setStageModal(null);
          }}
          onDelete={
            stageModal.mode === "edit"
              ? () => {
                  update((d) => {
                    d.stages = d.stages.filter((x) => x.id !== stageModal.stage.id);
                    // If there are sites assigned to this stage, move them to the first stage
                    const firstStage = d.stages[0];
                    if (firstStage) {
                      d.sites.forEach((s) => {
                        if (s.stageId === stageModal.stage.id) s.stageId = firstStage.id;
                      });
                    }
                  });
                  setStageModal(null);
                }
              : null
          }
        />
      )}
    </div>
  );
}

function StageModal({ mode, stage, onClose, onSave, onDelete }) {
  const [name, setName] = useState(stage?.name ?? "");
  const [color, setColor] = useState(stage?.color ?? "#9DC3E6");
  return (
    <Modal title={mode === "add" ? "Add stage" : "Edit stage"} onClose={onClose}>
      <div className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Stage name</label>
          <input className={input} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Colour</label>
          <div className="flex items-center gap-2 flex-wrap">
            {PALETTE.map((c) => (
              <button
                key={c}
                onClick={() => setColor(c)}
                className={`h-7 w-7 rounded-md border-2 ${color === c ? "border-slate-900" : "border-slate-200"}`}
                style={{ backgroundColor: c }}
              />
            ))}
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="h-7 w-9 rounded border border-slate-200 bg-white"
            />
          </div>
        </div>
        <div className="flex items-center justify-between pt-1">
          {onDelete ? (
            <button className={btnDanger} onClick={onDelete}>
              Delete stage
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button className={btnGhost} onClick={onClose}>
              Cancel
            </button>
            <button className={btnPrimary} onClick={() => onSave({ name, color })}>
              Save
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/* ───────────────────────── Overview View ───────────────────────── */
function OverviewView({ state, stats, threshold, update, onResetSeed }) {
  const [filterSite, setFilterSite] = useState("all");
  const [filterPerson, setFilterPerson] = useState("all");
  const [filterQuiz, setFilterQuiz] = useState("all");

  const cards = [
    ["Sites", state.sites.length],
    ["People", state.people.length],
    ["Quiz cells passed", `${stats.totalPassed} / ${stats.totalScored}`],
    ["Overall completion", `${Math.round(stats.overall * 100)}%`],
  ];

  const lastScoreEntries = [];
  const comparisons = [];
  state.people.forEach((person) => {
    state.sites.forEach((site) => {
      site.components.filter((c) => c.scored).forEach((component) => {
        const rec = state.records[key(site.id, person.id, component.id)] || {};
        const lastHistory = getLastRecordHistory(rec);
        if (lastHistory && lastHistory.score !== null && lastHistory.score !== undefined && lastHistory.score !== "") {
          lastScoreEntries.push({ ...lastHistory, person: person.name, site: site.name, component: component.name });
        }
        const curScore = rec.score ?? null;
        if (lastHistory && curScore !== null && curScore !== undefined && curScore !== "") {
          comparisons.push({
            personId: person.id,
            person: person.name,
            siteId: site.id,
            site: site.name,
            componentId: component.id,
            component: component.name,
            lastScore: Number(lastHistory.score),
            lastDate: lastHistory.date,
            currentScore: Number(curScore),
            currentDate: rec.date || "",
            delta: Number(curScore) - Number(lastHistory.score),
            at: lastHistory.at || "",
          });
        }
      });
    });
  });

  const latestLastScore = lastScoreEntries.sort((a, b) => b.at.localeCompare(a.at))[0] || null;

  if (latestLastScore) {
    cards.push(["Latest prior score", `${latestLastScore.score}% on ${fmtDate(latestLastScore.date)}`]);
  }

  const filteredPeople = state.people.filter((person) => (filterPerson === "all" ? true : person.id === filterPerson));
  const filteredSites = state.sites.filter((site) => (filterSite === "all" ? true : site.id === filterSite));
  const quizOptions = state.sites.flatMap((site) => site.components.filter((c) => c.scored)).filter(
    (comp, index, self) => self.findIndex((item) => item.id === comp.id) === index
  );
  const selectedQuiz = quizOptions.find((comp) => comp.id === filterQuiz) || null;

  const performerRows = filteredPeople
    .map((person) => {
      let scored = 0;
      let passed = 0;
      filteredSites.forEach((site) => {
        site.components.filter((c) => c.scored).forEach((component) => {
          if (filterQuiz !== "all" && component.id !== filterQuiz) return;
          scored++;
          const rec = state.records[key(site.id, person.id, component.id)] || {};
          const passThreshold = component.passThreshold ?? threshold;
          if (rec.score !== null && rec.score !== undefined && rec.score !== "" && Number(rec.score) >= passThreshold) {
            passed++;
          }
        });
      });
      const rate = scored ? passed / scored : 0;
      return { person, rate, scored, passed };
    })
    .filter((row) => row.scored > 0)
    .sort((a, b) => b.rate - a.rate);

  const topPerformers = performerRows.slice(0, 5);
  const bottomPerformers = performerRows.slice(-5).reverse();

  const passRateChart = filteredSites.map((site) => {
    let scored = 0;
    let passed = 0;
    filteredPeople.forEach((person) => {
      site.components.filter((c) => c.scored).forEach((component) => {
        if (filterQuiz !== "all" && component.id !== filterQuiz) return;
        scored++;
        const rec = state.records[key(site.id, person.id, component.id)] || {};
        const passThreshold = component.passThreshold ?? threshold;
        if (rec.score !== null && rec.score !== undefined && rec.score !== "" && Number(rec.score) >= passThreshold) {
          passed++;
        }
      });
    });
    return { site, rate: scored ? passed / scored : 0, scored, passed };
  });

  const scoreTrend = useMemo(() => {
    const allEntries = [];
    state.people.forEach((person) => {
      state.sites.forEach((site) => {
        site.components.filter((c) => c.scored).forEach((component) => {
          if (filterQuiz !== "all" && component.id !== filterQuiz) return;
          const rec = state.records[key(site.id, person.id, component.id)] || {};
          if (rec.score !== null && rec.score !== undefined && rec.score !== "" && rec.date) {
            allEntries.push({ date: rec.date, score: Number(rec.score), person: person.name, site: site.name, component: component.name });
          }
        });
      });
    });
    return allEntries
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-12);
  }, [state, filterQuiz, threshold]);

  const exportResults = () => {
    const payload = {
      generatedAt: new Date().toISOString(),
      filters: { site: filterSite, person: filterPerson, quiz: filterQuiz },
      summary: {
        totalSites: state.sites.length,
        totalPeople: state.people.length,
        totalPassed: stats.totalPassed,
        totalScored: stats.totalScored,
        overallCompletion: `${Math.round(stats.overall * 100)}%`,
      },
      topPerformers,
      bottomPerformers,
      passRateChart,
      scoreTrend,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "training-analytics-report.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredComparisons = comparisons.filter((c) => {
    if (filterSite !== "all" && c.siteId !== filterSite) return false;
    if (filterPerson !== "all" && c.personId !== filterPerson) return false;
    if (filterQuiz !== "all" && c.componentId !== filterQuiz) return false;
    return true;
  });

  // Aggregate per component to avoid duplicate rows for the same shared quiz
  const groupedComparisonsMap = new Map();
  filteredComparisons.forEach((c) => {
    const keyId = c.componentId;
    const entry = groupedComparisonsMap.get(keyId) || {
      componentId: c.componentId,
      component: c.component,
      count: 0,
      lastSum: 0,
      curSum: 0,
    };
    entry.count += 1;
    entry.lastSum += Number.isFinite(c.lastScore) ? c.lastScore : 0;
    entry.curSum += Number.isFinite(c.currentScore) ? c.currentScore : 0;
    groupedComparisonsMap.set(keyId, entry);
  });

  const groupedComparisons = Array.from(groupedComparisonsMap.values()).map((g) => {
    const lastAvg = g.count ? Math.round(g.lastSum / g.count) : 0;
    const curAvg = g.count ? Math.round(g.curSum / g.count) : 0;
    return {
      componentId: g.componentId,
      component: g.component,
      lastScore: lastAvg,
      currentScore: curAvg,
      delta: curAvg - lastAvg,
      count: g.count,
    };
  });

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map(([label, val]) => (
          <div key={label} className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-xs text-slate-400 uppercase tracking-wide">{label}</div>
            <div className="text-2xl font-bold text-slate-800 mt-1 tabular-nums">{val}</div>
          </div>
        ))}
      </div>
      {latestLastScore && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          Latest prior score: <span className="font-semibold">{latestLastScore.score}%</span> on <span className="font-semibold">{fmtDate(latestLastScore.date)}</span>
          <span className="text-slate-600"> — {latestLastScore.person} · {latestLastScore.component}</span>
        </div>
      )}

      {groupedComparisons.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-slate-800">Last → Current score (trend)</h2>
            <div className="text-xs text-slate-400">Showing {groupedComparisons.length} quizzes (averaged)</div>
          </div>
          <div className="mt-3 space-y-2 max-h-64 overflow-auto">
            {groupedComparisons
              .slice()
              .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
              .map((c) => (
                <div key={`${c.componentId}`} className="flex items-center gap-3">
                  <div className="w-56 text-sm text-slate-700 truncate">{c.component} <span className="text-xs text-slate-400">({c.count})</span></div>
                  <div className="flex items-center gap-2">
                    <div className="text-sm text-slate-500 tabular-nums">{c.lastScore}%</div>
                    <div className="text-xs text-slate-400">→</div>
                    <div className={`text-sm font-semibold tabular-nums ${c.delta >= 0 ? "text-emerald-700" : "text-rose-700"}`}>{c.currentScore}%</div>
                  </div>
                  <div className="ml-auto text-xs text-slate-400">{c.delta >= 0 ? "+" : "-"}{Math.abs(c.delta)} pts</div>
                </div>
              ))}
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap gap-3 items-end">
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Site filter</label>
          <select className={input} value={filterSite} onChange={(e) => setFilterSite(e.target.value)}>
            <option value="all">All sites</option>
            {state.sites.map((site) => (
              <option key={site.id} value={site.id}>{site.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Person filter</label>
          <select className={input} value={filterPerson} onChange={(e) => setFilterPerson(e.target.value)}>
            <option value="all">All people</option>
            {state.people.map((person) => (
              <option key={person.id} value={person.id}>{person.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Quiz filter</label>
          <select className={input} value={filterQuiz} onChange={(e) => setFilterQuiz(e.target.value)}>
            <option value="all">All quizzes</option>
            {quizOptions.map((comp) => (
              <option key={comp.id} value={comp.id}>{comp.name}</option>
            ))}
          </select>
        </div>
        {selectedQuiz && (
          <div className="text-xs text-slate-500 bg-slate-50 rounded-lg px-3 py-2">
            Current pass threshold: {selectedQuiz.passThreshold ?? threshold}%
          </div>
        )}
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-100">
            <h2 className="font-semibold text-slate-800">Average by person</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-slate-500 text-left">
                  <th className="px-5 py-2 font-medium">Person</th>
                  <th className="px-3 py-2 font-medium">Avg score</th>
                </tr>
              </thead>
              <tbody>
                {state.people
                  .map((person) => ({ person, average: stats.personScoreAverages[person.id] }))
                  .sort((a, b) => (b.average ?? -1) - (a.average ?? -1))
                  .map(({ person, average }) => (
                    <tr key={person.id} className="border-t border-slate-50">
                      <td className="px-5 py-2.5 font-medium text-slate-700">{person.name}</td>
                      <td className="px-3 py-2.5 tabular-nums text-slate-600">
                        {average === null ? "—" : `${average.toFixed(1)}%`}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-100">
            <h2 className="font-semibold text-slate-800">Average by site</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-slate-500 text-left">
                  <th className="px-5 py-2 font-medium">Site</th>
                  <th className="px-3 py-2 font-medium">Avg score</th>
                </tr>
              </thead>
              <tbody>
                {state.sites
                  .map((site) => ({ site, average: stats.siteScoreAverages[site.id] }))
                  .sort((a, b) => (b.average ?? -1) - (a.average ?? -1))
                  .map(({ site, average }) => (
                    <tr key={site.id} className="border-t border-slate-50">
                      <td className="px-5 py-2.5 font-medium text-slate-700">{site.name}</td>
                      <td className="px-3 py-2.5 tabular-nums text-slate-600">
                        {average === null ? "—" : `${average.toFixed(1)}%`}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-100">
            <h2 className="font-semibold text-slate-800">Average by quiz</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-slate-500 text-left">
                  <th className="px-5 py-2 font-medium">Quiz</th>
                  <th className="px-3 py-2 font-medium">Avg score</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(stats.quizScoreAverages)
                  .map(([quizId, average]) => ({ quizId, average, name: stats.quizNames[quizId] || quizId }))
                  .sort((a, b) => (b.average ?? -1) - (a.average ?? -1))
                  .map(({ quizId, average, name }) => (
                    <tr key={quizId} className="border-t border-slate-50">
                      <td className="px-5 py-2.5 font-medium text-slate-700">{name}</td>
                      <td className="px-3 py-2.5 tabular-nums text-slate-600">
                        {average === null ? "—" : `${average.toFixed(1)}%`}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-100">
          <h2 className="font-semibold text-slate-800">Top & bottom performers</h2>
        </div>
        <div className="grid gap-4 p-5 md:grid-cols-2">
          <div>
            <div className="text-sm font-semibold text-emerald-700 mb-2">Top performers</div>
            <ul className="space-y-2">
              {topPerformers.map((row) => (
                <li key={row.person.id} className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-sm">
                  <span className="text-slate-700">{row.person.name}</span>
                  <span className="font-medium tabular-nums text-slate-600">{Math.round(row.rate * 100)}%</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <div className="text-sm font-semibold text-rose-700 mb-2">Bottom performers</div>
            <ul className="space-y-2">
              {bottomPerformers.map((row) => (
                <li key={row.person.id} className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-sm">
                  <span className="text-slate-700">{row.person.name}</span>
                  <span className="font-medium tabular-nums text-slate-600">{Math.round(row.rate * 100)}%</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between">
          <h2 className="font-semibold text-slate-800">Pass rate by site</h2>
          <button className={btnGhost} onClick={exportResults}>Export results</button>
        </div>
        <div className="p-5 space-y-3">
          {passRateChart.map(({ site, rate }) => (
            <div key={site.id}>
              <div className="mb-1 flex items-center justify-between text-sm">
                <span className="font-medium text-slate-700">{site.name}</span>
                <span className="text-slate-500 tabular-nums">{Math.round(rate * 100)}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.round(rate * 100)}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-100">
          <h2 className="font-semibold text-slate-800">Average score trend</h2>
        </div>
        <div className="p-5 space-y-3">
          {scoreTrend.length === 0 ? (
            <p className="text-sm text-slate-400">No scored history yet for this selection.</p>
          ) : (
            <div className="space-y-2">
              {scoreTrend.map((entry) => (
                <div key={`${entry.date}-${entry.person}-${entry.site}`} className="rounded-lg border border-slate-100 px-3 py-2 text-sm text-slate-600">
                  <div className="flex items-center justify-between gap-2">
                    <span>{entry.person} · {entry.site} · {entry.component}</span>
                    <span className="font-medium tabular-nums">{entry.score}%</span>
                  </div>
                  <div className="text-xs text-slate-400">{fmtDate(entry.date)}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Trained heatmap: sites x people */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between flex-wrap gap-2">
          <h2 className="font-semibold text-slate-800">Training matrix</h2>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span className="flex items-center gap-1">
              <span className="h-3 w-3 rounded-sm bg-emerald-400 inline-block" /> trained
            </span>
            <span className="flex items-center gap-1">
              <span className="h-3 w-3 rounded-sm bg-slate-100 border border-slate-200 inline-block" /> not yet
            </span>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="text-xs border-collapse">
            <thead>
              <tr>
                <th className="sticky left-0 bg-white px-3 py-2 text-left font-medium text-slate-500 min-w-36">
                  Site
                </th>
                {state.people.map((p) => (
                  <th key={p.id} className="px-1.5 py-2 font-medium text-slate-500">
                    <div className="h-20 flex items-end justify-center">
                      <span className="rotate-180 whitespace-nowrap" style={{ writingMode: "vertical-rl" }}>
                        {p.name}
                      </span>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {state.sites.map((s) => (
                <tr key={s.id}>
                  <td className="sticky left-0 bg-white px-3 py-1.5 border-t border-slate-50">
                    <span className="flex items-center gap-2">
                      <Swatch color={s.color} size={12} />
                      <span className="truncate">{s.name}</span>
                    </span>
                  </td>
                  {state.people.map((p) => {
                    const tr = state.records[key(s.id, p.id, "trained")];
                    const on = tr && tr.date;
                    return (
                      <td key={p.id} className="px-1 py-1 border-t border-slate-50 text-center">
                        <div
                          title={on ? `${p.name} · ${fmtDate(tr.date)}` : `${p.name} · not trained`}
                          className={`h-6 w-6 mx-auto rounded-sm ${
                            on ? "bg-emerald-400" : "bg-slate-100 border border-slate-200"
                          }`}
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Settings */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 flex items-center justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <label className="text-sm font-medium text-slate-700">Quiz pass threshold</label>
          <input
            type="number"
            min="0"
            max="100"
            value={threshold}
            onChange={(e) =>
              update((d) => {
                d.settings.passThreshold = Math.max(0, Math.min(100, Number(e.target.value) || 0));
              })
            }
            className="w-20 rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
          />
          <span className="text-sm text-slate-400">%</span>
        </div>
        <button className={btnDanger} onClick={onResetSeed}>
          Reset to original sheet data
        </button>
      </div>
    </div>
  );
}
