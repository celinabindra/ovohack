import { useState, type ReactNode } from "react";
import { BriefcaseBusiness, CircleCheck, TriangleAlert } from "lucide-react";
import { Button, Select } from "../components/ui";
import { useWorkspaceData } from "../services/workspace";
import {
  deliveryPending,
  inquiryStatus,
  money,
  stages,
  type DealStage,
  type Edit,
  type Inquiry,
} from "./model";

import { CommercialTerms, canRecord } from "./CommercialTerms";
import { agreement } from "./terms";
type Creator = { id: string; name: string };
export type Assignment = {
  people: Creator[];
  assign: (person: Creator) => void;
};

type Props = {
  m: Inquiry;
  closeInquiry: () => void;
  evidence: (value: string) => ReactNode;
  assignment?: Assignment;
  save: (edit: Edit, message?: string) => boolean | void;
};

function CreatorField({ m, assignment }: { m: Inquiry; assignment: Assignment }) {
  const [choice, setChoice] = useState("");
  const selected = assignment.people.find((p) => p.id === choice);
  return (
    <>
      <Select
        label="Creator for this inquiry"
        value={m.creatorId ?? choice}
        onChange={(event) => {
          const id = event.target.value;
          if (!m.creatorId) {
            setChoice(id);
            return;
          }
          const person = assignment.people.find((p) => p.id === id);
          if (
            person &&
            window.confirm(
              `Move this conversation from ${m.creator} to ${person.name}? ${person.name} will see the full thread. This clears the previous creator’s draft, approval and deal stage.`,
            )
          ) {
            assignment.assign(person);
          }
        }}
      >
        {!m.creatorId && <option value="">Unassigned</option>}
        {assignment.people.map((person) => (
          <option key={person.id} value={person.id}>
            {person.name}
          </option>
        ))}
      </Select>
      {!m.creatorId && (
        <Button size="sm" disabled={!selected} onClick={() => selected && assignment.assign(selected)}>
          Assign creator
        </Button>
      )}
    </>
  );
}

function Contact({ m, save, editable }: Pick<Props, "m" | "save"> & { editable: boolean }) {
  const [editing, edit] = useState(false);
  return (
    <section>
      <div className="detailHeading">
        <h4>Contact</h4>
        {editable && !editing && (
          <button className="plain" onClick={() => edit(true)}>
            Edit contact
          </button>
        )}
      </div>
      {editing && editable ? (
        <form
          className="contactForm"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const brand = String(form.get("brand")).trim();
            const contact = String(form.get("contact")).trim();
            if (
              (brand === m.brand && contact === m.contact) ||
              save({ attributes: { brand, contact } }, "Contact updated") !== false
            )
              edit(false);
          }}
        >
          <label>
            Brand
            <input name="brand" defaultValue={m.brand} required maxLength={120} pattern=".*\S.*" />
          </label>
          <label>
            Contact name
            <input name="contact" defaultValue={m.contact} required maxLength={120} pattern=".*\S.*" />
          </label>
          <small>These names apply to this inquiry. The email and reply address stay unchanged.</small>
          <div className="tools">
            <Button size="sm" type="submit">
              Save contact
            </Button>
            <button type="button" className="plain" onClick={() => edit(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <dl>
          <div>
            <dt>Brand</dt>
            <dd>{m.brand}</dd>
          </div>
          <div>
            <dt>Contact</dt>
            <dd>{m.contact}</dd>
          </div>
          <div>
            <dt>Email</dt>
            <dd>{m.address}</dd>
          </div>
        </dl>
      )}
    </section>
  );
}

