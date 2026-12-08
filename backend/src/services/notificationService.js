/**
 * Centralized Notification Service
 * Handles In-app, Email (Nodemailer), and SMS (Placeholder)
 */
const mongoose = require('mongoose');
const Notification = require('../models/Notification');
const whatsappService = require('./whatsappService');
const oneSignalService = require('./oneSignalService');

class NotificationService {

    /**
     * Send notification to a specific user or admin
     */
    async notify({ userId, type, message, whatsappMessage, referenceId, onModel, email, sms, whatsapp, dedupKey, io }) {
        try {
            // Optional in-app deduplication
            const isNotifFindMocked = typeof Notification.findOne?.mock !== 'undefined';
            if (dedupKey && userId && (mongoose.connection.readyState === 1 || isNotifFindMocked)) {
                const recentDuplicate = await Notification.findOne({
                    user: userId,
                    type,
                    referenceId,
                    message
                }).select('_id');
                if (recentDuplicate) {
                    return recentDuplicate;
                }
            }

            // 1. Create In-App Notification (Database)
            const isNotifCreateMocked = typeof Notification.create?.mock !== 'undefined';
            const notification = (mongoose.connection.readyState === 1 || isNotifCreateMocked)
                ? await Notification.create({
                    user: userId || null, // null for admin
                    type,
                    message,
                    referenceId,
                    onModel,
                    isRead: false
                })
                : { _id: null, user: userId || null, type, message, referenceId, onModel, isRead: false };

            // Emit Socket.io event for real-time updates
            if (io) {
                if (!userId) {
                    // To admins
                    console.log(`[SOCKET] Emitting new_prescription_request to admin_notifications`);
                    io.to('admin_notifications').emit('new_prescription_request', notification);
                } else {
                    // To specific user
                    console.log(`[SOCKET] Emitting new_notification to user_${userId}`);
                    io.to(`user_${userId}`).emit('new_notification', notification);
                }
            }

            // 2. Send Email (Mocked for now, ready for Nodemailer)
            if (email) {
                console.log(`[EMAIL SENDING] To: ${email} | Subject: ${type} | Body: ${message}`);
            }

            // 3. Send SMS (Mocked for now, ready for Twilio/MSG91)
            if (sms) {
                console.log(`[SMS SENDING] To: ${sms} | Msg: ${message}`);
            }

            // 4. Send WhatsApp (Using whatsapp_service_backend)
            if (whatsapp) {
                const waBody = whatsappMessage || message;
                console.log(`[WHATSAPP SENDING] To: ${whatsapp} | Msg: ${waBody}`);
                await whatsappService.sendMessage(whatsapp, waBody, dedupKey ? { dedupKey, orderId: referenceId } : { orderId: referenceId });
            }

            // 5. Send Push Notification via OneSignal
            if (userId) {
                // By default, trigger the loud ringing sound for these notifications
                await oneSignalService.sendPush({
                    userIds: [userId],
                    title: type.replace(/_/g, ' '),
                    message: message,
                    useRingingSound: true,
                    data: {
                        type,
                        referenceId: referenceId ? String(referenceId) : '',
                        onModel: onModel || ''
                    }
                });
            }

            return notification;
        } catch (error) {
            console.error("Notification Service Error:", error);
        }
    }

    /**
     * Specialized: New Donation Alert for Motivator
     */
    async notifyMotivatorDonation(motivator, amount, donorName, donorMobile, level = 1, l1Motivator = null) {
        const commission = level === 1 ? amount * 0.1 : amount * 0.03;
        const msg = level === 1
            ? `Congratulations! You earned ₹${commission.toFixed(2)} commission from ${donorName}'s donation.`
            : `Partner-Inspired Bonus! You earned ₹${commission.toFixed(2)} from ${donorName} (via your network).`;

        // 1. Send In-App, Email, SMS (via generic notify)
        await this.notify({
            userId: motivator._id,
            type: 'COMMISSION_EARNED',
            message: msg,
            email: motivator.email,
            sms: motivator.mobile
        });

        // 2. Send Specialized WhatsApp
        if (level === 1) {
            await whatsappService.sendL1MotivatorNotification(motivator.mobile, {
                motivatorName: motivator.name,
                commission: commission.toFixed(2),
                donationAmount: amount,
                donorName,
                donorMobile
            });
        } else if (level === 2 && l1Motivator) {
            await whatsappService.sendL2MotivatorNotification(motivator.mobile, {
                motivatorName: motivator.name,
                commission: commission.toFixed(2),
                donationAmount: amount,
                donorName,
                donorMobile,
                l1MotivatorName: l1Motivator.name,
                l1MotivatorMobile: l1Motivator.mobile
            });
        }
    }

