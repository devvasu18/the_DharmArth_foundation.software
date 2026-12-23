const express = require('express');
const router = express.Router();
const Order = require('../models/Order');
const { protect, requirePortalRole, checkPermission } = require('../middlewares/authMiddleware');
const { findPartnerForVillage, generateFourDigitOtp } = require('../utils/busDeliveryHelper');
const requirePartner = requirePortalRole(['partner', 'village partner', 'partner shop']);

/**
 * @desc    Public lookup: check if a village has an assigned active Village Partner
 * @route   GET /api/partner-shop/lookup?village=...
 * @access  Public
 */
router.get('/lookup', async (req, res) => {
    try {
        const village = String(req.query.village || '').trim();
        const city = String(req.query.city || '').trim();
        if (!village && !city) {
            return res.json({ hasPartner: false, partner: null });
        }
        let partner = village ? await findPartnerForVillage(village) : null;
        if (!partner && city && city.toLowerCase() !== village.toLowerCase()) {
            partner = await findPartnerForVillage(city);
        }
        if (!partner) {
            return res.json({ hasPartner: false, partner: null });
        }
        res.json({
            hasPartner: true,
            partner: {
                _id: partner._id,
                name: partner.name,
                shopName: partner.assignedShopName || partner.name,
                village: partner.assignedVillage || village,
                mobile: partner.mobile,
                address: partner.address || ''
            }
        });
    } catch (error) {
        console.error('Error looking up village partner:', error);
        res.status(500).json({ message: 'Failed to check village partner' });
    }
});

