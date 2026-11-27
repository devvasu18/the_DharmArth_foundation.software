require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const mongoose = require('mongoose');
const axios = require('axios');
const MargDecryption = require('../src/utils/margDecryption');
const margService = require('../src/services/marg.service');

async function backfill() {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('[Backfill] Connected to MongoDB.');

    const companyCode = process.env.MARG_COMPANY_CODE;
    const margId = String(process.env.MARG_ID);
    const decryptionKey = process.env.MARG_DECRYPTION_KEY;
    const masterUrl = process.env.MARG_MASTER_URL || 'https://corporate.margerp.com/api/eOnlineData/MargMST2017';

    const sinceArg = process.argv.find(a => a.startsWith('--since='));
    const sinceDatetime = sinceArg ? sinceArg.replace('--since=', '') : '2026-11-01 00:00:00';
    console.log(`[Backfill] Using Datetime="${sinceDatetime}"`);

    let currentIndex = '0';
    let page = 1;
    let totalUpdated = 0;
    const seenIndices = new Set();

    while (true) {
        if (seenIndices.has(currentIndex)) {
            console.log(`[Backfill] Index ${currentIndex} already seen. Stopping.`);
            break;
        }
        seenIndices.add(currentIndex);

        console.log(`[Backfill] Fetching page ${page} (index=${currentIndex})...`);
        const res = await axios.post(masterUrl, {
            CompanyCode: companyCode,
            MargID: margId,
            Datetime: sinceDatetime,
            index: String(currentIndex)
        }, {
            timeout: 600000,
            headers: { 'Content-Type': 'application/json' }
        });

        const decrypted = MargDecryption.decrypt(res.data, decryptionKey);
        if (!decrypted) {
            console.log('[Backfill] Empty or undecryptable response. Raw preview:', String(res.data || '').slice(0, 200));
            break;
        }

        const details = decrypted.Details || decrypted;
        const proN = Array.isArray(details.pro_N) ? details.pro_N : [];
        const proU = Array.isArray(details.pro_U) ? details.pro_U : [];

        if (proN.length > 0) {
            await margService.upsertProducts(proN);
            totalUpdated += proN.length;
        }
        if (proU.length > 0) {
            await margService.upsertProducts(proU);
            totalUpdated += proU.length;
        }

        console.log(`[Backfill] Page ${page}: pro_N=${proN.length}, pro_U=${proU.length}, nextIndex=${details.Index}, totalProcessed=${totalUpdated}`);

        const nextIdx = details.Index !== undefined && details.Index !== null ? String(details.Index).trim() : '';
        if (!nextIdx || nextIdx === '0' || nextIdx === '500000' || (proN.length === 0 && proU.length === 0)) {
            console.log('[Backfill] Reached end of catalog.');
            break;
        }

        currentIndex = nextIdx;
        page++;
    }

    console.log(`[Backfill] Done! Total products updated: ${totalUpdated}`);
    await mongoose.disconnect();
    process.exit(0);
}

backfill().catch(err => {
    console.error('[Backfill] Error:', err.message);
    process.exit(1);
});
