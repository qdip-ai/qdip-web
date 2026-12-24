# Funnel measurement

Measure behavior needed to validate the buyer journey, not vanity traffic.

1. Public homepage visit.
2. Demo section reached.
3. Working demo opened (Resource Allocation, Supply Network Optimization or GTM Lab).
4. Decision intake opened.
5. Decision intake successfully submitted.

Primary diagnostic ratios:

- demo opens / homepage sessions
- decision-intake opens / demo explorers
- successful submissions / decision-intake opens

Do not send decision descriptions, names, email addresses or organization-specific constraints to analytics. Business qualification belongs in the submitted intake, not in behavioral analytics.

## QDIP Website advertising measurement

The production marketing host uses Meta Pixel dataset `1697076251827715` for standard `Lead` events. Only a new decision inquiry successfully delivered by the intake API, with explicit optional advertising measurement consent, is eligible. The SDK is loaded after the form is replaced by the success state. No form fields or customer contact data are provided to Meta; automatic configuration is disabled. Browser measurement may be blocked by privacy settings or unavailable consent, so it is not the source of truth for delivered inquiries or qualified leads. ServiceOps, Studio, Observatory and preview hosts are excluded. There is no PageView, automatic event or CAPI integration in this change.
