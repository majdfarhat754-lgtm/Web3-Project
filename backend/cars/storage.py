from django.core.files.base import ContentFile
from django.core.files.storage import Storage
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.urls import reverse
from PIL import Image
from io import BytesIO

from .models import Car, CarPhoto


class PhotoStorage(Storage):
    def _save(self, name, content):
        CarPhoto.objects.create(name=name, content=b''.join(content.chunks()))
        return name

    def _open(self, name, mode='rb'):
        return ContentFile(bytes(CarPhoto.objects.get(pk=name).content), name=name)

    def delete(self, name):
        CarPhoto.objects.filter(pk=name).delete()

    def exists(self, name):
        return CarPhoto.objects.filter(pk=name).exists()

    def size(self, name):
        return self._open(name).size

    def url(self, name):
        return reverse('car-photo', args=[name])


def photo(request, name):
    # Only serve files attached to a listing, including after the import.
    photos = CarPhoto.objects.filter(name__in=Car.objects.values('image'))
    data = bytes(get_object_or_404(photos, pk=name).content)
    with Image.open(BytesIO(data)) as img:
        return HttpResponse(data, content_type=Image.MIME[img.format])
