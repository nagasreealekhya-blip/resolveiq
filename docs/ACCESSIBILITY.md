# Accessibility

Status: **automated evidence green; manual screen-reader review still pending.**

## Verified automatically
- **axe-core (WCAG 2.x A/AA tags)** in `tests/e2e/a11y.spec.ts`: the public auth pages (`/login`, `/register`, `/forgot-password`, `/reset-password`) and 14 authenticated routes, run in the Chromium/Firefox/WebKit matrix in CI. Zero violations at the time of writing.
- **Keyboard-only flows** (`tests/e2e/ux.spec.ts`): sign in, sidebar navigation and incident search without a mouse; a dialog moves focus in, traps Tab, closes on Escape and restores focus to the trigger. WebKit's Tab-to-links behaviour is a documented Safari platform setting, so that single case is skipped on WebKit.
- **Responsive overflow** at 375 / 768 / 1280 px across the three browsers.
- **Responsive screenshots** for dashboard, incidents and knowledge base at 375 / 768 / 1280: `docs/screenshots/responsive/` (regenerate with `node scripts/screenshots-responsive.mjs` while the app runs).
- **Cross-browser screenshots** (`tests/e2e/visual.spec.ts`): dashboard, incidents and knowledge base at 375 / 768 / 1280 in every browser project; the PNGs are attached under `test-results/` (gitignored) so all browsers are covered without committing binary blobs.
- **Primitives** (`apps/web/components/ui.tsx`): `Modal` is `role="dialog"` with `aria-modal` and `aria-labelledby`; `Field` binds one label to its control and announces errors through `aria-describedby` + `role="alert"`; toasts use `aria-live="polite"`; spinners expose `role="status"`.

## Fixed in the 2026-12-19 pass
- `Button` now forwards extra props, so ARIA labels are no longer dropped.
- CRUD tables have a screen-reader caption and `scope="col"` headers.
- Row actions are named per record ("Edit VPN policy" instead of "Edit").
- Form submit errors render inside the dialog instead of behind its overlay.
- The relationship-selector error is announced with `role="alert"`.

## 2026-12-20 extended coverage and fixes
- `a11y.spec.ts` now also scans the manager, agent and employee role pages, `/admin/dashboard`, `/admin/settings`, `/infrastructure`, `/ai-risk`, `/service-scorecards`, `/incidents/new`, `/my-incidents`, `/`, and the incident + KB article **detail** pages (detail ids resolved through the API with the session cookie, because KB articles expand inline and have no list link). **8/8 specs pass in Chromium.**
- Real issues found and fixed by the extended run:
  - `text-slate-500` on the slate-100 app background was **4.34:1** (just under 4.5) -> `text-slate-600 dark:text-slate-400` across the web app.
  - `text-slate-400` on white cards was **2.56:1** -> `text-slate-500` on light surfaces. The sidebar (dark background) keeps `text-slate-400`, which is correct there.
  - The unread-notifications badge was **3.05:1** (`bg-red-500` with inherited light text) -> `bg-red-600 text-white`.
  - Incident detail had **critical** unlabeled controls: the attachment file input and the priority/category selects now have accessible names.

## 2026-12-20 mobile accessible-name fix
- The command-palette trigger hid its text below the `sm` breakpoint while its icon is `aria-hidden`, so on mobile-width screens the button had **no accessible name** (axe at desktop widths cannot see it). The text now always renders ("Search"); the `Ctrl K` hint stays desktop-only.
- Found by the E2E matrix, not by an axe scan: nine 375 px tests (chromium/firefox/webkit) failed waiting for `getByRole("button", { name: /search/i })`. After the fix the nine mobile tests pass on all three browsers.

## Known gaps
- No manual screen-reader review (NVDA/VoiceOver) and no full WCAG 2.2 AA audit.
- Several admin surfaces still use the generic CRUD form rather than a task-specific form (roles has a grouped permission picker, users assigns roles with a checkbox group, and SLA now has bespoke grouped policy/holiday forms; teams/categories/priorities remain generic).
- axe cannot catch focus-order, reading-order or announcement-quality problems; those need the manual review above.

## 2026-12-19 admin-form pass
- `/admin/sla` is now bespoke instead of the generic CRUD form: grouped fieldsets (Basics / Targets / Applies to), help text for business-hours semantics, inline validation (required name, whole-number minutes, resolution ≥ response), per-record row action names and confirm-on-delete for both policies and holidays.
- The audit-log table's horizontally scrollable region is keyboard-focusable and named (`role="region"`, `aria-label`, `tabIndex=0`) after Firefox's axe flagged `scrollable-region-focusable`; the table also gained a caption and `scope="col"` headers.
- `Card` now forwards extra props (the same class of fix as `Button`), so ARIA attributes are no longer dropped.
- `a11y.spec.ts` now also scans the admin back-office routes (SLA, roles, teams, categories, priorities, permissions, service catalog, audit logs), with an explicit 180s budget for the many-page scans.

## Manual review checklist (pending - needs a human session)

Automated scans cannot judge focus order, reading order or announcement quality.
Run this on a dev/demo database with the app in Chromium, Firefox and WebKit:

1. **Keyboard only** (no mouse), per route: Tab through every control in order, Shift+Tab back,
   activate links/buttons with Enter/Space, close dialogs with Escape, and confirm focus returns
   to the trigger. No focus may be trapped outside a dialog or lost to the page body.
2. **Screen reader (NVDA on Windows / VoiceOver on macOS)** on `/login`, `/dashboard`,
   incident detail, `/admin/users` and `/admin/sla`: every field announces its name, required
   state and error; tables announce captions and headers; status changes are announced.
3. **Zoom 200% and 375 px**: no horizontal overflow, no clipped content.
4. Log every issue with route, browser, severity (critical/serious/moderate/minor) below; fix
   critical/serious before claiming WCAG 2.2 AA.

Routes to cover: the public auth pages plus all authenticated routes exercised by
`a11y.spec.ts` (dashboard, incidents list/detail/create, my-incidents, knowledge base
list/detail, service requests, service catalog, problems, changes, assets, risks,
infrastructure, ai-risk, scorecards, analytics, notifications, profile, settings, and the
admin/manager/agent/employee dashboards).

## Manual review log

_(empty - no manual review executed yet)_

## Reproduce
Start the API and web app, then:

```powershell
corepack pnpm --filter @apps/web exec playwright test --config ../../playwright.config.ts tests/e2e/a11y.spec.ts tests/e2e/ux.spec.ts
```
