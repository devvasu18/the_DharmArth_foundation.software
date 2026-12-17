const escapeRegExp = (str) => String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const containsToken = (haystack, needle) => {
    const cleanNeedle = String(needle || '').trim();
    if (!cleanNeedle || !haystack) return false;
    const regex = new RegExp(`(^|[\\s,;|/\\-(])${escapeRegExp(cleanNeedle)}($|[\\s,;|/\\-)])`, 'i');
    return regex.test(String(haystack));
};

/**
 * Formats a shipping address cleanly without duplicating city, state, or pincode
 * when street already contains them (e.g., from GPS auto-detect or manual entry).
 */
export const formatShippingAddress = (addr = {}, { includeVillage = false, fallback = '' } = {}) => {
    if (!addr || typeof addr !== 'object') return fallback;

    const street = String(addr.street || '').trim();
    const parts = street ? [street] : [];

    const candidates = [
        includeVillage ? addr.villageName : null,
        addr.city,
        addr.state,
        addr.zip
    ];

    for (const val of candidates) {
        const clean = String(val || '').trim();
        if (!clean) continue;
        const alreadyPresent = parts.some((p) => containsToken(p, clean));
        if (!alreadyPresent) {
            parts.push(clean);
        }
    }

    return parts.join(', ') || fallback;
};

/**
 * Extracts a clean street/locality string from Google Maps address_components
 * without duplicating city, state, pincode, or country.
 */
export const extractCleanStreet = (components = [], formattedAddress = '', { city = '', state = '', zip = '' } = {}) => {
    if (Array.isArray(components) && components.length > 0) {
        const streetTypes = [
            'subpremise',
            'premise',
            'street_number',
            'route',
            'neighborhood',
            'sublocality_level_3',
            'sublocality_level_2',
            'sublocality_level_1'
        ];
        const seen = new Set();
        const streetParts = [];
        const cityLower = String(city || '').trim().toLowerCase();

        for (const c of components) {
            const types = c?.types || [];
            if (!types.some((t) => streetTypes.includes(t))) continue;
            const val = String(c.long_name || '').trim();
            if (!val) continue;
            const lower = val.toLowerCase();
            if (cityLower && lower === cityLower) continue;
            if (seen.has(lower)) continue;
            seen.add(lower);
            streetParts.push(val);
        }

        if (streetParts.length > 0) {
            return streetParts.join(', ');
        }
    }

    // Fallback: strip city, state, zip, India from formattedAddress if present
    let cleaned = String(formattedAddress || '').trim();
    if (!cleaned) return '';
    const toStrip = [zip, state, city, 'India'].filter(Boolean);
    for (const token of toStrip) {
        const rx = new RegExp(`[,\\s]*${escapeRegExp(token)}[,\\s]*`, 'gi');
        cleaned = cleaned.replace(rx, ', ');
    }
    return cleaned.replace(/^[,\\s]+|[,\\s]+$/g, '').replace(/,\s*,+/g, ', ').trim() || String(formattedAddress || '').trim();
};
