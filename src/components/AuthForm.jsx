import React, { useState } from "react";

export default function AuthForm({ onSignIn, onSignUp, onForgotPassword, onUpdatePassword, passwordRecovery = false }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState("signIn");
  const [status, setStatus] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const submitForgotPassword = async (event) => {
    event.preventDefault();
    setStatus("");
    setSubmitting(true);
    try {
      await onForgotPassword(email);
      setStatus("If an account exists for that email, a password reset link has been sent.");
    } catch (error) {
      setStatus(error.message || String(error));
    } finally {
      setSubmitting(false);
    }
  };

  const submitPasswordUpdate = async (event) => {
    event.preventDefault();
    setStatus("");
    setSubmitting(true);
    try {
      await onUpdatePassword(password);
      setStatus("Your password was updated. Please sign in.");
    } catch (error) {
      setStatus(error.message || String(error));
    } finally {
      setSubmitting(false);
    }
  };

  if (passwordRecovery) {
    return (
      <form className="space-y-4" onSubmit={submitPasswordUpdate}>
        <div>
          <label className="block text-sm font-medium text-slate-600">New password</label>
          <input
            type="password"
            required
            minLength={6}
            autoComplete="new-password"
            className="w-full rounded-2xl border border-slate-300 px-4 py-3 text-sm"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>
        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-2xl bg-slate-900 px-4 py-3 text-sm text-white disabled:opacity-60"
        >
          {submitting ? "Updating..." : "Update password"}
        </button>
        {status && <p className="text-sm text-slate-600">{status}</p>}
      </form>
    );
  }

  if (mode === "forgot") {
    return (
      <form className="space-y-4" onSubmit={submitForgotPassword}>
        <div>
          <label className="block text-sm font-medium text-slate-600">Email</label>
          <input
            type="email"
            required
            autoComplete="email"
            className="w-full rounded-2xl border border-slate-300 px-4 py-3 text-sm"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>
        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-2xl bg-slate-900 px-4 py-3 text-sm text-white disabled:opacity-60"
        >
          {submitting ? "Sending..." : "Send reset link"}
        </button>
        <button type="button" className="block w-full text-sm text-slate-600" onClick={() => { setMode("signIn"); setStatus(""); }}>
          Back to sign in
        </button>
        {status && <p className="text-sm text-slate-600">{status}</p>}
      </form>
    );
  }

  return (
    <form className="space-y-4" onSubmit={(event) => {
      event.preventDefault();
      if (mode === "signIn") onSignIn(email, password);
      else onSignUp(email, password);
    }}>
      <div>
        <label className="block text-sm font-medium text-slate-600">Email</label>
        <input type="email" required autoComplete="email" className="w-full rounded-2xl border border-slate-300 px-4 py-3 text-sm" value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <div>
        <label className="block text-sm font-medium text-slate-600">Password</label>
        <input type="password" required minLength={mode === "signUp" ? 6 : undefined} autoComplete={mode === "signIn" ? "current-password" : "new-password"} className="w-full rounded-2xl border border-slate-300 px-4 py-3 text-sm" value={password} onChange={(e) => setPassword(e.target.value)} />
      </div>
      <div className="flex items-center gap-2">
        <button type="submit" className="flex-1 rounded-2xl bg-slate-900 text-white px-4 py-3 text-sm">
          {mode === "signIn" ? "Sign in" : "Create account"}
        </button>
        <button type="button" className="text-sm text-slate-600" onClick={() => setMode(mode === "signIn" ? "signUp" : "signIn")}>{mode === "signIn" ? "Create account" : "Have an account? Sign in"}</button>
      </div>
      {mode === "signIn" && (
        <button type="button" className="block w-full text-sm text-slate-600" onClick={() => setMode("forgot")}>
          Forgot password?
        </button>
      )}
    </form>
  );
}