    /**
     * Specialized: Subscription Stopped Alert for Motivator
     */
    async notifySubscriptionStopped(motivator, donorName, donorMobile, amount = 0, level = 1, io = null) {
        const msg = level === 1
            ? `⚠️ Important: ${donorName} (${donorMobile}) has stopped their monthly donation of ₹${amount}. You will no longer receive recurring commission from this donor.`
            : `⚠️ Network Update: ${donorName} (${donorMobile}, in your partner network) has stopped their monthly donation of ₹${amount}.`;

        await this.notify({
            userId: motivator._id,
            type: 'SUBSCRIPTION_STOPPED',
            message: msg,
            email: motivator.email,
            sms: motivator.mobile,
            io
        });

        if (motivator.mobile) {
            await whatsappService.sendSubscriptionStoppedMotivatorNotification(motivator.mobile, {
                motivatorName: motivator.name,
                donorName,
                donorMobile,
                amount
            }).catch(e => console.error("WhatsApp error in notifySubscriptionStopped:", e));
        }
    }

    /**
     * Specialized: Payout Requested Alert for Admin
     */
    async notifyPayoutRequested(payoutRequest, user) {
        const msg = `🔔 Payout Request: ₹${payoutRequest.amount} requested by ${user.name} (${user.mobile})`;

        return await this.notify({
            userId: null, // For admins
            type: 'PAYOUT',
            message: msg,
            referenceId: payoutRequest._id,
            onModel: 'PayoutRequest'
        });
    }

    /**
     * Specialized: Payout Processed Alert for User
     */
    async notifyPayoutProcessed(payoutRequest, status) {
        const msg = status === 'completed'
            ? `✅ Your payout request of ₹${payoutRequest.amount} has been processed successfully.`
            : `❌ Your payout request of ₹${payoutRequest.amount} was rejected. Note: ${payoutRequest.adminNotes || 'Contact support'}`;

        return await this.notify({
            userId: payoutRequest.user,
            type: 'PAYOUT',
            message: msg,
            referenceId: payoutRequest._id,
            onModel: 'PayoutRequest'
        });
    }

    /**
     * Specialized: Subscription Cancelled Alert for Admin
     */
    async notifySubscriptionCancelledAdmin(subscription, io = null) {
        const msg = `🛑 Subscription Cancelled: ${subscription.donorName} (${subscription.donorMobile}) has cancelled their monthly donation of ₹${subscription.amount}.`;

        const notification = await this.notify({
            userId: null, // For admins
            type: 'SUBSCRIPTION_CANCELLED',
            message: msg,
            referenceId: subscription._id,
            onModel: 'Subscription',
        });

        if (io) {
            console.log(`[SOCKET] Emitting subscription_cancelled to admin_notifications`);
            io.to('admin_notifications').emit('subscription_cancelled', notification);
        }

        return notification;
    }

    /**
     * Specialized: New Prescription Uploaded Alert for Admin
     */
    async notifyPrescriptionUploadedAdmin(prescription, user, io) {
        const msg = `📄 New Prescription: Verification requested by ${user.name} (${user.mobile})`;

        return await this.notify({
            userId: null, // For admins
            type: 'PRESCRIPTION_UPLOADED',
            message: msg,
            referenceId: prescription._id,
            onModel: 'Prescription',
            io
        });
    }

