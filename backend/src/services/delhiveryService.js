const axios = require('axios');

const STAGING_BASE_URL = 'https://staging-express.delhivery.com';
const PRODUCTION_BASE_URL = 'https://track.delhivery.com';

const getDelhiveryConfig = () => {
    const env = String(process.env.DELHIVERY_ENV || 'staging').trim().toLowerCase();
    const isProd = env === 'production' || env === 'prod';
    return {
        env: isProd ? 'production' : 'staging',
        baseUrl: isProd ? PRODUCTION_BASE_URL : STAGING_BASE_URL,
        token: String(process.env.DELHIVERY_API_TOKEN || '').trim(),
        pickupLocation: String(process.env.DELHIVERY_PICKUP_LOCATION || '').trim(),
        originPincode: String(process.env.DELHIVERY_ORIGIN_PINCODE || '').trim(),
        defaultWeightGrams: Number(process.env.DELHIVERY_DEFAULT_WEIGHT_GRAMS) || 500,
        devFallbackCharge: process.env.DELHIVERY_DEV_FALLBACK_CHARGE !== undefined && process.env.DELHIVERY_DEV_FALLBACK_CHARGE !== ''
            ? Number(process.env.DELHIVERY_DEV_FALLBACK_CHARGE)
            : null
    };
};

const getAuthHeaders = (token) => ({
    Authorization: `Token ${token}`,
    Accept: 'application/json'
});

const assertConfigured = (cfg, { requirePickup = false } = {}) => {
    if (!cfg.token) {
        const err = new Error('Delhivery API token is not configured (DELHIVERY_API_TOKEN).');
        err.statusCode = 503;
        throw err;
    }
    if (requirePickup && !cfg.pickupLocation) {
        const err = new Error('Delhivery pickup location is not configured (DELHIVERY_PICKUP_LOCATION).');
        err.statusCode = 503;
        throw err;
    }
};

/**
 * Check pincode serviceability via Delhivery B2C API:
 * GET /c/api/pin-codes/json/?filter_codes=<pincode>
 */
async function checkServiceability(pincode) {
    const cleanPin = String(pincode || '').replace(/\D/g, '').slice(0, 6);
    if (cleanPin.length !== 6) {
        const err = new Error('A valid 6-digit pincode is required.');
        err.statusCode = 400;
        throw err;
    }

    const cfg = getDelhiveryConfig();
    assertConfigured(cfg);

    const url = `${cfg.baseUrl}/c/api/pin-codes/json/`;
    const response = await axios.get(url, {
        params: { filter_codes: cleanPin },
        headers: getAuthHeaders(cfg.token),
        timeout: 10000
    });

    const codes = response.data?.delivery_codes;
    if (!Array.isArray(codes) || codes.length === 0) {
        return {
            pincode: cleanPin,
            serviceable: false,
            codAllowed: false,
            prepaidAllowed: false,
            city: '',
            stateCode: '',
            remarks: 'Pincode not serviceable by Delhivery'
        };
    }

    const postal = codes[0]?.postal_code || codes[0] || {};
    const remarks = String(postal.remarks || '').trim();
    const isEmbargo = remarks.toLowerCase().includes('embargo') || remarks.toLowerCase() === 'nsz';
    const codAllowed = String(postal.cod || '').toUpperCase() === 'Y' && !isEmbargo;
    const prepaidAllowed = String(postal.pre_paid || '').toUpperCase() === 'Y' && !isEmbargo;
    const serviceable = (codAllowed || prepaidAllowed) && !isEmbargo;

    return {
        pincode: cleanPin,
        serviceable,
        codAllowed,
        prepaidAllowed,
        city: postal.city || '',
        district: postal.district || '',
        stateCode: postal.state_code || '',
        remarks
    };
}

/**
 * Calculate dynamic Delhivery shipping rate:
 * GET /api/kinko/v1/invoice/charges/.json
 * Passes through the exact total_amount quoted by Delhivery.
 */
