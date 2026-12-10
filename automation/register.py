"""Register one owned development repo with the shared documentation workflow.

No workflow or AI helper is copied into the development repository.
GitHub CLI must be authenticated as the resources repository's owner.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile


def run(args, *, cwd=None, text=None):
    return subprocess.run(args, cwd=cwd, input=text, text=True, capture_output=True, check=True).stdout.strip()


def api(endpoint, payload=None):
    args = ["gh", "api", endpoint]
    if payload is not None:
        args += ["--method", "POST", "--input", "-"]
    return json.loads(run(args, text=json.dumps(payload) if payload is not None else None))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("repository", help="owner/development-repository")
    parser.add_argument("--doc", action="append", default=[], help="Existing Markdown document to maintain, besides root README/changelog")
    parser.add_argument("--stage-only", action="store_true", help="Prepare registration without committing/pushing (initial setup)")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    registry_path = root / "registry.json"
    registry = json.loads(registry_path.read_text(encoding="utf-8"))
    owner = registry["owner"]
    if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", args.repository):
        raise ValueError("Expected owner/repository")
    if args.repository.split("/")[0] != owner or args.repository in (f"{owner}/docs-resources", f"{owner}/dev-docs-pipeline"):
        raise ValueError("Register only your own development repositories; not the resources repo itself")
    for doc in args.doc:
        if not re.fullmatch(r"[A-Za-z0-9_.\/-]+\.md", doc) or doc.startswith("/") or ".." in doc.split("/") or doc in ("README.md", "CHANGELOG.md") or re.search(r"(^|/)AGENTS\.md$", doc, re.I):
            raise ValueError("Invalid source documentation path")
    if len(args.doc) > 12:
        raise ValueError("At most 12 additional source documents")
    login = api("user")["login"]
    if login != owner:
        raise ValueError("GitHub CLI is signed in as a different account")
    resources_repo = registry["resourcesRepository"]
    pipeline_repo = registry["pipelineRepository"]
    resources = api(f"repos/{resources_repo}")
    pipeline = api(f"repos/{pipeline_repo}")
    if not resources["private"] or not pipeline["private"]:
        raise ValueError("Both the learning library and pipeline repository must remain private")
    if not args.stage_only:
        if run(["git", "status", "--porcelain"], cwd=root):
            raise ValueError("Pipeline checkout has uncommitted work")
        run(["git", "pull", "--ff-only", "origin", "main"], cwd=root)
        registry = json.loads(registry_path.read_text(encoding="utf-8"))
    source = api(f"repos/{args.repository}")
    if source["owner"]["login"] != owner or not source["permissions"].get("admin"):
        raise ValueError("Source repository must be owned/administered by you")
    branch = source["default_branch"]
    tree = api(f"repos/{args.repository}/git/trees/{branch}?recursive=1")
    paths = {item["path"] for item in tree["tree"]}
    if any(doc not in paths for doc in args.doc):
        raise ValueError("Every --doc must name an existing tracked document")
    existing = next((s for s in registry["sources"] if s["repository"] == args.repository), None)
    if existing:
        secrets = json.loads(run(["gh", "secret", "list", "--repo", pipeline_repo, "--json", "name"]))
        keys = api(f"repos/{args.repository}/keys")
        if existing["secret"] not in {s["name"] for s in secrets} or existing["deployKeyId"] not in {k["id"] for k in keys}:
            raise ValueError("Existing registration has a missing key or secret; repair explicitly instead of silently rotating credentials")
        print(f"Already registered: {args.repository}")
        return
    digest = hashlib.sha256(args.repository.encode()).hexdigest()[:8].upper()
    slug = re.sub(r"[^A-Za-z0-9]", "_", source["name"]).upper()
    secret_name = f"DOCS_SOURCE_{slug}_{digest}"
    temporary = root / ".work"
    temporary.mkdir(exist_ok=True)
    key_id = None
    with tempfile.TemporaryDirectory(prefix="registration-", dir=temporary) as tmp:
        private = Path(tmp) / "deploy-key"
        run(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", str(private), "-C", f"dev-docs-pipeline:{args.repository}"])
        public = private.with_suffix(".pub").read_text(encoding="utf-8").strip()
        key = api(f"repos/{args.repository}/keys", {"title": "dev-docs-pipeline documentation engine", "key": public, "read_only": False})
        key_id = key["id"]
        try:
            run(["gh", "secret", "set", secret_name, "--repo", pipeline_repo], text=private.read_text(encoding="utf-8"))
        except Exception:
            run(["gh", "api", "--method", "DELETE", f"repos/{args.repository}/keys/{key_id}"])
            raise
    registration = {"repository": args.repository, "branch": branch, "secret": secret_name,
                    "deployKeyId": key_id, "documentation": args.doc}
    registry["sources"].append(registration)
    registry_path.write_text(json.dumps(registry, indent=2) + "\n", encoding="utf-8", newline="\n")
    folder = root / "projects" / source["name"]
    folder.mkdir(parents=True,exist_ok=True)
    manifest = folder / "documents.json"
    if not manifest.exists():
        manifest.write_text(json.dumps({"repository": args.repository, "documents": []}, indent=2) + "\n", encoding="utf-8", newline="\n")
    # Preserve an existing NellyHub checkpoint instead of reseeding and duplicating its history.
    if ".github/readme-state.json" in paths and not (folder / ".pipeline-state.json").exists():
        import base64
        legacy = api(f"repos/{args.repository}/contents/.github/readme-state.json")
        state = json.loads(base64.b64decode(legacy["content"]))
        checkpoint = state.get("lastSourceCommit", "")
        if not re.fullmatch(r"[a-f0-9]{40}", checkpoint):
            raise ValueError("Invalid legacy checkpoint")
        comparison = api(f"repos/{args.repository}/compare/{checkpoint}...{branch}")
        if comparison["status"] not in ("ahead", "identical"):
            raise ValueError("Legacy checkpoint is not an ancestor")
        (folder / ".pipeline-state.json").write_text(json.dumps({"lastSourceCommit": checkpoint}, indent=2) + "\n", encoding="utf-8", newline="\n")
    if not args.stage_only:
        run(["git", "add", "--", "registry.json", f"projects/{source['name']}"], cwd=root)
        run(["git", "diff", "--cached", "--check"], cwd=root)
        run(["git", "-c", "user.name=nellynguyen", "-c", "user.email=24865398+xnellynguyen@users.noreply.github.com",
             "commit", "-m", f"docs: register {args.repository} for the shared learning journal"], cwd=root)
        run(["git", "push", "origin", "HEAD:main"], cwd=root)
    print(f"Registered {args.repository} ({branch}); key and state are held by dev-docs-pipeline")


if __name__ == "__main__":
    main()
