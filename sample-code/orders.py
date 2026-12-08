"""Order creation and totals. This is the customer-transaction workflow."""

from db import save_order, get_order
from inventory import check_stock, reserve_stock, release_stock
from payments import process_payment, refund_payment
from users import get_user_profile, is_premium
from utils import format_money
from config import SHIPPING_FLAT


def get_order_total(items):
    total = 0.0
    for item in items:
        total += item["price"] * item["quantity"]
    return round(total, 2)


def create_order(user_id, items, card_number):
    profile = get_user_profile(user_id)
    if profile is None:
        return {"ok": False, "reason": "unknown user"}
    for item in items:
        if not check_stock(item["id"], item["quantity"]):
            return {"ok": False, "reason": "out of stock"}
    for item in items:
        reserve_stock(item["id"], item["quantity"])
    amount = get_order_total(items)
    if is_premium(user_id):
        amount = round(amount * 0.95, 2)
    payment = process_payment(user_id, amount, card_number)
    if not payment["ok"]:
        for item in items:
            release_stock(item["id"], item["quantity"])
        return {"ok": False, "reason": payment["reason"]}
    order = {"id": "o1", "user": user_id, "items": items,
             "total": amount + SHIPPING_FLAT}
    save_order(order)
    return {"ok": True, "order": order}


def cancel_order(order_id):
    order = get_order(order_id)
    if order is None:
        return {"ok": False, "reason": "unknown order"}
    for item in order["items"]:
        release_stock(item["id"], item["quantity"])
    refund_payment(order_id, order["total"])
    return {"ok": True}


def get_order_summary(order_id):
    order = get_order(order_id)
    if order is None:
        return None
    return {"id": order["id"], "user": order["user"],
            "total": order["total"],
            "total_display": format_money(order["total"])}