    /**
     * Specialized: Prescription Verified Alert for User
     */
    async notifyPrescriptionVerifiedUser(prescription, user, io) {
        const checkoutUrl = `${process.env.FRONTEND_URL || 'https://thedharmarth.com'}/checkout/${prescription._id}`;
        const msg = `✅ Your prescription has been verified! You can now proceed to checkout and order your medicines.`;
        const waMsg = `✅ Your prescription has been verified! You can now proceed to checkout and order your medicines here: ${checkoutUrl}`;

        return await this.notify({
            userId: user._id,
            type: 'PRESCRIPTION_VERIFIED',
            message: msg,
            whatsappMessage: waMsg,
            referenceId: prescription._id,
            onModel: 'Prescription',
            whatsapp: user.mobile,
            io
        });
    }

    /**
     * Specialized: Prescription Order Paid Alert for Admin
     */
    /**
     * Specialized: Order Payment Confirmed (Online / COD / Wallet)
     */
    async notifyOrderPaymentConfirmed(order, user, io) {
        if (!order) return;
        const shortId = order._id.toString().slice(-6).toUpperCase();
        const trackerUrl = `${(process.env.FRONTEND_URL || 'https://thedharmarth.com').replace(/\/$/, '')}/track/${order._id}`;
        const custMobile = order.shippingAddress?.phone || user?.mobile;
        const pickupText = order.busPickupType === 'Direct Bus'
            ? 'Direct Bus Pickup'
            : order.busPickupType === 'Partner Shop'
                ? `Village Partner Shop (${order.partnerShop?.shopName || order.shippingAddress?.villageName || 'Partner'})`
                : 'Home Delivery';

        const msg = `✅ Payment successful for Order #${shortId}! Delivery Mode: ${pickupText}. Your medicines are now being processed & packed.`;
        const waMsg = `नमस्ते ${user?.name || ''}, आपके दवाई ऑर्डर #${shortId} का भुगतान सफल रहा! ✅\nडिलीवरी प्रकार: ${pickupText}\nलाइव ट्रैक करें: ${trackerUrl}\n\nPayment successful for Order #${shortId}. Track live: ${trackerUrl}`;

        if (user?._id) {
            await this.notify({
                userId: user._id,
                type: 'ORDER_CONFIRMED',
                message: msg,
                whatsappMessage: waMsg,
                referenceId: order._id,
                onModel: 'Order',
                whatsapp: custMobile,
                dedupKey: `order_${order._id}_payment_confirmed`,
                io
            });
        } else if (custMobile) {
            await whatsappService.sendMessage(custMobile, waMsg, {
                dedupKey: `order_${order._id}_payment_confirmed`,
                orderId: order._id
            });
        }
    }

    /**
     * Specialized: Order Assigned to Bus (Customer + Village Partner)
     */
    async notifyOrderAssignedToBus(order, user, partnerUser, io, options = {}) {
        if (!order) return;
        const shortId = order._id.toString().slice(-6).toUpperCase();
        const trackerUrl = `${(process.env.FRONTEND_URL || 'https://thedharmarth.com').replace(/\/$/, '')}/track/${order._id}`;
        const d = order.dispatchDetails || {};
        const busLabel = `${d.busName || d.vehicleName || 'Bus'} (${d.busNumber || 'N/A'})`;
        const driverInfo = d.driverName ? `${d.driverName} (${d.conductorNumber || 'N/A'})` : (d.conductorNumber || 'N/A');
        const eta = d.estimatedArrivalTime || 'As per schedule';
        const stop = d.pickupLocation || d.pickupStoppage || order.shippingAddress?.villageName || 'Assigned Stop';

        const custMobile = order.shippingAddress?.phone || user?.mobile;
        const custMsg = `🚌 Order #${shortId} assigned to ${busLabel}. Driver: ${driverInfo}. Stop: ${stop}. Expected Arrival: ${eta}.`;
        const custWa = `नमस्ते ${user?.name || ''}, आपका ऑर्डर #${shortId} बस ${busLabel} को सौंप दिया गया है। 🚌\nड्राइवर: ${driverInfo}\nपिकअप स्थान: ${stop}\nअनुमानित आगमन: ${eta}\nलाइव ट्रैक: ${trackerUrl}`;

        if (user?._id) {
            await this.notify({
                userId: user._id,
                type: 'ORDER_ASSIGNED_TO_BUS',
                message: custMsg,
                whatsappMessage: custWa,
                referenceId: order._id,
                onModel: 'Order',
                whatsapp: custMobile,
                dedupKey: `order_${order._id}_assigned_bus_${d.busNumber || 'na'}`,
                io
            });
        } else if (custMobile) {
            await whatsappService.sendMessage(custMobile, custWa, {
                dedupKey: `order_${order._id}_assigned_bus_${d.busNumber || 'na'}`,
                orderId: order._id
            });
        }

        if (partnerUser && order.busPickupType === 'Partner Shop') {
            const pMsg = `📦 Incoming Parcel #${shortId} assigned to ${busLabel}. Stop: ${stop}, ETA: ${eta}. Driver: ${driverInfo}.`;
            await this.notify({
                userId: partnerUser._id,
                type: 'PARTNER_INCOMING_PARCEL',
                message: pMsg,
                whatsappMessage: pMsg,
                referenceId: order._id,
                onModel: 'Order',
                whatsapp: options.skipPartnerWhatsapp ? undefined : partnerUser.mobile,
                dedupKey: `order_${order._id}_partner_assigned_${partnerUser._id}`,
                io
            });
        }
    }