async function calculateShippingRate({ destinationPin, originPin, weightGrams, paymentMode = 'Pre-paid', billingMode = 'E' }) {
    const cleanDest = String(destinationPin || '').replace(/\D/g, '').slice(0, 6);
    if (cleanDest.length !== 6) {
        const err = new Error('A valid 6-digit destination pincode is required for Delhivery rate calculation.');
        err.statusCode = 400;
        throw err;
    }

    const cfg = getDelhiveryConfig();
    const cleanOrigin = String(originPin || cfg.originPincode || '').replace(/\D/g, '').slice(0, 6);

    if (!cfg.token && cfg.devFallbackCharge !== null && Number.isFinite(cfg.devFallbackCharge)) {
        return {
            charge: Number(cfg.devFallbackCharge.toFixed(2)),
            currency: 'INR',
            environment: cfg.env,
            fallbackUsed: true
        };
    }

    assertConfigured(cfg);
    if (cleanOrigin.length !== 6) {
        const err = new Error('Delhivery origin pincode is not configured (DELHIVERY_ORIGIN_PINCODE).');
        err.statusCode = 503;
        throw err;
    }

    const normalizedPt = String(paymentMode || '').toUpperCase().includes('COD') ? 'COD' : 'Pre-paid';
    const cgm = Math.max(1, Number(weightGrams) || cfg.defaultWeightGrams || 500);

    const url = `${cfg.baseUrl}/api/kinko/v1/invoice/charges/.json`;
    const response = await axios.get(url, {
        params: {
            md: billingMode === 'S' ? 'S' : 'E',
            ss: 'Delivered',
            d_pin: cleanDest,
            o_pin: cleanOrigin,
            cgm,
            pt: normalizedPt
        },
        headers: getAuthHeaders(cfg.token),
        timeout: 10000
    });

    const data = response.data;
    const item = Array.isArray(data) ? data[0] : data;
    const totalAmount = Number(item?.total_amount ?? item?.gross_amount ?? item?.charged_weight_amount);

    if (!Number.isFinite(totalAmount) || totalAmount < 0) {
        const err = new Error('Unable to retrieve a valid shipping rate from Delhivery for this pincode.');
        err.statusCode = 502;
        throw err;
    }

    return {
        charge: Number(totalAmount.toFixed(2)),
        currency: 'INR',
        environment: cfg.env,
        fallbackUsed: false,
        raw: item
    };
}

/**
 * Create / manifest a shipment on Delhivery:
 * POST /api/cmu/create.json (format=json&data={...})
 */
async function createShipment(order, options = {}) {
    const cfg = getDelhiveryConfig();
    assertConfigured(cfg, { requirePickup: true });

    const addr = order.shippingAddress || {};
    const destPin = String(addr.zip || '').replace(/\D/g, '').slice(0, 6);
    if (destPin.length !== 6) {
        const err = new Error('Order shipping address must have a valid 6-digit pincode for Delhivery.');
        err.statusCode = 400;
        throw err;
    }

    const customerName = order.recipientDetails?.type === 'Other' && order.recipientDetails?.patientName
        ? order.recipientDetails.patientName
        : (order.user?.name || 'Customer');
    const customerPhone = order.recipientDetails?.type === 'Other' && order.recipientDetails?.patientPhone
        ? order.recipientDetails.patientPhone
        : (addr.phone || order.user?.mobile || '');

    const cleanPhone = String(customerPhone || '').replace(/\D/g, '').slice(-10);
    if (cleanPhone.length !== 10) {
        const err = new Error('A valid 10-digit customer mobile number is required for Delhivery shipment.');
        err.statusCode = 400;
        throw err;
    }

    const isCod = ['COD', 'PARTNER_COD'].includes(order.paymentDetails?.method) && order.paymentDetails?.status !== 'Completed';
    const balanceDue = Number(order.advancePaymentDetails?.balanceDue);
    const codAmount = isCod ? (Number.isFinite(balanceDue) && balanceDue > 0 ? balanceDue : Number(order.totalAmount || 0)) : 0;

    const productsDesc = Array.isArray(order.items) && order.items.length > 0
        ? order.items.map(i => `${i.medicineName || 'Medicine'} x${i.quantity || 1}`).join(', ').slice(0, 200)
        : 'Medicines';

    const totalQty = Array.isArray(order.items) && order.items.length > 0
        ? order.items.reduce((sum, i) => sum + (Number(i.quantity) || 1), 0)
        : 1;

    const shipmentPayload = {
        shipments: [
            {
                name: customerName,
                add: [addr.street, addr.villageName, addr.city, addr.state].filter(Boolean).join(', ') || 'Address',
                pin: destPin,
                city: addr.city || addr.villageName || '',
                state: addr.state || '',
                country: 'India',
                phone: cleanPhone,
                order: String(order._id),
                payment_mode: isCod && codAmount > 0 ? 'COD' : 'Prepaid',
                products_desc: productsDesc,
                hsn_code: '',
                cod_amount: isCod && codAmount > 0 ? String(Number(codAmount.toFixed(2))) : '0',
                order_date: new Date(order.createdAt || Date.now()).toISOString().slice(0, 19).replace('T', ' '),
                total_amount: String(Number(order.totalAmount || 0).toFixed(2)),
                seller_add: '',
                seller_name: 'The Dharmarth Foundation',
                seller_inv: order.margOrderDetails?.billNo || String(order._id),
                quantity: String(totalQty),
                waybill: options.waybill ? String(options.waybill) : '',
                shipment_width: String(options.widthCm || 15),
                shipment_height: String(options.heightCm || 10),
                weight: String(Number(options.weightGrams) || cfg.defaultWeightGrams || 500),
                shipping_mode: options.shippingMode === 'Surface' ? 'Surface' : 'Express',
                address_type: 'home'
            }
        ],
        pickup_location: {
            name: options.pickupLocation || cfg.pickupLocation
        }
    };

    const formBody = new URLSearchParams({
        format: 'json',
        data: JSON.stringify(shipmentPayload)
    });

    const url = `${cfg.baseUrl}/api/cmu/create.json`;
    const response = await axios.post(url, formBody.toString(), {
        headers: {
            ...getAuthHeaders(cfg.token),
            'Content-Type': 'application/x-www-form-urlencoded'
        },
        timeout: 15000
    });

    const resData = response.data || {};
    const pkg = Array.isArray(resData.packages) ? resData.packages[0] : null;

    if (resData.success === false || !pkg || pkg.status === 'Fail' || !pkg.waybill) {
        const reason = pkg?.remarks?.join?.(', ') || pkg?.remarks || resData.rmk || resData.error || 'Delhivery shipment creation failed';
        const err = new Error(String(reason));
        err.statusCode = 400;
        err.raw = resData;
        throw err;
    }

    return {
        waybill: String(pkg.waybill),
        uploadWbn: resData.upload_wbn ? String(resData.upload_wbn) : '',
        pickupLocation: options.pickupLocation || cfg.pickupLocation,
        courierStatus: pkg.status || 'Manifested',
        environment: cfg.env,
        raw: resData
    };
}

