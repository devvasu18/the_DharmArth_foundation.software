const Order = require('../models/Order');
const User = require('../models/User');
const notificationService = require('../services/notificationService');

let busJobInterval = null;
let isRunning = false;

/**
 * Checks all 'In Transit' bus delivery orders and automatically updates status
 * after 10-20 minutes (configurable per order via autoStatusDelayMinutes, default 15)
 * of the bus departure time, notifying customer & village partner.
 */
async function processBusTransitAutoUpdates(io = null, now = new Date()) {
    if (isRunning) return { processed: 0, skipped: true };
    isRunning = true;

    let updatedCount = 0;
    try {
        const orders = await Order.find({
            status: 'In Transit',
            deliveryMode: { $ne: 'Home Delivery' },
            'dispatchDetails.reachedNotifiedAt': null
        }).populate('user', 'name mobile email');

        for (const order of orders) {
            const depTime = order.dispatchDetails?.actualDepartureTime || order.dispatchDetails?.dispatchedAt;
            if (!depTime) continue;

            const autoDelayMins = Number(order.dispatchDetails?.autoStatusDelayMinutes) || 15;
            const scheduleDelayMins = Number(order.dispatchDetails?.delayMinutes) || 0;
            const triggerAtMs = new Date(depTime).getTime() + (autoDelayMins + scheduleDelayMins) * 60 * 1000;

            if (now.getTime() < triggerAtMs) continue;

            const isDirect = order.busPickupType === 'Direct Bus';
            if (!order.dispatchDetails) order.dispatchDetails = {};

            const nextStatus = isDirect ? 'Ready for Direct Bus Pickup' : 'Reached Destination';
            order.status = nextStatus;
            order.dispatchDetails.reachedNotifiedAt = now;
            order.statusHistory.push({
                status: nextStatus,
                updatedAt: now,
                note: `Auto-updated ${autoDelayMins} mins after bus departure.${scheduleDelayMins > 0 ? ` (Includes ${scheduleDelayMins}m schedule delay)` : ''}`
            });

            await order.save();
            updatedCount += 1;

            try {
                const partnerUser = !isDirect && order.partnerShop?.partnerId
                    ? await User.findById(order.partnerShop.partnerId).select('_id name mobile')
                    : null;
                await notificationService.notifyOrderReachedOrReady(order, order.user, partnerUser, io);
            } catch (notifErr) {
                console.error(`[BUS DELIVERY JOB] Notification error for order ${order._id}:`, notifErr?.message || notifErr);
            }
        }
    } catch (error) {
        console.error('[BUS DELIVERY JOB] Error:', error?.message || error);
    } finally {
        isRunning = false;
    }

    return { processed: updatedCount, skipped: false };
}

function initBusDeliveryJob(io = null, intervalMs = 60000) {
    if (busJobInterval) return;
    console.log(`[BUS DELIVERY JOB] Started with ${intervalMs}ms interval`);
    busJobInterval = setInterval(() => {
        processBusTransitAutoUpdates(io).catch(() => {});
    }, intervalMs);
}

module.exports = {
    processBusTransitAutoUpdates,
    initBusDeliveryJob
};