export function DealDetails({ m, evidence, assignment, save, closeInquiry }: Props) {
  const { layout } = useWorkspaceData();
  const status = inquiryStatus(m);
  const active =
    m.canHandle && !["Junk", "Closed"].includes(m.status) && !m.flagged && !deliveryPending(m.edit);
  const canWait =
    status === "Open" && !!m.creatorId && !m.edit.draft && !m.edit.change && !m.edit.reviewerLost;
  const canClose = !m.edit.draft || m.canCompose;
  const canReopen = m.canHandle && m.status === "Closed" && !m.edit.duplicateOf;
  const canOpen = status === "New" || m.edit.waitingFor === "brand";
  const [review, setReview] = useState(false);
  const agreed = agreement(m.commercial);
  const writable = canRecord(m);
  const junk = m.status === "Junk";
  function changeStage(stage: DealStage) {
    if (!agreed && ["Confirmed", "Delivered", "Paid"].includes(stage)) {
      setReview(true);
      return;
    }
    const correction =
      m.edit.stage &&
      stages.indexOf(stage) < stages.indexOf(m.edit.stage) &&
      !(stage === "Delivered" && m.edit.paid && !m.edit.delivered);
    const reason = correction ? prompt("Explain this stage correction")?.trim() : undefined;
    if (correction && !reason) return;
    if (
      ["Delivered", "Paid"].includes(stage) &&
      !confirm("Confirm " + stage.toLowerCase() + " independently of other commitments?")
    )
      return;
    save({ stage, confirmed: true, reason }, "Stage changed to " + stage);
  }
  return (
    <>
      <h3>
        <BriefcaseBusiness /> Inquiry details
      </h3>
      <section>
        <dl>
          <div>
            <dt>Status</dt>
            <dd>
              {canReopen || (active && (canOpen || canWait || canClose)) ? (
                <Select
                  label="Inquiry status"
                  value="current"
                  onChange={(e) => {
                    const command = e.target.value;
                    if (command === "close") return closeInquiry();
                    if (command === "wait") return save({ action: "wait" }, "Waiting on brand");
                    if (command === "reopen") return save({ action: "reopen" }, "Inquiry reopened");
                    save({ action: status === "New" ? "start" : "open" }, "Inquiry opened");
                  }}
                >
                  <option value="current" disabled>
                    {status}
                  </option>
                  {canReopen ? (
                    <option value="reopen">Reopen</option>
                  ) : (
                    <>
                      {canOpen && <option value="open">Open</option>}
                      {canWait && <option value="wait">Waiting on brand</option>}
                      {canClose && <option value="close">Close inquiry…</option>}
                    </>
                  )}
                </Select>
              ) : (
                status
              )}
            </dd>
          </div>
          <div>
            <dt>Assigned to</dt>
            <dd>{m.handler}</dd>
          </div>
          <div>
            <dt>Creator</dt>
            <dd>
              {assignment && active && !agreed ? (
                <CreatorField m={m} assignment={assignment} />
              ) : (
                m.creator || "Unassigned"
              )}
            </dd>
          </div>
          <div>
            <dt>Type</dt>
            <dd>
              {active ? (
                <Select
                  label="Inquiry type"
                  value={m.kind ?? ""}
                  onChange={(e) => save({ attributes: { type: e.target.value } }, "Inquiry type updated")}
                >
                  {!layout.types.includes(m.kind) && (
                    <option value={m.kind ?? ""} disabled>
                      {m.kind || "Unclassified"}
                    </option>
                  )}
                  {layout.types.map((type) => (
                    <option key={type}>{type}</option>
                  ))}
                </Select>
              ) : (
                m.kind || "Unclassified"
              )}
            </dd>
          </div>
        </dl>
      </section>
      <Contact m={m} save={save} editable={active} />
      {m.flagged && m.risk ? (
        <section>
          <h4>Risk evidence</h4>
          <p>Check the sender’s request ({evidence(m.risk)}).</p>
        </section>
      ) : (
        !junk && (
          <>
            <CommercialTerms m={m} save={save} review={review} endReview={() => setReview(false)} />
            {(writable || m.edit.stage) && (
              <section>
                <h4>Deal</h4>
                <dl>
                  <div>
                    <dt>Deal stage</dt>
                    <dd>
                      {writable ? (
                        <Select
                          label="Deal stage"
                          value={m.edit.stage ?? ""}
                          onChange={(e) => changeStage(e.target.value as DealStage)}
                        >
                          <option disabled value="">
                            No deal yet
                          </option>
                          {stages.map((stage) => (
                            <option key={stage}>{stage}</option>
                          ))}
                        </Select>
                      ) : (
                        m.edit.stage
                      )}
                    </dd>
                  </div>
                  {(m.edit.paid || m.edit.delivered) && (
                    <div>
                      <dt>Fulfillment</dt>
                      <dd>
                        {m.edit.delivered ? "Delivered" : "Delivery pending"} ·{" "}
                        {m.edit.paid ? "Paid" : "Payment pending"}
                      </dd>
                    </div>
                  )}
                </dl>
              </section>
            )}
            {m.creatorId && (m.comparable || m.recommendation) && (
              <section className="advice">
                <h4>Playbook assessment</h4>
                {m.comparable && m.minimum !== undefined && (
                  <p className={m.low ? "belowMinimum" : "meetsMinimum"}>
                    {m.low ? <TriangleAlert /> : <CircleCheck />}
                    {m.low ? "Below" : "Meets"} {money(m.minimum)} minimum
                  </p>
                )}
                {m.recommendation && <p>{m.recommendation}</p>}
              </section>
            )}
          </>
        )
      )}
    </>
  );
}
