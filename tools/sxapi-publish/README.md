# SXAPI result publisher candidate

This is the source-controlled FeeJ/SXBOT publish boundary. It is intentionally
small and callback-based so a transport adapter cannot hide a second writer.
The production volume currently contains an older standalone poller outside
Git. This package is the candidate source for the next handover.

## Safety contract

- Result events only. The body has no payout, credit, transfer, or settlement command.
- A stable `source_event_id` is derived from `(source_draw_id, CODE)`, so retries
  reuse one identity.
- Existing identical results are read back as `delivered`. A conflicting or
  different event is `held` and is never overwritten.
- A POST exception is `pending` and is never retried in the same call.
- Markets 72 and 74 require a fresh, exact, read-only settlement snapshot with
  `state=clear`, `payment_authorized=false`, no settlement flags, and no result.
  `unknown`, `hold`, `handled`, stale, mismatched, or incomplete evidence fails closed.

The adapter must call the existing SXAPI read endpoints and the private hold
reader, then perform a readback by draw ID before reporting `delivered`. The
candidate does not contain keys, registry workbooks, customer data, or runtime
journal files.

Production deployment still requires a verified uninterrupted writer handover.
Until that handover exists, the current writer must remain untouched.

For Extra and TV pass the independently verified upstream trading date in
`source_business_date`. The caller must derive it from dated market evidence.
Do not substitute the system clock or copy the SXAPI row date. A missing or
different value holds the draw even if the settlement snapshot is clear.
Review multiple result versions without publishing. Never retry an ambiguous
receipt until the live event history and settlement status have been reconciled.
