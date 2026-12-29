import django.db.models.deletion
from django.db import migrations, models


def check_every_record_has_a_company(apps, schema_editor):
    """The company becomes required again. Stop with a clear message instead of a database error."""
    AgentData = apps.get_model('agent_data', 'AgentData')
    missing = AgentData.objects.filter(target_company__isnull=True).count()
    if missing:
        raise RuntimeError(
            f'{missing} agent data record(s) have no company. Set a company on them (or delete them) '
            'before running this migration.'
        )


class Migration(migrations.Migration):
    """Undo 0002: the agent picks the company, and a phone number is unique per company.

    0002 made the company optional and the phone number unique across all companies. That was
    not wanted: the agent always chooses the company, and the same number may be sent to more
    than one company. This puts back the rules from 0001.
    """

    dependencies = [
        ('agent_data', '0003_add_services'),
    ]

    operations = [
        migrations.RunPython(check_every_record_has_a_company, migrations.RunPython.noop),
        migrations.AlterField(
            model_name='agentdata',
            name='target_company',
            field=models.ForeignKey(
                help_text='Company this data is meant for',
                on_delete=django.db.models.deletion.PROTECT,
                related_name='agent_entries',
                to='accounts.company',
            ),
        ),
        # Drop the "unique on its own" rule first, then add "unique per company"
        migrations.AlterField(
            model_name='agentdata',
            name='phone',
            field=models.CharField(help_text='Digits only, 10 to 15 characters', max_length=15),
        ),
        migrations.AlterUniqueTogether(
            name='agentdata',
            unique_together={('phone', 'target_company')},
        ),
    ]
