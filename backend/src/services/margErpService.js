const axios = require('axios');
const Medicine = require('../models/Medicine');
const MargProduct = require('../models/MargProduct');
const Order = require('../models/Order');

/**
 * MARG ERP Integration Service
 * Handles live stock/price checking and B2C Order Injection (InsertOrderDetailB2C)
 */
class MargErpService {
    /**
     * Check stock and price for a list of medicines from MargProduct catalog
     * @param {Array} items - [{ name: string, quantity: number, price?: number }]
     * @returns {Promise<Array>} - Verified items with prices and availability
     */
    static async checkStockAndPrice(items) {
        const verifiedItems = [];

        for (const item of items) {
            // 1. If pharmacist has already explicitly provided a price and availability
            if (item.price && !isNaN(item.price) && item.price > 0 && item.isAvailable !== undefined) {
                verifiedItems.push({
                    medicineName: item.medicineName || item.name,
                    price: Number(item.price),
                    mrp: Number(item.price) * 1.1,
                    batchNumber: item.margBatch || `BAT${Math.floor(Math.random() * 90000) + 10000}`,
                    expiryDate: item.margExpiry || '12/2027',
                    isAvailable: item.isAvailable,
                    stock: item.quantity || 1,
                    dosage: item.dosage,
                    frequency: item.frequency,
                    time: item.time,
                    foodRelation: item.foodRelation,
                    intakeMethod: item.intakeMethod,
                    duration: item.duration,
                    quantity: item.quantity || 1,
                    margPID: item.margPID,
                    margPack: item.margPack || 1,
                    margBatch: item.margBatch || '',
                    margExpiry: item.margExpiry || '',
                    fulfillmentStatus: item.fulfillmentStatus || 'In Stock',
                    alternativeSuggested: null
                });
                continue;
            }

            const medicineNameQuery = String(item.medicineName || item.name || '').trim();
            
            // 2. Query synced MargProduct collection
            let margItem = null;
            if (item.margPID) {
                margItem = await MargProduct.findOne({
                    $or: [
                        { Code: String(item.margPID) },
                        { PID: Number(item.margPID) || 0 }
                    ],
                    Is_Deleted: { $ne: true }
                });
            }

            if (!margItem && medicineNameQuery) {
                margItem = await MargProduct.findOne({
                    Name: new RegExp(medicineNameQuery, 'i'),
                    Is_Deleted: { $ne: true }
                });
            }

            if (margItem) {
                const stockQty = margItem.Stock || 0;
                const neededQty = item.quantity || 1;
                const hasStock = stockQty >= neededQty;

                verifiedItems.push({
                    medicineName: margItem.Name,
                    price: margItem.Rate || margItem.MRP || 0,
                    mrp: margItem.MRP || margItem.Rate || 0,
                    batchNumber: margItem.Batch || 'MAIN',
                    expiryDate: margItem.Expiry || '',
                    isAvailable: hasStock,
                    stock: stockQty,
                    dosage: item.dosage,
                    frequency: item.frequency,
                    time: item.time,
                    foodRelation: item.foodRelation,
                    intakeMethod: item.intakeMethod,
                    duration: item.duration,
                    quantity: neededQty,
                    margPID: margItem.Code,
                    margPack: margItem.Pack || 1,
                    margBatch: margItem.Batch || '',
                    margExpiry: margItem.Expiry || '',
                    fulfillmentStatus: hasStock ? 'In Stock' : 'Shortlisted',
                    alternativeSuggested: hasStock ? null : "Currently Shortlisted in Store"
                });
                continue;
            }

            // 3. Fallback to local Medicine model if not yet synced in MARG
            const localMedicine = await Medicine.findOne({ name: new RegExp(medicineNameQuery, 'i') });
            if (localMedicine) {
                const hasStock = localMedicine.stock >= (item.quantity || 1);
                verifiedItems.push({
                    medicineName: localMedicine.name,
                    price: localMedicine.price,
                    mrp: localMedicine.price * 1.1,
                    batchNumber: `MDB${Math.floor(Math.random() * 90000) + 10000}`,
                    expiryDate: '10/2026',
                    isAvailable: hasStock,
                    stock: localMedicine.stock,
                    dosage: item.dosage,
                    frequency: item.frequency,
                    time: item.time,
                    foodRelation: item.foodRelation,
                    intakeMethod: item.intakeMethod,
                    duration: item.duration,
                    quantity: item.quantity || 1,
                    fulfillmentStatus: hasStock ? 'In Stock' : 'Shortlisted',
                    alternativeSuggested: hasStock ? null : await this.findAlternative(localMedicine.category, localMedicine._id)
                });
            } else {
                verifiedItems.push({
                    medicineName: medicineNameQuery,
                    price: item.price ? Number(item.price) : 0,
                    quantity: item.quantity || 1,
                    isAvailable: item.fulfillmentStatus === 'Shortlisted' ? false : (item.isAvailable !== undefined ? Boolean(item.isAvailable) : true),
                    alternativeSuggested: "Medicine not mapped in MARG. Admin needs to specify a manual price."
                });
            }
        }

        return verifiedItems;
    }

