"""L'enrolement porte le secret attendu par Excubia (x-enrollment-secret).

pytest tests/   ou   python tests/test_enroll.py
"""
import excubia_edge.backend_client as bc
from excubia_edge import config


def test_enroll_sends_secret_header():
    sent = {}
    real_post = bc.requests.post
    bc.requests.post = lambda url, **kw: sent.update(url=url, **kw)
    config.DEVICE_ENROLLMENT_SECRET = "s3cret"
    try:
        bc.BackendClient("excubia").register_machine({"name": "j1"})
    finally:
        bc.requests.post = real_post
    assert sent["url"] == "http://excubia:3001/jetsons/enroll"
    assert sent["headers"]["x-enrollment-secret"] == "s3cret"


def test_enroll_refuses_without_secret():
    config.DEVICE_ENROLLMENT_SECRET = ""
    try:
        bc.BackendClient("excubia").register_machine({"name": "j1"})
    except RuntimeError:
        return
    raise AssertionError("enrolement parti sans secret")


if __name__ == "__main__":
    test_enroll_sends_secret_header()
    test_enroll_refuses_without_secret()
    print("ok")
