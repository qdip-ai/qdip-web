# Private accounting

The ledger is the costs tab of the owner panel: `https://qdip.ai/panel?view=costs`. It accepts only the existing verified QDIP Web session whose verified project/organization role is `qdip_pixel`. An invalid session or a user without this role never receives ledger contents.

Configure the non-public runtime variable on the existing qdip-web service:

- `QDIP_ACCOUNTING_LEDGER`: JSON containing `asOf` (ISO date), `products` (unique names), and `entries` (unique record IDs). Each entry has `id`, `provider`, `label`, `period`, `currency` (USD, PLN or EUR), integer `amountMinor` (cents/grosz), `kind` (paid, accrued, projected or tariff), `product` (one exact product name or null for shared/unallocated cost), and optional `note`.

Update the runtime JSON when new authoritative records are received; preserve historical paid invoices, replace snapshots for the same current period, and never book a tariff or forecast as a payment. Do not copy invoice URLs, financial data, or actual variable values into GitHub or client-side variables. The page shows the snapshot date of the invoices, and sums each currency and record kind separately. Existing sessions issued before the role was supported must be renewed by signing in again. The repository does not run a billing sync or provision new services.

## Costs added in the panel

The owner adds costs on the costs tab: once, or every month from a first payment date. They are kept in `costs.json` on the existing volume of the gez service. The server reads and writes it at `https://gez.qdip.ai/_costs` with the owner's own session cookie, checked like the visit marks below: no separate secret. The variable above stays the read-only source of invoices. A monthly cost is stored as a rule and its payments are worked out when the page is read, so there is no scheduled job. Each change is written as a new file that is swapped in; when the file cannot be read, the page says so and nothing is written. The qdip-web service must stay at one replica.

The tab has three views: months (default), years (`by=year`) and everything (`by=all`). A paid record counts in the month and year where its `period` starts, so an invoice for a range is not divided. A period without a date is listed under "Без дати". Current charges and subscription prices are not payments and are shown only in the third view.

Illustrative schema only (no real data):

```json
{
  "asOf": "2026-01-01",
  "products": ["Example product"],
  "entries": [
    {
      "id": "test-invoice",
      "provider": "Example provider",
      "label": "Paid invoice",
      "period": "2026-01",
      "currency": "USD",
      "amountMinor": 100,
      "kind": "paid",
      "product": "Example product"
    }
  ]
}
```

## Owner panel

`https://qdip.ai/panel` shows the visit statistics of the QDIP sites under the same access rule (`src/lib/owner-access.ts`), with the ledger as its second tab. The server reads `https://gez.qdip.ai/_marks` with the owner's own session cookie; gez asks `/api/owner-access` whether that session is the owner's. No separate secret. Marks hold a time, a site name, a page language, a time zone and an event name; no IP addresses, cookies or visitor ids.
