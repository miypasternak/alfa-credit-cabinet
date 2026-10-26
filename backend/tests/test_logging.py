from app.core.logging import mask_pii


def test_pii_is_masked_in_logs():
    assert mask_pii("login coffee@demo.ru inn 7705123452") == "login c***@demo.ru inn 77******52"
