from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import path, include
from rest_framework.routers import DefaultRouter
from dealership import accounts

from dealership.views import (
    CarViewSet,
    list_car,
    manage_car,
    request_test_drive,
    CustomerViewSet,
    SaleViewSet,
    RentalViewSet,
    create_receipt,
    lookup_customer,
    receipt_detail,
)

router = DefaultRouter()
router.register(r'cars', CarViewSet)
router.register(r'customers', CustomerViewSet)
router.register(r'sales', SaleViewSet)
router.register(r'rentals', RentalViewSet)

urlpatterns = [
    path('api/checkout/profile/', accounts.session),
    path('api/test-drives/', request_test_drive, name='test-drive'),
    path('api/account/cars/', list_car, name='list-car'),
    path('api/account/cars/<str:vin>/', manage_car, name='manage-car'),
    path('api/account/', accounts.session),
    path('api/account/signup/', accounts.signup),
    path('api/account/verify/', accounts.verify),
    path('api/account/password/', accounts.password),
    path('api/account/login/', accounts.sign_in),
    path('api/account/logout/', accounts.sign_out),
    path('admin/', admin.site.urls),
    path('api/', include(router.urls)),
    path('api/receipts/', create_receipt, name='receipt-create'),
    path('api/receipts/<str:receipt_number>/', receipt_detail, name='receipt-detail'),
    path('api/lookup_customer/', lookup_customer, name='lookup_customer'),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
else:
    from cars.storage import photo
    urlpatterns += [path('media/<path:name>', photo, name='car-photo')]
