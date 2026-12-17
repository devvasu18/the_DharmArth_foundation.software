const MargProduct = require('../models/MargProduct');
const MargParty = require('../models/MargParty');
const MargStock = require('../models/MargStock');
const MargDetail = require('../models/MargDetail');
const margService = require('../services/marg.service');

exports.getProducts = async (req, res) => {
    try {
        const { page = 1, limit = 20, search = '' } = req.query;
        const query = search ? { Name: new RegExp(search, 'i') } : {};
        
        const products = await MargProduct.find(query)
            .limit(limit * 1)
            .skip((page - 1) * limit)
            .sort({ Name: 1 });

        const count = await MargProduct.countDocuments(query);

        res.json({
            products,
            totalPages: Math.ceil(count / limit),
            currentPage: page,
            totalRecords: count
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

exports.getParties = async (req, res) => {
    try {
        const { page = 1, limit = 20, search = '' } = req.query;
        const query = search ? { ParNam: new RegExp(search, 'i') } : {};

        const parties = await MargParty.find(query)
            .limit(limit * 1)
            .skip((page - 1) * limit)
            .sort({ ParNam: 1 });

        const count = await MargParty.countDocuments(query);

        res.json({
            parties,
            totalPages: Math.ceil(count / limit),
            currentPage: page,
            totalRecords: count
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

exports.getStocks = async (req, res) => {
    try {
        const { page = 1, limit = 20, pid } = req.query;
        const query = pid ? { PID: Number(pid) } : {};

        const stocks = await MargStock.find(query)
            .limit(limit * 1)
            .skip((page - 1) * limit)
            .sort({ updatedAt: -1 });

        const count = await MargStock.countDocuments(query);

        res.json({
            stocks,
            totalPages: Math.ceil(count / limit),
            currentPage: page
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

exports.getInvoices = async (req, res) => {
    try {
        const { page = 1, limit = 20, voucher } = req.query;
        const query = voucher ? { Voucher: voucher } : {};

        const invoices = await MargDetail.find(query)
            .limit(limit * 1)
            .skip((page - 1) * limit)
            .sort({ Date: -1 });

        const count = await MargDetail.countDocuments(query);

        res.json({
            invoices,
            totalPages: Math.ceil(count / limit),
            currentPage: page
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

exports.searchProductsWithStock = async (req, res) => {
    try {
        const { search = '' } = req.query;
        if (!search || search.trim().length < 2) {
            return res.json({ products: [] });
        }

        const queryStr = search.trim();
        const regex = new RegExp(queryStr, 'i');

        const products = await MargProduct.find({
            $and: [
                { Is_Deleted: { $ne: true } },
                {
                    $or: [
                        { Name: regex },
                        { Code: regex },
                        { BaseCode: regex },
                        { Salt: regex },
                        { Company: regex }
                    ]
                }
            ]
        })
        .limit(100)
        .sort({ Name: 1 })
        .lean();

        // Group batch-wise records (e.g. "1000062-DOBS4573", "1000062-DOBS4515") by base item code
        // so the website shows one medicine card per product instead of duplicate batch cards.
        const groups = new Map();
        for (const p of products) {
            const rawCode = String(p.Code || '').trim();
            const dashIdx = rawCode.indexOf('-');
            const baseCode = p.BaseCode || (dashIdx > 0 ? rawCode.slice(0, dashIdx).trim() : rawCode);
            const groupKey = baseCode || String(p._id);
            if (!groups.has(groupKey)) groups.set(groupKey, []);
            groups.get(groupKey).push(p);
        }

        const formatted = [];
        for (const [baseCode, batchDocs] of groups.entries()) {
            const hasBatchRecords = batchDocs.some(d => String(d.Code || '').includes('-'));
            const activeBatches = hasBatchRecords
                ? batchDocs.filter(d => String(d.Code || '').includes('-'))
                : batchDocs;

            // Prefer in-stock batch, then higher stock, then non-empty batch suffix
            const sorted = [...activeBatches].sort((a, b) => {
                const aStock = Number(a.Stock) || 0;
                const bStock = Number(b.Stock) || 0;
                if ((bStock > 0) !== (aStock > 0)) return bStock > 0 ? 1 : -1;
                if (bStock !== aStock) return bStock - aStock;
                return String(b.Batch || '').length - String(a.Batch || '').length;
            });

            const primary = sorted[0];
            const remParts = primary.Remarks ? String(primary.Remarks).split(';') : [];
            const discount = Number(primary.Discount ?? remParts[19] ?? 0) || 0;
            const sgst = Number(primary.SGST ?? remParts[1] ?? 0) || 0;
            const cgst = Number(primary.CGST ?? remParts[14] ?? remParts[1] ?? 0) || 0;
            const packName = primary.PackName || (remParts[18] ? remParts[18].trim() : '') || (primary.Pack > 1 ? `1*${primary.Pack}` : String(primary.Pack || '1'));
            const packSize = primary.Pack > 1 ? primary.Pack : (Number(remParts[5]) > 0 ? Number(remParts[5]) : (primary.Pack || 1));
            const cleanName = String(primary.Name || '').replace(/\s*\[[^\]]*\]$/, '').trim();
            const totalStock = activeBatches.reduce((sum, d) => sum + (Number(d.Stock) || 0), 0);

            formatted.push({
                _id: primary._id,
                PID: primary.Code || String(primary.PID || ''),
                Code: primary.Code,
                BaseCode: baseCode,
                Name: cleanName,
                Company: primary.Company || '',
                Salt: primary.Salt || '',
                Unit: primary.Unit || 'PCS',
                Pack: packSize,
                packName,
                discount,
                sgst,
                cgst,
                totalStock,
                mrp: primary.MRP || 0,
                rateA: primary.Rate || 0,
                stocks: sorted.map(b => {
                    const bRem = b.Remarks ? String(b.Remarks).split(';') : [];
                    return {
                        Code: b.Code,
                        Batch: b.Batch || 'MAIN',
                        Expiry: b.Expiry || '',
                        MRP: b.MRP || 0,
                        RateA: b.Rate || 0,
                        Discount: Number(b.Discount ?? bRem[19] ?? 0) || 0,
                        SGST: Number(b.SGST ?? bRem[1] ?? 0) || 0,
                        CGST: Number(b.CGST ?? bRem[14] ?? bRem[1] ?? 0) || 0,
                        Stock: Number(b.Stock) || 0
                    };
                })
            });

            if (formatted.length >= 25) break;
        }

        res.json({ products: formatted });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

exports.checkStockBulk = async (req, res) => {
    try {
        const { pids = [] } = req.body;
        if (!pids.length) return res.json({ availability: {} });

        const stringPids = pids.map(String);
        const baseCodes = [...new Set(stringPids.map(c => {
            const idx = c.indexOf('-');
            return idx > 0 ? c.slice(0, idx).trim() : c.trim();
        }).filter(Boolean))];
        const numberPids = pids.map(Number).filter(n => !isNaN(n));

        const products = await MargProduct.find({
            $or: [
                { Code: { $in: stringPids } },
                { BaseCode: { $in: baseCodes } },
                { PID: { $in: numberPids } }
            ]
        }).lean();

        const availabilityMap = {};
        pids.forEach(p => {
            const pStr = String(p).trim();
            const pBase = pStr.indexOf('-') > 0 ? pStr.slice(0, pStr.indexOf('-')).trim() : pStr;
            const exact = products.find(prod => prod.Code === pStr || prod.PID === Number(p));
            if (exact) {
                availabilityMap[p] = exact.Stock > 0;
            } else {
                const anyBatchInStock = products.some(prod =>
                    (prod.BaseCode === pBase || String(prod.Code || '').startsWith(`${pBase}-`)) && prod.Stock > 0
                );
                availabilityMap[p] = anyBatchInStock;
            }
        });

        res.json({ availability: availabilityMap });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

exports.triggerSync = async (req, res) => {
    try {
        const result = await margService.sync();
        if (result?.message === 'Sync already in progress') {
            return res.json({ message: 'MARG incremental sync is already in progress.', ...result });
        }
        res.json({
            message: `MARG incremental sync completed (${result?.total || 0} updated records processed).`,
            ...result
        });
    } catch (error) {
        res.status(500).json({ message: error.message || 'MARG sync failed' });
    }
};

exports.syncDispatch = async (req, res) => {
    try {
        const result = await margService.syncDispatchStatus();
        res.json({ message: 'Dispatch status sync completed.', data: result });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};
