import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ChevronRight, UserRound, Users } from "lucide-react";
import { Link, redirect, useSearchParams } from "react-router";
import type { Schema } from "./models/api.generated";
import { request, SignedOut } from "./services/apiClient";
import { HeaderActions } from "./components/layout/AppHeader";
import { Button, ButtonLink } from "./components/ui";
import { signOut, switchWorkspace } from "./services/session";

export async function guestOnly() {
  try {
    await request("/api/auth/me", "get");
    return redirect("/inbox");
  } catch {
    // Render the form even if the API is offline. Submitting reports the error inline.
    return null;
  }
}

function Entry({ login, children }: { login?: boolean; children: ReactNode }) {
  return (
    <div className="entry">
      <HeaderActions>
        <div className="row entryNav">
          <span>{login ? "New to Deal Desk?" : "Already have an account?"}</span>
          {login ? <ButtonLink size="sm" href="/register">Sign up</ButtonLink> : <Link to="/login">Log in</Link>}
        </div>
      </HeaderActions>
      <main>{children}</main>
    </div>
  );
}

export function LoginPage() {
  const [params] = useSearchParams();
  const [busy, wait] = useState(false);
  const [message, report] = useState("");
  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    report("");
    wait(true);
    try {
      await request("/api/auth/login", "post", {
        email: String(fields.get("email")).trim(), password: String(fields.get("password")),
      });
      switchWorkspace("");
    } catch (error) {
      report((error as Error).message);
      wait(false);
    }
  }
  return (
    <Entry login>
      <h1>Welcome back</h1>
      {params.has("registered") && <p>You already have a Deal Desk account. Log in to continue.</p>}
      {sessionStorage.getItem("invite") && <p>Log in with the invited email or <Link to="/register">sign up</Link> to join your manager.</p>}
      <form onSubmit={login}>
        <label>Email<input name="email" type="email" required autoComplete="username" maxLength={320} /></label>
        <label>Password<input name="password" type="password" required autoComplete="current-password" maxLength={256} /></label>
        {message && <p role="alert">{message}</p>}
        <Button type="submit" aria-busy={busy}>{busy ? "Logging in…" : "Log in"}</Button>
      </form>
    </Entry>
  );
}

const signupErrors: Record<string, string> = {
  cancelled: "Email verification was cancelled. Choose your role to try again.",
  expired: "Verification expired. Start again in this tab.",
  failed: "We couldn’t verify your Google account. Please try again.",
  conflict: "This email is linked to another account. Check your sign-up address.",
};

export function RegistrationPage() {
  const [params] = useSearchParams();
  const kind = params.get("role");
  const reason = params.get("signup") ?? "";
  const [busy, wait] = useState(false);
  const [message, report] = useState("");
  if (kind !== "personal" && kind !== "agency") return (
    <Entry>
      <h1>How will you use Deal Desk?</h1>
      {sessionStorage.getItem("invite") && <p>Choose Creator to review your manager’s invitation.</p>}
      {Object.hasOwn(signupErrors, reason) && <p role="alert">{signupErrors[reason]}</p>}
      <Link className="roleChoice neutralControl" to="?role=personal">
        <UserRound aria-hidden /><span>Creator<small>Manage my own partnerships</small></span><ChevronRight aria-hidden />
      </Link>
      <Link className="roleChoice neutralControl" to="?role=agency">
        <Users aria-hidden /><span>Talent manager<small>Manage deals for a roster of creators</small></span><ChevronRight aria-hidden />
      </Link>
    </Entry>
  );
  async function verify() {
    if (kind !== "agency" && kind !== "personal") return;
    wait(true);
    report("");
    try {
      const { url } = await request("/api/auth/google", "post", { kind });
      location.assign(url);
    } catch (error) {
      report((error as Error).message);
      wait(false);
    }
  }
  return (
    <Entry>
      <h1>Verify your email</h1>
      <p>Use Google once to verify your {kind === "agency" ? "talent manager" : "creator"} account.
        You’ll set a Deal Desk password next.</p>
      {sessionStorage.getItem("invite") && <p>Use the exact address your manager invited.</p>}
      <Button variant="secondary" aria-busy={busy} onClick={verify}>
        <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z"/>
          <path fill="#4285F4" d="M46.98 24.55c0-1.56-.14-3.06-.4-4.5H24v9.02h12.94a11.05 11.05 0 0 1-4.8 7.22l7.73 6c4.52-4.18 7.11-10.34 7.11-17.74Z"/>
          <path fill="#FBBC05" d="M10.53 28.59A14.5 14.5 0 0 1 9.77 24c0-1.6.28-3.15.76-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.88.93 7.54 2.56 10.78l7.97-6.19Z"/>
          <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.87-5.81l-7.73-6c-2.15 1.45-4.92 2.31-8.14 2.31-6.26 0-11.57-4.22-13.46-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z"/>
        </svg>
        {busy ? "Opening Google…" : "Continue with Google"}
      </Button>
      {message && <p role="alert">{message}</p>}
      <small>This step doesn’t give Deal Desk access to Gmail.</small>
      <Link to="/register">Change role</Link>
    </Entry>
  );
}

