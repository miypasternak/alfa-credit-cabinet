"""GET /metrics: формат Prometheus, метрики конвейера из базы и счётчики запросов по шаблону маршрута."""


async def test_metrics_exposes_pipeline_and_http(client):
    await client.get("/health")
    r = await client.get("/metrics")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/plain")
    body = r.text
    for name in (
        "http_requests_total",
        "http_request_duration_seconds_bucket",
        "credit_applications",
        "credit_manual_review_oldest_seconds",
        "credit_pipeline_source_retries",
        "credit_decision_seconds",
        "credit_decisions_24h",
    ):
        assert name in body, name
    assert 'route="/health"' in body


async def test_metrics_use_route_template_not_ids(client):
    await client.get("/api/v1/applications/00000000-0000-0000-0000-000000000000")
    body = (await client.get("/metrics")).text
    assert "00000000-0000-0000-0000-000000000000" not in body
