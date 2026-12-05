"""Spec 011-budget: the group budget as a cross-cutting rule."""

from dataclasses import dataclass, field


@dataclass
class BudgetCheck:
    subscore: float
    warnings: list[str] = field(default_factory=list)
    price_known: bool = True


def budget_subscore(price: float | None, budget_min: int, budget_max: int) -> BudgetCheck:
    if price is None:
        return BudgetCheck(0.5, ["Цена неизвестна: укажите ее, чтобы точнее оценить бюджет."], price_known=False)
    warnings: list[str] = []
    if budget_min <= price <= budget_max:
        score = 1.0
    else:
        bound = budget_min if price < budget_min else budget_max
        deviation = abs(price - bound) / bound if bound else 1.0
        score = 0.5 if deviation <= 0.2 else 0.0
    if budget_max and price > budget_max * 1.5:
        warnings.append(
            "Подарок заметно дороже договоренности в группе: остальные могут почувствовать неловкость."
        )
    elif price < budget_min and score == 0.0:
        warnings.append("Подарок заметно дешевле договоренности в группе.")
    return BudgetCheck(score, warnings)


def is_over_budget(price: int | None, budget_max: int) -> bool:
    return price is not None and price > budget_max
