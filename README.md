# Development documentation pipeline

The reusable engine for Nelly's project documentation and learning journal. This private repository contains the automation; the private [docs-resources library](https://github.com/xnellynguyen/docs-resources) contains the documents people read.

## Table of contents

1. [What runs](#what-runs)
2. [Register a development repository](#register-a-development-repository)
3. [Repository layout](#repository-layout)
4. [Access and publication](#access-and-publication)
5. [Checks and recovery](#checks-and-recovery)
6. [Pipeline update log](CHANGELOG.md)

## What runs

One [GitHub Actions workflow](.github/workflows/documentation-eod.yml) runs daily at **00:15 America/New_York**, after the previous day ends. It checks each registered default branch (`main` or `master` as configured) for unprocessed source commits. Scheduled document editions use the completed day's date; a manual run uses the current Eastern date. GitHub may queue scheduled jobs.

- No source changes: skip the model call and publication.
- Documentation-only changes: advance the private checkpoint without an AI call or another learning chapter. This prevents setup edits from cluttering the journal.
- Code changes: update the root README, append significant SHA-linked changes, and maintain only explicitly allowed technical Markdown documents. Publish one dated learning chapter in Markdown and PDF, with its own contents, code release, and exact source commit.
- Preserve the user's manual prose, mathematical assumptions, curated study guides, and earlier substantive learning editions. The model cannot edit application code, workflow files, agent instructions, or registration settings.

The source README remains application-wide; a child service's restrictions must not be generalized to the whole app. Large unintended reductions of established guides fail validation. Common credentials, raw records/data, exports, binary assets, and stored notebook outputs are excluded from model evidence. Code is read, not executed.

## Register a development repository

Clone this repository using your authenticated GitHub account, then run:

```sh
python automation/register.py xnellynguyen/new-development-repo
```

Optionally maintain additional existing technical documents:

```sh
python automation/register.py xnellynguyen/new-development-repo --doc docs/architecture.md --doc docs/usage.md
```

The installer checks ownership and privacy, creates a source-specific deploy key, stores its private half as an Actions secret **here**, and adds private processing metadata under `projects/`. A repeat registration is a no-op when the key and secret are intact. No source-repo scheduler or helper copy is installed. The project contents page appears in the learning library when its first substantive document is published.

Run now, or wait for the daily schedule:

```sh
gh workflow run documentation-eod.yml --repo xnellynguyen/dev-docs-pipeline -f repository=xnellynguyen/new-development-repo
```

Leave the repository filter blank to process every registered source. The reusable Codex workflow applies this setup by default to new published development repos.

## Repository layout

| Location | Purpose |
|---|---|
| `automation/` | AI generation, validation, PDF rendering, registration, and tests |
| `.github/workflows/` | The single daily scheduler |
| `registry.json` | Source branches, documentation allowlists, public key IDs, and secret names |
| `projects/<repo>/documents.json` | Catalog and date/code provenance used to build contents pages |
| `projects/<repo>/.pipeline-state.json` | Last processed source commit, preventing duplicate work |

The separate learning library contains project README contents pages, readable update logs, and Markdown/PDF learning documents. It contains no scheduler, AI implementation, registration file, catalog JSON, or processing checkpoints.

## Access and publication

Source-specific SSH deploy keys permit writes only to the assigned source repositories. A separate deploy key permits publishing documents to docs-resources. The engine's own `GITHUB_TOKEN` updates its catalogs and checkpoints. Private keys remain Actions secrets and are never committed or printed. A source key may not be reused for another repository.

Google authentication uses short-lived GitHub OIDC credentials with the dedicated `dev-documentation` service account in `nellyhub-trail-58155`. Its existing custom role grants only Vertex AI prediction and service usage. Federation is restricted to this repository's numeric ID, this workflow, and `main`; it does not grant deployment, database, or secret-store access. No AI API key or long-lived Google key is stored here. Model usage is billed to the existing Google Cloud project. The compatible default is `gemini-3.1-flash-lite`; override repository variable `DOCUMENTATION_AI_MODEL` if needed.

Writes use normal fast-forward pushes, never force-pushes. The engine publishes the learning library before committing its new checkpoint. Concurrent human pushes fail safely and can be retried from the unchanged checkpoint. A history rewrite fails its ancestry check and requires an explicit baseline decision.

Model output is code-based educational material, not proof of personal mastery, successful tests, live deployments, market forecasts, or trading performance. Evidence is bounded and can omit details; documents remain reviewable in Git history.

## Checks and recovery

```sh
python -m pip install -r automation/requirements.txt
node --test automation/core.test.mjs
python -m unittest discover -s automation -p 'test_*.py' -v
```

The daily workflow runs these checks before processing sources. Invalid/incomplete model output, PDF-rendering failure, unauthorized document paths, or push conflicts do not advance the published checkpoint. Keep existing changelog text and deduplicate entries by full source SHA. The initial run covers at most the latest 60 commits; catch-up metadata thereafter uses the checkpoint. No arbitrary 24-hour timestamp cutoff drops old-dated pushes.

This implementation was extracted from `docs-resources` and originally adapted from NellyHub's README generator. Application deployment and app-specific journal publishing remain in the development repositories and are separate from this engine.
