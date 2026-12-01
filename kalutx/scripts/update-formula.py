"""Update the formula from a promoted KalutX GitHub release."""

import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
from urllib.request import urlopen


def github(endpoint):
    return json.loads(subprocess.check_output(["gh", "api", "repos/Kalut-AI/KalutX/" + endpoint]))


def main(archive=None):
    release = github("releases/latest")
    tag = release["tag_name"]
    if not re.fullmatch(r"v[0-9]+\.[0-9]+\.[0-9]+", tag) or release["prerelease"] or release["draft"]:
        raise ValueError("Expected a stable release")
    major = tag.split(".")[0]
    if github(f"commits/{tag}")["sha"] != github(f"commits/{major}")["sha"]:
        print(f"Waiting for {tag} to pass the KalutX installation checks")
        return
    filename = f"kalutx-{tag[1:]}.tgz"
    asset = next(asset for asset in release["assets"] if asset["name"] == filename)
    url = f"https://github.com/Kalut-AI/KalutX/releases/download/{tag}/{filename}"
    if asset["browser_download_url"] != url:
        raise ValueError("Unexpected asset URL")
    with urlopen(url, timeout=60) as response:
        data = response.read()
    digest = hashlib.sha256(data).hexdigest()
    if asset["digest"] != "sha256:" + digest:
        raise ValueError("Release checksum mismatch")
    if archive:
        Path(archive).write_bytes(data)
    path = Path("Formula/kalutx.rb")
    formula = path.read_text()
    for key, value in [("url", url), ("sha256", digest)]:
        formula, count = re.subn(rf'^  {key} "[^"]+"$', f'  {key} "{value}"', formula, flags=re.MULTILINE)
        if count != 1:
            raise ValueError(f"Expected one {key} in the formula")
    path.write_text(formula)


if __name__ == "__main__":
    main(*sys.argv[1:])
