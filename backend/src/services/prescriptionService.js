const Prescription = require('../models/Prescription');
const Order = require('../models/Order');
const NotificationService = require('./notificationService');

/**
 * Handles post-payment completion for prescriptions
 */
exports.completeOrder = async (orderId, paymentId, io) => {
    try {
        const Payment = require('../models/Payment');
        const payment = await Payment.findOne({ order_id: orderId });

        if (!payment || payment.type !== 'prescription' || !payment.prescriptionId) {
            return;
        }

        const prescription = await Prescription.findById(payment.prescriptionId).populate('user');
        if (!prescription) return null;

        // Idempotency: only process if not already ordered
        if (prescription.status === 'Ordered') {
            const existingOrder = await Order.findOne({ prescription: prescription._id });
            return existingOrder;
        }

        // 1. Create the formal Order record (include In Stock + Shortlisted items)
        const orderItemsList = prescription.verifiedItems.filter(
            item => item.fulfillmentStatus === 'Shortlisted' || item.isAvailable !== false || Number(item.price) > 0
        );
        const orderItems = orderItemsList.map(item => ({
            name: item.medicineName,
            quantity: item.quantity || 1,
            price: item.price,
            dosage: item.dosage,
            frequency: item.frequency,
            time: item.time,
            foodRelation: item.foodRelation,
            intakeMethod: item.intakeMethod,
            margPID: item.margPID ? String(item.margPID) : undefined,
            margPack: item.margPack,
            margPackName: item.margPackName,
            strips: item.strips,
            looseTabs: item.looseTabs,
            mrpPerStrip: item.mrpPerStrip,
            discountPercent: item.discountPercent,
            sgstPercent: item.sgstPercent,
            cgstPercent: item.cgstPercent,
            margBatch: item.margBatch,
            margExpiry: item.margExpiry,
            margBillNo: item.margBillNo,
            fulfillmentStatus: item.fulfillmentStatus === 'Shortlisted' ? 'Shortlisted' : 'Packed'
        }));

        const inStockSubtotal = orderItemsList
            .filter(i => i.fulfillmentStatus !== 'Shortlisted')
            .reduce((acc, item) => acc + (Number(item.price) || 0), 0);
        const shortlistedTotal = orderItemsList
            .filter(i => i.fulfillmentStatus === 'Shortlisted')
            .reduce((acc, item) => acc + (Number(item.price) || 0), 0);
        const hasShortlistedItems = shortlistedTotal > 0 || orderItems.some(i => i.fulfillmentStatus === 'Shortlisted');
        const isRghsTid = Boolean(prescription.rghsTid?.isRghsTid);
        const rawFullSubtotal = inStockSubtotal + shortlistedTotal;
        const shortlistedAdvance = isRghsTid ? 0 : Number((shortlistedTotal * 0.5).toFixed(2));
        const payableSubtotal = isRghsTid ? 0 : (inStockSubtotal + shortlistedAdvance);
        const fullSubtotal = isRghsTid ? 0 : rawFullSubtotal;

        const { getPharmacyConfig, calculatePlatformFeeAmount, resolveStoppageDeliveryCharge } = require('../controllers/settingsController');
        const config = await getPharmacyConfig();

        const gst = 0; // GST is already inclusive in medicine MRP

        const shippingAddress = prescription.pendingShippingAddress || {};
        const effectiveDeliveryMode = prescription.deliveryMode || 'Bus / Partner Shop Pickup';

        let deliveryCharge = 0;
        if (effectiveDeliveryMode === 'Home Delivery') {
            const delhiveryService = require('./delhiveryService');
            const destPin = String(shippingAddress?.zip || '').replace(/\D/g, '').slice(0, 6);
            if (destPin.length === 6) {
                const rate = await delhiveryService.calculateShippingRate({
                    destinationPin: destPin,
                    paymentMode: 'Pre-paid'
                });
                deliveryCharge = Number(rate.charge) || 0;
            }
        } else if (isRghsTid || payableSubtotal > 0) {
            deliveryCharge = resolveStoppageDeliveryCharge(config, shippingAddress, rawFullSubtotal, isRghsTid);
        }

        const platformFee = calculatePlatformFeeAmount(config, payableSubtotal, rawFullSubtotal, isRghsTid, deliveryCharge);

        // For advance orders (non-RGHS), delivery charge is deferred to the 2nd (pending) payment after restock
        const balanceDue = isRghsTid ? 0 : Number(Math.max(0, (shortlistedTotal - shortlistedAdvance) + (hasShortlistedItems ? deliveryCharge : 0)).toFixed(2));
        const totalAmount = Number((fullSubtotal + platformFee + deliveryCharge).toFixed(2));

        const { resolveOrderPartnerAndFinancials } = require('../utils/busDeliveryHelper');
        const { busPickupType, partnerShop } = await resolveOrderPartnerAndFinancials({
            deliveryMode: prescription.deliveryMode || 'Bus / Partner Shop Pickup',
            pickupPreference: prescription.pickupPreference || 'Partner Shop',
            shippingAddress,
            totalAmount,
            paymentMethod: 'Online',
            balanceDue: hasShortlistedItems ? balanceDue : 0
        });

        const initialStatus = hasShortlistedItems ? 'Advance Paid' : 'Processing';

        const newOrder = await Order.create({
            user: prescription.user?._id || payment.userId,
            prescription: prescription._id,
            items: orderItems,
            totalAmount,
            financials: {
                subtotal: fullSubtotal,
                gst,
                platformFee,
                deliveryCharge
            },
            recipientDetails: prescription.recipientDetails || { type: 'Self' },
            courseDays: prescription.courseDays || 15,
            rghsTid: prescription.rghsTid || { isRghsTid: false, tidNumber: '' },
            advancePaymentDetails: {
                isAdvanceOrder: hasShortlistedItems,
                tokenPercentage: 50,
                advanceAmountPaid: payment.amount,
                originalEstimatedTotal: totalAmount,
                balanceDue: hasShortlistedItems ? balanceDue : 0
            },
            shippingAddress,
            partnerShop,
            paymentDetails: {
                method: 'Online',
                transactionId: paymentId,
                status: hasShortlistedItems && balanceDue > 0 ? 'Partially Paid' : 'Completed'
            },
            status: initialStatus,
            statusHistory: [{
                status: initialStatus,
                note: `Payment of ₹${payment.amount} successful (Razorpay: ${paymentId}).`
            }],
            orderType: 'Medicine',
            orderSource: prescription.orderSource || 'Website',
            deliveryMode: prescription.deliveryMode || 'Bus / Partner Shop Pickup',
            busPickupType,
            ...(prescription.doctorConsultation?.required ? {
                doctorConsultation: {
                    required: true,
                    doctorId: prescription.doctorConsultation.doctorId,
                    status: prescription.doctorConsultation.status,
                    decisionNotes: prescription.doctorConsultation.notes || '',
                    consultedAt: prescription.doctorConsultation.decidedAt || undefined,
                    patientName: prescription.doctorConsultation.patientName || '',
                    patientAge: prescription.doctorConsultation.patientAge || '',
                    patientMobile: prescription.doctorConsultation.patientMobile || '',
                    diagnosis: prescription.doctorConsultation.diagnosis || '',
                    consultationDate: prescription.doctorConsultation.consultationDate || prescription.doctorConsultation.decidedAt || undefined,
                    doctorName: prescription.doctorConsultation.doctorName || '',
                    doctorRegId: prescription.doctorConsultation.doctorRegId || '',
                    signatureUrl: prescription.doctorConsultation.signatureUrl || ''
                }
            } : {})
        });

        // 2. Update prescription state
        prescription.status = 'Ordered';
        prescription.verificationLog.push({
            status: 'Ordered',
            updatedBy: prescription.user?._id || payment.userId,
            note: `Payment successful (Razorpay: ${paymentId}). Formal Order #${newOrder._id} created.`
        });
        
        await prescription.save();

        // 3. Notify user (In-App + Push + WhatsApp) and admin (non-fatal if notification fails)
        if (prescription.user) {
            try {
                await NotificationService.notifyOrderPaymentConfirmed(newOrder, prescription.user, io);

                // Notify Admin
                await NotificationService.notifyOrderPaidAdmin(newOrder, prescription.user, io);
            } catch (notifyErr) {
                console.error(`[Notification] Post-payment notify failed for order #${newOrder._id}:`, notifyErr?.message || notifyErr);
            }
        }

        // Payment is Completed: deduct MongoDB stock and push order to MARG ERP
        const MargErpService = require('./margErpService');
        MargErpService.deductMongoStockAndPushToMarg(newOrder).catch(err => {
            console.error(`[MARG ERP] Auto-push/stock failed for paid order #${newOrder._id}:`, err?.message || err);
        });

        console.log(`Prescription Order completed. Formal Order ID: ${newOrder._id}`);
        return newOrder;
    } catch (error) {
        console.error("Error in prescriptionService.completeOrder:", error);
        return null;
    }
};

