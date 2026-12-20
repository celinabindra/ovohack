import { useEffect, useState, type FormEvent } from "react";
import type { Schema } from "./models/api.generated";
import { request } from "./services/apiClient";
import { Button, Select } from "./components/ui";
import { signOut, switchWorkspace } from "./services/session";

const titles = {
  login: "Sign in",
  register: "Create account",
  verify: "Finish creating your account",
  recover: "Forgot password",
  reset: "Reset password",
};

export function AccountForm({ link }: { link: URLSearchParams }) {
  const [mode, change] = useState<keyof typeof titles>(
    link.has("verify") ? "verify" : link.has("reset") ? "reset" : "login",
  );
  const [message, report] = useState("");
  const [agency, manage] = useState(false);
  const [busy, wait] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    const value = (key: string) => String(fields.get(key) ?? "");
    const email = value("email").trim();
    const password = value("password");
    report("");
    wait(true);
    try {
      if (mode === "register" || mode === "recover") {
        const result = await request(mode === "register" ? "/api/auth/register" : "/api/auth/recover", "post", { email });
        report(result.message);
      } else if (mode === "reset") {
        const result = await request("/api/auth/reset", "post", { password, token: link.get("reset")! });
        history.replaceState(null, "", "/inbox");
        change("login");
        report(result.message);
      } else {
        if (mode === "verify") {
          await request("/api/auth/verify", "post", {
            token: link.get("verify")!, password, name: value("name").trim(),
            kind: agency ? "agency" : "personal", workspaceName: value("workspace").trim(),
          });
        } else await request("/api/auth/login", "post", { email, password });
        switchWorkspace("");
      }
    } catch (error) {
      report((error as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <form onSubmit={submit} key={mode}>
      <h2>{titles[mode]}</h2>
      {sessionStorage.getItem("invite") && (
        <p>Use the invited email address. If you verify in another tab, reopen the invitation after signing in.</p>
      )}
      {mode === "verify" ? <>
        <label>Your name<input name="name" required maxLength={100} autoComplete="name" /></label>
        <label>Workspace
          <Select value={agency ? "agency" : "personal"} onChange={(e) => manage(e.target.value === "agency")}>
            <option value="personal">Creator</option>
            <option value="agency">Talent manager</option>
          </Select>
        </label>
        {agency && <label>Agency or team name<input required name="workspace" maxLength={100} /></label>}
      </> : mode !== "reset" && (
        <label>Email<input name="email" type="email" required autoComplete="email" /></label>
      )}
      {mode !== "recover" && mode !== "register" && (
        <label>{mode === "login" ? "Password" : "New password (12 characters minimum)"}
          <input type="password" name="password" required maxLength={256} minLength={mode === "login" ? 1 : 12}
            autoComplete={mode === "login" ? "current-password" : "new-password"} />
        </label>
      )}
      <Button type="submit" disabled={busy}>
        {mode === "register" || mode === "recover" ? "Email me a link" : titles[mode]}
      </Button>
      {message && <p role="status">{message}</p>}
      <div className="tools">
        {(mode === "login" ? ["register", "recover"] as const : ["login"] as const).map((next) => (
          <button type="button" className="plain" key={next} disabled={busy}
            onClick={() => { change(next); report(""); history.replaceState(null, "", "/inbox"); }}>
            {titles[next]}
          </button>
        ))}
      </div>
    </form>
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
      <h2>{invite ? "Join " + invite.agency + "?" : "Creator invitation"}</h2>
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
        <button onClick={() => leave()}>Decide later</button>
        <button onClick={() => signOut().catch((e) => report(e.message))}>Switch account</button>
      </div>
    </section>
  );
}
