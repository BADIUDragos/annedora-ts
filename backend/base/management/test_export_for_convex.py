import json
import os
import tempfile
from decimal import Decimal

from django.contrib.auth.models import User
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase

from base.Order.models import Order
from base.Product.models import Product


class ExportForConvexTests(TestCase):
    def setUp(self):
        for n in range(8):
            Product.objects.create(name=f'Honey {n}', price=Decimal('10.25') + n, count_in_stock=n, collects_tax=n % 2 == 0)
        self.file = os.path.join(tempfile.mkdtemp(), 'export.json')

    def export(self):
        call_command('export_for_convex', self.file, stdout=open(os.devnull, 'w'))
        with open(self.file, encoding='utf-8') as file:
            return json.load(file)

    def test_the_rehearsal_data_comes_out_whole(self):
        call_command('seed_rehearsal', 'me@example.com', stdout=open(os.devnull, 'w'))
        data = self.export()

        self.assertEqual([len(data[t]) for t in ('users', 'products', 'reviews', 'orders')], [11, 8, 5, 10])
        emails = [user['email'] for user in data['users']]
        self.assertIn('ME+REHEARSAL3@example.com', emails)  # Django lowers only the domain.
        self.assertEqual([user['name'] for user in data['users'] if user['isStaff']], ['Sam'])

        orders = {order['legacyId']: order for order in data['orders']}
        self.assertEqual(sum(order['totalCents'] for order in orders.values()),
                         sum(int(order.total_price * 100) for order in Order.objects.all()))
        orphan = Order.objects.get(user__isnull=True)
        self.assertNotIn('userLegacyId', orders[orphan.id])
        retired = [item for order in orders.values() for item in order['items'] if item['name'] == 'Retired candle']
        self.assertEqual(retired, [{'name': 'Retired candle', 'imageUrl': '', 'quantity': 2, 'priceCents': 1250}])
        unpaid = [order for order in orders.values() if 'paidAt' not in order]
        self.assertEqual(len(unpaid), 2)
        self.assertEqual(sum('cancelledAt' in order for order in unpaid), 1)

        call_command('seed_rehearsal', '--remove', stdout=open(os.devnull, 'w'))
        data = self.export()
        self.assertEqual([len(data[t]) for t in ('users', 'reviews', 'orders')], [0, 0, 0])

    def test_it_stops_on_what_it_cannot_carry_over(self):
        User.objects.create_user('a', email='Same@example.com')
        User.objects.create_user('b', email='same@example.com')
        with self.assertRaisesMessage(CommandError, 'same@example.com'):
            self.export()
        User.objects.filter(email='same@example.com').delete()

        Order.objects.create(subtotal=1, tax_price=0, shipping_price=0, total_price=1, is_paid=True)
        with self.assertRaisesMessage(CommandError, 'marked paid but has no date'):
            self.export()
        self.assertFalse(os.path.exists(self.file))