    static async findAlternative(category, excludeId) {
        if (!category) return "Consult pharmacist";
        const alternative = await Medicine.findOne({ 
            category, 
            _id: { $ne: excludeId },
            stock: { $gt: 0 }
        });
        return alternative ? alternative.name : "No alternative in stock";
    }

    static getUnitQuantity(item) {
        const packSize = Number(item?.margPack) || 1;
        const strips = Number(item?.strips) || 0;
        const looseTabs = Number(item?.looseTabs) || 0;
        if (packSize > 1 && (strips > 0 || looseTabs > 0)) {
            return Number((strips + looseTabs / packSize).toFixed(2));
        }
        return Number(item?.quantity) || 1;
    }

    static async deductStockForItems(items = []) {
        for (const item of items) {
            const qty = this.getUnitQuantity(item);
            if (qty <= 0 || !item.margPID) continue;

            const pidStr = String(item.margPID).trim();
            const pidNum = Number(pidStr);
            const filter = !isNaN(pidNum)
                ? { $or: [{ Code: pidStr }, { PID: pidNum }] }
                : { Code: pidStr };

            const prod = await MargProduct.findOne(filter);
            if (prod) {
                prod.Stock = Math.max(0, (Number(prod.Stock) || 0) - qty);
                await prod.save();
            }
        }
    }

    /**
     * Deduct MongoDB MargProduct.Stock and push order to MARG ERP once payment is received.
     * Idempotent via margOrderDetails.stockDeducted flag.
     * @param {Object} order - Mongoose Order document
     */
    static async deductMongoStockAndPushToMarg(order) {
        const payStatus = order?.paymentDetails?.status;
        const payMethod = order?.paymentDetails?.method;
        const isPartnerCod = payMethod === 'PARTNER_COD';
        if (!order || (payStatus !== 'Completed' && payStatus !== 'Partially Paid' && !isPartnerCod)) {
            return null;
        }

        const lockedOrder = await Order.findOneAndUpdate(
            { _id: order._id, 'margOrderDetails.stockDeducted': { $ne: true } },
            { $set: { 'margOrderDetails.stockDeducted': true } },
            { new: true }
        );

        if (lockedOrder) {
            const inStockItems = (lockedOrder.items || []).filter(i => i.fulfillmentStatus !== 'Shortlisted');
            await this.deductStockForItems(inStockItems);
        }

        // Only push to MARG ERP once 100% payment is completed (or confirmed Partner COD)
        if ((payStatus === 'Completed' || isPartnerCod) && order.margOrderDetails?.margStatus !== 'Pushed') {
            return this.pushOrderToMarg(order);
        }
        return null;
    }

