import { useState, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";

type Props<T> = {
  title: string;
  items: T[];
  empty: string;
  single?: boolean;
  row: (item: T) => ReactNode;
  detail: (item: T) => ReactNode;
};

export function RecordWorkspace<T extends { id: string }>({
  title,
  items,
  empty,
  single,
  row,
  detail,
}: Props<T>) {
  const [selected, setSelected] = useState("");
  const match = items.find((item) => item.id === selected);
  const current = match ?? items[0];
  return (
    <div className={`panels records ${match || single ? "inspecting" : ""}`}>
      {!single && (
        <section className="recordList" aria-label={title}>
          <div className="recordHeader">
            <div className="listHead">
              <h3>{title}</h3>
            </div>
          </div>
          {items.map((item) => (
            <button
              className="conversation recordRow"
              key={item.id}
              aria-pressed={current?.id === item.id}
              onClick={() => setSelected(item.id)}
            >
              {row(item)}
            </button>
          ))}
          {!current && <p role="status">{empty}</p>}
        </section>
      )}
      <section key={current?.id} className="recordDetail">
        {!single && current && (
          <button className="plain mobileOnly" onClick={() => setSelected("")}>
            <ArrowLeft /> Back to {title.toLowerCase()}
          </button>
        )}
        {current && detail(current)}
      </section>
    </div>
  );
}
