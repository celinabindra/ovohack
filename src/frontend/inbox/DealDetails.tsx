import { Sharing } from "../WorkspaceAccess";
import { type ReactNode } from "react";
import { BriefcaseBusiness, CircleCheck, TriangleAlert } from "lucide-react";
import { Input, Select } from "../components/ui";
import { CommercialTerms, canRecord } from "./CommercialTerms";
import { SuggestControl } from "./SuggestControl";
import { useWorkspaceData } from "../services/workspaceStore";
import { deliveryPending, inquiryStatus } from "./inquiryWorkflow";
import { money } from "./termValues";
import { stages } from "../models/api.generated";
import type { DealStage, Edit, Inquiry } from "../models/inquiry";
import type { Assignment } from "../models/creator";

type Props = {
  m: Inquiry;
  closeInquiry: () => void;
  evidence: (value: string) => ReactNode;
  assignment?: Assignment;
  save: (edit: Edit, message?: string) => boolean | void;
};

function CreatorField({ m, assignment }: { m: Inquiry; assignment: Assignment }) {
  return (
    <Select
      label="Creator for this inquiry"
      value={m.creatorId ?? ""}
      onChange={(event) => {
        const person = assignment.people.find((p) => p.id === event.target.value);
        if (!person || person.id === m.creatorId) return;
        if (
          m.creatorId &&
          !window.confirm(
            `Move this conversation from ${m.creator} to ${person.name}? ${person.name} will see the full thread. This clears the previous creator’s draft, approval and deal stage.`,
          )
        )
          return;
        assignment.assign(person);
      }}
    >
      {!m.creatorId && <option value="">Unassigned</option>}
      {assignment.people.map((person) => (
        <option key={person.id} value={person.id}>
          {person.name}
        </option>
      ))}
    </Select>
  );
}

export function DealDetails({ m, evidence, assignment, save, closeInquiry }: Props) {
  const { layout } = useWorkspaceData();
  const status = inquiryStatus(m);
  const canManageStatus = m.canHandle && !["Spam", "Closed"].includes(m.status) && !deliveryPending(m.edit);
  const active = canManageStatus && !m.flagged;
  const canWait =
    active && status === "Open" && !!m.creatorId && !m.edit.draft && !m.edit.change && !m.edit.reviewerLost;
  const canClose =
    canManageStatus && (!m.edit.draft || m.canCompose || (m.flagged && m.edit.draftAuthor === m.handler));
  const canReopen = m.canHandle && m.status === "Closed" && !m.edit.duplicateOf;
  const canOpen = active && (status === "New" || m.edit.waitingFor === "brand");
  const writable = canRecord(m);
  const spam = m.status === "Spam";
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
              {canReopen || canOpen || canWait || canClose ? (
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
          {m.status === "Closed" && m.edit.closedReason && (
            <div>
              <dt>Reason</dt>
              <dd>{m.edit.closedReason}</dd>
            </div>
          )}
          <div>
            <dt>Assigned to</dt>
            <dd>
              <Input className="assignedTo" label="Assigned to" value={m.handler} readOnly />
            </dd>
          </div>
          <div>
            <dt>Creator</dt>
            <dd>
              {assignment && active ? (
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
                <div className="suggestType">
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
                  <SuggestControl
                    m={m}
                    accept={(type) => {
                      if (typeof type === "string") save({ attributes: { type } }, "Inquiry type updated");
                    }}
                  />
                </div>
              ) : (
                m.kind || "Unclassified"
              )}
            </dd>
          </div>
          {!spam && (
            <div>
              <dt>Deal stage</dt>
              <dd>
                {writable ? (
                  <Select
                    label="Deal stage"
                    value={m.edit.stage ?? "No deal yet"}
                    onChange={(e) => save({ stage: e.target.value as DealStage | "No deal yet" })}
                  >
                    <option>No deal yet</option>
                    {stages.map((stage) => (
                      <option key={stage}>{stage}</option>
                    ))}
                  </Select>
                ) : (
                  (m.edit.stage ?? "No deal yet")
                )}
              </dd>
            </div>
          )}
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
      {m.flagged && m.risk ? (
        <section>
          <h4>Risk evidence</h4>
          <p>Check the sender’s request ({evidence(m.risk)}).</p>
        </section>
      ) : (
        !spam && (
          <>
            <CommercialTerms key={m.id + m.kind} m={m} save={save} />
            {(m.comparable || m.rightsConflict) && (
              <section className="advice">
                <h4>Playbook assessment</h4>
                {m.comparable && m.minimum !== undefined && (
                  <p className={m.low ? "belowMinimum" : "meetsMinimum"}>
                    {m.low ? <TriangleAlert /> : <CircleCheck />}
                    {m.low ? "Below" : "Meets"} {money(m.minimum, m.minimumCurrency)} minimum
                  </p>
                )}
                {m.rightsConflict && (
                  <p className="belowMinimum"><TriangleAlert /> The creator allows organic use only.</p>
                )}
              </section>
            )}
          </>
        )
      )}
      <Sharing uid={m.id} />
    </>
  );
}
