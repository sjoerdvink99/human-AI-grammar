# Team Retrospective — Sprint 42

What went well: pairing sessions helped the two new engineers ramp up quickly; the design review for self-serve onboarding was thorough and ended with clear decisions.

What did not go well: we lost about two days to flaky end-to-end tests; the local environment broke for three people after the Postgres upgrade; on-call was noisy with 23 pages, of which 15 were non-actionable.

Ideas: create a flaky-test quarantine lane in CI; write an upgrade note whenever we bump infrastructure versions; review alert thresholds as part of the reliability work.

Decisions: Sam will own the flaky test quarantine. We will review on-call noise every sprint.
