import { useState, type FormEvent } from "react";
import { Button, Select } from "./components/ui";
import { currencies } from "./models/api.generated";
import { hasPending } from "./services/editQueue";
import { readWorkspace, request } from "./services/apiClient";
import { connectWorkspace, useWorkspaceData } from "./services/workspaceStore";

export function Playbook() {
  const { profiles, layout, account, remote } = useWorkspaceData();
  const agency = remote.admin && !account.personal;
  const [adding, add] = useState(agency && !profiles.length);
  const [id, select] = useState(profiles[0]?.id ?? "");
  const [status, report] = useState("");
  const [link, showLink] = useState("");
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "manual">("idle");
  const [saving, setSaving] = useState(false);
  const profile = profiles.find((entry) => entry.id === id);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("manual");
    }
  }

  async function manage(action: "add" | "invite" | "cancel" | "unlink" | "remove", fields?: FormData) {
    if (hasPending()) return report("Wait for inquiry changes to save first.");
    if (action === "remove" && !confirm("Remove this creator? Access will end. Active inquiries will become unassigned and their drafts and approvals will be cleared. History will be kept.")) return;
    if (action === "unlink" && !confirm("End shared access? The agency keeps its inquiries and creator profile.")) return;
    if (action === "invite" && profile?.access === "Invited" && !confirm("Replace this invitation? The previous link will stop working.")) return;
    report("");
    setCopyStatus("idle");
    setSaving(true);
    try {
      let selected = id;
      let invitation = "";
      const params = { cid: id };
      if (action === "add" && fields) {
        const created = await request("/api/creators", "post", {
          name: String(fields.get("name")).trim(), email: String(fields.get("email")).trim(), invite: fields.has("invite"),
        });
        selected = created.id;
        invitation = created.invitationUrl ?? "";
        report("Creator added.");
      } else if (action === "unlink") {
        report((await request("/api/creators/{cid}/link", "delete", params)).message);
        if (remote.solo) {
          sessionStorage.removeItem("workspace");
          location.reload();
          return;
        }
      } else if (action === "remove") report((await request("/api/creators/{cid}", "delete", params)).message);
      else if (action === "cancel") report((await request("/api/creators/{cid}/invite", "delete", params)).message);
      else invitation = (await request("/api/creators/{cid}/invite", "post", params)).invitationUrl;
      showLink(invitation);
      const latest = await readWorkspace();
      connectWorkspace(latest);
      select(latest.profiles.find((p) => p.id === selected)?.id ?? latest.profiles[0]?.id ?? "");
      add(!latest.profiles.length);
    } catch (error) {
      report((error as Error).message);
    } finally {
      setSaving(false);
    }
  }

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
        approvalRequired: profile?.approvalRequired && !remote.solo ? true : form.has("approvalRequired"),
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
    <section className="accountPanel">
      {agency && !adding && <Button disabled={saving} onClick={() => { add(true); showLink(""); report(""); }}>Add creator</Button>}
      {adding ? (
        <form onSubmit={(e) => { e.preventDefault(); void manage("add", new FormData(e.currentTarget)); }}>
          <h3>Add creator</h3>
          <label>Name<input name="name" required maxLength={100} /></label>
          <label>Email<input type="email" name="email" required /></label>
          <label><input type="checkbox" name="invite" /> Create an invitation link</label>
          <p>You can share a link now or later. Creators sign in with this email to review assigned inquiries.</p>
          <div className="tools">
            <Button type="submit" disabled={saving}>Add creator</Button>
            {!!profiles.length && <Button type="button" variant="secondary" disabled={saving} onClick={() => add(false)}>Cancel</Button>}
          </div>
        </form>
      ) : profile && <>
      {agency && <label>
        Creator
        <Select value={id} disabled={saving} onChange={(e) => { select(e.target.value); showLink(""); report(""); }}>
          {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
      </label>}
      {agency && <div className="tools">
        <span>{profile.access}</span>
        {profile.access !== "Linked" && <Button variant="secondary" disabled={saving} onClick={() => manage("invite")}>
          {profile.access === "Invited" ? "Replace link" : "Create invitation link"}
        </Button>}
        {profile.access === "Invited" && <button className="plain" disabled={saving} onClick={() => manage("cancel")}>Cancel invitation</button>}
      </div>}
      {agency && profile.access === "Invited" && link && <section className="invitationLink">
        <div>
          <input aria-label="Invitation link" readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
          <Button size="sm" variant="secondary" disabled={saving} onClick={copyLink}>
            {copyStatus === "copied" ? "Copied" : "Copy link"}
          </Button>
        </div>
        <p>Only {profile.address} can use this link. It expires in 7 days.</p>
        {copyStatus === "manual" && <p role="status">Select the link and copy it manually.</p>}
      </section>}
      <form key={id} onSubmit={save}>
        <fieldset disabled={saving}>
          <label>Name<input name="name" defaultValue={profile.name} required /></label>
          <label>Email<input type="email" name="address" required readOnly={!agency || profile.access !== "Managed" || profile.approvalRequired} defaultValue={profile.address} /></label>
          <label>Minimum fee<input type="number" min="0" step="any" required name="minimum" defaultValue={profile.minimum} /></label>
          <label>
            Currency
            <Select name="currency" defaultValue={profile.minimumCurrency ?? layout.defaults.currency}>
              {currencies.map((code) => <option key={code}>{code}</option>)}
            </Select>
          </label>
          <label>Reply tone<input name="tone" defaultValue={profile.tone} /></label>
          <label><input type="checkbox" name="organicOnly" defaultChecked={profile.organicOnly} /> Organic usage only</label>
          {profile.approvalRequired && profile.access !== "Linked" && <p>Relink the creator to resume required approvals.</p>}
          {profile.access === "Linked" && <label><input type="checkbox" name="approvalRequired"
            disabled={profile.approvalRequired && !remote.solo} defaultChecked={profile.approvalRequired} /> Require creator approval</label>}
          <Button type="submit">Save Playbook</Button>
        </fieldset>
      </form>
      <div className="tools">
        {profile.access === "Linked" && <Button disabled={saving} variant="secondary" onClick={() => manage("unlink")}>
          {remote.solo ? "Leave agency" : "Unlink creator"}
        </Button>}
        {agency && <Button disabled={saving} variant="danger" onClick={() => manage("remove")}>Remove creator</Button>}
      </div>
      </>}
      <p role="status">{status}</p>
    </section>
  );
}
