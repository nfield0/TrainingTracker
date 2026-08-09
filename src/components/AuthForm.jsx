import React, { useState } from "react";

export default function AuthForm({ onSignIn, onSignUp }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState("signIn");

  return (
    <div className="space-y-4">
      <div>
        <label className="block text-sm font-medium text-slate-600">Email</label>
        <input className="w-full rounded-2xl border border-slate-300 px-4 py-3 text-sm" value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <div>
        <label className="block text-sm font-medium text-slate-600">Password</label>
        <input type="password" className="w-full rounded-2xl border border-slate-300 px-4 py-3 text-sm" value={password} onChange={(e) => setPassword(e.target.value)} />
      </div>
      <div className="flex items-center gap-2">
        <button className="flex-1 rounded-2xl bg-slate-900 text-white px-4 py-3 text-sm" onClick={() => mode === "signIn" ? onSignIn(email, password) : onSignUp(email, password)}>
          {mode === "signIn" ? "Sign in" : "Create account"}
        </button>
        <button className="text-sm text-slate-600" onClick={() => setMode(mode === "signIn" ? "signUp" : "signIn")}>{mode === "signIn" ? "Create account" : "Have an account? Sign in"}</button>
      </div>
    </div>
  );
}