/**
 * Handles pending balance payment completion for restocked advance orders
 */
exports.completeBalancePayment = async (razorpayOrderId, paymentId, io) => {
    try {
        const Payment = require('../models/Payment');
        const payment = await Payment.findOne({ order_id: razorpayOrderId });
        if (!payment || payment.type !== 'order_balance' || !payment.orderId) {
            return null;
        }

        const order = await Order.findById(payment.orderId).populate('user');
        if (!order) return null;

        if ((order.advancePaymentDetails?.balanceDue || 0) <= 0 && order.paymentDetails?.status === 'Completed') {
            return order;
        }

        const newlyFulfilledItems = (order.items || []).filter(i => i.fulfillmentStatus === 'Shortlisted');
        order.items.forEach(item => {
            if (item.fulfillmentStatus === 'Shortlisted') {
                item.fulfillmentStatus = 'Packed';
            }
        });

        order.advancePaymentDetails.advanceAmountPaid = Number(((order.advancePaymentDetails.advanceAmountPaid || 0) + (Number(payment.amount) || 0)).toFixed(2));
        order.advancePaymentDetails.balanceDue = 0;
        order.paymentDetails.status = 'Completed';
        order.paymentDetails.transactionId = paymentId;
        order.status = 'Ready for Packing';
        order.statusHistory.push({
            status: 'Ready for Packing',
            note: `Pending balance ₹${payment.amount} paid online (Razorpay: ${paymentId}). Ready for packing.`
        });

        await order.save();

        const MargErpService = require('./margErpService');
        if (newlyFulfilledItems.length > 0) {
            MargErpService.deductStockForItems(newlyFulfilledItems).catch(err => {
                console.error(`[MARG ERP] Restocked stock deduction failed for order #${order._id}:`, err?.message || err);
            });
        }
        MargErpService.pushOrderToMarg(order).catch(err => {
            console.error(`[MARG ERP] Push failed after balance payment for order #${order._id}:`, err?.message || err);
        });

        if (order.user) {
            const lang = await NotificationService.resolveUserLanguage(order.user, order.user?.mobile);
            const shortId = order._id.toString().slice(-6).toUpperCase();
            await NotificationService.notify({
                userId: order.user._id,
                type: 'ORDER_CONFIRMED',
                message: NotificationService.pickLang(
                    lang,
                    `ऑर्डर #${shortId} की शेष राशि ₹${payment.amount} का भुगतान हो गया है। ऑर्डर अब पैकिंग के लिए तैयार है!`,
                    `Your pending balance of ₹${payment.amount} for Order #${shortId} is paid. Order is now Ready for Packing!`
                ),
                referenceId: order._id,
                onModel: 'Order',
                io
            });
        }

        return order;
    } catch (error) {
        console.error("Error in prescriptionService.completeBalancePayment:", error);
        return null;
    }
};
