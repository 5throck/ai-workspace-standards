import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import unittest

spec = importlib.util.spec_from_file_location("edu_sync", Path(__file__).with_name("edu-sync-generate.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def git(path, *args):
    return subprocess.run(["git", "-C", str(path), *args], check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE).stdout.decode().strip()


def init(path):
    path.mkdir()
    git(path, "init", "-q")
    git(path, "config", "user.name", "test")
    git(path, "config", "user.email", "test@example.com")
    (path / "docs").mkdir()
    (path / "docs" / "readme.md").write_text("initial\n")
    git(path, "add", ".")
    git(path, "commit", "-qm", "initial")


class EduSyncTest(unittest.TestCase):
    def test_filter_ancestry_and_generated_patches(self):
        with tempfile.TemporaryDirectory() as directory:
            tmp = Path(directory)
            upstream = tmp / "upstream"
            init(upstream)
            base = git(upstream, "rev-parse", "HEAD")
            (upstream / "docs" / "guides").mkdir()
            (upstream / "docs" / "guides" / "new guide.md").write_text("review me\n")
            (upstream / "memory").mkdir()
            (upstream / "memory" / "today.md").write_text("internal\n")
            git(upstream, "add", ".")
            git(upstream, "commit", "-qm", "changes")
            target = git(upstream, "rev-parse", "HEAD")
            output = tmp / "input.json"
            self.assertEqual(module.prepare(upstream, base, target, output), ["docs/guides/new guide.md"])
            with self.assertRaises(subprocess.CalledProcessError):
                module.prepare(upstream, target, base, output)
            for name in module.REPOS:
                init(tmp / name)
            module.generate(json.loads(output.read_text()), tmp)
            for name in module.REPOS:
                repo = tmp / name
                self.assertEqual(git(repo, "status", "--porcelain"), "")
                self.assertIn("human review", (tmp / "edu-sync-report.md").read_text())
                page = repo / "docs" / "edu-sync" / f"upstream-{target}.md"
                self.assertIn("chapters", page.read_text())
                patch = tmp / "edu-patches" / name / "0001-education-review.patch"
                self.assertIn("docs/edu-sync/", patch.read_text())
                git(repo, "reset", "--hard", "HEAD^")
                git(repo, "apply", "--check", str(patch))

    def test_no_matches_does_not_require_checkouts(self):
        with tempfile.TemporaryDirectory() as directory:
            tmp = Path(directory)
            module.generate({"base": "a" * 40, "target": "b" * 40, "paths": []}, tmp)
            self.assertFalse((tmp / "edu-patches").exists())
            self.assertIn("No relevant paths", (tmp / "edu-sync-report.md").read_text())

    def test_refuses_symlink_review_directory(self):
        with tempfile.TemporaryDirectory() as directory:
            tmp = Path(directory)
            for name in module.REPOS:
                init(tmp / name)
            (tmp / module.REPOS[0] / "docs" / "edu-sync").symlink_to(tmp, target_is_directory=True)
            with self.assertRaises(ValueError):
                module.generate({"base": "a" * 40, "target": "b" * 40, "paths": ["AGENTS.md"]}, tmp)
            self.assertFalse((tmp / "edu-patches").exists())


if __name__ == "__main__":
    unittest.main()
