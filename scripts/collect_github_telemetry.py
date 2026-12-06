#!/usr/bin/env python3
"""Snapshot GitHub repository stars, 14-day traffic views/clones, referrers, paths and star timestamps."""

import argparse
import json
import os
import subprocess
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

DEFAULT_REPO = "normahubcc/1c-bsl-ai-copilot"


def _github_get(path: str, accept: str = "application/vnd.github+json") -> Any:
    token = os.getenv("GITHUB_TOKEN") or os.getenv("GH_TOKEN") or ""
    if not token:
        proc = subprocess.run(["gh", "auth", "token"], text=True, capture_output=True, check=False)
        if proc.returncode == 0:
            token = proc.stdout.strip()
    url = f"https://api.github.com{path}"
    headers = {
        "Accept": accept,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "normahub-telemetry-collector/2.0.0",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        return {"error": f"HTTP {exc.code}", "endpoint": path}


def collect(repo: str) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    repo_info = _github_get(f"/repos/{repo}")
    views = _github_get(f"/repos/{repo}/traffic/views")
    clones = _github_get(f"/repos/{repo}/traffic/clones")
    referrers = _github_get(f"/repos/{repo}/traffic/popular/referrers")
    paths = _github_get(f"/repos/{repo}/traffic/popular/paths")
    stars_raw = _github_get(f"/repos/{repo}/stargazers?per_page=100", accept="application/vnd.github.star+json")
    stargazers = (
        [
            {"starred_at": item.get("starred_at"), "login": (item.get("user") or {}).get("login")}
            for item in stars_raw
            if isinstance(item, dict)
        ]
        if isinstance(stars_raw, list)
        else stars_raw
    )
    return {
        "captured_at": now.isoformat(),
        "repo": repo,
        "stargazers_count": repo_info.get("stargazers_count"),
        "forks_count": repo_info.get("forks_count"),
        "watchers_count": repo_info.get("watchers_count"),
        "open_issues_count": repo_info.get("open_issues_count"),
        "language": repo_info.get("language"),
        "topics": repo_info.get("topics"),
        "has_discussions": repo_info.get("has_discussions"),
        "views": views,
        "clones": clones,
        "popular_referrers": referrers,
        "popular_paths": paths,
        "stargazers": stargazers,
    }


def main(argv: Optional[list[str]] = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", default=DEFAULT_REPO, help="GitHub owner/repo")
    parser.add_argument("--out-dir", type=Path, default=Path(".private/telemetry"), help="Output directory")
    args = parser.parse_args(argv)

    snapshot = collect(args.repo)
    args.out_dir.mkdir(parents=True, exist_ok=True)
    day = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    daily_file = args.out_dir / f"snapshot-{day}.json"
    daily_file.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    history_file = args.out_dir / "history.jsonl"
    summary_row = {
        "captured_at": snapshot["captured_at"],
        "repo": snapshot["repo"],
        "stars": snapshot.get("stargazers_count"),
        "forks": snapshot.get("forks_count"),
        "views_14d_count": (snapshot.get("views") or {}).get("count") if isinstance(snapshot.get("views"), dict) else None,
        "views_14d_uniques": (snapshot.get("views") or {}).get("uniques") if isinstance(snapshot.get("views"), dict) else None,
        "clones_14d_count": (snapshot.get("clones") or {}).get("count") if isinstance(snapshot.get("clones"), dict) else None,
        "clones_14d_uniques": (snapshot.get("clones") or {}).get("uniques") if isinstance(snapshot.get("clones"), dict) else None,
    }
    with history_file.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(summary_row, ensure_ascii=False) + "\n")

    print(json.dumps(summary_row, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
