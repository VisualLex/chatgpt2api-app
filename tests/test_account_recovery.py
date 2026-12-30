"""Offline account recovery checks; no real credentials or network requests."""
import copy
from datetime import datetime, timedelta, timezone
import importlib.util
import json
from pathlib import Path
import subprocess
import threading
import types
import unittest
from unittest.mock import patch


spec = importlib.util.spec_from_file_location(
    "account_recovery", Path(__file__).resolve().parents[1] / "scripts" / "account_recovery.py"
)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
NOW = datetime(2026, 11, 20, 5, 0, tzinfo=timezone.utc)


class Config:
    def __init__(self, **data):
        self.data = data
        self.updates = []

    @property
    def auto_relogin_after_refresh(self):
        return self.data.get("auto_relogin_after_refresh", False)

    def update(self, values):
        self.data.update(values)
        self.updates.append(dict(values))


class Service:
    _REFRESH_TOKEN_KEEPALIVE_ERROR_BACKOFF_SECONDS = 6 * 3600

    @staticmethod
    def _parse_time(value):
        return datetime.fromisoformat(value) if value else None

    def _record_token_refresh_error(self, access_token, event, error):
        self.update_account(access_token, {"last_token_refresh_error": error, "last_token_refresh_error_at": NOW.isoformat()})

    def __init__(self, accounts):
        self.accounts = {a["access_token"]: dict(a) for a in accounts}
        self.aliases = {}
        self.progress = []
        self.cumulative_total = len(accounts)
        self.fail_fetch = False
        self.progress_states = {}
        self.progress_done = {}
        self.progress_lock = threading.Lock()

    def get_account(self, token):
        token = self.aliases.get(token, token)
        account = self.accounts.get(token)
        return dict(account) if account else None

    def list_accounts(self):
        return [dict(a) for a in self.accounts.values()]

    def _prepare_account_payload(self, item):
        return dict(item) if item.get("access_token") else None

    def _jwt_exp(self, token):
        return self.accounts[token].get("exp", 0)

    def _refresh_token_keepalive_anchor(self, account):
        return account.get("issued_at")

    def _refresh_token_keepalive_due_at(self, account, now):
        return account.get("fallback_due")

    def _recent_token_refresh_error(self, account):
        return account.get("recent_error", False)

    def _recent_refresh_token_keepalive_error(self, account, now):
        return account.get("recent_error", False)

    def refresh_access_token(self, token, *, force=False, event="refresh_access_token"):
        return self._apply_refreshed_tokens(token, {"access_token": "rotated", "refresh_token": "next"}, event)

    def update_account(self, token, values, quiet=False):
        token = self.aliases.get(token, token)
        if token not in self.accounts:
            return None
        self.accounts[token].update(values)
        return self.get_account(token)

    def _apply_refreshed_tokens(self, token, values, event):
        token = self.aliases.get(token, token)
        if token not in self.accounts:
            return token
        account = self.accounts.pop(token)
        account.update({k: v for k, v in values.items() if v})
        account.update(last_token_refresh_error=None, last_token_refresh_error_at=None)
        replacement = account["access_token"]
        self.accounts[replacement] = account
        self.aliases[token] = replacement
        return replacement

    def fetch_remote_info(self, token, event="fetch_remote_info", defer_invalid_removal=True):
        if self.fail_fetch:
            raise RuntimeError("token invalidated: do-not-expose-this-secret")
        return self.update_account(token, {"status": "正常", "quota": 12})

    def remove_invalid_token(self, token, event, quiet=False):
        # Deliberately destructive fake. The managed wrapper must intercept it.
        return bool(self.delete_accounts([token])["removed"])

    def delete_accounts(self, tokens):
        removed = 0
        for token in set(tokens or []):
            if self.accounts.pop(token, None) is not None:
                removed += 1
        return {"removed": removed, "items": self.list_accounts()}

    def add_account_items(self, items):
        added = 0
        for item in items:
            token = item.get("access_token")
            if token and token not in self.accounts:
                self.accounts[token] = dict(item)
                added += 1
        return {"added": added, "skipped": len(items) - added, "items": self.list_accounts()}

    def update_relogin_progress(self, progress_id, token, status, error=None):
        with self.progress_lock:
            self.progress.append((progress_id, status, error))
            state = self.progress_states.get(progress_id)
            if state is not None:
                state["processed"] += 1
                state["results"].append({"status": status, "error": error})
                if state["processed"] == state["total"]:
                    state["done"] = True
                    self.progress_done[progress_id].set()

    def init_relogin_progress(self, progress_id, total):
        self.progress_states[progress_id] = {"total": total, "processed": 0, "done": False, "results": []}
        self.progress_done[progress_id] = threading.Event()

    def finish_relogin_progress(self, progress_id, result=None, error=None):
        self.progress_states[progress_id].update(done=True, result=result, error=error)
        self.progress_done[progress_id].set()


