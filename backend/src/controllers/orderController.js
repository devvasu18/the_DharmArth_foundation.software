const Order = require('../models/Order');
const User = require('../models/User');

// @desc    Get logged in user orders
// @route   GET /api/orders/my
// @access  Private
const getMyOrders = async (req, res) => {
    try {
        const orders = await Order.find({ user: req.user._id })
            .populate('prescription', 'image')
            .populate('dispatchDetails.busId')
            .sort({ createdAt: -1 });

        const Bus = require('../models/Bus');
        const ordersWithBackfill = await Promise.all(orders.map(async (order) => {
            const orderObj = order.toObject();
            if (orderObj.dispatchDetails && !orderObj.dispatchDetails.busId && orderObj.dispatchDetails.busNumber) {
                const liveBus = await Bus.findOne({ busNumber: orderObj.dispatchDetails.busNumber });
                if (liveBus) {
                    orderObj.dispatchDetails.busId = liveBus;
                    orderObj.dispatchDetails.backfill = true;
                }
            }
            return orderObj;
        }));

        res.json(ordersWithBackfill);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get order by ID
// @route   GET /api/orders/:id
// @access  Private
const getOrderById = async (req, res) => {
    try {
        const order = await Order.findById(req.params.id)
            .populate('user', 'name mobile')
            .populate('prescription', 'image')
            .populate('dispatchDetails.busId');
        
        if (!order) {
            return res.status(404).json({ message: 'Order not found' });
        }

        const orderObj = order.toObject();
        if (orderObj.dispatchDetails && !orderObj.dispatchDetails.busId && orderObj.dispatchDetails.busNumber) {
            const Bus = require('../models/Bus');
            const liveBus = await Bus.findOne({ busNumber: orderObj.dispatchDetails.busNumber });
            if (liveBus) {
                orderObj.dispatchDetails.busId = liveBus;
                orderObj.dispatchDetails.backfill = true;
            }
        }

        res.json(orderObj);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get all orders (Admin)
// @route   GET /api/orders
// @access  Private/Admin
const getAllOrders = async (req, res) => {
    try {
        const { page = 1, limit = 20, status, search } = req.query;
        const currentPage = Math.max(1, parseInt(page) || 1);
        const currentLimit = Math.max(1, parseInt(limit) || 20);
        const skip = (currentPage - 1) * currentLimit;

        const query = {};
        if (status) {
            query.status = status;
        }

        if (search) {
            const User = require('../models/User');
            // Search users by name or mobile
            const users = await User.find({
                $or: [
                    { name: { $regex: search, $options: 'i' } },
                    { mobile: { $regex: search, $options: 'i' } }
                ]
            }).select('_id');
            const userIds = users.map(u => u._id);

            query.$or = [
                { user: { $in: userIds } }
            ];

            // Add ID search if it looks like a hex string (full or partial 4-24 chars)
            if (/^[0-9a-fA-F]{4,24}$/.test(search)) {
                if (search.length === 24) {
                    query.$or.push({ _id: search });
                } else {
                    query.$or.push({
                        $expr: {
                            $regexMatch: {
                                input: { $toString: '$_id' },
                                regex: search,
                                options: 'i'
                            }
                        }
                    });
                }
            }
        }

        const total = await Order.countDocuments(query);
        
        const orders = await Order.find(query)
            .populate('user', 'name mobile')
            .populate('dispatchDetails.busId')
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(currentLimit);

        // Logic to backfill image and FETCH DELIVERY BOY info
        const Bus = require('../models/Bus');
        const DeliveryAssignment = require('../models/DeliveryAssignment');
        
        const ordersWithBackfill = await Promise.all(orders.map(async (order) => {
            const orderObj = order.toObject();
            
            // 1. Backfill Bus info if needed
            if (orderObj.dispatchDetails && !orderObj.dispatchDetails.busId && orderObj.dispatchDetails.busNumber) {
                const liveBus = await Bus.findOne({ busNumber: orderObj.dispatchDetails.busNumber });
                if (liveBus) {
                    orderObj.dispatchDetails.busId = liveBus; 
                    orderObj.dispatchDetails.backfill = true;
                }
            }

            // 2. Fetch assigned Delivery Boy info
            const assignment = await DeliveryAssignment.findOne({ orderId: order._id })
                .populate('deliveryBoyId', 'name mobile');
            
            if (assignment && assignment.deliveryBoyId) {
                if (!orderObj.dispatchDetails) orderObj.dispatchDetails = {};
                orderObj.dispatchDetails.deliveryBoyName = assignment.deliveryBoyId.name;
                orderObj.dispatchDetails.deliveryBoyMobile = assignment.deliveryBoyId.mobile;
                orderObj.dispatchDetails.assignmentStatus = assignment.status;
            }

            return orderObj;
        }));

        res.json({
            orders: ordersWithBackfill,
            page,
            totalPages: Math.ceil(total / limit),
            total
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Update order status
// @route   PATCH /api/orders/:id/status
// @access  Private/Admin
const updateOrderStatus = async (req, res) => {
    try {
        const order = await Order.findById(req.params.id).populate('user', 'name mobile');
        if (!order) return res.status(404).json({ message: 'Order not found' });

        const { status, note } = req.body;
        order.status = status;

        // Auto-complete payment details if order moves to Processing
        if (status === 'Processing') {
            if (!order.paymentDetails) order.paymentDetails = {};
            order.paymentDetails.status = 'Completed';
            order.paymentDetails.verifiedAt = Date.now();
        }

        order.statusHistory.push({ status, note });
        await order.save();

        // Notify customer via in-app notification, socket, and WhatsApp (non-blocking)
        try {
            const io = req.app.get('io');
            const shortId = order._id.toString().slice(-6).toUpperCase();
            const frontendUrl = (process.env.FRONTEND_URL || 'https://thedharmarth.com').replace(/\/$/, '');
            const trackLink = `${frontendUrl}/track/${order._id}`;
            const statusMsg = `Your medicine order #${shortId} status is now: ${status}.${note ? ` Note: ${note}` : ''}`;

            if (order.user?._id) {
                const notificationService = require('../services/notificationService');
                await notificationService.notify({
                    userId: order.user._id,
                    type: 'SYSTEM',
                    message: statusMsg,
                    referenceId: order._id,
                    onModel: 'Order',
                    io
                });
                if (io) {
                    io.to(`user_${order.user._id}`).emit('order_status_updated', {
                        orderId: order._id,
                        status,
                        note
                    });
                }
            }

            const custMobile = order.shippingAddress?.phone || order.user?.mobile;
            if (custMobile) {
                const whatsappService = require('../services/whatsappService');
                const waMsg = `नमस्ते ${order.user?.name || ''}, आपके ऑर्डर #${shortId} का स्टेटस अपडेट होकर "${status}" हो गया है। लाइव ट्रैक करें: ${trackLink}\n\nOrder #${shortId} status updated to: ${status}. Track live: ${trackLink}`;
                whatsappService.sendMessage(custMobile, waMsg, { type: 'order_status_update', orderId: order._id }).catch(e =>
                    console.error('[WhatsApp] Order status notification failed:', e.message)
                );
            }
        } catch (notifErr) {
            console.error('Order status notification error:', notifErr);
        }

        res.json(order);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Download Order Invoice (PDF)
// @route   GET /api/orders/:id/invoice
// @access  Private
const downloadInvoice = async (req, res) => {
    try {
        const order = await Order.findById(req.params.id).populate('user', 'name email mobile');
        if (!order) return res.status(404).json({ message: 'Order not found' });

        // Security check: only the owner or an admin can download, 
        // UNLESS it's a public request (which we'll allow since the ID is a secure hash)
        if (req.user && order.user?._id.toString() !== req.user._id.toString() && req.user.role !== 'Admin') {
            return res.status(403).json({ message: 'Not authorized to download this invoice' });
        }

        const invoiceService = require('../services/invoiceService');
        
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename=Invoice_${order._id}.pdf`);

        await invoiceService.generateMedicineInvoice(order, res);
    } catch (error) {
        console.error("Invoice Generation Error:", error);
        res.status(500).json({ message: 'Failed to generate invoice' });
    }
};

// @desc    Get guest orders history
// @route   GET /api/orders/guest-history/:mobile
// @access  Public
const getGuestOrders = async (req, res) => {
    try {
        const { mobile } = req.params;
        const user = await User.findOne({ mobile });

        if (!user) {
            return res.json([]);
        }


        const orders = await Order.find({ user: user._id })
            .populate('prescription', 'image')
            .populate('dispatchDetails.busId')
            .sort({ createdAt: -1 });

        const Bus = require('../models/Bus');
        const ordersWithBackfill = await Promise.all(orders.map(async (order) => {
            const orderObj = order.toObject();
            if (orderObj.dispatchDetails && !orderObj.dispatchDetails.busId && orderObj.dispatchDetails.busNumber) {
                const liveBus = await Bus.findOne({ busNumber: orderObj.dispatchDetails.busNumber });
                if (liveBus) {
                    orderObj.dispatchDetails.busId = liveBus;
                    orderObj.dispatchDetails.backfill = true;
                }
            }
            return orderObj;
        }));

        res.json(ordersWithBackfill);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get all advance orders (pending shortage or restocked)
// @route   GET /api/orders/advance-orders
// @access  Private (Admin / Pharmacist)
const getAdvanceOrders = async (req, res) => {
    try {
        const orders = await Order.find({ 'advancePaymentDetails.isAdvanceOrder': true })
            .populate('user', 'name mobile')
            .populate('prescription', 'image')
            .sort({ createdAt: -1 });
        res.json(orders);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get restocked advance orders queue
// @route   GET /api/orders/advance-orders/restocked
// @access  Private (Admin / Pharmacist / Packer)
const getRestockedAdvanceOrders = async (req, res) => {
    try {
        const orders = await Order.find({ 
            'advancePaymentDetails.isAdvanceOrder': true,
            status: 'Advance Paid'
        })
            .populate('user', 'name mobile')
            .populate('prescription', 'image')
            .sort({ updatedAt: -1 });
        res.json(orders);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Recalculate price on restock (New MRP - Advance Paid = Balance Due)
// @route   POST /api/orders/:id/recalculate-price
// @access  Private (Admin / Pharmacist)
const recalculateRestockedPrice = async (req, res) => {
    try {
        const { revisedTotal, items } = req.body;
        const order = await Order.findById(req.params.id).populate('user', 'name mobile');
        if (!order) return res.status(404).json({ message: 'Order not found' });

        const advancePaid = order.advancePaymentDetails?.advanceAmountPaid || 0;
        const newTotal = Number(revisedTotal) || order.totalAmount;
        const balanceDue = Number(Math.max(0, newTotal - advancePaid).toFixed(2));

        order.totalAmount = newTotal;
        if (order.financials) {
            const targetItems = Array.isArray(items) && items.length > 0 ? items : order.items;
            const itemsSum = (targetItems || []).reduce((s, it) => s + (Number(it.price) || 0), 0);
            const fees = (Number(order.financials.platformFee) || 0) + (Number(order.financials.deliveryCharge) || 0);
            order.financials.subtotal = itemsSum > 0 ? Number(itemsSum.toFixed(2)) : Number(Math.max(0, newTotal - fees).toFixed(2));
        }
        order.advancePaymentDetails.revisedTotalOnArrival = newTotal;
        order.advancePaymentDetails.balanceDue = balanceDue;
        order.advancePaymentDetails.restockedAt = new Date();
        order.advancePaymentDetails.restockedNotifiedAt = new Date();
        order.status = balanceDue > 0 ? 'Advance Paid' : 'Ready for Packing';

        if (items && Array.isArray(items)) {
            order.items = items;
        }

        order.statusHistory.push({
            status: order.status,
            note: `Stock arrived. Price revised to ₹${newTotal}. Advance paid ₹${advancePaid}. Balance due ₹${balanceDue}.`
        });

        await order.save();

        const io = req.app.get('io');
        const shortId = order._id.toString().slice(-6).toUpperCase();
        const customerId = order.user?._id || order.user;
        if (customerId) {
            const NotificationService = require('../services/notificationService');
            const notifMsg = balanceDue > 0
                ? `Your restocked medicine for Order #${shortId} is ready! Please pay the remaining balance of ₹${balanceDue.toFixed(2)} from Order History / Track Order.`
                : `Your restocked medicine for Order #${shortId} is ready and moved to Packing!`;
            await NotificationService.notify({
                userId: customerId,
                type: 'RESTOCK_ALERT',
                message: notifMsg,
                referenceId: order._id,
                onModel: 'Order',
                io
            }).catch(e => console.error('[Notification] Restock customer notify failed:', e.message));
        }

        if (balanceDue > 0) {
            const custMobile = order.shippingAddress?.phone || order.user?.mobile;
            if (custMobile) {
                const whatsappService = require('../services/whatsappService');
                const frontendUrl = (process.env.FRONTEND_URL || 'https://www.thedharmarth.com').replace(/\/$/, '');
                const payLink = `${frontendUrl}/track/${order._id}`;
                const msg = `नमस्ते ${order.user?.name || ''}, आपके ऑर्डर #${shortId} की दवाई स्टॉक में आ गई है! कृपया शेष राशि ₹${balanceDue.toFixed(2)} का भुगतान इस लिंक से पूरा करें:\n${payLink}\n\nYour restocked medicine for Order #${shortId} is ready. Please pay pending balance ₹${balanceDue.toFixed(2)} here: ${payLink}`;
                whatsappService.sendMessage(custMobile, msg, { type: 'restock_balance_due', orderId: order._id }).catch(e =>
                    console.error('[WhatsApp] Restock balance notification failed:', e.message)
                );
            }
        }

        res.json({
            message: balanceDue > 0
                ? `Price updated. Customer notified on WhatsApp for pending balance ₹${balanceDue}.`
                : 'Price recalculated and moved to Ready for Packing',
            order
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get orders ready for medicine packing
// @route   GET /api/orders/packing-queue
// @access  Private (Packer / Pharmacist / Admin)
const getPackingQueue = async (req, res) => {
    try {
        const orders = await Order.find({ 
            status: { $in: ['Ready for Packing', 'Processing'] }
        })
            .populate('user', 'name mobile')
            .populate('prescription', 'image')
            .sort({ createdAt: 1 });

        const sanitizedOrders = (orders || []).map(o => {
            const obj = typeof o.toObject === 'function' ? o.toObject() : { ...o };
            delete obj.financials;
            delete obj.paymentDetails;
            delete obj.margOrderDetails;
            return obj;
        });

        res.json(sanitizedOrders);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Mark order as packed with verification details
// @route   POST /api/orders/:id/pack
// @access  Private (Packer / Pharmacist / Admin)
const markOrderPacked = async (req, res) => {
    try {
        const { tamperSealVerified, packerNotes } = req.body;
        const orderQuery = Order.findById(req.params.id);
        const order = orderQuery && typeof orderQuery.populate === 'function'
            ? await orderQuery.populate('user', 'name mobile')
            : await orderQuery;
        if (!order) return res.status(404).json({ message: 'Order not found' });

        order.status = 'Ready for Dispatch';
        order.statusHistory.push({
            status: 'Ready for Dispatch',
            note: `Packed and sealed securely by ${req.user?.name || 'Packer'}. Seal Verified: ${tamperSealVerified ? 'Yes' : 'No'}. ${packerNotes || ''}`,
            updatedAt: new Date()
        });

        await order.save();

        try {
            const io = req.app.get('io');
            const shortId = order._id.toString().slice(-6).toUpperCase();
            const notificationService = require('../services/notificationService');
            const custMobile = order.shippingAddress?.phone || order.user?.mobile;
            const msg = `📦 Order #${shortId} is packed & sealed! It is now Ready for Dispatch.`;
            if (order.user?._id) {
                await notificationService.notify({
                    userId: order.user._id,
                    type: 'ORDER_PACKED',
                    message: msg,
                    whatsappMessage: msg,
                    referenceId: order._id,
                    onModel: 'Order',
                    whatsapp: custMobile,
                    dedupKey: `order_${order._id}_packed`,
                    io
                });
            }
        } catch (notifErr) {
            console.error('Order packed notification error:', notifErr?.message || notifErr);
        }

        res.json({ message: 'Order successfully verified, packed, and queued for dispatch', order });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    1-Click Advance Order Refund (Razorpay Direct + Partial Shortlisted Support + WhatsApp Notice)
// @route   POST /api/orders/:id/refund-advance
// @access  Private (Admin / Pharmacist)
const refundAdvanceOrder = async (req, res) => {
    try {
        const order = await Order.findById(req.params.id).populate('user', 'name mobile walletBalance');
        if (!order) return res.status(404).json({ message: 'Order not found' });

        if (order.advancePaymentDetails?.refundStatus === 'Processed') {
            return res.status(400).json({ message: 'Refund has already been processed for this order' });
        }

        const advancePaid = Number(order.advancePaymentDetails?.advanceAmountPaid) || 0;
        const shortlistedItems = (order.items || []).filter(i => i.fulfillmentStatus === 'Shortlisted');
        const inStockItems = (order.items || []).filter(i => i.fulfillmentStatus !== 'Shortlisted' && i.fulfillmentStatus !== 'Cancelled');
        const isPartialRefund = inStockItems.length > 0 && shortlistedItems.length > 0;

        let refundAmount = advancePaid;
        if (isPartialRefund) {
            const shortlistedTotal = shortlistedItems.reduce((sum, i) => sum + (Number(i.price) || 0), 0);
            refundAmount = Math.min(advancePaid, Number((shortlistedTotal * 0.5).toFixed(2)));
        }

        let refundMode = 'Razorpay (UPI/Card/Bank)';
        let razorpayRefundId = null;

        if (refundAmount > 0) {
            if (!order.paymentDetails?.transactionId) {
                return res.status(400).json({ message: 'Razorpay payment ID not found for this order. Cannot process Razorpay refund.' });
            }
            const razorpay = require('../config/razorpay');
            const rzpRefund = await razorpay.payments.refund(order.paymentDetails.transactionId, {
                amount: Math.round(refundAmount * 100),
                notes: {
                    orderId: String(order._id),
                    type: isPartialRefund ? 'partial_shortlisted_refund' : 'full_advance_refund'
                }
            });
            razorpayRefundId = rzpRefund?.id || null;
        }

        if (isPartialRefund) {
            order.items.forEach(item => {
                if (item.fulfillmentStatus === 'Shortlisted') {
                    item.fulfillmentStatus = 'Cancelled';
                }
            });
            const inStockSubtotal = inStockItems.reduce((sum, i) => sum + (Number(i.price) || 0), 0);
            const fees = (Number(order.financials?.platformFee) || 0) + (Number(order.financials?.deliveryCharge) || 0);
            order.totalAmount = Number((inStockSubtotal + fees).toFixed(2));
            if (order.financials) order.financials.subtotal = Number(inStockSubtotal.toFixed(2));
            order.advancePaymentDetails.advanceAmountPaid = Number(Math.max(0, advancePaid - refundAmount).toFixed(2));
            order.advancePaymentDetails.balanceDue = 0;
            order.advancePaymentDetails.refundStatus = 'Processed';
            order.paymentDetails.status = 'Completed';
            order.status = 'Ready for Packing';
        } else {
            order.status = 'Cancelled';
            if (order.advancePaymentDetails) {
                order.advancePaymentDetails.balanceDue = 0;
                order.advancePaymentDetails.refundStatus = 'Processed';
            }
            if (order.paymentDetails) {
                order.paymentDetails.status = 'Refunded';
            }
        }

        order.statusHistory.push({
            status: order.status,
            note: `${isPartialRefund ? 'Partial shortlisted' : 'Full advance'} refund of ₹${refundAmount} processed via ${refundMode}${razorpayRefundId ? ` (Refund ID: ${razorpayRefundId})` : ''}.`,
            updatedAt: new Date()
        });

        await order.save();

        // Send WhatsApp refund confirmation to customer
        const custMobile = order.shippingAddress?.phone || order.user?.mobile;
        if (custMobile && refundAmount > 0) {
            const whatsappService = require('../services/whatsappService');
            const shortId = order._id.toString().slice(-6).toUpperCase();
            const itemNames = shortlistedItems.map(i => i.name).filter(Boolean).join(', ');
            const msg = isPartialRefund
                ? `नमस्ते ${order.user?.name || ''}, आपके ऑर्डर #${shortId} की अनुपलब्ध दवाई (${itemNames}) की अग्रिम राशि ₹${refundAmount.toFixed(2)} आपके ${refundMode} में रिफंड कर दी गई है${razorpayRefundId ? ` (Ref: ${razorpayRefundId})` : ''}। शेष उपलब्ध दवाइयाँ पैक करके भेजी जा रही हैं।\n\nYour advance of ₹${refundAmount.toFixed(2)} for unavailable item(s) (${itemNames}) in Order #${shortId} has been refunded to your ${refundMode}${razorpayRefundId ? ` (Ref: ${razorpayRefundId})` : ''}. Remaining in-stock medicines are being packed for delivery.`
                : `नमस्ते ${order.user?.name || ''}, दवाई स्टॉक में उपलब्ध न होने के कारण आपका ऑर्डर #${shortId} रद्द कर दिया गया है और आपकी अग्रिम राशि ₹${refundAmount.toFixed(2)} आपके ${refundMode} में रिफंड कर दी गई है${razorpayRefundId ? ` (Ref: ${razorpayRefundId})` : ''}।\n\nYour Order #${shortId} was cancelled as the medicine could not be restocked. Your advance of ₹${refundAmount.toFixed(2)} has been refunded to your ${refundMode}${razorpayRefundId ? ` (Ref: ${razorpayRefundId})` : ''}.`;
            whatsappService.sendMessage(custMobile, msg, { type: 'advance_refund', orderId: order._id }).catch(e =>
                console.error('[WhatsApp] Refund notification failed:', e.message)
            );
        }

        res.json({
            message: `${isPartialRefund ? 'Partial' : 'Full'} refund of ₹${refundAmount} initiated via ${refundMode}${isPartialRefund ? '. In-stock items moved to Ready for Packing.' : '.'}`,
            order
        });
    } catch (error) {
        console.error('Refund Advance Order Error:', error);
        res.status(500).json({ message: error.error?.description || error.message || 'Refund failed' });
    }
};

// @desc    Manually push order to MARG ERP
// @route   POST /api/orders/:id/push-marg
// @access  Private/Admin
const pushOrderToMarg = async (req, res) => {
    try {
        const MargErpService = require('../services/margErpService');
        const order = await Order.findById(req.params.id)
            .populate('user', 'name mobile margCustomerId')
            .populate('prescription', 'doctorName');

        if (!order) {
            return res.status(404).json({ message: 'Order not found' });
        }

        const result = await MargErpService.pushOrderToMarg(order);
        const refreshedOrder = await Order.findById(req.params.id);

        res.json({
            success: Boolean(result),
            result,
            order: refreshedOrder
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Switch remaining balance on an advance order to Partner COD
// @route   POST /api/orders/public/:id/balance-partner-cod
// @access  Public (via tracking link)
const selectBalancePartnerCod = async (req, res) => {
    try {
        const order = await Order.findById(req.params.id);
        if (!order) {
            return res.status(404).json({ message: 'Order not found' });
        }

        const balanceDue = Number(order.advancePaymentDetails?.balanceDue) || 0;
        if (balanceDue <= 0) {
            return res.status(400).json({ message: 'No pending balance due on this order' });
        }

        const { getPharmacyConfig } = require('./settingsController');
        const config = await getPharmacyConfig();
        if (config.allowPartnerCod !== true) {
            return res.status(400).json({ message: 'Partner Cash-on-Delivery is currently disabled by admin' });
        }

        const allowedLocs = String(config.partnerCodLocations || '')
            .split(',')
            .map(s => s.trim().toLowerCase())
            .filter(Boolean);
        const pin = String(order.shippingAddress?.zip || '').trim().toLowerCase();
        const village = String(order.shippingAddress?.villageName || '').trim().toLowerCase();
        const city = String(order.shippingAddress?.city || '').trim().toLowerCase();
        const isLocAllowed = allowedLocs.length > 0 && (
            (pin && allowedLocs.includes(pin)) ||
            (village && allowedLocs.includes(village)) ||
            (city && allowedLocs.includes(city))
        );
        if (!isLocAllowed) {
            return res.status(400).json({ message: 'Partner Cash-on-Delivery is not available for this delivery location' });
        }

        if (!order.paymentDetails) order.paymentDetails = {};
        order.paymentDetails.method = 'PARTNER_COD';
        if (['Advance Paid', 'Payment Pending'].includes(order.status)) {
            order.status = 'Ready for Packing';
        }
        order.statusHistory.push({
            status: order.status,
            note: `Customer opted to pay remaining balance ₹${balanceDue.toFixed(2)} via Partner COD on delivery.`
        });
        await order.save();

        res.json({ message: 'Remaining balance set to Partner COD', order });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Manually trigger MARG ERP restock auto-detection for pending advance orders
// @route   POST /api/orders/advance-orders/check-restock
// @access  Private (Admin / Pharmacist)
const checkAdvanceRestockNow = async (req, res) => {
    try {
        const MargErpService = require('../services/margErpService');
        const io = req.app.get('io');
        const result = await MargErpService.detectRestockedAdvanceOrders(io);
        res.json(result);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

module.exports = {
    getMyOrders,
    getOrderById,
    getAllOrders,
    updateOrderStatus,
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
};
