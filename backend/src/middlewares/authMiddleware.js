const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Role = require('../models/Role'); // Needed if we populate deeply later

// Protect routes
const protect = async (req, res, next) => {
    let token;

    if (
        req.headers.authorization &&
        req.headers.authorization.startsWith('Bearer')
    ) {
        token = req.headers.authorization.split(' ')[1];
    } else if (req.cookies.token) {
        token = req.cookies.token;
    }

    if (token) {
        try {

            const decoded = jwt.verify(token, process.env.JWT_SECRET);

            req.user = await User.findById(decoded.id).select('-password').populate('roles');

            if (!req.user) {
                return res.status(401).json({ message: 'Not authorized, user not found' });
            }

            if (req.user.isSuspended) {
                return res.status(403).json({ message: 'Account is deactivated. Please contact Administrator.' });
            }

            next();
        } catch (error) {
            console.error(error);
            res.status(401).json({ message: 'Not authorized, token failed' });
        }
    }

    if (!token) {
        res.status(401).json({ message: 'Not authorized, no token' });
    }
};

// Populate user if token exists, but don't fail if not
const optionalProtect = async (req, res, next) => {
    let token;
    if (
        req.headers.authorization &&
        req.headers.authorization.startsWith('Bearer')
    ) {
        token = req.headers.authorization.split(' ')[1];
    } else if (req.cookies.token) {
        token = req.cookies.token;
    }

    if (token) {
        try {
            const decoded = jwt.verify(token, process.env.JWT_SECRET);
            req.user = await User.findById(decoded.id).select('-password');
        } catch (error) {
            // Silently fail for optional protect
        }
    }
    next();
};

// Check for dynamic permissions
// Usage: checkPermission('User Management', 'create')
const checkPermission = (moduleName, action) => {
    return async (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({ message: 'Not authorized' });
        }

        // Super Admin bypass
        if (req.user.isSuperAdmin) {
            return next();
        }

        // Check user roles
        const userRoles = req.user.roles;
        if (!userRoles || userRoles.length === 0) {
            return res.status(403).json({ message: 'Access denied: No roles assigned' });
        }

        // We need to fetch the full role objects with permissions if not already populated deep enough
        // Ideally, we populate 'roles' in the protect middleware. 
        // Assuming req.user.roles contains the full Role documents with 'permissions' array.

        // However, Role schema has permissions: [{ module: String, actions: [String] }]
        // We need to iterate and find a match.

        let hasPermission = false;

        for (const role of userRoles) {
            // Need to populate specific role permissions if they are references? 
            // In our schema Role.permissions is an embedded array, so it is available if Role is populated.

            const modulePerm = role.permissions.find(p => p.module === moduleName);
            if (modulePerm && modulePerm.actions.includes(action)) {
                hasPermission = true;
                break;
            }
        }

        if (hasPermission) {
            next();
        } else {
            res.status(403).json({ message: `Access denied: Missing permission ${action} on ${moduleName}` });
        }
    };
};

// High-level admin check (SuperAdmin or any Staff with roles)
const adminOnly = async (req, res, next) => {
    if (req.user && (req.user.isSuperAdmin || (req.user.roles && req.user.roles.length > 0))) {
        next();
    } else {
        res.status(403).json({ message: 'Access denied: Admin only' });
    }
};

// Portal-specific role check (SuperAdmin bypasses, otherwise user must have a matching role name)
const requirePortalRole = (allowedKeywords = []) => {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({ message: 'Not authorized' });
        }
        if (req.user.isSuperAdmin) {
            return next();
        }
        const userRoles = Array.isArray(req.user.roles) ? req.user.roles : [];
        const hasMatch = userRoles.some(r => {
            const name = String(r?.name || '').toLowerCase();
            return allowedKeywords.some(kw => name.includes(kw.toLowerCase()));
        });
        if (hasMatch) {
            return next();
        }
        return res.status(403).json({ message: 'Access denied: You do not have permission to access this portal' });
    };
};

// Allow if user is SuperAdmin, has a matching portal role keyword, OR has the module permission
const requirePortalRoleOrPermission = (allowedKeywords = [], moduleName, action) => {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({ message: 'Not authorized' });
        }
        if (req.user.isSuperAdmin) {
            return next();
        }
        const userRoles = Array.isArray(req.user.roles) ? req.user.roles : [];
        const hasPortalMatch = userRoles.some(r => {
            const name = String(r?.name || '').toLowerCase();
            return allowedKeywords.some(kw => name.includes(kw.toLowerCase()));
        });
        if (hasPortalMatch) {
            return next();
        }
        const hasModulePerm = userRoles.some(r =>
            Array.isArray(r?.permissions) &&
            r.permissions.some(p => p.module === moduleName && Array.isArray(p.actions) && p.actions.includes(action))
        );
        if (hasModulePerm) {
            return next();
        }
        return res.status(403).json({ message: `Access denied: Missing ${action} on ${moduleName} or portal role` });
    };
};

module.exports = { protect, optionalProtect, checkPermission, adminOnly, requirePortalRole, requirePortalRoleOrPermission };
