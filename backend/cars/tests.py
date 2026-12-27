from io import BytesIO

from django.core.files.base import ContentFile
from django.http import Http404
from django.test import TestCase
from PIL import Image

from .models import Car
from .storage import PhotoStorage, photo


class PhotoStorageTests(TestCase):
    def test_only_attached_photos_are_public(self):
        source = BytesIO()
        Image.new('RGB', (4, 4)).save(source, 'PNG')
        storage = PhotoStorage()
        name = storage.save('cars/photo.png', ContentFile(source.getvalue()))
        with self.assertRaises(Http404):
            photo(None, name)
        car = Car.objects.create(vin='test', make='Example', model='City', year=2024,
                                 color='White', mileage=40, price=5000, rent_price_per_day=30,
                                 condition='used', image=name)
        response = photo(None, name)
        self.assertEqual(response.content, source.getvalue())
        self.assertEqual(response['Content-Type'], 'image/png')
        car.delete()
        with self.assertRaises(Http404):
            photo(None, name)
        storage.delete(name)
        self.assertFalse(storage.exists(name))
