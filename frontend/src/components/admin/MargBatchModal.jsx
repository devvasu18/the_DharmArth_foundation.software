import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { calcStripMrp } from '../../utils/margPricing';

/**
 * Parse a MARG expiry string into a comparable timestamp (ms).
 * Missing/invalid expiries sort last (Infinity).
 */
const parseExpiryTimestamp = (exp) => {
    if (!exp) return Number.POSITIVE_INFINITY;
    const str = String(exp).trim();
    if (!str) return Number.POSITIVE_INFINITY;

    if (/^\d{8}$/.test(str)) {
        const y = Number(str.slice(0, 4));
        const m = Number(str.slice(4, 6)) - 1;
        const d = Number(str.slice(6, 8)) || 1;
        return new Date(y, m, d).getTime();
    }
    const slashMatch = str.match(/^(\d{1,2})\/(\d{2,4})$/);
    if (slashMatch) {
        const m = Number(slashMatch[1]) - 1;
        let y = Number(slashMatch[2]);
        if (y < 100) y += 2000;
        return new Date(y, m, 1).getTime();
    }
    const parsed = new Date(str).getTime();
    return Number.isNaN(parsed) ? Number.POSITIVE_INFINITY : parsed;
};

/**
 * Sort batches ascending by expiry date (earliest expiry first).
 */
export const sortBatchesByExpiry = (stocks = []) => {
    return [...stocks].sort((a, b) => parseExpiryTimestamp(a?.Expiry) - parseExpiryTimestamp(b?.Expiry));
};

/**
 * Format stock as strips:loose (e.g. 20 tabs / 15 pack => "1:5") for multi-unit packs,
 * or whole units (e.g. "10 Units") for syrups / single-unit items.
 */
export const formatBatchStock = (stock, packSize, unitLabel = 'Units') => {
    const qty = Number(stock) || 0;
    if (packSize > 1) {
        if (qty < 0) return `${qty} Tabs`;
        const strips = Math.floor(qty / packSize);
        const loose = qty % packSize;
        return `${strips}:${loose}`;
    }
    return `${qty} ${unitLabel || 'Units'}`;
};

const formatExpiryShort = (exp) => {
    if (!exp) return '—';
    const str = String(exp).trim();
    if (/^\d{8}$/.test(str)) {
        return `${Number(str.slice(4, 6))}/${str.slice(2, 4)}`;
    }
    const isoMatch = str.match(/^(\d{4})-(\d{2})/);
    if (isoMatch) {
        return `${Number(isoMatch[2])}/${isoMatch[1].slice(2, 4)}`;
    }
    return str;
};

