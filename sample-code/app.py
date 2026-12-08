"""Entry point: the checkout flow for one customer."""

from orders import create_order, get_order_summary
from users import get_user_profile


def checkout(user_id, items, card_number):
    profile = get_user_profile(user_id)
    if profile is None:
        return {"ok": False, "reason": "unknown user"}
    result = create_order(user_id, items, card_number)
    if not result["ok"]:
        return result
    summary = get_order_summary(result["order"]["id"])
    return {"ok": True, "summary": summary}


def main():
    items = [{"id": "p1", "price": 12.50, "quantity": 2}]
    print(checkout("u1", items, "1234567812345678"))


if __name__ == "__main__":
    main()
