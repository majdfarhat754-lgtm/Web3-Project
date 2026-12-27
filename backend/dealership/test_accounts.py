import re
from contextlib import redirect_stdout
from io import StringIO
from unittest.mock import patch

from django.contrib.auth.models import User
from django.core import mail
from django.core.cache import cache
from django.test import Client, TestCase, override_settings


@override_settings(VERIFICATION_DEPLOYMENT='')
class AccountTests(TestCase):
    root = '/api/account/'
    details = {'name': 'Alex Smith', 'email': 'Alex@example.com'}
    credentials = {'email': 'alex@example.com', 'password': 'tulip8!Springs42'}

    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)

    def post(self, action, **fields):
        return self.client.post(self.root + action + '/', fields)

    def start(self):
        self.assertEqual(self.post('signup', **self.details).status_code, 200)
        self.assertEqual(mail.outbox[0].to, ['alex@example.com'])
        return re.search(r'\d{6}', mail.outbox[0].body).group()

    @patch('dealership.accounts.secrets.randbelow', return_value=1234)
    def test_verification_message(self, _random):
        self.assertEqual(self.start(), '001234')
        message = mail.outbox[0]
        self.assertEqual(message.subject, 'Verify your email for AutoDrive')
        self.assertTrue(message.from_email.startswith('AutoDrive Dealership <'))
        self.assertTrue(message.body_contains('001234'))
        self.assertTrue(message.body_contains('10 minutes'))
        self.assertEqual(message.message().get_content_type(), 'multipart/alternative')
        self.assertEqual(message.alternatives[0].mimetype, 'text/html')

    @override_settings(DEBUG=True, MAILERS={'default': {'BACKEND': 'django.core.mail.backends.console.EmailBackend'}})
    def test_terminal_code_on_localhost(self):
        with redirect_stdout(StringIO()) as terminal, patch('dealership.accounts.secrets.randbelow', return_value=123456):
            response = self.post('signup', **self.details)
        self.assertEqual(response.json(), {'sent': False, 'delivery': 'console'})
        self.assertIn('123456', terminal.getvalue())
        self.assertEqual(self.post('verify', code='123456').status_code, 200)

    @override_settings(DEBUG=False, MAILERS={'default': {'BACKEND': 'django.core.mail.backends.console.EmailBackend'}})
    def test_no_console_codes_outside_development(self):
        self.assertEqual(self.post('signup', **self.details).status_code, 503)
        self.assertNotIn('signup', self.client.session)

    def test_account_lifecycle(self):
        code = self.start()
        self.assertEqual(self.post('password', **self.credentials).status_code, 400)
        self.assertFalse(User.objects.exists())
        self.assertEqual(self.post('verify', code=code).status_code, 200)
        self.assertEqual(self.post('password', password='123').status_code, 400)
        self.assertEqual(self.post('password', **self.credentials).json()['name'], 'Alex Smith')
        self.assertTrue(User.objects.get().check_password(self.credentials['password']))
        self.assertEqual(self.client.get(self.root).json()['name'], 'Alex Smith')
        self.assertIsNone(self.post('logout').json()['name'])
        self.assertEqual(self.post('login', email=self.details['email'], password='wrong').status_code, 401)
        self.assertEqual(self.post('login', **self.credentials).json()['name'], 'Alex Smith')

    def test_expiry(self):
        code = self.start()
        with patch('dealership.accounts.time.time', return_value=9999999999):
            self.assertEqual(self.post('verify', code=code).status_code, 400)

    def test_limits(self):
        code = self.start()
        self.assertEqual(self.post('signup', **self.details).status_code, 429)
        for _ in range(5):
            self.assertEqual(self.post('verify', code='bad').status_code, 400)
        self.assertEqual(self.post('verify', code=code).status_code, 400)

    def test_csrf(self):
        client = Client(enforce_csrf_checks=True)
        self.assertEqual(client.post(self.root + 'login/').status_code, 403)

    @override_settings(VERIFICATION_DEPLOYMENT='shared-test')
    @patch('dealership.accounts.call_service')
    def test_shared_sender(self, service):
        service.side_effect = ['sent', 'incorrect', 'verified']
        self.assertEqual(self.post('signup', **self.details).json()['delivery'], 'email')
        data = self.client.session['signup']
        self.assertNotIn('code', data)
        service.assert_called_with('send', 'alex@example.com', data['challenge'])
        self.assertEqual(self.post('verify', code='111111').status_code, 400)
        self.assertEqual(self.post('password', **self.credentials).status_code, 400)
        self.assertEqual(self.post('verify', code='123456').status_code, 200)
        service.assert_called_with('verify', 'alex@example.com', data['challenge'], '123456')
        self.assertEqual(self.post('password', **self.credentials).status_code, 200)
        self.assertFalse(mail.outbox)

    @override_settings(VERIFICATION_DEPLOYMENT='shared-test')
    @patch('dealership.accounts.call_service')
    def test_shared_sender_never_falls_back(self, service):
        for result, status in [('denied', 400), ('limited', 429), ('unavailable', 503)]:
            cache.clear()
            service.return_value = result
            self.assertEqual(self.post('signup', **self.details).status_code, status)
            self.assertNotIn('signup', self.client.session)
            self.assertFalse(mail.outbox)
