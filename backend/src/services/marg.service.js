const axios = require('axios');
const MargSyncStatus = require('../models/MargSyncStatus');
const MargProduct = require('../models/MargProduct');
const MargParty = require('../models/MargParty');
const MargDecryption = require('../utils/margDecryption');

class MargService {
    constructor() {
        this.companyCode = process.env.MARG_COMPANY_CODE || 'TESTCOMPANY';
        this.margId = process.env.MARG_ID || '230965';
        this.decryptionKey = process.env.MARG_DECRYPTION_KEY || 'CJ4IJ1O85Q7Y';
        this.masterUrl = process.env.MARG_MASTER_URL || 'https://corporate.margerp.com/api/eOnlineData/MargMST2017';
        this.orderUrl = process.env.MARG_ORDER_URL || 'https://corporate.margerp.com/api/eOnlineData/InsertOrderDetailB2C';
        this.dispatchUrl = process.env.MARG_DISPATCH_URL || 'https://corporate.margerp.com/api/eOnlineData/LiveOrderDispatchStatus2017';
    }

    /**
     * Main Master Catalog Sync Orchestrator (Products, Stock, Companies, Parties)
     * Calls MargMST2017 with CompanyCode, MargID, Datetime, index
     */
    async sync() {
        let status = await MargSyncStatus.findOne();
        if (!status) {
            status = await MargSyncStatus.create({ syncStatus: 'Idle' });
        }

        if (status.syncStatus === 'In Progress') {
            const staleMs = 15 * 60 * 1000;
            const lastUpdated = status.updatedAt ? new Date(status.updatedAt).getTime() : 0;
            if (Date.now() - lastUpdated < staleMs) {
                console.log('[MARG] Sync already in progress, skipping...');
                return { message: 'Sync already in progress' };
            }
            console.warn('[MARG] Stale "In Progress" lock detected (>15m). Resetting and continuing...');
        }

        try {
            status.syncStatus = 'In Progress';
            status.lastError = null;
            await status.save();

            console.log(`[MARG] Starting sync process with MARG ID: ${this.margId}, Company: ${this.companyCode}...`);

            // Subtract a 2-minute overlap so edits delayed in MARG Desktop -> Cloud upload are never skipped
            const queryFromDate = status.lastSyncDatetime
                ? new Date(new Date(status.lastSyncDatetime).getTime() - 2 * 60 * 1000)
                : null;

            const payload = {
                CompanyCode: this.companyCode,
                MargID: String(this.margId),
                Datetime: queryFromDate ? this.formatDate(queryFromDate) : '',
                index: String(status.lastIndex || 0)
            };

            const response = await axios.post(this.masterUrl, payload, {
                timeout: 60000,
                headers: { 'Content-Type': 'application/json' }
            });

            if (!response.data) {
                throw new Error('Empty response received from MARG Master API');
            }

            // Decrypt response using AES-128-CBC + Raw Deflate
            const decrypted = MargDecryption.decrypt(response.data, this.decryptionKey);
            if (!decrypted) {
                throw new Error('Failed to decrypt MARG Master response. Check decryption key and network payload.');
            }

            const details = decrypted.Details || decrypted;
            const results = await this.processMasterData(details);

            // Update sync record (MARG returns Index=500000 as end-of-feed sentinel)
            status.lastSyncDatetime = new Date();
            if (details.Index !== undefined && details.Index !== null && Number(details.Index) !== 500000) {
                status.lastIndex = Number(details.Index);
            } else {
                status.lastIndex = 0;
            }
            status.totalRecords = (status.totalRecords || 0) + results.total;
            status.syncStatus = 'Completed';
            status.lastSyncedAt = new Date();
            await status.save();

            console.log(`[MARG] Sync completed successfully. Processed ${results.total} records.`);
            return { success: true, ...results };
        } catch (error) {
            console.error('[MARG] Sync Error:', error.message);
            status.syncStatus = 'Failed';
            status.lastError = error.message;
            await status.save();
            throw error;
        }
    }

