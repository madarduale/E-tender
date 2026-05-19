from django.db import migrations, models


def add_user_permissions_field(apps, schema_editor):
    UserProfile = apps.get_model('tenders', 'UserProfile')
    table_name = UserProfile._meta.db_table
    existing_columns = {
        column.name
        for column in schema_editor.connection.introspection.get_table_description(
            schema_editor.connection.cursor(),
            table_name,
        )
    }
    if 'user_permissions' in existing_columns:
        return

    field = models.JSONField(blank=True, default=dict)
    field.set_attributes_from_name('user_permissions')
    schema_editor.add_field(UserProfile, field)


def remove_user_permissions_field(apps, schema_editor):
    UserProfile = apps.get_model('tenders', 'UserProfile')
    table_name = UserProfile._meta.db_table
    existing_columns = {
        column.name
        for column in schema_editor.connection.introspection.get_table_description(
            schema_editor.connection.cursor(),
            table_name,
        )
    }
    if 'user_permissions' not in existing_columns:
        return

    field = models.JSONField(blank=True, default=dict)
    field.set_attributes_from_name('user_permissions')
    schema_editor.remove_field(UserProfile, field)


class Migration(migrations.Migration):

    dependencies = [
        ('tenders', '0018_document_requirements_multilot_archives'),
    ]

    operations = [
        migrations.SeparateDatabaseAndState(
            database_operations=[
                migrations.RunPython(
                    add_user_permissions_field,
                    remove_user_permissions_field,
                ),
            ],
            state_operations=[
                migrations.AddField(
                    model_name='userprofile',
                    name='user_permissions',
                    field=models.JSONField(blank=True, default=dict),
                ),
            ],
        ),
    ]
