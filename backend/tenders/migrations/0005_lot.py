from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('tenders', '0004_clarification'),
    ]

    operations = [
        migrations.CreateModel(
            name='Lot',
            fields=[
                ('id', models.BigAutoField(auto_created=True,
                 primary_key=True, serialize=False, verbose_name='ID')),
                ('lot_number', models.CharField(max_length=40)),
                ('title', models.CharField(max_length=255)),
                ('description', models.TextField(blank=True)),
                ('estimated_value', models.DecimalField(
                    decimal_places=2, default=0, max_digits=14)),
                ('status', models.CharField(choices=[('open', 'Open'), ('closed', 'Closed'), (
                    'awarded', 'Awarded'), ('cancelled', 'Cancelled')], default='open', max_length=20)),
                ('tender', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE,
                 related_name='lots', to='tenders.tender')),
            ],
            options={
                'ordering': ['lot_number'],
                'unique_together': {('tender', 'lot_number')},
            },
        ),
    ]
