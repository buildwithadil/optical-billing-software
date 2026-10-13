# UI.md — Design system for the Optical POS

> Visual and interaction source of truth. Where this file conflicts with **AGENT.md §9**, this file wins.
> Behavior, data and permissions still come from AGENT.md. This file only decides how it looks and feels.
> Direction: clean, quiet, senior. Two neutrals, one accent, no decoration. The shopkeeper should never think about the interface.

---

## 1. Principles

1. **Restraint reads as professional.** If an element is only there to impress, remove it.
2. **One job per screen.** Each screen has one primary action, and it is always in the same place (bottom bar on mobile, bottom right of the card on desktop).
3. **Fewest taps.** Defaults are pre-filled. Optional fields are collapsed. Nothing asks twice.
4. **Numbers are the content.** Prices, totals, balances and prescription values are the largest, clearest things on screen.
5. **Calm feedback.** Plain words, no exclamation marks, no celebration. A saved sale is a quiet confirmation.
6. **It must work in a bright shop, one-handed, on a cheap phone.** High contrast, big targets, no hover-only features.

---

## 2. Color tokens

Two neutrals and one accent. Neutrals are fixed. Only the accent is customizable from Settings.

| Token | Dark | Light | Use |
|---|---|---|---|
| `--bg` | `#0a0a0b` | `#ffffff` | page background |
| `--surface` | `#131316` | `#f7f7f8` | cards, inputs, sheets |
| `--fg` | `#fafafa` | `#0a0a0b` | headlines, numbers, primary text |
| `--muted` | `#a1a1aa` | `#52525b` | secondary text, labels, placeholders |
| `--rule` | `#26262b` | `#e8e8ea` | hairlines, borders, dividers |
| **`--accent`** | **`#2dd4bf`** | **`#0f766e`** | **teal. The primary action only** |
| `--accent-contrast` | `#0a0a0b` | `#ffffff` | text/icon on top of the accent |
| `--danger` | `#f87171` | `#b91c1c` | errors and destructive confirmations only (see §5) |

Default accent is teal (a clear-lens feel, and clearly different from the crimson used elsewhere). The owner can change it in Settings; it is a default, not a rule.

```css
:root {
  --bg:#ffffff; --surface:#f7f7f8; --fg:#0a0a0b; --muted:#52525b; --rule:#e8e8ea;
  --accent:#0f766e; --accent-contrast:#ffffff; --danger:#b91c1c;
  --radius-sm:8px; --radius:12px; --radius-lg:16px;
}
:root[data-theme="dark"] {
  --bg:#0a0a0b; --surface:#131316; --fg:#fafafa; --muted:#a1a1aa; --rule:#26262b;
  --accent:#2dd4bf; --accent-contrast:#0a0a0b; --danger:#f87171;
}
@media (prefers-color-scheme: dark) { :root[data-theme="auto"] { /* same values as dark */ } }
```

Tailwind maps to these variables (`bg-bg`, `bg-surface`, `text-fg`, `text-muted`, `border-rule`, `bg-accent`, `text-accent-contrast`). **No hex values in components. Ever.**

**Hard rules**
- No gradients. No shadows. No glow. No blur. No second accent color.
- Depth comes from `--surface` against `--bg` and a 1px `--rule` border.

---

## 3. Typography

- **Headings and display numbers:** **Satoshi** (weights 500, 700). Tight tracking: `letter-spacing: -0.02em`.
- **Body and UI:** **Inter** (weights 400, 500, 600). Normal tracking, line-height 1.5.
- **Self-host both** as `woff2` inside the app bundle. No Google Fonts, no CDN (the app must work offline). Satoshi is distributed by Fontshare; **confirm its current license terms allow the way you bundle it** before shipping to the client. Fallback stack: `-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif`.
- **Money and measurements** use `font-variant-numeric: tabular-nums` so columns align.
- Inputs are **16px minimum** (prevents zoom on iOS).

| Role | Size / weight | Font |
|---|---|---|
| Page title | 28 / 700 | Satoshi |
| Section title | 20 / 700 | Satoshi |
| Total (hero number) | 36 / 700 | Satoshi, tabular |
| Body | 16 / 400 | Inter |
| Label | 13 / 500, `--muted` | Inter |
| Caption / helper | 13 / 400, `--muted` | Inter |