    /**
     * Push confirmed sales order to MARG ERP via InsertOrderDetail
     * @param {Object} order - Populated MongoDB Order document
     * @returns {Promise<Object>} - MARG response with OrderNo
     */
    static async pushOrderToMarg(order) {
        if (!order || !order.items || order.items.length === 0) {
            console.warn('[MARG ERP] Skipping order push: No items in order');
            return null;
        }
        if (order.margOrderDetails?.margStatus === 'Pushed') {
            return null;
        }

        const companyCode = process.env.MARG_COMPANY_CODE || 'TESTCOMPANY';
        const margId = process.env.MARG_ID || '230965';
        const orderUrl = process.env.MARG_ORDER_URL || 'https://corporate.margerp.com/api/eOnlineData/InsertOrderDetail';

        try {
            // Construct comma-separated ProductCodes and Quantities (Unit 2nd strip/pack equivalents)
            const productCodes = [];
            const quantities = [];

            for (const item of order.items) {
                const code = item.margPID || item.code || '0';
                productCodes.push(code);
                quantities.push(this.getUnitQuantity(item));
            }

            const shipping = order.shippingAddress || {};
            const customerName = shipping.name || order.recipientDetails?.patientName || (order.user && order.user.name) || 'Valued Patient';
            const customerMobile = shipping.phone || (order.user && order.user.mobile) || '9999999999';
            const payMethod = order.paymentDetails?.method || order.paymentMethod || 'Online';
            const uniqueOrderId = String(order._id || Date.now()).slice(-8);
            const uniqueOrderNo = String(Date.now()).slice(-7);

            const payload = {
                OrderID: uniqueOrderId,
                OrderNo: uniqueOrderNo,
                CustomerID: String(order.user?.margCustomerId || process.env.MARG_DEFAULT_CUSTOMER_ID || '1237178'),
                MargID: String(margId),
                Type: 'S',
                Sid: String(process.env.MARG_DEFAULT_SID || '329123'),
                ProductCode: productCodes.join(','),
                Quantity: quantities.map(q => Number(q || 1).toFixed(1)).join(','),
                Free: productCodes.map(() => '0.0').join(','),
                Lat: '',
                Lng: '',
                Address: shipping.street || '',
                GpsID: '0',
                UserType: '1',
                Points: '0.00',
                Discounts: '0',
                Transport: '',
                Delivery: '',
                Bankname: '',
                BankAdd1: '',
                BankAdd2: '',
                shipname: customerName,
                shipAdd1: shipping.street ? shipping.street.substring(0, 35) : '',
                shipAdd2: shipping.city ? shipping.city.substring(0, 35) : '',
                shipAdd3: shipping.zip ? shipping.zip.substring(0, 35) : '',
                paymentmode: payMethod === 'PARTNER_COD' ? '2' : '1',
                paymentmodeAmount: String(order.totalAmount || 0),
                payment_remarks: payMethod,
                order_remarks: `The Dharmarth Foundation Medicine Order #${order._id.toString().slice(-6).toUpperCase()}`,
                CustName: customerName,
                CustMobile: customerMobile,
                CompanyCode: companyCode,
                OrderFrom: companyCode
            };

            console.log(`[MARG ERP] Pushing Order #${order._id} to MARG (${orderUrl})...`);

            const response = await axios.post(orderUrl, payload, {
                timeout: 30000,
                headers: { 'Content-Type': 'application/json' }
            });

            const MargDecryption = require('../utils/margDecryption');
            const rawData = response.data;
            const decrypted = MargDecryption.decrypt(rawData, process.env.MARG_DECRYPTION_KEY) || rawData;
            const data = Array.isArray(decrypted?.Details)
                ? (decrypted.Details[0] || decrypted)
                : (decrypted?.Details || (Array.isArray(decrypted) ? (decrypted[0] || decrypted) : decrypted));
            console.log('[MARG ERP] Order Response (decrypted):', data);

            const margOrderNoVal = data?.OrderDetails?.[0]?.OrderNo || data?.OrderNo || data?.['OrderNo.'];
            const statusStr = String(data?.Status || data?.status || '').toLowerCase();
            const isSuccess = Boolean(
                data && (
                    statusStr === 'success' ||
                    statusStr === 'sucess' ||
                    statusStr === '1' ||
                    margOrderNoVal
                )
            );

            if (isSuccess) {
                const margOrderNo = String(margOrderNoVal || '');
                const margCustomerId = String(data.CustmerId || data.CustomerID || '');

                await Order.findByIdAndUpdate(order._id, {
                    $set: {
                        'margOrderDetails.margOrderNo': margOrderNo,
                        'margOrderDetails.margCustomerId': margCustomerId,
                        'margOrderDetails.margStatus': 'Pushed',
                        'margOrderDetails.pushedAt': new Date(),
                        'margOrderDetails.error': null
                    }
                });

                console.log(`[MARG ERP] Order #${order._id} successfully registered in MARG ERP with OrderNo: ${margOrderNo}`);
                return data;
            } else {
                const fallbackDetail = typeof decrypted === 'string' ? decrypted : JSON.stringify(decrypted);
                const errMsg = (data?.Message || data?.message || fallbackDetail || 'MARG API did not return success').slice(0, 500);
                await Order.findByIdAndUpdate(order._id, {
                    $set: {
                        'margOrderDetails.margStatus': 'Failed',
                        'margOrderDetails.error': errMsg
                    }
                });
                console.warn(`[MARG ERP] Order push warning:`, errMsg);
                return data;
            }
        } catch (error) {
            console.error('[MARG ERP] Order push error:', error.message);
            await Order.findByIdAndUpdate(order._id, {
                $set: {
                    'margOrderDetails.margStatus': 'Failed',
                    'margOrderDetails.error': error.message
                }
            });
            return null;
        }
    }

