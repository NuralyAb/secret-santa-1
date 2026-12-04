# Спеки

Подход: Spec Driven Development. Сначала спека и критерии приемки, потом контракт API, потом код и тесты.

| ID | Спека | Приоритет |
| --- | --- | --- |
| M1 | [001-auth](001-auth/spec.md) | MVP |
| M2 | [002-groups](002-groups/spec.md) | MVP |
| M3 | [003-wishlist](003-wishlist/spec.md) | MVP |
| M4 | [004-draw](004-draw/spec.md) | MVP |
| M5 | [005-anonymity](005-anonymity/spec.md) | MVP |
| M6 | [006-chat](006-chat/spec.md) | MVP |
| M7 | [007-statuses](007-statuses/spec.md) | MVP |
| M8 | [008-notifications](008-notifications/spec.md) | MVP |
| M9 | [009-design](009-design/spec.md) | MVP |
| M10 | [010-account-deletion](010-account-deletion/spec.md) | MVP |
| B1 | [011-budget](011-budget/spec.md) | MVP (сквозное правило) |
| F1 | [012-gift-profile](012-gift-profile/spec.md) | Дифференциатор |
| F2 | [013-gift-score](013-gift-score/spec.md) | Дифференциатор |
| R1 | [014-reveal](014-reveal/spec.md) | Бонус P1 |

Общие правила: [constitution.md](constitution.md). Задачи: [tasks.md](tasks.md). Контракт API: `contracts/openapi.json` (генерируется из FastAPI, команда в README корня).

## Цикл на каждую фичу

1. `spec.md`: истории и критерии приемки (Given / When / Then).
2. Изменение контракта API.
3. Задачи в `tasks.md`, по 30-90 минут.
4. Каждый критерий приемки становится тестом.
5. Ревью против спеки и конституции.
