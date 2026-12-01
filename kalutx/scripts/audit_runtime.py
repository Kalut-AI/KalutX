"""Apply the KalutX release policy to the official source of the packaged Codex runtime."""

import argparse
import json
from pathlib import Path
import re
import subprocess
import sys
import tarfile
import tempfile
import tomllib

KALUTX = Path(__file__).resolve().parents[1]
HELD_VERSION = (0, 172, 0)
HELD_COMMIT = "3d86e43b075adeba2193ec5c22ac92f55afd82e6"  # Codex 0.172.0
HELD_ADVISORIES = {
    "RUSTSEC-2026-0592",
    "RUSTSEC-2026-0594",
    "RUSTSEC-2026-0596",
    "RUSTSEC-2026-0620",
}


def runtime_pin(archive):
    names = ("upstream.json", "package.json", "npm-shrinkwrap.json")
    if archive:
        with tarfile.open(archive, "r:gz") as tar:
            pin, package, lock = [json.load(tar.extractfile("package/" + name)) for name in names]
    else:
        pin, package, lock = [json.loads((KALUTX / name).read_bytes()) for name in names]
    version = pin["npm"]
    if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version) or pin["tag"] != "rust-v" + version:
        raise ValueError("Expected a stable Codex version and its matching tag")
    if not re.fullmatch(r"[0-9a-f]{40}", pin["commit"]):
        raise ValueError("Invalid Codex commit")
    codex = "@openai/codex"
    packages = lock["packages"]
    if any(value != version for value in (
        package["dependencies"][codex],
        packages[""]["dependencies"][codex],
        packages["node_modules/" + codex]["version"],
    )):
        raise ValueError("The packaged Codex dependency disagrees with upstream.json")
    for dep, spec in packages["node_modules/" + codex]["optionalDependencies"].items():
        platform_version = version + "-" + dep.removeprefix(codex + "-")
        if spec != f"npm:{codex}@{platform_version}" or packages["node_modules/" + dep]["version"] != platform_version:
            raise ValueError(f"Unexpected native Codex version for {dep}")
    return pin


def github(endpoint, raw=False):
    accept = "application/vnd.github.raw+json" if raw else "application/vnd.github+json"
    return subprocess.check_output(["gh", "api", "-H", "Accept: " + accept, "repos/openai/codex/" + endpoint])


def audit(pin, tmp):
    tag = pin["tag"]
    release = json.loads(github("releases/tags/" + tag))
    if release["draft"] or release["prerelease"] or json.loads(github("commits/" + tag))["sha"] != pin["commit"]:
        raise ValueError(f"{tag} must identify the pinned commit in an official stable release")
    ref = "?ref=" + pin["commit"]
    lockfile = tmp / "Cargo.lock"
    lockfile.write_bytes(github("contents/codex-rs/Cargo.lock" + ref, raw=True))
    config = tomllib.loads(github("contents/codex-rs/deny.toml" + ref, raw=True).decode())
    reviewed = {item["id"] for item in config["advisories"]["ignore"]
                if isinstance(item, dict) and item.keys() == {"id", "reason"} and item["reason"]}
    scan = subprocess.run(["cargo-audit", "audit", "--json", "--no-yanked", "--file", str(lockfile)],
                          cwd=tmp, stdout=subprocess.PIPE)
    report = json.loads(scan.stdout)
    vulns = report["vulnerabilities"]
    if (scan.returncode != int(bool(vulns["list"])) or vulns["count"] != len(vulns["list"])
            or not report["database"]["last-commit"] or not report["lockfile"]["dependency-count"]):
        raise ValueError("Incomplete RustSec audit")
    print(f'Codex {pin["npm"]}, RustSec database {report["database"]["last-commit"]}')
    approved = reviewed - HELD_ADVISORIES
    return [v for v in vulns["list"] if v["advisory"]["id"] not in approved]


def allowed(pin, findings, policy):
    held = pin["commit"] == HELD_COMMIT
    if held and policy == "pull-request":
        return all(v["advisory"]["id"] in HELD_ADVISORIES for v in findings)
    return tuple(map(int, pin["npm"].split("."))) > HELD_VERSION and not findings


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", help="verified release tarball")
    parser.add_argument("--policy", choices=("pull-request", "release"), default="release")
    args = parser.parse_args()
    pin = runtime_pin(args.archive)
    with tempfile.TemporaryDirectory() as directory:
        findings = audit(pin, Path(directory))
    for finding in findings:
        advisory = finding["advisory"]["id"]
        package = finding["package"]
        print(f'::warning::{advisory} affects {package["name"]} {package["version"]}')
    if not allowed(pin, findings, args.policy):
        sys.exit("Codex runtime blocked. Select a patched stable release before publishing.")
    if pin["commit"] == HELD_COMMIT:
        print("Publication is on hold pending a patched stable Codex release.")
