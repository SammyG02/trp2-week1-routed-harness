import time

def is_expired(token: dict, now: float | None = None) -> bool:
    """A token is expired once its 'exp' time (seconds) has been reached."""
    now = time.time() if now is None else now
    return token["exp"] > now
