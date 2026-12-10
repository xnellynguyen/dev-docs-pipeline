# Shared documentation pipeline updates

## 2026-12-10 - separate engine from the reading library

- Extracted the implementation into private `xnellynguyen/dev-docs-pipeline` from `docs-resources` commit `1d7335d6965b3f49eff6d6128b692d7a2bd1f1f5`.
- Moved source registration, document catalogs, and processing checkpoints into this engine's `registry.json` and `projects/` directories.
- Added separate repository-scoped publication access to the learning library. Google federation now trusts the new engine repository and its workflow.
- Documentation-only source pushes advance checkpoints without an AI call or another setup chapter.
- Preserved the single 00:15 America/New_York schedule and the existing source checkpoints.
- Updated source-project pointers and reusable personal defaults to the new location.
- Local checks: 13 Node tests and one Python PDF-rendering test pass, including separation of library content from machine metadata.
- New-repository verification: [48593224245](https://github.com/xnellynguyen/dev-docs-pipeline/actions/runs/48593224245) successfully processed both registered projects and advanced documentation-only checkpoints without new learning chapters.
- Consolidated four overlapping setup entries into two notes, retaining their original dates, code releases, and source snapshots. The separate library now has 12 tracked files and three logical documents; the original 11-page study guide remains byte-for-byte unchanged.
- Retired the old library-hosted source keys, Actions secrets, and Google federation trust. Only the new engine retains scheduler access.
- Final cutover check: [48595676986](https://github.com/xnellynguyen/dev-docs-pipeline/actions/runs/48595676986) passed all checks and processed both projects successfully after the old access was removed. The reading library remained at 12 files with no repeated setup chapters.

## 2026-12-10 - centralized pipeline and learning journal

- Moved the reusable implementation into this private repository, adapted from NellyHub's README automation.
- Registered `fixed-income-risk-research` and `nellyhub`, preserving NellyHub's existing source checkpoint and changelog history.
- Scheduled one end-of-day catch-up at 00:15 America/New_York; unchanged repositories skip the model call.
- Added source-specific SSH deploy keys and a dedicated short-lived Google inference identity. Retired NellyHub's redundant README-only cloud identity and provider after successful migration.
- Removed NellyHub's superseded README workflow, helper, helper tests, checkpoint, and setup document. Preserved deployment workflows and app-journal publishing.
- Added dated, code-versioned learning Markdown/PDF entries, per-project contents pages, PDF contents/bookmarks, source links, and append-only logs.
- Published the 11-page fixed-income study guide for code v1.0.0 / `9b8a593`, dated 2026-12-10, as a separate curated edition.
- Added guards against invented commits, unauthorized document paths, truncated model output, large unintended README reductions, secret/data ingestion, stored notebook outputs, and symlink escapes.
- Preserved manual source documentation during documentation-only batches and separated root-project scope from child-component limitations.
- Installed a reusable Codex workflow and the user's standing default for new published development repositories. Registration is idempotent; duplicate per-repository schedulers are unnecessary.

### Executed verification

- 12 Node tests and one Python PDF-rendering test pass.
- Curated guide: 11 pages and 11 PDF bookmarks; rendered pages visually inspected.
- Reusable workflow instructions pass the skill validator.
- First successful fixed-income run: [48581198975](https://github.com/xnellynguyen/docs-resources/actions/runs/48581198975).
- First successful NellyHub migration run: [48581667779](https://github.com/xnellynguyen/docs-resources/actions/runs/48581667779).
- Successful combined run, including unchanged-source skipping and manual-document preservation: [48583969495](https://github.com/xnellynguyen/docs-resources/actions/runs/48583969495).

Model-generated explanations remain reviewable and can be incomplete. Test success verifies pipeline behavior, not all factual claims in every generated document or any application deployment.
