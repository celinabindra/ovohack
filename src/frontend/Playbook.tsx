import { useState, type FormEvent } from "react";
import { Button, Select } from "./components/ui";
import { currencies, standardDefaults } from "./models/api.generated";
import { hasPending } from "./services/editQueue";
import { readWorkspace, request } from "./services/apiClient";
import { connectWorkspace, useWorkspaceData } from "./services/workspaceStore";

export function Playbook() {
  const { profiles, layout } = useWorkspaceData();
  const [id, select] = useState(profiles[0]?.id);
  const [status, report] = useState("");
  const [saving, setSaving] = useState(false);
  const profile = profiles.find((entry) => entry.id === id);
  if (!profile) return <p>No creator selected.</p>;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (hasPending()) return report("Wait for inquiry changes to save first.");
    const form = new FormData(event.currentTarget);
    setSaving(true);
    report("");
    try {
      await request("/api/creators/{creator_id}", "put", { creator_id: id }, {
        name: String(form.get("name")).trim(),
        address: String(form.get("address")).trim(),
        minimum: Number(form.get("minimum")),
        minimumCurrency: String(form.get("currency")),
        tone: String(form.get("tone")),
        organicOnly: form.has("organicOnly"),
        approvalRequired: form.has("approvalRequired"),
      });
      const latest = await readWorkspace();
      if (hasPending()) return report("Playbook saved. Reload after your inquiry changes save.");
      connectWorkspace(latest);
      report("Playbook saved.");
    } catch (error) {
      report((error as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="definitionEditor">
      <label>
        Creator
        <Select value={id} disabled={saving} onChange={(e) => { select(e.target.value); report(""); }}>
          {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
      </label>
      <form key={id} onSubmit={save}>
        <fieldset disabled={saving}>
          <label>Name<input name="name" defaultValue={profile.name} required /></label>
          <label>Email<input type="email" name="address" defaultValue={profile.address} /></label>
          <label>Minimum fee<input type="number" min="0" step="any" required name="minimum" defaultValue={profile.minimum} /></label>
          <label>
            Currency
            <Select name="currency" defaultValue={profile.minimumCurrency ?? layout.defaults?.currency ?? standardDefaults.currency}>
              {currencies.map((code) => <option key={code}>{code}</option>)}
            </Select>
          </label>
          <label>Reply tone<input name="tone" defaultValue={profile.tone} /></label>
          <label><input type="checkbox" name="organicOnly" defaultChecked={profile.organicOnly} /> Organic usage only</label>
          <label><input type="checkbox" name="approvalRequired" defaultChecked={profile.approvalRequired} /> Require creator approval</label>
          <Button type="submit">Save Playbook</Button>
        </fieldset>
      </form>
      <p role="status">{status}</p>
    </section>
  );
}
