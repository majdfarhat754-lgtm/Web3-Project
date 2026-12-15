from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import path, include
from rest_framework.routers import DefaultRouter

from dealership.views import (
    CarViewSet,
    CustomerViewSet,
    SaleViewSet,
    RentalViewSet,
    create_receipt,
    lookup_customer,
    receipt_detail,
    TestDriveListCreateView,
)

router = DefaultRouter()
router.register(r'cars', CarViewSet)
router.register(r'customers', CustomerViewSet)
router.register(r'sales', SaleViewSet)
router.register(r'rentals', RentalViewSet)

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/', include(router.urls)),
    path('api/receipts/', create_receipt, name='receipt-create'),
    path('api/receipts/<str:receipt_number>/', receipt_detail, name='receipt-detail'),
    path('api/lookup_customer/', lookup_customer, name='lookup_customer'),
    path('api/test-drives/', TestDriveListCreateView.as_view(), name='test-drive-list-create'),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)