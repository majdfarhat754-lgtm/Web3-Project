from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import viewsets, status, generics
from rest_framework.decorators import api_view
from rest_framework.response import Response
from cars.models import Car
from .models import Customer, Sale, Rental, Receipt, TestDrive
from .serializers import (
    CarSerializer,
    CustomerSerializer,
    SaleSerializer,
    RentalSerializer,
    ReceiptSerializer,
    TestDriveScheduleSerializer,
)

class CarViewSet(viewsets.ModelViewSet):
    queryset = Car.objects.all()
    serializer_class = CarSerializer

class CustomerViewSet(viewsets.ModelViewSet):
    queryset = Customer.objects.all()
    serializer_class = CustomerSerializer

class SaleViewSet(viewsets.ModelViewSet):
    queryset = Sale.objects.all()
    serializer_class = SaleSerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            sale = serializer.save()
            receipt = Receipt.create_for_sale(sale)
        return Response(ReceiptSerializer(receipt).data, status=status.HTTP_201_CREATED)


class RentalViewSet(viewsets.ModelViewSet):
    queryset = Rental.objects.all()
    serializer_class = RentalSerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            rental = serializer.save()
            receipt = Receipt.create_for_rental(rental)
        return Response(ReceiptSerializer(receipt).data, status=status.HTTP_201_CREATED)


@api_view(['POST'])
def create_receipt(request):
    serializer = ReceiptSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    receipt = serializer.save()
    return Response(ReceiptSerializer(receipt).data, status=status.HTTP_201_CREATED)


@api_view(['GET'])
def receipt_detail(request, receipt_number):
    receipt = get_object_or_404(Receipt, receipt_number=receipt_number)
    return Response(ReceiptSerializer(receipt).data)


@api_view(['GET'])
def lookup_customer(request):
    email = request.query_params.get('email', '').strip()
    if not email:
        return Response({'error': 'Email parameter is required'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        customer = Customer.objects.get(email__iexact=email)
        return Response(CustomerSerializer(customer).data)
    except Customer.DoesNotExist:
        return Response({'found': False}, status=status.HTTP_404_NOT_FOUND)


class TestDriveListCreateView(generics.ListCreateAPIView):
    queryset = TestDrive.objects.select_related('car', 'customer').all().order_by('drive_date')
    serializer_class = TestDriveScheduleSerializer