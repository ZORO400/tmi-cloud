# Instructions for coding agents working on TMI

Read `MASTER_BUILD_BRIEF.md` and `README.md` before making changes.

- Work in the existing Turtle Marketing Intelligence repository; inspect all files and git status first.
- Preserve existing work. Do not delete or recreate the repository.
- Treat the current code as a starter, not production-ready software.
- Prioritise security, agency tenant isolation, file privacy and data integrity over visual polish.
- Never expose service-role keys, secrets, passwords or private data in source code, commits, logs or browser storage.
- Do not use GitHub Pages as the production backend. It may only serve a static frontend.
- Do not claim authentication, uploads, database sync, integrations or deployment work unless tested end-to-end.
- Use synthetic data for development. Do not commit Turtle or agency business data.
- Add tests for permissions, RLS, uploads, parsing, calculations and custom date ranges.
- Keep raw source files immutable and maintain revision/audit history.
- Distinguish agency-reported, platform-attributed and Turtle-verified metrics.
- Do not fabricate daily data from weekly/monthly aggregates.
- Document migrations, environment variables, setup, tests and rollback steps.
- Do not deploy to production, invite agencies or change production data without explicit user approval.
- Follow the UI direction in `MASTER_BUILD_BRIEF.md`; create an original Turtle design inspired by the supplied Nixtio reference.
