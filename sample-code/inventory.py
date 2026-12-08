"""Stock checks and reservations."""

from db import get_product


def check_stock(product_id, quantity):
    product = get_product(product_id)
    if product is None:
        return False
    return product["stock"] >= quantity


def reserve_stock(product_id, quantity):
    product = get_product(product_id)
    if product is None or product["stock"] < quantity:
        return False
    product["stock"] -= quantity
    return True


def release_stock(product_id, quantity):
    product = get_product(product_id)
    if product is None:
        return False
    product["stock"] += quantity
    return True
