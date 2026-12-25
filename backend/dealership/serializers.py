from datetime import date, timedelta, timezone as fixed_timezone
from io import BytesIO
from uuid import uuid4

from django.core.files.base import ContentFile
from django.utils import timezone
from PIL import Image, ImageOps
from rest_framework import serializers
from cars.models import Car
from .models import Dealership, Customer, Sale, Rental, Receipt, TestDrive

class CarSerializer(serializers.ModelSerializer):
    can_manage = serializers.SerializerMethodField()
    booked_dates = serializers.SerializerMethodField()

    def get_booked_dates(self, car):
        today = timezone.localdate()
        return [{'start': r.start_date.isoformat(), 'end': r.end_date.isoformat()}
                for r in car.rentals.all() if r.end_date > today]

    def get_can_manage(self, car):
        request = self.context.get('request')
        return bool(request and request.user.is_authenticated and
                    car.owner_id == request.user.pk and car.status == 'available')

    dealership_name = serializers.CharField(source='dealership.name', read_only=True)

    class Meta:
        model = Car
        exclude = ['owner']


class OwnerCarSerializer(CarSerializer):
    rental_history = serializers.SerializerMethodField()
    test_drives = serializers.SerializerMethodField()

    def get_test_drives(self, car):
        now = timezone.now()
        rows = []
        for drive in sorted(car.test_drives.all(), key=lambda item: item.drive_date, reverse=True):
            notice = getattr(drive, 'notification', None)
            offset = notice.utc_offset if notice else 0
            local = drive.drive_date.astimezone(fixed_timezone(timedelta(minutes=offset)))
            rows.append({
                'requester': notice.full_name if notice else str(drive.customer),
                'requested_time': local.isoformat(),
                'status': 'Upcoming' if drive.drive_date > now else 'Past',
            })
        return rows

    def get_rental_history(self, car):
        today = timezone.localdate()
        history = []
        for rental in car.rentals.all():
            notice = getattr(rental, 'notification', None)
            receipt = getattr(rental, 'receipt', None)
            name = (notice.full_name if notice else
                    receipt.customer_name if receipt else str(rental.customer))
            history.append({
                'renter': name,
                'pickup': rental.start_date.isoformat(),
                'return_date': rental.end_date.isoformat(),
                'status': ('Upcoming' if today < rental.start_date else
                           'Current' if today < rental.end_date else 'Past'),
            })
        return sorted(history, key=lambda row: row['pickup'], reverse=True)


class ListingSerializer(serializers.ModelSerializer):
    vin = serializers.RegexField(r'^[a-zA-Z0-9-]+$', max_length=50)
    year = serializers.IntegerField(min_value=1886, max_value=date.today().year + 1)
    listing_type = serializers.ChoiceField(choices=['rent', 'sale', 'both'])
    image = serializers.ImageField()

    class Meta:
        model = Car
        fields = ['vin', 'make', 'model', 'color', 'year', 'condition', 'mileage',
                  'listing_type', 'price', 'rent_price_per_day', 'image']
        extra_kwargs = {'price': {'required': False}, 'rent_price_per_day': {'required': False}}

    def validate_vin(self, value):
        if self.instance:
            if value.upper() != self.instance.vin:
                raise serializers.ValidationError('The VIN cannot be changed.')
            return self.instance.vin
        if Car.objects.filter(vin__iexact=value).exists():
            raise serializers.ValidationError('This VIN is already listed.')
        return value.upper()

    def validate_image(self, value):
        if value.size > 8 * 1024 * 1024:
            raise serializers.ValidationError('Choose a photo under 8 MB.')
        try:
            with Image.open(value) as photo:
                if photo.format not in ('JPEG', 'PNG', 'WEBP') or photo.width * photo.height > 25000000:
                    raise serializers.ValidationError('Use a JPEG, PNG or WebP up to 25 megapixels.')
                photo.thumbnail((1920, 1920))
                output = BytesIO()
                ImageOps.exif_transpose(photo).convert('RGB').save(output, 'JPEG', quality=88)
                return ContentFile(output.getvalue(), name=f'{uuid4().hex}.jpg')
        except (OSError, ValueError, Image.DecompressionBombError):
            raise serializers.ValidationError('Unable to read this photo.')

    def validate(self, attrs):
        listing_type = attrs.get('listing_type', getattr(self.instance, 'listing_type', None))
        for key, mode in [('price', 'sale'), ('rent_price_per_day', 'rent')]:
            if listing_type not in (mode, 'both'):
                attrs[key] = 0
            elif attrs.get(key, getattr(self.instance, key, 0)) <= 0:
                raise serializers.ValidationError({key: 'Enter a price greater than zero.'})
        return attrs

class TestDriveRequestSerializer(serializers.Serializer):
    car = serializers.PrimaryKeyRelatedField(queryset=Car.objects.filter(
        status='available', listing_type__in=['sale', 'both']))
    phone = serializers.RegexField(r'^[+()0-9 .-]+$', max_length=30)
    utc_offset = serializers.IntegerField(min_value=-720, max_value=840, default=0)
    drive_date = serializers.DateTimeField()

    def validate_drive_date(self, value):
        if value <= timezone.now():
            raise serializers.ValidationError('Choose a future date and time.')
        return value


class CustomerSerializer(serializers.ModelSerializer):
    class Meta:
        model = Customer
        fields = '__all__'

