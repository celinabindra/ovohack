import { createBrowserRouter, Link, RouterProvider } from "react-router";
import { ArrowRight, Inbox, ScanText, Send } from "lucide-react";
import Workspace from "./Workspace";
import { guestOnly, LoginPage, RegistrationPage, OnboardingPage } from "./AccountForms";
import { AppFooter } from "./components/layout/AppFooter";
import { HeaderActions } from "./components/layout/AppHeader";
import { AppLayout } from "./components/layout/AppLayout";
import { ButtonLink } from "./components/ui";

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
  [Send, "Reply in your voice", "Send replies from Gmail and request creator approval when needed."],
] as const;

function Home() {
  return (
    <>
      <HeaderActions>
        <nav className="row" aria-label="Account">
          <Link to="/login">Log in</Link>
          <ButtonLink variant="contrast" size="sm" href="/register">Sign up</ButtonLink>
        </nav>
      </HeaderActions>
      <main>
        <section className="stage">
          <Waves />
          <div className="hero">
            <h1>
              Manage brand deals.
              <br />
              <em>Right inside your inbox.</em>
            </h1>
            <p>
              Keep conversations, terms and approvals together. Manage sponsorships
              for yourself or your entire roster.
            </p>
            <div className="actions">
              <ButtonLink size="lg" href="/register">
                Get started <ArrowRight />
              </ButtonLink>
            </div>
          </div>
          <div className="inboxPreview">
            <img src="/inbox-preview.png" width="2490" height="1166"
              alt="Deal Desk showing a sponsorship inquiry, its email thread, the proposed fee and deliverables side by side" />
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

const router = createBrowserRouter([
  {
    Component: AppLayout,
    HydrateFallback: AppLayout,
    children: [
      { index: true, Component: Home },
      { path: "login", loader: guestOnly, Component: LoginPage },
      { path: "register", loader: guestOnly, Component: RegistrationPage },
      { path: "onboarding", loader: guestOnly, Component: OnboardingPage },
      { path: "inbox", Component: Workspace },
      { path: "*", Component: Home },
    ],
  },
]);

export default function App() {
  return <RouterProvider router={router} />;
}
