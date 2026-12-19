import type { ReactNode } from "react";
import { CalendarDays, Film, Megaphone, Lock, Clock, TriangleAlert } from "lucide-react";
import type { Mail } from "./model";

export function DealTerms({
  m,
  evidence = (value) => value,
}: {
  m: Mail;
  evidence?: (value: string) => ReactNode;
}) {
  const terms = [
    { icon: Film, name: "Deliverables", value: m.work },
    { icon: CalendarDays, name: "Publish by", value: m.date },
    { icon: Megaphone, name: "Usage rights", value: m.rights },
    { icon: Lock, name: "Exclusivity", value: m.exclusive },
    { icon: Clock, name: "Payment terms", value: m.payment },
  ];
  const openTerms = m.missing.filter((term) => term !== "budget");
  return (
    <section>
      <h4>Deal terms</h4>
      {terms
        .filter((term) => term.value)
        .map(({ icon: Icon, name, value }) => (
          <div className="term" key={name}>
            <Icon />
            <div>
              <small>{name}</small>
              {value && evidence(value)}
            </div>
          </div>
        ))}
      {openTerms.length > 0 && (
        <div className="openTerms">
          <h4 className="warn">
            <TriangleAlert /> To confirm
          </h4>
          <p>{new Intl.ListFormat("en").format(openTerms)}.</p>
        </div>
      )}
    </section>
  );
}
