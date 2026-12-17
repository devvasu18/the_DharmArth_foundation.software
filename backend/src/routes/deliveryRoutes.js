const express = require('express');
const router = express.Router();
const { 
    createRoute, 
    getRoutes, 
    updateRoute,
    deleteRoute,
    createBus, 
    getBusesByRoute, 
    assignDelivery,
    bulkAssignDelivery,
    getUnassignedOrders,
    getDeliveryBoys,
    getAssignedOrders, 
    updateAssignmentStatus,
    bulkUpdateAssignmentStatus,
    suggestRoutes,
    updateBus,
    deleteBus,
    updateBusSchedule,
    markOrderReachedDestination,
    verifyDirectBusHandoverOtp,
    checkDelhiveryServiceability,
    createDelhiveryShipment,
    syncDelhiveryTracking,
    getDelhiveryPackingSlip
} = require('../controllers/deliveryController');
const { protect, checkPermission, requirePortalRoleOrPermission } = require('../middlewares/authMiddleware');
const requirePackerOrDeliveryEdit = requirePortalRoleOrPermission(['packer', 'packing'], 'Delivery Management', 'edit');
const requirePackerOrDeliveryView = requirePortalRoleOrPermission(['packer', 'packing'], 'Delivery Management', 'view');

const { body, validationResult } = require('express-validator');

const validate = (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
    }
    next();
};

// Route management (Admin)
router.post('/routes', 
    protect, 
    checkPermission('Delivery Management', 'create'), 
    [
        body('routeName').notEmpty().trim(),
        body('stops').isArray({ min: 1 })
    ], 
    validate, 
    createRoute
);
router.get('/routes', protect, getRoutes);
router.put('/routes/:id', protect, checkPermission('Delivery Management', 'edit'), updateRoute);
router.delete('/routes/:id', protect, checkPermission('Delivery Management', 'delete'), deleteRoute);
router.post('/buses', 
    protect, 
    checkPermission('Delivery Management', 'create'), 
    [
        body('busNumber').notEmpty(),
        body('routeId').isMongoId()
    ], 
    validate, 
    createBus
);
router.get('/routes/:routeId/buses', protect, getBusesByRoute);
router.put('/buses/:id', protect, checkPermission('Delivery Management', 'edit'), updateBus);
router.delete('/buses/:id', protect, checkPermission('Delivery Management', 'delete'), deleteBus);

// Assignment
router.get('/delivery-boys', protect, requirePackerOrDeliveryView, getDeliveryBoys);
router.get('/unassigned-orders', protect, requirePackerOrDeliveryView, getUnassignedOrders);
router.post('/assign', 
    protect, 
    requirePackerOrDeliveryEdit, 
    [
        body('orderId').isMongoId(),
        body('deliveryBoyId').isMongoId()
    ], 
    validate, 
    assignDelivery
);
router.post('/bulk-assign', 
    protect, 
    requirePackerOrDeliveryEdit, 
    [
        body('orderIds').isArray({ min: 1 }),
        body('deliveryBoyId').isMongoId()
    ], 
    validate, 
    bulkAssignDelivery
);
router.get('/suggest-routes', protect, suggestRoutes);

// Delivery Boy Dashboard
router.get('/my-assignments', protect, getAssignedOrders);
router.patch('/assignments/bulk-status', protect, bulkUpdateAssignmentStatus);
router.patch('/assignments/:id/status', protect, updateAssignmentStatus);

// Bus Schedule Delay / Reached Destination / Direct Bus OTP Handover
router.patch('/orders/:id/schedule', protect, checkPermission('Delivery Management', 'edit'), updateBusSchedule);
router.post('/orders/:id/reached-destination', protect, checkPermission('Delivery Management', 'edit'), markOrderReachedDestination);
router.post('/orders/:id/direct-handover-otp', protect, checkPermission('Delivery Management', 'edit'), verifyDirectBusHandoverOtp);

// Delhivery Door-to-Door Courier Routes
router.get('/delhivery/serviceability', checkDelhiveryServiceability);
router.post('/orders/:id/delhivery/create', protect, requirePackerOrDeliveryEdit, createDelhiveryShipment);
router.get('/orders/:id/delhivery/track', protect, syncDelhiveryTracking);
router.get('/orders/:id/delhivery/label', protect, requirePackerOrDeliveryView, getDelhiveryPackingSlip);

module.exports = router;
