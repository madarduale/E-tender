from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('tenders', '0017_tender_republish_count_alter_award_contract_status'),
    ]

    operations = [
        migrations.AlterField(
            model_name='organization',
            name='country_code',
            field=models.CharField(default='SO', max_length=3),
        ),
        migrations.AlterField(
            model_name='tender',
            name='country_code',
            field=models.CharField(default='SO', max_length=3),
        ),
        migrations.AlterField(
            model_name='tender',
            name='location_country_code',
            field=models.CharField(blank=True, default='', max_length=3),
        ),
        migrations.CreateModel(
            name='TenderDocumentRequirement',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('key', models.CharField(max_length=80)),
                ('name', models.CharField(max_length=160)),
                ('description', models.TextField(blank=True)),
                ('required', models.BooleanField(default=True)),
                ('display_order', models.PositiveSmallIntegerField(default=1)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('tender', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='document_requirements', to='tenders.tender')),
            ],
            options={
                'ordering': ['display_order', 'id'],
                'unique_together': {('tender', 'key')},
            },
        ),
        migrations.AlterField(
            model_name='biddocument',
            name='document_type',
            field=models.CharField(choices=[('certification', 'Certification Upload'), ('cv', 'CV Upload'), ('financial', 'Financial Proposal Upload'), ('technical', 'Technical Proposal Upload'), ('support', 'Other Support Documents')], max_length=80),
        ),
        migrations.AddField(
            model_name='biddocument',
            name='requirement',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='bid_documents', to='tenders.tenderdocumentrequirement'),
        ),
    ]
