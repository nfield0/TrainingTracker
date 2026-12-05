import React, { useMemo, useState } from "react";

const DAY_MS = 24 * 60 * 60 * 1000;
const TARGET_MONTHS = 2;
const inputClass =
  "rounded-lg border border-slate-300 px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-slate-400";
const buttonClass =
  "inline-flex items-center rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100";

function parseDate(value) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDate(value) {
  const date = parseDate(value);
  return date
    ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(date)
    : "—";
}

function addCalendarMonths(date, months) {
  const day = date.getUTCDate();
  const result = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

function getTimeline(person, milestones, today) {
  const start = parseDate(person.trainingStartDate);
  if (!start || milestones.length === 0) {
    return { start: null, end: null, items: [], currentIndex: -1, overdueCount: 0 };
  }

  const end = addCalendarMonths(start, TARGET_MONTHS);
  const span = Math.max(1, Math.round((end - start) / DAY_MS));
  const totalWeight = milestones.reduce((sum, milestone) => sum + Math.max(0, Number(milestone.durationWeeks) || 0), 0);
  let elapsedWeight = 0;
  let previousOffset = 0;

  const items = milestones.map((milestone, index) => {
    const weight = totalWeight ? Math.max(0, Number(milestone.durationWeeks) || 0) : 1;
    elapsedWeight += weight;
    const dueOffset = index === milestones.length - 1
      ? span
      : Math.round((elapsedWeight / (totalWeight || milestones.length)) * span);
    const dueDate = new Date(start.getTime() + dueOffset * DAY_MS);
    const completionDate = parseDate(person.milestoneCompletions?.[milestone.id]);
    const overdue = !completionDate && dueDate < today;
    const width = ((dueOffset - previousOffset) / span) * 100;
    previousOffset = dueOffset;
    return {
      ...milestone,
      width,
      dueDate,
      completionDate,
      overdue,
    };
  });
  const currentIndex = items.findIndex((item) => !item.completionDate);
  return {
    start,
    end,
    items,
    currentIndex,
    overdueCount: items.filter((item) => item.overdue).length,
  };
}

function statusFor(timeline) {
  if (!timeline.start) return { label: "Start date needed", style: "bg-slate-100 text-slate-600" };
  if (timeline.currentIndex === -1) return { label: "Complete", style: "bg-emerald-100 text-emerald-700" };
  if (timeline.overdueCount) return { label: "Behind schedule", style: "bg-rose-100 text-rose-700" };
  return { label: "On track", style: "bg-sky-100 text-sky-700" };
}

function MilestoneSettings({ milestones, update }) {
  const updateMilestone = (id, patch) => update((draft) => {
    const milestone = draft.milestones.find((item) => item.id === id);
    if (milestone) Object.assign(milestone, patch);
  });

  return (
    <details className="mb-5 rounded-xl border border-slate-200 bg-white">
      <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-slate-700">
        Configure milestones
        <span className="ml-2 font-normal text-slate-400">Milestone durations set their relative timing within the 2-month target.</span>
      </summary>
      <div className="space-y-2 border-t border-slate-100 p-4">
        {milestones.map((milestone, index) => (
          <div key={milestone.id} className="flex flex-wrap items-center gap-2">
            <span className="w-6 text-xs text-slate-400">{index + 1}.</span>
            <input
              aria-label={`Milestone ${index + 1} name`}
              className={`${inputClass} min-w-48 flex-1`}
              value={milestone.name}
              onChange={(event) => updateMilestone(milestone.id, { name: event.target.value })}
            />
            <input
              aria-label={`Milestone ${index + 1} duration in weeks`}
              className={`${inputClass} w-24`}
              type="number"
              min="0"
              step="0.5"
              value={milestone.durationWeeks}
              onChange={(event) => updateMilestone(milestone.id, { durationWeeks: event.target.value === "" ? 0 : Number(event.target.value) })}
            />
            <span className="text-xs text-slate-500">weeks</span>
            <button
              type="button"
              className={buttonClass}
              aria-label={`Move ${milestone.name} up`}
              disabled={index === 0}
              onClick={() => update((draft) => {
                [draft.milestones[index - 1], draft.milestones[index]] = [draft.milestones[index], draft.milestones[index - 1]];
              })}
            >
              Move up
            </button>
            <button
              type="button"
              className={buttonClass}
              aria-label={`Move ${milestone.name} down`}
              disabled={index === milestones.length - 1}
              onClick={() => update((draft) => {
                [draft.milestones[index + 1], draft.milestones[index]] = [draft.milestones[index], draft.milestones[index + 1]];
              })}
            >
              Move down
            </button>
            <button
              type="button"
              className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-40"
              disabled={milestones.length <= 1}
              onClick={() => update((draft) => {
                draft.milestones = draft.milestones.filter((item) => item.id !== milestone.id);
              })}
            >
              Remove
            </button>
          </div>
        ))}
        <button
          type="button"
          className="mt-2 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-700"
          onClick={() => update((draft) => {
            draft.milestones.push({
              id: `milestone-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              name: `Stage ${draft.milestones.length + 1}`,
              durationWeeks: 1,
            });
          })}
        >
          + Add milestone
        </button>
      </div>
    </details>
  );
}

export default function TrackingView({ state, people, update, isAdmin }) {
  const [search, setSearch] = useState("");
  const milestones = state.milestones || [];
  const today = useMemo(() => {
    const now = new Date();
    return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  }, []);
  const trackedPeople = people
    .filter((person) => person.name.toLowerCase().includes(search.trim().toLowerCase()))
    .map((person) => ({ person, timeline: getTimeline(person, milestones, today) }));
  const behindCount = trackedPeople.filter(({ timeline }) => timeline.overdueCount > 0).length;
  const activeCount = trackedPeople.filter(({ timeline }) => timeline.start && timeline.currentIndex !== -1).length;
  const completeCount = trackedPeople.filter(({ timeline }) => timeline.start && timeline.currentIndex === -1).length;

  const setStartDate = (personId, value) => update((draft) => {
    const person = draft.people.find((item) => item.id === personId);
    if (person) person.trainingStartDate = value;
  });
  const setCompletionDate = (personId, milestoneId, value) => update((draft) => {
    const person = draft.people.find((item) => item.id === personId);
    if (!person) return;
    if (!person.milestoneCompletions) person.milestoneCompletions = {};
    if (value) person.milestoneCompletions[milestoneId] = value;
    else delete person.milestoneCompletions[milestoneId];
  });

  return (
    <div className="space-y-5">
      <section className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-800">Trainee tracking</h2>
          <p className="mt-1 text-sm text-slate-500">
            Milestone deadlines are paced by their duration weights across a two-calendar-month target.
          </p>
        </div>
        <input
          className={`${inputClass} w-full sm:w-64`}
          type="search"
          aria-label="Search trainees"
          placeholder="Search trainees…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </section>

      {isAdmin && <MilestoneSettings milestones={milestones} update={update} />}

      <section className="grid gap-3 sm:grid-cols-3">
        <SummaryCard label="In progress" value={activeCount} style="text-sky-700" />
        <SummaryCard label="Behind schedule" value={behindCount} style={behindCount ? "text-rose-700" : "text-slate-700"} />
        <SummaryCard label="Completed" value={completeCount} style="text-emerald-700" />
      </section>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-5 py-3">
          <h3 className="font-semibold text-slate-800">Trainee progress and timeline</h3>
          <p className="mt-0.5 text-xs text-slate-500">Set a start date and record each milestone completion to keep the schedule current.</p>
        </div>
        {trackedPeople.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-400">No trainees found.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {trackedPeople.map(({ person, timeline }) => {
              const status = statusFor(timeline);
              const currentMilestone = timeline.currentIndex >= 0 ? milestones[timeline.currentIndex] : null;
              const nextDue = timeline.currentIndex >= 0 ? timeline.items[timeline.currentIndex]?.dueDate : null;
              const todayPosition = timeline.start && timeline.end
                ? Math.max(0, Math.min(100, ((today - timeline.start) / (timeline.end - timeline.start)) * 100))
                : -1;
              return (
                <article key={person.id} className="p-4 sm:p-5">
                  <div className="grid gap-4 xl:grid-cols-[minmax(620px,0.9fr)_minmax(700px,1.4fr)]">
                    <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
                      <div>
                        <div className="text-xs text-slate-500">Trainee</div>
                        <div className="font-semibold text-slate-800">{person.name}</div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500">Trainer / mentor</div>
                        <div className="text-sm text-slate-700">{person.trainer || "—"}</div>
                      </div>
                      <label className="text-xs text-slate-500">
                        Start date
                        <input
                          type="date"
                          className={`${inputClass} mt-1 block w-full text-slate-700`}
                          value={person.trainingStartDate || ""}
                          onChange={(event) => setStartDate(person.id, event.target.value)}
                        />
                      </label>
                      <div>
                        <div className="text-xs text-slate-500">Current milestone</div>
                        <div className="mt-1 text-sm font-medium text-slate-700">{currentMilestone?.name || (milestones.length ? "All milestones complete" : "No milestones defined")}</div>
                        <div className="mt-1 text-xs text-slate-500">
                          Next due: {nextDue ? formatDate(nextDue.toISOString().slice(0, 10)) : "—"}
                        </div>
                      </div>
                      <div className="sm:col-span-2">
                        <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${status.style}`}>
                          {status.label}
                          {timeline.overdueCount > 0 && ` · ${timeline.overdueCount} overdue`}
                        </span>
                      </div>
                    </div>

                    <div className="min-w-0 overflow-x-auto">
                      {timeline.start && timeline.items.length ? (
                        <div className="min-w-[700px]">
                          <div className="mb-1 flex justify-between text-[11px] text-slate-500">
                            <span>{formatDate(person.trainingStartDate)}</span>
                            <span>2-month target · {formatDate(timeline.end.toISOString().slice(0, 10))}</span>
                          </div>
                          <div className="relative flex h-16 overflow-hidden rounded-lg border border-slate-200">
                            {timeline.items.map((item, index) => {
                              const complete = Boolean(item.completionDate);
                              const late = complete && item.completionDate > item.dueDate;
                              const segmentStyle = complete
                                ? late ? "bg-amber-100 text-amber-900" : "bg-emerald-100 text-emerald-900"
                                : item.overdue ? "bg-rose-100 text-rose-900" : "bg-sky-50 text-slate-700";
                              const completionLabel = item.completionDate
                                ? `Done ${formatDate(item.completionDate.toISOString().slice(0, 10))}`
                                : item.overdue ? "Behind" : "Not completed";
                              return (
                                <div
                                  key={item.id}
                                  title={`${item.name}: due ${formatDate(item.dueDate.toISOString().slice(0, 10))}; ${completionLabel}`}
                                  className={`flex min-w-0 flex-col justify-center border-r border-white px-1.5 text-center last:border-r-0 ${segmentStyle}`}
                                  style={{ width: `${item.width}%` }}
                                >
                                  <span className="truncate text-[10px] font-semibold">{index + 1}. {item.name}</span>
                                  <span className="truncate text-[9px]">Due {formatDate(item.dueDate.toISOString().slice(0, 10))}</span>
                                  <span className="truncate text-[9px]">{completionLabel}</span>
                                </div>
                              );
                            })}
                            {todayPosition >= 0 && (
                              <div
                                className="pointer-events-none absolute inset-y-0 z-10 border-l-2 border-slate-900"
                                style={{ left: `${todayPosition}%` }}
                                title="Today"
                              >
                                <span className="absolute left-1 top-0 rounded bg-slate-900 px-1 text-[9px] text-white">Today</span>
                              </div>
                            )}
                          </div>
                          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                            {timeline.items.map((item, index) => (
                              <label key={item.id} className="min-w-0 text-[11px] text-slate-500">
                                {index + 1}. {item.name} · due {formatDate(item.dueDate.toISOString().slice(0, 10))}
                                <input
                                  type="date"
                                  aria-label={`${person.name}: ${item.name} completion date`}
                                  className={`${inputClass} mt-1 block w-full text-xs text-slate-700`}
                                  value={person.milestoneCompletions?.[item.id] || ""}
                                  onChange={(event) => setCompletionDate(person.id, item.id, event.target.value)}
                                />
                              </label>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <div className="flex h-full min-h-24 items-center justify-center rounded-lg border border-dashed border-slate-300 text-center text-sm text-slate-400">
                          {milestones.length ? "Add a start date to create the planned timeline." : "Add milestones to create the planned timeline."}
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

function SummaryCard({ label, value, style }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${style}`}>{value}</div>
    </div>
  );
}
