"use client";
import { signIn } from "next-auth/react";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

function Login() {
  const err = useSearchParams().get("error");
  return (
    <div className="min-h-screen grid place-items-center bg-gradient-to-br from-brand-900 to-brand-600 p-6">
      <div className="card w-full max-w-sm p-8 text-center">
        <div className="text-2xl font-bold tracking-tight text-brand-900">Print X</div>
        <div className="text-sm text-slate-500 mb-6">Business Intelligence</div>
        {err && (
          <div className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">
            {err === "AccessDenied" ? "Sign in with your printx.net Google account." : <>Sign-in failed. Try again.<div className="mt-1 text-xs opacity-70">Error code: {err}{err === "OAuthCallback" ? " — check GOOGLE_CLIENT_SECRET" : err === "Configuration" ? " — check NEXTAUTH_SECRET / NEXTAUTH_URL" : ""}</div></>}
          </div>
        )}
        <button className="btn-primary w-full justify-center py-2.5" onClick={() => signIn("google", { callbackUrl: "/" })}>
          Sign in with Google
        </button>
        <p className="mt-4 text-xs text-slate-400">printx.net accounts only</p>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense>
      <Login />
    </Suspense>
  );
}
