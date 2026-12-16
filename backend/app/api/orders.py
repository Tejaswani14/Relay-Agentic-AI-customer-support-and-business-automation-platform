from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from backend.app.api.deps import get_db, require_shopper
from backend.app.schemas.commerce import OrderLookupResponse
from backend.app.services.auth_service import AuthenticatedActor
from backend.app.services.order_service import lookup_shopper_order

router = APIRouter(prefix="/api/v1", tags=["orders"])


@router.get("/orders/{order_ref}", response_model=OrderLookupResponse)
def get_order_by_ref(
    order_ref: str,
    actor: AuthenticatedActor = Depends(require_shopper),
    db: Session = Depends(get_db),
) -> OrderLookupResponse:
    """Retrieve owner-verified order status, line items, and payment summary."""
    return lookup_shopper_order(db, actor, order_ref)