class SaleSerializer(serializers.ModelSerializer):
    def validate_car(self, car):
        if car.listing_type == 'rent' or car.status != 'available':
            raise serializers.ValidationError('This car is not available for purchase.')
        return car

    customer_details = CustomerSerializer(source='customer', read_only=True)
    car_details = CarSerializer(source='car', read_only=True)

    class Meta:
        model = Sale
        fields = '__all__'
        read_only_fields = ['sale_date', 'sale_price']

    def create(self, validated_data):
        car = validated_data['car']
        validated_data['sale_price'] = car.price
        return super().create(validated_data)

class RentalSerializer(serializers.ModelSerializer):
    renter_name = serializers.CharField(write_only=True, required=False, max_length=301)
    renter_phone = serializers.RegexField(r'^[+()0-9 .-]+$', write_only=True, required=False, max_length=30)

    def validate(self, attrs):
        start = attrs.get('start_date', getattr(self.instance, 'start_date', None))
        end = attrs.get('end_date', getattr(self.instance, 'end_date', None))
        car = attrs.get('car', getattr(self.instance, 'car', None))
        if end <= start:
            raise serializers.ValidationError({'end_date': 'Return must be after pickup.'})
        conflicts = Rental.objects.filter(car=car, start_date__lt=end, end_date__gt=start)
        if self.instance:
            conflicts = conflicts.exclude(pk=self.instance.pk)
        if conflicts.exists():
            raise serializers.ValidationError({'detail': 'This car is already booked for those dates. Choose different dates.'})
        if self.instance is None:
            if start < timezone.localdate():
                raise serializers.ValidationError({'detail': 'Choose today or a later pickup date.'})
            user = self.context['request'].user
            if user.email and user.email.lower() != attrs['customer'].email.lower():
                raise serializers.ValidationError({'customer': 'Use your signed-in email address.'})
        return attrs

    def create(self, validated_data):
        validated_data.pop('renter_name', None)
        validated_data.pop('renter_phone', None)
        return super().create(validated_data)

    def validate_car(self, car):
        if car.listing_type == 'sale' or car.status != 'available':
            raise serializers.ValidationError('This car is not available for rent.')
        return car

    customer_details = CustomerSerializer(source='customer', read_only=True)
    car_details = CarSerializer(source='car', read_only=True)

    class Meta:
        model = Rental
        fields = '__all__'
        read_only_fields = ['total_cost']


class ReceiptSerializer(serializers.ModelSerializer):
    sale = serializers.PrimaryKeyRelatedField(
        queryset=Sale.objects.all(), required=False, allow_null=True
    )
    rental = serializers.PrimaryKeyRelatedField(
        queryset=Rental.objects.all(), required=False, allow_null=True
    )

    class Meta:
        model = Receipt
        fields = '__all__'
        read_only_fields = [
            'receipt_number',
            'transaction_type',
            'customer_name',
            'customer_email',
            'vehicle_name',
            'vin_or_plate',
            'rental_days',
            'daily_rate',
            'subtotal',
            'tax',
            'total_amount',
            'issued_at',
        ]

    def validate(self, attrs):
        sale = attrs.get('sale')
        rental = attrs.get('rental')
        if (sale is None) == (rental is None):
            raise serializers.ValidationError('Provide exactly one sale or rental.')
        related_name = 'sale' if sale else 'rental'
        transaction_record = sale or rental
        if Receipt.objects.filter(**{related_name: transaction_record}).exists():
            raise serializers.ValidationError(
                f'This {related_name} already has a receipt.'
            )
        return attrs

    def create(self, validated_data):
        sale = validated_data.get('sale')
        if sale:
            return Receipt.create_for_sale(sale)
        return Receipt.create_for_rental(validated_data['rental'])


class TestDriveScheduleSerializer(serializers.ModelSerializer):
    car_name = serializers.SerializerMethodField()
    customer_name = serializers.SerializerMethodField()
    customer_email = serializers.SerializerMethodField()
    customer_phone = serializers.SerializerMethodField()
    scheduled_date = serializers.SerializerMethodField()
    scheduled_time = serializers.SerializerMethodField()
    status = serializers.SerializerMethodField()

    def get_car_name(self, obj):
        return str(obj.car)

    def get_customer_name(self, obj):
        return getattr(obj.notification, 'full_name', str(obj.customer)) if hasattr(obj, 'notification') else str(obj.customer)

    def get_customer_phone(self, obj):
        return getattr(getattr(obj, 'notification', None), 'phone', obj.customer.phone)

    def get_customer_email(self, obj):
        return getattr(getattr(obj, 'notification', None), 'email', obj.customer.email)

    def get_status(self, obj):
        return 'Upcoming' if obj.drive_date > timezone.now() else 'Past'

    def local_time(self, obj):
        offset = getattr(getattr(obj, 'notification', None), 'utc_offset', 0)
        return obj.drive_date.astimezone(fixed_timezone(timedelta(minutes=offset)))

    def get_scheduled_date(self, obj):
        return self.local_time(obj).strftime('%Y-%m-%d')

    def get_scheduled_time(self, obj):
        return self.local_time(obj).strftime('%I:%M %p UTC%z')

    class Meta:
        model = TestDrive
        fields = [
            'id',
            'car',
            'car_name',
            'customer',
            'customer_name',
            'customer_email',
            'customer_phone',
            'drive_date',
            'scheduled_date',
            'scheduled_time',
            'status',
        ]
