"""Writes every account, product, review and order to one JSON file for the Convex import.

    python manage.py export_for_convex <file>

It only reads, inside a read-only transaction, and stops on any record it cannot carry over
exactly, before writing anything. The file holds customer data: keep it out of git and delete it
after the import.
"""
import json
from collections import Counter
from decimal import Decimal

from django.contrib.auth.models import User
from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction

from base.Order.models import Order, OrderItem, ShippingAddress
from base.Product.models import Product, Review

OPTIONS = {"Shipping", "Pick-up"}
CATEGORIES = {"honey", "candles", "soaps", "other", "materials", "events"}


def cents(value, record):
    if value is None:
        raise CommandError(f"{record}: an amount is missing.")
    hundredths = Decimal(value) * 100
    if hundredths != hundredths.to_integral_value() or hundredths < 0:
        raise CommandError(f"{record}: {value} is not a whole number of cents.")
    return int(hundredths)


def millis(moment):
    return None if moment is None else int(moment.timestamp() * 1000)


def step(done, moment, record, name):
    """The date of a step that happened. A step marked done without a date stops the export."""
    if not done:
        return None
    if moment is None:
        raise CommandError(f"{record}: marked {name} but has no date.")
    return millis(moment)


def without_none(row):
    return {key: value for key, value in row.items() if value is not None}


def image_url(field):
    return field.url if field else ""


def users():
    rows = []
    for user in User.objects.order_by("id"):
        email = (user.email or "").strip()
        if not email:
            raise CommandError(f"User {user.id} has no email address.")
        rows.append({"legacyId": user.id, "email": email, "name": user.first_name or "", "isStaff": user.is_staff})
    taken = Counter(row["email"].lower() for row in rows)
    shared = sorted(email for email, count in taken.items() if count > 1)
    if shared:
        raise CommandError(f"These addresses belong to more than one user: {', '.join(shared)}")
    return rows


def products():
    rows = []
    for product in Product.objects.order_by("id"):
        record = f"Product {product.id}"
        category = product.category or "other"
        if category not in CATEGORIES:
            raise CommandError(f"{record}: unknown category {category}.")
        rows.append({
            "legacyId": product.id,
            "name": product.name or "",
            "frenchName": product.french_name or "",
            "imageUrl": image_url(product.image),
            "category": category,
            "description": product.description or "",
            "frenchDescription": product.french_description or "",
            "rating": float(product.rating or 0),
            "numReviews": product.num_reviews or 0,
            "priceCents": cents(product.price, record),
            "countInStock": product.count_in_stock or 0,
            "collectsTax": product.collects_tax,
        })
    return rows


def reviews():
    rows = []
    for review in Review.objects.order_by("id"):
        if review.product_id is None:
            continue  # Its product was deleted, and nothing shows a review without one.
        rows.append(without_none({
            "legacyId": review.id,
            "productLegacyId": review.product_id,
            "userLegacyId": review.user_id,
            "name": review.name or "",
            "rating": review.rating or 0,
            "comment": review.comment or "",
            "createdAt": millis(review.created_at),
        }))
    return rows


def orders():
    items_by_order = {}
    for item in OrderItem.objects.order_by("id"):
        if item.order_id is not None:
            items_by_order.setdefault(item.order_id, []).append(item)
    addresses = {address.order_id: address for address in ShippingAddress.objects.all()}

    rows = []
    for order in Order.objects.order_by("id"):
        record = f"Order {order.id}"
        if order.order_option not in OPTIONS:
            raise CommandError(f"{record}: unknown option {order.order_option}.")
        items = []
        for item in items_by_order.get(order.id, []):
            items.append(without_none({
                "productLegacyId": item.product_id,
                "name": item.name or "",
                "imageUrl": item.image or "",
                "quantity": item.qty or 0,
                "priceCents": cents(item.price, f"{record}, item {item.id}"),
            }))
        address = addresses.get(order.id)
        rows.append(without_none({
            "legacyId": order.id,
            "userLegacyId": order.user_id,
            "items": items,
            "address": address and {
                "address": address.address or "",
                "city": address.city or "",
                "postalCode": address.postal_code or "",
            },
            "option": order.order_option,
            "subtotalCents": cents(order.subtotal, record),
            "taxCents": cents(order.tax_price, record),
            "shippingCents": cents(order.shipping_price, record),
            "totalCents": cents(order.total_price, record),
            "createdAt": millis(order.created_at),
            "paidAt": step(order.is_paid, order.paid_at, record, "paid"),
            "shippedAt": step(order.is_shipped, order.shipped_date, record, "shipped"),
            "deliveredAt": step(order.is_delivered, order.delivered_at, record, "delivered"),
            "cancelledAt": step(order.is_cancelled, order.cancelled_at, record, "cancelled"),
        }))
    return rows


class Command(BaseCommand):
    help = "Write every account, product, review and order to a JSON file for the Convex import."

    def add_arguments(self, parser):
        parser.add_argument("file")

    def handle(self, *args, **options):
        with transaction.atomic():
            if connection.vendor == "postgresql":
                with connection.cursor() as cursor:
                    cursor.execute("SET TRANSACTION READ ONLY")
            data = {"users": users(), "products": products(), "reviews": reviews(), "orders": orders()}
        with open(options["file"], "w", encoding="utf-8") as file:
            json.dump(data, file, ensure_ascii=False, indent=1)
        counts = ", ".join(f"{len(rows)} {name}" for name, rows in data.items())
        self.stdout.write(f"Wrote {counts} to {options['file']}.")
