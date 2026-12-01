import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import LoadingSpinner from '../common/LoadingSpinner';

const RoleRoute = ({ children, allowedRoles = [] }) => {
    const { user, loading } = useAuth();
    const location = useLocation();

    if (loading) return <LoadingSpinner />;

    if (!user) {
        return <Navigate to="/login" state={{ from: location }} replace />;
    }

    if (user.isSuspended) {
        return <Navigate to="/" replace />;
    }

    if (user.isSuperAdmin) {
        return children;
    }

    const userRoles = Array.isArray(user.roles) ? user.roles : [];
    const hasAccess = userRoles.some(r => {
        const name = String(r?.name || '').toLowerCase();
        return allowedRoles.some(kw => name.includes(kw.toLowerCase()));
    });

    if (!hasAccess) {
        return <Navigate to="/" replace />;
    }

    return children;
};

export default RoleRoute;
