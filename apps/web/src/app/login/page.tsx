'use client';

import { useActionState } from 'react';
import { loginAction } from '../actions';

export default function LoginPage() {
  const [state, action, pending] = useActionState(loginAction, undefined);
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <form
        action={action}
        className="w-full max-w-sm space-y-4 rounded-lg border border-[var(--border)] bg-[var(--panel)] p-6"
      >
        <h1 className="text-xl font-semibold">
          Otaku<span className="text-[var(--accent)]">Play</span> Studio
        </h1>
        <label className="block text-sm">
          Email
          <input
            name="email"
            type="email"
            required
            autoComplete="username"
            className="input mt-1"
          />
        </label>
        <label className="block text-sm">
          Password
          <input
            name="password"
            type="password"
            required
            autoComplete="current-password"
            className="input mt-1"
          />
        </label>
        {state?.error ? <p className="text-sm text-red-400">{state.error}</p> : null}
        <button disabled={pending} className="btn-primary w-full">
          {pending ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </main>
  );
}
