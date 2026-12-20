from decimal import Decimal

from django.contrib.auth.models import User
from rest_framework import status
from rest_framework.test import APITestCase

from base.Product.models import Product


class ProductPermissionTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.customer = User.objects.create_user('customer@example.com', email='customer@example.com', password='password123')
        cls.staff = User.objects.create_user(
            'staff@example.com', email='staff@example.com', password='password123', is_staff=True
        )

    def setUp(self):
        self.product = Product.objects.create(name='Honey', price=Decimal('10.00'), count_in_stock=5)
        self.url = f'/api/base/product/{self.product.id}/'

    def test_only_staff_can_change_a_product(self):
        for user, refused in (
            (None, status.HTTP_401_UNAUTHORIZED),
            (self.customer, status.HTTP_403_FORBIDDEN),
        ):
            self.client.force_authenticate(user)
            for method in (self.client.put, self.client.patch, self.client.delete):
                with self.subTest(user=user, method=method.__name__):
                    response = method(self.url, {'name': 'Honey', 'price': '0.01'}, format='json')
                    self.assertEqual(response.status_code, refused)
        self.product.refresh_from_db()
        self.assertEqual(self.product.price, Decimal('10.00'))

    def test_staff_can_change_a_product(self):
        self.client.force_authenticate(self.staff)
        response = self.client.put(self.url, {'name': 'Honey', 'price': '12.00'}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.product.refresh_from_db()
        self.assertEqual(self.product.price, Decimal('12.00'))

    def test_anyone_can_read_a_product(self):
        self.assertEqual(self.client.get(self.url).status_code, status.HTTP_200_OK)
