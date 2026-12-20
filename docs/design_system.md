# Deal Desk design system

Use this guide when building or reviewing a screen. The [product spec](product_spec.md)
describes the intended experience. The [MVP roadmap](mvp_roadmap.md) sets delivery
priorities. This guide covers the UI available in the React app today.

## 1. Design principles

- **Keep the offer easy to verify.** Place the original message, extracted terms
  and reply actions together. Open the editor on demand and keep the creator’s identity visible while editing.
- **Make the next action clear.** Use one primary action per decision. If a
  message needs review, explain the issue before offering a resolution.
- **Match density to the task.** Use generous space on the homepage and compact
  rows in the inbox. Separate panes with fine borders. Reserve shadows for
  elements that sit above the page.
- **Name the outcome.** Use “Approved · Not sent” for approvals. Never imply
  that a message was sent.

### Closed-loop UX

Apply the [product rule](product_spec.md#closed-loop-ux) to each control,
including icon buttons, menu items and automatic actions such as draft saving.

- **Before acting**, show the target and consequence. In a reply, keep the
  sending creator and recipients visible. Label a simulated send clearly.
- **After acting**, show the result where the user is looking. Use a brief
  confirmation for copying. Keep ongoing states such as “Awaiting creator
  approval” visible after the confirmation disappears.
- **When the view changes**, keep the user oriented. When a request moves
  to Waiting, keep the inquiry open and show who needs to respond.
  If a filter empties the list, explain the empty result and offer a way to
  clear the filter. Clear any unrelated message from the reader.
- **When something goes wrong**, explain what happened and give a specific
  next action. Keep edits intact. Let users cancel a discard confirmation
  without losing the draft or dismiss a suggestion without changing it.

Check the loop with a keyboard and on a narrow screen. Users should be able
to find the result after a notice disappears, without relying on hover or color.

### Contextual relevance

> Information should appear where the user needs it, when they need it.

Start with the decision the user is making. Keep the facts that affect that
decision visible. Reveal supporting details on demand.

| Area | User’s question | What to show |
| --- | --- | --- |
| Inquiry list | What should I open next? | Brand, campaign, creator when routing matters, lifecycle status, sender warnings and a compact offer summary. |
| Conversation | What did each person say? | Messages and attachments in order, with full addresses available from the recipient chevron. |
| Inquiry details | Does the offer work for this creator? | Stated terms, missing details and the creator’s Playbook assessment. |
| Composer | What am I about to send, and to whom? | Sending identity, recipients, reply, attachments and any required approval. |
| History | What changed, when and who made the change? | Dated actions, reply versions and the exact version reviewed or sent. |

**Every piece of information must justify both its presence and its placement.**
When reviewing a screen, ask what the user would lose if you removed a repeated
detail. When a manager filters the inbox by Ava Chen, omit “Creator · Ava Chen”
from each row. Keep Ava’s name in **From** so the manager can verify whose
account will send the reply.

## 2. Color and emphasis

Use the semantic variables in [tokens.css](../src/frontend/styles/tokens.css).
The values below show the current palette. Reference the variable in new CSS.

| Role | CSS variable | Value | Use |
| --- | --- | --- | --- |
| Primary text | `--color-text` | `#171717` | Headings, senders and key values |
| Body | `--color-body` | `#404040` | Email content |
| Secondary text | `--color-muted` | `#737373` | Metadata and supporting text |
| Brand | `--color-primary` | `#344fff` | Logo, homepage accents, selected sidebar destination and active tab underline |
| Primary action | `--color-action` | `#171717` | Filled buttons with white text |
| Surface | `--color-surface` | `#fff` | Reading and editing areas |
| Subtle surface | `--color-subtle` | `#fafafa` | Lists and supporting panes |
| Hover | `--color-hover` | `#f0f0f0` | Neutral control under the pointer |
| Selected hover | `--color-selected-hover` | `#dddddd` | Selected control under the pointer |
| Pressed | `--color-pressed` | `#d4d4d4` | While pressing a control |
| Selection | `--color-selected` | `#e5e5e5` | Selected conversation and menu option |
| Pressed navigation | `--color-primary-pressed` | `#1932cc` | Selected sidebar destination while pressing |
| Border | `--color-border` | `#e5e5e5` | Dividers and control outlines |
| Focus | `--color-focus` | `#404040` | Keyboard focus ring |

Use `Badge` for neutral, informational, success, warning and danger states.
The [identity styles](../src/frontend/components/ui/Identity.module.css) pair
foregrounds with backgrounds. Keep the meaning in the label as well as the color.

## 3. Typography

[Typography](../src/frontend/styles/typography.css) loads Inter Variable for
the interface and Instrument Serif italic for short display accents.

| Role | Tokens | Size |
| --- | --- | --- |
| Counts and metadata | `--text-micro`, `--text-caption` | 11, 12 px |
| Compact controls and inbox rows | `--text-small`, `--text-ui` | 13, 14 px |
| Reading text and emphasis | `--text-body`, `--text-lead` | 15, 17 px |
| Titles | `--text-title`, `--text-heading` | 19, 21 px |
| Homepage headings | `--text-section`, `--text-hero` | Fluid, with a mobile hero override |

Use medium (550) for controls, semibold (630) for hierarchy and bold (700)
for strong emphasis. Default body and heading line heights are 1.6 and 1.1.

## 4. Spacing and layout

- Use [AppHeader](../src/frontend/components/layout/AppHeader.tsx) for the top bar.
  AppLayout keeps the header mounted across React Router routes. Pages supply
  controls through HeaderActions. Only the embedded preview has its own header.
  The full-width header and homepage footer share PageContainer and the inbox
  gutter (`--layout-gutter`). Keep content width limits inside individual pages.
  The header is 72 px tall (68 px at 680 px and below) with a full-width
  `--layout-divider` underneath.

- Spacing follows a 4 px scale. Available `--space-` suffixes are `1`, `2`,
  `3`, `4`, `5`, `6`, `8` and `10`. For example, `--space-3` is 12 px.
- Use `--control-border` for a 1 px outline. Radius tokens `--radius-sm`,
  `--radius-md`, `--radius-lg` and `--radius-xl` are 6, 10, 16 and 24 px.
  Use `--radius-pill` for fully rounded labels.
- Use `--shadow-action` for the primary action, `--shadow-menu` for dropdowns
  and `--shadow-raised` for elevated surfaces such as notifications.

### Shared workspace layout

Use the full space between the sidebar and the right edge. Keep the same
**Inbox**, **Playbook**, **Settings** labels, icons and order for both roles.
Use one set of components. The role changes the available records and actions.

| View | Talent manager | Creator |
| --- | --- | --- |
| Inbox | Roster-wide conversations, creator filter and assignment for unknown inquiries | Only the creator’s conversations. Hide the roster picker and assignment controls. |
| Playbook | Directory with avatar, name and specialty on the left and one editor on the right | Open the same editor directly, without directory, search or picker. |
| Settings | Identity, workspace defaults and sample inbox controls | Identity and mailbox information only. |

Keep search in the header where a list can be searched. The account menu
identifies the current role and provides the demo switch. Clear role-specific
filters, selection and open forms when switching. Keep saved changes in the
shared session. Role-specific visibility is a demo convention, not access control.

Use the horizontal Inbox tabs for **Action needed**, **Waiting**, **Drafts**,
**All** and **Spam**. Use a subtle vertical divider before **Spam**. The tab
identifies the view, so each row can omit a repeated spam label. **All** includes
closed inquiries. Spam results count only in **Spam**, including during search.
Search and manager creator selection affect counts.
Keep the view toggle, sort and filter controls on the right of the inbox tab
row. In table view, place the column picker after the view toggle. Separate
the manager’s creator picker at the far right with a subtle vertical divider.
On phones, let the controls wrap above the scrollable tabs.
Filters and sorting affect only the current list. **Priority**
is a sort option. **Approved** and **Awaiting approval** filter unsent replies.

Keep the split list and optional full-width table on the same inquiry IDs.
In both inbox views, keep the star visible in a dedicated left column.
Center it vertically in table rows. In the split list, align the star with
the brand name and date. Use a muted outline when unstarred and a gold fill
when starred. Align the date with the right edge of the offer.
Give the subject its own line. Show a muted **Creator · Ava Chen** only when routing
is useful. Omit it when the manager filters by creator and in a creator's own inbox.
End with a plain-text lifecycle status on the left and an offer on the right.
Show the same status in both views and the reader. Keep approval, delivery
and sender warnings distinct from lifecycle. Reserve commands for controls.
Show one offer value in both views. Display a quoted amount as **$4,500**.
When there is no single amount, use a short muted label such as **Not disclosed**
or **Unclear**. Keep sender warnings visible even if Status is hidden.
Use weight 600 for unread brands, subjects and dates in both inquiry views.
Use 400 for read items and keep metadata at 400 in either state. The shaded row
and dark leading edge identify the open inquiry independently. Toggling the
star leaves the read state unchanged. The table offers separate publication and delivery columns.
Opening a row and returning must preserve the list context.

Left-align the primary action and relevant reply controls, then separate them
from read and spam actions with a subtle divider. Keep the star in the queue.
Pair the muted inquiry number with the subject. Show **Contact**, **Brand**
and **Email** below it, with a copy button beside the address. Let these
fields wrap on narrow screens. Keep the header visible across reader tabs.
**Conversation** holds the email thread and editor. **Notes** identifies the
internal audience before entry. **History** shows dated activity and reply
versions. Show the recipient and content before offering restoration as a
new draft. Keep approval tied to the reviewed version.

Mark an unidentified inquiry **Unassigned**. Direct the manager to
**Inquiry details → Creator** before enabling Reply. Apply the first selection
immediately. Confirm any reassignment. Keep stage changes
in Inquiry details and approval in the reply composer.

Identify each notification by brand, campaign, creator when assigned and
reason for review. Open the exact thread. Clearing search keeps the selected
creator.

In Playbook, start the directory at the first profile. At 1100 px and below,
show a compact title without a count when the sidebar is hidden. Place one
**View inbox** action beside the identity and **Save preferences** after the
commercial and communication fields. Show **Unsaved changes** with a
**Discard changes** action until the user saves or reverts the edits.
Keep the existing thin dividers and independent pane scrolling. Bound the
length of text and forms inside the pane.

Use [RecordWorkspace](../src/frontend/components/layout/RecordWorkspace.tsx)
for two-pane views. Pass the visible items with stable IDs, a row renderer
and a detail renderer. Use `single` for a creator’s own profile. Keep the selection neutral with a
dark leading edge and expose it through `aria-pressed`. Show the first visible
item by default on desktop. When no items match, clear the detail pane and
show a small status message in the list.

Use [DealDetails](../src/frontend/inbox/DealDetails.tsx) for the desktop pane
and the drawer. Lead with **Status**, **Assigned to**, **Creator**, **Type**
and **Deal stage**, in that order. Keep the desktop pane visible. Put **Close
inquiry** under **Status** when eligible. A stage selection takes effect directly.

Under **Commercial terms**, show one label and editable value per included term.
Keep **+ Add** in the heading. Its searchable menu offers unused, applicable
terms. Selecting a term inserts the row and focuses its first control. Keep
amount and currency together. Indent nested values and let repeatable groups
add and remove items in place.

Save selections immediately. Commit typed values on blur or Enter. In multiline
text Enter creates a new line. Keep invalid edits visible with an inline error.
Escape discards the unsaved edit. Use a red circled minus with a term-specific
accessible name for removal and offer **Undo** in the same pane. Keep definition
and default controls in **Settings → Inquiry configuration**. Place **Playbook
assessment** after the terms. Keep reply actions in the reader.

The [workspace layout](../src/frontend/workspace.css) adapts to viewport width.

| Width | Behavior |
| --- | --- |
| 1300 px and above | Inbox shows all three panes. Manager Playbook uses two panes. |
| 761–1299 px | Keep list and detail side by side. Inquiry details opens in a drawer. Manager Playbook retains its directory. |
| 760 px and below | Show the list first, then the selected detail with a Back action. Keep Inbox tabs horizontally scrollable. |
| 680 px and below | Also reduce homepage typography, brand size and button spacing. |

### Conversation reader and reply states

Use the same `EmailMessage` layout for incoming mail, earlier replies and new sends.
Show every message in full, oldest first, including newly sent replies.
Message headers are static.

Use the latest email time in the inquiry list and table. Show `Now` for the
first minute, then `15m` for minutes, `3h` for hours today, `Yesterday`
for the previous local day and `Jun 5` for older dates. Include the year
for dates outside the current year, as in `Jun 5, 2025`.

Show the sender's name and a local timestamp such as
`Fri, Dec 18, 10:21 PM (3 hours ago)`. Align the timestamp to the right
when space allows and move it below the name on narrow screens. Keep full
addresses and the complete local timestamp with timezone in the recipient popover.
Reserve the chevron for recipient details. Open them in a popover so the body
and attachments stay aligned under the sender without moving.

Separate attachments from the message body with a gap. Use the same compact,
bordered tile for incoming mail, drafts and sent replies. Show a file icon,
filename, size and download action. Only editable drafts offer
a separate remove button.

| State | Primary action | Other behavior |
| --- | --- | --- |
| Reading | Reply | Show **Reply all** beside Reply only when the latest incoming message has additional visible recipients. Offer **Writing assistant** only inside the composer. Hide writing controls for blocked inquiries. |
| Draft | Review reply | Show the assigned From identity, editable To and optional Cc/Bcc. Use removable address chips and suggest visible participants from this inquiry. Keep available formatting and attachments above Review reply. Show Draft saved only with content. Disable empty submissions. Confirm discard for nonempty drafts. |
| Drafts tab | Resume editing | Count threads with unsent work. Clearing the last text and attachment removes the draft without closing the editor. |
| Writing assistant | Generate suggestion, then Insert into draft or Append to draft | Keep intent unselected until chosen. Preview in a separate dialog. Regenerate, copy, dismiss and Escape leave the draft untouched. |
| Review | Approve reply or Request approval | Display the exact text and addresses with a way back to editing. |
| Approved | Send | Show **Approved · Not sent**. Place **Send** away from the previous approval target and focus the status so repeated clicks or keystrokes cannot send. Editing removes the approval. |
| Sent | Reply | Label simulated replies **Sent · Demo** and indicate simulated sending in the workspace header. |

Keep the same conversation in view when approval changes its tab. Preserve
the user's text and line breaks. Do not render a draft or approval as sent
mail. The demo labels Send as simulated. Require review before approval and a separate send action after approval. Never require a separate Save draft action.

## 5. React components

Import from the [shared entry point](../src/frontend/components/ui/index.ts).
This example uses a path relative to `src/frontend/App.tsx`.

```tsx
import { Badge, Button, ButtonLink, Input } from "./components/ui";

export function ReviewActions({ draft, approve }: { draft: string; approve: () => void }) {
  return (
    <>
      <Input label="Search inbox" type="search" placeholder="Search inbox" />
      <Badge variant="info">Demo workspace</Badge>
      <Button disabled={!draft.trim()} onClick={approve}>Approve reply</Button>
      <ButtonLink href="/demo" variant="secondary">Explore demo</ButtonLink>
    </>
  );
}
```

| Component | Usage |
| --- | --- |
| [Button and ButtonLink](../src/frontend/components/ui/Button.tsx) | Use a button for actions and a link with `href` for navigation. Both accept `primary`, `secondary`, `contrast`, `ghost` or `danger` and sizes `sm`, `md` or `lg`. Defaults are `primary` and `md`. Buttons default to `type="button"`. |
| [Input and Select](../src/frontend/components/ui/Fields.tsx) | Give Input a `label`. Give Select a `label` or wrap it in a visible `<label>`. Both accept an optional `icon` and native control props. |
| [MoneyInput](../src/frontend/components/ui/MoneyInput.tsx) | Amount and currency share one border and focus ring. Format on blur. Show a fixed currency as text, or let users search allowed currencies by code or name in a field-width menu. Show “Currency” when the code needs confirmation. |
| [Tabs](../src/frontend/components/ui/Tabs.tsx) | Supply a `label`, unique string `items`, a selected `value` and `onChange`. Children render in the active panel. Use `count` for totals and `actions` for adjacent filters. |
| [Badge](../src/frontend/components/ui/Identity.tsx) | Choose `neutral` (default), `info`, `success`, `warning` or `danger`. Map business states to variants in the feature. |
| [Avatar](../src/frontend/components/ui/Identity.tsx) | Pass a person’s `name` for initials. Use `warm` for incoming senders. |
| [Brand](../src/frontend/Brand.tsx) | Shared home link with the Deal Desk mark. Use `compact` only in the embedded preview. |

### Single-choice dropdowns

Use `Select` with native `option` children for fields such as Creator, Status,
Type, Deal stage and reply tone. Use checkboxes or a multi-select list when
several values can apply at once.

- The whole field opens the menu. Match its width to the field, keep the
  chevron clear of the value and wrap long options inside the menu.
- Use a white surface, a subtle border, `--radius-md` corners and
  `--shadow-menu`. Inset the rows by 4 px. Use `--choice-height` as the minimum
  row height (36 px on desktop, 44 px on narrow screens and touch devices).
- Hover uses `--color-hover`. The current choice keeps a neutral fill and a
  right-aligned checkmark. Apply the same row treatment to the searchable
  creator filter and the sort menu.
- Keep keyboard focus visible independently of selection. In an open field,
  arrow keys move focus, Enter selects and Escape cancels. Choosing a value
  follows the field’s existing confirmation or save flow.
- Animate opening and closing briefly unless the user prefers reduced motion.
  Browsers without customizable select support keep their native picker.

## 6. Interaction states

Use charcoal primary actions and neutral outlined secondary actions across the
homepage and CRM. Keep button hover, press, focus and disabled states neutral.
Preserve the homepage display type and waves in indigo.

The selected sidebar destination uses white text and icons on indigo. Other
navigation items hover in gray. Use a gray fill and charcoal edge for the
selected conversation. Keep dropdowns, preview text and routine icons neutral.
Tabs stay white. Only the indigo underline animates. Counts stay gray with
dark text, with a darker gray background for the active count.

Use green for approvals, amber for review and red for suspicious messages.
Keep the status label visible.

Avatars identify people. Use purple on lavender for profiles and the warm
variant for incoming senders. In both inquiry views, identify each inquiry
by brand name, subject and inquiry number without a brand avatar.
Keep routine icons neutral unless they communicate status or active navigation.

| State | Expected behavior |
| --- | --- |
| Hover and press | Use the component’s built-in feedback. Keep the action identifiable without hovering. |
| Focus | Preserve the 2 px `--focus-ring`. Fields show focus around the full control. Tabs draw it inside the scrollable row. |
| Selected | Use `aria-pressed` for toggle buttons. Tabs manage `aria-selected` and the active panel association. |
| Disabled | Use native `disabled`. The shared styles reduce opacity to 55%. Explain any blocker near the action. |
| Busy | Setting `aria-busy` on Button prevents repeat clicks. Supply visible progress text such as “Saving…”. |
| Error | Set `aria-invalid` on the field and connect a visible explanation with `aria-describedby`. Preserve the entered value. |

## 7. Accessibility checks

- Navigate by keyboard. Left and Right wrap through tabs. Home and End select
  the first and last tabs. Check that focus stays visible when the row scrolls.
- Give icon-only controls an accessible name. Avatar is decorative, so include
  the identity in nearby text or label its parent link.
- Check text contrast against the actual background, especially for custom
  monogram colors. Use a label or icon in addition to color for warnings.
- Test long names, empty results, zoom and narrow screens. Keep save feedback
  available to assistive technology.

## 8. Development conventions

1. Reuse an existing control and token before introducing a new one.
2. Add a variant when a shared control needs another visual treatment with
   the same behavior. Create a component for a recurring interaction.
3. Keep control styling in its CSS Module. Keep layout, sample data, pricing
   and approval rules in the feature. [Global styles](../src/frontend/styles/globals.css)
   load once in [main.tsx](../src/frontend/main.tsx).
4. Run `npm run build` and check the affected screens. The [homepage and profile
   setup](../src/frontend/App.tsx) and [demo inbox](../src/frontend/Workspace.tsx)
   provide working examples. Update this guide when shared props or tokens change.
