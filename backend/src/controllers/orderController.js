const Order = require('../models/Order');
const User = require('../models/User');

// @desc    Get logged in user orders
// @route   GET /api/orders/my
// @access  Private
const getMyOrders = async (req, res) => {
    try {
        const orders = await Order.find({ user: req.user._id })
            .populate('prescription', 'image doctorConsultation')
            .populate('dispatchDetails.busId')
            .sort({ createdAt: -1 })
            .lean();

        const Bus = require('../models/Bus');
        const { syncOrderDelhiveryStatus } = require('../services/delhiveryService');
        const io = req.app ? req.app.get('io') : null;

        // Trigger Delhivery sync in background so response is never blocked by external HTTP latency
        orders.forEach((order) => {
            if (order.deliveryMode === 'Home Delivery' && order.delhiveryDetails?.waybill && !['Delivered', 'Cancelled'].includes(order.status)) {
                Order.findById(order._id).then((doc) => {
                    if (doc) syncOrderDelhiveryStatus(doc, { io, minIntervalMs: 5 * 60 * 1000 }).catch(() => {});
                }).catch(() => {});
            }
        });

        // Batch bus backfill in a single query instead of N+1 queries
        const missingBusNumbers = [...new Set(
            orders
                .filter(o => o.dispatchDetails && !o.dispatchDetails.busId && o.dispatchDetails.busNumber)
                .map(o => o.dispatchDetails.busNumber)
        )];
        let busMap = new Map();
        if (missingBusNumbers.length > 0) {
            const buses = await Bus.find({ busNumber: { $in: missingBusNumbers } }).lean();
            busMap = new Map(buses.map(b => [b.busNumber, b]));
        }

        const ordersWithBackfill = orders.map((orderObj) => {
            if (orderObj.dispatchDetails && !orderObj.dispatchDetails.busId && orderObj.dispatchDetails.busNumber) {
                const liveBus = busMap.get(orderObj.dispatchDetails.busNumber);
                if (liveBus) {
                    orderObj.dispatchDetails.busId = liveBus;
                    orderObj.dispatchDetails.backfill = true;
                }
            }
            return orderObj;
        });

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
            .populate('prescription', 'image doctorConsultation')
            .populate('dispatchDetails.busId');
        
        if (!order) {
            return res.status(404).json({ message: 'Order not found' });
        }

        if (order.deliveryMode === 'Home Delivery' && order.delhiveryDetails?.waybill && !['Delivered', 'Cancelled'].includes(order.status)) {
            const { syncOrderDelhiveryStatus } = require('../services/delhiveryService');
            const io = req.app ? req.app.get('io') : null;
            await syncOrderDelhiveryStatus(order, { io, minIntervalMs: 5 * 60 * 1000 }).catch(() => {});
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
            .populate('prescription', 'image doctorConsultation')
            .populate('doctorConsultation.doctorId', 'name mobile email')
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

        const { status, note, confirmManualPayment } = req.body;

        const packingOrLaterStatuses = [
            'Processing',
            'Ready for Packing',
            'Ready for Dispatch',
            'Dispatched',
            'Assigned to Bus',
            'In Transit',
            'Out for Delivery',
            'Delivered'
        ];
        const dispatchOrLaterStatuses = [
            'Ready for Dispatch',
            'Dispatched',
            'Assigned to Bus',
            'In Transit',
            'Out for Delivery',
            'Delivered'
        ];

        const isCodMethod = ['COD', 'PARTNER_COD'].includes(order.paymentDetails?.method);
        const payStatus = order.paymentDetails?.status || 'Pending';

        // 1. Double-check payment before advancing past Payment Pending
        if (packingOrLaterStatuses.includes(status) && !isCodMethod && ['Pending', 'Failed'].includes(payStatus)) {
            const Payment = require('../models/Payment');
            const verifiedPayment = order.paymentDetails?.transactionId
                ? await Payment.findOne({
                    $or: [
                        { razorpayPaymentId: order.paymentDetails.transactionId },
                        { orderId: order._id }
                    ],
                    status: { $in: ['captured', 'paid', 'Completed'] }
                })
                : null;

            if (verifiedPayment) {
                if (!order.paymentDetails) order.paymentDetails = {};
                order.paymentDetails.status = 'Completed';
                order.paymentDetails.verifiedAt = Date.now();
            } else if (!confirmManualPayment) {
                return res.status(400).json({
                    message: 'Payment is not verified for this order. Cannot move forward until payment is completed.'
                });
            }
        }

        // 2. Half-payment / Advance balance guard: block dispatch until full payment is received
        const balanceDue = Number(order.advancePaymentDetails?.balanceDue || 0);
        if (dispatchOrLaterStatuses.includes(status) && balanceDue > 0 && order.paymentDetails?.method !== 'PARTNER_COD') {
            return res.status(400).json({
                message: `Full payment required before dispatch. Remaining balance due: ₹${balanceDue.toFixed(2)}`
            });
        }

        order.status = status;
        if (!order.packingDetails) order.packingDetails = {};
        if (status === 'Ready for Packing') {
            order.packingDetails.startedBy = req.user?._id;
            order.packingDetails.startedByName = req.user?.name || 'Staff';
            order.packingDetails.startedAt = new Date();
        } else if (status === 'Ready for Dispatch') {
            order.packingDetails.packedBy = req.user?._id;
            order.packingDetails.packedByName = req.user?.name || 'Staff';
            order.packingDetails.packedAt = new Date();
        }

        if (confirmManualPayment && balanceDue <= 0) {
            if (!order.paymentDetails) order.paymentDetails = {};
            order.paymentDetails.status = 'Completed';
            order.paymentDetails.verifiedAt = Date.now();
        }

        order.statusHistory.push({
            status,
            note,
            updatedBy: req.user?._id,
            updatedByName: req.user?.name || 'Staff'
        });
        await order.save();

        // Notify customer via in-app notification, socket, and WhatsApp (non-blocking)
        try {
            const io = req.app.get('io');
            const shortId = order._id.toString().slice(-6).toUpperCase();
            const frontendUrl = (process.env.FRONTEND_URL || 'https://thedharmarth.com').replace(/\/$/, '');
            const trackLink = `${frontendUrl}/track/${order._id}`;
            const notificationService = require('../services/notificationService');
            const custMobile = order.shippingAddress?.phone || order.user?.mobile;
            const lang = await notificationService.resolveUserLanguage(order.user, custMobile);
            const statusMsg = notificationService.pickLang(
                lang,
                `आपके दवाई ऑर्डर #${shortId} का स्टेटस अब "${status}" है।${note ? ` नोट: ${note}` : ''}`,
                `Your medicine order #${shortId} status is now: ${status}.${note ? ` Note: ${note}` : ''}`
            );

            if (order.user?._id) {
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

            if (custMobile) {
                const whatsappService = require('../services/whatsappService');
                const waMsg = notificationService.pickLang(
                    lang,
                    `नमस्ते ${order.user?.name || ''}, आपके ऑर्डर #${shortId} का स्टेटस अपडेट होकर "${status}" हो गया है। लाइव ट्रैक करें: ${trackLink}`,
                    `Hello ${order.user?.name || ''}, your Order #${shortId} status has been updated to "${status}". Track live: ${trackLink}`
                );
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

// @desc    Download Doctor Consultation Prescription PDF for an Order
// @route   GET /api/orders/:id/doctor-prescription (and /public/:id/doctor-prescription)
// @access  Public / Private
const downloadDoctorPrescription = async (req, res) => {
    try {
        const order = await Order.findById(req.params.id)
            .populate('user', 'name email mobile')
            .populate('doctorConsultation.doctorId', 'name doctorSignature doctorRegId')
            .populate({
                path: 'prescription',
                select: 'doctorConsultation verifiedItems courseDays recipientDetails guestName guestMobile',
                populate: { path: 'doctorConsultation.doctorId', select: 'name doctorSignature doctorRegId' }
            });

        if (!order) return res.status(404).json({ message: 'Order not found' });

        const orderDoc = order.doctorConsultation || {};
        const rxDoc = order.prescription?.doctorConsultation || {};
        const isApproved = orderDoc.status === 'Approved' || rxDoc.status === 'Approved';

        if (!isApproved) {
            return res.status(404).json({ message: 'Doctor prescription PDF is not available for this order' });
        }

        const doctorObj = (orderDoc.doctorId && typeof orderDoc.doctorId === 'object' ? orderDoc.doctorId : null)
            || (rxDoc.doctorId && typeof rxDoc.doctorId === 'object' ? rxDoc.doctorId : null);

        const pdfService = require('../services/doctorPrescriptionPdfService');

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename=Doctor_Prescription_${order._id.toString().slice(-6).toUpperCase()}.pdf`);

        await pdfService.generatePrescriptionPdf({
            refId: order._id,
            patientName: orderDoc.patientName || rxDoc.patientName || order.recipientDetails?.patientName || order.prescription?.recipientDetails?.patientName || order.user?.name,
            patientAge: orderDoc.patientAge || rxDoc.patientAge || '',
            patientMobile: orderDoc.patientMobile || rxDoc.patientMobile || order.recipientDetails?.patientPhone || order.shippingAddress?.phone || order.user?.mobile,
            diagnosis: orderDoc.diagnosis || rxDoc.diagnosis || '',
            consultationDate: orderDoc.consultationDate || rxDoc.consultationDate || orderDoc.consultedAt || rxDoc.decidedAt || order.createdAt,
            doctorName: orderDoc.doctorName || rxDoc.doctorName || doctorObj?.name || 'Medical Officer',
            doctorRegId: orderDoc.doctorRegId || rxDoc.doctorRegId || doctorObj?.doctorRegId || '',
            signatureUrl: orderDoc.signatureUrl || rxDoc.signatureUrl || doctorObj?.doctorSignature || '',
            notes: orderDoc.decisionNotes || rxDoc.notes || '',
            items: (order.items && order.items.length > 0) ? order.items : (order.prescription?.verifiedItems || []),
            courseDays: order.courseDays || order.prescription?.courseDays
        }, res);
    } catch (error) {
        console.error('Doctor Prescription PDF Error:', error);
        if (!res.headersSent) {
            res.status(500).json({ message: 'Failed to generate doctor prescription PDF' });
        }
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
            .populate('prescription', 'image doctorConsultation')
            .populate('dispatchDetails.busId')
            .sort({ createdAt: -1 });

        const Bus = require('../models/Bus');
        const { syncOrderDelhiveryStatus } = require('../services/delhiveryService');
        const io = req.app ? req.app.get('io') : null;
        const ordersWithBackfill = await Promise.all(orders.map(async (order) => {
            if (order.deliveryMode === 'Home Delivery' && order.delhiveryDetails?.waybill && !['Delivered', 'Cancelled'].includes(order.status)) {
                await syncOrderDelhiveryStatus(order, { io, minIntervalMs: 5 * 60 * 1000 }).catch(() => {});
            }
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
        const NotificationService = require('../services/notificationService');
        const custMobile = order.shippingAddress?.phone || order.user?.mobile;
        const lang = await NotificationService.resolveUserLanguage(order.user || customerId, custMobile);
        if (customerId) {
            const notifMsg = balanceDue > 0
                ? NotificationService.pickLang(
                    lang,
                    `ऑर्डर #${shortId} की दवाई स्टॉक में आ गई है! कृपया ऑर्डर हिस्ट्री / ट्रैक ऑर्डर से शेष राशि ₹${balanceDue.toFixed(2)} का भुगतान करें।`,
                    `Your restocked medicine for Order #${shortId} is ready! Please pay the remaining balance of ₹${balanceDue.toFixed(2)} from Order History / Track Order.`
                )
                : NotificationService.pickLang(
                    lang,
                    `ऑर्डर #${shortId} की दवाई स्टॉक में आ गई है और पैकिंग के लिए भेज दी गई है!`,
                    `Your restocked medicine for Order #${shortId} is ready and moved to Packing!`
                );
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
            if (custMobile) {
                const whatsappService = require('../services/whatsappService');
                const frontendUrl = (process.env.FRONTEND_URL || 'https://www.thedharmarth.com').replace(/\/$/, '');
                const payLink = `${frontendUrl}/track/${order._id}`;
                const msg = NotificationService.pickLang(
                    lang,
                    `नमस्ते ${order.user?.name || ''}, आपके ऑर्डर #${shortId} की दवाई स्टॉक में आ गई है! कृपया शेष राशि ₹${balanceDue.toFixed(2)} का भुगतान इस लिंक से पूरा करें:\n${payLink}`,
                    `Hello ${order.user?.name || ''}, your restocked medicine for Order #${shortId} is ready! Please pay the pending balance of ₹${balanceDue.toFixed(2)} here:\n${payLink}`
                );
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
            $or: [
                { status: { $in: ['Processing', 'Ready for Packing', 'Ready for Dispatch'] } },
                { status: 'In Transit', deliveryMode: 'Home Delivery' }
            ]
        })
            .populate('user', 'name mobile')
            .populate('prescription', 'image')
            .sort({ createdAt: -1 });

        const sanitizedOrders = (orders || []).map(o => {
            const obj = typeof o.toObject === 'function' ? o.toObject() : { ...o };
            const balanceDue = Number(obj.advancePaymentDetails?.balanceDue || 0);
            obj.hasPendingBalance = balanceDue > 0 && obj.paymentDetails?.method !== 'PARTNER_COD';
            obj.balanceDue = balanceDue;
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

// @desc    Start packing an order (Processing -> Ready for Packing)
// @route   POST /api/orders/:id/start-packing
// @access  Private (Packer / Pharmacist / Admin)
const startOrderPacking = async (req, res) => {
    try {
        const orderQuery = Order.findById(req.params.id);
        const order = orderQuery && typeof orderQuery.populate === 'function'
            ? await orderQuery.populate('user', 'name mobile')
            : await orderQuery;
        if (!order) return res.status(404).json({ message: 'Order not found' });

        if (order.status !== 'Processing') {
            return res.status(400).json({ message: `Order is already in "${order.status}" status.` });
        }

        order.status = 'Ready for Packing';
        if (!order.packingDetails) order.packingDetails = {};
        order.packingDetails.startedBy = req.user?._id;
        order.packingDetails.startedByName = req.user?.name || 'Packer';
        order.packingDetails.startedAt = new Date();

        order.statusHistory.push({
            status: 'Ready for Packing',
            note: `Packing started by ${req.user?.name || 'Packer'}`,
            updatedBy: req.user?._id,
            updatedByName: req.user?.name || 'Packer',
            updatedAt: new Date()
        });

        await order.save();
        res.json({ message: 'Order moved to Ready for Packing', order });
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

        const balanceDue = Number(order.advancePaymentDetails?.balanceDue || 0);
        if (balanceDue > 0 && order.paymentDetails?.method !== 'PARTNER_COD') {
            return res.status(400).json({
                message: `Full payment required before marking Ready for Dispatch. Remaining balance due: ₹${balanceDue.toFixed(2)}`
            });
        }

        order.status = 'Ready for Dispatch';
        if (!order.packingDetails) order.packingDetails = {};
        order.packingDetails.packedBy = req.user?._id;
        order.packingDetails.packedByName = req.user?.name || 'Packer';
        order.packingDetails.packedAt = new Date();
        order.statusHistory.push({
            status: 'Ready for Dispatch',
            note: `Packed and sealed securely by ${req.user?.name || 'Packer'}. Seal Verified: ${tamperSealVerified ? 'Yes' : 'No'}. ${packerNotes || ''}`,
            updatedBy: req.user?._id,
            updatedByName: req.user?.name || 'Packer',
            updatedAt: new Date()
        });

        await order.save();

        try {
            const io = req.app.get('io');
            const shortId = order._id.toString().slice(-6).toUpperCase();
            const notificationService = require('../services/notificationService');
            const custMobile = order.shippingAddress?.phone || order.user?.mobile;
            const lang = await notificationService.resolveUserLanguage(order.user, custMobile);
            const msg = notificationService.pickLang(
                lang,
                `📦 ऑर्डर #${shortId} पैक और सील हो गया है! अब यह डिस्पैच के लिए तैयार है।`,
                `📦 Order #${shortId} is packed & sealed! It is now Ready for Dispatch.`
            );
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
            const notificationService = require('../services/notificationService');
            const lang = await notificationService.resolveUserLanguage(order.user, custMobile);
            const shortId = order._id.toString().slice(-6).toUpperCase();
            const itemNames = shortlistedItems.map(i => i.name).filter(Boolean).join(', ');
            const msg = isPartialRefund
                ? notificationService.pickLang(
                    lang,
                    `नमस्ते ${order.user?.name || ''}, आपके ऑर्डर #${shortId} की अनुपलब्ध दवाई (${itemNames}) की अग्रिम राशि ₹${refundAmount.toFixed(2)} आपके ${refundMode} में रिफंड कर दी गई है${razorpayRefundId ? ` (Ref: ${razorpayRefundId})` : ''}। शेष उपलब्ध दवाइयाँ पैक करके भेजी जा रही हैं।`,
                    `Hello ${order.user?.name || ''}, your advance of ₹${refundAmount.toFixed(2)} for unavailable item(s) (${itemNames}) in Order #${shortId} has been refunded to your ${refundMode}${razorpayRefundId ? ` (Ref: ${razorpayRefundId})` : ''}. Remaining in-stock medicines are being packed for delivery.`
                )
                : notificationService.pickLang(
                    lang,
                    `नमस्ते ${order.user?.name || ''}, दवाई स्टॉक में उपलब्ध न होने के कारण आपका ऑर्डर #${shortId} रद्द कर दिया गया है और आपकी अग्रिम राशि ₹${refundAmount.toFixed(2)} आपके ${refundMode} में रिफंड कर दी गई है${razorpayRefundId ? ` (Ref: ${razorpayRefundId})` : ''}।`,
                    `Hello ${order.user?.name || ''}, your Order #${shortId} was cancelled as the medicine could not be restocked. Your advance of ₹${refundAmount.toFixed(2)} has been refunded to your ${refundMode}${razorpayRefundId ? ` (Ref: ${razorpayRefundId})` : ''}.`
                );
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

// @desc    Switch order delivery mode before dispatch (e.g., Bus/Partner <-> Door-to-Door Delhivery)
// @route   PATCH /api/orders/:id/delivery-mode
// @access  Private (Admin / Order Management)
const updateOrderDeliveryMode = async (req, res) => {
    try {
        const order = await Order.findById(req.params.id).populate('user', 'name mobile email');
        if (!order) return res.status(404).json({ message: 'Order not found' });

        const blockedStatuses = [
            'In Transit',
            'Reached Destination',
            'Arrived at Partner Shop',
            'Ready for Direct Bus Pickup',
            'Out for Delivery',
            'Delivered',
            'Cancelled'
        ];
        if (blockedStatuses.includes(order.status) || order.delhiveryDetails?.waybill) {
            return res.status(400).json({
                message: `Cannot change delivery method after dispatch/manifestation (current status: ${order.status}).`
            });
        }

        const DeliveryAssignment = require('../models/DeliveryAssignment');
        const activeAssignment = await DeliveryAssignment.findOne({
            orderId: order._id,
            status: { $in: ['Assigned', 'In Transit'] }
        });
        if (activeAssignment) {
            return res.status(400).json({
                message: 'Cannot change delivery method while an active bus/runner assignment exists.'
            });
        }

        const { deliveryMode, shippingAddress: updatedAddr } = req.body;
        if (!['Home Delivery', 'Bus / Partner Shop Pickup'].includes(deliveryMode)) {
            return res.status(400).json({ message: 'Invalid deliveryMode. Must be Home Delivery or Bus / Partner Shop Pickup.' });
        }

        if (updatedAddr && typeof updatedAddr === 'object') {
            order.shippingAddress = {
                ...(order.shippingAddress?.toObject ? order.shippingAddress.toObject() : (order.shippingAddress || {})),
                ...updatedAddr
            };
        }

        const oldDeliveryCharge = Number(order.financials?.deliveryCharge || 0);
        let newDeliveryCharge = 0;

        if (deliveryMode === 'Home Delivery') {
            const delhiveryService = require('../services/delhiveryService');
            const destPin = String(order.shippingAddress?.zip || '').replace(/\D/g, '').slice(0, 6);
            if (destPin.length !== 6) {
                return res.status(400).json({ message: 'A valid 6-digit pincode is required to switch to Door-to-Door (Delhivery) delivery.' });
            }
            const serv = await delhiveryService.checkServiceability(destPin);
            if (!serv.serviceable) {
                return res.status(400).json({ message: serv.remarks || `Pincode ${destPin} is not serviceable by Delhivery.` });
            }
            const rate = await delhiveryService.calculateShippingRate({
                destinationPin: destPin,
                paymentMode: ['COD', 'PARTNER_COD'].includes(order.paymentDetails?.method) ? 'COD' : 'Pre-paid'
            });
            newDeliveryCharge = Number(rate.charge) || 0;
        } else {
            const { getPharmacyConfig, resolveStoppageDeliveryCharge } = require('./settingsController');
            const config = await getPharmacyConfig();
            const subtotal = Number(order.financials?.subtotal || 0);
            if (subtotal > 0) {
                newDeliveryCharge = resolveStoppageDeliveryCharge(config, order.shippingAddress, subtotal);
            }
            newDeliveryCharge = Number(newDeliveryCharge.toFixed(2));
        }

        const chargeDiff = Number((newDeliveryCharge - oldDeliveryCharge).toFixed(2));
        if (!order.financials) order.financials = {};
        order.financials.deliveryCharge = newDeliveryCharge;
        order.totalAmount = Number(Math.max(0, (Number(order.totalAmount || 0) + chargeDiff)).toFixed(2));

        const { resolveOrderPartnerAndFinancials } = require('../utils/busDeliveryHelper');
        if (!order.advancePaymentDetails) order.advancePaymentDetails = {};
        const currentBalance = Number(order.advancePaymentDetails.balanceDue || 0);
        const newBalance = Number(Math.max(0, currentBalance + chargeDiff).toFixed(2));
        order.advancePaymentDetails.balanceDue = newBalance;

        if (chargeDiff > 0 && order.paymentDetails?.status === 'Completed' && !['COD', 'PARTNER_COD'].includes(order.paymentDetails?.method)) {
            order.paymentDetails.status = 'Partially Paid';
        }
        if (newBalance > 0 && order.status === 'Ready for Dispatch' && order.paymentDetails?.method !== 'PARTNER_COD') {
            order.status = 'Ready for Packing';
        }

        const { busPickupType, partnerShop } = await resolveOrderPartnerAndFinancials({
            deliveryMode,
            shippingAddress: order.shippingAddress,
            totalAmount: order.totalAmount,
            paymentMethod: order.paymentDetails?.method || 'Online',
            balanceDue: newBalance
        });

        order.deliveryMode = deliveryMode;
        order.busPickupType = busPickupType;
        order.partnerShop = partnerShop;

        const diffText = chargeDiff > 0
            ? ` Extra delivery fee ₹${chargeDiff.toFixed(2)} added to balance due.`
            : chargeDiff < 0
                ? ` Delivery fee reduced by ₹${Math.abs(chargeDiff).toFixed(2)}.`
                : '';

        order.statusHistory.push({
            status: order.status,
            note: `Delivery method switched to ${deliveryMode} (${busPickupType}) by ${req.user?.name || 'Admin'}.${diffText}`,
            updatedBy: req.user?._id,
            updatedByName: req.user?.name || 'Admin'
        });

        await order.save();

        if (chargeDiff > 0 && newBalance > 0 && order.user?._id) {
            try {
                const io = req.app ? req.app.get('io') : null;
                const notificationService = require('../services/notificationService');
                const shortId = order._id.toString().slice(-6).toUpperCase();
                const frontendUrl = (process.env.FRONTEND_URL || 'https://thedharmarth.com').replace(/\/$/, '');
                const payLink = order.prescription
                    ? `${frontendUrl}/checkout/${order.prescription}`
                    : `${frontendUrl}/track/${order._id}`;
                const custMobile = order.shippingAddress?.phone || order.user.mobile;
                const lang = await notificationService.resolveUserLanguage(order.user, custMobile);
                const msg = notificationService.pickLang(
                    lang,
                    `ऑर्डर #${shortId} की डिलीवरी विधि "${deliveryMode}" कर दी गई है। कृपया डिस्पैच से पहले अतिरिक्त डिलीवरी शुल्क ₹${chargeDiff.toFixed(2)} (कुल शेष: ₹${newBalance.toFixed(2)}) जमा करें: ${payLink}`,
                    `Delivery method for order #${shortId} updated to ${deliveryMode}. Please pay the additional delivery fee of ₹${chargeDiff.toFixed(2)} (Total pending: ₹${newBalance.toFixed(2)}) before dispatch: ${payLink}`
                );
                const waMsg = notificationService.pickLang(
                    lang,
                    `नमस्ते ${order.user.name || ''}, आपके ऑर्डर #${shortId} की डिलीवरी विधि "${deliveryMode}" कर दी गई है। कृपया अतिरिक्त डिलीवरी शुल्क ₹${chargeDiff.toFixed(2)} (कुल शेष: ₹${newBalance.toFixed(2)}) यहाँ जमा करें: ${payLink}`,
                    `Hello ${order.user.name || ''}, delivery method for your Order #${shortId} has been updated to "${deliveryMode}". Please pay the additional delivery fee of ₹${chargeDiff.toFixed(2)} (Total pending: ₹${newBalance.toFixed(2)}) here: ${payLink}`
                );
                await notificationService.notify({
                    userId: order.user._id,
                    type: 'SYSTEM',
                    message: msg,
                    whatsappMessage: waMsg,
                    whatsapp: custMobile,
                    referenceId: order._id,
                    onModel: 'Order',
                    io
                }).catch(() => {});
            } catch (notifErr) {
                console.error('Delivery mode switch notification error:', notifErr?.message || notifErr);
            }
        }

        res.json({
            message: `Delivery method updated to ${deliveryMode} (${busPickupType})`,
            chargeDiff,
            order
        });
    } catch (error) {
        res.status(error.statusCode || 500).json({ message: error.message });
    }
};

module.exports = {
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
};