Sentence case everywhere. No ALL CAPS except the CANCELLED stamp on a bill.

---

## 4. Layout, spacing, shape

- 4px base grid. Common steps: 4, 8, 12, 16, 24, 32, 48.
- Mobile first. Content max-width **560px** for the wizard and forms, **960px** for lists and reports, centered.
- Minimum tap target **44×44px**. Inputs and buttons are **48px** tall.
- Radii: `--radius-sm` 8 (chips, small buttons), `--radius` 12 (inputs, buttons, cards), `--radius-lg` 16 (sheets, modals).
- Cards: `--surface` background, 1px `--rule` border, 16px padding, no shadow.
- Lists: rows separated by 1px `--rule`, no card per row.
- Safe-area padding on mobile (`env(safe-area-inset-*)`) for the sticky bottom bar.
- Navigation: **bottom tab bar on mobile** (Home, Sales, Customers, and Settings for admins), **left rail on desktop**. Active item is shown by `--fg` text and a filled icon, **not** by the accent.

---

## 5. The accent rule, applied to a POS

The accent is rare, so it works. **Use it for the single primary action on a screen and nowhere else.**

| Screen | The one accent element |
|---|---|
| Login | "Sign in" button |
| Home | "New sale" button |
| Wizard, each step | The "Continue" / "Save sale" button in the bottom bar |
| Payment step | "Payment received" (UPI) or "Save sale" (cash), whichever is the final action |
| Sale detail | "Collect balance" (only when a balance exists) |
| Customers | "Add customer" |
| Settings | "Save" on the form in view |

Everything else is neutral:
- Selected segmented option: `--fg` background with `--bg` text (inverted), unselected is `--surface`.
- Active tab, selected row, focus ring: `--fg` (2px outline, 2px offset). Not accent.
- Links in body text: `--fg` underlined.
- Progress: a thin `--fg` line, not accent.

**Status without extra colors.** Because there is no second accent, status is shown by shape and words:
- **Paid:** outlined badge, check icon, text "Paid".
- **Due:** filled `--fg` badge with `--bg` text, "Due ₹4,200" (it should draw the eye, so it is the heaviest badge).
- **Cancelled:** muted badge with strikethrough invoice number.

**One deliberate exception: `--danger`.** Used only for validation errors, failed saves and the confirm button of a destructive action (cancel sale, refund). Never decorative, never in badges, never as a status color. If the owner dislikes even this, it can be switched to `--fg` with an icon.

---

## 6. Components

**Button**
- Primary: `--accent` background, `--accent-contrast` text, 48px, radius 12, weight 600. One per screen.
- Secondary: transparent, 1px `--rule` border, `--fg` text.
- Ghost: no border, `--fg` text. For low-importance actions.
- Destructive confirm: 1px `--danger` border and `--danger` text. Filled only inside a confirmation sheet.
- Disabled: 40% opacity, no pointer events. Loading: label replaced by a small spinner, width unchanged.

**Input**
- 48px, `--surface` background, 1px `--rule` border, radius 12, 16px text.
- Label above (13px, `--muted`). Helper or error below (13px; error uses `--danger`).
- Focus: 2px `--fg` outline. No color change on the border.
- Numeric fields use `inputmode="decimal"` or `"numeric"`. Currency fields show the ₹ prefix inside the field.

**Segmented control**
- Full width, 44px, `--surface` track with 1px `--rule` border, selected segment inverted (`--fg`/`--bg`). Used for Full/Advance and Cash/UPI.

**Search field**
- Same as input with a leading search icon. Results appear in a list under it, each row 56px: name (500), phone (muted) right-aligned.

**List row**
- 56–64px, title left, value right. Chevron only when it navigates. Press state: `--surface` background.

**Bottom bar (wizard)**
- Fixed, `--bg` with a top 1px `--rule`, safe-area padding. Left: label "Total" and the amount (Satoshi 20/700, tabular). Right: the primary button.

**Bottom sheet (mobile) / dialog (desktop)**
- `--bg` background, radius-lg on top corners, 1px `--rule` border, a small grabber, scrim at 50% black. Used for confirmations, pickers, and add-customer.

**Badge**
- 24px high, radius 8, 13px/500. Variants per §5.

