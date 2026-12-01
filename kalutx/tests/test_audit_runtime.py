import io
import json
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import audit_runtime as runtime


def finding(advisory):
    return {"advisory": {"id": advisory}, "package": {"name": "test", "version": "1.0.0"}}


class RuntimePolicyTest(unittest.TestCase):
    def test_held_pin(self):
        pin = runtime.runtime_pin(None)
        pin.update(commit=runtime.HELD_COMMIT, npm="0.172.0")
        known = [finding(advisory) for advisory in runtime.HELD_ADVISORIES]
        self.assertTrue(runtime.allowed(pin, known, "pull-request"))
        self.assertFalse(runtime.allowed(pin, known, "release"))
        self.assertFalse(runtime.allowed(pin, [], "release"))
        self.assertFalse(runtime.allowed(pin, known + [finding("new")], "pull-request"))

    def test_replacement_stable(self):
        pin = {"commit": "a" * 40, "npm": "0.172.1"}
        self.assertTrue(runtime.allowed(pin, [], "release"))
        for policy in ("pull-request", "release"):
            self.assertFalse(runtime.allowed(pin, [finding(next(iter(runtime.HELD_ADVISORIES)))], policy))
        self.assertFalse(runtime.allowed(dict(pin, npm="0.171.0"), [], "release"))

    def test_candidate_archive(self):
        def archive_pin(path, change_pin, change_lock):
            with tarfile.open(path, "w:gz") as tar:
                for name in ("upstream.json", "package.json", "npm-shrinkwrap.json"):
                    payload = json.loads((runtime.KALUTX / name).read_bytes())
                    if name == "upstream.json":
                        payload.update(change_pin)
                    if name == "npm-shrinkwrap.json":
                        payload["packages"]["node_modules/@openai/codex"].update(change_lock)
                    data = json.dumps(payload).encode()
                    info = tarfile.TarInfo("package/" + name)
                    info.size = len(data)
                    tar.addfile(info, io.BytesIO(data))
            return runtime.runtime_pin(path)

        with tempfile.TemporaryDirectory() as directory:
            archive = Path(directory) / "candidate.tgz"
            self.assertEqual(archive_pin(archive, {}, {}), runtime.runtime_pin(None))
            with self.assertRaisesRegex(ValueError, "stable"):
                archive_pin(archive, {"npm": "0.173.0-alpha.1"}, {})
            with self.assertRaisesRegex(ValueError, "disagrees"):
                archive_pin(archive, {}, {"version": "0.171.0"})

    def test_scanner_failure_blocks_even_with_empty_report(self):
        pin = {"commit": runtime.HELD_COMMIT, "tag": "rust-v0.172.0", "npm": "0.172.0"}
        responses = [b'{"draft":false,"prerelease":false}', json.dumps({"sha": pin["commit"]}).encode(),
                     b"", b"[advisories]\nignore = []"]
        empty = b'{"vulnerabilities":{"count":0,"list":[]}}'
        with tempfile.TemporaryDirectory() as directory, patch.object(runtime, "github", side_effect=responses), \
                patch.object(runtime.subprocess, "run", return_value=subprocess.CompletedProcess([], 1, empty)):
            with self.assertRaisesRegex(ValueError, "Incomplete"):
                runtime.audit(pin, Path(directory))
