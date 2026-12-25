from datetime import timedelta, timezone
from email.utils import formataddr, parseaddr

from django.conf import settings
from django.core.mail import EmailMultiAlternatives, mailers
from django.core.mail.backends.console import EmailBackend as ConsoleBackend
from django.core.validators import validate_email
from django.core.exceptions import ValidationError
from django.db.models import Q
from django.template.loader import render_to_string
from django.utils import timezone as clock

from .models import RentalNotification, TestDriveNotification


def owner_email(car):
    contact = car.owner if car.owner_id else car.dealership
    address = contact.email.strip() if contact else ''
    try:
        validate_email(address)
    except ValidationError:
        return None
    domain = address.rsplit('@', 1)[1].lower()
    if domain.endswith(('.example', '.invalid', '.test', '.localhost')) or domain in {
        'example.com', 'example.net', 'example.org', 'localhost'
    }:
        return None
    return address


def pending_notifications(model=TestDriveNotification):
    now = clock.now()
    upcoming = Q(due_back__gte=now.date()) if model is RentalNotification else Q(drive__drive_date__gt=now)
    return model.objects.filter(
        Q(retry_after__isnull=True) | Q(retry_after__lte=now),
        upcoming, sent_at__isnull=True,
    )


def notify_owner(pk, model=TestDriveNotification):
    # Keep private contact information out of development console mail.
    if isinstance(mailers['default'], ConsoleBackend):
        return False
    # Claim once even if the request and retry command run together.
    if not pending_notifications(model).filter(pk=pk).update(retry_after=clock.now() + timedelta(minutes=5)):
        return False
    if model is RentalNotification:
        notice = model.objects.select_related('rental__car').get(pk=pk)
        car = notice.rental.car
        title = 'Your car has been rented'
        reply = 'Reply to this email to coordinate pickup and return with the renter.'
        dates = [('Pickup date', notice.pickup.strftime('%A, %B %d, %Y')),
                 ('Return date', notice.due_back.strftime('%A, %B %d, %Y'))]
    else:
        notice = model.objects.select_related('drive__car').get(pk=pk)
        car = notice.drive.car
        title = 'New test drive request'
        reply = 'Reply to this email to confirm the requested time or suggest another time with the driver.'
        local = notice.drive.drive_date.astimezone(timezone(timedelta(minutes=notice.utc_offset)))
        offset = local.strftime('%z')
        when = local.strftime('%A, %B %d, %Y at %I:%M %p') + f' (UTC{offset[:3]}:{offset[3:]})'
        dates = [('Preferred time', when)]
    if owner_email(car) != notice.recipient:
        return False
    vehicle = f'{car.year} {car.make} {car.model}'
    rows = [('Vehicle', vehicle), ('VIN', car.vin), *dates,
            ('Full name', notice.full_name), ('Email', notice.email), ('Phone', notice.phone)]
    details = '\n'.join(f'{key}: {value}' for key, value in rows)
    message = EmailMultiAlternatives(
        subject=f'{title} | AutoDrive',
        body=f'{title}\n\n{details}\n\n{reply}',
        from_email=formataddr(('AutoDrive Dealership', parseaddr(settings.DEFAULT_FROM_EMAIL)[1])),
        to=[notice.recipient], reply_to=[notice.email],
    )
    context = {'title': title, 'rows': rows, 'reply': reply}
    message.attach_alternative(render_to_string('dealership/owner_notice.html', context), 'text/html')
    try:
        if not message.send():
            return False
    except (OSError, ValueError):
        return False
    model.objects.filter(pk=pk).update(sent_at=clock.now(), retry_after=None)
    return True