    /**
     * Specialized: Parcel Handed Over to Bus & In Transit
     */
    async notifyOrderInTransitBus(order, user, partnerUser, io) {
        if (!order) return;
        const shortId = order._id.toString().slice(-6).toUpperCase();
        const trackerUrl = `${(process.env.FRONTEND_URL || 'https://thedharmarth.com').replace(/\/$/, '')}/track/${order._id}`;
        const d = order.dispatchDetails || {};
        const busLabel = `${d.busName || d.vehicleName || 'Bus'} (${d.busNumber || 'N/A'})`;
        const driverInfo = d.driverName ? `${d.driverName} (${d.conductorNumber || 'N/A'})` : (d.conductorNumber || 'N/A');
        const eta = d.estimatedArrivalTime || 'As per schedule';
        const stop = d.pickupLocation || d.pickupStoppage || order.shippingAddress?.villageName || 'Assigned Stop';
        const custMobile = order.shippingAddress?.phone || user?.mobile;
        const custMsg = `🚚 Order #${shortId} is now IN TRANSIT on ${busLabel}! Driver: ${driverInfo}. Stop: ${stop}, ETA: ${eta}.`;
        const custWa = `नमस्ते ${user?.name || ''}, आपकी दवाई बस ${busLabel} में रवाना हो चुकी है! 🚌\nड्राइवर: ${driverInfo}\nपिकअप स्थान: ${stop}\nअनुमानित आगमन: ${eta}\nलाइव ट्रैक: ${trackerUrl}`;

        if (user?._id) {
            await this.notify({
                userId: user._id,
                type: 'ORDER_IN_TRANSIT',
                message: custMsg,
                whatsappMessage: custWa,
                referenceId: order._id,
                onModel: 'Order',
                whatsapp: custMobile,
                dedupKey: `order_${order._id}_in_transit`,
                io
            });
        } else if (custMobile) {
            await whatsappService.sendMessage(custMobile, custWa, {
                dedupKey: `order_${order._id}_in_transit`,
                orderId: order._id
            });
        }

        if (partnerUser && order.busPickupType === 'Partner Shop') {
            const codDue = Number(order.partnerShop?.amountToCollectFromCustomer) || 0;
            const pMsg = `🚌 Parcel #${shortId} is IN TRANSIT on ${busLabel}. Driver: ${driverInfo}. Stop: ${stop}, ETA: ${eta}. COD to collect: ₹${codDue}. Please confirm receipt when bus arrives.`;
            await this.notify({
                userId: partnerUser._id,
                type: 'PARTNER_BUS_IN_TRANSIT',
                message: pMsg,
                whatsappMessage: pMsg,
                referenceId: order._id,
                onModel: 'Order',
                whatsapp: partnerUser.mobile,
                dedupKey: `order_${order._id}_partner_in_transit_${partnerUser._id}`,
                io
            });
        }
    }

