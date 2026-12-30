import base64
import contextlib
import importlib.util
import io
import json
import sys
import time
import unittest
from pathlib import Path
from unittest.mock import patch


WORKER_PATH = Path(__file__).resolve().parents[1] / "scripts" / "auth-worker.py"


def load_worker():
    spec = importlib.util.spec_from_file_location("auth_worker_under_test", WORKER_PATH)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


class AuthWorkerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.worker = load_worker()

    def test_parse_three_and_four_field_lines(self):
        three = self.worker.parse_credentials(
            "alice@example.com----password----JBSWY3DPEHPK3PXP"
        )
        four = self.worker.parse_credentials(
            "alice@example.com----password----JBSWY3DPEHPK3PXP----old-access-token"
        )
        self.assertEqual(three, [("alice@example.com", "password", "JBSWY3DPEHPK3PXP", "")])
        self.assertEqual(four, [("alice@example.com", "password", "JBSWY3DPEHPK3PXP", "old-access-token")])

    def test_future_exp_access_token_keeps_legacy_fast_path(self):
        # The import contract keeps the old fast path for a structurally
        # unexpired token. The Host enrollment step validates it and can ask
        # for a credential retry when the upstream rejects it.
        payload = base64.urlsafe_b64encode(
            json.dumps({"exp": int(time.time()) + 3600}).encode("utf-8")
        ).decode("ascii").rstrip("=")
        supplied_token = f"header.{payload}.invalid-signature"
        payload_in = {
            "action": "authenticate",
            "accounts": [{
                "id": "account-1",
                "email": "alice@example.com",
                "password": "password",
                "totp_secret": "JBSWY3DPEHPK3PXP",
                "access_token": supplied_token,
            }],
        }
        output = io.StringIO()
        with patch.object(self.worker, "login_with_password_and_totp", side_effect=AssertionError("fast path should not log in")), \
             patch.object(sys, "argv", [str(WORKER_PATH)]), \
             patch.object(sys, "stdin", io.StringIO(json.dumps(payload_in))), \
             contextlib.redirect_stdout(output):
            self.worker.main()

        response = json.loads(output.getvalue())
        self.assertTrue(response["results"][0]["ok"])
        self.assertEqual(response["results"][0]["access_token"], supplied_token)

    def test_force_password_login_ignores_future_access_token(self):
        calls = []

        def fake_login(email, password, totp_secret, proxy=""):
            calls.append((email, password, totp_secret, proxy))
            return {"ok": True, "access_token": "fresh-access-token"}

        payload_in = {
            "action": "authenticate",
            "force_password_login": True,
            "accounts": [{
                "id": "account-1",
                "email": "alice@example.com",
                "password": "password",
                "totp_secret": "JBSWY3DPEHPK3PXP",
                "access_token": "future-token",
            }],
        }
        output = io.StringIO()
        with patch.object(self.worker, "login_with_password_and_totp", side_effect=fake_login), \
             patch.object(sys, "argv", [str(WORKER_PATH)]), \
             patch.object(sys, "stdin", io.StringIO(json.dumps(payload_in))), \
             contextlib.redirect_stdout(output):
            self.worker.main()

        response = json.loads(output.getvalue())
        self.assertEqual(calls, [("alice@example.com", "password", "JBSWY3DPEHPK3PXP", "")])
        self.assertEqual(response["results"][0]["access_token"], "fresh-access-token")

    def test_four_field_input_with_old_token_uses_password_login(self):
        calls = []

        def fake_login(email, password, totp_secret, proxy=""):
            calls.append((email, password, totp_secret, proxy))
            return {"ok": True, "access_token": "fresh-access-token"}

        output = io.StringIO()
        with patch.object(self.worker, "login_with_password_and_totp", side_effect=fake_login), \
             patch.object(sys, "argv", [str(WORKER_PATH)]), \
             patch.object(sys, "stdin", io.StringIO(
                 "alice@example.com----password----JBSWY3DPEHPK3PXP----old-access-token"
             )), \
             contextlib.redirect_stdout(output):
            self.worker.main()

        self.assertIn("成功 1 个", output.getvalue())
        self.assertEqual(
            calls,
            [("alice@example.com", "password", "JBSWY3DPEHPK3PXP", "")],
        )

    def test_three_field_input_uses_password_login(self):
        calls = []

        def fake_login(email, password, totp_secret, proxy=""):
            calls.append((email, password, totp_secret, proxy))
            return {"ok": True, "access_token": "fresh-access-token"}

        output = io.StringIO()
        with patch.object(self.worker, "login_with_password_and_totp", side_effect=fake_login), \
             patch.object(sys, "argv", [str(WORKER_PATH)]), \
             patch.object(sys, "stdin", io.StringIO(
                 "alice@example.com----password----JBSWY3DPEHPK3PXP"
             )), \
             contextlib.redirect_stdout(output):
            self.worker.main()

        self.assertIn("成功 1 个", output.getvalue())
        self.assertEqual(
            calls,
            [("alice@example.com", "password", "JBSWY3DPEHPK3PXP", "")],
        )


if __name__ == "__main__":
    unittest.main()
