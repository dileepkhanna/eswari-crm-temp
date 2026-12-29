"""
Agent Data

Agents collect contact data for one of the three companies (ASE Technologies,
Eswari Group, Eswari Capital). The data lands here first. An admin then assigns
each record to an employee of the target company, which creates a lead in that
company's lead table with the employee as `assigned_to`.
"""
from django.conf import settings
from django.db import models


class AgentData(models.Model):
    STATUS_CHOICES = [
        ('new', 'New'),            # submitted by the agent, waiting for the admin
        ('assigned', 'Assigned'),  # assigned to an employee, lead created
        ('rejected', 'Rejected'),  # rejected by the admin
    ]

    LEAD_TYPE_CHOICES = [
        ('eswari_lead', 'Eswari Group Lead'),
        ('ase_lead', 'ASE Lead'),
        ('capital_lead', 'Eswari Capital Lead'),
    ]

    name = models.CharField(max_length=100)
    phone = models.CharField(max_length=15, help_text="Digits only, 10 to 15 characters")
    email = models.EmailField(blank=True, default='')
    location = models.CharField(max_length=255, blank=True, default='')
    notes = models.TextField(blank=True, default='')

    target_company = models.ForeignKey(
        'accounts.Company',
        on_delete=models.PROTECT,
        related_name='agent_entries',
        help_text="Company this data is meant for",
    )
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='new')
    reject_reason = models.TextField(blank=True, default='')

    # SET_NULL so deleting an agent account never deletes the data they collected
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name='agent_entries',
        help_text="Agent who collected this data",
    )
    assigned_to = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='agent_entries_assigned',
        help_text="Employee this data was assigned to",
    )
    assigned_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='agent_entries_assigned_by',
    )
    assigned_at = models.DateTimeField(null=True, blank=True)

    # Lead created on assignment
    lead_type = models.CharField(max_length=20, choices=LEAD_TYPE_CHOICES, blank=True, default='')
    lead_id = models.IntegerField(null=True, blank=True)

    # Services the contact is interested in. Keys come from agent_data.catalog for the
    # target company; 'custom' means the free text in custom_service applies.
    services = models.JSONField(default=list, blank=True)
    custom_service = models.CharField(max_length=200, blank=True, default='')

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']
        verbose_name = 'Agent Data'
        verbose_name_plural = 'Agent Data'
        unique_together = [('phone', 'target_company')]
        indexes = [
            models.Index(fields=['target_company', 'status']),
            models.Index(fields=['created_by', 'created_at']),
            models.Index(fields=['assigned_to']),
            models.Index(fields=['created_at']),
        ]

    def __str__(self):
        return f"{self.name} - {self.phone}"

    @staticmethod
    def _full_name(user):
        if not user:
            return None
        return f"{user.first_name} {user.last_name}".strip() or user.username

    @property
    def created_by_name(self):
        return self._full_name(self.created_by)

    @property
    def assigned_to_name(self):
        return self._full_name(self.assigned_to)