**Toast**
- Bottom of screen above the bar, `--fg` background and `--bg` text, radius 12, auto-dismiss 3s. One line.

**Empty state**
- Centered, a simple 1.5px-stroke line icon in `--muted`, one title line, one sentence, and at most one button.

**Skeleton**
- `--surface` blocks with a very slow opacity pulse. No shimmer gradient.

**Prescription grid (the signature component)**
- A 2-row × 4-column table: rows **Right (R)** and **Left (L)**, columns **SPH, CYL, AXIS, ADD**.
- Each cell is a 56px-tall numeric field with `−` / `+` steppers (0.25 step; axis steps by 1 or 5). Values are tabular, signed, two decimals (`+1.25`, `−0.75`).
- Column headers in `--muted` caps-free labels. Row labels are `R` and `L` in Satoshi 700.
- Under the grid: "Copy right to left" (ghost) and "Use last prescription" (ghost). "More details" is a collapsible row for PD, prism, base, vision, doctor, notes.
- Axis is disabled (and visibly blank) when CYL is 0.
- On narrow phones the grid stays 2×4; cells shrink, labels stay readable. Never scroll horizontally.

**Money display**
- Always `₹` + Indian digit grouping (`₹1,24,500.00`), tabular numerals. Zero decimals only when the paise are zero and the context is a summary.

---

## 7. Screen blueprints

**Login**
Centered card (max 360px) on `--bg`. App name and logo above. Two fields, one primary button. Error under the button in `--danger`. Nothing else.

**Home**
1. Top: shop name (switcher chevron only if the user has several shops), date.
2. A full-width primary **New sale** button (the one accent).
3. Two figures side by side in cards: "Today" (billed) and "Dues" (total outstanding). Tapping Dues opens the dues list.
4. "Recent sales" list: customer name, invoice number (muted), amount right, status badge.
5. A search field pinned above the list (invoice number, name, phone).

**Sale wizard** (full screen, back arrow top-left, step text "2 of 5" top-right, thin progress line)
1. **Customer:** big search field, results list, "Add new customer" row at the bottom (opens a sheet with name + phone only).
2. **Items:** a list of added items (name, details muted, price right). "Add item" opens a sheet: category chips → product list → price field (prefilled) → lens detail chips (type, index, coating) when it's a lens → qty stepper. Discount row below the list (amount or %).
3. **Prescription:** the grid. Skipped automatically if no item requires it, but always reachable via a "Add prescription" row.
4. **Payment:** segmented Full/Advance, segmented Cash/UPI, amount field, live "Balance after this payment" line. For UPI, the QR panel (§9) appears below.
5. **Done:** a short confirmation ("Sale saved"), invoice number, three actions: **Print / Save PDF** (secondary), **Share on WhatsApp** (secondary), **New sale** (primary, the one accent).

**Sale detail**
Header: invoice number, date, status badge. Then customer, items, prescription (compact grid, read-only), payments timeline (date, method, amount), and a totals block. Bottom bar: "Collect balance" (primary) when a balance exists, "Print" (secondary).

**Customers**
Search at top, list below (name, phone, Due badge if any). Detail: contact block, dues, tabs **Sales** and **Prescriptions**, "Add prescription" and "New sale" actions.

**Reports**
Date picker (default today), segmented shop filter for admins, then a list of figures: sales count, billed, cash, UPI, refunds, dues collected. Plain rows, no charts in v1.

**Settings (admin)**
A simple list of sections (Shops, Users, Catalog, Branding, Tax & invoice, Backup, Audit log). Each opens a single-column form with one primary Save button at the bottom. A live preview card on the Branding screen.

---

## 8. Invoice and print

- The invoice is **always white paper with black text**, regardless of app theme.
- The shop's chosen invoice accent is used **once**: a short rule under the shop name, or the document title, not both.
- Typography: Satoshi for shop name and total, Inter for the rest, tabular numerals in the table.
- Table: no cell borders, hairline row separators, right-aligned numbers.
- Layout order is defined in AGENT.md §11. GST elements appear only when the sale has `gst_applied`.
- The CANCELLED stamp is large, `#0a0a0b` at 12% opacity, diagonal, with no accent.
- Print CSS hides all app chrome. A4 and 80mm layouts must both be checked.

---

## 9. UPI QR panel

