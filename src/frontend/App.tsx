import { useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronRight,
  ArrowDown,
  Inbox,
  ScanText,
  Send,
  Users,
  UserRound,
} from "lucide-react";
import githubIcon from "./assets/icons/github.svg";
import Workspace from "./Workspace";
import { Brand, Button, ButtonLink } from "./components/ui";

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
      <header className="site">
        <Brand />
        <nav>
          <a href="#product">Product</a>
          <a href="#how">How it works</a>
        </nav>
        <div className="row">
          <a href="/login">Sign in</a>
          <ButtonLink variant="contrast" size="sm" href="/register">
            Get started <ArrowRight />
          </ButtonLink>
        </div>
      </header>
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
              <ButtonLink variant="secondary" size="lg" href="#how">
                How it works <ArrowDown />
              </ButtonLink>
            </div>
          </div>
          <div className="frame" id="product">
            <div inert>
              <Workspace preview />
            </div>
            <a className="cover" href="/demo" aria-label="Open the interactive inbox demo" />
          </div>
        </section>
        <section className="steps" id="how">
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
          <ButtonLink size="lg" href="/demo">
            Explore demo <ArrowRight />
          </ButtonLink>
          <small>Sample emails only. No account or mailbox required.</small>
        </section>
      </main>
      <footer>
        <Brand />
        <a className="github-link" href="https://github.com/celinabindra/ovohack">
          <img src={githubIcon} alt="" width="18" height="18" />
          GitHub ↗
        </a>
      </footer>
    </>
  );
}

function Entry({ login }: { login: boolean }) {
  const [step, setStep] = useState(location.pathname === "/onboarding" ? 1 : 0);
  const [creator, setCreator] = useState(false);
  const [tone, setTone] = useState("Friendly");
  const start = () => {
    const path = "/inbox?role=" + (creator ? "creator" : "manager") + "&tone=" + tone;
    localStorage.setItem("dealdesk.profile", path);
    location.assign(path);
  };
  const saved = localStorage.getItem("dealdesk.profile");
  return (
    <main className="entry">
      <Brand />
      <section>
        <small>LOCAL DEMO · NO CREDENTIALS</small>
        {login ? (
          <>
            <h2>Welcome back</h2>
            <p>Sign in to the preview with a sample profile. Your work stays in this browser.</p>
            {saved?.startsWith("/inbox?") && (
              <ButtonLink href={saved}>
                Resume workspace <ArrowRight />
              </ButtonLink>
            )}
            <ButtonLink variant="secondary" href="/inbox?role=manager">
              <Users /> Talent manager <ChevronRight />
            </ButtonLink>
            <ButtonLink variant="secondary" href="/inbox?role=creator">
              <UserRound /> Creator · Ava Chen <ChevronRight />
            </ButtonLink>
            <a href="/register">Set up a demo profile</a>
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
                  <UserRound /> Creator · Ava Chen <ChevronRight />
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
                <a href="/login">Already set up? Sign in</a>
              </>
            )}
            {step === 1 && (
              <>
                <h2>Choose an inbox</h2>
                <p>
                  Preview brand inquiries for {creator ? "Ava Chen" : "your roster"}. Gmail and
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
        <a href="/demo">Explore demo →</a>
      </section>
    </main>
  );
}

export default function App() {
  switch (location.pathname) {
    case "/login":
      return <Entry login />;
    case "/register":
    case "/onboarding":
      return <Entry login={false} />;
    case "/demo":
    case "/inbox":
      return <Workspace />;
    default:
      return <Home />;
  }
}
