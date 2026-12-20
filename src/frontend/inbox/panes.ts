export type Pane = "list" | "details";
type Widths = Partial<Record<Pane, number>>;
export type PanePreferences = { defaults: Widths; current: Widths };

export const paneLimits = {
  list: { label: "Inquiry list", min: 280, max: 560 },
  details: { label: "Inquiry details", min: 320, max: 560 },
};

export function clamp(width: number, min: number, max: number) {
  return Math.max(min, Math.min(Math.round(width), max));
}

export function paneLayout(
  preferences: PanePreferences,
  viewport: number,
  available: number,
  table = false,
  showTable = false,
) {
  const defaults = {
    list: preferences.defaults.list ?? clamp(viewport * 0.22, 340, 400),
    details: preferences.defaults.details ?? clamp(viewport * 0.21, 320, 380),
  };
  const showList = viewport > 760 && !table;
  const showDetails = viewport >= 1300 && !showTable;
  // Leave room for the conversation. Fit to this screen without overwriting preferences.
  const space = available - 400;
  const { list, details } = paneLimits;
  // Resetting details should respect a manually resized list.
  const reservedList = preferences.current.details ? list.min : (preferences.current.list ?? list.min);
  const detailsWidth = showDetails
    ? clamp(
        preferences.current.details ?? defaults.details,
        details.min,
        Math.min(details.max, space - (showList ? reservedList : 0)),
      )
    : 0;
  const listMax = Math.min(list.max, space - detailsWidth);
  const listWidth = showList ? clamp(preferences.current.list ?? defaults.list, list.min, listMax) : 0;
  return {
    defaults,
    list: { width: listWidth, max: listMax },
    details: { width: detailsWidth, max: Math.min(details.max, space - listWidth) },
  };
}
