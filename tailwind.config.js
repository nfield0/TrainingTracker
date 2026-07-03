/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      // Explicit min-width steps used by the data tables / sticky columns.
      minWidth: {
        24: "6rem",
        36: "9rem",
        40: "10rem",
        52: "13rem",
      },
      // Stage-based color coding
      colors: {
        stage: {
          safety: "#FF6B6B",      // Red - Safety
          ss1: "#4ECDC4",         // Teal - Support Stage 1
          ss2: "#45B7D1",         // Blue - Support Stage 2
          ss3: "#96CEB4",         // Green - Support Stage 3
          equipment: "#FFEAA7",   // Yellow - Equipment quizzes
        },
      },
    },
  },
  plugins: [],
};
