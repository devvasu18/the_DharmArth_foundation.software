const express = require('express');
const router = express.Router();
const { 
    getMyOrders, 
    getOrderById, 
    getAllOrders, 
    updateOrderStatus,
    updateOrderDeliveryMode,
    downloadInvoice,
    getGuestOrders,
    getAdvanceOrders,
    getRestockedAdvanceOrders,
    recalculateRestockedPrice,
    getPackingQueue,
    markOrderPacked,
    refundAdvanceOrder,
    pushOrderToMarg,
    selectBalancePartnerCod,
    checkAdvanceRestockNow
} = require('../controllers/orderController');
const { protect, checkPermission, requirePortalRole } = require('../middlewares/authMiddleware');
const requirePacker = requirePortalRole(['packer', 'packing']);

router.get('/my', protect, getMyOrders);
router.get('/guest-history/:mobile', getGuestOrders);
router.get('/advance-orders', protect, getAdvanceOrders);
router.get('/advance-orders/restocked', protect, getRestockedAdvanceOrders);
router.post('/advance-orders/check-restock', protect, checkAdvanceRestockNow);
router.get('/packing-queue', protect, requirePacker, getPackingQueue);
router.post('/:id/pack', protect, requirePacker, markOrderPacked);
router.post('/:id/refund-advance', protect, refundAdvanceOrder);
router.post('/:id/recalculate-price', protect, recalculateRestockedPrice);
router.post('/:id/push-marg', protect, checkPermission('Order Management', 'edit'), pushOrderToMarg);
router.get('/public/:id/invoice', downloadInvoice); // Publicly accessible via tracking link
router.post('/public/:id/balance-partner-cod', selectBalancePartnerCod);
router.get('/public/:id', getOrderById); // Added for shareable tracking links
router.get('/:id/invoice', protect, downloadInvoice);
router.get('/:id', protect, getOrderById);
router.get('/', protect, checkPermission('Order Management', 'view'), getAllOrders);
router.patch('/:id/status', protect, checkPermission('Order Management', 'edit'), updateOrderStatus);
router.patch('/:id/delivery-mode', protect, checkPermission('Order Management', 'edit'), updateOrderDeliveryMode);

module.exports = router;