const MargBatchModal = ({ isOpen, product, batches = [], packSize = 1, onSelect, onClose }) => {
    const [activeIdx, setActiveIdx] = useState(0);
    const rowRefs = useRef([]);

    useEffect(() => {
        if (!isOpen) return;
        setActiveIdx(0);
    }, [isOpen, product?.PID, batches.length]);

    useEffect(() => {
        if (!isOpen) return;
        rowRefs.current[activeIdx]?.scrollIntoView({ block: 'nearest' });
    }, [activeIdx, isOpen]);

    useEffect(() => {
        if (!isOpen) return;

        const handleKeyDown = (e) => {
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                e.stopPropagation();
                setActiveIdx(prev => (batches.length ? Math.min(prev + 1, batches.length - 1) : 0));
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                e.stopPropagation();
                setActiveIdx(prev => Math.max(prev - 1, 0));
            } else if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                if (batches[activeIdx]) {
                    onSelect(batches[activeIdx]);
                }
            } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                onClose();
            }
        };

        // Capture phase ensures Enter/Arrows don't leak to underlying page shortcuts
        window.addEventListener('keydown', handleKeyDown, true);
        return () => window.removeEventListener('keydown', handleKeyDown, true);
    }, [isOpen, batches, activeIdx, onSelect, onClose]);

    if (!isOpen || !product) return null;

    const unitLabel = packSize > 1 ? 'Strip' : (product.Unit || 'Bottle');

    return (
        <div
            onClick={onClose}
            style={{
                position: 'fixed',
                inset: 0,
                backgroundColor: 'rgba(15, 23, 42, 0.55)',
                zIndex: 99999,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '16px'
            }}
        >
            <div
                onClick={(e) => e.stopPropagation()}
                style={{
                    width: '100%',
                    maxWidth: '660px',
                    backgroundColor: '#ffffff',
                    borderRadius: '14px',
                    boxShadow: '0 24px 48px rgba(15, 23, 42, 0.25)',
                    overflow: 'hidden',
                    border: '1px solid #cbd5e1'
                }}
            >
                {/* Header */}
                <div
                    style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '14px 18px',
                        backgroundColor: '#0f172a',
                        color: '#ffffff'
                    }}
                >
                    <div>
                        <div style={{ fontSize: '15px', fontWeight: '800', letterSpacing: '0.2px' }}>
                            {product.Name}
                        </div>
                        <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '2px' }}>
                            Pack: {product.packName || (packSize > 1 ? `1*${packSize} T` : product.Unit || '1')} • Select Batch (Sorted by Expiry)
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        style={{
                            background: 'rgba(255,255,255,0.12)',
                            border: 'none',
                            color: '#ffffff',
                            borderRadius: '8px',
                            width: '32px',
                            height: '32px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer'
                        }}
                    >
                        <X size={18} />
                    </button>
                </div>

                {/* Batch Table */}
                <div style={{ maxHeight: '340px', overflowY: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace' }}>
                        <thead>
                            <tr style={{ backgroundColor: '#f1f5f9', borderBottom: '1.5px solid #cbd5e1', fontSize: '12px', color: '#334155', textAlign: 'left' }}>
                                <th style={{ padding: '10px 14px' }}>BATCH</th>
                                <th style={{ padding: '10px 12px', textAlign: 'right' }}>STOCK</th>
                                <th style={{ padding: '10px 12px' }}>UNIT</th>
                                <th style={{ padding: '10px 12px', textAlign: 'right' }}>M.R.P.</th>
                                <th style={{ padding: '10px 12px', textAlign: 'right' }}>DIS%</th>
                                <th style={{ padding: '10px 14px', textAlign: 'right' }}>EXP.</th>
                            </tr>
                        </thead>
                        <tbody>
                            {batches.map((b, idx) => {
                                const isActive = idx === activeIdx;
                                const isOut = (Number(b.Stock) || 0) <= 0;
                                const stripMrp = calcStripMrp(Number(b.MRP || b.RateA || product.mrp || product.rateA || 0), packSize);
                                return (
                                    <tr
                                        key={`${b.Code || ''}-${b.Batch}-${idx}`}
                                        ref={(el) => { rowRefs.current[idx] = el; }}
                                        onMouseEnter={() => setActiveIdx(idx)}
                                        onClick={() => onSelect(b)}
                                        style={{
                                            cursor: 'pointer',
                                            backgroundColor: isActive ? '#1b4332' : (idx % 2 === 0 ? '#ffffff' : '#f8fafc'),
                                            color: isActive ? '#ffffff' : (isOut ? '#94a3b8' : '#1e3a8a'),
                                            fontWeight: isActive ? '700' : '600',
                                            fontSize: '13.5px',
                                            borderBottom: '1px solid #e2e8f0'
                                        }}
                                    >
                                        <td style={{ padding: '10px 14px' }}>{b.Batch || 'MAIN'}</td>
                                        <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                                            {formatBatchStock(b.Stock, packSize, product.Unit || 'Unit')}
                                        </td>
                                        <td style={{ padding: '10px 12px' }}>{unitLabel}</td>
                                        <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                                            {Number(stripMrp || 0).toFixed(2)}
                                        </td>
                                        <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                                            {Number(b.Discount ?? product.discount ?? 0).toFixed(1)}%
                                        </td>
                                        <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                                            {formatExpiryShort(b.Expiry)}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>

                {/* Footer Hint */}
                <div
                    style={{
                        padding: '10px 16px',
                        backgroundColor: '#f8fafc',
                        borderTop: '1px solid #e2e8f0',
                        fontSize: '12px',
                        color: '#64748b',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center'
                    }}
                >
                    <span>↑ ↓ Move &nbsp;•&nbsp; Enter Select Batch &nbsp;•&nbsp; Esc Cancel</span>
                    {packSize > 1 && <span>Stock format: Strips:Tablets (1:{packSize} pack)</span>}
                </div>
            </div>
        </div>
    );
};

export default MargBatchModal;
