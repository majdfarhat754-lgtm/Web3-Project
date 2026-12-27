import hashlib
import secrets
import time
from email.utils import formataddr, parseaddr

from django.conf import settings
from django.contrib.auth import authenticate, login, logout
from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.core.mail import mailers, send_mail
from django.core.mail.backends.console import EmailBackend as ConsoleBackend
from django.core.validators import validate_email
from django.db import IntegrityError, transaction
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.template.loader import render_to_string
from django.views.decorators.cache import never_cache
from django.views.decorators.debug import sensitive_post_parameters
from django.views.decorators.http import require_GET, require_POST
from .shared_verification import call_service


CODE_MINUTES = 10


def send_verification(email, code):
    sender = formataddr(('AutoDrive Dealership', parseaddr(settings.DEFAULT_FROM_EMAIL)[1]))
    body = (
        'Enter this code on the AutoDrive sign-up page to verify your email address.\n\n'
        f'{code}\n\n'
        f'This code expires in {CODE_MINUTES} minutes. Only use the most recent code.\n'
        'Keep your code private. AutoDrive will never ask you to share it.\n\n'
        'If you did not try to create an account, you can ignore this email.\n\n'
        'AutoDrive Dealership'
    )
    html = render_to_string('dealership/verification.html', {
        'code': code, 'minutes': CODE_MINUTES,
    })
    return send_mail('Verify your email for AutoDrive', body, sender, [email], html_message=html)


def error(message, status=400):
    return JsonResponse({'error': message}, status=status)


def limited(action, value, maximum, seconds):
    key = action + hashlib.sha256(value.encode()).hexdigest()
    if cache.add(key, 1, seconds):
        return False
    return cache.incr(key) > maximum


def identity(request):
    user = request.user
    name = (user.get_full_name() or user.username) if user.is_authenticated else None
    return JsonResponse({'name': name, 'email': user.email if user.is_authenticated else None,
                         'csrf': get_token(request)})


@never_cache
@require_GET
def session(request):
    return identity(request)


@require_POST
def signup(request):
    name = request.POST.get('name', '').strip()
    email = request.POST.get('email', '').strip().lower()
    if not name or len(name) > 150 or len(email) > 150:
        return error('Enter your full name and email (up to 150 characters each).')
    try:
        validate_email(email)
    except ValidationError:
        return error('Enter a valid email address.')
    shared = bool(settings.VERIFICATION_DEPLOYMENT)
    console = not shared and isinstance(mailers['default'], ConsoleBackend)
    if console and not settings.DEBUG:
        return error('Email delivery is not configured. Contact the site administrator.', 503)
    if limited('send', request.META['REMOTE_ADDR'], 20, 600) or limited('email', email, 1, 60):
        return error('Please wait before requesting another code.', 429)
    if User.objects.filter(email__iexact=email).exists() or User.objects.filter(username=email).exists():
        return error('This email is already registered. Please sign in.')

    if shared:
        challenge = secrets.token_hex(32)
        result = call_service('send', email, challenge)
        if result == 'denied':
            return error('Enter a single valid email address.', 400)
        if result == 'limited':
            return error('The shared sender has reached its limit. Please try again later.', 429)
        if result != 'sent':
            return error('The shared email service is unavailable. Try again in a minute.', 503)
        request.session['signup'] = dict(name=name, email=email, challenge=challenge,
                                         expires=time.time() + 60 * CODE_MINUTES, attempts=5)
        return JsonResponse({'sent': True, 'delivery': 'email'})

    code = f'{secrets.randbelow(1000000):06d}'
    try:
        sent = send_verification(email, code)
    except OSError:
        sent = 0
    if not sent:
        return error('Email delivery failed. Try again in a minute.', 503)
    request.session['signup'] = dict(name=name, email=email, code=code,
                                     expires=time.time() + 60 * CODE_MINUTES, attempts=5)
    return JsonResponse({'sent': not console, 'delivery': 'console' if console else 'email'})


def pending(request):
    data = request.session.get('signup')
    if data and data['expires'] > time.time():
        return data
    request.session.pop('signup', None)


@sensitive_post_parameters('code')
@require_POST
def verify(request):
    data = pending(request)
    if not data or data.get('verified'):
        return error('Request a new code to continue.')
    code = request.POST.get('code', '')
    if 'challenge' in data:
        result = call_service('verify', data['email'], data['challenge'], code)
        if result in ('expired', 'denied'):
            del request.session['signup']
            return error('Request a new code to continue.')
        if result not in ('verified', 'incorrect'):
            return error('Cannot reach the email service. Please retry.', 503)
        verified = result == 'verified'
    else:
        verified = code == data['code']
    if not verified:
        data['attempts'] -= 1
        if not data['attempts']:
            del request.session['signup']
            return error('Too many attempts. Request a new code.')
        request.session.modified = True
        return error('Incorrect verification code.')
    data.pop('code', None)
    data.pop('challenge', None)
    data['verified'] = True
    request.session.modified = True
    return JsonResponse({'verified': True})


@sensitive_post_parameters('password')
@require_POST
def password(request):
    data = pending(request)
    if not data or not data.get('verified'):
        return error('Verify your email again before creating a password.')
    user = User(username=data['email'], email=data['email'], first_name=data['name'])
    value = request.POST.get('password', '')
    try:
        validate_password(value, user)
    except ValidationError as exc:
        return error(' '.join(exc.messages))
    user.set_password(value)
    try:
        with transaction.atomic():
            user.save(force_insert=True)
    except IntegrityError:
        return error('This email is already registered. Please sign in.')
    del request.session['signup']
    login(request, user)
    return identity(request)


@sensitive_post_parameters('password')
@require_POST
def sign_in(request):
    email = request.POST.get('email', '').strip().lower()
    if limited('login', email, 10, 300) or limited('ip', request.META['REMOTE_ADDR'], 60, 300):
        return error('Too many attempts. Try again in five minutes.', 429)
    user = authenticate(request, username=email, password=request.POST.get('password', ''))
    if not user or user.email.lower() != email:
        return error('Incorrect email or password.', 401)
    request.session.pop('signup', None)
    login(request, user)
    return identity(request)


@require_POST
def sign_out(request):
    logout(request)
    return identity(request)
