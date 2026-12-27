"""Shared Django backend. Never fall back to the local development database."""
from .settings import *  # noqa
from django.db.backends.signals import connection_created

DEBUG = False
SECRET_KEY = os.environ['DJANGO_SECRET_KEY']
ALLOWED_HOSTS = [os.environ.get('RENDER_EXTERNAL_HOSTNAME', 'localhost'), '127.0.0.1']
CSRF_TRUSTED_ORIGINS = CORS_ALLOWED_ORIGINS
SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = True
STATIC_ROOT = BASE_DIR / 'staticfiles'
MIDDLEWARE.insert(1, 'whitenoise.middleware.WhiteNoiseMiddleware')
STORAGES = {
    'default': {'BACKEND': 'cars.storage.PhotoStorage'},
    'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
}
DATABASES = {'default': {
    'ENGINE': 'django.db.backends.postgresql',
    'NAME': 'postgres',
    'HOST': os.environ['PGHOST'],
    'PORT': '5432',
    'USER': os.environ['PGUSER'],
    'PASSWORD': os.environ['PGPASSWORD'],
    'OPTIONS': {'sslmode': 'verify-full', 'sslrootcert': str(BASE_DIR / 'prod-ca-2021.crt'), 'connect_timeout': 10},
}}


def use_private_schema(sender, connection, **kwargs):
    if connection.alias == 'default':
        with connection.cursor() as cursor:
            cursor.execute('SET search_path TO autodrive')
            cursor.execute('SELECT current_schema()')
            if cursor.fetchone()[0] != 'autodrive':
                raise RuntimeError('Missing private autodrive schema')


connection_created.connect(use_private_schema)
