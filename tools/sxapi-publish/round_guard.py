"""Fail-closed pre-publish guard for the two protected source markets.

The guard is deliberately transport-agnostic. The caller supplies the read-only
settlement snapshot, so this module cannot publish, settle, or change balances.
"""
from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Any, Mapping

MARKET_CODES = {72: "DOW-JONES-EXTRA", 74: "DOW-JONES-TV"}
PROTECTED_MARKETS = frozenset(MARKET_CODES)
SAFE_STATE = "clear"
MAX_SNAPSHOT_AGE_SECONDS = 10


class GuardRejected(RuntimeError):
    """The draw is not proven safe for a result publish."""


def _timestamp(value: Any) -> datetime:
    if not isinstance(value, str):
        raise GuardRejected("missing snapshot timestamp")
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as exc:
        raise GuardRejected("invalid snapshot timestamp") from exc
    if parsed.tzinfo is None:
        raise GuardRejected("snapshot timestamp must include timezone")
    return parsed.astimezone(timezone.utc)


def check(
    *,
    market_id: int,
    draw_id: int,
    draw_date: str,
    draw_code: str,
    draw: Mapping[str, Any],
    snapshot: Mapping[str, Any] | None,
    now: datetime,
) -> None:
    """Raise GuardRejected unless the draw is explicitly safe to publish.

    Markets outside 72/74 keep the existing sender policy. For 72/74 every
    identity, state, freshness, and settlement flag must be explicit. Empty or
    unknown evidence never means clear.
    """
    if market_id not in PROTECTED_MARKETS:
        return
    if draw_code != MARKET_CODES[market_id]:
        raise GuardRejected("market code mismatch")
    if date.fromisoformat(draw_date).isoformat() != draw_date:
        raise GuardRejected("invalid business date")
    if type(draw_id) is not int or draw_id <= 0:
        raise GuardRejected("invalid draw id")
    if draw.get("source_draw_id") != draw_id:
        raise GuardRejected("draw id mismatch")
    if draw.get("source_lottery_type_id") != market_id:
        raise GuardRejected("market id mismatch")
    if draw.get("draw_date") != draw_date or draw.get("lottery_code") != draw_code:
        raise GuardRejected("draw identity mismatch")
    if "result" not in draw or draw["result"] is not None:
        raise GuardRejected("draw already has a result")
    if not isinstance(snapshot, Mapping):
        raise GuardRejected("settlement snapshot unavailable")
    if snapshot.get("payment_authorized") is not False:
        raise GuardRejected("payment boundary missing")
    if snapshot.get("state") != SAFE_STATE:
        raise GuardRejected("settlement state is not clear")
    if snapshot.get("source_draw_id") != draw_id:
        raise GuardRejected("snapshot draw id mismatch")
    if snapshot.get("source_lottery_type_id") != market_id:
        raise GuardRejected("snapshot market id mismatch")
    if snapshot.get("draw_date") != draw_date:
        raise GuardRejected("snapshot date mismatch")
    if snapshot.get("result_present") is not False:
        raise GuardRejected("snapshot reports an existing result")
    for flag in ("manual", "settled", "intent", "locked", "pending", "payout", "refund", "attempted"):
        if snapshot.get(flag) is not False:
            raise GuardRejected("unsafe settlement flag: " + flag)
    checked = _timestamp(snapshot.get("checked_at"))
    if now.utcoffset() is None:
        raise GuardRejected("wall clock must include timezone")
    current = now.astimezone(timezone.utc)
    age = (current - checked).total_seconds()
    if age < 0 or age > MAX_SNAPSHOT_AGE_SECONDS:
        raise GuardRejected("settlement snapshot is stale")
