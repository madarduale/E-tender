from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('tenders', '0013_tender_application_levels_tender_location_cities_and_more'),
    ]

    operations = [
        migrations.AddField(
            model_name='userprofile',
            name='application_levels',
            field=models.JSONField(blank=True, default=list),
        ),
        migrations.AddField(
            model_name='userprofile',
            name='city_scopes',
            field=models.JSONField(blank=True, default=list),
        ),
    ]
