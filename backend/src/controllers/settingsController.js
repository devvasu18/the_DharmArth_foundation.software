const Settings = require('../models/Settings');

// @desc    Get all settings
// @route   GET /api/settings
// @access  Private/Admin
const getSettings = async (req, res) => {
    try {
        const settings = await Settings.find();
        const settingsMap = {};
        settings.forEach(s => {
            settingsMap[s.key] = s.value;
        });
        res.json(settingsMap);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Update settings
// @route   PATCH /api/settings
// @access  Private/Admin
const updateSettings = async (req, res) => {
    try {
        const updates = req.body; // e.g. { pharmacy_config: { ... } }
        
        for (const [key, value] of Object.entries(updates)) {
            await Settings.findOneAndUpdate(
                { key },
                { value, updatedBy: req.user._id },
                { upsert: true, new: true }
            );
        }

        res.json({ message: 'Settings updated successfully' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// Helper to get specific config
const getPharmacyConfig = async () => {
    const config = await Settings.findOne({ key: 'pharmacy_config' });
    if (!config) {
        // Return defaults
        return {
            platformFeePercent: 2,
            rghsPlatformFeeType: 'flat',
            rghsPlatformFeeValue: 0,
            deliveryChargeType: 'flat',
            flatDeliveryCharge: 50,
            percentDeliveryThreshold: 500,
            percentDeliveryBelowThreshold: 10,
            percentDeliveryAboveThreshold: 5,
            gstPercent: 12,
            allowOnlinePayment: true,
            allowPartnerCod: false,
            partnerCodLocations: '',
            dayTimeContactText: "Pharmacist will contact you in 10-20 minutes",
            dayTimeContactTextHi: "फार्मासिस्ट आपसे 10-20 मिनट में संपर्क करेगा",
            nightTimeContactText: "Foundation will contact you at 8:30 AM",
            nightTimeContactTextHi: "फाउंडेशन आपसे सुबह 8:30 बजे संपर्क करेगा",
            phoneOrderStartHour: 9,
            phoneOrderEndHour: 19,
            faqs: [],
            acceptedPincodes: '331502, 331517, 331501',
            serviceableVillages: 'छापर, सांडवा, बीदासर',
            pincodeVillages: [
                { pincode: '331502', villages: 'छापर', deliveryCharge: 20 },
                { pincode: '331517', villages: 'सांडवा', deliveryCharge: 30 },
                { pincode: '331501', villages: 'बीदासर', deliveryCharge: 30 }
            ],
            unserviceableNotice: 'इस शहर/गाँव में अभी सेवा उपलब्ध नहीं है, शीघ्र ही सेवा शुरू होगी, अभी यह सेवा छापर, सांडवा, बीदासर के लिए उपलब्ध है'
        };
    }
    // Ensure new fields have defaults if they don't exist in saved config
    const mergedConfig = {
        platformFeePercent: 2,
        rghsPlatformFeeType: 'flat',
        rghsPlatformFeeValue: 0,
        allowOnlinePayment: true,
        allowPartnerCod: false,
        partnerCodLocations: '',
        dayTimeContactText: "Pharmacist will contact you in 10-20 minutes",
        dayTimeContactTextHi: "फार्मासिस्ट आपसे 10-20 मिनट में संपर्क करेगा",
        nightTimeContactText: "Foundation will contact you at 8:30 AM",
        nightTimeContactTextHi: "फाउंडेशन आपसे सुबह 8:30 बजे संपर्क करेगा",
        phoneOrderStartHour: 9,
        phoneOrderEndHour: 19,
        faqs: [],
        acceptedPincodes: '331502, 331517, 331501',
        serviceableVillages: 'छापर, सांडवा, बीदासर',
        pincodeVillages: [
            { pincode: '331502', villages: 'छापर', deliveryCharge: 20 },
            { pincode: '331517', villages: 'सांडवा', deliveryCharge: 30 },
            { pincode: '331501', villages: 'बीदासर', deliveryCharge: 30 }
        ],
        unserviceableNotice: 'इस शहर/गाँव में अभी सेवा उपलब्ध नहीं है, शीघ्र ही सेवा शुरू होगी, अभी यह सेवा छापर, सांडवा, बीदासर के लिए उपलब्ध है',
        ...config.value
    };
    return mergedConfig;
};

/**
 * Calculate platform fee for either normal orders or RGHS TID benefit orders.
 */
const calculatePlatformFeeAmount = (config, payableSubtotal = 0, rawMedicineSubtotal = 0, isRghsTid = false, deliveryCharge = 0) => {
    if (!config) return 0;
    if (isRghsTid) {
        const feeVal = Number(config.rghsPlatformFeeValue) || 0;
        if (config.rghsPlatformFeeType === 'percent') {
            const base = Number(rawMedicineSubtotal) || 0;
            return base > 0 ? Number((base * (feeVal / 100)).toFixed(2)) : 0;
        }
        return Number(feeVal.toFixed(2));
    }
    const totalBase = (Number(rawMedicineSubtotal) || Number(payableSubtotal) || 0) + (Number(deliveryCharge) || 0);
    return totalBase > 0 ? Number((totalBase * ((Number(config.platformFeePercent) || 0) / 100)).toFixed(2)) : 0;
};

/**
 * Resolve Bus / Village Partner Pickup delivery charge for a stoppage/village.
 * Falls back to config.deliveryChargeType (flat / percent) when no stoppage charge is set.
 */
const resolveStoppageDeliveryCharge = (config, shippingAddress = {}, subtotal = 0, allowZeroSubtotal = false) => {
    if (!config || (!allowZeroSubtotal && Number(subtotal) <= 0)) return 0;

    const pvList = Array.isArray(config.pincodeVillages) ? config.pincodeVillages : [];
    const targetPin = String(shippingAddress?.zip || '').trim();
    const targetVillage = String(shippingAddress?.villageName || shippingAddress?.city || '').trim().toLowerCase();

    const rowHasVillage = (row, vilLower) => {
        if (!vilLower) return false;
        const list = String(row?.villages || '')
            .split(',')
            .map(v => v.trim().toLowerCase())
            .filter(Boolean);
        return list.includes(vilLower);
    };

    const hasValidCharge = (row) =>
        row && row.deliveryCharge !== undefined && row.deliveryCharge !== null && row.deliveryCharge !== '' && !Number.isNaN(Number(row.deliveryCharge));

    // 1. Exact PIN + Stoppage match
    let matched = targetPin && targetVillage
        ? pvList.find(r => String(r?.pincode || '').trim() === targetPin && rowHasVillage(r, targetVillage) && hasValidCharge(r))
        : null;

    // 2. Stoppage/Village match
    if (!matched && targetVillage) {
        matched = pvList.find(r => rowHasVillage(r, targetVillage) && hasValidCharge(r));
    }

    // 3. Single-row PIN match fallback
    if (!matched && targetPin) {
        const pinRows = pvList.filter(r => String(r?.pincode || '').trim() === targetPin && hasValidCharge(r));
        if (pinRows.length === 1) {
            matched = pinRows[0];
        }
    }

    if (matched) {
        return Number(Number(matched.deliveryCharge).toFixed(2));
    }

    if (config.deliveryChargeType === 'flat') {
        return Number(Number(config.flatDeliveryCharge || 0).toFixed(2));
    }
    if (Number(subtotal) < (Number(config.percentDeliveryThreshold) || 0)) {
        return Number((Number(subtotal) * ((Number(config.percentDeliveryBelowThreshold) || 0) / 100)).toFixed(2));
    }
    return Number((Number(subtotal) * ((Number(config.percentDeliveryAboveThreshold) || 0) / 100)).toFixed(2));
};

// @desc    Get public pharmacy settings
// @route   GET /api/settings/pharmacy/public
// @access  Public
const getPublicPharmacySettings = async (req, res) => {
    try {
        const config = await getPharmacyConfig();
        // Only return necessary public info if needed, but for now return all config
        res.json(config);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};
// Helper to get app version config
const getAppVersionConfig = async () => {
    const config = await Settings.findOne({ key: 'app_config' });
    if (!config) {
        // Return defaults
        return {
            latestVersion: "1.0.19",
            latestVersionCode: 19,
            latestVersionCodeIos: 19,
            forceUpdate: false,
            playStoreUrl: "https://play.google.com/store/apps/details?id=com.thedharmarth.foundation",
            appStoreUrl: "https://apps.apple.com/us/app/dharmarth-foundation/id6780563745"
        };
    }
    // Ensure all fields have defaults if they don't exist
    return {
        latestVersion: "1.0.19",
        latestVersionCode: 19,
        latestVersionCodeIos: 19,
        forceUpdate: false,
        playStoreUrl: "https://play.google.com/store/apps/details?id=com.thedharmarth.foundation",
        appStoreUrl: "https://apps.apple.com/us/app/dharmarth-foundation/id6780563745",
        ...config.value
    };
};

// @desc    Get public app version settings
// @route   GET /api/settings/app-version/public
// @access  Public
const getPublicAppVersionSettings = async (req, res) => {
    try {
        const config = await getAppVersionConfig();
        res.json(config);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

module.exports = {
    getSettings,
    updateSettings,
    getPharmacyConfig,
    calculatePlatformFeeAmount,
    resolveStoppageDeliveryCharge,
    getPublicPharmacySettings,
    getPublicAppVersionSettings
};

