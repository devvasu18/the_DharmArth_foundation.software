const express = require('express');
const router = express.Router();
const Order = require('../models/Order');
const { protect, requirePortalRole } = require('../middlewares/authMiddleware');
const requirePartner = requirePortalRole(['partner', 'village partner', 'partner shop']);

const buildPartnerScopeQuery = (user) => {
    if (user.isSuperAdmin) return {};
    const orClauses = [{ 'partnerShop.partnerId': user._id }];
    if (user.assignedShopName && user.assignedShopName.trim()) {
        orClauses.push({ 'partnerShop.shopName': new RegExp(`^${user.assignedShopName.trim()}$`, 'i') });
    }
    if (user.assignedVillage && user.assignedVillage.trim()) {
        orClauses.push({ 'shippingAddress.villageName': new RegExp(`^${user.assignedVillage.trim()}$`, 'i') });
        orClauses.push({ 'partnerShop.shopName': new RegExp(`^${user.assignedVillage.trim()}$`, 'i') });
    }
    return { $or: orClauses };
};

const isOrderAssignedToPartner = (order, user) => {
    if (user.isSuperAdmin) return true;
    if (order.partnerShop?.partnerId) {
        return String(order.partnerShop.partnerId) === String(user._id);
    }
    const assignedVillage = String(user.assignedVillage || '').trim().toLowerCase();
    const assignedShop = String(user.assignedShopName || '').trim().toLowerCase();
    const orderVillage = String(order.shippingAddress?.villageName || '').trim().toLowerCase();
    const orderShop = String(order.partnerShop?.shopName || '').trim().toLowerCase();
    if (assignedVillage || assignedShop) {
        return Boolean(
            (assignedVillage && (orderVillage === assignedVillage || orderShop === assignedVillage)) ||
            (assignedShop && orderShop === assignedShop)
        );
    }
    const userName = String(user.name || '').trim().toLowerCase();
    if (orderShop && userName) {
        return orderShop === userName;
    }
    return !orderShop;
};

/**
 * @desc    Get all orders assigned to the logged-in village partner shop
 * @route   GET /api/partner-shop/orders
 * @access  Private (Partner Shop / SuperAdmin)
 */
router.get('/orders', protect, requirePartner, async (req, res) => {
    try {
        const query = buildPartnerScopeQuery(req.user);

        const orders = await Order.find(query)
            .populate('user', 'name mobile')
            .populate('dispatchDetails.busId')
            .sort({ updatedAt: -1 });

        res.json(orders);
    } catch (error) {
        console.error('Error fetching partner shop orders:', error);
        res.status(500).json({ message: 'Failed to fetch partner shop orders' });
    }
});

/**
 * @desc    Village Partner marks parcel received from bus conductor
 * @route   POST /api/partner-shop/orders/:id/receive-bus
 * @access  Private (Partner Shop)
 */
router.post('/orders/:id/receive-bus', protect, requirePartner, async (req, res) => {
    try {
        const order = await Order.findById(req.params.id);
        if (!order) return res.status(404).json({ message: 'Order not found' });
        if (!isOrderAssignedToPartner(order, req.user)) {
            return res.status(403).json({ message: 'Access denied: Order is not assigned to your shop' });
        }

        order.status = 'Arrived at Partner Shop';
        if (!order.partnerShop) order.partnerShop = {};
        order.partnerShop.receivedFromBusAt = new Date();
        order.partnerShop.partnerId = req.user._id;
        
        // Generate a 4-digit pickup OTP if not set
        if (!order.partnerShop.pickupOtp) {
            order.partnerShop.pickupOtp = Math.floor(1000 + Math.random() * 9000).toString();
        }

        order.statusHistory.push({
            status: 'Arrived at Partner Shop',
            note: `Parcel received from bus conductor by partner ${req.user.name}`
        });

        await order.save();

        // Trigger SMS/WhatsApp alert with pickup OTP to patient
        try {
            const populatedOrder = await Order.findById(order._id).populate('user');
            const notificationService = require('../services/notificationService');
            await notificationService.notifyOrderArrivedAtPartnerShop(
                populatedOrder, 
                populatedOrder.user, 
                req.user, 
                req.app.get('io')
            );
        } catch (notifErr) {
            console.error("Failed to notify patient of bus parcel arrival:", notifErr);
        }

        res.json({ message: 'Parcel marked as received in shop', order });
    } catch (error) {
        console.error('Error receiving bus parcel:', error);
        res.status(500).json({ message: 'Failed to record bus receipt' });
    }
});

/**
 * @desc    Verify OTP and handover parcel to patient (collect COD if applicable)
 * @route   POST /api/partner-shop/orders/:id/handover-otp
 * @access  Private (Partner Shop)
 */
router.post('/orders/:id/handover-otp', protect, requirePartner, async (req, res) => {
    try {
        const { otp, cashCollected } = req.body;
        const order = await Order.findById(req.params.id);
        if (!order) return res.status(404).json({ message: 'Order not found' });
        if (!isOrderAssignedToPartner(order, req.user)) {
            return res.status(403).json({ message: 'Access denied: Order is not assigned to your shop' });
        }

        // If OTP provided, verify it (or allow override if admin/partner confirms identity)
        if (order.partnerShop?.pickupOtp && otp) {
            if (order.partnerShop.pickupOtp !== otp.trim()) {
                return res.status(400).json({ message: 'Invalid OTP. Please verify with patient.' });
            }
        }

        const balanceDue = Number(order.advancePaymentDetails?.balanceDue) || 0;
        const expectedCodAmount = balanceDue > 0
            ? balanceDue
            : (order.paymentDetails?.method === 'PARTNER_COD' ? (Number(order.totalAmount) || 0) : 0);

        order.status = 'Delivered';
        if (order.partnerShop) {
            order.partnerShop.codCollected = Boolean(cashCollected);
            if (cashCollected) {
                order.partnerShop.codAmount = expectedCodAmount;
            }
        }

        if (cashCollected && expectedCodAmount > 0) {
            if (order.advancePaymentDetails) {
                order.advancePaymentDetails.advanceAmountPaid = Number(((order.advancePaymentDetails.advanceAmountPaid || 0) + expectedCodAmount).toFixed(2));
                order.advancePaymentDetails.balanceDue = 0;
            }
            if (order.paymentDetails) {
                order.paymentDetails.status = 'Completed';
            }
        } else if (order.paymentDetails?.method === 'PARTNER_COD') {
            order.paymentDetails.status = 'Completed';
        }

        order.statusHistory.push({
            status: 'Delivered',
            note: `Handed over to patient by village partner ${req.user.name}. COD collected: ${cashCollected ? 'YES' : 'NO'}`
        });

        await order.save();
        res.json({ message: 'Medicine handed over to patient successfully!', order });
    } catch (error) {
        console.error('Error completing partner handover:', error);
        res.status(500).json({ message: 'Failed to complete handover' });
    }
});

module.exports = router;
