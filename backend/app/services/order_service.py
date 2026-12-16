from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from backend.app.models import Order, OrderItem, Product
from backend.app.models.base import format_utc_iso
from backend.app.schemas.commerce import OrderItemSummary, OrderLookupResponse
from backend.app.services.auth_service import AuthenticatedActor
from backend.app.services.authorization import get_authorized_order


def serialize_order_lookup(db: Session, order: Order) -> OrderLookupResponse:
    """Serialize an already-authorized Order with its line items, product names, and safe payment summary."""
    rows = db.execute(
        select(OrderItem, Product)
        .join(Product, Product.product_id == OrderItem.product_id)
        .where(OrderItem.order_id == order.order_id)
        .order_by(OrderItem.line_id)
    ).all()

    items = [
        OrderItemSummary(
            line_id=item.line_id,
            product_id=product.product_id,
            sku=product.sku,
            product_name=product.name,
            category=product.category,
            qty=item.qty,
            unit_paise=item.unit_paise,
            line_total_paise=item.qty * item.unit_paise,
            returnable_at_sale=item.returnable_at_sale,
            exchangeable_at_sale=item.exchangeable_at_sale,
        )
        for item, product in rows
    ]

    payment = order.payment
    return OrderLookupResponse(
        order_id=order.order_id,
        status=order.status,  # type: ignore[arg-type]
        items=items,
        shipping_paise=order.shipping_paise,
        total_paise=order.total_paise,
        payment_method=payment.method if payment else None,  # type: ignore[arg-type]
        payment_status=payment.status if payment else None,  # type: ignore[arg-type]
        placed_at=format_utc_iso(order.placed_at),
        shipped_at=format_utc_iso(order.shipped_at) if order.shipped_at else None,
        delivered_at=format_utc_iso(order.delivered_at) if order.delivered_at else None,
        cancelled_at=format_utc_iso(order.cancelled_at) if order.cancelled_at else None,
        eta=format_utc_iso(order.eta) if order.eta else None,
        updated_at=format_utc_iso(order.updated_at),
    )


def lookup_shopper_order(
    db: Session,
    actor: AuthenticatedActor,
    order_ref: str,
) -> OrderLookupResponse:
    """Enforce session ownership and load verified order facts without exposing sensitive payment fields."""
    order = get_authorized_order(db, actor, order_ref)
    # Re-load relationships eagerly if not yet loaded
    hydrated = db.scalar(
        select(Order)
        .options(selectinload(Order.payment))
        .where(Order.order_id == order.order_id)
    )
    assert hydrated is not None
    return serialize_order_lookup(db, hydrated)
