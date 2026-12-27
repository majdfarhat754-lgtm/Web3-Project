from django.conf import settings
from django.db import models

class Car(models.Model):
    class Meta:
        db_table = 'cars_inventory'

    CONDITION_CHOICES = [
        ('new', 'New'),
        ('used', 'Used'),
    ]
    STATUS_CHOICES = [
        ('available', 'Available'),
        ('sold', 'Sold'),
        ('rented', 'Rented'),
    ]

    vin = models.CharField(max_length=50, primary_key=True)
    dealership = models.ForeignKey('dealership.Dealership', on_delete=models.CASCADE, related_name='cars', null=True, blank=True)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT,
                              related_name='listings', null=True, blank=True)
    listing_type = models.CharField(max_length=4, default='both',
                                    choices=[('sale', 'For sale'), ('rent', 'For rent'), ('both', 'Sale and rent')])
    make = models.CharField(max_length=100)
    model = models.CharField(max_length=100)
    year = models.PositiveIntegerField()
    color = models.CharField(max_length=50)
    mileage = models.PositiveIntegerField()
    price = models.DecimalField(max_digits=10, decimal_places=2)
    rent_price_per_day = models.DecimalField(max_digits=8, decimal_places=2)
    condition = models.CharField(max_length=10, choices=CONDITION_CHOICES)
    status = models.CharField(max_length=15, choices=STATUS_CHOICES, default='available')
    image = models.ImageField(upload_to='cars/', null=True, blank=True)

    def __str__(self):
        return f"{self.year} {self.make} {self.model} [VIN: {self.vin}]"


class CarPhoto(models.Model):
    name = models.CharField(max_length=255, primary_key=True)
    content = models.BinaryField()
