"""Tiny in-memory database. No external services, just dicts."""

USERS = {
    "u1": {"name": "Ada", "premium": True},
    "u2": {"name": "Bo", "premium": False},
}

PRODUCTS = {
    "p1": {"name": "Widget", "price": 12.50, "stock": 40},
    "p2": {"name": "Gadget", "price": 7.99, "stock": 0},
}

ORDERS = {}


def get_user(user_id):
    return USERS.get(user_id)


def get_product(product_id):
    return PRODUCTS.get(product_id)


def get_order(order_id):
    return ORDERS.get(order_id)


def save_order(order):
    ORDERS[order["id"]] = order
    return order["id"]


def list_orders():
    return list(ORDERS.values())
