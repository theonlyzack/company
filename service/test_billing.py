from decimal import Decimal
from unittest import TestCase
from unittest.mock import Mock, patch
from uuid import uuid4
import hashlib
import hmac

from fastapi import HTTPException
from . import billing
from .db import Actor


class StripeBillingTests(TestCase):
    def test_signature_uses_timestamp_and_exact_body(self):
        body = b'{"type":"customer.subscription.updated"}'
        digest = hmac.new(b"test-secret", b"1234." + body, hashlib.sha256).hexdigest()
        sig = "t=1234,v1=invalid,v1=" + digest
        self.assertTrue(billing.verify_event(body, sig, "test-secret", 1234))
        self.assertFalse(billing.verify_event(body + b" ", sig, "test-secret", 1234))
        self.assertFalse(billing.verify_event(body, sig, "test-secret", 1600))
        self.assertFalse(billing.verify_event(body, sig + ",t=1240", "test-secret", 1234))

    def test_membership_follows_confirmed_subscription(self):
        plan = {("premium","yearly"):"price_year"}
        sub = {"status":"active", "items":{"data":[{"price":{"id":"price_year"}}]}}
        self.assertEqual(billing.entitlement([sub], plan), ("premium", "yearly"))
        self.assertEqual(billing.entitlement([{**sub, "status":"past_due"}], plan), ("free", "monthly"))
        self.assertEqual(billing.entitlement([], plan), ("free", "monthly"))
        with self.assertRaises(HTTPException):
            billing.entitlement([sub], {})

    def test_production_cannot_use_sandbox(self):
        with patch.dict("os.environ", {"APP_ORIGIN":"https://folio.example","FOLIO_BILLING_MODE":"sandbox"}, clear=True):
            self.assertEqual(billing.mode(), "unavailable")

    @patch.object(billing, "execsql")
    @patch.object(billing, "stripe")
    @patch.object(billing, "customer_row")
    def test_pending_checkout_reuse_and_catalog_guard(self, lookup, stripe, sql):
        customer={"customer_id":"cus_1","closing":False,"generation":0,"checkout_id":"cs_1"}
        lookup.return_value=customer
        paid={"active":True,"currency":"usd","unit_amount":799,
              "recurring":{"interval":"month","interval_count":1}}
        existing={"id":"cs_1","status":"open","metadata":{"price":"price_month"},"url":"https://checkout.stripe.com/c/test"}
        user=Actor(uuid4(),False)
        plan={"code":"premium","currency":"USD","monthly_price":Decimal("7.99")}
        with patch.dict("os.environ", {"STRIPE_PRICE_PREMIUM_MONTHLY":"price_month"}):
            stripe.side_effect=[{"data":[]},paid,existing]
            self.assertEqual(billing.checkout(Mock(),user,plan,"monthly"), {"url":existing["url"]})
            sql.assert_not_called()
            stripe.side_effect=[{"data":[]},{**paid,"unit_amount":899}]
            with self.assertRaises(HTTPException) as error:
                billing.checkout(Mock(),user,plan,"monthly")
            self.assertEqual(error.exception.status_code,409)
