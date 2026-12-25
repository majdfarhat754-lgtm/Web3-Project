from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [('cars', '0004_car_listing_type_car_owner_alter_car_dealership')]

    operations = [
        migrations.AlterModelTable(name='car', table='cars_inventory'),
        # Older local servers do not check ownership. Give them a read-only
        # projection of dealership stock while they still handle account mail.
        migrations.RunSQL(
            'CREATE VIEW cars_car AS SELECT * FROM cars_inventory WHERE owner_id IS NULL',
            reverse_sql='DROP VIEW cars_car',
        ),
    ]
