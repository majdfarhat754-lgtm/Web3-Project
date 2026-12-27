from datetime import date, timedelta
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth.models import User
from django.core import mail
from django.db import IntegrityError, transaction
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APITestCase

from cars.models import Car
from .models import Customer, Dealership, Receipt, Sale, TestDrive, RentalNotification
from .notifications import notify_owner


class TransactionReceiptTests(APITestCase):
    def setUp(self):
        self.client.force_login(User.objects.create_user(username='buyer', email='taylor@example.com'))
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

    def test_checkout_profile_and_test_drive(self):
        user = User.objects.create_user(username='driver', first_name='Alex Smith', email='alex@example.com')
        self.client.force_login(user)
        profile = self.client.get('/api/checkout/profile/').json()
        self.assertEqual(profile['name'], 'Alex Smith')
        self.assertEqual(profile['email'], user.email)
        data = {'car': self.car.pk, 'phone': '555-0102',
                'drive_date': (timezone.now() + timedelta(days=2)).isoformat()}
        url = reverse('test-drive')
        self.assertEqual(self.client.post(url, data, format='json').status_code, 201)
        self.assertEqual(TestDrive.objects.get().customer.email, user.email)
        self.assertEqual(self.client.post(url, data, format='json').status_code, 409)
        self.car.refresh_from_db()
        self.assertEqual(self.car.status, 'available')
        self.assertFalse(Sale.objects.exists())
        self.client.logout()
        self.assertIsNone(self.client.get('/api/checkout/profile/').json()['email'])
        self.assertEqual(self.client.post(url, data, format='json').status_code, 403)

    def test_owner_notification(self):
        owner = User.objects.create_user(username='owner', email='owner@autodrive.com')
        self.car.owner = owner
        self.car.save()
        user = User.objects.create_user(username='alex', first_name='Alex Smith', email='alex@example.com')
        self.client.force_login(user)
        start = (timezone.now() + timedelta(days=2)).replace(hour=22, minute=15)
        data = {'car': self.car.pk, 'phone': '555-0102', 'drive_date': start.isoformat(),
                'utc_offset': 120, 'recipient': 'other@example.com'}
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(reverse('test-drive'), data, format='json')
        self.assertEqual(response.status_code, 201)
        self.assertEqual(len(mail.outbox), 1)
        message = mail.outbox[0]
        self.assertEqual(message.to, [owner.email])
        self.assertEqual(message.reply_to, [user.email])
        for text in ('Alex Smith', user.email, '555-0102', '12:15 AM (UTC+02:00)',
                     (start + timedelta(days=1)).strftime('%B %d, %Y'), self.car.vin):
            self.assertTrue(message.body_contains(text), text)
        notification = TestDrive.objects.get().notification
        self.assertIsNotNone(notification.sent_at)
        self.assertFalse(notify_owner(notification.pk))

    def test_owner_only_test_drive_history(self):
        owner = User.objects.create_user(username='owner', email='owner@autodrive.com')
        self.car.owner = owner
        self.car.save()
        driver = User.objects.create_user(username='driver', first_name='Sam Lee', email='sam@example.com')
        self.client.force_login(driver)
        start = (timezone.now() + timedelta(days=2)).replace(hour=23, minute=15, second=0, microsecond=0)
        data = {'car': self.car.pk, 'phone': '555-0102', 'drive_date': start.isoformat(), 'utc_offset': 120}
        self.assertEqual(self.client.post(reverse('test-drive'), data, format='json').status_code, 201)
        TestDrive.objects.create(car=self.car, customer=self.customer, drive_date=start - timedelta(days=8))
        url = '/api/account/cars/'
        self.assertEqual(self.client.get(url).json(), [])
        self.assertNotIn('test_drives', self.client.get('/api/cars/').json()[0])
        self.assertEqual(self.client.get(reverse('test-drive')).json(), [])
        self.client.force_login(owner)
        schedule = self.client.get(reverse('test-drive')).json()
        self.assertEqual(len(schedule), 2)
        self.assertEqual(schedule[1]['customer_name'], 'Sam Lee')
        self.assertEqual(schedule[1]['scheduled_time'], '01:15 AM UTC+0200')
        rows = self.client.get(url).json()[0]['test_drives']
        self.assertEqual(rows[0], {'requester': 'Sam Lee', 'status': 'Upcoming',
                                   'requested_time': (start.date() + timedelta(days=1)).isoformat() + 'T01:15:00+02:00'})
        self.assertEqual(rows[1]['status'], 'Past')
        self.assertEqual(rows[1]['requester'], str(self.customer))
        self.assertTrue(rows[1]['requested_time'].endswith('+00:00'))
        self.client.logout()
        self.assertEqual(self.client.get(url).status_code, 403)

    def test_mail_failure_preserves_request(self):
        self.car.owner = User.objects.create_user(username='owner', email='owner@autodrive.com')
        self.car.save()
        self.client.force_login(User.objects.create_user(username='alex', email='alex@example.com'))
        data = {'car': self.car.pk, 'phone': '555-0102',
                'drive_date': (timezone.now() + timedelta(days=1)).isoformat()}
        with patch('dealership.notifications.EmailMultiAlternatives.send', side_effect=OSError):
            with self.captureOnCommitCallbacks(execute=True):
                response = self.client.post(reverse('test-drive'), data, format='json')
        self.assertEqual(response.status_code, 201)
        notification = TestDrive.objects.get().notification
        self.assertIsNone(notification.sent_at)
        self.assertIsNotNone(notification.retry_after)

    def test_guest_cannot_buy_or_rent(self):
        self.client.logout()
        for endpoint in ('sale-list', 'rental-list'):
            response = self.client.post(reverse(endpoint), {
                'car': self.car.pk, 'customer': self.customer.pk, 'payment_method': 'Cash',
                'start_date': '2027-01-01', 'end_date': '2027-01-02',
            }, format='json')
            self.assertEqual(response.status_code, 403)
        self.car.refresh_from_db()
        self.assertEqual(self.car.status, 'available')
        self.assertFalse(Receipt.objects.exists())

    def test_customer_privacy(self):
        self.client.force_login(User.objects.create_user(username='other', email='other@example.com'))
        self.assertEqual(self.client.get('/api/customers/').json(), [])
        self.assertEqual(self.client.get('/api/lookup_customer/', {'email': self.customer.email}).status_code, 403)
        self.assertEqual(self.client.delete(f'/api/customers/{self.customer.pk}/').status_code, 404)
        self.client.logout()
        self.assertEqual(self.client.get('/api/customers/').status_code, 403)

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

    def test_two_renters_can_book_separate_dates(self):
        start = timezone.localdate() + timedelta(days=3)
        def book(customer, first, last):
            return self.client.post(reverse('rental-list'), {
                'car': self.car.pk, 'customer': customer.pk, 'payment_method': 'Cash',
                'start_date': (start + timedelta(days=first)).isoformat(),
                'end_date': (start + timedelta(days=last)).isoformat(),
            }, format='json')

        self.assertEqual(book(self.customer, 0, 3).status_code, 201)
        self.car.refresh_from_db()
        self.assertEqual(self.car.status, 'available')
        second = Customer.objects.create(first_name='Alex', last_name='Smith', email='second@example.com',
                                         phone='555-0199', address='New Street')
        self.client.force_login(User.objects.create_user(username='second', email=second.email))
        for first, last in [(-1, 1), (0, 3), (1, 2), (2, 4), (-1, 5)]:
            self.assertEqual(book(second, first, last).status_code, 400)
        self.assertEqual(book(second, 3, 5).status_code, 201)
        self.assertEqual(self.car.rentals.count(), 2)
        self.assertEqual(Receipt.objects.count(), 2)
        self.assertEqual(len(self.client.get('/api/cars/').json()[0]['booked_dates']), 2)
        with self.assertRaises(IntegrityError), transaction.atomic():
            self.car.rentals.create(customer=second, start_date=start,
                                    end_date=start + timedelta(days=1), payment_method='Cash')

    def rent_owner_car(self):
        self.car.owner = User.objects.create_user(username='owner', email='owner@autodrive.com')
        self.car.save()
        self.client.force_login(User.objects.create_user(username='renter', email=self.customer.email))
        self.pickup = timezone.localdate() + timedelta(days=2)
        self.due_back = self.pickup + timedelta(days=3)
        self.booking = dict(car=self.car.pk, customer=self.customer.pk,
                            start_date=self.pickup.isoformat(), end_date=self.due_back.isoformat(),
                            renter_name='Taylor Smith', renter_phone='+1 (202) 555-0123',
                            payment_method='Cash', recipient='other@autodrive.com')
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(reverse('rental-list'), self.booking, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        return RentalNotification.objects.get()

    def test_rental_email_only_goes_to_owner(self):
        notice = self.rent_owner_car()
        self.assertIsNotNone(notice.sent_at)
        self.assertEqual(len(mail.outbox), 1)
        message = mail.outbox[0]
        self.assertEqual(message.to, [self.car.owner.email])
        self.assertEqual(message.reply_to, [self.customer.email])
        for value in ['Taylor Smith', self.customer.email, self.booking['renter_phone'],
                      'Pickup date', 'Return date', self.pickup.strftime('%B %d, %Y'),
                      self.due_back.strftime('%B %d, %Y'), self.car.vin]:
            self.assertTrue(message.body_contains(value), value)
        self.assertNotIn(self.customer.address, message.body)
        self.assertFalse(notify_owner(notice.pk, RentalNotification))
        self.assertEqual(self.client.post(reverse('rental-list'), self.booking, format='json').status_code, 400)
        self.assertEqual(len(mail.outbox), 1)

    def test_my_cars_history_is_private_and_includes_earlier_rentals(self):
        self.rent_owner_car()
        today = timezone.localdate()
        for start, end in [(-10, -5), (0, 1)]:
            self.car.rentals.create(customer=self.customer, start_date=today + timedelta(days=start),
                                    end_date=today + timedelta(days=end), payment_method='Cash')
        self.client.force_login(self.car.owner)
        url = '/api/account/cars/'
        history = self.client.get(url).json()[0]['rental_history']
        self.assertEqual([row['status'] for row in history], ['Upcoming', 'Current', 'Past'])
        self.assertEqual(history[0], {'renter': 'Taylor Smith', 'pickup': self.pickup.isoformat(),
                                     'return_date': self.due_back.isoformat(), 'status': 'Upcoming'})
        self.assertEqual(history[1]['renter'], str(self.customer))
        self.assertNotIn('rental_history', self.client.get('/api/cars/').json()[0])
        self.client.force_login(User.objects.create_user(username='other', email='other@example.com'))
        self.assertEqual(self.client.get(url).json(), [])
        self.assertEqual(self.client.get(reverse('rental-list')).json(), [])
        self.client.logout()
        self.assertEqual(self.client.get(url).status_code, 403)

    def test_failed_rental_email_can_be_retried_without_rebooking(self):
        with patch('dealership.notifications.EmailMultiAlternatives.send', side_effect=OSError):
            notice = self.rent_owner_car()
        self.assertIsNone(notice.sent_at)
        self.assertIsNotNone(notice.retry_after)
        self.assertTrue(Receipt.objects.filter(rental=notice.rental).exists())
        self.assertFalse(notify_owner(notice.pk, RentalNotification))
        RentalNotification.objects.update(retry_after=None)
        self.assertTrue(notify_owner(notice.pk, RentalNotification))
        self.assertEqual(len(mail.outbox), 1)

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
