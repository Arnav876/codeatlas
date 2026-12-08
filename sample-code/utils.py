"""Small formatting helpers."""


def format_money(amount, currency="USD"):
    return f"{currency} {amount:.2f}"


def slugify(text):
    return text.strip().lower().replace(" ", "-")
