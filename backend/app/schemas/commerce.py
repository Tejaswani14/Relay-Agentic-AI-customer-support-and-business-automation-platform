from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict

OrderStatus = Literal["PLACED", "PROCESSING", "IN_TRANSIT", "DELIVERED", "CANCELLED"]
PaymentMethod = Literal["UPI", "CARD", "COD"]
PaymentStatus = Literal["PENDING", "PAID", "FAILED", "REFUNDED", "VOID"]


class OrderItemSummary(BaseModel):
    """Purchased item details snapshotted at order placement (paise integers)."""

    model_config = ConfigDict(extra="forbid")

    line_id: str
    product_id: str
    sku: str
    product_name: str
    category: str
    qty: int
    unit_paise: int
    line_total_paise: int
    returnable_at_sale: bool
    exchangeable_at_sale: bool


class OrderLookupResponse(BaseModel):
    """Owner-scoped order lookup payload excluding sensitive payment/PII fields."""

    model_config = ConfigDict(extra="forbid")

    order_id: str
    status: OrderStatus
    items: list[OrderItemSummary]
    shipping_paise: int
    total_paise: int
    payment_method: PaymentMethod | None
    payment_status: PaymentStatus | None
    placed_at: str
    shipped_at: str | None
    delivered_at: str | None
    cancelled_at: str | None
    eta: str | None
    updated_at: str
