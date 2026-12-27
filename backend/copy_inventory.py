"""Run with --rehearse for a disposable local copy, or --import for Supabase."""
import os
import sys
from io import StringIO
from pathlib import Path

import django
from django.conf import settings
from django.core.management import call_command
from django.core import serializers
from django.core.management.color import no_style
from django.db import transaction, connection

ROOT = Path(__file__).resolve().parent
if sys.argv[1:] not in (['--rehearse'], ['--import']):
    sys.exit(__doc__)
local = sys.argv[1] == '--rehearse'
os.environ['DJANGO_SETTINGS_MODULE'] = 'backend.settings' if local else 'backend.production'
if local:
    settings.DATABASES['default']['NAME'] = ':memory:'
settings.DATABASES['source'] = {
    'ENGINE': 'django.db.backends.sqlite3',
    'NAME': (ROOT / 'db.sqlite3').as_uri() + '?mode=ro',
    'OPTIONS': {'uri': True},
}
django.setup()
from django.apps import apps
from django.contrib.sessions.models import Session
from cars.models import Car, CarPhoto
from PIL import Image
from io import BytesIO

labels = ['auth.group', 'auth.user', 'admin.logentry', 'dealership.dealership',
          'dealership.customer', 'dealership.employee', 'cars.car', 'dealership.sale',
          'dealership.rental', 'dealership.receipt', 'dealership.testdrive',
          'dealership.testdrivenotification', 'dealership.rentalnotification', 'dealership.service']
models = [apps.get_model(label) for label in labels]


def snapshot(alias):
    output = StringIO()
    call_command('dumpdata', *labels, database=alias, use_natural_foreign_keys=True,
                 stdout=output, verbosity=0)
    return output.getvalue()


with transaction.atomic(using='source'):
    payload = snapshot('source')
    media = (ROOT / 'media').resolve()
    photos = {}
    for path in (media / 'cars').rglob('*'):
        if path.is_file() and path.resolve().is_relative_to(media):
            data = path.read_bytes()
            with Image.open(BytesIO(data)) as image:
                image.verify()
            photos[path.relative_to(media).as_posix()] = data
    for car in Car.objects.using('source').all():
        if car.image and car.image.name not in photos:
            sys.exit('Missing listing photo. Import cancelled.')

call_command('migrate', interactive=False, verbosity=0)
with transaction.atomic():
    if any(m.objects.exists() for m in models + [Session, CarPhoto]):
        sys.exit('Destination contains data. Import cancelled.')
    for obj in serializers.deserialize('json', payload, using='default', handle_forward_references=True):
        obj.save(using='default')
    CarPhoto.objects.bulk_create([CarPhoto(name=k, content=v) for k, v in photos.items()])
    with connection.cursor() as cursor:
        for sql in connection.ops.sequence_reset_sql(no_style(), models):
            cursor.execute(sql)
    connection.check_constraints()
    if snapshot('default') != payload or Session.objects.exists():
        raise ValueError('Record verification failed')
    if {p.name: bytes(p.content) for p in CarPhoto.objects.all()} != photos:
        raise ValueError('Photo verification failed')
    print('Verified', {m.__name__: m.objects.count() for m in models + [Session, CarPhoto]})
print('Rehearsal complete' if local else 'Import committed')