const buildPartnerScopeQuery = (user) => {
    const baseFilter = {
        deliveryMode: { $ne: 'Home Delivery' },
        busPickupType: { $ne: 'Home Delivery' }
    };
    if (user.isSuperAdmin) return baseFilter;
    const orClauses = [{ 'partnerShop.partnerId': user._id }];
    if (user.assignedShopName && user.assignedShopName.trim()) {
        orClauses.push({ 'partnerShop.shopName': new RegExp(`^${user.assignedShopName.trim()}$`, 'i') });
    }
    if (user.assignedVillage && user.assignedVillage.trim()) {
        orClauses.push({ 'shippingAddress.villageName': new RegExp(`^${user.assignedVillage.trim()}$`, 'i') });
        orClauses.push({ 'partnerShop.shopName': new RegExp(`^${user.assignedVillage.trim()}$`, 'i') });
    }
    return { ...baseFilter, $or: orClauses };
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
        order.partnerShop.partnerMobile = req.user.mobile || order.partnerShop.partnerMobile;
        if (!order.partnerShop.shopName) {
            order.partnerShop.shopName = req.user.assignedShopName || req.user.name || order.shippingAddress?.villageName || '';
        }
        
        // Generate a 4-digit pickup OTP if not set
        if (!order.partnerShop.pickupOtp) {
            order.partnerShop.pickupOtp = generateFourDigitOtp();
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
 * @desc    Resend 4-digit pickup OTP to customer via WhatsApp/In-App/Push
 * @route   POST /api/partner-shop/orders/:id/resend-otp
 * @access  Private (Partner Shop)
 */
router.post('/orders/:id/resend-otp', protect, requirePartner, async (req, res) => {
    try {
        const order = await Order.findById(req.params.id).populate('user', 'name mobile');
        if (!order) return res.status(404).json({ message: 'Order not found' });
        if (!isOrderAssignedToPartner(order, req.user)) {
            return res.status(403).json({ message: 'Access denied: Order is not assigned to your shop' });
        }
        if (order.status !== 'Arrived at Partner Shop') {
            return res.status(400).json({ message: 'Pickup OTP can only be resent once parcel is in shop' });
        }

        if (!order.partnerShop) order.partnerShop = {};
        if (!order.partnerShop.pickupOtp) {
            order.partnerShop.pickupOtp = generateFourDigitOtp();
            await order.save();
        }

        const notificationService = require('../services/notificationService');
        await notificationService.notifyOrderArrivedAtPartnerShop(
            order,
            order.user,
            req.user,
            req.app.get('io'),
            { forceResend: true }
        );

        res.json({ message: 'Pickup OTP resent to customer!' });
    } catch (error) {
        console.error('Error resending pickup OTP:', error);
        res.status(500).json({ message: 'Failed to resend pickup OTP' });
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

        // Strictly verify 4-digit OTP when pickupOtp is set
        if (order.partnerShop?.pickupOtp) {
            if (!otp || !String(otp).trim()) {
                return res.status(400).json({ message: 'OTP is required. Please verify with patient.' });
            }
            if (String(order.partnerShop.pickupOtp).trim() !== String(otp).trim()) {
                return res.status(400).json({ message: 'Invalid OTP. Please verify with patient.' });
            }
        }

        const balanceDue = Number(order.advancePaymentDetails?.balanceDue) || 0;
        const expectedCodAmount = Number(order.partnerShop?.amountToCollectFromCustomer)
            || (balanceDue > 0 ? balanceDue : (['COD', 'PARTNER_COD'].includes(order.paymentDetails?.method) ? (Number(order.totalAmount) || 0) : 0));

        order.status = 'Delivered';
        if (!order.partnerShop) order.partnerShop = {};
        order.partnerShop.handedOverAt = new Date();
        order.partnerShop.codCollected = Boolean(cashCollected && expectedCodAmount > 0);
        if (cashCollected && expectedCodAmount > 0) {
            order.partnerShop.codAmount = expectedCodAmount;
            order.partnerShop.amountToCollectFromCustomer = 0;
            order.partnerShop.amountAdminToCollectFromPartner = expectedCodAmount;
            order.partnerShop.adminSettlementStatus = 'Pending';
        } else {
            order.partnerShop.amountToCollectFromCustomer = 0;
            order.partnerShop.amountAdminToCollectFromPartner = 0;
            order.partnerShop.adminSettlementStatus = 'Not Applicable';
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
            note: `Handed over to patient by village partner ${req.user.name} (OTP verified). COD collected: ${cashCollected && expectedCodAmount > 0 ? `₹${expectedCodAmount}` : 'NO'}`
        });

        await order.save();

        try {
            const ordQuery = Order.findById(order._id);
            const populatedOrder = ordQuery && typeof ordQuery.populate === 'function'
                ? await ordQuery.populate('user', 'name mobile')
                : order;
            const notificationService = require('../services/notificationService');
            if (typeof notificationService.notifyOrderDelivered === 'function') {
                await notificationService.notifyOrderDelivered(populatedOrder, populatedOrder?.user, req.app.get('io'));
            }
        } catch (notifErr) {
            console.error('Failed to send delivery confirmation:', notifErr?.message || notifErr);
        }

        res.json({ message: 'Medicine handed over to patient successfully!', order });
    } catch (error) {
        console.error('Error completing partner handover:', error);
        res.status(500).json({ message: 'Failed to complete handover' });
    }
});

/**
 * @desc    Admin marks COD cash collected from Village Partner as settled
 * @route   POST /api/partner-shop/orders/:id/settle-admin
 * @access  Private (Admin / Order Management edit)
 */
router.post('/orders/:id/settle-admin', protect, checkPermission('Order Management', 'edit'), async (req, res) => {
    try {
        const { settlementNote } = req.body;
        const order = await Order.findById(req.params.id);
        if (!order) return res.status(404).json({ message: 'Order not found' });

        if (!order.partnerShop || !order.partnerShop.codCollected) {
            return res.status(400).json({ message: 'No COD cash collected by partner for this order' });
        }

        order.partnerShop.adminSettlementStatus = 'Settled';
        order.partnerShop.settledToAdminAt = new Date();
        order.partnerShop.settlementNote = settlementNote || `Settled with admin ${req.user.name}`;
        order.statusHistory.push({
            status: order.status,
            note: `Partner COD ₹${order.partnerShop.amountAdminToCollectFromPartner || order.partnerShop.codAmount || 0} settled with Admin (${req.user.name}).`
        });

        await order.save();
        res.json({ message: 'Partner COD settlement recorded!', order });
    } catch (error) {
        console.error('Error settling partner COD:', error);
        res.status(500).json({ message: 'Failed to settle partner COD' });
    }
});

/**
 * @desc    Get COD & Admin settlement summary for logged-in Partner (or all for SuperAdmin)
 * @route   GET /api/partner-shop/settlement-summary
 * @access  Private (Partner Shop / SuperAdmin)
 */
router.get('/settlement-summary', protect, requirePartner, async (req, res) => {
    try {
        const query = buildPartnerScopeQuery(req.user);
        const orders = await Order.find({
            ...query,
            'partnerShop.codCollected': true
        }).select('partnerShop totalAmount status updatedAt');

        let totalCollected = 0;
        let pendingToAdmin = 0;
        let settledToAdmin = 0;

        for (const o of orders) {
            const amt = Number(o.partnerShop?.amountAdminToCollectFromPartner || o.partnerShop?.codAmount || 0);
            totalCollected += amt;
            if (o.partnerShop?.adminSettlementStatus === 'Settled') {
                settledToAdmin += amt;
            } else {
                pendingToAdmin += amt;
            }
        }

        res.json({
            totalCollected: Number(totalCollected.toFixed(2)),
            pendingToAdmin: Number(pendingToAdmin.toFixed(2)),
            settledToAdmin: Number(settledToAdmin.toFixed(2)),
            ordersCount: orders.length
        });
    } catch (error) {
        console.error('Error computing settlement summary:', error);
        res.status(500).json({ message: 'Failed to compute settlement summary' });
    }
});

/**
 * @desc    Admin: Get pending COD cash balance to collect from each Village Partner
 * @route   GET /api/partner-shop/admin/pending-balances
 * @access  Private (Admin)
 */
router.get('/admin/pending-balances', protect, async (req, res) => {
    try {
        const pendingOrders = await Order.find({
            'partnerShop.codCollected': true,
            'partnerShop.adminSettlementStatus': { $ne: 'Settled' }
        }).select('partnerShop').lean();

        const byPartnerId = {};
        const byMobile = {};

        for (const ord of pendingOrders) {
            const ps = ord.partnerShop || {};
            const amt = Number(ps.amountAdminToCollectFromPartner || ps.codAmount || 0);
            if (amt <= 0) continue;

            if (ps.partnerUserId) {
                const key = String(ps.partnerUserId);
                if (!byPartnerId[key]) byPartnerId[key] = { pendingAmount: 0, orderCount: 0 };
                byPartnerId[key].pendingAmount = Number((byPartnerId[key].pendingAmount + amt).toFixed(2));
                byPartnerId[key].orderCount += 1;
            }
            if (ps.partnerMobile) {
                const mob = String(ps.partnerMobile).replace(/\D/g, '').slice(-10);
                if (mob) {
                    if (!byMobile[mob]) byMobile[mob] = { pendingAmount: 0, orderCount: 0 };
                    byMobile[mob].pendingAmount = Number((byMobile[mob].pendingAmount + amt).toFixed(2));
                    byMobile[mob].orderCount += 1;
                }
            }
        }

        res.json({ byPartnerId, byMobile });
    } catch (error) {
        console.error('Error computing partner pending balances:', error);
        res.status(500).json({ message: 'Failed to compute partner pending balances' });
    }
});

module.exports = router;
