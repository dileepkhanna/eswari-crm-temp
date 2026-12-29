from django.db import migrations, models


class Migration(migrations.Migration):
    """Add the services fields only.

    Deliberately does not touch phone uniqueness or target_company nullability,
    which migration 0002 changed and which are still being decided.
    """

    dependencies = [
        ("agent_data", "0002_company_optional_unique_phone"),
    ]

    operations = [
        migrations.AddField(
            model_name="agentdata",
            name="services",
            field=models.JSONField(blank=True, default=list),
        ),
        migrations.AddField(
            model_name="agentdata",
            name="custom_service",
            field=models.CharField(blank=True, default="", max_length=200),
        ),
    ]
