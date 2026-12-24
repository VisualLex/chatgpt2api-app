"""Account retention and credential recovery for the managed backend."""
from datetime import datetime, timedelta, timezone
import hashlib
import json
from pathlib import Path
from queue import Empty, Queue
import re
import subprocess
import sys
from threading import BoundedSemaphore, Lock, Thread


def utcnow():
    return datetime.now(timezone.utc)


MANUAL_ERRORS = {"invalid_password", "need_verification_code", "mfa_challenge_requires_totp_secret",
                 "invalid_totp_secret_base32", "unsupported_country_region_territory", "account_deactivated"}


def failure_kind(error):
    text = str(error or "").lower()
    if "account_deactivated" in text:
        return "account_deactivated"
    if re.search(r"(?:http[ _]|failed_)429|rate_limit|too many requests", text):
        return "rate_limit"
    if re.search(r"timeout|timed out|network|proxy|connect|tls|dns|curl: \((?:6|7|28|35)\)", text):
        return "network"
    if re.search(r"(?:http[ _]|failed_)5\d\d", text):
        return "upstream"
    return "failed"


def backoff(account, prefix, kind, error, minimum=5):
    count = account.get(prefix + "_failures")
    count = min(count + 1, 8) if isinstance(count, int) and count > 0 else 1
    base = max(minimum, {"rate_limit": 60, "upstream": 15}.get(kind, 5))
    seconds = min(base * 2 ** (count - 1), 360) * 60
    hint = re.search(r"""retry[-_]after["']?\s*[:=]\s*["']?(\d{1,9})\b""", str(error), re.I)
    if hint:
        seconds = max(seconds, int(hint[1]))
    return {prefix + "_failures": count, prefix + "_retry_at": (utcnow() + timedelta(seconds=seconds)).isoformat()}


