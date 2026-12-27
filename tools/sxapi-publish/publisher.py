"""Idempotent SXAPI result publisher used by the FeeJ candidate lane.

This module has no network, database, payment, or provider code. Production
adapters supply read_events, read_snapshot, and publish callbacks. A failed
readback is never retried in this call, which prevents a second POST after an
unknown outcome.
"""
from __future__ import annotations

from dataclasses import dataclass
from hashlib import sha256
import json
from typing import Any, Callable, Mapping, Sequence
from uuid import NAMESPACE_URL, uuid5

from round_guard import GuardRejected, PROTECTED_MARKETS, check


@dataclass(frozen=True)
class Outcome:
    status: str
    reason: str
    posted: bool = False
    event_id: int | None = None


def _canonical(value: Any) -> str:
    return json.dumps(value, ensure_ascii=True, sort_keys=True, separators=(",", ":"))


def _payload_hash(fields: Mapping[str, Any]) -> str:
    return sha256(_canonical({"fields": dict(fields)}).encode()).hexdigest()


def _event_id(draw_id: int, code: str) -> str:
    return "sxbot:lotto:" + uuid5(NAMESPACE_URL, f"sxapi/result/{draw_id}/{code}").hex


def _result_events(events: Sequence[Mapping[str, Any]]) -> list[Mapping[str, Any]]:
    return [event for event in events if event.get("event_type") == "result"]


def publish_once(
    *,
    draw: Mapping[str, Any],
    code: str,
    fields: Mapping[str, Any],
    now,
    read_events: Callable[[], Sequence[Mapping[str, Any]]],
    read_snapshot: Callable[[], Mapping[str, Any] | None] | None,
    publish: Callable[[Mapping[str, Any]], Mapping[str, Any]],
) -> Outcome:
    """Publish at most one result after an immediate guard and readback.

    The callback is called once at most. Existing identical events are returned
    as delivered without a POST. A different existing result is held for manual
    correction and is never overwritten here.
    """
    market_id = draw.get("source_lottery_type_id")
    draw_id = draw.get("source_draw_id")
    draw_date = draw.get("draw_date")
    if not isinstance(market_id, int) or not isinstance(draw_id, int) or not isinstance(draw_date, str):
        return Outcome("held", "draw identity is incomplete")
    source_event_id = _event_id(draw_id, code)
    expected_hash = _payload_hash(fields)
    events = _result_events(read_events())
    for event in events:
        payload = event.get("payload") or {}
        same_id = event.get("source_event_id") == source_event_id
        same_payload = payload.get("fields") == dict(fields)
        if same_id and same_payload:
            return Outcome("delivered", "matching source event already exists", event_id=event.get("event_id"))
        if same_id or same_payload or events:
            return Outcome("held", "draw already has a result or conflicting event")

    if market_id in PROTECTED_MARKETS:
        if read_snapshot is None:
            return Outcome("held", "settlement snapshot unavailable")
        try:
            snapshot = read_snapshot()
            check(
                market_id=market_id,
                draw_id=draw_id,
                draw_date=draw_date,
                draw_code=code,
                draw=draw,
                snapshot=snapshot,
                now=now,
            )
        except GuardRejected as exc:
            return Outcome("held", str(exc))
        except (TimeoutError, OSError, ValueError):
            return Outcome("held", "settlement snapshot unavailable")

    body = {
        "source_draw_id": draw_id,
        "source_lottery_type_id": market_id,
        "draw_date": draw_date,
        "event_type": "result",
        "action": "publish",
        "source_event_id": source_event_id,
        "payload": {"fields": dict(fields)},
    }
    try:
        receipt = publish(body)
    except Exception as exc:
        return Outcome("pending", "POST outcome unknown: " + type(exc).__name__)
    if (
        not isinstance(receipt, Mapping)
        or receipt.get("payment_authorized") is not False
        or receipt.get("event_type") != "result"
        or receipt.get("source_event_id") != source_event_id
        or receipt.get("payload_hash") != expected_hash
        or type(receipt.get("event_id")) is not int
        or receipt["event_id"] <= 0
    ):
        return Outcome("receipt_mismatch", "receipt failed the no-payment identity check", posted=True)
    after = _result_events(read_events())
    matching = next((event for event in after if event.get("event_id") == receipt["event_id"]), None)
    if not matching or (matching.get("payload") or {}).get("fields") != dict(fields):
        return Outcome("receipt_mismatch", "readback did not match the receipt", posted=True, event_id=receipt["event_id"])
    return Outcome("delivered", "published and read back", posted=True, event_id=receipt["event_id"])
