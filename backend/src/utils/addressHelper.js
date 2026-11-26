const mongoose = require('mongoose');

/**
 * Normalizes a string for address comparison.
 */
const norm = (val) => (val || '').toString().trim().toLowerCase();

/**
 * Upserts a shipping address into a User's savedAddresses array (mutates user.savedAddresses).
 * Handles temporary frontend IDs (e.g. "addr_123...") safely without failing Mongoose ObjectId casting.
 */
const upsertUserSavedAddress = (user, addressData, fallbackPhone = '') => {
    if (!user || !addressData || !addressData.street || !addressData.zip) return;

    if (!Array.isArray(user.savedAddresses)) {
        user.savedAddresses = [];
    }

    const cleanStreet = (addressData.street || '').trim();
    const cleanCity = (addressData.city || addressData.villageName || '').trim();
    const cleanState = (addressData.state || '').trim();
    const cleanZip = (addressData.zip || '').trim();
    const cleanPhone = (addressData.phone || fallbackPhone || user.mobile || '').trim();
    const cleanAltPhone = (addressData.altPhone || '').trim();

    let addrIndex = -1;
    if (addressData._id && mongoose.Types.ObjectId.isValid(addressData._id)) {
        addrIndex = user.savedAddresses.findIndex(
            (a) => a._id && a._id.toString() === addressData._id.toString()
        );
    }

    if (addrIndex === -1) {
        addrIndex = user.savedAddresses.findIndex(
            (a) =>
                norm(a.street) === norm(cleanStreet) &&
                norm(a.zip) === norm(cleanZip) &&
                norm(a.city) === norm(cleanCity)
        );
    }

    if (addrIndex >= 0) {
        user.savedAddresses[addrIndex].street = cleanStreet;
        user.savedAddresses[addrIndex].city = cleanCity;
        user.savedAddresses[addrIndex].state = cleanState;
        user.savedAddresses[addrIndex].zip = cleanZip;
        user.savedAddresses[addrIndex].phone = cleanPhone;
        user.savedAddresses[addrIndex].altPhone = cleanAltPhone;
        if (addressData.label) user.savedAddresses[addrIndex].label = addressData.label;
        user.savedAddresses[addrIndex].updatedAt = Date.now();
    } else {
        user.savedAddresses.push({
            street: cleanStreet,
            city: cleanCity,
            state: cleanState,
            zip: cleanZip,
            phone: cleanPhone,
            altPhone: cleanAltPhone,
            label: addressData.label || 'Home',
            updatedAt: Date.now()
        });
    }
};

/**
 * Deduplicates an array of address objects by street, city, and zip, preserving order.
 */
const deduplicateAddresses = (addresses) => {
    const seen = new Set();
    const result = [];
    for (const addr of addresses) {
        if (!addr || !addr.street || !addr.zip) continue;
        const key = `${norm(addr.street)}|${norm(addr.city)}|${norm(addr.zip)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        result.push({
            _id: addr._id,
            street: addr.street,
            city: addr.city || addr.villageName || '',
            state: addr.state || '',
            zip: addr.zip,
            phone: addr.phone || '',
            altPhone: addr.altPhone || '',
            label: addr.label || 'Home',
            updatedAt: addr.updatedAt || addr.createdAt || null
        });
    }
    return result;
};

module.exports = {
    upsertUserSavedAddress,
    deduplicateAddresses
};