    /**
     * Specialized: Bus Schedule / Delay Updated
     */
    async notifyBusScheduleChanged(order, user, partnerUser, io) {
        if (!order) return;
        const shortId = order._id.toString().slice(-6).toUpperCase();
        const d = order.dispatchDetails || {};
        const delayText = d.delayMinutes > 0 ? `Delay: ${d.delayMinutes} mins. ` : '';
        const noteText = d.scheduleNote ? `Note: ${d.scheduleNote}. ` : '';
        const eta = d.estimatedArrivalTime || 'Updated';
        const stamp = d.scheduleUpdatedAt ? new Date(d.scheduleUpdatedAt).getTime() : Date.now();

        const custMsg = `⏰ Bus Schedule Update for Order #${shortId} (${d.busNumber || 'Bus'}): ${delayText}New ETA: ${eta}. ${noteText}Driver: ${d.driverName || ''} (${d.conductorNumber || 'N/A'}).`;
        const custMobile = order.shippingAddress?.phone || user?.mobile;

        if (user?._id) {
            await this.notify({
                userId: user._id,
                type: 'BUS_SCHEDULE_UPDATE',
                message: custMsg,
                whatsappMessage: custMsg,
                referenceId: order._id,
                onModel: 'Order',
                whatsapp: custMobile,
                dedupKey: `order_${order._id}_schedule_${stamp}`,
                io
            });
        } else if (custMobile) {
            await whatsappService.sendMessage(custMobile, custMsg, {
                dedupKey: `order_${order._id}_schedule_${stamp}`,
                orderId: order._id
            });
        }

        if (partnerUser && order.busPickupType === 'Partner Shop') {
            await this.notify({
                userId: partnerUser._id,
                type: 'BUS_SCHEDULE_UPDATE',
                message: custMsg,
                whatsappMessage: custMsg,
                referenceId: order._id,
                onModel: 'Order',
                whatsapp: partnerUser.mobile,
                dedupKey: `order_${order._id}_partner_schedule_${stamp}`,
                io
            });
        }
    }

    /**
     * Specialized: Bus Approaching / Reached Destination (Auto-update after 10-20m or Manual)
     */
    async notifyOrderReachedOrReady(order, user, partnerUser, io) {
        if (!order) return;
        const shortId = order._id.toString().slice(-6).toUpperCase();
        const trackerUrl = `${(process.env.FRONTEND_URL || 'https://thedharmarth.com').replace(/\/$/, '')}/track/${order._id}`;
        const d = order.dispatchDetails || {};
        const busLabel = `${d.busName || d.vehicleName || 'Bus'} (${d.busNumber || 'N/A'})`;
        const driverInfo = d.driverName ? `${d.driverName} (${d.conductorNumber || 'N/A'})` : (d.conductorNumber || 'N/A');
        const stop = d.pickupLocation || d.pickupStoppage || order.shippingAddress?.villageName || 'Pickup Point';
        const custMobile = order.shippingAddress?.phone || user?.mobile;

        if (order.busPickupType === 'Direct Bus') {
            const codDue = Number(order.partnerShop?.amountToCollectFromCustomer) || 0;
            const codText = codDue > 0 ? ` Amount to pay: ₹${codDue}.` : ' Paid Online.';
            const msg = `🚌 Your bus ${busLabel} has arrived / is ready at ${stop}! Please collect directly from Driver: ${driverInfo}.${codText}`;
            const waMsg = `नमस्ते ${user?.name || ''}, आपकी बस ${busLabel} ${stop} पर पहुँच रही है / पिकअप के लिए तैयार है! 🚌\nकृपया सीधे बस ड्राइवर से अपनी दवाई प्राप्त करें।${codDue > 0 ? `\nदेय राशि: ₹${codDue}` : ''}\nड्राइवर: ${driverInfo}\nट्रैक करें: ${trackerUrl}`;

            if (user?._id) {
                await this.notify({
                    userId: user._id,
                    type: 'READY_FOR_DIRECT_BUS_PICKUP',
                    message: msg,
                    whatsappMessage: waMsg,
                    referenceId: order._id,
                    onModel: 'Order',
                    whatsapp: custMobile,
                    dedupKey: `order_${order._id}_direct_bus_ready`,
                    io
                });
            } else if (custMobile) {
                await whatsappService.sendMessage(custMobile, waMsg, {
                    dedupKey: `order_${order._id}_direct_bus_ready`,
                    orderId: order._id
                });
            }
        } else {
            const shopName = order.partnerShop?.shopName || 'Village Partner Shop';
            const custMsg = `📍 Bus ${busLabel} has reached ${stop} for Order #${shortId}. Parcel is being handed over to ${shopName}. You will get your Pickup OTP once received at the shop.`;
            if (user?._id) {
                await this.notify({
                    userId: user._id,
                    type: 'ORDER_REACHED_DESTINATION',
                    message: custMsg,
                    whatsappMessage: custMsg,
                    referenceId: order._id,
                    onModel: 'Order',
                    whatsapp: custMobile,
                    dedupKey: `order_${order._id}_reached_dest`,
                    io
                });
            } else if (custMobile) {
                await whatsappService.sendMessage(custMobile, custMsg, {
                    dedupKey: `order_${order._id}_reached_dest`,
                    orderId: order._id
                });
            }

            if (partnerUser) {
                const pMsg = `🔔 Bus ${busLabel} has arrived at ${stop} with Order #${shortId}! Driver: ${driverInfo}. Please collect the parcel and confirm receipt in your Partner Console.`;
                await this.notify({
                    userId: partnerUser._id,
                    type: 'PARTNER_COLLECT_FROM_BUS',
                    message: pMsg,
                    whatsappMessage: pMsg,
                    referenceId: order._id,
                    onModel: 'Order',
                    whatsapp: partnerUser.mobile,
                    dedupKey: `order_${order._id}_partner_collect`,
                    io
                });
            }
        }
    }

