from decimal import Decimal

from django.contrib.auth.models import User
from django.core import mail
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APITestCase

from base.Order.models import Order
from base.Product.models import Product

ORDER_ADD_URL = '/api/base/orders/add/'


@override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
class OrderEmailTests(APITestCase):
    def test_order_with_several_products_sends_one_set_of_emails(self):
        buyer = User.objects.create_user(
            username='buyer@example.com', email='buyer@example.com', password='password123', first_name='Buyer'
        )
        products = [
            Product.objects.create(name=name, price=Decimal('10.00'), count_in_stock=5)
            for name in ('Honey', 'Candle', 'Soap')
        ]
        self.client.force_authenticate(buyer)

        response = self.client.post(ORDER_ADD_URL, {
            'orderItems': [{'id': product.id, 'qty': 1, 'price': '10.00'} for product in products],
            'order': {
                'option': 'Shipping',
                'prices': {'subtotal': '30.00', 'tax': '0.00', 'shipping': '0.00', 'total': '30.00'},
            },
            'shippingAddress': {'address': '1 Test St', 'city': 'Montreal', 'postalCode': 'H2X 1Y4'},
        }, format='json')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(Order.objects.get().orderitem_set.count(), 3)
        self.assertEqual([email.subject for email in mail.outbox], ['Order Confirmation', 'Comanda noua'])
        for email in mail.outbox:
            html = email.alternatives[0][0]
            for product in products:
                self.assertIn(product.name, html)
