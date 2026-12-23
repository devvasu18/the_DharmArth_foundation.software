import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import api, { API_BASE_URL } from '../services/api';
import { formatShippingAddress } from '../utils/addressHelper';
import {
    Clock,
    FileText,
    Share2,
    ChevronRight,
    Package,
    Truck,
    CheckCircle,
    ArrowLeft,
    Search,
    ShieldCheck,
    Zap,
    MapPin,
    Calendar,
    Phone,
    X,
    Clipboard,
    ExternalLink
} from 'lucide-react';
import toast from 'react-hot-toast';
import './OrderMedicine.css'; // Reuse existing styles
import { useConfirm } from '../context/ConfirmContext';
import Navbar from '../components/layout/Navbar';
import Footer from '../components/layout/Footer';
import { useTranslation } from 'react-i18next';

const OrderHistory = () => {
    const { t, i18n } = useTranslation();
    const isHindi = i18n.language === 'hi';
    const navigate = useNavigate();
    const { showAlert } = useConfirm();
    const [historyTab, setHistoryTab] = useState('prescriptions');
    const [prescriptions, setPrescriptions] = useState([]);
    const [myOrders, setMyOrders] = useState([]);
    const [loading, setLoading] = useState(true);
    const [isSyncing, setIsSyncing] = useState(false);
    const [selectedOrder, setSelectedOrder] = useState(null);
    const [showTrackerModal, setShowTrackerModal] = useState(false);
    const [imageModalSrc, setImageModalSrc] = useState(null);
    const [payingOrderId, setPayingOrderId] = useState(null);

    const loadRazorpay = () => new Promise((resolve) => {
        if (window.Razorpay) return resolve(true);
        const script = document.createElement('script');
        script.src = 'https://checkout.razorpay.com/v1/checkout.js';
        script.onload = () => resolve(true);
        script.onerror = () => resolve(false);
        document.body.appendChild(script);
    });

    const handlePayPendingBalance = async (order) => {
        const bal = Number(order?.advancePaymentDetails?.balanceDue) || 0;
        if (!order || bal <= 0) return;
        setPayingOrderId(order._id);
        try {
            const { data: rzpOrder } = await api.post('/payment/create-order', {
                amount: bal,
                orderId: order._id,
                type: 'order_balance',
                userId: order.user?._id || order.user,
                email: order.user?.email || 'guest@dharmarth.org',
                contact: order.shippingAddress?.phone || order.user?.mobile
            });

            const isLoaded = await loadRazorpay();
            if (!isLoaded) {
                toast.error('Razorpay SDK failed to load. Please check your internet connection.');
                setPayingOrderId(null);
                return;
            }

            const options = {
                key: import.meta.env.VITE_RAZORPAY_KEY_ID,
                amount: rzpOrder.amount,
                currency: rzpOrder.currency,
                name: 'The Dharmarth Medical Foundation',
                description: `Pending Balance for Order #${order._id.slice(-6).toUpperCase()}`,
                order_id: rzpOrder.order_id,
                handler: async (response) => {
                    try {
                        const { data: verifyData } = await api.post('/payment/verify-payment', {
                            razorpay_order_id: response.razorpay_order_id,
                            razorpay_payment_id: response.razorpay_payment_id,
                            razorpay_signature: response.razorpay_signature
                        });
                        if (verifyData.success) {
                            toast.success(isHindi ? 'शेष भुगतान सफल रहा!' : 'Pending payment completed!');
                            await fetchHistory();
                        } else {
                            toast.error('Payment verification failed.');
                        }
                    } catch (err) {
                        toast.error('Error verifying payment.');
                    } finally {
                        setPayingOrderId(null);
                    }
                },
                prefill: {
                    name: order.user?.name || '',
                    contact: order.shippingAddress?.phone || order.user?.mobile || ''
                },
                theme: { color: '#00bfa5' },
                modal: {
                    ondismiss: () => setPayingOrderId(null)
                }
            };

            const rzp = new window.Razorpay(options);
            rzp.open();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to initiate balance payment');
            setPayingOrderId(null);
        }
    };

    useEffect(() => {
        fetchHistory();
    }, []);

    const fetchHistory = async () => {
        setLoading(true);
        try {
            const [pRes, oRes] = await Promise.all([
                api.get('/prescriptions/my'),
                api.get('/orders/my')
            ]);
            setPrescriptions(pRes.data || []);
            setMyOrders(oRes.data || []);
        } catch (err) {
            console.error('Failed to fetch history', err);
            toast.error(t('orderHistory.loadFailed'));
        } finally {
            setLoading(false);
        }
    };

    const handleSync = async () => {
        setIsSyncing(true);
        await fetchHistory();
        setIsSyncing(false);
        toast.success(t('orderHistory.updated'));
    };

    const handleCopyLink = (prescriptionId) => {
        const url = `${window.location.origin}/checkout/${prescriptionId}`;
        navigator.clipboard.writeText(url);
        toast.success(t('orderHistory.linkCopied'));
    };

    const getStatusBadge = (status) => {
        switch (status) {
            case 'Pending': return <span className="status-badge pending">{t('orderHistory.rxStatuses.Pending')}</span>;
            case 'Doctor Approval Pending': return <span className="status-badge review" style={{ background: '#f5f3ff', color: '#7c3aed' }}>Doctor Approval Pending</span>;
            case 'Verified': return <span className="status-badge verified">{t('orderHistory.rxStatuses.Verified')}</span>;
            case 'Rejected': return <span className="status-badge rejected">{t('orderHistory.rxStatuses.Rejected')}</span>;
            case 'Ordered': return <span className="status-badge verified">{t('orderHistory.rxStatuses.Ordered')}</span>;
            default: return <span className="status-badge">{status}</span>;
        }
    };

    const getOrderStatusBadge = (status) => {
        const label = t(`orderHistory.orderStatuses.${status}`, { defaultValue: status });
        switch (status) {
            case 'Payment Pending': return <span className="status-badge pending" style={{ background: '#fffbeb', color: '#d97706' }}>{label}</span>;
            case 'Processing': return <span className="status-badge verified" style={{ background: '#eff6ff', color: '#2563eb' }}>{label}</span>;
            case 'Ready for Packing': return <span className="status-badge verified" style={{ background: '#fef3c7', color: '#d97706' }}>{label}</span>;
            case 'Ready for Dispatch': return <span className="status-badge verified" style={{ background: '#ecfdf5', color: '#059669' }}>{label}</span>;
            case 'In Transit': return <span className="status-badge verified" style={{ background: '#eff6ff', color: '#0369a1' }}>{label}</span>;
            case 'Out for Delivery': return <span className="status-badge verified" style={{ background: '#fdf2f8', color: '#db2777' }}>{label}</span>;
            case 'Delivered': return <span className="status-badge verified" style={{ background: '#f0fdf4', color: '#16a34a' }}>{label}</span>;
            case 'Cancelled': return <span className="status-badge rejected">{label}</span>;
            default: return <span className="status-badge">{label}</span>;
        }
    };

    const getTrackingSteps = (order) => {
        const steps = [
            { id: 'placed', label: t('orderHistory.orderStatuses.Order Placed'), icon: <Clipboard size={20} />, active: true, done: true },
            { id: 'processing', label: t('orderHistory.orderStatuses.Processing'), icon: <Package size={20} />, active: order.status === 'Processing', done: ['Processing', 'Ready for Packing', 'Ready for Dispatch', 'In Transit', 'Out for Delivery', 'Delivered'].includes(order.status) },
            { id: 'packing', label: t('orderHistory.orderStatuses.Ready for Packing'), icon: <Package size={20} />, active: order.status === 'Ready for Packing', done: ['Ready for Packing', 'Ready for Dispatch', 'In Transit', 'Out for Delivery', 'Delivered'].includes(order.status) },
            { id: 'dispatch', label: t('orderHistory.orderStatuses.Ready for Dispatch'), icon: <Truck size={20} />, active: order.status === 'Ready for Dispatch', done: ['Ready for Dispatch', 'In Transit', 'Out for Delivery', 'Delivered'].includes(order.status) },
            { id: 'out', label: t('orderHistory.orderStatuses.Out for Delivery'), icon: <Truck size={20} />, active: order.status === 'In Transit' || order.status === 'Out for Delivery', done: ['In Transit', 'Out for Delivery', 'Delivered'].includes(order.status) },
            { id: 'delivered', label: t('orderHistory.orderStatuses.Delivered'), icon: <CheckCircle size={20} />, active: order.status === 'Delivered', done: order.status === 'Delivered' }
        ];
        return steps;
    };

    return (
        <div className="order-medicine-container">
            <Navbar />
            <div className="order-medicine-main order-history-main">
                <div className="page-header history-header" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '10px' }}>
                    <button
                        type="button"
                        onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/order-medicine'))}
                        style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '8px 14px',
                            borderRadius: '10px',
                            border: '1px solid #cbd5e1',
                            background: '#ffffff',
                            color: '#1e293b',
                            fontWeight: '700',
                            fontSize: '13px',
                            cursor: 'pointer',
                            boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
                        }}
                    >
                        <ArrowLeft size={16} />
                        <span>{t('common.back', { defaultValue: 'Back' })}</span>
                    </button>
                    <div className="header-text">
                        <h1>{t('orderHistory.title')}</h1>
                        <p>{t('orderHistory.subtitle')}</p>
                    </div>
                </div>

                <div className="history-box glass-card history-page-card">
                    <div className="tab-switcher history-tabs">
                        <button
                            className={`tab-btn ${historyTab === 'prescriptions' ? 'active' : ''}`}
                            onClick={() => setHistoryTab('prescriptions')}
                        >
                            {t('orderHistory.prescriptionsTab', { count: prescriptions.length })}
                        </button>
                        <button
                            className={`tab-btn ${historyTab === 'orders' ? 'active' : ''}`}
                            onClick={() => setHistoryTab('orders')}
                        >
                            {t('orderHistory.ordersTab', { count: myOrders.length })}
                        </button>
                    </div>

                    <div className="order-list-premium history-list">
                        {loading ? (
                            <div className="empty-state-cool" style={{ padding: '100px 0' }}>
                                <div className="loader" style={{ borderTopColor: '#3182ce', margin: '0 auto 20px' }}></div>
                                <p>{t('orderHistory.loading')}</p>
                            </div>
                        ) : historyTab === 'prescriptions' ? (
                            prescriptions.length === 0 ? (
                                <div className="empty-state-cool">
                                    <FileText size={64} strokeWidth={1} style={{ opacity: 0.2, marginBottom: '20px' }} />
                                    <p>{t('orderHistory.noPrescriptions')}</p>
                                    <span style={{ color: '#94a3b8' }}>{t('orderHistory.uploadToStart')}</span>
                                </div>
                            ) : (
                                prescriptions.map(p => (
                                    <div key={p._id} className="order-card-premium history-item-card">
                                        <div className="presc-thumb" onClick={() => p.image && setImageModalSrc(p.image)} style={{ cursor: p.image ? 'pointer' : 'default' }}>
                                            {p.image ? (
                                                <img src={p.image.startsWith('http') ? p.image : `${API_BASE_URL}${p.image.startsWith('/') ? '' : '/'}${p.image}`} alt="Presc" />
                                            ) : (
                                                <Package size={48} strokeWidth={1} style={{ opacity: 0.5 }} />
                                            )}
                                        </div>
                                        <div className="order-meta">
                                            <div className="meta-row">
                                                <div className="meta-info">
                                                    <span className="order-date">{new Date(p.createdAt).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}</span>
                                                    <span className="order-id">{t('orderHistory.idPrefix', { id: p._id.slice(-8) })}</span>
                                                    {['Created by Medical/Admin', 'Phone Call Intake'].includes(p.orderSource) && (
                                                        <span style={{
                                                            fontSize: '11px',
                                                            backgroundColor: '#eff6ff',
                                                            color: '#1d4ed8',
                                                            padding: '2px 8px',
                                                            borderRadius: '12px',
                                                            fontWeight: '600',
                                                            display: 'inline-block',
                                                            marginTop: '4px',
                                                            width: 'fit-content'
                                                        }}>
                                                            {t('orderHistory.createdByAdmin')}
                                                        </span>
                                                    )}
                                                </div>
                                                {getStatusBadge(p.status)}
                                            </div>

                                            <div className="meta-footer">
                                                {p.status === 'Verified' ? (
                                                    <div className="history-action-row">
                                                        <button
                                                            className="btn-submit-premium"
                                                            onClick={() => navigate(`/checkout/${p._id}`)}
                                                        >
                                                            <Zap size={18} fill="currentColor" /> {t('orderHistory.checkoutNow')}
                                                        </button>
                                                        <button
                                                            className="btn-action-secondary share-link-btn"
                                                            onClick={() => handleCopyLink(p._id)}
                                                        >
                                                            <Share2 size={16} />
                                                        </button>
                                                        {p.doctorConsultation?.status === 'Approved' && (
                                                            <button
                                                                className="btn-action-secondary"
                                                                style={{ background: '#4f46e5', color: '#fff', border: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px', padding: '9px 14px', borderRadius: '10px', fontWeight: '700', fontSize: '13px', cursor: 'pointer', boxShadow: '0 2px 8px rgba(79, 70, 229, 0.25)' }}
                                                                onClick={async () => {
                                                                    try {
                                                                        const res = await api.get(`/doctor/consultations/${p._id}/pdf`, { responseType: 'blob' });
                                                                        const blobUrl = window.URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
                                                                        const link = document.createElement('a');
                                                                        link.href = blobUrl;
                                                                        link.download = `Doctor_Rx_${p._id.slice(-6).toUpperCase()}.pdf`;
                                                                        document.body.appendChild(link);
                                                                        link.click();
                                                                        link.remove();
                                                                        setTimeout(() => window.URL.revokeObjectURL(blobUrl), 1000);
                                                                    } catch (err) {
                                                                        toast.error(err.response?.data?.message || 'Failed to download Doctor Prescription PDF');
                                                                    }
                                                                }}
                                                            >
                                                                <FileText size={16} />
                                                                {isHindi ? 'डॉक्टर प्रिस्क्रिप्शन PDF' : 'Doctor Rx PDF'}
                                                            </button>
                                                        )}
                                                    </div>
                                                ) : (
                                                    <div className="status-msg-box">
                                                        <p>
                                                            {p.status === 'Pending' ? t('orderHistory.pendingMsg') :
                                                                p.status === 'Doctor Approval Pending' ? 'Awaiting Doctor consultation & approval before checkout.' :
                                                                p.status === 'Rejected' ? t('orderHistory.rejectedMsg', { reason: p.adminNote || t('orderHistory.invalidImage') }) :
                                                                    p.status === 'Ordered' ? t('orderHistory.orderedMsg') :
                                                                        t('orderHistory.underReviewMsg')}
                                                        </p>
                                                        {p.doctorConsultation?.status === 'Approved' && (
                                                            <button
                                                                className="btn-action-secondary"
                                                                style={{ marginTop: '8px', background: '#4f46e5', color: '#fff', border: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px', padding: '9px 14px', borderRadius: '10px', fontWeight: '700', fontSize: '13px', cursor: 'pointer', boxShadow: '0 2px 8px rgba(79, 70, 229, 0.25)' }}
                                                                onClick={async () => {
                                                                    try {
                                                                        const res = await api.get(`/doctor/consultations/${p._id}/pdf`, { responseType: 'blob' });
                                                                        const blobUrl = window.URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
                                                                        const link = document.createElement('a');
                                                                        link.href = blobUrl;
                                                                        link.download = `Doctor_Rx_${p._id.slice(-6).toUpperCase()}.pdf`;
                                                                        document.body.appendChild(link);
                                                                        link.click();
                                                                        link.remove();
                                                                        setTimeout(() => window.URL.revokeObjectURL(blobUrl), 1000);
                                                                    } catch (err) {
                                                                        toast.error(err.response?.data?.message || 'Failed to download Doctor Prescription PDF');
                                                                    }
                                                                }}
                                                            >
                                                                <FileText size={15} />
                                                                {isHindi ? 'डॉक्टर प्रिस्क्रिप्शन PDF डाउनलोड करें' : 'Download Doctor Prescription PDF'}
                                                            </button>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                ))
                            )
                        ) : (
                            myOrders.length === 0 ? (
                                <div className="empty-state-cool">
                                    <Package size={64} strokeWidth={1} style={{ opacity: 0.2, marginBottom: '20px' }} />
                                    <p>{t('orderHistory.noOrders')}</p>
                                    <span style={{ color: '#94a3b8' }}>{t('orderHistory.placeOrderToTrack')}</span>
                                </div>
                            ) : (
                                myOrders.map(order => {
                                    const bal = Number(order.advancePaymentDetails?.balanceDue) || 0;
                                    const isAdv = Boolean(order.advancePaymentDetails?.isAdvanceOrder);
                                    const canPayPending = isAdv && bal > 0 && Boolean(order.advancePaymentDetails?.restockedNotifiedAt);

                                    return (
                                    <div key={order._id} className="order-card-premium history-item-card">
                                        <div
                                            className={`presc-thumb ${!order.prescription?.image ? 'order-package-icon' : ''}`}
                                            onClick={() => order.prescription?.image && setImageModalSrc(order.prescription.image)}
                                            style={{ cursor: order.prescription?.image ? 'pointer' : 'default' }}
                                        >
                                            {order.prescription?.image ? (
                                                <img src={order.prescription.image.startsWith('http') ? order.prescription.image : `${API_BASE_URL}${order.prescription.image.startsWith('/') ? '' : '/'}${order.prescription.image}`} alt="Order Presc" />
                                            ) : (
                                                <Package size={48} strokeWidth={1} />
                                            )}
                                        </div>
                                        <div className="order-meta">
                                            <div className="meta-row">
                                                <div className="meta-info">
                                                    <span className="order-date">{t('orderHistory.orderPrefix', { id: order._id.slice(-8) })}</span>
                                                    <span className="order-id">{new Date(order.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} • ₹{order.totalAmount}</span>
                                                    {['Created by Medical/Admin', 'Phone Call Intake'].includes(order.orderSource) && (
                                                        <span style={{
                                                            fontSize: '11px',
                                                            backgroundColor: '#eff6ff',
                                                            color: '#1d4ed8',
                                                            padding: '2px 8px',
                                                            borderRadius: '12px',
                                                            fontWeight: '600',
                                                            display: 'inline-block',
                                                            marginTop: '4px',
                                                            width: 'fit-content'
                                                        }}>
                                                            {t('orderHistory.createdByAdmin')}
                                                        </span>
                                                    )}
                                                </div>
                                                {getOrderStatusBadge(order.status)}
                                            </div>

                                            {canPayPending && (
                                                <div style={{ marginTop: '10px', padding: '12px 14px', borderRadius: '12px', background: '#fffbeb', border: '1px solid #fcd34d', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                                                    <div>
                                                        <div style={{ fontSize: '13px', fontWeight: '800', color: '#92400e' }}>
                                                            {isHindi ? `शेष राशि देय: ₹${bal.toFixed(2)}` : `Pending Balance Due: ₹${bal.toFixed(2)}`}
                                                        </div>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => handlePayPendingBalance(order)}
                                                        disabled={payingOrderId === order._id}
                                                        style={{ background: '#d97706', color: '#fff', border: 'none', borderRadius: '10px', padding: '8px 14px', fontWeight: '800', fontSize: '13px', cursor: 'pointer', boxShadow: '0 2px 6px rgba(217,119,6,0.25)' }}
                                                    >
                                                        {payingOrderId === order._id
                                                            ? (isHindi ? 'भुगतान खुल रहा है...' : 'Opening Payment...')
                                                            : (isHindi ? `शेष ₹${bal.toFixed(2)} का भुगतान करें` : `Pay Pending ₹${bal.toFixed(2)}`)}
                                                    </button>
                                                </div>
                                            )}

                                            {isAdv && bal > 0 && !order.advancePaymentDetails?.restockedNotifiedAt && (
                                                <div style={{ marginTop: '10px', padding: '10px 12px', borderRadius: '10px', background: '#eff6ff', border: '1px solid #bfdbfe', fontSize: '12px', color: '#1d4ed8', fontWeight: '600' }}>
                                                    {isHindi
                                                        ? `अनुमानित शेष राशि: ₹${bal.toFixed(2)} — स्टॉक आने के बाद भुगतान सक्रिय होगा।`
                                                        : `Estimated remaining balance: ₹${bal.toFixed(2)} — Payment will enable once stock arrives.`}
                                                </div>
                                            )}

                                            <div className="meta-footer history-action-row">
                                                <button
                                                    className="btn-action-primary track-btn-full"
                                                    onClick={() => {
                                                        setSelectedOrder(order);
                                                        setShowTrackerModal(true);
                                                    }}
                                                >
                                                    {t('orderHistory.viewStatus')}
                                                </button>
                                                <button
                                                    className="btn-action-secondary external-link-btn"
                                                    onClick={() => navigate(`/track/${order._id}`)}
                                                >
                                                    {t('orderHistory.trackOrder')} <ExternalLink size={16} />
                                                </button>
                                                {(order.doctorConsultation?.status === 'Approved' || order.prescription?.doctorConsultation?.status === 'Approved') && (
                                                    <button
                                                        className="btn-action-secondary"
                                                        style={{ background: '#4f46e5', color: '#fff', border: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px', padding: '9px 14px', borderRadius: '10px', fontWeight: '700', fontSize: '13px', cursor: 'pointer', boxShadow: '0 2px 8px rgba(79, 70, 229, 0.25)' }}
                                                        onClick={async () => {
                                                            try {
                                                                const res = await api.get(`/orders/public/${order._id}/doctor-prescription`, { responseType: 'blob' });
                                                                const blobUrl = window.URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
                                                                const link = document.createElement('a');
                                                                link.href = blobUrl;
                                                                link.download = `Doctor_Rx_${order._id.slice(-6).toUpperCase()}.pdf`;
                                                                document.body.appendChild(link);
                                                                link.click();
                                                                link.remove();
                                                                setTimeout(() => window.URL.revokeObjectURL(blobUrl), 1000);
                                                            } catch (err) {
                                                                toast.error(err.response?.data?.message || 'Failed to download Doctor Prescription PDF');
                                                            }
                                                        }}
                                                    >
                                                        <FileText size={16} />
                                                        {isHindi ? 'डॉक्टर प्रिस्क्रिप्शन PDF' : 'Doctor Rx PDF'}
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                    );
                                })
                            )
                        )}
                    </div>
                </div>
            </div>

            {/* Tracker Modal */}
            {showTrackerModal && selectedOrder && (
                <div className="order-modal-overlay" onClick={() => setShowTrackerModal(false)}>
                    <div className="premium-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: '600px' }}>
                        <div className="modal-header-gradient">
                            <div>
                                <span className="order-badge">{t('orderHistory.orderTracker')}</span>
                                <h2>{t('orderHistory.orderPrefix', { id: selectedOrder._id.slice(-8) })}</h2>
                            </div>
                            <button className="close-btn-light" onClick={() => setShowTrackerModal(false)}>
                                <X size={20} />
                            </button>
                        </div>

                        <div style={{ padding: '32px' }}>
                            <div className="tracker-timeline" style={{ padding: '20px 0' }}>
                                {getTrackingSteps(selectedOrder).map((step, i, arr) => (
                                    <div key={step.id} className={`timeline-item ${step.active ? 'active' : ''} ${step.done ? 'completed' : ''}`} style={{ display: 'flex', gap: '20px', position: 'relative', paddingBottom: i === arr.length - 1 ? 0 : '30px' }}>
                                        {i !== arr.length - 1 && (
                                            <div style={{ position: 'absolute', left: '20px', top: '40px', bottom: '0', width: '2px', background: step.done ? '#10b981' : '#e2e8f0', zIndex: 1 }}></div>
                                        )}
                                        <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: step.done ? '#10b981' : (step.active ? '#3b82f6' : '#f1f5f9'), display: 'flex', alignItems: 'center', justifyContent: 'center', color: step.done || step.active ? 'white' : '#94a3b8', zIndex: 2 }}>
                                            {step.icon}
                                        </div>
                                        <div style={{ paddingTop: '8px' }}>
                                            <h4 style={{ margin: 0, color: step.done || step.active ? '#1e293b' : '#94a3b8', fontWeight: '700' }}>{step.label}</h4>
                                            {step.done && <p style={{ margin: '4px 0 0 0', fontSize: '13px', color: '#10b981', fontWeight: '600' }}>{t('orderHistory.completed')}</p>}
                                        </div>
                                    </div>
                                ))}
                            </div>

                            <div style={{ marginTop: '30px', padding: '20px', background: '#f8fafc', borderRadius: '16px', border: '1px solid #f1f5f9' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '15px', color: '#475569' }}>
                                    <MapPin size={18} />
                                    <span style={{ fontWeight: '700' }}>{t('orderHistory.deliveryAddress')}</span>
                                </div>
                                <p style={{ margin: 0, color: '#64748b', fontSize: '14px', lineHeight: '1.6' }}>
                                    {formatShippingAddress(selectedOrder.shippingAddress, { includeVillage: true, fallback: 'N/A' })}
                                </p>
                            </div>

                            {(selectedOrder.doctorConsultation?.status === 'Approved' || selectedOrder.prescription?.doctorConsultation?.status === 'Approved') && (
                                <button
                                    type="button"
                                    onClick={() => window.open(`${API_BASE_URL}/api/orders/public/${selectedOrder._id}/doctor-prescription`, '_blank', 'noopener,noreferrer')}
                                    style={{
                                        width: '100%',
                                        marginTop: '14px',
                                        padding: '12px',
                                        borderRadius: '12px',
                                        background: '#4f46e5',
                                        color: '#fff',
                                        border: 'none',
                                        fontWeight: '700',
                                        fontSize: '13px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        gap: '8px',
                                        cursor: 'pointer'
                                    }}
                                >
                                    <FileText size={16} />
                                    {isHindi ? 'डॉक्टर प्रिस्क्रिप्शन PDF डाउनलोड करें' : 'Download Doctor Prescription PDF'}
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Image Viewer Modal */}
            {imageModalSrc && (
                <div className="image-viewer-modal-overlay" onClick={() => setImageModalSrc(null)}>
                    <div className="image-viewer-modal-card" onClick={e => e.stopPropagation()}>
                        <button className="btn-close-viewer" onClick={() => setImageModalSrc(null)}>
                            <X size={32} color="white" />
                        </button>
                        <img src={imageModalSrc.startsWith('http') ? imageModalSrc : `${API_BASE_URL}${imageModalSrc.startsWith('/') ? '' : '/'}${imageModalSrc}`} alt="Prescription Full" />
                    </div>
                </div>
            )}

            <Footer />
        </div>
    );
};

export default OrderHistory;
