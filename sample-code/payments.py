"""Payment handling for the shop."""

from config import TAX_RATE, CURRENCY


def validate_card(card_number):
    return isinstance(card_number, str) and len(card_number) == 16


def process_payment(user_id, amount, card_number):
    if not validate_card(card_number):
        return {"ok": False, "reason": "invalid card"}
    total = round(amount * (1 + TAX_RATE), 2)
    return {"ok": True, "charged": total, "currency": CURRENCY}


def refund_payment(order_id, amount):
    return {"ok": True, "order_id": order_id, "refunded": amount}
