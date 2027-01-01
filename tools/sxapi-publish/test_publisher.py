import unittest
from datetime import datetime, timezone, timedelta

from publisher import publish_once


NOW = datetime(2026, 12, 27, 2, 0, tzinfo=timezone.utc)
DRAW = {"source_draw_id": 113355, "source_lottery_type_id": 72, "draw_date": "2026-12-27", "lottery_code": "DOW-JONES-EXTRA", "result": None}
FIELDS = {"3_up": "753", "2_up": "53", "2_down": "60"}


def snapshot(state="clear", source_draw_id=113355, source_lottery_type_id=72, **extra):
    value = {
        "state": state,
        "payment_authorized": False,
        "source_draw_id": source_draw_id,
        "source_lottery_type_id": source_lottery_type_id,
        "draw_date": "2026-12-27",
        "checked_at": NOW.isoformat(),
        "result_present": False,
        "manual": False,
        "settled": False,
        "intent": False,
        "locked": False,
        "pending": False,
        "payout": False,
        "refund": False,
        "attempted": False,
    }
    value.update(extra)
    return value


class PublisherTests(unittest.TestCase):
    def setUp(self):
        self.posts = []
        self.chain = []

    def post(self, body):
        self.posts.append(body)
        event = {
            "event_id": 701,
            "event_type": "result",
            "source_event_id": body["source_event_id"],
            "payload_hash": "a" * 64,
            "payload": body["payload"],
            "payment_authorized": False,
        }
        self.chain.append(event)
        return event

    def test_72_and_74_require_explicit_clear(self):
        for state in ("unknown", "hold", "handled"):
            self.posts.clear()
            out = publish_once(
                draw=DRAW,
                code=DRAW["lottery_code"],
                fields=FIELDS,
                now=NOW, source_business_date=NOW.date().isoformat(),
                read_events=lambda: [],
                read_snapshot=lambda state=state: snapshot(state),
                publish=self.post,
            )
            self.assertEqual(out.status, "held")
            self.assertFalse(self.posts)

    def test_protected_markets_cannot_bypass_pre_publish_check(self):
        for market, code in [(72, "DOW-JONES-EXTRA"), (74, "DOW-JONES-TV")]:
            draw = dict(DRAW, source_lottery_type_id=market, lottery_code=code)
            def timeout():
                raise TimeoutError()
            for provider in (None, timeout, lambda: snapshot(source_lottery_type_id=market, draw_date="2026-12-26"),
                             lambda: snapshot(source_lottery_type_id=market, result_present=None),
                             lambda: snapshot(source_lottery_type_id=market, checked_at=(NOW-timedelta(seconds=11)).isoformat())):
                with self.subTest(market=market, provider=provider):
                    out = publish_once(draw=draw, code=code, fields=FIELDS, now=NOW, source_business_date=NOW.date().isoformat(), read_events=lambda: [],
                                       read_snapshot=provider, publish=self.post)
                    self.assertEqual(out.status, "held")
                    self.assertFalse(self.posts)

    def test_74_clear_posts_once_and_matching_retry_is_read_only(self):
        draw = dict(DRAW, source_lottery_type_id=74, lottery_code="DOW-JONES-TV")
        self.chain = []
        out = publish_once(draw=draw, code=draw["lottery_code"], fields=FIELDS, now=NOW, source_business_date=NOW.date().isoformat(),
                           read_events=lambda: self.chain, read_snapshot=lambda: snapshot(source_lottery_type_id=74), publish=self.post)
        self.assertEqual(out.status, "receipt_mismatch")
        self.assertEqual(len(self.posts), 1)
        # A malformed receipt/readback cannot cause a second POST on retry.
        out2 = publish_once(draw=draw, code=draw["lottery_code"], fields=FIELDS, now=NOW, source_business_date=NOW.date().isoformat(),
                            read_events=lambda: self.chain, read_snapshot=lambda: snapshot(), publish=self.post)
        self.assertEqual(out2.status, "delivered")
        self.assertEqual(len(self.posts), 1)

    def test_unknown_or_previous_day_never_posts(self):
        for market, code in [(72, "DOW-JONES-EXTRA"), (74, "DOW-JONES-TV")]:
            for day in (None, "", "2026-12-26", "2026-12-28"):
                draw = dict(DRAW, source_lottery_type_id=market, lottery_code=code)
                result = publish_once(draw=draw, code=code, fields=FIELDS, now=NOW, source_business_date=day,
                                      read_events=lambda: [], read_snapshot=lambda: snapshot(source_lottery_type_id=market),
                                      publish=self.post)
                self.assertEqual(result.status, "held")
        self.assertEqual(self.posts, [])

    def test_conflicting_head_never_treated_as_original(self):
        publish_once(draw=DRAW, code=DRAW["lottery_code"], fields=FIELDS, now=NOW, source_business_date=DRAW["draw_date"],
                     read_events=lambda: self.chain, read_snapshot=snapshot, publish=self.post)
        self.chain.append(dict(self.chain[0], event_id=702, payload={"fields": {"3_up": "001"}}))
        result = publish_once(draw=DRAW, code=DRAW["lottery_code"], fields=FIELDS, now=NOW,
                              read_events=lambda: self.chain, read_snapshot=snapshot, publish=self.post)
        self.assertEqual(result.status, "held")
        self.assertEqual(len(self.posts), 1)

    def test_conflict_and_existing_event_never_post(self):
        existing = {"event_id": 9, "event_type": "result", "source_event_id": "other", "payload": {"fields": {"3_up": "999"}}}
        out = publish_once(draw=DRAW, code=DRAW["lottery_code"], fields=FIELDS, now=NOW, source_business_date=NOW.date().isoformat(),
                           read_events=lambda: [existing], read_snapshot=lambda: snapshot(), publish=self.post)
        self.assertEqual(out.status, "held")
        self.assertFalse(self.posts)

    def test_non_target_keeps_callback_contract_without_snapshot(self):
        draw = dict(DRAW, source_lottery_type_id=30, lottery_code="DOW-JONES-VIP")
        out = publish_once(draw=draw, code=draw["lottery_code"], fields=FIELDS, now=NOW, source_business_date=NOW.date().isoformat(),
                           read_events=lambda: self.chain, read_snapshot=None, publish=self.post)
        self.assertEqual(out.status, "receipt_mismatch")
        self.assertEqual(len(self.posts), 1)


if __name__ == "__main__":
    unittest.main()
