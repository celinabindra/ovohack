import { useState, type ReactNode } from "react";
import { BriefcaseBusiness, CircleCheck, TriangleAlert } from "lucide-react";
import { Select } from "../components/ui";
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
        ) return;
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
  const [review, setReview] = useState(false);
  const agreed = agreement(m.commercial);
  const writable = canRecord(m);
  const spam = m.status === "Spam";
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
      {m.flagged && m.risk ? (
        <section>
          <h4>Risk evidence</h4>
          <p>Check the sender’s request ({evidence(m.risk)}).</p>
        </section>
      ) : (
        !spam && (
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