    /**
     * Ingests parsed catalog data: pro_N, pro_U, pro_S, pro_R, Party
     */
    async processMasterData(details) {
        let total = 0;

        // 1. Process New Products (pro_N)
        if (Array.isArray(details.pro_N) && details.pro_N.length > 0) {
            console.log(`[MARG] Ingesting ${details.pro_N.length} new products (pro_N)...`);
            await this.upsertProducts(details.pro_N);
            total += details.pro_N.length;
        }

        // 2. Process Updated Products (pro_U)
        if (Array.isArray(details.pro_U) && details.pro_U.length > 0) {
            console.log(`[MARG] Updating ${details.pro_U.length} products (pro_U)...`);
            await this.upsertProducts(details.pro_U);
            total += details.pro_U.length;
        }

        // 3. Process Stock Updates (pro_S)
        if (Array.isArray(details.pro_S) && details.pro_S.length > 0) {
            console.log(`[MARG] Updating stock for ${details.pro_S.length} products (pro_S)...`);
            await this.updateStockOnly(details.pro_S);
            total += details.pro_S.length;
        }

        // 4. Process Rate / Price Updates (pro_R)
        if (Array.isArray(details.pro_R) && details.pro_R.length > 0) {
            console.log(`[MARG] Updating rates for ${details.pro_R.length} products (pro_R)...`);
            await this.updateRateOnly(details.pro_R);
            total += details.pro_R.length;
        }

        // 5. Process Parties / Customers (Party)
        if (Array.isArray(details.Party) && details.Party.length > 0) {
            console.log(`[MARG] Ingesting ${details.Party.length} parties...`);
            await this.upsertParties(details.Party);
            total += details.Party.length;
        }

        return { total };
    }

    extractBaseCode(rawCode) {
        const str = String(rawCode || '').trim();
        const dashIdx = str.indexOf('-');
        return dashIdx > 0 ? str.slice(0, dashIdx).trim() : str;
    }