- A square white tile (`#ffffff`, 16px padding, radius 16) holding the QR in pure black. **Always white and black, even in dark mode**, so every UPI app scans it.
- Above the QR: payee name (shop's `upi_payee_name`) and the **amount in Satoshi 36/700**.
- Below: the UPI ID in `--muted` and one line: "Ask the customer to scan, then confirm below."
- Primary action under it: **Payment received** (the one accent).
- Secondary: "Change amount". If there is no UPI ID on the shop: a neutral message and, for admins only, a link to Settings.
- Brightness: show the panel at full width on phones so it scans from a distance.

## 10. v2 changes

- UI v2 uses zero-radius controls, shared `Page` containers, a five-item navigation model, and a four-step sale wizard with a readable phone invoice preview.

---

## 10. Motion

- Only opacity and small transforms, **120–180ms**, ease-out.
- Step transitions in the wizard: a short horizontal slide (16px) with fade.
- Sheets slide up. Toasts fade.
- Respect `prefers-reduced-motion`: no transforms, only instant or fade changes.
- No bouncing, no confetti, no animated numbers.

---

## 11. Voice and microcopy

Plain international English. Short declarative sentences. No emoji. No exclamation marks. No jargon.

| Situation | Write | Not |
|---|---|---|
| Save success | "Sale saved." | "Awesome! Your sale was created successfully!" |
| Offline | "No connection. Your sale is saved on this device." | "Oops! You're offline." |
| Validation | "Enter the axis. It is required when CYL is set." | "Invalid input." |
| Empty customers | "No customers yet. Add the first one." | "Nothing to see here!" |
| Destructive | "Cancel invoice SHOP1/26-27/0042? This cannot be undone." | "Are you sure??" |
| Permission | "You don't have access to this page." | "403 Forbidden" |

Button labels are verbs: "New sale", "Continue", "Save sale", "Collect balance", "Payment received".

---

## 12. Accessibility and states

- Contrast: all text meets WCAG AA in both modes; the accent chosen in Settings is validated against **both** `--bg` values and against its own `--accent-contrast`. Block saving if it fails.
- Every interactive element has a visible `--fg` focus outline and a text or aria label.
- Don't rely on color alone (the status system in §5 already doesn't).
- Every list has loading (skeleton), empty and error states. Every form shows inline errors next to the field and moves focus to the first error.
- Keyboard: Enter submits, Esc closes sheets, tab order follows visual order.
- Text can scale to 130% without breaking layouts.

---

## 13. Branding settings (what the owner can change)

| Setting | Behavior |
|---|---|
| App name | Shown on login, top bar and as the PWA name |
| Logo | Shown on login and invoices; stored as a small data URL (see AGENT.md) |
| Accent color | Changes `--accent` and derives `--accent-contrast` automatically; light and dark values are derived from one picked color with a lightness adjustment; contrast check enforced |
| Default mode | Auto, Light or Dark |
| Per-shop invoice accent, header, footer, terms, paper size | Per AGENT.md §11 |

Not customizable (by design): fonts, neutrals, radii, shadows. Restraint is the product. This replaces the font and corner-style options listed in the Phase 3 prompt.

---

## 14. Don't

- No gradients, shadows, glow, blur, or glassmorphism.
- No second accent color, and no accent on more than one element per screen.
- No colored status chips (green, amber, red).
- No emoji in the interface.
- No illustrations or stock imagery. Line icons only (one icon set, 1.5px stroke, e.g. Lucide).
- No hex values in components.
- No hover-only controls.
- No tiny text under 13px, and no inputs under 16px.
- No decorative animation.

---

## 15. Acceptance checklist (use it to review any screen)

- [ ] Exactly one accent element on the screen, and it is the primary action
- [ ] Works in light and dark, and with a custom accent
- [ ] All colors come from tokens, nothing hard-coded
- [ ] Headings in Satoshi, body in Inter, money in tabular numerals
- [ ] Tap targets are at least 44px; inputs are 16px or larger
- [ ] Loading, empty and error states exist
- [ ] Reaches the goal in as few taps as possible, with defaults filled
- [ ] Text follows §11 (plain, short, no emoji, no exclamation marks)
- [ ] QR is black on white in both modes; invoice prints white with black text
- [ ] Looks the same quality on a 360px phone and a desktop
