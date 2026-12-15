const Order = require('../models/Order');
const { syncOrderDelhiveryStatus, getDelhiveryConfig } = require('../services/delhiveryService');

let delhiverySyncInterval = null;
let isRunning = false;

/**
 * Periodically syncs active Home Delivery (Delhivery) orders so order statuses
 * and customer In-App / WhatsApp notifications stay up to date in the background.
 */
async function processDelhiveryTrackingUpdates(io = null) {
    if (isRunning) return { processed: 0, skipped: true };
    const cfg = getDelhiveryConfig();
    if (!cfg.token) return { processed: 0, skipped: true };

    isRunning = true;
    let updatedCount = 0;
    try {
        const orders = await Order.find({
            deliveryMode: 'Home Delivery',
            status: { $nin: ['Delivered', 'Cancelled'] },
            'delhiveryDetails.waybill': { $exists: true, $ne: '' }
        }).populate('user', 'name mobile email');

        for (const order of orders) {
            try {
                const res = await syncOrderDelhiveryStatus(order, {
                    io,
                    minIntervalMs: 10 * 60 * 1000
                });
                if (res.statusChanged) updatedCount += 1;
            } catch (err) {
                console.error(`[DELHIVERY SYNC JOB] Failed for order ${order._id}:`, err?.message || err);
            }
        }
    } catch (error) {
        console.error('[DELHIVERY SYNC JOB] Error:', error?.message || error);
    } finally {
        isRunning = false;
    }

    return { processed: updatedCount, skipped: false };
}

function initDelhiverySyncJob(io = null, intervalMs = 15 * 60 * 1000) {
    if (delhiverySyncInterval) return;
    console.log(`[DELHIVERY SYNC JOB] Started with ${intervalMs}ms interval`);
    delhiverySyncInterval = setInterval(() => {
        processDelhiveryTrackingUpdates(io).catch(() => {});
    }, intervalMs);
}

module.exports = {
    processDelhiveryTrackingUpdates,
    initDelhiverySyncJob
};
