from django.db import transaction, IntegrityError
from django.db.models.deletion import ProtectedError
from django.db.models import Prefetch
from django.shortcuts import get_object_or_404
from django.views.decorators.cache import never_cache
from rest_framework import viewsets, status
from rest_framework.decorators import api_view, permission_classes, authentication_classes
from rest_framework.authentication import SessionAuthentication
from rest_framework.permissions import IsAuthenticated, IsAdminUser, SAFE_METHODS
from rest_framework.response import Response
from cars.models import Car
from .models import Customer, Sale, Rental, Receipt, TestDrive, TestDriveNotification, RentalNotification
from .notifications import notify_owner, owner_email
from .serializers import (
    CarSerializer,
    OwnerCarSerializer,
    ListingSerializer,
    TestDriveRequestSerializer,
    TestDriveScheduleSerializer,
    CustomerSerializer,
    SaleSerializer,
    RentalSerializer,
    ReceiptSerializer,
)

class CarViewSet(viewsets.ModelViewSet):
    queryset = Car.objects.prefetch_related('rentals')
    serializer_class = CarSerializer

    def get_permissions(self):
        return [] if self.request.method in SAFE_METHODS else [IsAdminUser()]

    def get_queryset(self):
        cars = super().get_queryset()
        return cars if self.request.method in SAFE_METHODS else cars.filter(owner__isnull=True)


@never_cache
@api_view(['GET', 'POST'])
@authentication_classes([SessionAuthentication])
@permission_classes([IsAuthenticated])
def list_car(request):
    if request.method == 'GET':
        rentals = Rental.objects.select_related('customer', 'notification', 'receipt')
        drives = TestDrive.objects.select_related('customer', 'notification')
        listings = Car.objects.filter(owner=request.user).prefetch_related(
            Prefetch('rentals', queryset=rentals),
            Prefetch('test_drives', queryset=drives),
        ).order_by('make', 'model', 'vin')
        return Response(OwnerCarSerializer(listings, many=True, context={'request': request}).data)

    serializer = ListingSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    car = serializer.save(owner=request.user)
    return Response(OwnerCarSerializer(car, context={'request': request}).data, status=status.HTTP_201_CREATED)


def remove_unused_photo(photo):
    if photo and not Car.objects.filter(image=photo.name).exists():
        photo.storage.delete(photo.name)


@api_view(['PATCH', 'DELETE'])
@authentication_classes([SessionAuthentication])
@permission_classes([IsAuthenticated])
@transaction.atomic
def manage_car(request, vin):
    car = get_object_or_404(Car.objects.select_for_update(), vin=vin, owner=request.user)
    if car.status != 'available':
        return Response({'detail': 'Sold or rented cars cannot be changed.'}, status=409)
    previous = car.image
    if request.method == 'DELETE':
        try:
            car.delete()
        except ProtectedError:
            return Response({'detail': 'This car has a recorded transaction.'}, status=409)
        transaction.on_commit(lambda: remove_unused_photo(previous), robust=True)
        return Response(status=204)

    serializer = ListingSerializer(car, data=request.data, partial=True)
    serializer.is_valid(raise_exception=True)
    car = serializer.save()
    if previous != car.image:
        transaction.on_commit(lambda: remove_unused_photo(previous), robust=True)
    return Response(OwnerCarSerializer(car, context={'request': request}).data)

@never_cache
@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
@transaction.atomic
def request_test_drive(request):
    if request.method == 'GET':
        drives = TestDrive.objects.select_related('car', 'customer', 'notification').order_by('drive_date')
        if not request.user.is_staff:
            drives = drives.filter(car__owner=request.user)
        return Response(TestDriveScheduleSerializer(drives, many=True).data)
    serializer = TestDriveRequestSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    user = request.user
    if not user.email or data['car'].owner_id == user.pk:
        return Response({'detail': 'This account cannot request this test drive.'}, status=400)
    if TestDrive.objects.filter(car=data['car'], drive_date=data['drive_date']).exists():
        return Response({'detail': 'That time is taken. Choose another time.'}, status=409)
    first, _, last = (user.get_full_name() or user.username).partition(' ')
    customer, created = Customer.objects.get_or_create(
        email=user.email, defaults={'first_name': first[:100], 'last_name': last[:100],
                                    'phone': data['phone'], 'address': ''})
    if not created and customer.phone != data['phone']:
        customer.phone = data['phone']
        customer.save(update_fields=['phone'])
    drive = TestDrive.objects.create(car=data['car'], customer=customer, drive_date=data['drive_date'])
    recipient = owner_email(drive.car)
    if recipient:
        notice = TestDriveNotification.objects.create(
            drive=drive, recipient=recipient, full_name=user.get_full_name() or user.username,
            email=user.email, phone=data['phone'], utc_offset=data['utc_offset'])
        transaction.on_commit(lambda: notify_owner(notice.pk), robust=True)
    return Response({'requested': True, 'owner_contact_available': bool(recipient)}, status=201)


class CustomerViewSet(viewsets.ModelViewSet):
    queryset = Customer.objects.all()
    serializer_class = CustomerSerializer

class SaleViewSet(viewsets.ModelViewSet):
    permission_classes = [IsAuthenticated]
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
    permission_classes = [IsAuthenticated]
    queryset = Rental.objects.all()
    serializer_class = RentalSerializer

    def get_queryset(self):
        user = self.request.user
        if user.is_staff:
            return super().get_queryset()
        if not user.email or self.request.method not in SAFE_METHODS:
            return Rental.objects.none()
        return super().get_queryset().filter(customer__email__iexact=user.email)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            try:
                rental = serializer.save()
            except IntegrityError as exc:
                if 'overlapping rental' not in str(exc):
                    raise
                return Response({'detail': 'Those dates were just booked. Choose different dates.'}, status=409)
            receipt = Receipt.create_for_rental(rental)
            recipient = owner_email(rental.car)
            if recipient and request.user.email:
                notice = RentalNotification.objects.create(
                    rental=rental, recipient=recipient,
                    full_name=serializer.validated_data.get('renter_name') or
                              request.user.get_full_name() or request.user.username,
                    email=request.user.email,
                    phone=serializer.validated_data.get('renter_phone', rental.customer.phone),
                    pickup=rental.start_date, due_back=rental.end_date,
                )
                transaction.on_commit(lambda: notify_owner(notice.pk, RentalNotification), robust=True)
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
