#!/usr/bin/env python3
"""Prepare reviewable education-sync change lists without an AI provider."""
import html
import json
import os
from pathlib import Path
import subprocess
import sys

REPOS = ("intro-to-ai-harness", "multi-agent-harness-handbook")
PREFIXES = ("docs/guides/", "docs/governance/", "docs/standards/", "skills/")
EXACT = {"AGENTS.md", "CONSTITUTION.md", "scripts/SCRIPTS.md"}


def git(cwd, *args):
    return subprocess.run(["git", "-C", str(cwd), *args], check=True, stdout=subprocess.PIPE).stdout


def relevant(path):
    return path in EXACT or path.startswith(PREFIXES)


def prepare(workspace, base, target, output):
    for ref in (base, target):
        if len(ref) != 40 or any(c not in "0123456789abcdef" for c in ref):
            raise ValueError("baseline and target must be full lowercase commit SHAs")
        git(workspace, "cat-file", "-e", ref + "^{commit}")
    subprocess.run(["git", "-C", str(workspace), "merge-base", "--is-ancestor", base, target], check=True)
    raw = git(workspace, "diff", "--name-only", "--no-renames", "-z", base, target)
    paths = sorted(p.decode("utf-8", "strict") for p in raw.split(b"\0") if p and relevant(p.decode("utf-8", "strict")))
    output.write_text(json.dumps({"base": base, "target": target, "paths": paths}, ensure_ascii=True), encoding="utf-8")
    return paths


def generate(data, tmp):
    base, target, paths = data["base"], data["target"], data["paths"]
    report = ["# Education sync report", "", f"Upstream range: {base}...{target}", "", "Deterministic path filter; human review is required. Chapter content was not automatically updated.", ""]
    if not paths:
        report += ["No relevant paths matched; no patches were generated."]
    else:
        lines = ["# Upstream changes for education review", "", "This is a deterministic list of candidate changes, not an update to the educational chapters. Review each item and update the chapters and existing translations as needed.", "", f"Upstream comparison: https://github.com/5throck/ai-workspace-standards/compare/{base}...{target}", "", "## Candidate paths", ""]
        lines += ["- " + html.escape(json.dumps(path, ensure_ascii=True)) for path in paths]
        lines += ["", "The path filter is approximate: some entries may be irrelevant and relevant changes outside the filter may be omitted.", ""]
        content = "\n".join(lines)
        for name in REPOS:
            repo = tmp / name
            if git(repo, "status", "--porcelain"):
                raise ValueError(f"{name}: checkout must be clean")
            docs = repo / "docs"
            review = docs / "edu-sync"
            if not docs.is_dir() or docs.is_symlink() or review.is_symlink():
                raise ValueError(f"{name}: unsafe docs directory")
            review.mkdir(exist_ok=True)
            page = review / f"upstream-{target}.md"
            if page.exists() or page.is_symlink():
                raise ValueError(f"{name}: review page already exists")
            page.write_text(content, encoding="utf-8")
            rel = page.relative_to(repo).as_posix()
            git(repo, "add", "--", rel)
            env = os.environ.copy()
            env.update(GIT_AUTHOR_NAME="edu-sync[bot]", GIT_AUTHOR_EMAIL="41898282+github-actions[bot]@users.noreply.github.com", GIT_COMMITTER_NAME="edu-sync[bot]", GIT_COMMITTER_EMAIL="41898282+github-actions[bot]@users.noreply.github.com")
            subprocess.run(["git", "-C", str(repo), "commit", "-m", "docs: queue upstream changes for education review"], env=env, check=True, stdout=subprocess.DEVNULL)
            patchdir = tmp / "edu-patches" / name
            patchdir.mkdir(parents=True, exist_ok=True)
            (patchdir / "0001-education-review.patch").write_bytes(git(repo, "format-patch", "-1", "--stdout"))
            report += [f"- {name}: {rel}; one review patch generated."]
    (tmp / "edu-sync-report.md").write_text("\n".join(report) + "\n", encoding="utf-8")


def main():
    mode = sys.argv[1]
    if mode == "prepare":
        paths = prepare(Path.cwd(), os.environ["BASE"], os.environ["TARGET"], Path("/tmp/edu-sync-input.json"))
        print(f"Relevant paths: {len(paths)}")
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as out:
            out.write(f"relevant={'true' if paths else 'false'}\n")
    elif mode == "generate":
        generate(json.loads(Path("/tmp/edu-sync-input.json").read_text(encoding="utf-8")), Path("/tmp"))
    else:
        raise ValueError("unknown mode")


if __name__ == "__main__":
    main()
