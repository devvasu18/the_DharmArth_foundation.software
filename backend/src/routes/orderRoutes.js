const express = require('express');
const router = express.Router();
const { 
    getMyOrders, 
    getOrderById, 
    getAllOrders, 
    updateOrderStatus,
    updateOrderDeliveryMode,
    downloadInvoice,
    downloadDoctorPrescription,
    getGuestOrders,
    getAdvanceOrders,
    getRestockedAdvanceOrders,
    recalculateRestockedPrice,
    getPackingQueue,
    startOrderPacking,
    markOrderPacked,
    refundAdvanceOrder,
    pushOrderToMarg,
    selectBalancePartnerCod,
    checkAdvanceRestockNow
} = require('../controllers/orderController');
const { protect, checkPermission, requirePortalRoleOrPermission } = require('../middlewares/authMiddleware');
const requirePackerOrOrderView = requirePortalRoleOrPermission(['packer', 'packing'], 'Order Management', 'view');
const requirePackerOrOrderEdit = requirePortalRoleOrPermission(['packer', 'packing'], 'Order Management', 'edit');

router.get('/my', protect, getMyOrders);
router.get('/guest-history/:mobile', getGuestOrders);
router.get('/advance-orders', protect, getAdvanceOrders);
router.get('/advance-orders/restocked', protect, getRestockedAdvanceOrders);
router.post('/advance-orders/check-restock', protect, checkAdvanceRestockNow);
router.get('/packing-queue', protect, requirePackerOrOrderView, getPackingQueue);
router.post('/:id/start-packing', protect, requirePackerOrOrderEdit, startOrderPacking);
router.post('/:id/pack', protect, requirePackerOrOrderEdit, markOrderPacked);
router.post('/:id/refund-advance', protect, refundAdvanceOrder);
router.post('/:id/recalculate-price', protect, recalculateRestockedPrice);
router.post('/:id/push-marg', protect, checkPermission('Order Management', 'edit'), pushOrderToMarg);
router.get('/public/:id/invoice', downloadInvoice); // Publicly accessible via tracking link
router.get('/public/:id/doctor-prescription', downloadDoctorPrescription); // Publicly accessible via tracking link
router.post('/public/:id/balance-partner-cod', selectBalancePartnerCod);
router.get('/public/:id', getOrderById); // Added for shareable tracking links
router.get('/:id/invoice', protect, downloadInvoice);
router.get('/:id/doctor-prescription', protect, downloadDoctorPrescription);
router.get('/:id', protect, getOrderById);
router.get('/', protect, checkPermission('Order Management', 'view'), getAllOrders);
router.patch('/:id/status', protect, checkPermission('Order Management', 'edit'), updateOrderStatus);
router.patch('/:id/delivery-mode', protect, requirePackerOrOrderEdit, updateOrderDeliveryMode);

module.exports = router;

