const cron = require('node-cron');
const margService = require('../services/marg.service');
const MargErpService = require('../services/margErpService');

/**
 * MARG ERP Sync Job
 * Runs every 10 minutes
 */
const initMargSyncJob = (io = null) => {
    console.log('[JOBS] Initializing MARG ERP Sync Job (Every 10 mins)');
    
    cron.schedule('*/10 * * * *', async () => {
        console.log('[JOBS] Running scheduled MARG Master Sync...');
        try {
            await margService.sync();
        } catch (error) {
            console.error('[JOBS] MARG Sync Job Failed:', error.message);
        }

        // Auto-detect restock arrival for pending advance orders
        try {
            const restockRes = await MargErpService.detectRestockedAdvanceOrders(io);
            if (restockRes.restockedOrderIds.length > 0) {
                console.log(`[JOBS] Auto-detected restock for ${restockRes.restockedOrderIds.length} advance order(s).`);
            }
        } catch (error) {
            console.error('[JOBS] Restock Auto-Detection Failed:', error.message);
        }

        // Also poll dispatch status for active orders
        try {
            await margService.syncDispatchStatus();
        } catch (error) {
            console.error('[JOBS] MARG Dispatch Status Sync Failed:', error.message);
        }
    });
};

module.exports = { initMargSyncJob };
