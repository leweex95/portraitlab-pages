# PortraitLab Pages agent instructions

Follow the complete specification at `../DEVELOPMENT_PLAN.md` and the shared project ledger at `../portraitlab/TASKS.md`. The private backend's `AGENTS.md`, `PROGRESS.md`, `DECISIONS.md`, `BLOCKERS.md`, and `TEST_REPORT.md` govern the complete two-repository project.

Keep this repository independently buildable and safe to publish. Never add API tokens, OAuth client secrets, runner credentials, private user/image data, or backend operational secrets. The deployed site is public; server-side authentication must remain in the Worker. Do not claim functionality or deployment until its task acceptance criteria are verified. Run tests/build/lint, review this repo's diff, commit verified work, then update the shared project ledger in the private repo.
