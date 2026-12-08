const express = require('express');
const router = express.Router();
const Notification = require('../models/Notification');
const NotificationQueue = require('../models/NotificationQueue');
const whatsappService = require('../services/whatsappService');

const { protect } = require('../middlewares/authMiddleware');

const isAdminAccount = (user) => {
    if (user?.isSuperAdmin) return true;
    return Array.isArray(user?.roles) && user.roles.some(r => {
        const name = String(r?.name || '').toLowerCase();
        return name === 'admin' || name === 'superadmin' || name === 'pharmacist';
    });
};

// @desc Get recent notifications
// @route GET /api/notifications
router.get('/', protect, async (req, res) => {
    try {
        const query = isAdminAccount(req.user) ? { user: null } : { user: req.user._id };

        const notifications = await Notification.find(query)
            .sort({ createdAt: -1 })
            .limit(50);

        const unreadCount = await Notification.countDocuments({ ...query, isRead: false });

        res.json({ notifications, unreadCount });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

// @desc Mark all as read
// @route PUT /api/notifications/read-all
router.put('/read-all', protect, async (req, res) => {
    try {
        const query = isAdminAccount(req.user) ? { user: null } : { user: req.user._id };

        await Notification.updateMany({ ...query, isRead: false }, { isRead: true });
        res.json({ message: 'All notifications marked as read' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

// @desc Retry failed WhatsApp/Email notifications (Admin)
// @route POST /api/notifications/retry-failed
router.post('/retry-failed', protect, async (req, res) => {
    try {
        if (!isAdminAccount(req.user)) {
            return res.status(403).json({ message: 'Admin access required' });
        }
        const retriedCount = await whatsappService.retryFailedNotifications();
        const failedRemaining = await NotificationQueue.countDocuments({ status: 'failed' });
        res.json({ message: `Triggered retry for ${retriedCount} failed notifications`, retriedCount, failedRemaining });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

module.exports = router;
