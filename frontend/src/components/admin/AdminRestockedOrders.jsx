import React, { useState, useEffect, useRef } from 'react';
import api from '../../services/api';
import toast from 'react-hot-toast';
import {
    Sparkles, PackageCheck, AlertCircle, IndianRupee,
    ArrowRight, CheckCircle, RefreshCw, Send, Clock, RotateCcw, BellRing
} from 'lucide-react';
import './AdminRestockedOrders.css';

const AdminRestockedOrders = () => {
    const [orders, setOrders] = useState([]);
    const [loading, setLoading] = useState(true);
    const [selectedOrder, setSelectedOrder] = useState(null);
    const [revisedTotal, setRevisedTotal] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [confirmModal, setConfirmModal] = useState(null);
    const [restockedPids, setRestockedPids] = useState({});
    const [restockAlarmActive, setRestockAlarmActive] = useState(false);
    const prevCountRef = useRef(0);
    const prevReadyCountRef = useRef(0);

    const playRestockAlarm = () => {
        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;
            const audioCtx = new AudioCtx();
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(980, audioCtx.currentTime);
            gain.gain.setValueAtTime(0.12, audioCtx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.9);
            osc.connect(gain);
            gain.connect(audioCtx.destination);
            osc.start();
            osc.stop(audioCtx.currentTime + 0.9);
        } catch (e) {
            // Browser autoplay policy may block until user interacts
        }
    };

    useEffect(() => {
        fetchRestockedOrders();
        const interval = setInterval(() => {
            fetchRestockedOrders(true);
        }, 30000);
        return () => clearInterval(interval);
    }, []);

    const fetchRestockedOrders = async (isPoll = false) => {
        if (!isPoll) {
            setLoading(true);
            try {
                await api.post('/orders/advance-orders/check-restock');
            } catch (e) {
                // Non-fatal
            }
        }
        try {
            const res = await api.get('/orders/advance-orders/restocked');
            const list = res.data || [];
            setOrders(list);

            // Check MARG ERP stock for shortlisted items in advance orders
            const pids = [];
            list.forEach(o => {
                (o.items || []).forEach(it => {
                    if (it.fulfillmentStatus === 'Shortlisted' && it.margPID) {
                        pids.push(it.margPID);
                    }
                });
            });

            let availability = {};
            if (pids.length > 0) {
                try {
                    const stockRes = await api.post('/marg/check-stock-bulk', { pids: [...new Set(pids)] });
                    availability = stockRes.data?.availability || {};
                    setRestockedPids(availability);
                } catch (err) {
                    // Non-fatal if MARG is offline
                }
            }

            const readyOrdersCount = list.filter(o =>
                Boolean(o.advancePaymentDetails?.restockedAt) ||
                (o.items || []).some(it => it.fulfillmentStatus === 'Shortlisted' && it.margPID && availability[it.margPID] === true)
            ).length;

            if (
                (prevCountRef.current > 0 && list.length > prevCountRef.current) ||
                (readyOrdersCount > prevReadyCountRef.current)
            ) {
                setRestockAlarmActive(true);
                playRestockAlarm();
                toast.success('Advance order medicine stock arrived! Ready for completion.', { duration: 6000 });
            } else if (readyOrdersCount > 0 && !isPoll) {
                setRestockAlarmActive(true);
            }

            prevCountRef.current = list.length;
            prevReadyCountRef.current = readyOrdersCount;
        } catch (error) {
            console.error(error);
            if (!isPoll) toast.error('Failed to load restocked advance orders');
        } finally {
            if (!isPoll) setLoading(false);
        }
    };

    const handleSelectOrder = (order) => {
        setSelectedOrder(order);
        setRevisedTotal(order.totalAmount || '');
    };

    const openRecalculateConfirm = () => {
        if (!selectedOrder) return;
        const newTotal = Number(revisedTotal) || 0;
        const advancePaid = Number(selectedOrder.advancePaymentDetails?.advanceAmountPaid) || 0;
        const pendingBalance = Math.max(0, newTotal - advancePaid);

        setConfirmModal({
            type: 'recalculate',
            title: 'Confirm Price & Send to Packing',
            message: `Update total to ₹${newTotal.toFixed(2)} (Advance Paid: ₹${advancePaid.toFixed(2)}, Net Pending: ₹${pendingBalance.toFixed(2)}) and move order #${selectedOrder._id.slice(-8).toUpperCase()} to Ready for Packing?`,
            confirmLabel: 'Confirm & Send to Packing',
            variant: 'primary'
        });
    };

    const handleRecalculate = async () => {
        if (!selectedOrder) return;
        setSubmitting(true);
        try {
            await api.post(`/orders/${selectedOrder._id}/recalculate-price`, {
                revisedTotal: Number(revisedTotal)
            });
            toast.success('Price recalculated! Order moved to Ready for Packing.');
            setConfirmModal(null);
            setSelectedOrder(null);
            fetchRestockedOrders();
        } catch (error) {
            console.error(error);
            toast.error('Failed to update price');
        } finally {
            setSubmitting(false);
        }
    };

    const openRefundConfirm = () => {
        if (!selectedOrder) return;
        const shortlisted = (selectedOrder.items || []).filter(i => i.fulfillmentStatus === 'Shortlisted');
        const inStock = (selectedOrder.items || []).filter(i => i.fulfillmentStatus !== 'Shortlisted' && i.fulfillmentStatus !== 'Cancelled');
        const isPartial = inStock.length > 0 && shortlisted.length > 0;
        const estRefund = isPartial
            ? Math.min(selectedOrder.advancePaymentDetails?.advanceAmountPaid || 0, Number((shortlisted.reduce((s, i) => s + (Number(i.price) || 0), 0) * 0.5).toFixed(2)))
            : (selectedOrder.advancePaymentDetails?.advanceAmountPaid || 0);

        const confirmMsg = isPartial
            ? `Refund ₹${estRefund} (50% advance for ${shortlisted.length} unavailable item(s)) directly to customer's UPI/Card/Bank via Razorpay and pack the ${inStock.length} in-stock item(s)?`
            : `Refund full advance ₹${estRefund} directly to customer's UPI/Card/Bank via Razorpay and cancel this order?`;

        setConfirmModal({
            type: 'refund',
            title: 'Confirm Razorpay Advance Refund',
            message: confirmMsg,
            confirmLabel: 'Confirm Refund',
            variant: 'danger'
        });
    };

    const handleRefundAdvance = async () => {
        if (!selectedOrder) return;
        setSubmitting(true);
        try {
            const res = await api.post(`/orders/${selectedOrder._id}/refund-advance`);
            toast.success(res.data.message || 'Refund processed successfully');
            setConfirmModal(null);
            setSelectedOrder(null);
            fetchRestockedOrders();
        } catch (error) {
            console.error(error);
            toast.error(error.response?.data?.message || 'Failed to process advance refund');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="restocked-orders-page">
            <div className="restocked-header">
                <div>
                    <h1>
                        <Sparkles className="icon-sparkle" />
                        Restocked Advance Orders Queue
                    </h1>
                    <p>Fulfill waiting advance orders whose out-of-stock items have arrived in MARG ERP. Recalculate price hikes and trigger packing.</p>
                </div>
                <button className="btn-refresh" onClick={() => fetchRestockedOrders(false)}>
                    <RefreshCw size={16} /> Refresh Restock Queue
                </button>
            </div>

            {restockAlarmActive && (
                <div style={{
                    background: '#fef3c7',
                    border: '1.5px solid #f59e0b',
                    borderRadius: '12px',
                    padding: '12px 18px',
                    marginBottom: '16px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px'
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: '#92400e', fontWeight: '700', fontSize: '14px' }}>
                        <BellRing size={20} color="#d97706" />
                        <span>Restock Arrival Alert: Advance order medicines have arrived in MARG ERP! Please recalculate & complete orders.</span>
                    </div>
                    <button
                        type="button"
                        onClick={() => setRestockAlarmActive(false)}
                        style={{ background: '#d97706', color: '#fff', border: 'none', borderRadius: '8px', padding: '6px 12px', fontSize: '12px', fontWeight: '700', cursor: 'pointer' }}
                    >
                        Acknowledge
                    </button>
                </div>
            )}

            {loading ? (
                <div className="loading-card">
                    <Clock className="spin-icon" />
                    <p>Checking incoming MARG batches...</p>
                </div>
            ) : orders.length === 0 ? (
                <div className="empty-restock-card">
                    <PackageCheck size={48} className="empty-icon" />
                    <h3>No Pending Restocked Orders</h3>
                    <p>All backordered items have either been packed or are currently awaiting arrival from distributors.</p>
                </div>
            ) : (
                <div className="restocked-grid">
                    <div className="orders-table-card">
                        <h2>Waiting Orders ({orders.length})</h2>
                        <div className="table-responsive">
                            <table>
                                <thead>
                                    <tr>
                                        <th>Order ID</th>
                                        <th>Customer</th>
                                        <th>Items / Products</th>
                                        <th>Tentative Rate</th>
                                        <th>Advance Paid</th>
                                        <th>Status</th>
                                        <th>Action</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {orders.map((o) => {
                                        const advancePaid = o.advancePaymentDetails?.advanceAmountPaid || 0;
                                        const isRestocked = Boolean(o.advancePaymentDetails?.restockedAt) ||
                                            (o.items || []).some(it => it.fulfillmentStatus === 'Shortlisted' && it.margPID && restockedPids[it.margPID] === true);
                                        return (
                                            <tr key={o._id} className={selectedOrder?._id === o._id ? 'selected-row' : ''}>
                                                <td>
                                                    <strong>#{o._id.slice(-6).toUpperCase()}</strong>
                                                    {isRestocked && (
                                                        <div style={{ fontSize: '10px', fontWeight: '700', color: '#15803d', background: '#dcfce7', padding: '2px 6px', borderRadius: '6px', display: 'inline-block', marginTop: '3px' }}>
                                                            ✓ Stock Arrived
                                                        </div>
                                                    )}
                                                </td>
                                                <td>
                                                    <div>{o.user?.name || 'Customer'}</div>
                                                    <small className="text-muted">{o.user?.mobile}</small>
                                                </td>
                                                <td>
                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', maxWidth: '220px' }}>
                                                        {(o.items || []).map((it, idx) => (
                                                            <div key={idx} style={{ fontSize: '12px', lineHeight: '1.3' }}>
                                                                <span style={{ fontWeight: '600', color: '#1e293b' }}>
                                                                    {it.name || it.medicineName || 'Medicine'}
                                                                </span>
                                                                {it.fulfillmentStatus === 'Shortlisted' && (
                                                                    <span style={{ marginLeft: '5px', fontSize: '10px', fontWeight: '700', color: '#b45309', background: '#fef3c7', padding: '1px 5px', borderRadius: '4px' }}>
                                                                        Advance
                                                                    </span>
                                                                )}
                                                            </div>
                                                        ))}
                                                    </div>
                                                </td>
                                                <td>₹{o.totalAmount}</td>
                                                <td><span className="advance-tag">₹{advancePaid}</span></td>
                                                <td><span className="status-pill">{o.status}</span></td>
                                                <td>
                                                    <button
                                                        className="btn-recalculate-view"
                                                        onClick={() => handleSelectOrder(o)}
                                                    >
                                                        Review & Recalculate
                                                    </button>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    {/* Price Revision Workspace */}
                    {selectedOrder && (
                        <div className="revision-panel-card">
                            <h3>Recalculate Batch Price & Move to Packing</h3>
                            <div className="order-summary-box">
                                <p><strong>Order:</strong> #{selectedOrder._id.slice(-6).toUpperCase()}</p>
                                <p><strong>Customer:</strong> {selectedOrder.user?.name} ({selectedOrder.user?.mobile})</p>
                                <div style={{ margin: '8px 0', padding: '8px 10px', borderRadius: '8px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                                    <div style={{ fontSize: '11px', fontWeight: '700', color: '#64748b', textTransform: 'uppercase', marginBottom: '4px' }}>
                                        Order Items ({(selectedOrder.items || []).length})
                                    </div>
                                    {(selectedOrder.items || []).map((it, idx) => (
                                        <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', padding: '2px 0', gap: '8px' }}>
                                            <span style={{ color: '#0f172a', fontWeight: '600' }}>
                                                {it.name || it.medicineName || 'Medicine'}
                                                {it.fulfillmentStatus === 'Shortlisted' && (
                                                    <span style={{ marginLeft: '5px', fontSize: '10px', fontWeight: '700', color: '#b45309', background: '#fef3c7', padding: '1px 5px', borderRadius: '4px' }}>
                                                        Shortlisted
                                                    </span>
                                                )}
                                            </span>
                                            <span style={{ color: '#475569', whiteSpace: 'nowrap' }}>₹{(Number(it.price) || 0).toFixed(2)}</span>
                                        </div>
                                    ))}
                                </div>
                                <div className="math-row">
                                    <span>Advance Paid (Token):</span>
                                    <strong>₹{selectedOrder.advancePaymentDetails?.advanceAmountPaid || 0}</strong>
                                </div>
                            </div>

                            <div className="form-group">
                                <label>Incoming MARG Final Batch Total (₹):</label>
                                <input
                                    type="number"
                                    value={revisedTotal}
                                    onChange={(e) => setRevisedTotal(e.target.value)}
                                    placeholder="Enter new total based on MARG MRP"
                                />
                   
                            </div>

                            {(() => {
                                const deliveryCharge = Number(selectedOrder.financials?.deliveryCharge) || 0;
                                const platformFee = Number(selectedOrder.financials?.platformFee) || 0;
                                const origTotal = Number(selectedOrder.advancePaymentDetails?.originalEstimatedTotal ?? selectedOrder.totalAmount ?? 0);
                                const origProductTotal = Number(Math.max(0, origTotal - deliveryCharge - platformFee).toFixed(2));
                                const newTotalNum = Number(revisedTotal) || 0;
                                const newProductTotal = Number(Math.max(0, newTotalNum - deliveryCharge - platformFee).toFixed(2));
                                const priceDiff = Number((newProductTotal - origProductTotal).toFixed(2));
                                const advPaid = Number(selectedOrder.advancePaymentDetails?.advanceAmountPaid) || 0;
                                return (
                                    <div className="balance-calc-preview">
                                        <div className="calc-row">
                                            <span>Original Medicine Total (Excl. Delivery):</span>
                                            <span>₹{origProductTotal.toFixed(2)}</span>
                                        </div>
                                        <div className="calc-row">
                                            <span>New Medicine Total (Excl. Delivery):</span>
                                            <span>₹{newProductTotal.toFixed(2)}</span>
                                        </div>
                                        <div className="calc-row" style={{
                                            fontWeight: '700',
                                            color: priceDiff > 0 ? '#b45309' : (priceDiff < 0 ? '#15803d' : '#64748b')
                                        }}>
                                            <span>Price Change (After Restock):</span>
                                            <span>
                                                {priceDiff === 0
                                                    ? '₹0.00 (No change)'
                                                    : `${priceDiff > 0 ? '+' : '-'}₹${Math.abs(priceDiff).toFixed(2)} (${priceDiff > 0 ? 'Increase' : 'Decrease'})`}
                                            </span>
                                        </div>
                                        {deliveryCharge > 0 && (
                                            <div className="calc-row">
                                                <span>Delivery Charge (2nd Payment):</span>
                                                <span>+ ₹{deliveryCharge.toFixed(2)}</span>
                                            </div>
                                        )}
                                        <div className="calc-row">
                                            <span>New Total Amount:</span>
                                            <span>₹{newTotalNum.toFixed(2)}</span>
                                        </div>
                                        <div className="calc-row">
                                            <span>Less Advance Paid:</span>
                                            <span>- ₹{advPaid.toFixed(2)}</span>
                                        </div>
                                        <div className="calc-row total">
                                            <span>Net Pending Balance Due:</span>
                                            <strong>
                                                ₹{Math.max(0, newTotalNum - advPaid).toFixed(2)}
                                            </strong>
                                        </div>
                                    </div>
                                );
                            })()}

                            {selectedOrder.advancePaymentDetails?.restockedNotifiedAt && selectedOrder.status === 'Advance Paid' ? (
                                <div style={{
                                    padding: '12px 14px',
                                    borderRadius: '10px',
                                    background: '#ecfdf5',
                                    border: '1px solid #86efac',
                                    color: '#166534',
                                    fontSize: '13px',
                                    lineHeight: '1.45',
                                    marginBottom: '6px'
                                }}>
                                    <div style={{ fontWeight: '800', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                                        <CheckCircle size={16} /> Price Confirmed & Customer Notified
                                    </div>
                                    <div>
                                        Awaiting customer's remaining payment (<strong>₹{(Number(selectedOrder.advancePaymentDetails?.balanceDue) || 0).toFixed(2)}</strong>) or Partner COD selection before moving to Packing Station.
                                    </div>
                                    <button
                                        type="button"
                                        disabled={submitting}
                                        onClick={openRecalculateConfirm}
                                        style={{
                                            marginTop: '10px',
                                            padding: '7px 12px',
                                            borderRadius: '8px',
                                            border: '1px solid #16a34a',
                                            background: '#ffffff',
                                            color: '#15803d',
                                            fontWeight: '700',
                                            fontSize: '12px',
                                            cursor: 'pointer'
                                        }}
                                    >
                                        Update Revised Price & Re-notify
                                    </button>
                                </div>
                            ) : (
                                <button
                                    type="button"
                                    className="btn-confirm-revision"
                                    disabled={submitting}
                                    onClick={openRecalculateConfirm}
                                >
                                    <Send size={16} /> Confirm Price & Send to Packing
                                </button>
                            )}

                            <button
                                type="button"
                                style={{
                                    marginTop: '10px',
                                    width: '100%',
                                    padding: '10px',
                                    borderRadius: '10px',
                                    border: '1px solid #fca5a5',
                                    background: '#fff1f2',
                                    color: '#be123c',
                                    fontWeight: '700',
                                    fontSize: '13px',
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '6px'
                                }}
                                disabled={submitting}
                                onClick={openRefundConfirm}
                            >
                                <RotateCcw size={15} /> Refund Unavailable Item(s) via Razorpay & Notify Customer
                            </button>
                        </div>
                    )}
                </div>
            )}

            {confirmModal && (
                <div
                    style={{
                        position: 'fixed',
                        inset: 0,
                        backgroundColor: 'rgba(15, 23, 42, 0.55)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        zIndex: 1200,
                        padding: '16px'
                    }}
                    onClick={() => !submitting && setConfirmModal(null)}
                >
                    <div
                        style={{
                            width: '100%',
                            maxWidth: '440px',
                            background: '#ffffff',
                            borderRadius: '16px',
                            padding: '22px',
                            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.15)',
                            border: '1px solid #e2e8f0'
                        }}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                            <AlertCircle
                                size={22}
                                color={confirmModal.variant === 'danger' ? '#be123c' : '#0f766e'}
                            />
                            <h3 style={{ margin: 0, fontSize: '17px', fontWeight: '800', color: '#0f172a' }}>
                                {confirmModal.title}
                            </h3>
                        </div>
                        <p style={{ margin: '0 0 20px 0', fontSize: '14px', lineHeight: '1.5', color: '#475569' }}>
                            {confirmModal.message}
                        </p>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                            <button
                                type="button"
                                disabled={submitting}
                                onClick={() => setConfirmModal(null)}
                                style={{
                                    padding: '9px 16px',
                                    borderRadius: '10px',
                                    border: '1px solid #cbd5e1',
                                    background: '#f8fafc',
                                    color: '#334155',
                                    fontWeight: '700',
                                    fontSize: '13px',
                                    cursor: submitting ? 'not-allowed' : 'pointer'
                                }}
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                disabled={submitting}
                                onClick={confirmModal.type === 'refund' ? handleRefundAdvance : handleRecalculate}
                                style={{
                                    padding: '9px 16px',
                                    borderRadius: '10px',
                                    border: 'none',
                                    background: confirmModal.variant === 'danger' ? '#be123c' : '#0f766e',
                                    color: '#ffffff',
                                    fontWeight: '700',
                                    fontSize: '13px',
                                    cursor: submitting ? 'not-allowed' : 'pointer'
                                }}
                            >
                                {submitting ? 'Processing...' : confirmModal.confirmLabel}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default AdminRestockedOrders;
