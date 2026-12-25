import secrets
from decimal import Decimal

from django.db import models


def generate_receipt_number():
    while True:
        receipt_number = f"REC-{secrets.token_hex(4).upper()}"
        if not Receipt.objects.filter(receipt_number=receipt_number).exists():
            return receipt_number


class Dealership(models.Model):
    dealership_id = models.AutoField(primary_key=True)
    name = models.CharField(max_length=150)
    phone = models.CharField(max_length=30)
    email = models.EmailField(unique=True)
    address = models.TextField()

    def __str__(self):
        return self.name


class Customer(models.Model):
    customer_id = models.AutoField(primary_key=True)
    first_name = models.CharField(max_length=100)
    last_name = models.CharField(max_length=100)
    phone = models.CharField(max_length=30)
    email = models.EmailField(unique=True)
    address = models.TextField()

    def __str__(self):
        return f"{self.first_name} {self.last_name}"


class Employee(models.Model):
    EMPLOYEE_ROLES = [
        ('salesperson', 'Salesperson'),
        ('mechanic', 'Mechanic'),
    ]

    employee_id = models.AutoField(primary_key=True)
    first_name = models.CharField(max_length=100)
    last_name = models.CharField(max_length=100)
    role = models.CharField(max_length=30, choices=EMPLOYEE_ROLES)
    phone = models.CharField(max_length=30)
    hire_date = models.DateField()

    def __str__(self):
        return f"{self.first_name} {self.last_name} ({self.role})"


class Sale(models.Model):
    sale_id = models.AutoField(primary_key=True)
    car = models.OneToOneField('cars.Car', on_delete=models.PROTECT, related_name='sale')
    customer = models.ForeignKey(Customer, on_delete=models.CASCADE, related_name='purchases')
    employee = models.ForeignKey(Employee, on_delete=models.SET_NULL, null=True, related_name='sales_handled')
    sale_date = models.DateField(auto_now_add=True)
    sale_price = models.DecimalField(max_digits=10, decimal_places=2)
    payment_method = models.CharField(max_length=50)

    def save(self, *args, **kwargs):
        is_new = self.pk is None
        super().save(*args, **kwargs)
        if is_new:
            self.car.status = 'sold'
            self.car.save()

    def __str__(self):
        return f"Sale #{self.sale_id} - {self.customer}"


class Rental(models.Model):
    rental_id = models.AutoField(primary_key=True)
    car = models.ForeignKey('cars.Car', on_delete=models.PROTECT, related_name='rentals')
    customer = models.ForeignKey(Customer, on_delete=models.CASCADE, related_name='rentals')
    start_date = models.DateField()
    end_date = models.DateField()
    total_cost = models.DecimalField(max_digits=10, decimal_places=2, blank=True)
    payment_method = models.CharField(max_length=50)

    def save(self, *args, **kwargs):
        days = (self.end_date - self.start_date).days
        self.total_cost = self.car.rent_price_per_day * max(days, 1)

        super().save(*args, **kwargs)

    def __str__(self):
        return f"Rental #{self.rental_id} - {self.customer}"


class Receipt(models.Model):
    class TransactionType(models.TextChoices):
        SALE = 'Vehicle Sale', 'Vehicle Sale'
        RENTAL = 'Vehicle Rental', 'Vehicle Rental'

    receipt_number = models.CharField(
        max_length=12,
        unique=True,
        default=generate_receipt_number,
        editable=False,
    )
    transaction_type = models.CharField(max_length=20, choices=TransactionType.choices)
    customer_name = models.CharField(max_length=201)
    customer_email = models.EmailField()
    vehicle_name = models.CharField(max_length=255)
    vin_or_plate = models.CharField(max_length=50)
    rental_days = models.PositiveIntegerField(null=True, blank=True)
    daily_rate = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    subtotal = models.DecimalField(max_digits=12, decimal_places=2)
    tax = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    total_amount = models.DecimalField(max_digits=12, decimal_places=2)
    issued_at = models.DateTimeField(auto_now_add=True)
    sale = models.OneToOneField(
        Sale, on_delete=models.SET_NULL, null=True, blank=True, related_name='receipt'
    )
    rental = models.OneToOneField(
        Rental, on_delete=models.SET_NULL, null=True, blank=True, related_name='receipt'
    )

    @classmethod
    def create_for_sale(cls, sale):
        return cls.objects.create(
            sale=sale,
            transaction_type=cls.TransactionType.SALE,
            customer_name=str(sale.customer),
            customer_email=sale.customer.email,
            vehicle_name=f"{sale.car.year} {sale.car.make} {sale.car.model}",
            vin_or_plate=sale.car.vin,
            subtotal=sale.sale_price,
            tax=Decimal('0.00'),
            total_amount=sale.sale_price,
        )

    @classmethod
    def create_for_rental(cls, rental):
        rental_days = max((rental.end_date - rental.start_date).days, 1)
        return cls.objects.create(
            rental=rental,
            transaction_type=cls.TransactionType.RENTAL,
            customer_name=str(rental.customer),
            customer_email=rental.customer.email,
            vehicle_name=f"{rental.car.year} {rental.car.make} {rental.car.model}",
            vin_or_plate=rental.car.vin,
            rental_days=rental_days,
            daily_rate=rental.car.rent_price_per_day,
            subtotal=rental.total_cost,
            tax=Decimal('0.00'),
            total_amount=rental.total_cost,
        )

    def __str__(self):
        return self.receipt_number


class TestDrive(models.Model):
    car = models.ForeignKey('cars.Car', on_delete=models.CASCADE, related_name='test_drives')
    customer = models.ForeignKey(Customer, on_delete=models.CASCADE, related_name='test_drives')
    drive_date = models.DateTimeField()

    def __str__(self):
        return f"Test Drive: {self.customer} - {self.car} on {self.drive_date}"


class OwnerNotification(models.Model):
    recipient = models.EmailField()
    full_name = models.CharField(max_length=301)
    email = models.EmailField()
    phone = models.CharField(max_length=30)
    sent_at = models.DateTimeField(null=True, blank=True)
    retry_after = models.DateTimeField(null=True, blank=True)

    class Meta:
        abstract = True


class TestDriveNotification(OwnerNotification):
    drive = models.OneToOneField(TestDrive, on_delete=models.CASCADE, related_name='notification')
    utc_offset = models.SmallIntegerField(default=0)


class RentalNotification(OwnerNotification):
    rental = models.OneToOneField(Rental, on_delete=models.CASCADE, related_name='notification')
    pickup = models.DateField()
    due_back = models.DateField()


class Service(models.Model):
    service_id = models.AutoField(primary_key=True)
    car = models.ForeignKey('cars.Car', on_delete=models.CASCADE, related_name='services')
    employee = models.ForeignKey(Employee, on_delete=models.SET_NULL, null=True, related_name='services_performed')
    service_date = models.DateField()
    description = models.TextField()
    cost = models.DecimalField(max_digits=10, decimal_places=2)

    def __str__(self):
        return f"Service #{self.service_id} for {self.car}"
