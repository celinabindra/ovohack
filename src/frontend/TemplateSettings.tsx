import { useEffect, useState } from "react";
import { Select } from "./components/ui";
import { FieldSettings, newField } from "./FieldSettings";
import InquiryLayoutSettings from "./InquiryLayoutSettings";
import { offerField, validateFields } from "./inbox/termFieldRules";
import { types } from "./models/api.generated";
import { setInquiryLayout } from "./services/workspaceStore";
import { request } from "./services/apiClient";
import { hasPending } from "./services/editQueue";
import type { TermDefaults, Field, Kind } from "./models/termFields";
import type { Inquiry } from "./models/inquiry";
import type { TemplateConfiguration, TemplatePreview } from "./models/templateConfiguration";

const pretty = (value: unknown) => JSON.stringify(value, null, 2);

function draftFields(text: string): Field[] {
  try {
    const fields = JSON.parse(text);
    validateFields(fields);
    return fields;
  } catch {
    // The advanced editor can contain partially typed JSON.
    return [];
  }
}

function choices(field?: Field) {
  return field?.type === "boolean"
    ? [
        { id: "yes", label: "Yes" },
        { id: "no", label: "No" },
      ]
    : (field?.options?.filter((option) => !option.retired) ?? []);
}

function InquiryTypes({ types, selected }: { types: string[]; selected?: string[] }) {
  return (
    <fieldset className="termScope">
      <legend>Available for · leave unchecked for all inquiry types</legend>
      {types.map((type) => (
        <label key={type}>
          <input type="checkbox" name="inquiryTypes" value={type} defaultChecked={selected?.includes(type)} />{" "}
          {type}
        </label>
      ))}
    </fieldset>
  );
}

function TermDefinition({
  field,
  inquiryTypes,
  defaults,
  update,
}: {
  field: Field;
  inquiryTypes: string[];
  defaults: TermDefaults;
  update: (field: Field) => void;
}) {
  const [draft, setDraft] = useState(field);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const next = { ...draft, label: String(form.get("label")).trim(), required: form.has("required") };
        const selected = form.getAll("inquiryTypes").map(String);
        if (selected.length) next.inquiryTypes = selected;
        else delete next.inquiryTypes;
        if (form.has("retired")) next.retired = true;
        else delete next.retired;
        update(next);
      }}
    >
      <label>
        Term name
        <input required name="label" defaultValue={field.label} maxLength={100} />
      </label>
      <label>
        <input type="checkbox" name="required" defaultChecked={field.required} /> Required for assessment
      </label>
      <label>
        <input type="checkbox" name="retired" defaultChecked={field.retired} /> Retire term
      </label>
      <InquiryTypes types={inquiryTypes} selected={field.inquiryTypes} />
      <FieldSettings field={draft} defaults={defaults} change={setDraft} />
      <button>Update draft</button>
    </form>
  );
}

