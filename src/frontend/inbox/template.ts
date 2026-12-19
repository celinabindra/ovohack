import { valid, validateTemplate, visible, type Template, type Value } from "./fields.ts";
import { proposal, valuesOf, optionsOf, type Commercial, type Revision } from "./terms.ts";
import type { ConversationState } from "./model.ts";

export type Mapping = Record<string, { key: string; value?: Value }>;
export function previewTemplate(
  previous: Template,
  next: Template,
  records: Record<string, ConversationState>,
  mapping: Mapping = {},
  rollback = false,
  actor = "Admin",
  reason = "Preview",
) {
  validateTemplate(next, rollback ? undefined : previous);
  const changes = next.fields
    .filter((f, i) => JSON.stringify(previous.fields[i]) !== JSON.stringify(f))
    .map((f) => f.key)
    .concat(previous.fields.filter((f) => !next.fields.some((g) => g.key === f.key)).map((f) => f.key));
  const affected: string[] = [],
    conflicts: string[] = [],
    matches: Record<string, string[]> = {},
    migrated: Record<string, ConversationState> = {};
  const at = new Date().toISOString();
  for (const [id, state] of Object.entries(records)) {
    const record = state.commercial;
    if (!record || record.template.version === next.version) continue;
    affected.push(id);
    const local = proposal(record).fields.filter(
      (f) => !record.template.fields.some((old) => f.key === old.key),
    );
    const fields = [...next.fields, ...local];
    if (local.some((f) => next.fields.some((g) => g.key === f.key)))
      conflicts.push(id + " · local field collision");
    const history = [...record.history];
    for (const option of optionsOf(record)) {
      const p = proposal(record, option);
      const entries: Revision["entries"] = {};
      for (const [key, term] of Object.entries(p.entries)) {
        const source = p.fields.find((d) => d.key === key);
        const map = mapping[id + "." + key] ?? mapping[key];
        const target = fields.find((f) => f.key === (map?.key ?? key) && !f.retired);
        if (term.status === "retired" || term.status === "rejected") continue;
        if (
          !target ||
          entries[target.key] ||
          (!map && source?.type !== target.type) ||
          (term.status === "verified" &&
            term.state === "known" &&
            !valid(target, map?.value ?? term.value)) ||
          (map?.value !== undefined && !valid(target, map.value))
        ) {
          conflicts.push(id + " · " + option + " · " + key);
          continue;
        }
        entries[target.key] = map
          ? {
              ...term,
              status: "suggested",
              state: "known",
              value: map.value ?? term.value,
              raw: undefined,
              actor,
              at,
              reason,
            }
          : term;
      }
      const migrated: Revision = {
        ...p,
        fields,
        entries,
        previous: p.revision,
        revision: history.length,
        actor,
        at,
        reason,
        version: next.version,
      };
      const values = valuesOf(migrated, false);
      const active = fields.filter((f) => visible(fields, values, f));
      matches[id] = active.filter((f) => changes.includes(f.key)).map((f) => f.key);
      for (const field of fields)
        if (!active.includes(field) && entries[field.key]?.status === "verified")
          entries[field.key] = { ...entries[field.key], status: "suggested" };
      history.push(migrated);
    }
    const updated: Commercial = { ...record, template: next, history };
    migrated[id] = {
      ...state,
      commercial: updated,
      revision: (state.revision ?? 0) + 1,
      termRevision: history.length - 1,
      approval: undefined,
      checkpoint: undefined,
      change: state.draft ? "Terms migrated. Review the draft again." : state.change,
      lifecycle: state.approval?.status === "requested" ? "Open" : state.lifecycle,
      waitingFor: state.approval?.status === "requested" ? undefined : state.waitingFor,
      activity: [
        ...(state.activity ?? []),
        {
          actor,
          at,
          action:
            "Template v" +
            record.template.version +
            " → v" +
            next.version +
            " · " +
            reason +
            (state.approval ? " · Approval invalidated" : ""),
        },
      ],
    };
  }
  return { changes, affected, conflicts, matches, migrated };
}
