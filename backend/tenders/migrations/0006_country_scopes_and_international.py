from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('tenders', '0005_lot'),
    ]

    operations = [
        migrations.AddField(
            model_name='userprofile',
            name='country_scopes',
            field=models.JSONField(blank=True, default=list),
        ),
        migrations.AddField(
            model_name='userprofile',
            name='must_change_password',
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name='tender',
            name='is_international',
            field=models.BooleanField(default=False),
        ),
    ]
