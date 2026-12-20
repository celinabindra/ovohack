import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { Button, Input } from "../components/ui";
import { clamp, paneLayout, paneLimits, type Pane, type PanePreferences } from "./panes";

type Props = {
  preferences: PanePreferences;
  change: (next: PanePreferences) => void;
  table: boolean;
  showTable: boolean;
};

function usePanelSize(ref: RefObject<HTMLElement | null>, preview = false) {
  const [size, setSize] = useState({ viewport: window.innerWidth, available: window.innerWidth });
  useLayoutEffect(() => {
    if (preview) return;
    const element = ref.current!;
    const measure = () => setSize({ viewport: window.innerWidth, available: element.clientWidth });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [ref, preview]);
  return size;
}

export function InboxPanels({
  preferences,
  change,
  preview,
  table,
  showTable,
  children,
}: Props & { preview: boolean; children: ReactNode }) {
  const panels = useRef<HTMLDivElement>(null);
  const { viewport, available } = usePanelSize(panels, preview);
  const layout = paneLayout(preferences, viewport, available, table, showTable);
  const [drag, setDrag] = useState<{ pane: Pane; start: number; width: number }>();
  const widths = { list: layout.list.width, details: layout.details.width };
  if (drag) widths[drag.pane] = clamp(drag.width, paneLimits[drag.pane].min, layout[drag.pane].max);

  function splitter(pane: Pane) {
    const { width, max } = layout[pane];
    if (preview || !width) return null;
    const { label, min } = paneLimits[pane];
    const direction = pane === "list" ? 1 : -1;
    const active = drag?.pane === pane;
    const value = widths[pane];
    function resize(next?: number) {
      const current = { ...preferences.current };
      if (next === undefined) {
        if (current[pane] === undefined) return;
        delete current[pane];
      } else {
        const target = clamp(next, min, max);
        if (target === width) return;
        current[pane] = target;
        // Keep a constrained list still when making the details pane narrower.
        if (
          pane === "details" &&
          target < width &&
          layout.list.width &&
          layout.list.width < (current.list ?? layout.defaults.list)
        )
          current.list = layout.list.width;
      }
      change({ ...preferences, current });
    }
    return (
      <div
        className={`paneSplitter ${pane}`}
        role="separator"
        aria-label={label + " width"}
        aria-orientation="vertical"
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={value + " pixels"}
        tabIndex={0}
        title="Drag or use arrow keys to resize. Double-click or press Enter to reset."
        onDoubleClick={() => resize()}
        onKeyDown={(event) => {
          switch (event.key) {
            case "ArrowLeft":
              resize(width - direction * 10);
              break;
            case "ArrowRight":
              resize(width + direction * 10);
              break;
            case "Home":
              resize(min);
              break;
            case "End":
              resize(max);
              break;
            case "Enter":
              resize();
              break;
            default:
              return;
          }
          event.preventDefault();
        }}
        onPointerDown={(event) => {
          if (event.button !== 0 || !event.isPrimary) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          setDrag({ pane, start: event.clientX, width });
        }}
        onPointerMove={(event) => {
          if (active && event.currentTarget.hasPointerCapture(event.pointerId))
            setDrag({ ...drag, width: width + direction * (event.clientX - drag.start) });
        }}
        onPointerUp={(event) => {
          if (active && event.currentTarget.hasPointerCapture(event.pointerId) && value !== width)
            resize(value);
        }}
        onLostPointerCapture={() => setDrag(undefined)}
      />
    );
  }

  const style = {
    "--list-width": widths.list + "px",
    "--details-width": widths.details + "px",
  } as CSSProperties;
  return (
    <div className="panels inboxPanels" ref={panels} style={style}>
      {splitter("list")}
      {splitter("details")}
      {children}
    </div>
  );
}

export function InboxLayoutSettings({
  preferences,
  change,
  work,
  table,
  showTable,
}: Props & { work: RefObject<HTMLElement | null> }) {
  const { viewport, available } = usePanelSize(work);
  const layout = paneLayout(preferences, viewport, available, table, showTable);
  const { defaults, current } = preferences;
  const adjusted = (pane: Pane) => layout[pane].width > 0 && layout[pane].width !== layout.defaults[pane];
  function saveCurrentWidths() {
    const next = { defaults: { ...defaults }, current: { ...current } };
    for (const pane of ["list", "details"] as const) {
      if (!layout[pane].width) continue;
      next.defaults[pane] = layout[pane].width;
      delete next.current[pane];
    }
    change(next);
  }

  function field(pane: Pane) {
    const { label, min, max } = paneLimits[pane];
    const value = layout.defaults[pane];
    return (
      <>
        <label htmlFor={pane + "-width"}>{label}</label>
        <div>
          <Input
            key={value}
            id={pane + "-width"}
            label={label + " default width in pixels"}
            type="number"
            min={min}
            max={max}
            defaultValue={value}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            onBlur={(e) => {
              const input = e.currentTarget;
              const next = input.value ? clamp(input.valueAsNumber, min, max) : value;
              input.value = String(next);
              if (next !== value)
                change({
                  defaults: { ...defaults, [pane]: next },
                  current: { ...current, [pane]: undefined },
                });
            }}
          />
          <span>px</span>
        </div>
      </>
    );
  }

  return (
    <section className="inboxLayout">
      <h3>Inbox layout</h3>
      <p>Set default widths for this session. Double-click a divider to reset that pane.</p>
      <div className="paneWidths">
        {field("list")}
        <div>Conversation</div>
        <span>Automatic</span>
        {field("details")}
      </div>
      <div className="tools">
        <Button
          variant="secondary"
          disabled={!adjusted("list") && !adjusted("details")}
          onClick={saveCurrentWidths}
        >
          Use current widths
        </Button>
        <Button
          variant="ghost"
          disabled={!defaults.list && !defaults.details && !current.list && !current.details}
          onClick={() => change({ defaults: {}, current: {} })}
        >
          Restore defaults
        </Button>
      </div>
    </section>
  );
}
