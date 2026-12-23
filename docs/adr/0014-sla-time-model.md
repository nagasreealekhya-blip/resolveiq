# ADR 0014: SLA clocks use configurable business hours and holidays

- Status: Accepted
- Date: 2026-12-22

## Context
SLA response/resolution deadlines must reflect when a support organisation actually works.
A naive wall-clock deadline treats nights, weekends and public holidays as working time and
understates compliance. Regions differ in working hours and holidays.

## Decision
- Business hours default to Mon-Fri 09:00-18:00 in the server timezone (`TZ`), configurable
  through `SLA_REGION` and the policy's `businessHoursOnly`/`timezone` fields.
- Holidays are modelled (`Holiday` model, `/sla/holidays` CRUD, seeded regional dates) and the
  business-minutes calculation skips weekends and configured holidays.
- Policy resolution is an explicit ordered fallback chain (priority → category → default); each
  step is awaited in order because a Promise object is always truthy and an un-awaited chain
  silently picks the wrong policy.
- Deadlines are recalculated on incident changes (`/sla/recalculate/:incidentId`), and a
  scheduled sweep records breaches; the sweep is guarded by a PostgreSQL advisory lock so it is
  single-instance safe when several API instances run.

## Consequences
- Compliance numbers depend on the configured timezone and holiday list; changing them changes
  historical-looking metrics for future calculations only.
- Holiday keys are local-date strings, so the calculation and the stored holiday must use the
  same timezone.
- The advisory lock makes the sweep safe across instances without a separate scheduler service.