/**
 * Fetch packing slip / shipping label data:
 * GET /api/p/packing_slip?wbns=<waybill>
 */
async function getPackingSlip(waybill) {
    const cleanWbn = String(waybill || '').trim();
    if (!cleanWbn) {
        const err = new Error('Waybill (AWB) is required to fetch packing slip.');
        err.statusCode = 400;
        throw err;
    }
    const cfg = getDelhiveryConfig();
    assertConfigured(cfg);

    const url = `${cfg.baseUrl}/api/p/packing_slip`;
    const response = await axios.get(url, {
        params: { wbns: cleanWbn, pdf: 'true' },
        headers: getAuthHeaders(cfg.token),
        timeout: 12000
    });

    return response.data;
}

/**
 * Map Delhivery status string to our Order.status enum.
 */
function mapDelhiveryStatusToOrderStatus(delhiveryStatus, statusType) {
    const s = String(delhiveryStatus || '').trim().toLowerCase();
    const st = String(statusType || '').trim().toUpperCase();

    if (s === 'delivered' || st === 'DL') return 'Delivered';
    if (s === 'dispatched' || s === 'out for delivery') return 'Out for Delivery';
    if (s === 'canceled' || s === 'cancelled') return 'Cancelled';
    // Do NOT map RTO (Return to Origin) to 'In Transit' as if it is heading to the customer
    if (st === 'RT' || s.includes('rto') || s.includes('return')) return null;
    if (s === 'manifested' || s === 'in transit' || s === 'pending' || st === 'UD') {
        return 'In Transit';
    }
    return null;
}

/**
 * Track shipment by Waybill:
 * GET /api/v1/packages/json/?waybill=<waybill>
 */
async function trackShipment(waybill) {
    const cleanWbn = String(waybill || '').trim();
    if (!cleanWbn) {
        const err = new Error('Waybill (AWB) is required for tracking.');
        err.statusCode = 400;
        throw err;
    }

    const cfg = getDelhiveryConfig();
    assertConfigured(cfg);

    const url = `${cfg.baseUrl}/api/v1/packages/json/`;
    const response = await axios.get(url, {
        params: { waybill: cleanWbn },
        headers: getAuthHeaders(cfg.token),
        timeout: 12000
    });

    const shipmentData = response.data?.ShipmentData?.[0]?.Shipment;
    if (!shipmentData) {
        const err = new Error('No tracking data returned from Delhivery for this waybill.');
        err.statusCode = 404;
        throw err;
    }

    const currentStatusObj = shipmentData.Status || {};
    const courierStatus = currentStatusObj.Status || 'In Transit';
    const statusType = currentStatusObj.StatusType || '';
    const mappedOrderStatus = mapDelhiveryStatusToOrderStatus(courierStatus, statusType);

    const scans = Array.isArray(shipmentData.Scans)
        ? shipmentData.Scans.map(entry => {
            const sd = entry.ScanDetail || entry;
            return {
                status: sd.Scan || '',
                statusType: sd.ScanType || '',
                location: sd.ScannedLocation || '',
                instructions: sd.Instructions || '',
                scanDateTime: sd.ScanDateTime ? new Date(sd.ScanDateTime) : new Date()
            };
        })
        : [];

    return {
        waybill: cleanWbn,
        courierStatus,
        statusType,
        location: currentStatusObj.StatusLocation || '',
        instructions: currentStatusObj.Instructions || '',
        statusDateTime: currentStatusObj.StatusDateTime ? new Date(currentStatusObj.StatusDateTime) : new Date(),
        mappedOrderStatus,
        scans,
        environment: cfg.env
    };
}