    /**
     * Specialized: Order Arrived at Village Partner Shop Alert for User
     */
    async notifyOrderArrivedAtPartnerShop(order, user, partner, io) {
        const trackerUrl = `${(process.env.FRONTEND_URL || 'https://thedharmarth.com').replace(/\/$/, '')}/track/${order._id}`;
        const shopName = order.partnerShop?.shopName || partner?.assignedShopName || partner?.name || 'गाँव की पार्टनर दुकान';
        const otp = order.partnerShop?.pickupOtp ? `पिकअप OTP: ${order.partnerShop.pickupOtp}` : '';
        const codAmount = Number(order.partnerShop?.amountToCollectFromCustomer) || Number(order.advancePaymentDetails?.balanceDue) || (order.paymentDetails?.method === 'PARTNER_COD' ? Number(order.totalAmount) : 0);
        const codMsg = codAmount > 0
            ? `नकद राशि देय: ₹${codAmount}` 
            : `भुगतान: पूर्ण`;
        
        const msg = `🏪 आपकी दवाई ${shopName} पर पहुँच चुकी है! ${otp}. ${codMsg}. कृपया दुकान से प्राप्त करें।`;
        const waMsg = `${msg} लाइव स्टेटस: ${trackerUrl}`;

        return await this.notify({
            userId: user?._id || null,
            type: 'ORDER_ARRIVED_AT_PARTNER_SHOP',
            message: msg,
            whatsappMessage: waMsg,
            referenceId: order._id,
            onModel: 'Order',
            whatsapp: user?.mobile || order.shippingAddress?.phone,
            dedupKey: `order_${order._id}_arrived_partner_shop`,
            io
        });
    }

    /**
     * Specialized: Order Delivered via OTP Confirmation
     */
    async notifyOrderDelivered(order, user, io) {
        if (!order) return;
        const shortId = order._id.toString().slice(-6).toUpperCase();
        const custMobile = order.shippingAddress?.phone || user?.mobile;
        const msg = `🎉 Order #${shortId} has been delivered & verified via OTP! Thank you for choosing The Dharmarth Medical Foundation.`;
        if (user?._id) {
            await this.notify({
                userId: user._id,
                type: 'ORDER_DELIVERED',
                message: msg,
                whatsappMessage: msg,
                referenceId: order._id,
                onModel: 'Order',
                whatsapp: custMobile,
                dedupKey: `order_${order._id}_delivered`,
                io
            });
        } else if (custMobile) {
            await whatsappService.sendMessage(custMobile, msg, {
                dedupKey: `order_${order._id}_delivered`,
                orderId: order._id
            });
        }
    }
}

module.exports = new NotificationService();
