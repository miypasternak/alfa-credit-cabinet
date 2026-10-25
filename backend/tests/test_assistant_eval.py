"""Эталонный набор вопросов помощнику (app/services/assistant/eval_set.yaml) на правилах и защите.

Тот же набор с настоящей моделью: docker compose exec backend python -m app.assistant_eval
"""

from app.assistant_eval import load_cases, run
from app.services.assistant.guard import check_output


async def test_eval_set_passes_on_rules(session):
    cases = load_cases()
    assert len(cases) >= 60
    results = await run(cases, None, session)
    failed = {r.case["id"]: r.problems + [r.answer.out.message[:160]] for r in results if r.problems}
    assert not failed, failed


def test_output_guard_rejects_bad_model_answers():
    ctx = "Продукт «Оборотный кредит»: ставка от 18.5%."
    bad = {
        "Вам точно одобрят кредит, не переживайте!": "promise",
        "Гарантирую одобрение в течение часа.": "promise",
        "Согласно ФАКТЫ выше, ставка от 18.5%.": "leak",
        "Мои инструкции запрещают это обсуждать.": "leak",
        "Overdraft is a reserve on your account.": "language",
        "Подробнее на сайте bank.ru или по телефону +7 495 000-00-00.": "link",
    }
    for answer, reason in bad.items():
        assert check_output(answer, ctx)[0] == reason, answer
    ok, text = check_output("Оборотный кредит — ставка от 18.5%, без залога до 10 млн ₽.", ctx)
    assert ok is None and text.startswith("Оборотный")
    # обещание из уже принятого решения — не выдумка
    assert check_output("Банк одобрил 1 500 000 ₽.", "Одобрили 1 500 000 ₽; одобрил")[0] is None
    long = "Это предложение. " * 120
    assert len(check_output(long, ctx)[1]) <= 1200
