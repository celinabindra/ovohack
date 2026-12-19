import { useWorkspaceData, workspaceUser, saveProfile } from "./services/workspace";
import { useState } from "react";
import { createBrowserRouter, Link, RouterProvider, useNavigate } from "react-router";
import {
  ArrowRight,
  Check,
  ChevronRight,
  Inbox,
  ScanText,
  Send,
  Users,
  UserRound,
} from "lucide-react";
import Workspace from "./Workspace";
import { AppFooter } from "./components/layout/AppFooter";
import { HeaderActions } from "./components/layout/AppHeader";
import { AppLayout } from "./components/layout/AppLayout";
import { Button, ButtonLink } from "./components/ui";

function Waves() {
  return (
    <svg className="waves" viewBox="0 0 1440 480" preserveAspectRatio="none" aria-hidden="true">
      {Array.from({ length: 44 }, (_, i) => (
        <path
          key={i}
          d={
            "M-5 " +
            (50 + i * 6) +
            " C260 " +
            (56 + i * 2) +
            " 252 " +
            (490 - i * 4) +
            " 722 386 S1180 " +
            (352 - i * 7) +
            " 1445 " +
            (i * 6 + 15)
          }
        />
      ))}
    </svg>
  );
}

const features = [
  [
    Inbox,
    "Find the right deal",
    "Filter by creator and see which offers need a reply or a closer look.",
  ],
  [
    ScanText,
    "Check the terms",
    "Compare the fee, deliverables and usage rights with the original email.",
  ],
  [Send, "Reply in your voice", "Edit a suggested response and decide exactly what to promise."],
] as const;

function Home() {
  return (
    <>
      <HeaderActions>
        <div className="row">
          <Link to="/login">Sign in</Link>
          <ButtonLink variant="contrast" size="sm" href="/register">
            Get started <ArrowRight />
          </ButtonLink>
        </div>
      </HeaderActions>
      <main>
        <section className="stage">
          <Waves />
          <div className="hero">
            <h1>
              Your AI talent manager.
              <br />
              <em>Right inside your inbox.</em>
            </h1>
            <p>
              Turn brand emails into clear deal terms and personalized replies. Manage sponsorships
              for yourself or your entire roster.
            </p>
            <div className="actions">
              <ButtonLink size="lg" href="/demo">
                Explore demo <ArrowRight />
              </ButtonLink>
              <small>Sample emails only. No account or mailbox required.</small>
            </div>
          </div>
          <div className="frame">
            <div inert>
              <Workspace preview />
            </div>
            <Link className="cover" to="/demo" aria-label="Open the interactive inbox demo" />
          </div>
        </section>
        <section className="steps">
          <h2>
            From first offer to <em>final reply.</em>
          </h2>
          <div className="columns">
            {features.map(([Icon, title, body]) => (
              <article key={title}>
                <Icon />
                <h3>{title}</h3>
                <p>{body}</p>
              </article>
            ))}
          </div>
        </section>
      </main>
      <AppFooter />
    </>
  );
}

function Entry({ login = false, onboarding = false }: { login?: boolean; onboarding?: boolean }) {
  const navigate = useNavigate();
  const [step, setStep] = useState(onboarding ? 1 : 0);
  const [creator, setCreator] = useState(false);
  const [tone, setTone] = useState("Friendly");
  const start = () => {
    const path = "/inbox?role=" + (creator ? "creator" : "manager");
    saveProfile(path, tone, creator);
    navigate(path);
  };
  const data = useWorkspaceData();
  const saved = data.profile;
  const { identity: creatorName } = workspaceUser(data, true);
  return (
    <div className="entry">
      <HeaderActions>
        {login ? (
          <ButtonLink variant="contrast" size="sm" href="/register">
            Get started
          </ButtonLink>
        ) : step === 0 ? (
          <Link to="/login">Sign in</Link>
        ) : (
          <Link to={creator ? "/inbox?role=creator" : "/demo"}>Skip for now</Link>
        )}
      </HeaderActions>
      <main>
        <small>LOCAL DEMO · NO CREDENTIALS</small>
        {login ? (
          <>
            <h2>Welcome back</h2>
            <p>Sign in to the preview with a sample profile. Refreshing resets the demo.</p>
            {saved?.startsWith("/inbox?") && (
              <ButtonLink href={saved}>
                Resume workspace <ArrowRight />
              </ButtonLink>
            )}
            <ButtonLink variant="secondary" href="/inbox?role=manager">
              <Users /> Talent manager <ChevronRight />
            </ButtonLink>
            <ButtonLink variant="secondary" href="/inbox?role=creator">
              <UserRound /> Creator · {creatorName} <ChevronRight />
            </ButtonLink>
          </>
        ) : (
          <>
            {step === 0 && (
              <>
                <h2>Get started</h2>
                <p>
                  Choose a sample profile. Setup creates a local preview without registering a real
                  account.
                </p>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setCreator(true);
                    setStep(1);
                  }}
                >
                  <UserRound /> Creator · {creatorName} <ChevronRight />
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setCreator(false);
                    setStep(1);
                  }}
                >
                  <Users /> Talent manager <ChevronRight />
                </Button>
              </>
            )}
            {step === 1 && (
              <>
                <h2>Choose an inbox</h2>
                <p>
                  Preview brand inquiries for {creator ? creatorName : "your roster"}. Gmail and
                  Outlook connections are planned for a future release.
                </p>
                <Button onClick={() => setStep(2)}>
                  <Inbox /> Use sample emails <ArrowRight />
                </Button>
              </>
            )}
            {step === 2 && (
              <>
                <h2>Set your reply style</h2>
                <p>Choose the tone for new sample drafts. Your existing edits are preserved.</p>
                {["Friendly", "Formal"].map((t) => (
                  <Button
                    variant="secondary"
                    key={t}
                    aria-pressed={t === tone}
                    onClick={() => setTone(t)}
                  >
                    {t}
                    {t === tone && <Check />}
                  </Button>
                ))}
                <Button onClick={start}>
                  Open workspace <ArrowRight />
                </Button>
              </>
            )}
            {step > 0 && (
              <Button variant="ghost" onClick={() => setStep(step - 1)}>
                Back
              </Button>
            )}
          </>
        )}
        <Link to="/demo">Explore demo →</Link>
      </main>
    </div>
  );
}

const router = createBrowserRouter([
  {
    Component: AppLayout,
    children: [
      { index: true, Component: Home },
      { path: "login", element: <Entry key="login" login /> },
      { path: "register", element: <Entry key="register" /> },
      { path: "onboarding", element: <Entry key="onboarding" onboarding /> },
      { path: "demo", Component: Workspace },
      { path: "inbox", Component: Workspace },
      { path: "*", Component: Home },
    ],
  },
]);

export default function App() {
  return <RouterProvider router={router} />;
}
