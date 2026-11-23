import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

import server


class StaticAssetTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        (root / "assets").mkdir()
        (root / "assets" / "index-abc.js").write_text("x")
        (root / "index.html").write_text("<html>")
        (root / "secret.js").write_text("no")
        self.old = server.DIST
        server.DIST = root

    def tearDown(self) -> None:
        server.DIST = self.old
        self.tmp.cleanup()

    def test_serves_assets(self) -> None:
        asset = server.static_asset(server.DIST, "/assets/index-abc.js")
        assert asset is not None  # noqa: S101  narrows the type for mypy; assertEqual below checks the value
        f, ctype = asset
        self.assertEqual((f.name, ctype), ("index-abc.js", "text/javascript"))

    def test_rejects_traversal_and_unknown(self) -> None:
        for p in [
            "/assets/../secret.js",
            "/assets/%2e%2e/secret.js",
            "/assets/..%2fsecret.js",
            "/assets/",
            "/assets//etc/passwd",
            "/assets/missing.js",
            "/assets/a\\..\\secret.js",
            "/assets/../index.html",
            "/index.html",
            "/server.py",
            "/assets/index-abc.js%00.css",
        ]:
            self.assertIsNone(server.static_asset(server.DIST, p), p)

    def test_no_ui_serves_nothing(self) -> None:
        self.assertIsNone(server.static_asset(None, "/assets/index-abc.js"))


if __name__ == "__main__":
    unittest.main()


class ForcedRefresh(unittest.TestCase):
    def test_force_clears_verdicts_and_queues_behind_a_running_refresh(self) -> None:
        cache = server.Cache()
        calls: list[bool] = []
        cache.status[1] = {"head": "a", "at": time.time(), "verdict": None}  # type: ignore[typeddict-item]  # minimal entry

        def fake_list(_args: list[str], timeout: int = 120) -> list[object]:  # noqa: ARG001
            calls.append(cache.data["refreshing"])
            if len(calls) == 1:
                cache.refresh(force=True)  # a click while this refresh runs: queued, not dropped
            return []

        with mock.patch.object(server, "gh_json", fake_list):
            cache.refresh(force=True)
        self.assertEqual(calls, [True, True])  # ran twice: the queued forced refresh ran after
        self.assertEqual(cache.status, {})
        self.assertFalse(cache.data["refreshing"])
        self.assertFalse(cache.rerun)


class VerifyRunEnrichment(unittest.TestCase):
    def test_fetches_verify_run_for_standalone_pr_when_configured(self) -> None:
        import copy

        from tests import TEST_CONFIG, row

        server.use_config(TEST_CONFIG)
        cache = server.Cache()
        r = row(351, is_train=False)
        r["branch"] = "m3/wp-351"
        r["head"] = "abc1234"
        run_obj: server.GhRun = {
            "databaseId": 99,
            "status": "completed",
            "conclusion": "success",
            "url": "https://example.invalid/run/99",
            "headSha": "abc1234",
        }
        gh_calls: list[list[str]] = []

        def fake_gh(args: list[str], timeout: float = 120) -> list[server.GhRun]:  # noqa: ARG001
            gh_calls.append(args)
            return [run_obj]

        with (
            mock.patch.object(server, "gh_json", fake_gh),
            mock.patch.object(server.Cache, "_verdict", return_value={"verdict": "READY", "reasons": [], "line": ""}),
        ):
            cache._enrich(r)
        self.assertEqual(r["verify_run"], run_obj)
        self.assertEqual(len(gh_calls), 1)
        self.assertIn("--workflow", gh_calls[0])
        self.assertIn("m3/wp-351", gh_calls[0])

        # Without verify_workflow, no gh run list call is made.
        no_wf = copy.deepcopy(TEST_CONFIG)
        no_wf["conventions"].pop("verify_workflow", None)
        server.use_config(no_wf)
        r2 = row(352, is_train=False)
        gh_calls.clear()
        with (
            mock.patch.object(server, "gh_json", fake_gh),
            mock.patch.object(server.Cache, "_verdict", return_value={"verdict": "READY", "reasons": [], "line": ""}),
        ):
            cache._enrich(r2)
        self.assertIsNone(r2["verify_run"])
        self.assertEqual(gh_calls, [])