def account(token="old", **values):
    return {"access_token": token, "email": token + "@example.test", "password": "password-secret",
            "totp_secret": "totp-secret", "refresh_token": "revoked-refresh-secret", "status": "异常",
            "quota": 0, "success": 17, "created_at": "2026-11-01", **values}


def worker_result(**values):
    result = {"id": "recovery", "ok": True, "access_token": "new", "refresh_token": "new-refresh", **values}
    return types.SimpleNamespace(returncode=0, stdout=json.dumps({"results": [result]}), stderr="")


class AccountRecoveryTest(unittest.TestCase):
    def setUp(self):
        # Recovery is enabled explicitly for tests that exercise the recovery
        # worker. The production migration keeps this setting off by default.
        self.config = Config(proxy="preserved-private-proxy", auto_relogin_after_refresh=True)
        self.logs = []
        self.logger = types.SimpleNamespace(add=lambda *args: self.logs.append(args))
        self.clock = patch.object(module, "utcnow", return_value=NOW)
        self.clock.start()
        self.addCleanup(self.clock.stop)

    def install(self, service):
        return module.install_account_recovery(service, self.config, self.logger, Path("auth-worker.py"))

    def login(self, service, token="old", event="auto_relogin_after_refresh", progress=None):
        a = service.get_account(token)
        service._password_re_login_thread(token, a["email"], a.get("password", ""), event, progress)

    def test_reimport_preserves_grant_and_only_new_grant_clears_rejection(self):
        old = account(last_token_refresh_error="invalid_grant", last_token_refresh_error_at=NOW.isoformat())
        service = Service([old])
        self.install(service)
        for value in ("", "   ", old["refresh_token"], "replacement"):
            payload = service._prepare_account_payload({"access_token": "old", "refresh_token": value})
            merged = {**old, **payload}
            self.assertEqual(merged["refresh_token"], value.strip() or old["refresh_token"])
            self.assertEqual(bool(merged["last_token_refresh_error"]), value != "replacement")
            self.assertEqual(bool(merged["last_token_refresh_error_at"]), value != "replacement")

    def test_relogin_without_a_replacement_keeps_the_rejected_grant_blocked(self):
        old = account(last_token_refresh_error="invalid_grant", last_token_refresh_error_at=NOW.isoformat())
        for value in ("", old["refresh_token"], "replacement"):
            with self.subTest(value=value):
                service = Service([old])
                recovery = self.install(service)
                with patch.object(module.subprocess, "run", return_value=worker_result(refresh_token=value)):
                    self.login(service, event="manual_relogin")
                saved = service.get_account("new")
                self.assertEqual(saved["status"], "正常")
                self.assertEqual(saved["refresh_token"], value or old["refresh_token"])
                self.assertEqual(recovery.rejected(saved), value != "replacement")
                self.assertEqual(bool(saved["last_token_refresh_error_at"]), value != "replacement")

    def test_idle_quota_sweep_is_separate_from_expiry_and_recovery(self):
        expired = NOW.timestamp() - 1
        service = Service([
            account("idle", status="正常"), account("expired", status="正常", exp=expired, refresh_token=""),
            account("confirm", status="正常", invalid_count=1), account("disabled", status="禁用", exp=expired),
            account("cooling", exp=expired, last_credential_recovery_at=NOW.isoformat()),
            account("rejected", password="", last_token_refresh_error="invalid_grant"),
        ])
        self.install(service)
        self.assertEqual(service.list_normal_tokens(), ["idle", "expired", "confirm"])
        self.assertEqual(service.list_normal_tokens(), [])
        self.assertEqual(service.list_expiring_access_tokens(), ["expired", "confirm"])
        self.config.update({"auto_relogin_after_refresh": False})
        with patch.object(module, "utcnow", return_value=NOW + timedelta(hours=6)):
            self.assertEqual(service.list_normal_tokens(), ["idle", "expired", "confirm"])

    def test_renewal_uses_expiry_and_caps_lead_for_short_lived_tokens(self):
        service = Service([])
        self.install(service)
        due_at = service._refresh_token_keepalive_due_at
        for hours, remaining, due in [(240, 97, False), (240, 96, True), (2, 2, False), (2, 1, True), (2, 0, False)]:
            with self.subTest(hours=hours, remaining=remaining):
                exp = NOW + timedelta(hours=remaining)
                a = account(status="正常", issued_at=exp - timedelta(hours=hours), exp=exp.timestamp())
                service.accounts["old"] = a
                self.assertEqual(due_at(a, NOW) is not None, due)
        opaque = account(status="限流", fallback_due=NOW)
        service.accounts["old"] = opaque
        self.assertEqual(due_at(opaque, NOW), NOW)
        for fields in ({"status": "禁用"}, {"status": "异常"}, {"refresh_token": ""}, {"recent_error": True},
                       {"last_token_refresh_error": "oauth_refresh_http_400: refresh_token_reused"}):
            self.assertIsNone(due_at({**opaque, **fields}, NOW))

    def test_queued_renewal_rechecks_rotation_and_forced_retry_respects_rejection(self):
        service = Service([account(status="正常", exp=NOW.timestamp() + 3600, issued_at=NOW)])
        recovery = self.install(service)
        with patch.object(recovery, "original_refresh", wraps=recovery.original_refresh) as refresh:
            self.assertEqual(service.refresh_access_token("old"), "old")
            self.assertEqual(service.refresh_access_token("old", force=True, event="refresh_token_keepalive"), "old")
            service.update_account("old", {"last_token_refresh_error": "invalid_grant"})
            self.assertEqual(service.refresh_access_token("old", force=True), "old")
            service.update_account("old", {"last_token_refresh_error": None, "issued_at": NOW - timedelta(hours=2)})
            self.assertEqual(service.refresh_access_token("old", force=True, event="refresh_token_keepalive"), "rotated")
            self.assertEqual(service.refresh_access_token("old", force=True), "rotated")
            self.assertEqual(service.get_account("old")["refresh_token"], "next")
            self.assertEqual(refresh.call_count, 1)

    def test_renewal_history_counts_only_committed_grants_and_redacts_errors(self):
        service = Service([account(status="正常", exp=NOW.timestamp() + 864000, issued_at=NOW)])
        self.install(service)
        listed = service.list_accounts()[0]
        self.assertEqual(listed["next_renewal_at"], NOW.timestamp() + 6 * 86400)
        self.assertNotIn("next_renewal_at", service.get_account("old"))
        service.refresh_access_token("old")
        self.assertNotIn("renewal_history", service.get_account("old"))
        for i in range(12):
            service._record_token_refresh_error("old", "refresh_token_keepalive", "timeout private-secret")
        failed = service.get_account("old")
        self.assertEqual(len(failed["renewal_history"]), 10)
        self.assertNotIn("private-secret", json.dumps(failed["renewal_history"]))
        self.assertEqual(failed["renewal_history"][0]["result"], "network")
        self.assertTrue(failed["renewal_history"][0]["background"])
        self.assertEqual(failed["renewal_retry_at"], (NOW + timedelta(hours=6)).isoformat())
        self.assertEqual(service.refresh_access_token("old", force=True), "old")
        with patch.object(module, "utcnow", return_value=NOW + timedelta(hours=7)):
            self.assertEqual(service.refresh_access_token("old", force=True), "rotated")
        saved = service.get_account("rotated")
        self.assertEqual(saved["renewal_history"][0]["result"], "success")
        self.assertIsNone(saved["renewal_retry_at"])
        self.assertEqual(saved["renewal_failures"], 0)
        with patch.object(module.subprocess, "run", return_value=worker_result()):
            self.login(service, "rotated", "manual_relogin")
        self.assertEqual(service.get_account("new")["renewal_history"], saved["renewal_history"])

    def test_retry_hints_and_quota_cooldown_survive_reload(self):
        service = Service([account(status="正常"), account("limited", status="限流",
                          restore_at=(NOW + timedelta(hours=1)).isoformat())])
        recovery = self.install(service)
        self.assertEqual(service.list_limited_tokens(), [])
        with patch.object(recovery, "original_fetch", side_effect=RuntimeError("HTTP 429 retry-after: 7200")):
            with self.assertRaises(RuntimeError):
                service.fetch_remote_info("old")
        self.assertEqual(service.get_account("old")["check_retry_at"], (NOW + timedelta(hours=2)).isoformat())
        restarted = Service(service.list_accounts())
        self.install(restarted)
        self.assertEqual(restarted.list_normal_tokens(), [])
        with patch.object(module, "utcnow", return_value=NOW + timedelta(hours=2)):
            self.assertEqual(restarted.list_normal_tokens(), ["old"])
            self.assertEqual(restarted.list_limited_tokens(), ["limited"])
            restarted.fetch_remote_info("old")
            self.assertIsNone(restarted.get_account("old")["check_retry_at"])
            self.assertEqual(restarted.list_normal_tokens(), [])

    def test_invalid_password_and_verification_challenge_require_manual_action(self):
        for error in ("invalid_password", "need_verification_code", "invalid_totp_secret_base32"):
            service = Service([account(last_credential_recovery_error=error)])
            self.install(service)
            self.assertEqual(service.list_normal_tokens(), [])
            with patch.object(module.subprocess, "run", return_value=worker_result()) as run:
                self.login(service)
                run.assert_not_called()
                self.login(service, event="manual_relogin")
                self.assertIsNone(service.get_account("new")["last_credential_recovery_error"])

    def test_migrates_retention_once_without_resetting_later_preferences(self):
        self.config = Config(proxy="preserved-private-proxy")
        service = Service([account()])
        self.install(service)
        self.assertFalse(self.config.data["auto_remove_invalid_accounts"])
        self.assertFalse(self.config.data["auto_remove_rate_limited_accounts"])
        self.assertFalse(self.config.auto_relogin_after_refresh)
        self.assertEqual(self.config.data["proxy"], "preserved-private-proxy")
        self.config.update({"auto_relogin_after_refresh": False})
        self.install(Service(service.list_accounts()))
        self.assertFalse(self.config.auto_relogin_after_refresh)

    def test_forces_totp_login_and_rotates_in_place_then_verifies_quota(self):
        service = Service([account()])
        self.install(service)
        with patch.object(module.subprocess, "run", return_value=worker_result()) as run:
            self.login(service)
        data = json.loads(run.call_args.kwargs["input"])
        target = data["accounts"][0]
        self.assertEqual(data["action"], "authenticate")
        self.assertEqual(target["totp_secret"], "totp-secret")
        self.assertEqual(target["access_token"], "")
        self.assertEqual(target["refresh_token"], "")
        self.assertEqual(run.call_args.kwargs["timeout"], 180)
        self.assertEqual(len(service.accounts), 1)
        self.assertEqual(service.cumulative_total, 1)
        self.assertEqual(service.get_account("old")["access_token"], "new")
        self.assertEqual(service.get_account("new")["success"], 17)
        self.assertEqual(service.get_account("new")["quota"], 12)
        self.assertEqual(service.get_account("new")["status"], "正常")

    def test_failed_login_preserves_account_and_cooldown_survives_restart(self):
        service = Service([account()])
        self.install(service)
        with patch.object(module.subprocess, "run", return_value=worker_result(ok=False, error="mfa_verify_failed_401")):
            self.login(service)
        self.assertEqual(len(service.accounts), 1)
        self.assertEqual(service.get_account("old")["status"], "异常")
        self.assertEqual(service.list_normal_tokens(), [])
        restarted = Service(copy.deepcopy(service.list_accounts()))
        self.install(restarted)
        self.assertEqual(restarted.list_normal_tokens(), [])
        with patch.object(module, "utcnow", return_value=NOW + timedelta(minutes=31)):
            self.assertEqual(restarted.list_normal_tokens(), ["old"])

    def test_automatic_off_and_disabled_skip_but_manual_retry_can_reenable(self):
        service = Service([account(), account("disabled", status="禁用")])
        self.install(service)
        self.config.update({"auto_relogin_after_refresh": False})
        with patch.object(module.subprocess, "run", return_value=worker_result()) as run:
            self.login(service)
            self.login(service, "disabled")
            self.assertFalse(run.called)
            self.login(service, "disabled", "manual_relogin", "disabled-progress")
            self.assertEqual(service.get_account("disabled")["status"], "正常")
            self.assertEqual(service.progress[-1], ("disabled-progress", "成功", None))
            service.update_account("old", {"last_credential_recovery_at": NOW.isoformat()})
            run.return_value = worker_result(access_token="old-new")
            self.login(service, "old", "manual_relogin", "manual-progress")
        self.assertTrue(run.called)
        self.assertEqual(service.progress[-1], ("manual-progress", "成功", None))
        self.assertEqual(len(service.accounts), 2)

    def test_manual_disabled_failure_remains_disabled_and_exposes_only_safe_reason(self):
        service = Service([account(status="禁用", last_credential_recovery_at=NOW.isoformat())])
        self.install(service)
        self.config.update({"auto_relogin_after_refresh": False})
        with patch.object(module.subprocess, "run", return_value=worker_result(ok=False, error="invalid_password")):
            self.login(service, event="manual_relogin", progress="disabled-failed")
        self.assertEqual(service.get_account("old")["status"], "禁用")
        self.assertEqual(service.get_account("old")["last_credential_recovery_error"], "invalid_password")
        self.assertEqual(service.progress[-1], ("disabled-failed", "禁用", "invalid_password"))

    def test_truncated_upstream_deactivation_message_is_not_a_temporary_mfa_failure(self):
        service = Service([account()])
        self.install(service)
        detail = '{"error":{"message":"You do not have an account because it has been deleted or deactivated."'
        with patch.object(module.subprocess, "run", return_value=worker_result(
            ok=False, error="mfa_verify_failed_403", detail=detail
        )):
            self.login(service, event="manual_relogin", progress="deactivated")
        self.assertEqual(service.get_account("old")["status"], "禁用")
        self.assertEqual(service.progress[-1], ("deactivated", "禁用", "account_deactivated"))

    def test_retries_abnormal_with_refresh_only_or_password_but_not_disabled_or_empty(self):
        service = Service([account("normal", status="正常"), account("refresh-only", password=""),
                           account("password-only", refresh_token=""), account("empty", password="", refresh_token=""),
                           account("disabled", status="禁用")])
        self.install(service)
        self.assertEqual(service.list_normal_tokens(), ["normal", "refresh-only", "password-only"])
        service.fail_fetch = True
        with self.assertRaises(RuntimeError):
            service.fetch_remote_info("refresh-only")
        self.assertEqual(service.list_normal_tokens(), ["password-only"])
        self.assertEqual(len(service.accounts), 5)
        service.update_account("password-only", {"last_credential_recovery_error": "account_deactivated"})
        self.assertEqual(service.list_normal_tokens(), [])
        with patch.object(module.subprocess, "run") as run:
            self.login(service, "password-only")
        self.assertFalse(run.called)

    def test_selected_refresh_keeps_disabled_on_failure_but_can_recover_after_verification(self):
        for succeeds in (True, False):
            with self.subTest(succeeds=succeeds):
                service = Service([account(status="禁用")])

                def fetch(token, event, defer_invalid_removal):
                    service.update_account(token, {"status": "异常", "quota": 0})
                    if not succeeds:
                        raise RuntimeError("invalid access token")
                    return service.update_account(token, {"status": "正常", "quota": 12})

                service.fetch_remote_info = fetch
                self.install(service)
                if succeeds:
                    self.assertEqual(service.fetch_remote_info("old")["status"], "正常")
                    self.assertEqual(service.get_account("old")["quota"], 12)
                else:
                    with self.assertRaises(RuntimeError):
                        service.fetch_remote_info("old")
                    self.assertEqual(service.get_account("old")["status"], "禁用")

    def test_concurrent_and_duplicate_logins_are_bounded_and_busy_accounts_retry_later(self):
        service = Service([account("a"), account("b"), account("c")])
        self.install(service)
        started = threading.Barrier(3)
        release = threading.Event()
        calls = []

        def run(*args, **kwargs):
            calls.append(json.loads(kwargs["input"])["accounts"][0]["email"])
            started.wait(timeout=3)
            release.wait(timeout=3)
            return worker_result(ok=False, error="login_failed")

        with patch.object(module.subprocess, "run", side_effect=run):
            threads = [threading.Thread(target=self.login, args=(service, t)) for t in ("a", "b")]
            for thread in threads:
                thread.start()
            started.wait(timeout=3)
            self.login(service, "a", "manual_relogin", "duplicate-progress")
            self.login(service, "c", "auto_relogin_after_refresh", "busy-progress")
            self.assertEqual(len(calls), 2)
            self.assertNotIn("last_credential_recovery_at", service.get_account("c"))
            release.set()
            for thread in threads:
                thread.join(timeout=3)
                self.assertFalse(thread.is_alive())
        self.assertEqual(service.list_normal_tokens(), ["c"])
        self.assertEqual([p[1] for p in service.progress], ["跳过", "跳过"])

    def test_selected_batch_queues_all_six_and_preserves_unselected_accounts(self):
        selected = [f"account-{i}" for i in range(6)]
        service = Service([account(t, status="禁用" if i % 2 else "异常") for i, t in enumerate(selected)]
                          + [account("unselected", status="正常")])
        self.install(service)
        started = threading.Barrier(3)
        release = threading.Event()
        calls = []
        active = peak = 0
        lock = threading.Lock()

        def run(*args, **kwargs):
            nonlocal active, peak
            email = json.loads(kwargs["input"])["accounts"][0]["email"]
            with lock:
                calls.append(email)
                first_pair = len(calls) <= 2
                active += 1
                peak = max(peak, active)
            if first_pair:
                started.wait(timeout=3)
                release.wait(timeout=3)
            with lock:
                active -= 1
            return worker_result(access_token="new-" + email)

        with patch.object(module.subprocess, "run", side_effect=run):
            result = service.re_login_accounts([*selected, selected[0]], "batch-six")
            started.wait(timeout=3)
            self.assertEqual(result["relogined"], 6)
            self.assertFalse(service.progress_states["batch-six"]["done"])
            self.assertEqual(len(calls), 2)
            release.set()
            self.assertTrue(service.progress_done["batch-six"].wait(timeout=3))
        state = service.progress_states["batch-six"]
        self.assertEqual((state["total"], state["processed"]), (6, 6))
        self.assertEqual([r["status"] for r in state["results"]], ["成功"] * 6)
        self.assertEqual(set(calls), {t + "@example.test" for t in selected})
        self.assertEqual(peak, 2)
        self.assertEqual(len(service.accounts), 7)
        self.assertEqual(service.get_account("unselected")["access_token"], "unselected")

    def test_selected_batch_reports_missing_credentials_and_empty_batch_finishes(self):
        service = Service([account("a"), account("no-password", password="")])
        self.install(service)
        with patch.object(module.subprocess, "run", return_value=worker_result()) as run:
            service.re_login_accounts(["a", "no-password", "missing"], "mixed")
            self.assertTrue(service.progress_done["mixed"].wait(timeout=3))
        self.assertEqual(run.call_count, 1)
        state = service.progress_states["mixed"]
        self.assertEqual((state["total"], state["processed"]), (3, 3))
        self.assertEqual(sorted(r["status"] for r in state["results"]), sorted(["成功", "跳过", "跳过"]))
        self.assertIn("缺少邮箱密码，请重新导入有效凭据", [r["error"] for r in state["results"]])
        service.re_login_accounts([], "empty")
        self.assertTrue(service.progress_states["empty"]["done"])

    def test_selected_account_newly_disabled_while_queued_is_not_reenabled(self):
        service = Service([account(t) for t in ("a", "b", "c")])
        self.install(service)
        started = threading.Barrier(3)
        release = threading.Event()
        calls = []

        def run(*args, **kwargs):
            email = json.loads(kwargs["input"])["accounts"][0]["email"]
            calls.append(email)
            if email != "c@example.test":
                started.wait(timeout=3)
                release.wait(timeout=3)
            return worker_result(access_token="new-" + email)

        with patch.object(module.subprocess, "run", side_effect=run):
            service.re_login_accounts(["a", "b", "c"], "disabled-queued")
            started.wait(timeout=3)
            service.update_account("c", {"status": "禁用"})
            release.set()
            self.assertTrue(service.progress_done["disabled-queued"].wait(timeout=3))
        self.assertEqual(len(calls), 2)
        self.assertEqual(service.get_account("c")["access_token"], "c")
        self.assertEqual(service.get_account("c")["status"], "禁用")
        self.assertEqual(sorted(r["status"] for r in service.progress_states["disabled-queued"]["results"]),
                         sorted(["成功", "成功", "跳过"]))

    def test_invalid_token_path_never_deletes_even_if_legacy_flag_is_reenabled(self):
        service = Service([account()])
        recovery = self.install(service)
        self.config.data["auto_remove_invalid_accounts"] = True
        self.config.data["auto_remove_rate_limited_accounts"] = True
        self.assertFalse(service.remove_invalid_token("old", "text_stream"))
        saved = service.get_account("old")
        self.assertIsNotNone(saved)
        self.assertEqual(saved["status"], "异常")
        self.assertEqual(saved["lifecycle_state"], "credential_invalid_pending")
        self.assertEqual(recovery.list_events() if recovery.event_path else [], [])

    def test_manual_refresh_cannot_disable_safe_defer_argument(self):
        service = Service([account()])
        seen = []

        def fetch(token, event, defer_invalid_removal):
            seen.append(defer_invalid_removal)
            raise RuntimeError("oauth_refresh_http_401: invalid_grant")

        service.fetch_remote_info = fetch
        self.install(service)
        with self.assertRaises(RuntimeError):
            service.fetch_remote_info("old", "manual_refresh", False)
        self.assertEqual(seen, [True])
        self.assertIsNotNone(service.get_account("old"))
        self.assertEqual(service.get_account("old")["lifecycle_state"], "credential_invalid_pending")

    def test_explicit_delete_is_recoverable_from_recycle_bin(self):
        import tempfile

        service = Service([account()])
        recovery = self.install(service)
        with tempfile.TemporaryDirectory() as directory:
            recovery.recycle_path = Path(directory) / "recycle.json"
            recovery.event_path = Path(directory) / "events.jsonl"
            result = service.delete_accounts(["old"], reason="user_delete", event="manual_delete")
            self.assertEqual(result["removed"], 1)
            records = recovery.list_recycle_bin()
            self.assertEqual(len(records), 1)
            self.assertEqual(service.restore_account_recycle_bin([records[0]["id"]]), {"restored": 1, "missing": []})
            self.assertIsNotNone(service.get_account("old"))

    def test_failure_kind_has_explicit_credential_and_transport_classes(self):
        self.assertEqual(module.failure_kind("oauth_refresh_http_401: invalid_grant"), "credential_invalid")
        self.assertEqual(module.failure_kind("HTTP 429 retry-after: 60"), "rate_limit")
        self.assertEqual(module.failure_kind("HTTP 503 upstream unavailable"), "upstream")
        self.assertEqual(module.failure_kind("TLS handshake timeout"), "network")
        self.assertEqual(module.failure_kind("account deleted or deactivated"), "account_deactivated")

    def test_manual_login_waits_for_automatic_slots_without_blocking_identity_lock(self):
        service = Service([account(t) for t in ("a", "b", "c")])
        recovery = self.install(service)
        started = threading.Barrier(3)
        release = threading.Event()
        waiting = threading.Event()
        calls = []
        acquire = recovery.slots.acquire

        def observed_acquire(blocking=True):
            if blocking:
                waiting.set()
            return acquire(blocking=blocking)

        def run(*args, **kwargs):
            email = json.loads(kwargs["input"])["accounts"][0]["email"]
            calls.append(email)
            if email != "c@example.test":
                started.wait(timeout=3)
                release.wait(timeout=3)
            return worker_result(ok=False, error="login_failed")

        with patch.object(module.subprocess, "run", side_effect=run), patch.object(recovery.slots, "acquire", side_effect=observed_acquire):
            automatic = [threading.Thread(target=self.login, args=(service, t)) for t in ("a", "b")]
            for t in automatic:
                t.start()
            started.wait(timeout=3)
            manual = threading.Thread(target=self.login, args=(service, "c", "manual_relogin", "waited"))
            manual.start()
            self.assertTrue(waiting.wait(timeout=3))
            self.login(service, "c", "manual_relogin", "duplicate-queued")
            self.assertEqual(service.progress[-1][0:2], ("duplicate-queued", "跳过"))
            self.assertEqual(len(calls), 2)
            release.set()
            for t in automatic + [manual]:
                t.join(timeout=3)
                self.assertFalse(t.is_alive())
        self.assertEqual(len(calls), 3)
        self.assertEqual(service.progress[-1][0], "waited")

    def test_successful_login_with_failed_verification_keeps_record_abnormal(self):
        service = Service([account()])
        service.fail_fetch = True
        self.install(service)
        with patch.object(module.subprocess, "run", return_value=worker_result()):
            self.login(service, event="manual_relogin", progress="verify-progress")
        self.assertEqual(len(service.accounts), 1)
        self.assertEqual(service.get_account("new")["status"], "异常")
        self.assertEqual(service.get_account("new")["quota"], 0)
        self.assertEqual(service.progress[-1][1], "异常")
        self.assertNotIn("do-not-expose-this-secret", json.dumps(self.logs + service.progress))

    def test_timeout_and_worker_output_do_not_leak_secrets(self):
        service = Service([account()])
        self.install(service)
        with patch.object(module.subprocess, "run", side_effect=subprocess.TimeoutExpired("worker", 180, output="secret")):
            self.login(service, event="manual_relogin", progress="timeout-progress")
        self.assertEqual(len(service.accounts), 1)
        self.assertNotIn("secret", json.dumps(self.logs + service.progress))

    def test_disabling_account_during_login_is_preserved_on_success_or_failure(self):
        for succeeds in (True, False):
            with self.subTest(succeeds=succeeds):
                service = Service([account()])
                self.install(service)

                def run(*args, **kwargs):
                    service.update_account("old", {"status": "禁用"})
                    if succeeds:
                        return worker_result()
                    raise subprocess.TimeoutExpired("worker", 180)

                with patch.object(module.subprocess, "run", side_effect=run):
                    self.login(service, event="manual_relogin", progress="disabled-during-login")
                self.assertEqual(service.get_account("old")["status"], "禁用")
                self.assertEqual(service.get_account("old")["access_token"], "old")
                self.assertEqual(service.progress[-1][1], "跳过")

    def test_deleting_account_during_manual_login_does_not_restore_it(self):
        for succeeds in (True, False):
            with self.subTest(succeeds=succeeds):
                service = Service([account()])
                self.install(service)

                def run(*args, **kwargs):
                    service.accounts.pop("old")
                    if succeeds:
                        return worker_result()
                    raise subprocess.TimeoutExpired("worker", 180)

                with patch.object(module.subprocess, "run", side_effect=run):
                    self.login(service, event="manual_relogin", progress="deleted-during-login")
                self.assertEqual(service.accounts, {})
                self.assertEqual(service.progress[-1][1], "跳过")


if __name__ == "__main__":
    unittest.main()