/**
 * Sync a single Home Delivery order with Delhivery tracking API.
 * Saves updates and sends In-App + Socket + WhatsApp notifications if Order.status changes.
 */
async function syncOrderDelhiveryStatus(order, { io = null, minIntervalMs = 0 } = {}) {
    if (!order || order.deliveryMode !== 'Home Delivery') return { synced: false, skipped: true };
    const waybill = order.delhiveryDetails?.waybill;
    if (!waybill || ['Delivered', 'Cancelled'].includes(order.status)) {
        return { synced: false, skipped: true };
    }

    const cfg = getDelhiveryConfig();
    if (!cfg.token) return { synced: false, skipped: true };

    if (minIntervalMs > 0 && order.delhiveryDetails?.courierStatusUpdatedAt) {
        const elapsed = Date.now() - new Date(order.delhiveryDetails.courierStatusUpdatedAt).getTime();
        if (elapsed < minIntervalMs) {
            return { synced: false, skipped: true };
        }
    }

    const tracking = await trackShipment(waybill);
    const prevStatus = order.status;
    const prevCourierStatus = order.delhiveryDetails.courierStatus;

    order.delhiveryDetails.courierStatus = tracking.courierStatus;
    order.delhiveryDetails.courierStatusLocation = tracking.location;
    order.delhiveryDetails.courierStatusInstructions = tracking.instructions;
    order.delhiveryDetails.courierStatusUpdatedAt = tracking.statusDateTime || new Date();
    order.delhiveryDetails.trackingHistory = tracking.scans;

    const statusChanged = Boolean(tracking.mappedOrderStatus && tracking.mappedOrderStatus !== prevStatus);
    if (statusChanged) {
        order.status = tracking.mappedOrderStatus;
        order.statusHistory.push({
            status: tracking.mappedOrderStatus,
            note: `Delhivery (${tracking.courierStatus})${tracking.location ? ` at ${tracking.location}` : ''}`
        });
    }

    if (statusChanged || prevCourierStatus !== tracking.courierStatus || tracking.scans?.length) {
        await order.save();
    }

    if (statusChanged) {
        try {
            const notificationService = require('./notificationService');
            const User = require('../models/User');
            let orderUser = order.user;
            if (orderUser && !orderUser.mobile && orderUser._id) {
                orderUser = await User.findById(orderUser._id).select('_id name mobile email');
            } else if (orderUser && typeof orderUser === 'string') {
                orderUser = await User.findById(orderUser).select('_id name mobile email');
            }

            if (order.status === 'Delivered' && typeof notificationService.notifyOrderDelivered === 'function') {
                await notificationService.notifyOrderDelivered(order, orderUser, io).catch(() => {});
            } else if (orderUser?._id) {
                const shortId = order._id.toString().slice(-6).toUpperCase();
                const locText = tracking.location ? ` (${tracking.location})` : '';
                const msg = `Your medicine order #${shortId} status is now: ${order.status}${locText}. AWB: ${waybill}`;
                const waMsg = `नमस्ते ${orderUser.name || ''}, आपके ऑर्डर #${shortId} का स्टेटस अपडेट होकर "${order.status}"${locText} हो गया है। AWB: ${waybill}\nTrack: https://www.delhivery.com/track/package/${waybill}`;
                await notificationService.notify({
                    userId: orderUser._id,
                    type: 'SYSTEM',
                    message: msg,
                    whatsappMessage: waMsg,
                    whatsapp: order.shippingAddress?.phone || orderUser.mobile,
                    referenceId: order._id,
                    onModel: 'Order',
                    io
                }).catch(() => {});
            }
        } catch (notifErr) {
            console.error('[DELHIVERY SYNC] Notification error:', notifErr?.message || notifErr);
        }
    }

    return { synced: true, statusChanged, tracking };
}

module.exports = {
    getDelhiveryConfig,
    checkServiceability,
    calculateShippingRate,
    createShipment,
    getPackingSlip,
    trackShipment,
    mapDelhiveryStatusToOrderStatus,
    syncOrderDelhiveryStatus
};
