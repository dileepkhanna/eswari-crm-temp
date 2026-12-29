from rest_framework import serializers
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from .models import Company
from teams.models import Team
from utils.validators import CompanyValidationMixin, ManagerValidationMixin

User = get_user_model()

class UserSerializer(serializers.ModelSerializer):
    manager_name = serializers.SerializerMethodField()
    employees_count = serializers.SerializerMethodField()
    employees_names = serializers.SerializerMethodField()
    company_info = serializers.SerializerMethodField()
    approved_by_name = serializers.SerializerMethodField()
    team_info = serializers.SerializerMethodField()
    
    class Meta:
        model = User
        fields = ['id', 'username', 'email', 'first_name', 'last_name', 'phone', 'role', 'manager', 'manager_name', 'employees_count', 'employees_names', 'company', 'company_info', 'team', 'team_info', 'joining_date', 'designation', 'pending_approval', 'approved_by', 'approved_by_name', 'approved_at', 'is_active', 'created_at',
                  'permanent_address', 'present_address', 'bank_name', 'bank_account_number', 'bank_ifsc', 'blood_group', 'aadhar_number',
                  'emergency_contact1_name', 'emergency_contact1_phone', 'emergency_contact1_relation',
                  'emergency_contact2_name', 'emergency_contact2_phone', 'emergency_contact2_relation']
        read_only_fields = ['id', 'created_at', 'manager_name', 'employees_count', 'employees_names', 'company_info', 'team_info', 'approved_by_name', 'approved_by', 'approved_at', 'is_active']
    
    def get_manager_name(self, obj):
        """Get the manager's full name"""
        if obj.manager:
            return f"{obj.manager.first_name} {obj.manager.last_name}".strip() or obj.manager.username
        return None
    
    def get_employees_count(self, obj):
        """Get count of employees under this manager"""
        if obj.role == 'manager':
            return obj.employees.count()
        return 0
    
    def get_employees_names(self, obj):
        """Get list of employee names under this manager"""
        if obj.role == 'manager':
            employees = obj.employees.all()
            return [f"{emp.first_name} {emp.last_name}".strip() or emp.username for emp in employees]
        return []
    
    def get_approved_by_name(self, obj):
        """Get the approver's full name"""
        if obj.approved_by:
            return f"{obj.approved_by.first_name} {obj.approved_by.last_name}".strip() or obj.approved_by.username
        return None
    
    def get_team_info(self, obj):
        """Get team information"""
        if obj.team:
            data = {
                'id': obj.team.id,
                'name': obj.team.name,
                'team_type': obj.team.team_type,
                'team_type_display': obj.team.get_team_type_display()
            }
            # Include marketing_category for marketing teams
            if obj.team.team_type == 'marketing' and hasattr(obj.team, 'marketing_category'):
                data['marketing_category'] = obj.team.marketing_category
                data['marketing_category_display'] = obj.team.get_marketing_category_display() if obj.team.marketing_category else None
            return data
        return None
    
    def get_company_info(self, obj):
        """Get company information with logo URL"""
        if obj.company:
            request = self.context.get('request')
            logo_url = None
            if obj.company.logo:
                if request:
                    logo_url = request.build_absolute_uri(obj.company.logo.url)
                else:
                    logo_url = obj.company.logo.url
            
            return {
                'id': obj.company.id,
                'name': obj.company.name,
                'code': obj.company.code,
                'logo_url': logo_url
            }
        return None
    
    def validate(self, attrs):
        """Validate manager assignment is from same company"""
        manager = attrs.get('manager')
        company = attrs.get('company') or (self.instance.company if self.instance else None)
        
        # Validate manager is from same company
        if manager and company:
            if manager.company_id != company.id:
                raise serializers.ValidationError({
                    'manager': 'Manager must be from the same company'
                })
        
        return attrs

class UserRegistrationSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, validators=[validate_password])
    password_confirm = serializers.CharField(write_only=True)
    email = serializers.EmailField(required=False, allow_blank=True)
    manager = serializers.PrimaryKeyRelatedField(
        queryset=User.objects.filter(role='manager'), 
        required=False, 
        allow_null=True,
        help_text="Assign a manager (only for employees)"
    )
    company = serializers.PrimaryKeyRelatedField(
        queryset=Company.objects.filter(is_active=True),
        required=False,
        allow_null=True,
        help_text="Company assignment (optional for admin and HR roles)"
    )
    team = serializers.PrimaryKeyRelatedField(
        queryset=Team.objects.filter(is_active=True),
        required=False,
        allow_null=True,
        help_text="Team assignment (optional)"
    )

    class Meta:
        model = User
        fields = ['email', 'password', 'password_confirm', 'first_name', 'last_name', 'phone', 'role', 'manager', 'company', 'team', 'joining_date', 'designation', 'pending_approval', 'is_active',
                  'present_address', 'permanent_address', 'bank_name', 'bank_account_number', 'bank_ifsc', 'blood_group', 'aadhar_number',
                  'emergency_contact1_name', 'emergency_contact1_phone', 'emergency_contact1_relation',
                  'emergency_contact2_name', 'emergency_contact2_phone', 'emergency_contact2_relation']

    def validate(self, attrs):
        if attrs['password'] != attrs['password_confirm']:
            raise serializers.ValidationError("Passwords don't match")
        
        # Validate manager assignment
        role = attrs.get('role')
        manager = attrs.get('manager')
        company = attrs.get('company')
        
        # Company is required for manager and employee roles
        if role in ['manager', 'employee'] and not company:
            raise serializers.ValidationError({
                'company': 'Company assignment is required for manager and employee roles'
            })
        
        # Admin and HR roles can work without company assignment (global access)
        if role in ['admin', 'hr'] and company:
            # Optional: Allow admin/HR to be assigned to a company if desired
            pass
        
        if role == 'employee' and not manager:
            # Manager is required for employees
            raise serializers.ValidationError("Manager must be assigned for employees")
        elif role in ['admin', 'manager', 'agent'] and manager:
            # Admins, managers and agents shouldn't have managers
            raise serializers.ValidationError("Admins, managers and agents cannot have managers assigned")
        
        # Validate manager is from same company (only if both have companies)
        if manager and company and manager.company:
            if manager.company_id != company.id:
                raise serializers.ValidationError({
                    'manager': 'Manager must be from the same company'
                })
        
        # Validate company exists and is active (if provided)
        if company and not company.is_active:
            raise serializers.ValidationError({
                'company': 'Company is not active'
            })
        
        # Handle empty email
        email = attrs.get('email', '').strip()
        if not email:
            attrs['email'] = None
        
        return attrs

    def create(self, validated_data):
        validated_data.pop('password_confirm')
        
        # Debug logging
        print(f"DEBUG: Creating user with validated_data: pending_approval={validated_data.get('pending_approval')}, is_active={validated_data.get('is_active')}")
        
        # If user is pending approval, mark as inactive
        if validated_data.get('pending_approval', False):
            validated_data['is_active'] = False
            print(f"DEBUG: User is pending approval, setting is_active=False")
        
        # Don't pop username - let the model auto-generate it
        user = User.objects.create_user(**validated_data)
        
        print(f"DEBUG: User created - username={user.username}, pending_approval={user.pending_approval}, is_active={user.is_active}")
        
        return user


class CompanySerializer(serializers.ModelSerializer):
    """
    Serializer for Company model with all fields including logo URL.
    """
    logo_url = serializers.SerializerMethodField()
    
    class Meta:
        model = Company
        fields = ['id', 'name', 'code', 'logo', 'logo_url', 'is_active', 'created_at', 'updated_at']
        read_only_fields = ['created_at', 'updated_at']
    
    def get_logo_url(self, obj):
        """Get the full URL for the company logo"""
        if obj.logo:
            request = self.context.get('request')
            if request:
                return request.build_absolute_uri(obj.logo.url)
            return obj.logo.url
        return None
    
    def validate_code(self, value):
        """Ensure company code is uppercase and alphanumeric"""
        if not value:
            raise serializers.ValidationError("Company code is required")
        
        # Convert to uppercase and replace spaces with underscores
        cleaned_code = value.upper().replace(' ', '_')
        
        # Validate alphanumeric (allow underscores)
        if not all(c.isalnum() or c == '_' for c in cleaned_code):
            raise serializers.ValidationError(
                "Company code must contain only letters, numbers, and underscores"
            )
        
        return cleaned_code


class CompanyListSerializer(serializers.ModelSerializer):
    """
    Lightweight serializer for company lists (id, name, code, logo, is_active).
    """
    logo_url = serializers.SerializerMethodField()
    
    class Meta:
        model = Company
        fields = ['id', 'name', 'code', 'logo_url', 'is_active', 'created_at']
    
    def get_logo_url(self, obj):
        """Get the full URL for the company logo"""
        if obj.logo:
            request = self.context.get('request')
            if request:
                return request.build_absolute_uri(obj.logo.url)
            return obj.logo.url
        return None
