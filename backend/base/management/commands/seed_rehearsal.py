"""Adds made-up customers, orders and reviews for rehearsing the move to Convex.

    python manage.py seed_rehearsal you@example.com
    python manage.py seed_rehearsal --remove

Every account gets an address like you+rehearsal3@example.com, so any email lands in your own
inbox. It covers what real data holds: staff, a name with accents, an address in capitals, orders
paid, shipped, delivered, cancelled and unpaid, for shipping and pick-up, an order whose customer
was deleted and one with a product that no longer exists. Running it again replaces its records.
"""
from datetime import timedelta
from decimal import ROUND_HALF_UP, Decimal

from django.contrib.auth.models import User
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from base.Order.models import Order, OrderItem, ShippingAddress
from base.Product.models import Product, Review

TAG = "+rehearsal"  # In every made-up address. Django sets usernames to the address, so it marks them.
MARK = "Rehearsal"  # In ShippingAddress.country, which the export leaves out.
TAX = Decimal("0.14975")
CENT = Decimal("0.01")

CUSTOMERS = [
    ("Marie", False), ("Éloïse", False), ("Jean-François", False), ("Sam", True),
    ("Priya", False), ("Luc", False), ("Aïcha", False), ("Tom", False),
    ("Nadia", False), ("Olivier", False), ("Wei", False), ("Gone", False),
]

# (customer index or None, option, steps done, days ago, [(product position, quantity)])
ORDERS = [
    (0, "Shipping", "paid shipped delivered", 300, [(0, 2), (1, 1)]),
    (0, "Pick-up", "paid", 20, [(2, 1)]),
    (1, "Shipping", "paid shipped", 5, [(3, 3)]),
    (2, "Shipping", "", 2, [(0, 1)]),
    (3, "Pick-up", "paid shipped delivered", 150, [(4, 1), (5, 2)]),
    (4, "Shipping", "cancelled", 40, [(1, 1)]),
    (5, "Shipping", "paid", 1, [(6, 6)]),
    (6, "Pick-up", "paid shipped delivered", 90, [(7, 1)]),
    (7, "Shipping", "paid", 12, [(None, 2)]),
    (11, "Shipping", "paid shipped delivered", 200, [(2, 1)]),
]

REVIEWS = [(0, 0, 5, "Délicieux !"), (1, 0, 4, "Very good honey"), (2, 3, 3, ""), (6, 4, 5, "Parfait"), (11, 2, 2, "Not for me")]


def plus(email, n):
    local, at, domain = email.partition("@")
    if not at:
        raise CommandError("Give a whole email address.")
    return f"{local}{TAG}{n}@{domain}"


def remove():
    users = User.objects.filter(email__icontains=TAG)
    Review.objects.filter(user__in=users).delete()
    Review.objects.filter(user__isnull=True, name=CUSTOMERS[-1][0]).delete()
    orders = Order.objects.filter(shippingaddress__country=MARK)
    OrderItem.objects.filter(order__in=orders).delete()
    count = orders.count()
    orders.delete()  # Their addresses go with them.
    removed = users.count()
    users.delete()
    return removed, count


class Command(BaseCommand):
    help = "Add or remove made-up customers, orders and reviews for the Convex rehearsal."

    def add_arguments(self, parser):
        parser.add_argument("email", nargs="?")
        parser.add_argument("--remove", action="store_true")

    @transaction.atomic
    def handle(self, *args, **options):
        users, orders = remove()
        if options["remove"]:
            self.stdout.write(f"Removed {users} customers and {orders} orders.")
            return
        if not options["email"]:
            raise CommandError("Give the email address that should receive everything.")
        products = list(Product.objects.order_by("id")[:8])
        if len(products) < 8:
            raise CommandError("This needs at least 8 products.")

        customers = []
        for n, (name, staff) in enumerate(CUSTOMERS, start=1):
            email = plus(options["email"], n)
            if n == 3:
                email = email.upper()
            customers.append(User.objects.create_user(
                username=email, email=email, first_name=name, is_staff=staff,
                password=None,
            ))

        now = timezone.now()
        for who, option, steps, days, lines in ORDERS:
            created = now - timedelta(days=days)
            subtotal = Decimal(0)
            items = []
            for position, quantity in lines:
                product = None if position is None else products[position]
                price = Decimal("12.50") if product is None else product.price
                subtotal += price * quantity
                items.append((product, quantity, price))
            taxed = sum((price * quantity for product, quantity, price in items
                         if product is None or product.collects_tax), Decimal(0))
            shipping = Decimal(15) if option == "Shipping" and subtotal < 100 else Decimal(0)
            tax = ((taxed + shipping) * TAX).quantize(CENT, ROUND_HALF_UP)
            order = Order.objects.create(
                user=None if who is None else customers[who],
                subtotal=subtotal, tax_price=tax, shipping_price=shipping,
                total_price=subtotal + tax + shipping, order_option=option,
                is_paid="paid" in steps, paid_at=created + timedelta(minutes=3) if "paid" in steps else None,
                is_shipped="shipped" in steps, shipped_date=created + timedelta(days=1) if "shipped" in steps else None,
                is_delivered="delivered" in steps,
                delivered_at=created + timedelta(days=3) if "delivered" in steps else None,
                is_cancelled="cancelled" in steps,
                cancelled_at=created + timedelta(hours=1) if "cancelled" in steps else None,
            )
            Order.objects.filter(pk=order.pk).update(created_at=created)
            for product, quantity, price in items:
                OrderItem.objects.create(
                    order=order, product=product, qty=quantity, price=price,
                    name="Retired candle" if product is None else product.name,
                    image="" if product is None else product.image.url if product.image else "",
                )
            ShippingAddress.objects.create(
                order=order, address=f"{100 + order.id} Rue Principale", city="Laval",
                postal_code="H7N 1A1", country=MARK,
            )

        for who, position, rating, comment in REVIEWS:
            review = Review.objects.create(
                product=products[position], user=customers[who], name=customers[who].first_name,
                rating=rating, comment=comment,
            )
            Review.objects.filter(pk=review.pk).update(created_at=now - timedelta(days=10 + review.id % 30))

        # The customer whose account was deleted keeps their order and review, with no owner.
        customers[-1].delete()
        self.stdout.write(f"Added {len(CUSTOMERS)} customers (one then deleted), {len(ORDERS)} orders and {len(REVIEWS)} reviews.")
