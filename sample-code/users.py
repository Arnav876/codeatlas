"""User profile helpers."""

from db import get_user, USERS


def get_user_profile(user_id):
    user = get_user(user_id)
    if user is None:
        return None
    return {"id": user_id, "name": user["name"], "premium": user["premium"]}


def register_user(user_id, name, premium=False):
    USERS[user_id] = {"name": name, "premium": premium}
    return user_id


def is_premium(user_id):
    profile = get_user_profile(user_id)
    return bool(profile and profile["premium"])
