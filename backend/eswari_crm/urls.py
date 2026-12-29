"""
URL configuration for eswari_crm project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/5.0/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""
from django.contrib import admin
from django.urls import path, include
from django.conf import settings
from django.conf.urls.static import static
from django.http import HttpResponse, Http404
from django.views.static import serve
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.cache import cache_control
import os
from . import views
from accounts.hr_reports import dashboard_metrics, employee_statistics, leave_statistics
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView, SpectacularRedocView

def serve_media_with_cors(request, path):
    """Serve media files with CORS headers"""
    try:
        response = serve(request, path, document_root=settings.MEDIA_ROOT)
        # Add CORS headers for media files
        response['Access-Control-Allow-Origin'] = '*'
        response['Access-Control-Allow-Methods'] = 'GET, OPTIONS'
        response['Access-Control-Allow-Headers'] = 'Content-Type'
        return response
    except Http404:
        raise Http404("Media file not found")

urlpatterns = [
    path("django-admin/", admin.site.urls),
    path("api/health/", views.health_check, name="health_check"),
    path("api/auth/", include("accounts.urls")),
    path("api/", include("leads.urls")),
    path("api/", include("projects.urls")),
    path("api/", include("tasks.urls")),
    path("api/leaves/", include("leaves.urls")),
    path("api/announcements/", include("announcements.urls")),
    path("api/activity-logs/", include("activity_logs.urls")),
    path("api/", include("holidays.urls")),
    path("api/", include("customers.urls")),
    path("api/", include("ase_customers.urls")),  # ASE Customers URLs
    path("api/", include("ase_leads.urls")),      # ASE Leads URLs
    path("api/capital/", include("capital.urls")),  # Eswari Capital URLs
    path("api/", include("teams.urls")),          # Teams URLs for ASE Technologies
    path("api/tech/", include("tech_projects.urls")),  # Technical team projects and tasks
    path("api/app-settings/", include("app_settings.urls")),
    path("api/notifications/", include("notifications.urls")),
    path("api/hr/reports/dashboard/", dashboard_metrics, name="hr_dashboard_metrics"),
    path("api/hr/reports/employees/", employee_statistics, name="hr_employee_statistics"),
    path("api/hr/reports/leaves/", leave_statistics, name="hr_leave_statistics"),
    path("api/documentation/", include("documentation.urls")),
    path("api/", include("birthdays.urls")),  # Birthday calendar URLs
    path("api/insights/", include("analytics.urls")),  # Unified analytics (renamed from 'analytics' to avoid ad-blocker filters)
    path("api/bulk/", include("bulk_operations.urls")),  # Bulk operations
    path("api/agent-data/", include("agent_data.urls")),  # Agent role: collected data

    # ═══════════════════════════════════════════════════════════════════════
    # API v1 — Versioned endpoints (mirrors /api/ for mobile app stability)
    # The mobile app should migrate to /api/v1/ for future-proof compatibility
    # ═══════════════════════════════════════════════════════════════════════
    path("api/v1/health/", views.health_check, name="v1_health_check"),
    path("api/v1/auth/", include("accounts.urls")),
    path("api/v1/", include("leads.urls")),
    path("api/v1/", include("projects.urls")),
    path("api/v1/", include("tasks.urls")),
    path("api/v1/leaves/", include("leaves.urls")),
    path("api/v1/announcements/", include("announcements.urls")),
    path("api/v1/activity-logs/", include("activity_logs.urls")),
    path("api/v1/", include("holidays.urls")),
    path("api/v1/", include("customers.urls")),
    path("api/v1/", include("ase_customers.urls")),
    path("api/v1/", include("ase_leads.urls")),
    path("api/v1/capital/", include("capital.urls")),
    path("api/v1/", include("teams.urls")),
    path("api/v1/tech/", include("tech_projects.urls")),
    path("api/v1/app-settings/", include("app_settings.urls")),
    path("api/v1/notifications/", include("notifications.urls")),
    path("api/v1/hr/reports/dashboard/", dashboard_metrics, name="v1_hr_dashboard_metrics"),
    path("api/v1/hr/reports/employees/", employee_statistics, name="v1_hr_employee_statistics"),
    path("api/v1/hr/reports/leaves/", leave_statistics, name="v1_hr_leave_statistics"),
    path("api/v1/documentation/", include("documentation.urls")),
    path("api/v1/", include("birthdays.urls")),
    path("api/v1/insights/", include("analytics.urls")),
    path("api/v1/bulk/", include("bulk_operations.urls")),
    path("api/v1/agent-data/", include("agent_data.urls")),

    # ═══════════════════════════════════════════════════════════════════════
    # API Documentation (Swagger / OpenAPI)
    # ═══════════════════════════════════════════════════════════════════════
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
    path("api/docs/", SpectacularSwaggerView.as_view(url_name="schema"), name="swagger-ui"),
    path("api/redoc/", SpectacularRedocView.as_view(url_name="schema"), name="redoc"),
]

# Add media URLs with CORS support
if settings.DEBUG:
    urlpatterns = static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT) + urlpatterns
else:
    # In production, serve media files with CORS headers
    urlpatterns += [
        path(f'{settings.MEDIA_URL.lstrip("/")}/<path:path>', serve_media_with_cors, name='media'),
    ]
