import os
from typing import Optional, Any, Dict
from fastapi import Request

class AuditService:
    @staticmethod
    def get_client_ip(request: Optional[Request]) -> str:
        if not request:
            return "127.0.0.1"
        # Check standard proxy headers
        x_forwarded_for = request.headers.get("x-forwarded-for")
        if x_forwarded_for:
            return x_forwarded_for.split(",")[0].strip()
        x_real_ip = request.headers.get("x-real-ip")
        if x_real_ip:
            return x_real_ip.strip()
        if request.client and request.client.host:
            return request.client.host
        return "127.0.0.1"

    @staticmethod
    def extract_actor(request: Optional[Request], user_override: Optional[Dict[str, Any]] = None) -> Dict[str, str]:
        if user_override:
            uid = str(user_override.get("sub") or user_override.get("email") or user_override.get("cedula") or "system")
            role = str(user_override.get("role") or "admin")
            return {"user_id": uid, "user_role": role}

        if request:
            # Check request.state
            if hasattr(request, "state") and getattr(request.state, "user", None):
                u = request.state.user
                uid = str(u.get("sub") or u.get("email") or u.get("cedula") or "system")
                role = str(u.get("role") or "admin")
                return {"user_id": uid, "user_role": role}

            # Check header override (e.g. tests or proxy)
            hdr_role = request.headers.get("x-user-role")
            if hdr_role:
                return {"user_id": "test_user", "user_role": hdr_role}

        return {"user_id": "system", "user_role": "admin"}

    @classmethod
    def record(
        cls,
        sm: Any,
        request: Optional[Request],
        action: str,
        resource_type: str,
        resource_id: str = "",
        details: str = "",
        before_state: Any = None,
        after_state: Any = None,
        user_override: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        """
        Extracts actor and IP context and registers an immutable audit event in the system.
        """
        ip = cls.get_client_ip(request)
        actor = cls.extract_actor(request, user_override=user_override)
        return sm.record_audit_event(
            action=action,
            resource_type=resource_type,
            resource_id=resource_id,
            user_id=actor["user_id"],
            user_role=actor["user_role"],
            ip_address=ip,
            details=details,
            before_state=before_state,
            after_state=after_state
        )
