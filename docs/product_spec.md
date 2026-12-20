# Deal Desk — Product Specification

| | |
|---|---|
| **Version** | 1.0 |
| **Status** | Product design · See the [MVP roadmap](mvp_roadmap.md) for delivery scope |
| **Competition** | [OVO Hack 48](https://ovo-hack-48.devpost.com/) |
| **Track** | Track 1 — Reply in 5 Minutes |
| **Product type** | AI-powered sponsorship management platform |
| **Platform** | Desktop-first web application |
| **Development window** | 36 hours |

---

**Start here** — The [backend migration](mvp_roadmap.md#backend-migration)
is the next delivery plan. Start with an empty workspace, one real inquiry
and an autosaved draft. The [architecture](architecture.md#backend-ownership)
defines which data and rules move to FastAPI.

The [hackathon scope](mvp_roadmap.md#hackathon-scope) covers the synthetic
demo, P0–P2 priorities and competition checks. References to demo behavior
below apply only to that build. See the [run guide](integration.md) for what
runs today.

# 1. Executive summary

Deal Desk is an AI-powered sponsorship management platform that connects to existing email accounts and helps creators and talent managers manage brand communications, evaluate commercial opportunities, and negotiate sponsorship agreements.

The platform combines a familiar email interface with specialized business intelligence that understands creator preferences, sponsorship terms, negotiation boundaries, and communication styles.

Deal Desk classifies, analyzes and prioritizes incoming messages. The user can write a reply from scratch or request a personalized suggestion. Users retain control over every commercial commitment and outgoing communication.

### Product pitch

> Deal Desk gives every creator an AI talent manager that understands their business, protects their interests, and turns incoming brand emails into negotiation-ready responses in seconds.

---

# 2. Problem statement

Creators and talent managers receive large volumes of emails containing sponsorship opportunities, product promotions, partnership inquiries, follow-ups, spam, and fraudulent offers.

Managing these communications manually introduces several problems:

- Valuable sponsorship opportunities go unanswered.
- Commercial terms are overlooked.
- Creators accept unfavorable compensation or usage rights.
- Talent managers struggle to coordinate multiple creator inboxes.
- Suspicious inquiries consume time and introduce risk.
- Generic AI-generated responses can make unauthorized commitments.
- Communication preferences vary between creators.

Deal Desk consolidates these responsibilities into a single workspace.

---

# 3. Product objectives

| Objective | Intended outcome |
|---|---|
| Reduce response time | Prepare relevant responses within five minutes of receiving an inquiry |
| Improve opportunity discovery | Surface legitimate, actionable sponsorship opportunities |
| Protect commercial interests | Identify unfavorable terms and missing information |
| Reduce administrative workload | Automate repetitive classification, extraction, and drafting |
| Enable personalization | Adapt commercial recommendations and communication to each creator |
| Improve AI reliability | Verify generated responses before approval |
| Support talent managers | Manage multiple creators through a unified workspace |

## Closed-loop UX

**Action → Feedback → Find the result → Continue or recover**

Every control needs a complete user journey. Before adding one, identify who
acts, what changes, how they can tell it worked and where they can pick up
later. If another person takes over, describe both sides of the handoff.
If the team cannot support the full journey, simplify the feature or leave
the control out of the release.

| Action | Immediate feedback | Where to find the result | Next step or recovery |
| --- | --- | --- | --- |
| Type a reply or attach a file | Draft saved | Drafts → same conversation | Resume editing or confirm discard |
| Request a creator’s approval | Awaiting creator approval | Manager’s Waiting tab and creator’s Action needed tab | Review the exact reply and approve it, or edit before another review |
| Approve a reply | Approved · Not sent | Drafts → Filter inquiries → Approved | Send explicitly or edit to clear approval |
| Send an approved reply | Provider confirmation adds the sent message and clears the draft | Waiting or All → Filter inquiries → Sent | Inspect the outgoing message or write a follow-up. On failure, reopen the saved draft. |
| Add an internal note | The note shows its author and time | Same inquiry → Notes | Review it with the assigned creator. The brand never receives it. |
| Restore a reply version | A new unsent draft opens | Same inquiry → History and Drafts | Edit, review or discard the new version. Earlier sends stay intact. |
| Assign a creator | The roster label and Playbook update. The original mailbox stays linked. | Same thread → Inquiry details → Creator | Change the assignment before the first send |
| Change a deal stage | The selected stage and guidance update | Same thread → Inquiry details → Stage | Pick another stage without changing the reply |
| Save a creator’s minimum rate | Saved preferences and updated offer guidance | That creator’s Playbook and priced inquiries | Revise the rate and save again |

The outcome depends on the action. Copying an address ends with success
feedback or a way to copy manually. A saved draft must still be findable
after the user leaves the conversation. A successful send ends with a visible
record in the thread. A follow-up is a new message.

See [interaction guidance](design_system.md#closed-loop-ux),
[session behavior](architecture.md#closed-loop-ux) and
[release checks](mvp_roadmap.md#closed-loop-ux).

---

# 4. Target users

## 4.1 Creator

A creator manages their own sponsorships, either independently or alongside a talent manager.

**Capabilities**

- Connect personal or business email accounts.
- Manage incoming sponsorship inquiries.
- Configure pricing and commercial preferences.
- Evaluate sponsorship offers.
- Generate and approve responses.
- Track communication history.

## 4.2 Talent manager

An individual or agency representative responsible for managing multiple creators.

**Capabilities**

- Manage a roster of creators.
- Connect a sponsorship mailbox for the roster.
- Switch between creator-specific inboxes.
- Configure individual creator playbooks.
- Review sponsorship opportunities across the roster.
- Approve communications on behalf of authorized creators.

### How creator access works

A **creator profile** represents the person a brand wants to work with. An
**account** lets someone sign in. Each profile has one **Playbook** with
commercial preferences and a reply style. The same profile supplies the
identity, minimum rate and preferences whether the creator or their manager
reviews an inquiry.

| Profile arrangement | Who can work on the profile |
| --- | --- |
| Independent | The creator signs in and manages their own profile. |
| Managed without a login | An authorized manager handles the profile on their roster. The creator doesn't need an account. |
| Managed with a linked account | The creator and their authorized manager work on the same profile, conversations, drafts, approvals and deal stages. The creator sees only their own records. |

In production a manager can invite a creator to link a new or existing account.
Acceptance grants access to the existing profile and keeps its history. Access
to another creator's profile requires a separate authorization. The server must
enforce these boundaries on every read and write. Mailbox authorization is
separate from account linking.

## 4.3 Brand representative

An external party interested in collaborating with a creator.

Brands communicate through their existing email accounts. They do not require a Deal Desk account or interact directly with the platform.

---

# 5. Product architecture

Deal Desk operates as an intelligent layer over existing email infrastructure.

```mermaid
flowchart TB
    A[Brand Representative] <-->|Email| B[Authorized workspace mailbox]

    B <--> C[Gmail API / Microsoft Graph]

    C <--> D[Email Integration Service]

    E[User Authentication] --> F[Deal Desk Backend]
    D <--> F

    F <--> G[(Application Database)]
    F <--> H[AI Processing Pipeline]
    F <--> I[Business Rules Engine]

    H <--> J[LLM Provider]

    F <--> K[React Web Application]

    K --> L[Creator]
    K --> M[Talent Manager]
```

### Core architectural principles

- Provider-independent email integration.
- Separation of authentication and mailbox authorization.
- Structured and validated AI outputs.
- Deterministic commercial calculations.
- Human approval before external communication.
- Creator-specific data and preference isolation.
- Traceability between source emails and generated recommendations.

---

# 6. Authentication and onboarding

## 6.1 Application entry

The application opens to a branded welcome page introducing Deal Desk and providing access to the appropriate workspace.

### Account access

Start with email registration, sign-in and sign-out. New users create an
empty workspace or accept an invitation to an existing one. Returning users
resume their workspace. Google and Microsoft sign-in can follow later.

During testing, accept personal and company addresses, including custom
domains and plus aliases. Apply basic address syntax checks to registration,
invitations and reply recipients. Avoid provider allowlists and work-email
requirements. A user can sign in with a different address from the mailbox
they authorize for sponsorships.

### Hackathon entry

**Explore demo** opens Taylor Morgan's synthetic manager inbox. Taylor can
work across the roster. **Switch to Ava Chen** in the account menu opens
Ava's view of the same data. Ava can return to Taylor's view from that menu.
The remaining roster members demonstrate profiles managed without a separate login.

These are simulated roles in one browser tab. Switching changes the visible
records and controls. Refreshing restores the original sample data.

## 6.2 Registration

Users starting a workspace select their account type. Invitations link a
creator's account to the profile already on the manager's roster.

```text
┌─────────────────────────────────────────────────────────┐
│                                                         │
│                 Welcome to Deal Desk                    │
│                                                         │
│             How will you use your workspace?             │
│                                                         │
│   ┌──────────────────────┐ ┌──────────────────────┐     │
│   │                      │ │                      │     │
│   │      Creator         │ │    Talent Manager    │     │
│   │                      │ │                      │     │
│   │ Manage my own brand  │ │ Manage sponsorships  │     │
│   │ partnerships and     │ │ across multiple      │     │
│   │ sponsorships.        │ │ creators.            │     │
│   │                      │ │                      │     │
│   └──────────────────────┘ └──────────────────────┘     │
│                                                         │
│                       Continue                          │
└─────────────────────────────────────────────────────────┘
```

## 6.3 Onboarding workflow

```mermaid
flowchart TD
    A[Welcome] --> B[Sign In or Register]
    B --> L{Accepted a creator invitation?}
    L -->|Yes| M[Link existing creator profile]
    L -->|No| C{Existing workspace?}
    C -->|Yes| K[Inbox]
    C -->|No| D[Choose Account Type]
    D --> E[Creator]
    D --> F[Talent Manager]
    E --> G[Configure Creator Profile]
    M --> K
    F --> H[Create Empty Workspace]
    H --> K
    G --> J[Set up Playbook]
    J --> K
```

An invited creator uses the linked profile and its existing Playbook. A
manager can start with an empty roster and add creators as needed. Authorized
members can import an email before connecting a mailbox.

---

# 7. Email integration

## 7.1 Connected inboxes

Users authorize Deal Desk to communicate with existing email providers through OAuth.

| Provider | Integration | Rollout |
|---|---|---|
| Gmail | Gmail API | First connected mailbox |
| Outlook | Microsoft Graph | Later |

Start with one connected Gmail mailbox per workspace. An independent creator
can connect their own inbox. A manager can connect a shared sponsorship inbox
for the entire roster. Store the mailbox identity separately so the workspace
can support additional connections later. Signing in, accepting a creator
invitation or assigning an inquiry grants no mailbox permissions by itself.

## 7.2 Inbound email workflow

1. A brand emails the creator's or manager's existing sponsorship address.
2. Deal Desk matches the workspace, mailbox and provider thread ID to an inquiry. A new thread opens an inquiry. Later messages join it. Repeated syncs skip messages already stored for that mailbox.
3. Preserve the existing creator assignment. If a new thread has no clear match, leave it **Unassigned** in the manager's **Action needed** tab until the manager chooses a creator.
4. Show the original message immediately. Add classification, suggested terms and Playbook feedback when available. Preserve manually recorded terms and drafts.

## 7.3 Outbound email workflow

1. **Reply** opens a blank composer addressed to the sender. **Reply all** appears when the latest incoming message includes other visible recipients. It keeps the other To and Cc addresses in their original fields and skips your own addresses and duplicates. Show the authorized sending address for the connected mailbox in **From**. The assigned creator determines the Playbook and review requirements.
   - In To, Cc or Bcc, type an address or choose someone from this inquiry. Remove an address with its ×. Past Bcc entries stay out of suggestions and Reply all.
   - Changes apply to this reply only. Review requires at least one To address and valid, distinct addresses across all three fields.
2. Type or attach a file to create a draft. **Drafts** collects unfinished replies across conversations. Remove all text and attachments to clear the draft, or use Discard. Opening an editor or previewing a suggestion alone creates no draft.
3. **Review reply** shows the exact recipients, content and attachments. Choose **Approve reply** if authorized, or request the creator’s approval. Find approved replies in **Drafts → Filter inquiries → Approved**. Editing a recipient, text, file or relevant commercial term invalidates approval.
4. A linked creator can require approval in Playbook. After **Request approval**, the manager can withdraw the request. The creator can approve that version or request changes with a reason. A revised version needs a new review.
5. Approval leaves the draft **Approved · Not sent**. An authorized user explicitly selects **Send** to reply on the same mailbox thread. Only provider confirmation adds the sent message and clears the draft. Preserve the draft on failure and check uncertain delivery before retrying. Imported messages without an authorized mailbox thread remain draft-only.

The subject comes from the original conversation. In the hackathon demo, attachments, rich text and approval requests reset on refresh. **Sent · Demo** appends a message locally without contacting a provider.

---

# 8. Application navigation

Both roles use **Inbox**, **Playbook** and **Settings** in that order. The
active role determines which records and actions are available.

| Destination | Talent manager | Creator |
| --- | --- | --- |
| Inbox | Review the roster or filter by creator. Assign inquiries in Inquiry details and reply for the selected creator. | Review and reply to their own inquiries. No roster picker. |
| Playbook | Select a creator in the directory, edit preferences and open their inbox. | Edit their own preferences directly. |
| Settings | View account details and manage workspace defaults, term definitions and connected mailboxes. | View personal account and mailbox information. |

The inquiry handler manages **Deal stage** in **Inbox → Inquiry details**.
Choose a stage directly below **Type**. Select **No deal yet** to clear it.
Stage changes are recorded in History and leave the commercial terms intact.

Approving or sending a reply preserves the stage. A stage change alone leaves
the draft and approval intact. Revising commercial terms requires a fresh draft review.
A separate deal pipeline is deferred.

### Proposed routes

```text
/
├── /login
├── /register
├── /onboarding
├── /inbox
│   └── /inbox/:conversationId
├── /playbook
└── /settings
    ├── /account
    └── /inboxes
```

The tree shows proposed production routes. Today the demo uses `/demo` or `/inbox?role=manager` and `/inbox?role=creator`. Playbook and Settings are views within the workspace.

---

# 9. Inbox workspace

The inbox is the primary product experience. Users should be able to review an opportunity, evaluate its terms, and approve a response without navigating away.

## 9.1 Desktop layout

One inquiry brings together a campaign’s email thread, reply versions, internal notes and commercial terms. Its number stays the same when the creator, reply or deal stage changes. The manager view below shows reviewed offers and omits the shared sidebar for space.

```text
Action needed   Waiting   Drafts   All  │  Spam                 Table   Sort   Filter  │  All creators ▾
─────────────────────────────┬────────────────────────────────────────────────────┬─────────────────────────
☆ Northline  #1042     Jun 5 │ Reply    Mark unread    Mark as spam               │ Inquiry details
  Summer campaign partnership│ ────────────────────────────────────────────────── │ Status      Open
  Creator · Ava Chen         │ #1042  Summer campaign partnership                 │ Creator     Ava Chen
  Open                $4,500 │ Contact     Brand       Email                      │ Type        Sponsorship
─────────────────────────────│ Mia Ellis   Northline   mia@northline.example  ⧉   │ Deal stage  Proposed
☆ Forma      #1041     Jun 5 │ Conversation    Notes    History                   │ Commercial terms  + Add
  Studio tour collaboration  │ ────────────────────────────────────────────────── │ Base fee    4,500 USD
  Creator · Leo Park         │ Mia Ellis                                          │ Deliverables 2 Reels
  Open                $2,800 │ to Ava Chen                                        │ First post  June 12
                             │ Could we discuss a summer travel campaign?         │
```

## 9.2 Horizontal inbox tabs

| Tab | Purpose |
|---|---|
| **Action needed** | The default view. Identify the next action for the current user, such as assign a creator, verify a sender, retry analysis, write, review or send a reply. |
| **Waiting** | Show who acts next. The manager waits for the creator after requesting approval. The creator waits for the manager after approving that request. After sending, both wait for the brand if a response is expected. Otherwise the handler reviews the outcome. |
| **Drafts** | Unsent work, including pending and approved versions. Blocked replies stay with their inquiries until the warning clears. |
| **All** | All inquiries visible to this role, including closed inquiries and excluding spam. |
| **Spam** | Only inquiries classified or marked as spam. Replies are blocked. |

**Status** describes the inquiry for both participants. The handler can open a new inquiry, mark eligible open work **Waiting on brand**, resume it, close it with a reason or reopen it. A duplicate follows the original link and unlink workflow. Waiting on a creator follows the approval request. Sending a reply moves the inquiry to **Waiting on brand**. A brand response resumes active work.

For example, while Ava reviews v2, the inquiry is **Waiting on creator** and the reply is **Pending approval**. Taylor finds it in **Waiting**, Ava in **Action needed** and both in **Drafts**. Approval leaves the reply **Approved · Unsent**. The deal stage stays **Negotiating**.

Search and the manager’s creator selection update the tab counts. Spam matches appear and count only in **Spam**. Local filters and sorting affect only the current list.

A sender warning keeps the inquiry in the handler’s **Action needed** view for review. **Mark as spam** moves the inquiry to **Spam** and keeps its draft. **Not spam** returns it to the appropriate inbox view. Any sender warning still needs review before replying. Moving a draft to Spam revokes its approval.

The inquiry lifecycle is **New → Open → Waiting → Closed**. An inquiry may skip steps and return to Open. The handler chooses a closure reason and explicitly confirms discarding any unsent work. **All → Filter inquiries → Closed** finds it again. Reopening or receiving new mail on the original inquiry preserves earlier reasons and deal stage. A duplicate links to a specific original for the same creator. Its messages remain separate. **Unlink and reopen** reverses the link and records the action in both histories.

## 9.3 Search and filtering

Search by inquiry number (such as #1042), brand, subject or creator. Filter replies by **Awaiting approval** or **Approved**.
The demo also searches the text and attachment filenames of drafts and simulated replies.
**Sent** finds threads with outgoing messages, including threads with a new draft.

The full product supports the following filters.

- Creator.
- Brand.
- Subject.
- Email classification.
- Inquiry lifecycle (New, Open, Waiting or Closed).
- Compensation availability.
- Draft status.
- Risk status.
- Received date.

The filter icon shows an active count. Reopen the menu to uncheck a filter or clear all. Switching status tabs clears these local filters.

## 9.4 Three-pane workspace

| Pane | Responsibility |
|---|---|
| Left | Brand, number, last email date, subject, creator when relevant, status, warnings and offer summary |
| Center | Left-aligned actions, number and subject, contact information, conversation, manual reply composer, internal notes and history |
| Right | Inquiry details with status, assignment, type, deal stage, commercial terms and Playbook assessment |

The center pane receives the greatest available width. The action bar stays visible while scrolling. **Reply** opens a blank editor, **Continue drafting** returns to existing work and **Review reply** opens the requested version.

Use **Status** in **Inquiry details** to close an eligible inquiry with a reason. The pane stays visible on desktop and opens as a drawer on smaller screens. In the local demo, the account menu groups **Create demo copy** and **Simulate incoming mail** under the current inquiry number when available.

The optional table starts with Inquiry, Brand, Creator when relevant, Status, Offer and Last email. **Choose columns** lets the viewer hide optional columns or show other attributes, including reply status, publication date, delivery deadline and commercial fields. **Reset** restores the defaults. Opening a row uses the same reader. **Back to table** returns to the queue with its search, filters and sort intact.

**Notes** keeps internal context separate from outgoing mail. Only the manager and the creator assigned when a note was written can see it, provided they still have access to the inquiry. An unassigned inquiry’s notes stay with the manager.

**History** records who did what and when. Open a version to inspect its recipients, text and attachments. Restoring creates a new draft for the same creator and clears any current approval. Existing versions and sent messages remain available.

### Reading a conversation

Each inbox row represents one thread. In the roster view, **Northline** identifies the brand.
**Creator · Ava Chen** identifies who the campaign is for. The message header
identifies the actual sender and recipients. Hide the routing label in a
single creator's view. Keep the available actions visible in the reader while the user works. Keep manual replies available when analysis
is missing or fails. Creator assignment, approval requirements and existing
blocks on suspicious mail and spam still apply.

Use each conversation's ID to group its messages. Keep separate campaigns
in separate threads even when the brand and creator are the same.
Show every message in full, oldest first, including
newly sent replies. Use the latest message timestamp for the conversation
date and chronological sorting. Show names, local dates and times, and elapsed
time in message headers. Show addresses and the full local timestamp with
timezone in the recipient popover. Keep attachments with their messages. Distinguish sent messages from incoming mail and the
unsent draft. Preserve the original recipient when routing an inquiry.
Before the first send, the manager can reassign an active inquiry
under **Inquiry details → Creator**. Confirming the change clears the previous
creator’s draft, approval and deal stage. Canceling keeps them intact.

---

# 10. Core feature specifications

## F01 — Intelligent email classification

**P0**

Automatically categorize incoming messages based on their commercial intent.

Proposed product classifications include:

- Sponsorship opportunity.
- Product gifting.
- Affiliate partnership.
- Collaboration inquiry.
- Follow-up.
- Negotiation.
- Spam.
- Suspected scam.
- Other.

The final machine-readable classification labels must conform to the starter kit.

Classification remains independent of inbox workflow status.

---

## F02 — Structured deal extraction

**P0**

Extract relevant commercial information from unstructured email content.

| Field | Example |
|---|---|
| Brand | Logitech |
| Creator | Sarah Chen |
| Campaign | Spring Product Launch |
| Compensation | $2,000 USD |
| Deliverables | One sponsored YouTube video |
| Publication deadline | May 12 |
| Response deadline | April 20 |
| Usage rights | Six months of paid advertising |
| Exclusivity | Ninety days |
| Payment terms | Net 60 |
| Revision allowance | Two revisions |

Both inbox views show the current fee or a short label such as **Not disclosed**, **Unclear** or **Not assessed**. Only verified, comparable USD fees enter ranking. Publication dates and delivery deadlines stay separate.

The reader header shows the contact name, brand and original email address. Copy the address there and manage recipients in the reply composer. Choosing a **Type** in **Inquiry details** updates the inquiry and its summary layout. It leaves the underlying terms, risk checks and mailbox intact.

### Commercial terms

**Settings → Inquiry configuration** defines what the workspace can track. Under **General**, the manager or administrator sets the default currency and duration unit, adds inquiry types and orders terms by type. Under **Commercial terms**, define each reusable term's name, control, options, conditions, nested fields and optional default. Preview and publish the definition. Existing inquiries keep their version until explicitly migrated.

**Inquiry details** shows the terms included on this inquiry. The configured order places preferred terms first. Other included terms follow.

1. Choose **+ Add**, search for an available term and select it. The new row appears inline. A nested term such as **Deliverables** can hold multiple items, each with its own quantity, due date and rights.
2. Enter the value directly. Choices save immediately. For text and amounts, leave the control or press Enter. Enter adds a newline in long text. Invalid input stays visible for correction. Escape discards an unsaved edit.
3. A new money control starts in USD and a new duration starts in days unless Settings specifies otherwise. A term-specific default takes precedence. Override the unit or currency beside the value. Changing defaults leaves recorded values alone. When an existing email quotes "$4,500" with no currency code, choose the currency only when known.
4. Use the red minus to remove a term from this inquiry. **Undo** restores its prior value. Adding it again later starts with the current defaults. The definition remains available to other inquiries.
5. When an email changes the terms, update the affected rows manually. History records the changes. A term edit leaves the stage alone and requires a fresh review of any existing draft. No email is sent.

The system preserves currencies, compensation ranges, conditional terms, and distinctions between requested and confirmed commitments.

---

## F03 — Evidence-linked intelligence

**P1**

When a suggestion includes an email excerpt, keep it available for review.

Selecting a linked term in Inquiry details highlights the supporting passage in the original email.

```text
Inquiry details

Usage rights                           6 months
                                      ─────────

Original email

"We would also like permission to use your
 content in paid advertising campaigns for
 a period of six months."
```

Unsupported extractions are marked as unverified.

Users can correct extracted values and distinguish manually confirmed information from AI-generated interpretations.

---

## F04 — Creator Playbook

**P1**

The current demo lets both roles edit the same minimum rate, organic-only
usage preference and reply tone. The manager can select one profile at a
time. The creator opens their own Playbook directly. The profile supplies
the signature. Custom signatures and the additional settings below are future options.

Each creator maintains an editable profile defining their commercial preferences, pricing, and communication style.

### Commercial preferences

| Preference | Example |
|---|---|
| Base sponsorship rate | $1,500 |
| Paid advertising fee | $600 |
| Exclusivity premium | $750 |
| Preferred currency | USD |
| Maximum exclusivity | 30 days |
| Preferred payment terms | Net 30 |
| Restricted industries | Gambling, tobacco |

### Communication preferences

- Tone.
- Greeting style.
- Preferred response length.
- Signature.
- Negotiation preferences.
- Preferred terminology.

The AI pipeline uses the playbook associated with the receiving creator.

Saving a rate, rights preference or tone updates recommendations and new suggestions for that creator. Existing drafts and approvals stay intact. Regenerating a suggestion changes only the preview.

When a creator starts requiring approval, previously approved unsent replies without their approval become requests in their Action needed tab. Turning the requirement off returns pending requests to editable drafts. Neither change sends a reply.

---

## F05 — Commercial deal evaluation

**Deferred**

Evaluate sponsorship offers against the creator's configured pricing rules and commercial boundaries.

```text
DEAL EVALUATION

Brand offer                         $2,000

Creator base rate                   $1,500
Paid advertising fee                  $600
Exclusivity premium                   $750
──────────────────────────────────────────
Suggested counteroffer              $2,850

Potential negotiation upside          $850
```

The system should explain every calculation and distinguish:

- Brand-proposed compensation.
- Creator-configured rates.
- Suggested counteroffers.
- Potential negotiation value.
- Confirmed compensation.

Calculations must use supported inputs. Unknown market rates must never be fabricated.

Commercial restrictions remain independently enforced. A pricing premium does not automatically override a creator's maximum exclusivity preference.

---

## F06 — Missing information detection

**P1**

P0 preserves unknown values and asks for essential details in the generated draft. P1 adds interactive prompts.

Identify important terms that the brand has omitted.

Examples include:

- Compensation.
- Deliverable quantity.
- Publication deadline.
- Payment schedule.
- Advertising rights.
- Exclusivity duration.

Each missing field provides an **Ask in reply** action that inserts a contextual question into the draft.

The system should allow users to request clarification without having to regenerate the entire response.

---

## F07 — Scam and risk detection

**P2**

P0 routes suspicious classifications to review. P2 adds an explanation. Broader verification checks are future work.

Identify suspicious communication using deterministic checks and contextual AI analysis.

Potential indicators include:

- Sender identity discrepancies.
- Lookalike domains.
- Suspicious links.
- Requests for upfront payments.
- Requests for credentials.
- Artificial urgency.
- Unusual payment instructions.

```text
⚠ Potential impersonation

The sender's domain differs from the expected
brand domain.

This message also requests an upfront payment.

[Clear warning]                 [Mark as spam]
```

Suspicious inquiries enter **Action needed** with **Verify sender**.

The system prevents approval until the issue has been explicitly reviewed and resolved.

After checking the request independently, choose **Clear warning** to allow replies. The thread keeps the evidence and names the reviewer. Clearing a warning records a human decision and makes no claim about sender verification. **Reopen warning** blocks replies again, keeps the draft and clears any approval or pending request.

---

## F08 — Manual replies and optional writing assistance

**P0**

- Start with a blank inline reply. Show the creator's sending identity, the brand recipient and the reply subject. Allow manual writing, autosave, discard, review, approval, copying and further edits.
- If **To** changes, pause writing assistance and offer to put the original sender back. Allow manual edits and confirm the changed recipient before sending.
- Keep intent and tone inside the writing assistant. Require the user to choose an intent, such as requesting clarification or negotiating compensation. The Playbook supplies a default tone. Recommendations never select an intent for the user.
- Use the current thread, known terms, missing details and creator preferences to suggest wording. Preview it separately. Users can regenerate, copy or dismiss it without changing their draft.
- **Insert into draft** fills an empty editor. With existing text, **Append to draft** keeps the original wording and adds only the suggested paragraph below it. Allow the user to undo that insertion.
- Keep unsent work with the conversation and creator across navigation and role changes. Approval applies only to the reviewed version. See [outbound email workflow](#73-outbound-email-workflow).

The local demo uses deterministic examples. Production model output and Arena
answers remain separate from the user's draft and approval.

---

## F09 — Negotiation Copilot

**P2**

Beyond the basic writing assistant, the stretch version can compare alternatives and model a smaller scope for the same commercial opportunity.

| Strategy | Intended behavior |
|---|---|
| Clarify | Request missing information |
| Accept | Confirm explicitly authorized terms |
| Counteroffer | Request revised compensation or conditions |
| Reduce scope | Adjust deliverables to accommodate the available budget |
| Decline | Politely reject an unsuitable opportunity |

For example, a creator receiving a $1,000 offer against a $1,500 base rate could choose between requesting additional compensation and proposing a smaller deliverable.

The strategy selector updates the proposed response while preserving the original email and analysis.

---

## F10 — Commitment verification

**P2**

The stretch version checks unconfirmed publication dates only. The full design covers the additional checks below.

Validate the generated or manually edited response before approval.

The system checks for:

- Unsupported compensation amounts.
- Unconfirmed publication dates.
- Unauthorized advertising rights.
- Additional deliverables.
- Conflicting exclusivity agreements.
- Incorrect creator identity.
- Contradictions with the Creator Playbook.

```text
REPLY QUALITY CHECK

✓ Correct creator identity
✓ Compensation accurately referenced
✓ Requested deliverables confirmed
✓ Usage rights addressed

⚠ Unverified commitment

"Sarah is available to publish next Friday."

Creator availability has not been confirmed.

Suggested correction

"I'll confirm my availability for next Friday."

[Apply correction]
```

Blocking issues disable approval until corrected or explicitly authorized through the appropriate confirmation workflow.

All changes to a draft invalidate its previous validation result.

---

## F11 — Priority ranking

**P0**

Priority is a sort option. The demo defaults to newest email first. Choosing **Priority** puts review and assignment first, followed by unsent work, other actionable inquiries, waiting and closed inquiries. Within each group the most recent email comes first.

The integrated ranking can use explicit reply deadlines when available.

Sort actionable inquiries by earliest explicit reply deadline, with missing deadlines last. Break ties by oldest receipt time. Missing commercial terms can be addressed in a clarification draft.

Show the reason for each blocker in **Action needed**.

Priority indicators must explain why an opportunity requires attention. Publication deadlines and response deadlines must remain distinguishable.

---

## F12 — Multi-creator workspace

**P0**

P0 uses synthetic creator profiles. If an inquiry has no matching profile,
show it in the manager’s **Action needed** tab as **Unassigned**. Show the
original email and available terms. Never assume the first creator on the roster.
Require a deliberate creator selection before comparing a rate,
writing a draft, generating a suggestion or approving a reply. Apply the selected Playbook to that
inquiry and show it only to the manager and the matching creator. Existing
risk and analysis blockers still apply.

Talent managers can process communications across multiple creators from a unified inbox.

Each assigned conversation identifies the following information when available.

- Associated creator.
- Receiving mailbox.
- Applicable playbook.
- Relevant brand.
- Reply identity.

The reply composer displays the active sending identity prominently.

Switching conversations must never transfer another creator's pricing, personal information, signature, or draft.

---

## F13 — Inbox simulator

**P2 · Hackathon only**

Allow synthetic brand emails to be introduced into the workspace during a live demonstration.

The simulator follows the same processing pipeline as imported messages.

```text
Synthetic email received
           ↓
Inbox updated
           ↓
AI classification
           ↓
Commercial evaluation
           ↓
Manual reply or optional suggestion
           ↓
Human review and approval
           ↓
Explicit simulated send
           ↓
Simulated delivery
```

The simulator must clearly identify demonstration data and simulated delivery.

---

## F14 — Business overview

**Deferred**

Provide a compact dashboard summarizing business activity.

Potential metrics include:

- Total sponsorship inquiries.
- Opportunities awaiting action.
- Total offered compensation.
- Potential negotiation upside.
- Average draft preparation time.
- Responses awaiting approval.
- Suspicious inquiries.
- Missing commercial information.

All metrics must be calculated from available data. Estimated opportunities and confirmed revenue must remain separate.

---

# 11. AI processing pipeline

The system uses a structured pipeline combining language models with conventional business logic.

```mermaid
flowchart TD
    A[Incoming Email] --> B[Normalize Message]
    B --> C[Identify Creator]
    C --> E[AI Classification and Extraction]
    C --> F[Deterministic Risk Checks]

    E --> G[Validate Structured Output]
    F --> H[Risk Assessment]
    G --> H

    H --> I{Risk or analysis blocker?}
    I -->|Yes| J[Action needed - review issue]
    I -->|No| S{Creator identified?}
    S -->|No| T[Action needed - manager assigns creator]
    S -->|Yes| D[Load Creator Playbook]
    T --> D
    D --> K[Commercial Evaluation]

    K --> L[Identify Missing Terms]
    L --> U{Request writing assistance?}
    U -->|No| V[Write or resume draft]
    U -->|Yes| M[User chooses reply intent]
    M --> N[Preview personalized suggestion]
    N -->|Insert or dismiss| V
    V --> O[Commitment Verification]

    O --> P{Valid Draft?}

    P -->|No| J
    P -->|Yes| Q[Ready for Approval]

    Q --> R[Human Approval]
    R -->|Edit and clear approval| V
```

For P0, load the basic profile, validate classification and extracted terms, and offer optional suggestions on actionable inquiries. Route unknown creators, suspicious classifications and processing failures to review. Keep generated results separate from edits and approvals so Arena export can run without human intervention. The full pipeline above adds optional checks and commercial analysis.

## 11.1 Implementation by operation

| Operation | Implementation |
|---|---|
| Email classification | LLM |
| Commercial extraction | LLM |
| Contextual scam analysis | LLM |
| Evidence extraction | LLM with source validation |
| Domain and URL checks | Python |
| Commercial calculations | Python |
| Playbook enforcement | Python |
| Priority ranking | Python |
| Reply generation | LLM |
| Commitment verification | Python and contextual AI checks |
| Schema validation | Pydantic |
| Arena export | Python |

The preferred implementation uses two primary model calls per ordinary email, with additional calls reserved for validation failures, difficult cases, and regeneration.

## 11.2 AI reliability requirements

- Validate structured outputs against defined schemas.
- Apply bounded retries to invalid outputs.
- Preserve unknown and missing values.
- Treat incoming email content as untrusted data.
- Prevent email content from overriding application instructions.
- Associate extracted facts with source evidence.
- Route unresolved processing failures to human review.
- Record processing latency and model usage.
- Require explicit approval for outgoing communication.

---

# 12. Technical specification

## 12.1 Technology stack

| Layer | Technology |
|---|---|
| Frontend | React |
| Language | TypeScript |
| Build tooling | Vite |
| Styling | Tailwind CSS |
| UI components | shadcn/ui |
| Iconography | Lucide |
| Server state | TanStack Query |
| Backend | Python 3.13 |
| API framework | FastAPI |
| Validation | Pydantic |
| Database | SQLite |
| Email providers | Gmail API first, Microsoft Graph later |
| Authentication | Email-based account access, separate OAuth authorization for mailboxes |
| AI | Provider selected following starter kit evaluation |
| Backend testing | pytest |
| Frontend testing | Vitest |

## 12.2 Proposed repository structure

```text
ovohack/
├── src/
│   ├── frontend/
│   │   ├── api/
│   │   ├── components/
│   │   ├── features/
│   │   │   ├── authentication/
│   │   │   ├── inbox/
│   │   │   ├── creators/
│   │   │   ├── playbooks/
│   │   │   ├── overview/
│   │   │   └── settings/
│   │   ├── hooks/
│   │   ├── types/
│   │   ├── App.tsx
│   │   └── main.tsx
│   │
│   └── backend/
│       ├── api/
│       ├── ai/
│       ├── domain/
│       ├── providers/
│       ├── schemas/
│       ├── storage/
│       ├── arena/
│       └── main.py
│
├── arena/
│   └── answers.json
├── tests/
│   ├── frontend/
│   ├── backend/
│   └── fixtures/
├── tools/
│   ├── contracts.mjs
│   └── offline/
│       ├── data/          # Competition inputs
│       └── runs/          # Local outputs, ignored
├── data/                  # Local app databases, ignored
├── docs/
│   ├── product_spec.md
│   ├── architecture.md
│   └── mvp_roadmap.md
├── .env.example
├── .gitignore
├── README.md
├── package.json
├── pyproject.toml
├── tsconfig.json
└── vite.config.ts
```

Directories should be introduced as their corresponding functionality is implemented.

---

# 13. Core data model

| Entity | Responsibility |
|---|---|
| User | Authenticated application identity |
| Workspace | Organization or individual account boundary |
| Membership | Links a user to a workspace and defines their role |
| Creator | Profile with a stable identifier, optionally linked to a creator account |
| Profile access | Production relationship authorizing an account to work on a specific profile |
| Playbook | One shared set of commercial and communication preferences per creator profile |
| Mailbox | An email account authorized for a workspace |
| Inquiry | Stable record with a display number, optional creator assignment, handler, lifecycle status and deal stage |
| Conversation | Ordered messages belonging to an inquiry, linked to a mailbox thread when available |
| Email | Individual message with sender, recipient, timestamp, body and attachments |
| Note and history entry | Internal correspondence and a record of who changed what on the inquiry |
| Commercial term definition | Reusable field name, data type, control, choices, validation, nested fields and defaults |
| Commercial term configuration | Published workspace version that selects and orders the available terms by inquiry type |
| Inquiry term value | The value recorded on an inquiry against its published definition |
| Deal | Extracted commercial opportunity |
| Analysis | Classification, extracted terms and recommendations |
| RiskFinding | Individual risk indicators and evidence |
| Suggestion | Generated wording outside the draft until explicitly inserted |
| Draft | Unsent response authored or accepted by the user |
| Approval | Confirmed response and approval history |

Keep each analysis, draft and approval linked to its source inquiry. Require a
creator before drafting or approving. A term such as **Base fee** uses the
**Money** data type. Any Money field can use its configured currency defaults
and allowed currencies, regardless of its name.

---

# 14. Proposed API surface

These routes describe the intended workflows. Reuse existing FastAPI endpoints
where they already support the operation. The backend's OpenAPI schema defines
the actual contract for the [generated frontend types](architecture.md#backend-ownership).

## Workspace and creators

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/workspace` | Load the signed-in user's workspace, including an empty roster and inbox |
| GET | `/api/creators` | Retrieve creator roster |
| GET | `/api/creators/{id}` | Retrieve creator profile |
| GET | `/api/creators/{id}/playbook` | Retrieve creator preferences |
| PUT | `/api/creators/{id}/playbook` | Update creator preferences |

## Inbox and analysis

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/emails` | Import a real email for manual review and drafting |
| GET | `/api/inbox` | Retrieve filtered conversations |
| GET | `/api/conversations/{id}` | Retrieve conversation and analysis |
| POST | `/api/emails/{id}/process` | Process an incoming email |
| POST | `/api/emails/{id}/retry` | Retry failed analysis |
| POST | `/api/emails/{id}/review` | Record a review decision |

## Drafts and replies

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/emails/{id}/suggestions` | Preview wording without modifying the user’s draft |
| POST | `/api/emails/{id}/draft` | Start an unsent reply in this thread |
| PATCH | `/api/drafts/{id}` | Save the new text and clear any prior approval |
| POST | `/api/drafts/{id}/validate` | Verify commitments |
| POST | `/api/drafts/{id}/approve` | Approve the reviewed draft |
| POST | `/api/drafts/{id}/send` | Deliver an explicitly authorized reply |

## Integrations

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/inboxes` | List connected mailboxes |
| POST | `/api/inboxes/{id}/sync` | Synchronize email |
| DELETE | `/api/inboxes/{id}` | Disconnect a mailbox |

---

# 15. Non-functional requirements

## Performance

The following are internal engineering targets.

| Metric | Target |
|---|---|
| Initial inbox load | Under 2 seconds locally |
| Conversation switching | Under 500 ms for processed data |
| Typical AI processing | Under 30 seconds per email |
| Actionable reply preparation | Under 5 minutes |
| Arena output schema compliance | 100% |
| Unauthorized external delivery | Zero |

## Security and privacy

- Store API credentials outside the repository.
- Limit mailbox permissions to required capabilities.
- Keep authorization tokens on the backend.
- Protect stored credentials and tokens.
- Validate mailbox and creator access.
- Prevent cross-creator data leakage.
- Render email content safely.
- Prevent automatic execution of email instructions.
- Exclude private correspondence and personal contact information from the hackathon submission.

## Usability

- Desktop-first responsive layout.
- Keyboard-accessible navigation.
- Clearly visible selected conversation.
- Explicit loading, saving, success and failure states.
- Persistent draft edits.
- Clear distinction between suggestions, approvals and delivery.
- Accessible status indicators that do not rely exclusively on color.

---

# 16. Hackathon delivery scope

Use the [MVP roadmap](mvp_roadmap.md) for the exact scope, cut order, schedule and submission checklist. The starter kit README defines the Arena labels, required fields and output schema.

---

# 17. Evaluation and success criteria

## 17.1 AI evaluation

Measure optional capabilities only when implemented. Time the five-minute product target from opening an actionable inquiry to local approval. Report generation latency separately.

| Metric | Purpose |
|---|---|
| Classification accuracy | Measure correct interpretation of incoming emails |
| Extraction accuracy | Measure correct extraction of commercial terms |
| Scam precision and recall | Evaluate suspicious communication detection |
| Evidence accuracy | Verify supporting source passages |
| Playbook compliance | Measure adherence to creator preferences |
| Commitment violation detection | Evaluate unauthorized promise detection |
| Schema validity | Verify structured output reliability |
| Processing latency | Measure responsiveness |
| Cost per email | Measure operational efficiency |
| Arena score | Measure official benchmark performance |

Evaluation should use available ground truth. Internally labeled examples must be reported separately from official Arena results.

## 17.2 Official judging alignment

| Category | Points | Product evidence |
|---|---:|---|
| Solves the real problem | 25 | Prioritized inbox and creator-specific replies |
| Works end to end | 15 | Starter kit workflow and Arena accuracy |
| Code and AI use | 15 | Structured processing, validation and maintainable architecture |
| Demo | 10 | Starter inquiry through local approval |
| Speed and ownership | 5 | Incremental contributions and documented engineering decisions |
| **Team total** | **70** | |
| Individual Spotlight | 30 | Individual competition participation |

Arena accuracy contributes up to 10 of the 15 end-to-end points. Individual rankings incorporate the team's score, the participant's share multiplier, and Spotlight points. [Official judging criteria](https://ovo-hack-48.devpost.com/)

---

# 18. Definition of done

The hackathon MVP is complete when the following conditions are satisfied.

### Application

- [ ] Every visible control passes the [closed-loop UX checks](mvp_roadmap.md#closed-loop-ux) for each role that can use it.
- [ ] Users can enter a functional demonstration workspace.
- [ ] The manager can select any roster profile and assign an unidentified inquiry.
- [ ] Switching to the creator demo shows only that creator’s inbox and Playbook, including the manager’s saved changes.
- [ ] Starter kit emails load and persist.
- [ ] Horizontal inbox tabs and filters function correctly.
- [ ] Selected conversations display the correct creator identity.
- [ ] Original messages and extracted terms can be inspected together.

### Intelligence

- [ ] Emails are classified using the required taxonomy.
- [ ] Commercial terms are extracted into validated structures.
- [ ] Extracted terms appear beside the original message. Unknown values remain missing.
- [ ] Missing information is identified.
- [ ] Suspicious emails are routed to human review.
- [ ] Drafts use the selected creator’s basic profile.
- [ ] Sample drafts avoid inventing rates, rights and availability.
- [ ] Users can write a reply from scratch, review it and approve it without requesting AI help.
- [ ] Suggestions never replace manual edits. Revising an approved reply clears approval.
- [ ] The reader shows only messages in the current thread, including when a brand has multiple campaigns.

### Reliability

- [ ] Manual edits survive role changes and navigation. In the integrated build they also survive refresh. The in-memory preview resets on reload.
- [ ] Switching creators preserves data isolation.
- [ ] Failed analysis can be retried.
- [ ] Approval saves the exact reviewed response.
- [ ] Approval is labeled as local and sends no email.
- [ ] Evaluation results can be reproduced.
- [ ] Arena output validates against the starter kit specification.

### Submission

- [ ] Public GitHub repository.
- [ ] Verified clean-install instructions.
- [ ] Architecture and engineering decisions documented.
- [ ] AI tools and reused code disclosed.
- [ ] Valid agent-generated `arena/answers.json` without manual edits.
- [ ] Public 2–3 minute demonstration video.
- [ ] Completed Devpost submission.
- [ ] Individual contributions properly attributed.

---

# 19. Product differentiation

Deal Desk's competitive advantage centers on four capabilities.

| Capability | Value |
|---|---|
| **Creator Playbook** | Understands each creator's commercial preferences and individual identity |
| **Evidence-linked Intelligence** | Makes AI-generated conclusions inspectable and correctable |
| **Negotiation Copilot** | Converts commercial analysis into personalized negotiation strategies |
| **Commitment Verification** | Protects creators against unauthorized promises and unsupported agreements |

Together, these capabilities demonstrate an understanding of the actual responsibilities of a talent manager.

---

# 20. Final product vision

> Deal Desk is an AI-powered sponsorship management platform that connects creators and talent managers to their existing inboxes, understands their commercial preferences, evaluates incoming opportunities, identifies hidden risks, and prepares personalized responses while keeping every business decision under human control.
