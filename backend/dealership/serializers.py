from rest_framework import serializers
from cars.models import Car
from .models import Dealership, Customer, Sale, Rental, Receipt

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