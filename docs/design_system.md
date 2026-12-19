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
- **Name the outcome.** Use “Approved locally” for demo approvals. Never imply
  that a message was sent.

### Closed-loop UX

Apply the [product rule](product_spec.md#closed-loop-ux) to each control,
including icon buttons, menu items and automatic actions such as draft saving.

- **Before acting**, show the target and consequence. In a reply, keep the
  sending creator and recipients visible. Label a simulated send clearly.
- **After acting**, show the result where the user is looking. Use a brief
  confirmation for copying. Keep ongoing states such as “Awaiting creator
  approval” visible after the confirmation disappears.
- **When the view changes**, keep the user oriented. If approval moves a
  reply out of Drafts, keep the conversation open and identify its new state.
  If a filter empties the list, explain the empty result and offer a way to
  clear the filter. Clear any unrelated message from the reader.
- **When something goes wrong**, explain what happened and give a specific
  next action. Keep edits intact. Let users cancel a discard confirmation
  without losing the draft or dismiss a suggestion without changing it.

Check the loop with a keyboard and on a narrow screen. Users should be able
to find the result after a notice disappears, without relying on hover or color.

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
- Use `--shadow-action` for the primary action and `--shadow-raised` for
  elevated surfaces such as notifications.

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

In Inbox, reserve horizontal tabs for status. Search and manager creator
selection affect counts. Filter and sort controls in Conversations act on
the current list. Mark an unidentified inquiry **Unassigned** and show the
roster picker and **Assign creator** in place of the reply composer. Never
preselect a creator. Show a single stage control in Deal intelligence for
eligible offers. Keep stage separate from approval and out of list rows.

Identify each notification by brand, campaign, creator when assigned and
reason for review. Open the exact thread. For a file-only reply, preview
the filename and count any additional files. Clearing search keeps the
selected creator.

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

Keep editing controls in the selected detail pane. A list row can summarize
the same value without repeating its editor. Reuse
[DealTerms](../src/frontend/inbox/DealTerms.tsx) for confirmed terms and open
questions. Only make values interactive when the source email is available
to highlight. Use the same fields and section order when the panel opens as a drawer.

The [workspace layout](../src/frontend/workspace.css) adapts to viewport width.

| Width | Behavior |
| --- | --- |
| 1300 px and above | Inbox shows all three panes. Manager Playbook uses two panes. |
| 761–1299 px | Keep list and detail side by side. Inbox intelligence opens in a drawer. Manager Playbook retains its directory. |
| 760 px and below | Show the list first, then the selected detail with a Back action. Keep Inbox tabs horizontally scrollable. |
| 680 px and below | Also reduce homepage typography, brand size and button spacing. |

### Conversation reader and reply states

Use the same `EmailMessage` layout for incoming mail, earlier replies and new sends.
Show every message in full, oldest first, including newly sent replies.
Message headers are static.

Show names in message headers. Use local time for today's messages and a
short date otherwise, including the year only for other years. Keep full
addresses and the complete UTC timestamp in the recipient popover.
Reserve the chevron for recipient details. Open them in a popover so the body
and attachments stay aligned under the sender without moving.

Separate attachments from the message body with a gap. Use the same compact,
bordered tile for incoming mail, drafts and sent replies. Show a file icon,
filename, size and download action. Only editable drafts offer
a separate remove button.

| State | Primary action | Other behavior |
| --- | --- | --- |
| Reading | Reply | Offer **Writing assistant** only inside the composer. Hide writing controls for blocked inquiries. |
| Draft | Send or Request approval | Show the assigned From identity, editable To and optional Cc/Bcc. Keep formatting and attachments above Send. Show Draft saved only with content. Disable empty submissions. Confirm discard for nonempty drafts. |
| Drafts tab | Resume editing | Count threads with unsent work. Clearing the last text and attachment removes the draft without closing the editor. |
| Writing assistant | Generate suggestion, then Insert into draft or Append to draft | Keep intent unselected until chosen. Preview in a separate dialog. Regenerate, copy, dismiss and Escape leave the draft untouched. |
| Review | Approve reply | Display the exact text and addresses with a way back to editing. |
| Approved | Send | Show **Approved locally · Not sent**. Place **Send** away from the previous approval target and focus the status so repeated clicks or keystrokes cannot send. Editing removes the approval. |
| Sent | Reply | Label simulated replies **Sent · Demo** and indicate simulated sending in the workspace header. |

Keep the same conversation in view when approval changes its tab. Preserve
the user's text and line breaks. Do not render a draft or approval as sent
mail. The demo labels Send as simulated. Keep optional review in the menu beside Send. Never require a separate Save draft action.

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
| [Input and Select](../src/frontend/components/ui/Fields.tsx) | Provide a required accessible `label`, optional `icon` and native control props. Pass native `option` children to Select. |
| [Tabs](../src/frontend/components/ui/Tabs.tsx) | Supply a `label`, unique string `items`, a selected `value` and `onChange`. Children render in the active panel. Use `count` for totals and `actions` for adjacent filters. |
| [Badge](../src/frontend/components/ui/Identity.tsx) | Choose `neutral` (default), `info`, `success`, `warning` or `danger`. Map business states to variants in the feature. |
| [Avatar](../src/frontend/components/ui/Identity.tsx) | Pass `name` for initials. Use `warm` for the alternate tint or `color` for a square, single-letter monogram. |
| [Brand](../src/frontend/Brand.tsx) | Shared home link with the Deal Desk mark. Use `compact` only in the embedded preview. |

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

Avatars identify people and brands. Use purple on lavender for profiles,
the warm variant for senders, and each brand’s own color in Inbox.
Keep routine icons neutral unless they communicate status or active navigation.

| State | Expected behavior |
| --- | --- |
| Hover and press | Use the component’s built-in feedback. Keep the action identifiable without hovering. |
| Focus | Preserve the 2 px `--focus-ring`. Fields show focus around the wrapper. Tabs draw it inside the scrollable row. |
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
