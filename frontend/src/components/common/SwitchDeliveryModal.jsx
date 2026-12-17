import React, { useState, useEffect } from 'react';
import { Truck, X } from 'lucide-react';

const SwitchDeliveryModal = ({
    isOpen,
    order,
    targetMode,
    loading,
    onClose,
    onConfirm
}) => {
    const isHome = targetMode === 'Home Delivery';
    const [inputVal, setInputVal] = useState('');

    useEffect(() => {
        if (isOpen && order) {
            setInputVal(
                isHome
                    ? (order.shippingAddress?.zip || '')
                    : (order.shippingAddress?.villageName || order.shippingAddress?.city || '')
            );
        }
    }, [isOpen, order, isHome]);

    if (!isOpen || !order) return null;

    const handleSubmit = (e) => {
        e.preventDefault();
        if (!inputVal.trim()) return;
        onConfirm(inputVal.trim());
    };

    return (
        <div
            style={{
                position: 'fixed',
                inset: 0,
                backgroundColor: 'rgba(15, 23, 42, 0.55)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 2000,
                padding: '16px'
            }}
            onClick={onClose}
        >
            <form
                onSubmit={handleSubmit}
                onClick={(e) => e.stopPropagation()}
                style={{
                    background: '#ffffff',
                    borderRadius: '16px',
                    width: '100%',
                    maxWidth: '420px',
                    overflow: 'hidden',
                    boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.15)'
                }}
            >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Truck size={18} color="#0284c7" />
                        <h3 style={{ margin: 0, fontSize: '15px', fontWeight: '800', color: '#0f172a' }}>
                            {isHome ? 'Switch to Home Delivery (Delhivery)' : 'Switch to Bus / Partner Pickup'}
                        </h3>
                    </div>
                    <button type="button" onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}>
                        <X size={18} />
                    </button>
                </div>

                <div style={{ padding: '20px' }}>
                    <p style={{ margin: '0 0 12px', fontSize: '13px', color: '#475569' }}>
                        Order <strong>#{String(order._id).slice(-6).toUpperCase()}</strong> •{' '}
                        {isHome
                            ? 'Confirm the 6-digit destination pincode to calculate live Delhivery charges.'
                            : 'Confirm the destination village or town to match Village Partner / Bus route.'}
                    </p>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: '#334155', marginBottom: '6px' }}>
                        {isHome ? '6-Digit Pincode *' : 'Village / Town Name *'}
                    </label>
                    <input
                        type="text"
                        value={inputVal}
                        onChange={(e) => setInputVal(isHome ? e.target.value.replace(/\D/g, '').slice(0, 6) : e.target.value)}
                        placeholder={isHome ? 'e.g. 341001' : 'e.g. Sujangarh'}
                        required
                        autoFocus
                        style={{
                            width: '100%',
                            padding: '10px 12px',
                            borderRadius: '10px',
                            border: '1.5px solid #cbd5e1',
                            fontSize: '14px',
                            fontWeight: '600',
                            boxSizing: 'border-box'
                        }}
                    />
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', padding: '14px 20px', background: '#f8fafc', borderTop: '1px solid #e2e8f0' }}>
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={loading}
                        style={{ padding: '8px 16px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff', color: '#334155', fontWeight: '700', fontSize: '13px', cursor: 'pointer' }}
                    >
                        Cancel
                    </button>
                    <button
                        type="submit"
                        disabled={loading || (isHome && inputVal.trim().length !== 6)}
                        style={{
                            padding: '8px 16px',
                            borderRadius: '8px',
                            border: 'none',
                            background: isHome ? '#0284c7' : '#0f766e',
                            color: '#fff',
                            fontWeight: '700',
                            fontSize: '13px',
                            cursor: loading ? 'not-allowed' : 'pointer',
                            opacity: (loading || (isHome && inputVal.trim().length !== 6)) ? 0.65 : 1
                        }}
                    >
                        {loading ? 'Updating...' : 'Confirm Switch'}
                    </button>
                </div>
            </form>
        </div>
    );
};

export default SwitchDeliveryModal;
