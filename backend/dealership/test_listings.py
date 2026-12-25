from io import BytesIO
from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from PIL import Image
from rest_framework.test import APIClient, APITestCase

from cars.models import Car
from .serializers import RentalSerializer, SaleSerializer


@override_settings(STORAGES={'default': {'BACKEND': 'django.core.files.storage.InMemoryStorage'}})
class ListingTests(APITestCase):
    url = '/api/account/cars/'
    detail = '/api/account/cars/TEST-123/'

    def test_my_cars_only_returns_current_users_listings(self):
        self.post()
        for status in ('sold', 'rented'):
            self.post(vin=status)
            Car.objects.filter(vin=status.upper()).update(status=status)
        self.post(vin='dealer')
        Car.objects.filter(vin='DEALER').update(owner=None)
        self.client.force_login(User.objects.create_user(username='another'))
        self.assertEqual(self.client.get(self.url).json(), [])
        self.post(vin='other')
        self.client.force_login(self.owner)
        response = self.client.get(self.url + '?owner=other')
        self.assertIn('no-store', response['Cache-Control'])
        self.assertEqual({car['vin']: car['can_manage'] for car in response.json()},
                         {'TEST-123': True, 'SOLD': False, 'RENTED': False})
        self.client.logout()
        self.assertEqual(self.client.get(self.url).status_code, 403)

    def test_owner_can_edit_and_delete(self):
        photo = self.post().data['image']
        self.assertTrue(self.client.get('/api/cars/').data[0]['can_manage'])
        response = self.client.patch(self.detail, {
            'listing_type': 'rent', 'rent_price_per_day': '45.99', 'color': 'Green',
            'owner': 999, 'status': 'sold',
        }, format='multipart')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertTrue(response.data['can_manage'])
        self.assertEqual(response.data['image'], photo)
        car = Car.objects.get()
        self.assertEqual(car.owner, self.owner)
        self.assertEqual(car.color, 'Green')
        self.assertEqual(car.price, 0)
        self.assertEqual(str(car.rent_price_per_day), '45.99')
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.client.delete(self.detail).status_code, 204)
        self.assertFalse(Car.objects.exists())
        self.assertFalse(car.image.storage.exists(car.image.name))

    def test_no_changes_by_another_user_or_guest(self):
        self.post()
        self.client.force_login(User.objects.create_user(username='other'))
        for expected in (404, 403):
            self.assertFalse(self.client.get('/api/cars/').data[0]['can_manage'])
            self.assertEqual(self.client.patch(self.detail, {'color': 'Black'}).status_code, expected)
            self.assertEqual(self.client.delete(self.detail).status_code, expected)
            self.assertEqual(self.client.delete('/api/cars/TEST-123/').status_code, 403)
            self.assertEqual(Car.objects.get().color, 'Red')
            self.client.logout()

    def test_edit_guards(self):
        self.post(listing_type='rent')
        self.assertEqual(self.client.patch(self.detail, {'vin': 'OTHER'}).status_code, 400)
        self.assertEqual(self.client.patch(self.detail, {'listing_type': 'both'}).status_code, 400)
        Car.objects.update(status='rented')
        self.assertFalse(self.client.get('/api/cars/').data[0]['can_manage'])
        self.assertEqual(self.client.delete(self.detail).status_code, 409)
        self.assertEqual(self.client.patch(self.detail, {'price': 200}).status_code, 409)
        Car.objects.update(owner=None, status='available')
        self.assertEqual(self.client.delete(self.detail).status_code, 404)
        self.assertEqual(self.client.patch(self.detail, {'price': 200}).status_code, 404)

    def setUp(self):
        self.owner = User.objects.create_user(username='owner')
        self.client.force_login(self.owner)

    def post(self, headers=None, **changes):
        data = BytesIO()
        Image.new('RGB', (24, 16), 'red').save(data, 'PNG')
        fields = dict(vin='test-123', make='Test', model='Car', year=2024,
                      mileage=123, color='Red', condition='used', listing_type='both',
                      price='22500', rent_price_per_day='80', owner=999, status='sold',
                      image=SimpleUploadedFile('car.png', data.getvalue(), 'image/png'))
        fields.update(changes)
        return self.client.post(self.url, {k: v for k, v in fields.items() if v is not None}, format='multipart', **(headers or {}))

    @override_settings(ALLOWED_HOSTS=['localhost'])
    def test_browser_rental_without_purchase_price(self):
        self.client = APIClient(enforce_csrf_checks=True)
        self.client.force_login(self.owner)
        host = 'localhost:5173'
        token = self.client.get('/api/account/', HTTP_HOST=host).json()['csrf']
        response = self.post(
            listing_type='rent', price=None, rent_price_per_day='49.99', mileage='3415',
            headers={'HTTP_HOST': host, 'HTTP_ORIGIN': 'http://' + host, 'HTTP_X_CSRFTOKEN': token},
        )
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data['rent_price_per_day'], '49.99')
        self.assertEqual(response.data['listing_type'], 'rent')
        self.client.logout()
        cars = self.client.get('/api/cars/', HTTP_HOST=host).json()
        self.assertEqual(len(cars), 1)
        self.assertEqual(cars[0]['vin'], response.data['vin'])
        self.assertEqual(cars[0]['listing_type'], 'rent')
        self.assertEqual(cars[0]['rent_price_per_day'], '49.99')

    def test_ownership_and_public_inventory(self):
        response = self.post()
        self.assertEqual(response.status_code, 201, response.data)
        car = Car.objects.get()
        self.assertEqual(car.owner, self.owner)
        self.assertEqual(car.status, 'available')
        self.assertEqual(car.vin, 'TEST-123')
        self.assertEqual(car.listing_type, 'both')
        self.assertEqual(Image.open(car.image).format, 'JPEG')
        self.assertEqual(self.post(vin='Test-123').status_code, 400)
        self.client.logout()
        item = self.client.get('/api/cars/').json()[0]
        self.assertNotIn('owner', item)
        self.assertTrue(item['image'])

    def test_access(self):
        self.client.logout()
        self.assertEqual(self.post().status_code, 403)
        self.assertEqual(self.client.post('/api/cars/', {}).status_code, 403)
        self.assertFalse(Car.objects.exists())

    def test_required_fields(self):
        self.assertEqual(self.post(price=0).status_code, 400)
        self.assertEqual(self.post(rent_price_per_day=-1).status_code, 400)
        self.assertEqual(self.post(image=SimpleUploadedFile('car.jpg', b'bad')).status_code, 400)
        self.assertFalse(Car.objects.exists())

    def test_sale_only(self):
        self.assertEqual(self.post(listing_type='sale').status_code, 201)
        car = Car.objects.get()
        self.assertEqual(car.rent_price_per_day, 0)
        rental = RentalSerializer(data={'car': car.pk})
        self.assertFalse(rental.is_valid())
        self.assertIn('car', rental.errors)

    def test_rent_only(self):
        self.assertEqual(self.post(listing_type='rent').status_code, 201)
        car = Car.objects.get()
        self.assertEqual(car.price, 0)
        sale = SaleSerializer(data={'car': car.pk})
        self.assertFalse(sale.is_valid())
        self.assertIn('car', sale.errors)