    stripBatchSuffix(rawName) {
        return String(rawName || '').replace(/\s*\[[^\]]*\]$/, '').trim();
    }

    async upsertProducts(productList) {
        const ops = productList.map(p => {
            const itemCode = String(p.code || p.Code || p.ProductCode || '').trim();
            const rawName = String(p.name || p.Name || '').trim();
            const itemName = this.stripBatchSuffix(rawName);
            if (!itemCode || !itemName) return null;
            const baseCode = this.extractBaseCode(itemCode);

            const rawRemarks = String(p.remarks || '').trim();
            const remParts = rawRemarks ? rawRemarks.split(';') : [];
            const packName = (remParts[18] || '').trim();
            const discountPct = Number(remParts[19] || p.Discount || p.Dis1 || 0) || 0;
            const sgstPct = Number(remParts[1] || 0) || 0;
            const cgstPct = Number(remParts[14] || remParts[1] || 0) || 0;
            const convFromRemarks = Number(remParts[5] || 0) || 0;
            const packConversion = Number(p.Conversion) > 0
                ? Number(p.Conversion)
                : (Number(p.Pack) > 0 ? Number(p.Pack) : (convFromRemarks > 0 ? convFromRemarks : 1));

            return {
                updateOne: {
                    filter: { Code: itemCode },
                    update: {
                        $set: {
                            Code: itemCode,
                            BaseCode: baseCode,
                            Name: itemName,
                            PID: Number(p.rid || p.PID || 0),
                            Company: String(p.company || p.Company || '').trim(),
                            Stock: Number(p.stock || p.Stock || 0),
                            MRP: Number(p.MRP || 0),
                            Rate: Number(p.Rate || 0),
                            PRate: Number(p.PRate || 0),
                            Batch: String(p.curbatch || p.CurBatch || '').trim(),
                            Expiry: String(p.exp || p.Exp || '').trim(),
                            Pack: packConversion,
                            PackName: packName,
                            Discount: discountPct,
                            SGST: sgstPct,
                            CGST: cgstPct,
                            Remarks: rawRemarks,
                            Salt: String(p.Salt || '').trim(),
                            CatCode: String(p.catcode || p.CatCode || '').trim(),
                            GCode: String(p.gcode || p.GCode || '').trim(),
                            Is_Deleted: p.Is_Deleted === '1' || p.Is_Deleted === 1,
                            CompanyID: Number(this.margId || 0)
                        }
                    },
                    upsert: true
                }
            };
        }).filter(Boolean);

        if (ops.length > 0) {
            await MargProduct.bulkWrite(ops, { ordered: false });
            const restockedCodes = productList
                .filter(p => Number(p.stock || p.Stock || 0) > 0)
                .map(p => String(p.code || p.Code || p.ProductCode || '').trim())
                .filter(Boolean);
            if (restockedCodes.length > 0) {
                this.checkAndNotifyRestockedAdvanceOrders(restockedCodes).catch(err =>
                    console.error('[MARG] Restock notification check failed:', err.message)
                );
            }
        }
    }

    async updateStockOnly(stockList) {
        const ops = stockList.map(s => {
            const code = String(s.Code || s.code || '').trim();
            if (!code) return null;
            return {
                updateOne: {
                    filter: { Code: code },
                    update: {
                        $set: { Stock: Number(s.Stock || s.stock || 0) }
                    }
                }
            };
        }).filter(Boolean);

        if (ops.length > 0) {
            await MargProduct.bulkWrite(ops, { ordered: false });
            const restockedCodes = stockList
                .filter(s => Number(s.Stock || s.stock || 0) > 0)
                .map(s => String(s.Code || s.code || '').trim())
                .filter(Boolean);
            if (restockedCodes.length > 0) {
                this.checkAndNotifyRestockedAdvanceOrders(restockedCodes).catch(err =>
                    console.error('[MARG] Restock notification check failed:', err.message)
                );
            }
        }
    }

    /**
     * Check if any Advance Paid orders have Shortlisted items that just came back in stock.
     * Recalculates revised price/balance if MRP changed, notifies Admin and sends WhatsApp link to Customer.
     */
    async checkAndNotifyRestockedAdvanceOrders(restockedCodes = []) {
        if (!restockedCodes.length) return;

        const Order = require('../models/Order');
        const User = require('../models/User');
        const Notification = require('../models/Notification');
        const whatsappService = require('./whatsappService');

        const restockedBaseCodes = [...new Set(restockedCodes.map(c => this.extractBaseCode(c)).filter(Boolean))];
        const restockedRegexes = restockedBaseCodes.map(bc => new RegExp(`^${bc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(-|$)`));

        const waitingOrders = await Order.find({
            'advancePaymentDetails.isAdvanceOrder': true,
            status: 'Advance Paid',
            'advancePaymentDetails.restockedNotifiedAt': { $in: [null, undefined] },
            items: {
                $elemMatch: {
                    fulfillmentStatus: 'Shortlisted',
                    $or: [
                        { margPID: { $in: restockedCodes } },
                        ...(restockedRegexes.length ? [{ margPID: { $in: restockedRegexes } }] : [])
                    ]
                }
            }
        }).populate('user', 'name mobile');

        if (!waitingOrders.length) return;

        const frontendUrl = (process.env.FRONTEND_URL || 'https://www.thedharmarth.com').replace(/\/$/, '');
        const admins = await User.find({
            $or: [{ role: 'Admin' }, { roles: 'Admin' }]
        }).select('_id').lean();

        for (const order of waitingOrders) {
            let anyItemRestocked = false;
            let newItemsTotal = 0;

            for (const item of order.items || []) {
                const itemBase = item.margPID ? this.extractBaseCode(item.margPID) : '';
                const isItemRestocked = item.fulfillmentStatus === 'Shortlisted' && item.margPID && (
                    restockedCodes.includes(String(item.margPID)) ||
                    restockedBaseCodes.includes(itemBase)
                );
                if (isItemRestocked) {
                    const prod = await MargProduct.findOne({
                        Stock: { $gt: 0 },
                        $or: [
                            { Code: String(item.margPID) },
                            { BaseCode: itemBase }
                        ]
                    }).sort({ Stock: -1 }).lean();
                    if (prod && Number(prod.Stock) > 0) {
                        anyItemRestocked = true;
                        item.margPID = prod.Code;
                        if (prod.Batch) item.margBatch = prod.Batch;
                        const packSize = Number(item.margPack) || Number(prod.Pack) || 1;
                        // Unit 2nd: MARG already sends exact strip/pack MRP from the latest in-stock batch
                        const newMrpPerStrip = Number(prod.MRP) || 0;
                        if (newMrpPerStrip > 0) {
                            const strips = Number(item.strips) || 0;
                            const looseTabs = Number(item.looseTabs) || 0;
                            const stripEq = packSize > 1 && (strips > 0 || looseTabs > 0)
                                ? (strips + looseTabs / packSize)
                                : (Number(item.quantity) || 1);
                            const disPct = Number(item.discountPercent) || Number(prod.Discount) || 0;
                            const newPrice = Number((stripEq * newMrpPerStrip * (1 - disPct / 100)).toFixed(2));
                            item.mrpPerStrip = newMrpPerStrip;
                            item.price = newPrice;
                        }
                    }
                }
                newItemsTotal += Number(item.price) || 0;
            }

            if (!anyItemRestocked) continue;

            const fees = (Number(order.financials?.platformFee) || 0) + (Number(order.financials?.deliveryCharge) || 0);
            const revisedTotal = Number((newItemsTotal + fees).toFixed(2));
            const advancePaid = Number(order.advancePaymentDetails?.advanceAmountPaid) || 0;
            const balanceDue = Number(Math.max(0, revisedTotal - advancePaid).toFixed(2));

            order.totalAmount = revisedTotal;
            if (order.financials) order.financials.subtotal = Number(newItemsTotal.toFixed(2));
            order.advancePaymentDetails.revisedTotalOnArrival = revisedTotal;
            order.advancePaymentDetails.balanceDue = balanceDue;
            order.advancePaymentDetails.restockedAt = new Date();
            order.advancePaymentDetails.restockedNotifiedAt = new Date();
            order.statusHistory.push({
                status: order.status,
                note: `Out-of-stock item restocked in MARG. Revised total: ₹${revisedTotal}, Pending balance: ₹${balanceDue}.`
            });
            await order.save();

            const shortId = order._id.toString().slice(-6).toUpperCase();
            const payLink = `${frontendUrl}/track/${order._id}`;

            // 1. Notify Admins in-app
            for (const adm of admins) {
                await Notification.create({
                    type: 'RESTOCK_ALERT',
                    user: adm._id,
                    message: `Restock Alert: Advance Order #${shortId} (${order.user?.name || 'Customer'}) item is back in stock! Pending balance: ₹${balanceDue}.`,
                    referenceId: order._id,
                    onModel: 'Order'
                });
            }

            // 2. Notify Customer via WhatsApp with pending amount & payment link
            const custMobile = order.shippingAddress?.phone || order.user?.mobile;
            if (custMobile) {
                const msg = `नमस्ते ${order.user?.name || ''}, आपके ऑर्डर #${shortId} की आउट-ऑफ़-स्टॉक दवाई अब स्टॉक में आ गई है! कृपया शेष राशि ₹${balanceDue.toFixed(2)} का भुगतान पूरा करें ताकि आपका ऑर्डर पैक होकर डिलीवर हो सके:\n${payLink}\n\nGood news! Your out-of-stock medicine for Order #${shortId} is now back in stock. Please complete your pending balance of ₹${balanceDue.toFixed(2)} using this link: ${payLink}`;
                await whatsappService.sendMessage(custMobile, msg, { type: 'restock_balance_due', orderId: order._id });
            }
        }
    }

    async updateRateOnly(rateList) {
        const ops = rateList.map(r => {
            const code = String(r.Code || r.code || '').trim();
            if (!code) return null;
            return {
                updateOne: {
                    filter: { Code: code },
                    update: {
                        $set: {
                            MRP: Number(r.MRP || 0),
                            Rate: Number(r.Rate || 0),
                            PRate: Number(r.PRate || 0)
                        }
                    }
                }
            };
        }).filter(Boolean);

        if (ops.length > 0) {
            await MargProduct.bulkWrite(ops, { ordered: false });
        }
    }

    async upsertParties(partyList) {
        const ops = partyList.map(party => {
            const code = String(party.Code || party.CID || '').trim();
            if (!code) return null;
            return {
                updateOne: {
                    filter: { CID: code },
                    update: {
                        $set: {
                            CID: code,
                            ParNam: String(party.Name || party.ParNam || '').trim(),
                            Area: String(party.Area || '').trim(),
                            Phone1: String(party.Phone1 || '').trim(),
                            Credit: Number(party.Balance || 0),
                            CompanyID: Number(this.margId || 0)
                        }
                    },
                    upsert: true
                }
            };
        }).filter(Boolean);

        if (ops.length > 0) {
            await MargParty.bulkWrite(ops, { ordered: false });
        }
    }

    /**
     * Poll MARG for sales order bill generation & dispatch status
     */
    async syncDispatchStatus(salesmanId = '001') {
        try {
            const payload = {
                CompanyCode: this.companyCode,
                MargID: String(this.margId),
                SalesmanID: String(salesmanId),
                Type: 'S',
                Datetime: '',
                index: '0'
            };

            const response = await axios.post(this.dispatchUrl, payload, {
                timeout: 30000,
                headers: { 'Content-Type': 'application/json' }
            });

            if (!response.data) return null;
            const decrypted = MargDecryption.decrypt(response.data, this.decryptionKey);
            if (!decrypted) return null;

            const Order = require('../models/Order');
            const orderMains = decrypted['Order Main'] || decrypted.OrderMain || [];

            for (const item of orderMains) {
                if (!item['OrderNo.'] && !item.OrderNo) continue;
                const orderNo = String(item['OrderNo.'] || item.OrderNo).trim();

                const updateFields = {
                    'margOrderDetails.lastSyncedAt': new Date()
                };

                if (item.Vcn) updateFields['margOrderDetails.billNo'] = item.Vcn;
                if (item.Dt) updateFields['margOrderDetails.billDate'] = new Date(item.Dt);
                if (item.Amount) updateFields['margOrderDetails.billAmount'] = Number(item.Amount);

                await Order.updateMany(
                    { 'margOrderDetails.margOrderNo': orderNo },
                    { $set: updateFields }
                );
            }

            return decrypted;
        } catch (err) {
            console.error('[MARG] Dispatch status sync failed:', err.message);
            return null;
        }
    }

    formatDate(date) {
        // MARG ERP servers expect IST (UTC+5:30) formatted as YYYY-MM-DD HH:mm:ss
        const d = date instanceof Date ? date : new Date(date);
        if (isNaN(d.getTime())) return '';
        const istDate = new Date(d.getTime() + 19800000);
        return istDate.toISOString().replace('T', ' ').substring(0, 19);
    }
}

module.exports = new MargService();
