from django.urls import path

from . import views

urlpatterns = [
    path('companies/', views.target_companies, name='agent-data-companies'),
    path('entries/', views.entries, name='agent-data-entries'),
    path('entries/<int:pk>/', views.entry_detail, name='agent-data-entry-detail'),
    path('stats/', views.stats, name='agent-data-stats'),
    path('bulk-upload/', views.bulk_upload, name='agent-data-bulk-upload'),
    path('template/', views.download_template, name='agent-data-template'),
    # admin only
    path('employees/', views.assignable_employees, name='agent-data-employees'),
    path('agents/', views.agents_list, name='agent-data-agents'),
    path('assign/', views.assign, name='agent-data-assign'),
    path('reject/', views.reject, name='agent-data-reject'),
    path('bulk-delete/', views.bulk_delete, name='agent-data-bulk-delete'),
]
