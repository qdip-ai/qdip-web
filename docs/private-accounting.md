# Private accounting

The site route is `https://qdip.ai/accounting`. It accepts only the existing verified QDIP Web session whose subject exactly matches `QDIP_ACCOUNTING_OWNER_SUB`. A missing owner, an invalid session, or another user never receives ledger contents.

Configure the two non-public runtime variables on the existing qdip-web service:

- `QDIP_ACCOUNTING_OWNER_SUB`: the owner's immutable Zitadel subject, obtained from their authenticated identity.
- `QDIP_ACCOUNTING_LEDGER`: JSON containing `asOf` (ISO date), `products` (unique names), and `entries` (unique record IDs). Each entry has `id`, `provider`, `label`, `period`, `currency` (USD, PLN or EUR), integer `amountMinor` (cents/grosz), `kind` (paid, accrued, projected or tariff), `product` (one exact product name or null for shared/unallocated cost), and optional `note`.

Update the runtime JSON when new authoritative records are received; preserve historical paid invoices, replace snapshots for the same current period, and never book a tariff or forecast as a payment. Do not copy invoice URLs, owner IDs, financial data, or actual variable values into GitHub or client-side variables. The page shows the snapshot date, and sums each currency and record kind separately. The repository does not run a billing sync or provision new services.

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