export default function TemplateSettings({
  records,
}: {
  records: (Pick<Inquiry, "id" | "number"> & { subject?: string })[];
}) {
  const [section, setSection] = useState<"layout" | "fields">("layout");
  const [config, setConfig] = useState<TemplateConfiguration>();
  const [preview, setPreview] = useState<TemplatePreview>();
  const [text, edit] = useState("");
  const [ids, select] = useState<string[]>([]);
  const [mapping, map] = useState("{}");
  const [mode, choose] = useState<"publish" | "migrate">("publish");
  const [added, setAdded] = useState(() => newField("short_text"));
  const kind = added.type;
  const [parent, setParent] = useState("");
  const fields = draftFields(text);
  const dependency = fields.find((field) => field.key === parent);
  const [message, show] = useState("");
  const [busy, lock] = useState(false);
  const [stale, conflict] = useState(false);
  const [base, version] = useState(0);
  function load(data: TemplateConfiguration) {
    setConfig(data);
    setParent("");
    const d = data.draft;
    version(d?.expectedVersion ?? data.current.version);
    edit(pretty(d?.fields ?? data.current.fields));
    select(d?.migrate ?? []);
    map(pretty(d?.mapping ?? {}));
    choose(d?.migrate?.length ? "migrate" : "publish");
    conflict(!!d && d.expectedVersion !== data.current.version);
    setPreview(undefined);
  }
  useEffect(() => {
    let active = true;
    const poll = async () => {
      try {
        const data = await request("/api/templates", "get");
        if (!active) return;
        if (!base) load(data);
        else if (base !== data.current.version) {
          setConfig(data);
          conflict(true);
          setPreview(undefined);
        }
      } catch (e) {
        if (active) show((e as Error).message);
      }
    };
    if (!base) void poll();
    const timer = setInterval(poll, 15000);
    window.addEventListener("online", poll);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("online", poll);
    };
  }, [base]);
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    lock(true);
    show("");
    try {
      if (hasPending()) throw Error("Finish saving other edits first.");
      await fn();
    } catch (e) {
      show((e as Error).message);
    } finally {
      lock(false);
    }
  }
  function inspect(rollback?: number) {
    void run(async () => {
      setPreview(undefined);
      const change = rollback
        ? { rollback }
        : mode === "publish"
          ? { fields: JSON.parse(text) }
          : { migrate: ids, mapping: JSON.parse(mapping) };
      const result = await request("/api/templates/draft", "put", { expectedVersion: base, ...change });
      if (rollback) {
        choose("publish");
        edit(pretty(result.template.fields));
      }
      setPreview(result);
    });
  }
  if (!config)
    return (
      <p role="status">
        {message || "Loading term definitions…"}{" "}
        {message && (
          <button onClick={() => void run(async () => load(await request("/api/templates", "get")))}>
            Retry
          </button>
        )}
      </p>
    );
  return (
    <section className="definitionEditor">
      <div className="tools">
        <button
          aria-pressed={section === "layout"}
          onClick={() => {
            setSection("layout");
            show("");
          }}
        >
          General
        </button>
        <button
          aria-pressed={section === "fields"}
          onClick={() => {
            setSection("fields");
            show("");
          }}
        >
          Commercial terms
        </button>
      </div>
      <p role="status">{message}</p>
      <div hidden={section !== "layout"}>
        <InquiryLayoutSettings
          busy={busy}
          layout={config.layout}
          fields={config.current.fields}
          save={(next, success) =>
            void run(async () => {
              const layout = await request("/api/templates/layout", "put", next);
              setInquiryLayout(layout);
              setConfig({ ...config, layout });
              success();
              show(next.types.length > config.layout.types.length ? "Inquiry type added." : "Layout saved.");
            })
          }
        />
      </div>
      {section === "fields" && (
        <>
          <h3>Commercial terms · v{config.current.version}</h3>
          <p>New inquiries use the published terms. Existing inquiries keep their version until migrated.</p>
          {stale && (
            <p role="alert">
              Version {base} has changed. Compare your draft with the published fields below.{" "}
              <button
                onClick={() => {
                  version(config.current.version);
                  conflict(false);
                }}
              >
                Keep edits and compare against v{config.current.version}
              </button>
            </p>
          )}
          <div className="tools">
            {(["publish", "migrate"] as const).map((k) => (
              <button
                key={k}
                aria-pressed={mode === k}
                onClick={() => {
                  choose(k);
                  setPreview(undefined);
                }}
              >
                {k === "publish" ? "Edit definitions" : "Migrate inquiries"}
              </button>
            ))}
          </div>
          <fieldset disabled={busy} onChange={() => setPreview(undefined)}>
            {mode === "publish" ? (
              <>
                <h4>Draft terms</h4>
                {fields.some((f) => f.type === "money" && !f.retired) && (
                  <label>
                    Inbox offer
                    <Select
                      value={offerField(fields)?.key ?? ""}
                      onChange={(e) => {
                        edit(pretty(fields.map((f) =>
                          f.type === "money" ? { ...f, isOffer: f.key === e.target.value, isOfferUpper: f.key === e.target.value ? undefined : f.isOfferUpper } : f,
                        )));
                        setPreview(undefined);
                      }}
                    >
                      <option value="">None</option>
                      {fields.filter((f) => f.type === "money" && !f.retired).map((f) =>
                        <option key={f.key} value={f.key}>{f.label}</option>,
                      )}
                    </Select>
                    <small>Used for inbox amounts, sorting and Playbook comparisons.</small>
                  </label>
                )}
                {fields.length ? (
                  fields.map((field, i) => (
                    <details key={field.key}>
                      <summary>
                        {field.label} · {field.type.replace("_", " ")}
                        {field.required && " · Required"}
                        {field.retired && " · Retired"}
                      </summary>
                      <TermDefinition
                        key={JSON.stringify(field)}
                        field={field}
                        inquiryTypes={config.layout.types}
                        defaults={config.layout.defaults}
                        update={(updated) => {
                          const next = fields.map((item, index) => (index === i ? updated : item));
                          try {
                            validateFields(next);
                            edit(pretty(next));
                            setPreview(undefined);
                            show("Term updated in draft. Preview before publishing.");
                          } catch (error) {
                            show((error as Error).message);
                          }
                        }}
                      />
                      <small>
                        Key · {field.key}
                        {field.options &&
                          " · " +
                            choices(field)
                              .map((item) => item.label)
                              .join(", ")}
                      </small>
                    </details>
                  ))
                ) : (
                  <p role="alert">Check the advanced definitions or discard the draft.</p>
                )}
                <h4>Add a term</h4>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = new FormData(e.currentTarget);
                    const key = String(form.get("key")).trim(),
                      label = String(form.get("label")).trim();
                    const field: Field = { ...added, key, label, required: form.has("required") };
                    const selected = form.getAll("inquiryTypes").map(String);
                    if (selected.length) field.inquiryTypes = selected;
                    if (dependency) {
                      const any = form.getAll("values").map(String);
                      if (!any.length) return show("Select at least one value for " + dependency.label + ".");
                      field.when = {
                        all: [{ key: dependency.key, any, includeUnset: form.has("includeUnset") }],
                      };
                    }
                    try {
                      const next = [...fields, field];
                      validateFields(next);
                      edit(pretty(next));
                      setParent("");
                      e.currentTarget.reset();
                      setAdded(newField("short_text"));
                      show("Added to draft. Preview before publishing.");
                      setPreview(undefined);
                    } catch (error) {
                      show((error as Error).message);
                    }
                  }}
                >
                  <label>
                    Stable key
                    <input name="key" required pattern="[a-z][a-z0-9_]{0,63}" placeholder="raw_footage" />
                  </label>
                  <label>
                    Term name
                    <input required name="label" placeholder="Raw footage rights" />
                  </label>
                  <label>
                    Data type
                    <Select value={kind} onChange={(e) => setAdded(newField(e.target.value as Kind))}>
                      {types.map((k) => (
                        <option key={k} value={k}>
                          {k.replace("_", " ")}
                        </option>
                      ))}
                    </Select>
                  </label>
                  <FieldSettings field={added} defaults={config.layout.defaults} change={setAdded} />
                  <label>
                    Show when
                    <Select value={parent} onChange={(e) => setParent(e.target.value)}>
                      <option value="">Always visible</option>
                      {fields
                        .filter((field) => !field.retired && choices(field).length)
                        .map((field) => (
                          <option key={field.key} value={field.key}>
                            {field.label}
                          </option>
                        ))}
                    </Select>
                  </label>
                  {dependency && (
                    <fieldset key={parent}>
                      <legend>Matches any</legend>
                      <label>
                        <input type="checkbox" name="includeUnset" /> Also show when {dependency.label} is
                        empty
                      </label>
                      {choices(dependency).map(({ id, label }) => (
                        <label key={id}>
                          <input type="checkbox" name="values" value={id} /> {label}
                        </label>
                      ))}
                    </fieldset>
                  )}
                  <InquiryTypes types={config.layout.types} />
                  <label>
                    <input type="checkbox" name="required" /> Required for assessment
                  </label>
                  <button className="plain" disabled={!fields.length}>
                    Add to draft
                  </button>
                </form>
                <details>
                  <summary>Advanced term definitions</summary>
                  <label>
                    Draft fields · JSON
                    <textarea
                      spellCheck={false}
                      rows={12}
                      value={text}
                      onChange={(e) => edit(e.target.value)}
                    />
                  </label>
                  <small>
                    Reorder fields here or edit their labels, constraints and conditions. Preserve keys and
                    set retired to true to retire a field or option.
                  </small>
                </details>
              </>
            ) : (
              <>
                <label>
                  Inquiries
                  <select
                    multiple
                    value={ids}
                    size={6}
                    onChange={(e) => select(Array.from(e.target.selectedOptions, (o) => o.value))}
                  >
                    {records.map((r) => (
                      <option value={r.id} key={r.id}>
                        #{r.number}
                        {r.subject && " · " + r.subject}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Optional mappings by field key · JSON
                  <textarea rows={4} value={mapping} onChange={(e) => map(e.target.value)} />
                </label>
                <small>
                  {'Example {"old_field":{"key":"replacement"}}. Mapped values need fresh review.'}
                </small>
              </>
            )}
            <details>
              <summary>Published terms</summary>
              <pre>{pretty(config.current.fields)}</pre>
            </details>
            <button
              disabled={stale || (mode === "migrate" ? !ids.length : !fields.length)}
              onClick={() => inspect()}
            >
              Save and preview
            </button>
            <button
              onClick={() =>
                void run(async () => {
                    await request("/api/templates/draft", "delete");
                    load(await request("/api/templates", "get"));
                  show("Draft discarded.");
                })
              }
            >
              Discard draft
            </button>
          </fieldset>
          {preview && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const reason = String(new FormData(e.currentTarget).get("reason")).trim();
                void run(async () => {
                  if (!reason) throw Error("Enter a reason for the change.");
                  await request("/api/templates/publish", "post", { preview: preview.preview, reason });
                  if (mode === "migrate") {
                    location.reload();
                    return;
                  }
                  load(await request("/api/templates", "get"));
                  show("Published v" + preview.template.version + ". Existing versions were preserved.");
                });
              }}
            >
              <h4>
                {preview.affected.length} inquiries reviewed ·{" "}
                {preview.changes.join(", ") || "Version change"}
              </h4>
              <details>
                <summary>Compare definitions</summary>
                {preview.changes.map((k) => (
                  <div className="definitionDiff" key={k}>
                    <pre>{pretty(config.current.fields.find((f) => f.key === k)) ?? "New"}</pre>
                    <pre>{pretty(preview.template.fields.find((f) => f.key === k)) ?? "Retired"}</pre>
                  </div>
                ))}
              </details>
              <details>
                <summary>Matches by inquiry</summary>
                {preview.affected.map((id) => (
                  <p key={id}>
                    {records.find((r) => r.id === id)?.subject ?? id} ·{" "}
                    {preview.matches[id]?.join(", ") || "No matching changes"}
                  </p>
                ))}
              </details>
              {!!preview.conflicts.length && (
                <p role="alert">Migration conflicts · {preview.conflicts.join(", ")}</p>
              )}
              <label>
                Reason
                <input name="reason" required maxLength={500} />
              </label>
              <button disabled={busy || stale || (mode === "migrate" && !!preview.conflicts.length)}>
                {mode === "publish"
                  ? "Publish v" + preview.template.version
                    : "Apply migration and reload"}
              </button>
            </form>
          )}
          <h4>Configuration history</h4>
          {config.history.map((h) => (
            <p key={h.version}>
              v{h.version} · {h.actor} · {h.at} · {h.reason} · {h.changes?.join(", ")}{" "}
              {h.version !== config.current.version && (
                <button disabled={busy || stale} onClick={() => inspect(h.version)}>
                  Preview rollback to v{h.version}
                </button>
              )}
            </p>
          ))}
          {config.migrations.map((h) => (
            <p key={h.at}>
              Migration to v{h.version} · {h.actor} · {h.at} · {h.reason} · {h.affected?.length} inquiries
            </p>
          ))}
        </>
      )}
    </section>
  );
}
