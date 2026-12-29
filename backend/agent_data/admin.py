from django.contrib import admin

from .models import AgentData


@admin.register(AgentData)
class AgentDataAdmin(admin.ModelAdmin):
    list_display = ('name', 'phone', 'target_company', 'status', 'created_by', 'assigned_to', 'created_at')
    list_filter = ('status', 'target_company')
    search_fields = ('name', 'phone', 'location')
    raw_id_fields = ('created_by', 'assigned_to', 'assigned_by')
