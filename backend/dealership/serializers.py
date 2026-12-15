from rest_framework import serializers
from cars.models import Car
from .models import Dealership, Customer, Sale, Rental, Receipt, TestDrive

class CarSerializer(serializers.ModelSerializer):
    dealership_name = serializers.CharField(source='dealership.name', read_only=True)

    class Meta:
        model = Car
        fields = '__all__'

class CustomerSerializer(serializers.ModelSerializer):
    class Meta:
        model = Customer
        fields = '__all__'

class SaleSerializer(serializers.ModelSerializer):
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
    customer_email = serializers.EmailField(source='customer.email', read_only=True)
    customer_phone = serializers.CharField(source='customer.phone', read_only=True)
    scheduled_date = serializers.SerializerMethodField()
    scheduled_time = serializers.SerializerMethodField()
    status = serializers.SerializerMethodField()

    def get_car_name(self, obj):
        return str(obj.car)

    def get_customer_name(self, obj):
        return str(obj.customer)

    def get_status(self, obj):
        return 'Scheduled'

    def get_scheduled_date(self, obj):
        return obj.drive_date.strftime('%Y-%m-%d')

    def get_scheduled_time(self, obj):
        return obj.drive_date.strftime('%I:%M %p')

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