    /**
     * Trigger master catalog sync
     */
    static async syncStocks() {
        const margService = require('./marg.service');
        return await margService.sync();
    }

    /**
     * Auto-detect restock arrival in MARG ERP for pending Advance Orders
     * Flags matching orders with restockedAt and notifies Admin via Socket & Notification
     */
    static async detectRestockedAdvanceOrders(io = null) {
        try {
            const Order = require('../models/Order');
            const MargProduct = require('../models/MargProduct');
            const notificationService = require('./notificationService');

            const pendingAdvanceOrders = await Order.find({
                'advancePaymentDetails.isAdvanceOrder': true,
                'advancePaymentDetails.restockedAt': { $exists: false },
                status: { $in: ['Advance Paid', 'Ready for Packing', 'Processing'] },
                'items.fulfillmentStatus': 'Shortlisted'
            });

            if (!pendingAdvanceOrders || pendingAdvanceOrders.length === 0) {
                return { checkedCount: 0, restockedOrderIds: [] };
            }

            const pids = [];
            pendingAdvanceOrders.forEach(order => {
                (order.items || []).forEach(item => {
                    if (item.fulfillmentStatus === 'Shortlisted' && item.margPID) {
                        pids.push(item.margPID);
                    }
                });
            });

            if (pids.length === 0) {
                return { checkedCount: pendingAdvanceOrders.length, restockedOrderIds: [] };
            }

            const uniquePids = [...new Set(pids)];
            const stringPids = uniquePids.map(String);
            const numberPids = uniquePids.map(Number).filter(n => !isNaN(n));

            const inStockProducts = await MargProduct.find({
                $or: [
                    { Code: { $in: stringPids } },
                    { PID: { $in: numberPids } }
                ],
                Stock: { $gt: 0 }
            }).lean();

            const inStockSet = new Set();
            inStockProducts.forEach(p => {
                if (p.Code) inStockSet.add(String(p.Code));
                if (p.PID !== undefined && p.PID !== null) inStockSet.add(String(p.PID));
            });

            const restockedOrderIds = [];

            for (const order of pendingAdvanceOrders) {
                const restockedNames = [];
                (order.items || []).forEach(item => {
                    if (item.fulfillmentStatus === 'Shortlisted' && item.margPID && inStockSet.has(String(item.margPID))) {
                        restockedNames.push(item.name || item.margPID);
                    }
                });

                if (restockedNames.length > 0) {
                    if (!order.advancePaymentDetails) order.advancePaymentDetails = {};
                    order.advancePaymentDetails.restockedAt = new Date();
                    order.statusHistory.push({
                        status: order.status,
                        note: `Auto-detected restock in MARG ERP for: ${restockedNames.join(', ')}`
                    });
                    await order.save();
                    restockedOrderIds.push(order._id);

                    const shortId = order._id.toString().slice(-6).toUpperCase();
                    await notificationService.notify({
                        userId: null,
                        type: 'RESTOCK_ALERT',
                        message: `Restock detected in MARG ERP for Advance Order #${shortId} (${restockedNames.join(', ')}). Ready to recalculate & complete.`,
                        referenceId: order._id,
                        onModel: 'Order',
                        io
                    });

                    if (io) {
                        io.to('admin_notifications').emit('restock_alert', {
                            orderId: order._id,
                            items: restockedNames
                        });
                    }
                }
            }

            return { checkedCount: pendingAdvanceOrders.length, restockedOrderIds };
        } catch (error) {
            console.error('[MARG ERP] Restock auto-detection failed:', error.message);
            return { checkedCount: 0, restockedOrderIds: [], error: error.message };
        }
    }
}

module.exports = MargErpService;
