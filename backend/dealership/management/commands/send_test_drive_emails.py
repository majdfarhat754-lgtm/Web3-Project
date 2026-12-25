import time

from django.core.management.base import BaseCommand, CommandError
from django.core.mail import mailers
from django.core.mail.backends.console import EmailBackend as ConsoleBackend
from django.db import close_old_connections

from dealership.notifications import notify_owner, pending_notifications
from dealership.models import RentalNotification, TestDriveNotification


class Command(BaseCommand):
    help = 'Send pending rental and test drive notifications.'

    def add_arguments(self, parser):
        parser.add_argument('--watch', action='store_true')

    def handle(self, *args, **options):
        if isinstance(mailers['default'], ConsoleBackend):
            raise CommandError('Configure SMTP before sending test drive emails.')
        while True:
            close_old_connections()
            for model in (TestDriveNotification, RentalNotification):
                for pk in list(pending_notifications(model).values_list('pk', flat=True)):
                    if notify_owner(pk, model):
                        self.stdout.write('Owner notification sent.')
                    else:
                        self.stdout.write('Notification deferred. Retrying pending messages in five minutes.')
            if not options['watch']:
                return
            time.sleep(5)