class AccountRecovery:
    def __init__(self, service, config, log_service, worker_path):
        self.service = service
        self.config = config
        self.log_service = log_service
        self.worker_path = Path(worker_path)
        self.original_prepare = service._prepare_account_payload
        self.original_due_at = service._refresh_token_keepalive_due_at
        self.original_refresh = service.refresh_access_token
        self.original_fetch = service.fetch_remote_info
        self.original_list = service.list_accounts
        self.original_apply = service._apply_refreshed_tokens
        self.original_error = service._record_token_refresh_error
        self.next_quota_check = None
        self.refresh_lock = Lock()
        self.slots = BoundedSemaphore(2)
        self.lock = Lock()
        self.running = set()

    @staticmethod
    def has_password(account):
        return bool(str(account.get("email") or "").strip() and str(account.get("password") or "").strip())

    def prepare_account_payload(self, item):
        payload = self.original_prepare(item)
        if not payload:
            return payload
        refresh = str(payload.get("refresh_token") or "").strip()
        if not refresh:
            payload.pop("refresh_token", None)
        else:
            current = self.service.get_account(payload["access_token"])
            if current and refresh != current.get("refresh_token"):
                payload.update(last_token_refresh_error=None, last_token_refresh_error_at=None,
                               renewal_failures=0, renewal_retry_at=None)
        return payload

    def waiting(self, account, prefix):
        until = self.service._parse_time(account.get(prefix + "_retry_at"))
        return bool(until and until > utcnow())

    def cooling_down(self, account):
        last = self.service._parse_time(account.get("last_credential_recovery_at"))
        return (account.get("last_credential_recovery_error") in MANUAL_ERRORS
                or self.waiting(account, "recovery") or self.waiting(account, "check")
                or self.waiting(account, "renewal")
                or bool(last and utcnow() - last < timedelta(minutes=30)))

    def list_limited_tokens(self):
        now = utcnow()
        return [a["access_token"] for a in self.original_list()
                if a.get("status") == "限流" and a.get("access_token") and not self.waiting(a, "check")
                and (self.service._parse_time(a.get("restore_at")) or now) <= now]

    def list_refresh_tokens(self):
        now = utcnow()
        accounts = self.original_list()
        sweep = self.next_quota_check is None or now >= self.next_quota_check
        tokens = [a["access_token"] for a in accounts if a.get("status") == "正常" and a.get("access_token")
                  and (sweep or a.get("check_retry_at")) and not self.waiting(a, "check")]
        if sweep:
            self.next_quota_check = now + timedelta(hours=6)
        if not self.config.auto_relogin_after_refresh:
            return tokens
        retries = [
            a["access_token"] for a in accounts
            if a.get("status") == "异常" and a.get("access_token")
            and (self.has_password(a) or (a.get("refresh_token") and not self.rejected(a)))
            and not self.cooling_down(a)
        ]
        return list(dict.fromkeys([*tokens, *retries[:2]]))

    def list_expiring_tokens(self):
        # The watcher sends this list through quota verification, including password recovery.
        now = utcnow().timestamp()
        return [
            a["access_token"] for a in self.original_list()
            if a.get("status") == "正常" and a.get("access_token")
            and not self.waiting(a, "check") and not self.waiting(a, "renewal")
            and (a.get("invalid_count") or 0 < self.service._jwt_exp(a["access_token"]) <= now)
        ]

    @staticmethod
    def rejected(account):
        error = str(account.get("last_token_refresh_error") or "").lower()
        return any(code in error for code in (
            "refresh_token_reused", "refresh_token_expired", "refresh_token_invalidated",
            "refresh_token_revoked", "token_revoked", "invalid_grant", "app_session_terminated",
        ))

    def renewal_time(self, account, exp):
        # A freshly issued short-lived token must not immediately qualify again.
        try:
            anchor = self.service._refresh_token_keepalive_anchor(account)
        except (OverflowError, OSError, ValueError):
            anchor = None
        lead = 96 * 3600
        if anchor and anchor.timestamp() < exp:
            lead = min(lead, (exp - anchor.timestamp()) / 2)
        return exp - lead

    def list_accounts(self):
        # Attach display-only dates to the copies returned by the pinned backend.
        items = self.original_list()
        now = utcnow()
        for account in items:
            exp = self.service._jwt_exp(account["access_token"])
            account["access_expires_at"] = exp if 0 < exp < 253402300800 else None
            account["next_renewal_at"] = None
            if (account.get("status") not in {"正常", "限流"} or not account.get("refresh_token")
                    or self.rejected(account) or not account["access_expires_at"] or exp <= now.timestamp()):
                continue
            due = self.renewal_time(account, exp)
            failure = self.service._parse_time(account.get("last_token_refresh_error_at"))
            retry = self.service._parse_time(account.get("renewal_retry_at"))
            if failure:
                due = max(due, failure.timestamp() + self.service._REFRESH_TOKEN_KEEPALIVE_ERROR_BACKOFF_SECONDS)
            if retry:
                due = max(due, retry.timestamp())
            if due < exp:
                account["next_renewal_at"] = int(due)
        return items

    def renewal_due_at(self, account, now):
        if (account.get("status") not in {"正常", "限流"} or not str(account.get("refresh_token") or "").strip()
                or self.rejected(account) or self.waiting(account, "renewal")
                or self.service._recent_refresh_token_keepalive_error(account, now)):
            return None
        exp = self.service._jwt_exp(account["access_token"])
        if not exp:
            return self.original_due_at(account, now)
        if exp <= now.timestamp():
            return None
        due = self.renewal_time(account, exp)
        return datetime.fromtimestamp(due, timezone.utc) if due <= now.timestamp() else None

    def refresh_access_token(self, access_token, *, force=False, event="refresh_access_token"):
        # Recheck after waiting: a foreground request may already have rotated the grant.
        with self.refresh_lock:
            account = self.service.get_account(access_token)
            if not account:
                return access_token
            current = account["access_token"]
            if (current != access_token or not account.get("refresh_token") or self.rejected(account)
                    or self.waiting(account, "renewal") or self.service._recent_token_refresh_error(account)):
                return current
            if event == "refresh_token_keepalive" and self.renewal_due_at(account, utcnow()) is None:
                return current
            if not force:
                exp = self.service._jwt_exp(current)
                if exp and self.renewal_time(account, exp) > utcnow().timestamp():
                    return current
            return self.original_refresh(current, force=force, event=event)

    def record_renewal(self, token, event, error=None):
        account = self.service.get_account(token)
        if not account:
            return
        kind = "success" if error is None else "rejected" if self.rejected(account) else failure_kind(error)
        entry = {"at": utcnow().isoformat(), "result": kind, "background": event == "refresh_token_keepalive"}
        history = account.get("renewal_history")
        updates = {"renewal_history": [entry] + (history[:9] if isinstance(history, list) else []),
                   "renewal_failures": 0, "renewal_retry_at": None}
        if kind == "account_deactivated":
            updates.update(status="禁用", last_credential_recovery_error=kind)
        elif kind not in ("success", "rejected"):
            updates.update(backoff(account, "renewal", kind, error))
        self.service.update_account(token, updates, quiet=True)

    def apply_renewal(self, old_access_token, token_data, event):
        token = self.original_apply(old_access_token, token_data, event)
        self.record_renewal(token, event)
        return token

    def renewal_error(self, access_token, event, error):
        self.original_error(access_token, event, error)
        self.record_renewal(access_token, event, error)

    def fetch_remote_info(self, access_token, event="fetch_remote_info", defer_invalid_removal=True):
        account = self.service.get_account(access_token)
        refresh_only_retry = bool(
            account and account.get("status") == "异常" and account.get("refresh_token")
            and not self.has_password(account)
        )
        try:
            result = self.original_fetch(access_token, event, defer_invalid_removal)
        except Exception as exc:
            kind = failure_kind(exc)
            if account and account.get("status") == "禁用" and self.service.get_account(access_token):
                self.service.update_account(access_token, {"status": "禁用", "quota": 0}, quiet=True)
            elif account and kind in {"network", "upstream", "rate_limit"}:
                self.service.update_account(access_token, {
                    "check_error": kind, **backoff(account, "check", kind, exc)
                }, quiet=True)
            if refresh_only_retry:
                self.service.update_account(access_token, {
                    "last_credential_recovery_at": utcnow().isoformat(),
                    "last_credential_recovery_error": "refresh_failed",
                }, quiet=True)
            raise
        if result is not None and account and (refresh_only_retry or account.get("check_error")):
            updates = {"check_error": None, "check_failures": 0, "check_retry_at": None}
            if refresh_only_retry:
                updates["last_credential_recovery_error"] = None
            self.service.update_account(access_token, updates, quiet=True)
        return result

    @staticmethod
    def worker_error(result):
        # Only fixed error codes leave the worker; its detail/stderr can contain credentials.
        detail = str(result.get("detail") or "").lower()
        if "account_deactivated" in detail or "you do not have an account because it has been deleted or deactivated" in detail:
            return "account_deactivated"
        error = str(result.get("error") or "")
        if error in {"invalid_password", "need_verification_code", "mfa_challenge_requires_totp_secret",
                     "invalid_totp_secret_base32", "rate_limit_exceeded", "unsupported_country_region_territory",
                     "account_deactivated"} or re.fullmatch(r"(?:mfa_verify|password_verify|token_exchange)_failed_\d{3}", error):
            return error
        return "login_failed"

    def progress(self, progress_id, token, status, error=None):
        if progress_id:
            self.service.update_relogin_progress(progress_id, token, status, error)

    def re_login_accounts(self, access_tokens, progress_id=None):
        tokens = list(dict.fromkeys(t for t in access_tokens if t))
        result = {"relogined": len(tokens), "skipped": 0, "errors": [], "items": []}
        if progress_id:
            self.service.init_relogin_progress(progress_id, len(tokens))
        if not tokens:
            if progress_id:
                self.service.finish_relogin_progress(progress_id, result=result)
            return result
        pending = Queue()
        for token in tokens:
            account = self.service.get_account(token)
            pending.put((token, bool(account and account.get("status") == "禁用")))

        def worker():
            while True:
                try:
                    token, initial_disabled = pending.get_nowait()
                except Empty:
                    return
                self.relogin(token, "", "", "manual_relogin", progress_id, initial_disabled)

        for _ in range(min(2, len(tokens))):
            Thread(target=worker, daemon=True).start()
        return result

    def relogin(self, access_token, email, password, event, progress_id=None, initial_disabled=None):
        account = self.service.get_account(access_token)
        manual = event == "manual_relogin"
        if initial_disabled is None:
            initial_disabled = bool(manual and account and account.get("status") == "禁用")
        if not account or (account.get("status") == "禁用" and not initial_disabled):
            self.progress(progress_id, access_token, "跳过", "账号不存在或已禁用")
            return
        if not manual and (not self.config.auto_relogin_after_refresh or self.cooling_down(account)):
            self.progress(progress_id, access_token, "跳过", "自动恢复已关闭或处于重试等待期")
            return
        if not self.has_password(account):
            self.progress(progress_id, access_token, "跳过", "缺少邮箱密码，请重新导入有效凭据")
            return
        identity = str(account.get("email") or account["access_token"]).strip().lower()
        with self.lock:
            if identity in self.running:
                self.progress(progress_id, access_token, "跳过", "凭据恢复正在进行，请稍后重试")
                return
            self.running.add(identity)
        if not self.slots.acquire(blocking=manual):
            with self.lock:
                self.running.discard(identity)
            self.progress(progress_id, access_token, "跳过", "凭据恢复正在进行，请稍后重试")
            return
        token = access_token
        error = "login_failed"
        try:
            account = self.service.get_account(token)
            if not account or (account.get("status") == "禁用" and not initial_disabled):
                self.progress(progress_id, access_token, "跳过", "账号已移除或禁用")
                return
            self.service.update_account(token, {"last_credential_recovery_at": utcnow().isoformat()}, quiet=True)
            target = {"id": "recovery", "email": account["email"], "password": account["password"],
                      "totp_secret": str(account.get("totp_secret") or account.get("auxiliary") or ""),
                      "access_token": "", "refresh_token": ""}
            process = subprocess.run(
                [sys.executable, str(self.worker_path)], input=json.dumps({"action": "authenticate", "accounts": [target]}),
                capture_output=True, text=True, encoding="utf-8", timeout=180,
                cwd=str(self.worker_path.parent),
                **({"creationflags": subprocess.CREATE_NO_WINDOW} if sys.platform == "win32" else {}),
            )
            if process.returncode:
                raise RuntimeError("worker_failed")
            results = json.loads(process.stdout).get("results", [])
            result = next((r for r in results if r.get("id") == "recovery"), {})
            if not result.get("ok") or not str(result.get("access_token") or "").strip():
                error = self.worker_error(result)
                raise RuntimeError("login_failed")
            current = self.service.get_account(token)
            if not current or (current.get("status") == "禁用" and not initial_disabled):
                self.progress(progress_id, access_token, "跳过", "账号已移除或禁用")
                return
            tokens = {
                k: str(result.get(k) or "").strip() for k in ("access_token", "refresh_token", "id_token")
            }
            token = self.original_apply(token, tokens, f"{event}:credential_recovery")
            updates = {"status": "异常", "quota": 0}
            if tokens["refresh_token"] and tokens["refresh_token"] != current.get("refresh_token"):
                updates.update(renewal_failures=0, renewal_retry_at=None)
            # The backend clears refresh errors even when it keeps the rejected grant.
            if self.rejected(current) and tokens["refresh_token"] in ("", current.get("refresh_token")):
                updates.update({k: current.get(k) for k in ("last_token_refresh_error", "last_token_refresh_error_at")})
            self.service.update_account(token, updates, quiet=True)
            error = "verification_failed"
            verified = self.original_fetch(token, f"{event}:credential_recovery", False)
            if not verified or verified.get("status") not in {"正常", "限流"}:
                raise RuntimeError("verification_failed")
            self.service.update_account(token, {"last_credential_recovery_error": None,
                                        "recovery_retry_at": None, "recovery_failures": 0,
                                        "check_error": None, "check_retry_at": None, "check_failures": 0}, quiet=True)
            self.log_service.add("account", "自动更新凭证成功", {
                "source": event, "account": hashlib.sha256(identity.encode()).hexdigest()[:12],
            })
            self.progress(progress_id, access_token, "成功")
        except Exception as exc:
            current = self.service.get_account(token)
            if not current or (current.get("status") == "禁用" and not initial_disabled):
                self.progress(progress_id, access_token, "跳过", "账号已移除或禁用")
                return
            if isinstance(exc, subprocess.TimeoutExpired):
                error = "login_timeout"
            status = "禁用" if initial_disabled or error == "account_deactivated" else "异常"
            self.service.update_account(token, {
                "status": status, "quota": 0,
                "last_credential_recovery_at": utcnow().isoformat(),
                "last_credential_recovery_error": error,
                **({"recovery_retry_at": None, "recovery_failures": 0} if error in MANUAL_ERRORS
                   else backoff(current, "recovery", failure_kind(error), error, minimum=30)),
            }, quiet=True)
            self.log_service.add("account", "自动更新凭证失败，保留账号", {
                "source": event, "account": hashlib.sha256(identity.encode()).hexdigest()[:12], "error": error,
            })
            self.progress(progress_id, access_token, status, error)
        finally:
            with self.lock:
                self.running.discard(identity)
                self.slots.release()


