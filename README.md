# Site Training Tracker

A site-centric training tracker for MAS support staff. Sites own a set of
quiz **components**; most are shared org-wide (Safety, Support Stage 1–3,
Conveyor, Lift, Hydraulic Taxi) and some can be unique to a site. Quiz scores
are stored **per person, per quiz** and shared across every site that uses
that quiz, while the **Trained** date stays per-site.

Built with React + Vite + Tailwind CSS. Data is saved to `localStorage`, so it
persists in the browser you use. There's also Export / Import (JSON) in the
header for backup or moving between machines.

## Requirements

- [Node.js](https://nodejs.org/) 18 or newer (includes `npm`).

## Getting started

```bash
npm install      # install dependencies
npm run dev      # start the dev server (prints a localhost URL)
```

Open the printed URL (usually http://localhost:5173) in your browser.

Administrators can create quizzes with single-choice, checkbox (select all
that apply), true/false, and written-answer questions. Written responses are held for
administrator review; marking each written response correct or incorrect
returns the attempt's score. Single-choice questions without an answer key can
also be configured for administrator review. The Stage 1 source questions are
migrated into matching saved quizzes automatically; new manual-review answers
must be graded before the attempt receives a score. The admin Accounts page
provides account search, role management, and person assignments.

Admins can import quiz questions from an `.xlsx` workbook or `.csv` file in
the Quizzes page. Use **Import Excel template** to download a blank template
and select the spreadsheet columns: Question Type, Question, Option 1,
Option 2, Option 3, Correct Answer(s), and Answer Guidance. Enter True or
False for a true/false answer; use the exact choice text for other choice
answers (separate checkbox answers with semicolons).
Imported quizzes open in the quiz editor so questions can be changed and
photos added before saving.

## Build for deployment

```bash
npm run build    # outputs a static site to ./dist
npm run preview  # preview the production build locally
```

The contents of `dist/` are plain static files — host them anywhere (internal
web server, IIS, Netlify, GitHub Pages, etc.). No backend is required.

## Project layout

```
site-training-tracker/
├── index.html              # HTML entry
├── package.json            # scripts + dependencies
├── vite.config.js          # Vite + React plugin
├── tailwind.config.js      # Tailwind content globs + theme tweaks
├── postcss.config.js       # Tailwind + autoprefixer
└── src/
    ├── main.jsx            # entry; localStorage storage shim; renders <App/>
    ├── App.jsx             # the whole tracker (views, data model, modals)
    └── index.css           # Tailwind directives + base styles
```

## Data & persistence

- All state lives under a single `localStorage` key
  (`moffett-site-training-tracker:v1`).
- Use **Export** to download a JSON backup and **Import** to restore it.
- **Reset to original sheet data** (Overview tab) restores the seeded sites,
  people and training dates.

## Notes

- Tailwind is compiled at build time (no CDN), so styling works fully offline.
- The four numeric `min-w-*` steps used by the data tables are declared in
  `tailwind.config.js`.

When Supabase is configured, a failed or missing shared-state read stops
initialization instead of falling back to local or seed data. This prevents a
temporary read problem from overwriting the shared tracker.
