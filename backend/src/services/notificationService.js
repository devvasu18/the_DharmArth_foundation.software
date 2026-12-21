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
     * Resolve user's preferred language ('hi' or 'en'), defaulting to 'hi'
     */
    async resolveUserLanguage(userOrId, fallbackMobile = null) {
        try {
            if (userOrId && typeof userOrId === 'object' && ['hi', 'en'].includes(userOrId.language)) {
                return userOrId.language;
            }
            const User = require('../models/User');
            const isConnected = mongoose.connection.readyState === 1;
            const userId = userOrId?._id || (typeof userOrId === 'string' || userOrId instanceof mongoose.Types.ObjectId ? userOrId : null);
            if (userId && (isConnected || typeof User.findById?.mock !== 'undefined')) {
                const q = User.findById(userId);
                const doc = q && typeof q.select === 'function' ? await q.select('language') : await q;
                if (doc?.language && ['hi', 'en'].includes(doc.language)) return doc.language;
            }
            if (fallbackMobile && (isConnected || typeof User.findOne?.mock !== 'undefined')) {
                const cleanMobile = String(fallbackMobile).replace(/\D/g, '').slice(-10);
                if (cleanMobile) {
                    const q = User.findOne({ mobile: { $regex: cleanMobile + '$' } });
                    const doc = q && typeof q.select === 'function' ? await q.select('language') : await q;
                    if (doc?.language && ['hi', 'en'].includes(doc.language)) return doc.language;
                }
            }
        } catch (e) {
            // fallback to default
        }
        return 'hi';
    }

    pickLang(lang, hiText, enText) {
        return lang === 'hi' ? hiText : enText;
    }

    formatEtaForLang(eta, lang) {
        const raw = String(eta || '').trim();
        if (!raw) {
            return lang === 'hi' ? 'निर्धारित समय के अनुसार' : 'As per schedule';
        }
        if (lang !== 'hi') return raw;

        const minsMatch = raw.match(/^\+?(\d+)\s*mins?\s+from\s+bus\s+start$/i);
        if (minsMatch) {
            return `बस शुरू होने के ${minsMatch[1]} मिनट बाद`;
        }
        if (/^when\s+bus\s+departs$/i.test(raw)) {
            return 'बस रवाना होने पर';
        }
        if (/^as\s+per\s+schedule$/i.test(raw)) {
            return 'निर्धारित समय के अनुसार';
        }
        if (/^updated$/i.test(raw)) {
            return 'अपडेट किया गया';
        }
        return raw;
    }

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
        const lang = await this.resolveUserLanguage(motivator, motivator?.mobile);
        const commission = level === 1 ? amount * 0.1 : amount * 0.03;
        const msg = level === 1
            ? this.pickLang(
                lang,
                `बधाई हो! ${donorName} के दान से आपको ₹${commission.toFixed(2)} कमीशन मिला है।`,
                `Congratulations! You earned ₹${commission.toFixed(2)} commission from ${donorName}'s donation.`
            )
            : this.pickLang(
                lang,
                `पार्टनर बोनस! आपके नेटवर्क के माध्यम से ${donorName} के दान पर ₹${commission.toFixed(2)} कमीशन मिला है।`,
                `Partner-Inspired Bonus! You earned ₹${commission.toFixed(2)} from ${donorName} (via your network).`
            );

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
        const lang = await this.resolveUserLanguage(motivator, motivator?.mobile);
        const msg = level === 1
            ? this.pickLang(
                lang,
                `⚠️ महत्वपूर्ण: ${donorName} (${donorMobile}) ने ₹${amount} का अपना मासिक दान बंद कर दिया है। अब आपको इस दाता से आवर्ती कमीशन नहीं मिलेगा।`,
                `⚠️ Important: ${donorName} (${donorMobile}) has stopped their monthly donation of ₹${amount}. You will no longer receive recurring commission from this donor.`
            )
            : this.pickLang(
                lang,
                `⚠️ नेटवर्क अपडेट: ${donorName} (${donorMobile}, आपके पार्टनर नेटवर्क में) ने ₹${amount} का अपना मासिक दान बंद कर दिया है।`,
                `⚠️ Network Update: ${donorName} (${donorMobile}, in your partner network) has stopped their monthly donation of ₹${amount}.`
            );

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
        const lang = await this.resolveUserLanguage(payoutRequest?.user);
        const msg = status === 'completed'
            ? this.pickLang(
                lang,
                `✅ ₹${payoutRequest.amount} का आपका भुगतान अनुरोध सफलतापूर्वक पूरा हो गया है।`,
                `✅ Your payout request of ₹${payoutRequest.amount} has been processed successfully.`
            )
            : this.pickLang(
                lang,
                `❌ ₹${payoutRequest.amount} का आपका भुगतान अनुरोध अस्वीकार कर दिया गया। नोट: ${payoutRequest.adminNotes || 'सहायता से संपर्क करें'}`,
                `❌ Your payout request of ₹${payoutRequest.amount} was rejected. Note: ${payoutRequest.adminNotes || 'Contact support'}`
            );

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
        const lang = await this.resolveUserLanguage(user, user?.mobile);
        const checkoutUrl = `${process.env.FRONTEND_URL || 'https://thedharmarth.com'}/checkout/${prescription._id}`;
        const msg = this.pickLang(
            lang,
            `✅ आपका पर्चा सत्यापित हो गया है! अब आप चेकआउट करके अपनी दवाइयाँ ऑर्डर कर सकते हैं।`,
            `✅ Your prescription has been verified! You can now proceed to checkout and order your medicines.`
        );
        const waMsg = this.pickLang(
            lang,
            `✅ आपका पर्चा सत्यापित हो गया है! अब आप यहाँ से चेकआउट करके अपनी दवाइयाँ ऑर्डर कर सकते हैं: ${checkoutUrl}`,
            `✅ Your prescription has been verified! You can now proceed to checkout and order your medicines here: ${checkoutUrl}`
        );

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
     * Specialized: Prescription Order Paid / Placed Alert for Admin
     */
    async notifyOrderPaidAdmin(order, user, io) {
        if (!order) return;
        const shortId = order._id.toString().slice(-6).toUpperCase();
        const custName = order.recipientDetails?.patientName || user?.name || 'Customer';
        const custPhone = order.shippingAddress?.phone || user?.mobile || '';
        const payLabel = order.paymentDetails?.method === 'PARTNER_COD' ? 'Partner COD' : 'Paid';
        const msg = `💰 New Order #${shortId} (${payLabel}: ₹${Number(order.totalAmount || 0).toFixed(2)}) from ${custName}${custPhone ? ` (${custPhone})` : ''}.`;
        return await this.notify({
            userId: null, // For admins
            type: 'ORDER_PAID',
            message: msg,
            referenceId: order._id,
            onModel: 'Order',
            io
        });
    }

    /**
     * Specialized: Order Payment Confirmed (Online / COD / Wallet)
     */
    async notifyOrderPaymentConfirmed(order, user, io) {
        if (!order) return;
        const shortId = order._id.toString().slice(-6).toUpperCase();
        const trackerUrl = `${(process.env.FRONTEND_URL || 'https://thedharmarth.com').replace(/\/$/, '')}/track/${order._id}`;
        const custMobile = order.shippingAddress?.phone || user?.mobile;
        const lang = await this.resolveUserLanguage(user, custMobile);
        const pickupText = order.busPickupType === 'Direct Bus'
            ? this.pickLang(lang, 'सीधे बस से पिकअप', 'Direct Bus Pickup')
            : order.busPickupType === 'Partner Shop'
                ? this.pickLang(
                    lang,
                    `गाँव की पार्टनर दुकान (${order.partnerShop?.shopName || order.shippingAddress?.villageName || 'पार्टनर'})`,
                    `Village Partner Shop (${order.partnerShop?.shopName || order.shippingAddress?.villageName || 'Partner'})`
                )
                : this.pickLang(lang, 'होम डिलीवरी', 'Home Delivery');

        const msg = this.pickLang(
            lang,
            `✅ ऑर्डर #${shortId} का भुगतान सफल रहा! डिलीवरी प्रकार: ${pickupText}। आपकी दवाइयाँ पैक की जा रही हैं।`,
            `✅ Payment successful for Order #${shortId}! Delivery Mode: ${pickupText}. Your medicines are now being processed & packed.`
        );
        const waMsg = this.pickLang(
            lang,
            `नमस्ते ${user?.name || ''}, आपके दवाई ऑर्डर #${shortId} का भुगतान सफल रहा! ✅\nडिलीवरी प्रकार: ${pickupText}\nलाइव ट्रैक करें: ${trackerUrl}`,
            `Hello ${user?.name || ''}, payment successful for Order #${shortId}! ✅\nDelivery Mode: ${pickupText}\nTrack live: ${trackerUrl}`
        );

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
        const rawEta = d.estimatedArrivalTime || 'As per schedule';
        const stop = d.pickupLocation || d.pickupStoppage || order.shippingAddress?.villageName || 'Assigned Stop';

        const custMobile = order.shippingAddress?.phone || user?.mobile;
        const custLang = await this.resolveUserLanguage(user, custMobile);
        const eta = this.formatEtaForLang(rawEta, custLang);
        const custMsg = this.pickLang(
            custLang,
            `🚌 ऑर्डर #${shortId} बस ${busLabel} को सौंप दिया गया है। ड्राइवर: ${driverInfo}। स्टॉप: ${stop}। अनुमानित आगमन: ${eta}।`,
            `🚌 Order #${shortId} assigned to ${busLabel}. Driver: ${driverInfo}. Stop: ${stop}. Expected Arrival: ${eta}.`
        );
        const custWa = this.pickLang(
            custLang,
            `नमस्ते ${user?.name || ''}, आपका ऑर्डर #${shortId} बस ${busLabel} को सौंप दिया गया है। 🚌\nड्राइवर: ${driverInfo}\nपिकअप स्थान: ${stop}\nअनुमानित आगमन: ${eta}`,
            `Hello ${user?.name || ''}, your Order #${shortId} has been assigned to ${busLabel}. 🚌\nDriver: ${driverInfo}\nPickup Stop: ${stop}\nExpected Arrival: ${eta}`
        );

        if (order.busPickupType !== 'Partner Shop') {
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
        }

        if (partnerUser && order.busPickupType === 'Partner Shop') {
            const partnerLang = await this.resolveUserLanguage(partnerUser, partnerUser.mobile);
            const partnerEta = this.formatEtaForLang(rawEta, partnerLang);
            const pMsg = this.pickLang(
                partnerLang,
                `📦 आने वाला पार्सल #${shortId} बस ${busLabel} को सौंपा गया है। स्टॉप: ${stop}, समय: ${partnerEta}। ड्राइवर: ${driverInfo}।`,
                `📦 Incoming Parcel #${shortId} assigned to ${busLabel}. Stop: ${stop}, ETA: ${partnerEta}. Driver: ${driverInfo}.`
            );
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
        const rawEta = d.estimatedArrivalTime || 'As per schedule';
        const stop = d.pickupLocation || d.pickupStoppage || order.shippingAddress?.villageName || 'Assigned Stop';
        const custMobile = order.shippingAddress?.phone || user?.mobile;
        const custLang = await this.resolveUserLanguage(user, custMobile);
        const eta = this.formatEtaForLang(rawEta, custLang);
        const custMsg = this.pickLang(
            custLang,
            `🚚 ऑर्डर #${shortId} अब बस ${busLabel} में रवाना हो चुका है! ड्राइवर: ${driverInfo}। स्टॉप: ${stop}, समय: ${eta}।`,
            `🚚 Order #${shortId} is now IN TRANSIT on ${busLabel}! Driver: ${driverInfo}. Stop: ${stop}, ETA: ${eta}.`
        );
        const custWa = this.pickLang(
            custLang,
            `नमस्ते ${user?.name || ''}, आपकी दवाई बस ${busLabel} में रवाना हो चुकी है! 🚌\nड्राइवर: ${driverInfo}\nपिकअप स्थान: ${stop}\nअनुमानित आगमन: ${eta}`,
            `Hello ${user?.name || ''}, your Order #${shortId} is now IN TRANSIT on ${busLabel}! 🚌\nDriver: ${driverInfo}\nPickup Stop: ${stop}\nExpected Arrival: ${eta}`
        );

        if (order.busPickupType !== 'Partner Shop') {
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
        }

        if (partnerUser && order.busPickupType === 'Partner Shop') {
            const codDue = Number(order.partnerShop?.amountToCollectFromCustomer) || 0;
            const partnerLang = await this.resolveUserLanguage(partnerUser, partnerUser.mobile);
            const partnerEta = this.formatEtaForLang(rawEta, partnerLang);
            const pMsg = this.pickLang(
                partnerLang,
                `🚌 पार्सल #${shortId} बस ${busLabel} में रवाना हो चुका है। ड्राइवर: ${driverInfo}। स्टॉप: ${stop}, समय: ${partnerEta}। ग्राहक से लेने योग्य नकद: ₹${codDue}। बस आने पर कृपया रसीद कन्फर्म करें।`,
                `🚌 Parcel #${shortId} is IN TRANSIT on ${busLabel}. Driver: ${driverInfo}. Stop: ${stop}, ETA: ${partnerEta}. COD to collect: ₹${codDue}. Please confirm receipt when bus arrives.`
            );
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
        const rawEta = d.estimatedArrivalTime || 'Updated';
        const stamp = d.scheduleUpdatedAt ? new Date(d.scheduleUpdatedAt).getTime() : Date.now();

        const custMobile = order.shippingAddress?.phone || user?.mobile;
        const custLang = await this.resolveUserLanguage(user, custMobile);
        const eta = this.formatEtaForLang(rawEta, custLang);
        const custMsg = this.pickLang(
            custLang,
            `⏰ ऑर्डर #${shortId} (${d.busNumber || 'बस'}) का समय अपडेट: ${d.delayMinutes > 0 ? `देरी: ${d.delayMinutes} मिनट। ` : ''}नया समय: ${eta}। ${d.scheduleNote ? `नोट: ${d.scheduleNote}। ` : ''}ड्राइवर: ${d.driverName || ''} (${d.conductorNumber || 'N/A'})।`,
            `⏰ Bus Schedule Update for Order #${shortId} (${d.busNumber || 'Bus'}): ${delayText}New ETA: ${eta}. ${noteText}Driver: ${d.driverName || ''} (${d.conductorNumber || 'N/A'}).`
        );

        if (order.busPickupType !== 'Partner Shop') {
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
        }

        if (partnerUser && order.busPickupType === 'Partner Shop') {
            const partnerLang = await this.resolveUserLanguage(partnerUser, partnerUser.mobile);
            const partnerEta = this.formatEtaForLang(rawEta, partnerLang);
            const pMsg = this.pickLang(
                partnerLang,
                `⏰ ऑर्डर #${shortId} (${d.busNumber || 'बस'}) का समय अपडेट: ${d.delayMinutes > 0 ? `देरी: ${d.delayMinutes} मिनट। ` : ''}नया समय: ${partnerEta}। ${d.scheduleNote ? `नोट: ${d.scheduleNote}। ` : ''}ड्राइवर: ${d.driverName || ''} (${d.conductorNumber || 'N/A'})।`,
                `⏰ Bus Schedule Update for Order #${shortId} (${d.busNumber || 'Bus'}): ${delayText}New ETA: ${partnerEta}. ${noteText}Driver: ${d.driverName || ''} (${d.conductorNumber || 'N/A'}).`
            );
            await this.notify({
                userId: partnerUser._id,
                type: 'BUS_SCHEDULE_UPDATE',
                message: pMsg,
                whatsappMessage: pMsg,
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
        const custLang = await this.resolveUserLanguage(user, custMobile);

        if (order.busPickupType === 'Direct Bus') {
            const codDue = Number(order.partnerShop?.amountToCollectFromCustomer) || 0;
            const codText = codDue > 0 ? ` Amount to pay: ₹${codDue}.` : ' Paid Online.';
            const msg = this.pickLang(
                custLang,
                `🚌 आपकी बस ${busLabel} ${stop} पर पहुँच चुकी है / तैयार है! कृपया सीधे ड्राइवर (${driverInfo}) से पार्सल प्राप्त करें।${codDue > 0 ? ` देय राशि: ₹${codDue}` : ' भुगतान: पूर्ण'}`,
                `🚌 Your bus ${busLabel} has arrived / is ready at ${stop}! Please collect directly from Driver: ${driverInfo}.${codText}`
            );
            const waMsg = this.pickLang(
                custLang,
                `नमस्ते ${user?.name || ''}, आपकी बस ${busLabel} ${stop} पर पहुँच रही है / पिकअप के लिए तैयार है! 🚌\nकृपया सीधे बस ड्राइवर से अपनी दवाई प्राप्त करें।${codDue > 0 ? `\nदेय राशि: ₹${codDue}` : ''}\nड्राइवर: ${driverInfo}\nट्रैक करें: ${trackerUrl}`,
                `Hello ${user?.name || ''}, your bus ${busLabel} has arrived / is ready at ${stop}! 🚌\nPlease collect your medicine directly from the bus driver.${codDue > 0 ? `\nAmount to pay: ₹${codDue}` : ''}\nDriver: ${driverInfo}\nTrack live: ${trackerUrl}`
            );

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
            if (order.busPickupType !== 'Partner Shop') {
                const shopName = order.partnerShop?.shopName || this.pickLang(custLang, 'गाँव की पार्टनर दुकान', 'Village Partner Shop');
                const custMsg = this.pickLang(
                    custLang,
                    `📍 ऑर्डर #${shortId} के लिए बस ${busLabel} ${stop} पर पहुँच चुकी है। पार्सल ${shopName} को सौंपा जा रहा है। दुकान पर पहुँचने के बाद आपको पिकअप OTP मिलेगा।`,
                    `📍 Bus ${busLabel} has reached ${stop} for Order #${shortId}. Parcel is being handed over to ${shopName}. You will get your Pickup OTP once received at the shop.`
                );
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
            }

            if (partnerUser) {
                const partnerLang = await this.resolveUserLanguage(partnerUser, partnerUser.mobile);
                const pMsg = this.pickLang(
                    partnerLang,
                    `🔔 बस ${busLabel} ऑर्डर #${shortId} लेकर ${stop} पर पहुँच चुकी है! ड्राइवर: ${driverInfo}। कृपया पार्सल प्राप्त करें और अपने पार्टनर डैशबोर्ड में कन्फर्म करें।`,
                    `🔔 Bus ${busLabel} has arrived at ${stop} with Order #${shortId}! Driver: ${driverInfo}. Please collect the parcel and confirm receipt in your Partner Console.`
                );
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
    async notifyOrderArrivedAtPartnerShop(order, user, partner, io, options = {}) {
        const trackerUrl = `${(process.env.FRONTEND_URL || 'https://thedharmarth.com').replace(/\/$/, '')}/track/${order._id}`;
        const custMobile = order.recipientDetails?.patientPhone || order.shippingAddress?.phone || user?.mobile;
        const lang = await this.resolveUserLanguage(user, custMobile);
        const shopName = order.partnerShop?.shopName || partner?.assignedShopName || partner?.name || this.pickLang(lang, 'गाँव की पार्टनर दुकान', 'Village Partner Shop');
        const otp = order.partnerShop?.pickupOtp
            ? this.pickLang(lang, `पिकअप OTP: ${order.partnerShop.pickupOtp}`, `Pickup OTP: ${order.partnerShop.pickupOtp}`)
            : '';
        const codAmount = Number(order.partnerShop?.amountToCollectFromCustomer) || Number(order.advancePaymentDetails?.balanceDue) || (order.paymentDetails?.method === 'PARTNER_COD' ? Number(order.totalAmount) : 0);
        const codMsg = codAmount > 0
            ? this.pickLang(lang, `नकद राशि देय: ₹${codAmount}`, `Cash Due: ₹${codAmount}`)
            : this.pickLang(lang, `भुगतान: पूर्ण`, `Payment: Paid`);
        
        const msg = this.pickLang(
            lang,
            `🏪 आपकी दवाई ${shopName} पर पहुँच चुकी है! ${otp}. ${codMsg}. कृपया दुकान से प्राप्त करें।`,
            `🏪 Your medicine has arrived at ${shopName}! ${otp}. ${codMsg}. Please collect it from the shop.`
        );
        const waMsg = this.pickLang(
            lang,
            `${msg} लाइव स्टेटस: ${trackerUrl}`,
            `${msg} Track live: ${trackerUrl}`
        );

        return await this.notify({
            userId: user?._id || null,
            type: 'ORDER_ARRIVED_AT_PARTNER_SHOP',
            message: msg,
            whatsappMessage: waMsg,
            referenceId: order._id,
            onModel: 'Order',
            whatsapp: custMobile,
            dedupKey: options.forceResend ? `order_${order._id}_arrived_partner_shop_resend_${Date.now()}` : `order_${order._id}_arrived_partner_shop`,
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
        const lang = await this.resolveUserLanguage(user, custMobile);
        const msg = this.pickLang(
            lang,
            `🎉 ऑर्डर #${shortId} सफलतापूर्वक डिलीवर और OTP द्वारा सत्यापित हो गया है! The Dharmarth Medical Foundation चुनने के लिए धन्यवाद।`,
            `🎉 Order #${shortId} has been delivered & verified via OTP! Thank you for choosing The Dharmarth Medical Foundation.`
        );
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