def install_account_recovery(service, config, log_service, worker_path):
    """Migrate saved defaults once, then install wrappers before the watcher starts."""
    if getattr(service, "_dsh_account_recovery", None) is not None:
        return service._dsh_account_recovery
    if config.data.get("dsh_account_recovery_version") != 1:
        config.update({"auto_remove_invalid_accounts": False, "auto_remove_rate_limited_accounts": False,
                       "auto_relogin_after_refresh": True, "dsh_account_recovery_version": 1})
    recovery = AccountRecovery(service, config, log_service, worker_path)
    service._prepare_account_payload = recovery.prepare_account_payload
    service._password_re_login_thread = recovery.relogin
    service.re_login_accounts = recovery.re_login_accounts
    service.list_normal_tokens = recovery.list_refresh_tokens
    service.list_accounts = recovery.list_accounts
    service.list_limited_tokens = recovery.list_limited_tokens
    service._apply_refreshed_tokens = recovery.apply_renewal
    service._record_token_refresh_error = recovery.renewal_error
    service.list_expiring_access_tokens = recovery.list_expiring_tokens
    service._refresh_token_keepalive_due_at = recovery.renewal_due_at
    service.refresh_access_token = recovery.refresh_access_token
    service.fetch_remote_info = recovery.fetch_remote_info
    service._dsh_account_recovery = recovery
    return recovery