export function OnboardingPage() {
  const [signup, show] = useState<Schema["VerifiedSignup"]>();
  const [message, report] = useState("");
  const [busy, wait] = useState(false);
  useEffect(() => {
    request("/api/auth/signup", "get").then(show).catch((error) => report(error.message));
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!signup) return;
    const fields = new FormData(event.currentTarget);
    report("");
    wait(true);
    try {
      await request("/api/auth/workspace", "post", {
        email: signup.email, kind: signup.kind, password: String(fields.get("password")),
        name: String(fields.get("name")).trim(), workspaceName: String(fields.get("workspace") ?? "").trim(),
      });
      switchWorkspace("");
    } catch (error) {
      if (error instanceof SignedOut) show(undefined);
      report((error as Error).message);
      wait(false);
    }
  }
  return (
    <Entry>
      <h1>Set up your workspace</h1>
      {signup ? <form onSubmit={submit}>
        <label>Verified email<input readOnly type="email" name="email" value={signup.email} autoComplete="username" /></label>
        <label>Your name<input name="name" required maxLength={100} defaultValue={signup.name} autoComplete="name" /></label>
        {signup.kind === "agency" && <label>Agency or team name<input required name="workspace" maxLength={100} autoComplete="organization" /></label>}
        <label>Deal Desk password
          <input name="password" type="password" required minLength={15} maxLength={256}
            autoComplete="new-password" aria-describedby="passwordHint" />
          <small id="passwordHint">Use at least 15 characters.</small>
        </label>
        {message && <p role="alert">{message}</p>}
        <Button type="submit" aria-busy={busy}>{busy ? "Creating account…" : "Create account"}</Button>
      </form> : message ? <p role="alert">{message}</p> : <p role="status">Checking verification…</p>}
      <Link to="/register">{signup ? "Change email or role" : "Return to sign up"}</Link>
    </Entry>
  );
}

export function InvitationForm({ session }: { session: Schema["Session"] }) {
  const token = sessionStorage.getItem("invite")!;
  const [invite, show] = useState<Schema["Invitation"]>();
  const [message, report] = useState("");
  const [busy, wait] = useState(false);
  useEffect(() => {
    request("/api/invitations/inspect", "post", { token }).then(show).catch((e) => report(e.message));
  }, [token]);
  function leave(id = "") {
    sessionStorage.removeItem("invite");
    switchWorkspace(id);
  }
  async function decide(accept: boolean) {
    wait(true);
    try {
      const result = await request("/api/invitations/respond", "post", { token, accept });
      leave(accept ? result.workspace : "");
    } catch (error) {
      report((error as Error).message);
      wait(false);
    }
  }
  return (
    <section>
      <h1>{invite ? "Join " + invite.agency + "?" : "Creator invitation"}</h1>
      <p>Signed in as {session.email}</p>
      {invite && <>
        <p>You’ll see inquiries assigned to you. Your own inbox stays private.</p>
        <div className="tools">
          <Button disabled={busy} onClick={() => decide(true)}>Accept</Button>
          <Button variant="secondary" disabled={busy} onClick={() => decide(false)}>Decline</Button>
        </div>
      </>}
      {message && <p role="alert">{message}</p>}
      <div className="tools">
        <Button variant="ghost" disabled={busy} onClick={() => leave()}>Decide later</Button>
        <Button variant="ghost" disabled={busy} onClick={() => signOut().catch((e) => report(e.message))}>Switch account</Button>
      </div>
    </section>
  );
}
