import { valid, validateTemplate } from "../../../src/frontend/inbox/termFieldRules.ts";
import { currentTerms, activeFields } from "./termValues.ts";
import type { Template } from "../../../src/frontend/models/termFields.ts";
import type { Commercial, Revision } from "../../../src/frontend/models/commercialTerms.ts";
import type { ConversationState } from "../../../src/frontend/models/inquiry.ts";
import type { Mapping } from "../../../src/frontend/models/templateConfiguration.ts";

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
    const fields = next.fields;
    const history = [...record.history];
    const p = currentTerms(record);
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
        (term.status === "verified" && term.state === "known" && !valid(target, map?.value ?? term.value)) ||
        (map?.value !== undefined && !valid(target, map.value))
      ) {
        conflicts.push(id + " · " + key);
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
    const revision: Revision = {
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
    const active = activeFields(revision, state.attributes?.type);
    matches[id] = active.filter((f) => changes.includes(f.key)).map((f) => f.key);
    history.push(revision);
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
