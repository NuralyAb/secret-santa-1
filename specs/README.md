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
| N1 | [015-bot](015-bot/spec.md) | P1 |
| N2 | [016-marketplace](016-marketplace/spec.md) | P1 |
| N3 | [017-quick-questions](017-quick-questions/spec.md) | P1 |
| N4 | [018-santa-checklist](018-santa-checklist/spec.md) | P1 |
| N5 | [019-feed](019-feed/spec.md) | P2 |
| N6 | [020-organizer-hints](020-organizer-hints/spec.md) | P2 |
| N7 | [021-templates](021-templates/spec.md) | P2 |
| N8 | [022-repeat](022-repeat/spec.md) | P2 |
| N9 | [023-i18n](023-i18n/spec.md) | P2 |
| N10 | [024-joint-gift](024-joint-gift/spec.md) | P3 |
| N11 | [025-hidden-delivery](025-hidden-delivery/spec.md) | P3 |
| N12 | [026-anti-spoiler](026-anti-spoiler/spec.md) | P3 |
| N13 | [027-qr-handover](027-qr-handover/spec.md) | P3 |
| N14 | [028-backup-santa](028-backup-santa/spec.md) | P1 |
| N15 | [029-leave-after-draw](029-leave-after-draw/spec.md) | P2 |
| N16 | [030-sit-out](030-sit-out/spec.md) | P2 |
| N17 | [031-achievements](031-achievements/spec.md) | P2 |
| N18 | [032-mutual-rating](032-mutual-rating/spec.md) | P2 |
| N19 | [033-live-event](033-live-event/spec.md) | P2 |
| N20 | [034-group-tree](034-group-tree/spec.md) | P2 |
| N21 | [035-profile-photo](035-profile-photo/spec.md) | P1 |
| N22 | [036-corporate-roster](036-corporate-roster/spec.md) | P2 |

Общие правила: [constitution.md](constitution.md). Задачи: [tasks.md](tasks.md). Контракт API: `contracts/openapi.json` (генерируется из FastAPI, команда в README корня).

## Цикл на каждую фичу

1. `spec.md`: истории и критерии приемки (Given / When / Then).
2. Изменение контракта API.
3. Задачи в `tasks.md`, по 30-90 минут.
4. Каждый критерий приемки становится тестом.
5. Ревью против спеки и конституции.
