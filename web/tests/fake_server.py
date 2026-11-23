"""The real server.py Handler with GitHub, git and the scripts replaced by fixtures.

Run: ../.venv/bin/python -I tests/fake_server.py --port 8798 [--config <file>]
(default tests/fixtures/console.toml). Token: "test-token". Nothing leaves the machine:
actions only record a finished fake job.
"""

import argparse
import http.server
import secrets
import sys
import tempfile
import time
from collections.abc import Iterable
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import server

NOW = time.time()


def pr(  # noqa: PLR0913, PLR0917  a fixture builder: each keyword is one field of a PR row
    n: int,
    title: str,
    verdict: str,
    reasons: Iterable[str] = (),
    labels: Iterable[str] = (),
    train: bool = False,
    review: str = "APPROVED",
    answered: bool = True,
    verify_run: server.GhRun | server.RunError | None = None,
) -> server.PrRow:
    branch = f"train/2026-11-08-{n}" if train else f"m3/wp-{n}"
    head = f"{n:07d}abcdef"
    default_run: server.GhRun | None = (
        {
            "databaseId": 7,
            "status": "completed",
            "conclusion": "success",
            "url": "https://example.invalid/run/7",
            "headSha": head,
        }
        if train
        else None
    )
    return {
        "number": n,
        "title": title,
        "branch": branch,
        "scope": branch.split("/", maxsplit=1)[0] + "/",
        "author": "octo",
        "head": head,
        "base": "main",
        "created_at": "2026-11-07T10:00:00Z",
        "draft": False,
        "labels": list(labels),
        "review": {"state": review, "author": "reviewer", "at": "2026-11-07T11:00:00Z", "answered": answered},
        "is_train": train,
        "constituents": [102, 101] if train else [],
        "summary": f"Summary of #{n}.",
        "url": f"https://github.com/example/none/pull/{n}",
        "verify_run": verify_run if verify_run is not None else default_run,
        "status": {"verdict": verdict, "reasons": list(reasons), "line": f"#{n}: {verdict}"},
    }


PRS = [
    pr(200, "chore(train): 2026-11-08-200, #102, #101", "READY", train=True),
    pr(
        103,
        "feat(m3/wp-3c): not ready yet",
        "NOT READY",
        reasons=["no review", "verify missing"],
        review="CHANGES_REQUESTED",
        answered=False,
    ),
    pr(
        102,
        "feat(m3/wp-3b): second",
        "READY FOR TRAIN",
        labels=["needs-maintainer"],
        verify_run={
            "databaseId": 8,
            "status": "completed",
            "conclusion": "success",
            "url": "https://example.invalid/run/8",
            "headSha": "oldhead123456",
        },
    ),
    pr(
        101,
        "feat(m3/wp-3a): first",
        "READY FOR TRAIN",
        verify_run={
            "databaseId": 9,
            "status": "completed",
            "conclusion": "success",
            "url": "https://example.invalid/run/9",
            "headSha": "0000101abcdef",
        },
    ),
]

SESSIONS: server.SessionsView = {
    "groups": {
        "main checkout": [
            {
                "path": "/repo",
                "head": "aaa",
                "branch": "main",
                "detached": False,
                "bare": False,
                "locked": False,
                "lock_reason": "",
                "prunable": False,
                "dirty": False,
                "open_pr": None,
                "merged_pr": None,
                "claude_lock": None,
                "is_main": True,
                "ready_to_clean": False,
            }
        ],
        "unlocked worktrees": [
            {
                "path": "/repo/.claude/worktrees/agent-1",
                "head": "bbb",
                "branch": "m3/wp-done",
                "detached": False,
                "bare": False,
                "locked": False,
                "lock_reason": "",
                "prunable": False,
                "dirty": False,
                "open_pr": None,
                "merged_pr": 99,
                "claude_lock": None,
                "is_main": False,
                "ready_to_clean": True,
            },
            {
                "path": "/repo/.claude/worktrees/reverify-392",
                "head": "ccc",
                "branch": "train/open-1",
                "detached": False,
                "bare": False,
                "locked": False,
                "lock_reason": "",
                "prunable": False,
                "dirty": False,
                "open_pr": 392,
                "merged_pr": None,
                "claude_lock": None,
                "is_main": False,
                "ready_to_clean": False,
            },
        ],
    },
    "reverify_locks": [],
    "reverify_state_dir": "/repo/.git/reverify",
    "train_reverify_status": [{"pr": 200, "exit": 0, "status": "#200: up to date"}],
}


def fake_start_job(key: server.JobKey, argv: list[str]) -> server.Job:
    with server.JOBS_LOCK:
        jid = secrets.token_hex(6)
        out = [f"fake run of {' '.join(argv)}"]
        exit_code = 0
        if "cleanup-merged" in argv[0] and "train/open-1" in argv:
            out.append("train/open-1: KEEP (no merged pull request has it as its head branch)")
            exit_code = 1
        elif "cleanup-merged" in argv[0] and "--apply" not in argv:
            out.append("would remove worktree /repo/.claude/worktrees/agent-1 and branch m3/wp-done")
        job: server.Job = {
            "id": jid,
            "key": key,
            "argv": argv,
            "started": time.time(),
            "output": out,
            "exit": exit_code,
            "ended": time.time(),
        }
        server.JOBS[jid] = job
    server.log_action(server.job_record(job) | {"output_tail": out})
    return job


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8798)
    ap.add_argument("--chats-dir", default=None, help="keep chats here (to test a restart)")
    ap.add_argument(
        "--config", default=str(Path(__file__).resolve().parents[2] / "tests" / "fixtures" / "console.toml")
    )
    a = ap.parse_args()
    import config

    cfg = config.load(a.config)
    server.use_config(cfg)
    log = Path(tempfile.mkdtemp(prefix="pr-console-test-")) / "actions.jsonl"
    server.CONFIG["port"] = a.port
    server.CONFIG["log_file"] = str(log)
    server.TOKEN = "test-token"  # noqa: S105  the fixed token of the test server
    server.CACHE.data = {"prs": PRS, "fetched_at": NOW, "error": None, "refreshing": False}
    server.CACHE.open_numbers = lambda: {p["number"] for p in PRS}  # type: ignore[method-assign]  # the fake replaces gh

    def fake_refresh(force: bool = False) -> None:  # noqa: ARG001 - matches Cache.refresh
        time.sleep(1.5)  # long enough for the page to show the button busy
        with server.CACHE.lock:
            server.CACHE.data["fetched_at"] = time.time()

    server.CACHE.refresh = fake_refresh  # type: ignore[method-assign]  # the fake never calls gh
    server.sessions = lambda: SESSIONS
    server.start_job = fake_start_job
    # Chats: the real ChatManager and SDK client over a fake CLI transport, in scratch directories.
    import chats
    import fake_sdk

    work = Path(a.chats_dir or tempfile.mkdtemp(prefix="pr-console-chats-"))
    dirs: list[chats.ChatDir] = []
    for name, branch, is_main in (("main", "main", True), ("wt-102", "m3/wp-102", False)):
        (work / "dirs" / name).mkdir(parents=True, exist_ok=True)
        dirs.append({"path": str(work / "dirs" / name), "branch": branch, "is_main": is_main})
    server.chat_dirs = lambda: dirs
    server.branch_of = lambda cwd: next((d["branch"] for d in dirs if d["path"] == cwd), "")
    server.start_chats(str(work / "state"), fake_sdk.make_client, cfg["coordinator"]["prompt_append"])
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", a.port), server.Handler)
    print(f"fake PR console on {a.port}", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
