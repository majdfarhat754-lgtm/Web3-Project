from datetime import date, timedelta
from decimal import Decimal

from django.urls import reverse
from rest_framework.test import APITestCase

from cars.models import Car
from .models import Customer, Dealership, Receipt, Sale


class TransactionReceiptTests(APITestCase):
    def setUp(self):
        dealership = Dealership.objects.create(
            name='AutoDrive',
            phone='555-0100',
            email='dealer@example.com',
            address='1 Main Street',
        )
        self.customer = Customer.objects.create(
            first_name='Taylor',
            last_name='Customer',
            phone='555-0101',
            email='taylor@example.com',
            address='2 Main Street',
        )
        self.car = Car.objects.create(
            vin='TESTVIN123',
            dealership=dealership,
            make='Example',
            model='Sedan',
            year=2025,
            color='Blue',
            mileage=100,
            price=Decimal('25000.00'),
            rent_price_per_day=Decimal('75.00'),
            condition='new',
        )

    def test_sale_creation_returns_and_persists_receipt(self):
        response = self.client.post(
            reverse('sale-list'),
            {
                'car': self.car.vin,
                'customer': self.customer.customer_id,
                'payment_method': 'Cash',
            },
            format='json',
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data['transaction_type'], Receipt.TransactionType.SALE)
        self.assertEqual(response.data['subtotal'], '25000.00')
        self.assertEqual(response.data['total_amount'], '25000.00')
        self.assertTrue(response.data['receipt_number'].startswith('REC-'))
        self.assertEqual(self.car.__class__.objects.get(pk=self.car.pk).status, 'sold')

        receipt_response = self.client.get(
            reverse('receipt-detail', args=[response.data['receipt_number']])
        )
        self.assertEqual(receipt_response.status_code, 200)
        self.assertEqual(receipt_response.data['customer_email'], self.customer.email)

    def test_rental_creation_returns_receipt_with_rate_and_days(self):
        start_date = date.today() + timedelta(days=1)
        response = self.client.post(
            reverse('rental-list'),
            {
                'car': self.car.vin,
                'customer': self.customer.customer_id,
                'start_date': start_date.isoformat(),
                'end_date': (start_date + timedelta(days=4)).isoformat(),
                'payment_method': 'Credit Card',
            },
            format='json',
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data['transaction_type'], Receipt.TransactionType.RENTAL)
        self.assertEqual(response.data['rental_days'], 4)
        self.assertEqual(response.data['daily_rate'], '75.00')
        self.assertEqual(response.data['subtotal'], '300.00')
        self.assertEqual(response.data['total_amount'], '300.00')

    def test_receipt_endpoint_creates_receipt_for_existing_sale(self):
        sale = Sale.objects.create(
            car=self.car,
            customer=self.customer,
            sale_price=Decimal('24000.00'),
            payment_method='Cash',
        )

        response = self.client.post(
            reverse('receipt-create'),
            {'sale': sale.sale_id},
            format='json',
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data['sale'], sale.sale_id)
        self.assertEqual(response.data['subtotal'], '24000.00')
