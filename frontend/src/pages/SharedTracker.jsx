import React, { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import api, { API_BASE_URL } from '../services/api';
import { formatShippingAddress } from '../utils/addressHelper';
import {
    Truck,
    CheckCircle,
    Clock,
    MapPin,
    ChevronLeft,
    Box,
    ShoppingBag,
    Phone,
    User,
    Shield,
    FileText
} from 'lucide-react';
import './OrderMedicine.css'; // Reuse styles

const getStatusIndex = (status) => {
    if (status === 'Awaiting Approval') return 0;
    if (status === 'Payment Pending' || status === 'Doctor Consultation Pending') return 0;
    if (status === 'Advance Paid' || status === 'Processing') return 1;
    if (status === 'Ready for Packing') return 2;
    if (status === 'Ready for Dispatch' || status === 'Dispatched' || status === 'Assigned to Bus') return 3;
    if (['In Transit', 'Reached Destination', 'Arrived at Partner Shop', 'Ready for Direct Bus Pickup', 'Out for Delivery'].includes(status)) return 4;
    if (status === 'Delivered') return 5;
    return 1;
};

const SharedTracker = () => {
    const { i18n } = useTranslation();
    const isHindi = i18n.language === 'hi' || i18n.language?.startsWith('hi');
    const { orderId } = useParams();
    const [order, setOrder] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [imageModalSrc, setImageModalSrc] = useState(null);
    const [payingBalance, setPayingBalance] = useState(false);
    const [pharmacyConfig, setPharmacyConfig] = useState(null);

    useEffect(() => {
        fetchOrder();
        api.get('/settings/pharmacy/public')
            .then(res => setPharmacyConfig(res.data))
            .catch(() => {});
    }, [orderId]);

    const loadRazorpay = () => {
        if (window.Razorpay) return Promise.resolve(true);
        return new Promise((resolve) => {
            const script = document.createElement('script');
            script.src = 'https://checkout.razorpay.com/v1/checkout.js';
            script.onload = () => resolve(true);
            script.onerror = () => resolve(false);
            document.body.appendChild(script);
        });
    };

    const handlePayPendingBalance = async () => {
        if (!order || !order.advancePaymentDetails?.balanceDue) return;
        setPayingBalance(true);
        try {
            const { data: rzpOrder } = await api.post('/payment/create-order', {
                amount: order.advancePaymentDetails.balanceDue,
                orderId: order._id,
                type: 'order_balance',
                userId: order.user?._id || order.user,
                email: order.user?.email || 'guest@dharmarth.org',
                contact: order.shippingAddress?.phone || order.user?.mobile
            });

            const isLoaded = await loadRazorpay();
            if (!isLoaded) {
                alert('Razorpay SDK failed to load. Please check your internet connection.');
                setPayingBalance(false);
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
                            await fetchOrder();
                        } else {
                            alert('Payment verification failed.');
                        }
                    } catch (err) {
                        alert('Error verifying payment.');
                    } finally {
                        setPayingBalance(false);
                    }
                },
                prefill: {
                    name: order.user?.name || '',
                    contact: order.shippingAddress?.phone || order.user?.mobile || ''
                },
                theme: { color: '#00bfa5' },
                modal: {
                    ondismiss: () => setPayingBalance(false)
                }
            };

            const rzp = new window.Razorpay(options);
            rzp.open();
        } catch (err) {
            alert(err.response?.data?.message || 'Failed to initiate balance payment');
            setPayingBalance(false);
        }
    };

    const isPartnerCodAvailableForOrder = (() => {
        if (!order || pharmacyConfig?.allowPartnerCod !== true) return false;
        const allowedLocs = String(pharmacyConfig?.partnerCodLocations || '')
            .split(',')
            .map(s => s.trim().toLowerCase())
            .filter(Boolean);
        if (allowedLocs.length === 0) return false;
        const pin = String(order.shippingAddress?.zip || '').trim().toLowerCase();
        const village = String(order.shippingAddress?.villageName || '').trim().toLowerCase();
        const city = String(order.shippingAddress?.city || '').trim().toLowerCase();
        return Boolean(
            (pin && allowedLocs.includes(pin)) ||
            (village && allowedLocs.includes(village)) ||
            (city && allowedLocs.includes(city))
        );
    })();

    const handleSelectBalancePartnerCod = async () => {
        if (!order || !order.advancePaymentDetails?.balanceDue) return;
        setPayingBalance(true);
        try {
            await api.post(`/orders/public/${order._id}/balance-partner-cod`);
            await fetchOrder();
        } catch (err) {
            alert(err.response?.data?.message || 'Failed to switch balance to Partner COD');
        } finally {
            setPayingBalance(false);
        }
    };

    const fetchOrder = async (retryAttempt = 0) => {
        if (!orderId || orderId === 'undefined' || orderId === 'null') {
            setError('Order Details Not Found');
            setLoading(false);
            return;
        }
        if (retryAttempt === 0) {
            setLoading(true);
            setError(null);
        }
        try {
            const res = await api.get(`/orders/public/${orderId}`);
            setOrder(res.data);
            setError(null);
            setLoading(false);
        } catch (err) {
            if (retryAttempt < 2) {
                setTimeout(() => fetchOrder(retryAttempt + 1), 600);
                return;
            }
            setError(err.response?.data?.message || 'Order Details Not Found');
            setLoading(false);
        }
    };

    if (loading) return (
        <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#f8fafc' }}>
            <div className="order-loader" style={{ width: '40px', height: '40px', border: '3px solid #e2e8f0', borderTopColor: '#3b82f6', borderRadius: '50%', animation: 'spin 1s linear infinite' }}></div>
            <p style={{ marginTop: '15px', color: '#64748b', fontWeight: '600' }}>Securing Tracker Channel...</p>
        </div>
    );

    if (error) return (
        <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#f8fafc', padding: '20px', textAlign: 'center' }}>
            <div style={{ background: '#fee2e2', color: '#ef4444', padding: '20px', borderRadius: '20px', maxWidth: '400px' }}>
                <Shield size={48} style={{ marginBottom: '15px' }} />
                <h2>Link Expired or Invalid</h2>
                <p>{error}</p>
            </div>
            <div style={{ display: 'flex', gap: '10px', marginTop: '20px' }}>
                <button onClick={() => fetchOrder(0)} style={{ padding: '10px 20px', borderRadius: '12px', border: '1px solid #cbd5e1', background: 'white', color: '#1e293b', fontWeight: '600', cursor: 'pointer' }}>Retry</button>
                <button onClick={() => window.location.href = '/'} style={{ padding: '10px 20px', borderRadius: '12px', border: 'none', background: '#3b82f6', color: 'white', fontWeight: '600', cursor: 'pointer' }}>Go to Home</button>
            </div>
        </div>
    );

    return (
        <div className="shared-tracker-page" style={{ minHeight: '100vh', background: '#f1f5f9', padding: '20px 10px' }}>
            <div className="premium-modal" style={{ margin: '0 auto', maxWidth: '1500px', background: 'white', border: '1px solid #e2e8f0', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)', borderRadius: '24px', overflow: 'hidden' }}>
                <div className="modal-header-gradient" style={{ background: 'linear-gradient(135deg, #1e293b 0%, #334155 100%)', color: 'white', padding: '30px 40px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '20px' }}>
                    <div>
                        <h2 style={{ margin: 0, fontSize: '24px', fontWeight: '800', letterSpacing: '-0.5px' }}>Order Tracker</h2>
                        <p style={{ margin: '5px 0 0 0', opacity: 0.7, fontSize: '13px' }}>Real-time Pharmacy Logistics Trace</p>
                    </div>
                    <div className="order-badge" style={{ background: 'rgba(255,255,255,0.08)', color: 'white', padding: '8px 16px', borderRadius: '12px', fontSize: '10px', fontWeight: '800', border: '1px solid rgba(255,255,255,0.15)', textTransform: 'uppercase', letterSpacing: '1px' }}>
                        ORDER ID: <span style={{ marginLeft: '5px', opacity: 1, color: '#60a5fa' }}>#{order._id.substring(order._id.length - 8).toUpperCase()}</span>
                    </div>
                </div>

                <div className="modal-body-premium" style={{ padding: '30px' }}>
                    {/* Progress Bar */}
                    <div className="status-progress-bar" style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '40px', position: 'relative' }}>
                        {/* Progress Line Fill */}
                        <div className="progress-line-fill" style={{
                            position: 'absolute',
                            top: '8px',
                            left: '10px',
                            width: `${(() => {
                                const idx = getStatusIndex(order.status);
                                return idx >= 0 ? (idx / 5) * 100 : 0;
                            })()}%`,
                            height: '2px',
                            background: '#38a169',
                            zIndex: 1,
                            transition: 'width 0.4s ease'
                        }}></div>

                        {(() => {
                            const currentIdx = getStatusIndex(order.status);
                            const steps = [
                                { label: 'Pending', idx: 0 },
                                { label: 'Processing', idx: 1 },
                                { label: 'Packed', idx: 2 },
                                { label: 'Ready to Ship', idx: 3 },
                                { label: 'Shipping', idx: 4 },
                                { label: 'Delivered', idx: 5 }
                            ];
                            return steps.map(step => (
                                <div key={step.idx} className={`progress-step ${currentIdx >= step.idx ? 'active' : ''}`}>
                                    <div className="step-point"></div>
                                    <span>{step.label}</span>
                                </div>
                            ));
                        })()}
                    </div>

                    {(() => {
                        const hasDispatchInfo = ['Assigned to Bus', 'Dispatched', 'In Transit', 'Reached Destination', 'Arrived at Partner Shop', 'Ready for Direct Bus Pickup', 'Out for Delivery', 'Delivered'].includes(order.status) || Boolean(order.dispatchDetails?.busNumber) || Boolean(order.delhiveryDetails?.waybill);
                        return (
                            <div className="premium-grid" style={{
                                display: 'grid',
                                gridTemplateColumns: hasDispatchInfo ? '1.1fr 0.9fr' : '1fr',
                                gap: '30px',
                                maxWidth: hasDispatchInfo ? '100%' : '600px',
                                margin: '0 auto'
                            }}>
                                {/* Box 1: Dispatch & Logistics */}
                                {hasDispatchInfo && (
                                    <section className="customer-info-pane" style={{ display: 'flex', flexDirection: 'column', minHeight: '550px', background: 'white', borderRadius: '20px', border: '2px solid #e2e8f0', overflow: 'hidden', boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05)' }}>
                                        <div className="pane-header" style={{ background: '#f8fafc', padding: '14px 20px', borderBottom: '2px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'flex-start', gap: '10px' }}>
                                            <div className="icon-circle" style={{ width: '32px', height: '32px', background: '#eff6ff', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#2563eb' }}><Truck size={18} /></div>
                                            <h3 style={{ fontSize: '13px', fontWeight: '800', textTransform: 'uppercase', margin: 0, color: '#1e293b' }}>
                                                {order.deliveryMode === 'Home Delivery'
                                                    ? (isHindi ? 'Delhivery होम डिलीवरी ट्रैकिंग' : 'Delhivery Courier Tracking')
                                                    : (isHindi ? 'डिस्पैच और लॉजिस्टिक्स' : 'Dispatch & Logistics')}
                                            </h3>
                                        </div>
                                        <div className="pane-content" style={{ padding: '24px', flex: 1, display: 'flex', flexDirection: 'column', gap: '20px' }}>
                                            {/* Partner Shop Status Alert */}
                                            {order.status === 'Arrived at Partner Shop' && (
                                                <div style={{ background: '#ecfdf5', border: '1px solid #10b981', borderRadius: '12px', padding: '14px' }}>
                                                    <div style={{ fontWeight: '800', color: '#047857', fontSize: '13px' }}>
                                                        🏪 पार्सल पार्टनर दुकान पर पहुँच चुका है!
                                                    </div>
                                                    <div style={{ fontSize: '13px', color: '#065f46', marginTop: '4px' }}>
                                                        दुकान: <strong>{order.partnerShop?.shopName || 'गाँव पार्टनर शॉप'}</strong> {order.partnerShop?.location ? `(${order.partnerShop.location})` : ''}
                                                    </div>
                                                    {order.partnerShop?.pickupOtp && (
                                                        <div style={{ marginTop: '6px', fontSize: '14px', fontWeight: '900', color: '#065f46' }}>
                                                            पिकअप OTP: {order.partnerShop.pickupOtp}
                                                        </div>
                                                    )}
                                                    {(Number(order.partnerShop?.amountToCollectFromCustomer) > 0 || order.paymentDetails?.method === 'PARTNER_COD' || (Number(order.advancePaymentDetails?.balanceDue) || 0) > 0) && (
                                                        <div style={{ marginTop: '6px', fontSize: '12px', fontWeight: '700', color: '#b45309' }}>
                                                            नकद भुगतान (Partner COD): ₹{Number(order.partnerShop?.amountToCollectFromCustomer) || (Number(order.advancePaymentDetails?.balanceDue) || 0) || order.totalAmount} दुकान पर जमा करें
                                                        </div>
                                                    )}
                                                </div>
                                            )}

                                            {/* Direct Bus Pickup Status Alert */}
                                            {order.busPickupType === 'Direct Bus' && ['In Transit', 'Ready for Direct Bus Pickup'].includes(order.status) && (
                                                <div style={{ background: '#eff6ff', border: '1px solid #3b82f6', borderRadius: '12px', padding: '14px' }}>
                                                    <div style={{ fontWeight: '800', color: '#1d4ed8', fontSize: '13px' }}>
                                                        🚌 {order.status === 'Ready for Direct Bus Pickup' ? 'बस पहुँच चुकी है — सीधे बस ड्राइवर से दवाई प्राप्त करें!' : 'सीधे बस से पिकअप (गाँव में पार्टनर दुकान नहीं है)'}
                                                    </div>
                                                    {Number(order.partnerShop?.amountToCollectFromCustomer) > 0 && (
                                                        <div style={{ marginTop: '4px', fontSize: '12px', fontWeight: '700', color: '#b45309' }}>
                                                            देय नकद राशि: ₹{order.partnerShop.amountToCollectFromCustomer}
                                                        </div>
                                                    )}
                                                </div>
                                            )}

                                            {order.dispatchDetails?.delayMinutes > 0 && (
                                                <div style={{ background: '#fffbeb', border: '1px solid #f59e0b', borderRadius: '10px', padding: '10px', fontSize: '12px', color: '#92400e', fontWeight: '700' }}>
                                                    ⏰ बस शेड्यूल अपडेट: {order.dispatchDetails.delayMinutes} मिनट की देरी। {order.dispatchDetails.scheduleNote || ''}
                                                </div>
                                            )}
                                    {order.deliveryMode === 'Home Delivery' ? (
                                        <div className="pill-info" style={{ background: '#f0f9ff', padding: '15px', borderRadius: '12px', border: '1px solid #bae6fd' }}>
                                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px', marginBottom: '12px' }}>
                                                <div className="data-row">
                                                    <span className="data-label" style={{ fontSize: '11px', color: '#0369a1', fontWeight: '700', textTransform: 'uppercase' }}>{isHindi ? 'कूरियर पार्टनर' : 'Courier Partner'}</span>
                                                    <span className="data-value" style={{ display: 'block', fontSize: '14px', fontWeight: '700', color: '#0c4a6e' }}>{isHindi ? ' होम डिलीवरी' : 'Home Delivery'}</span>
                                                </div>
                                                <div className="data-row">
                                                    <span className="data-label" style={{ fontSize: '11px', color: '#0369a1', fontWeight: '700', textTransform: 'uppercase' }}>{isHindi ? 'वेबिल (AWB)' : 'Waybill (AWB)'}</span>
                                                    <span className="data-value" style={{ display: 'block', fontSize: '14px', fontWeight: '700', color: '#0c4a6e' }}>{order.delhiveryDetails?.waybill || (isHindi ? 'बुकिंग प्रतीक्षारत' : 'Pending Manifest')}</span>
                                                </div>
                                            </div>
                                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px', marginBottom: '12px' }}>
                                                <div className="data-row">
                                                    <span className="data-label" style={{ fontSize: '11px', color: '#0369a1', fontWeight: '700', textTransform: 'uppercase' }}>{isHindi ? 'कूरियर स्थिति' : 'Courier Status'}</span>
                                                    <span className="data-value" style={{ display: 'block', fontSize: '14px', fontWeight: '700', color: '#0369a1' }}>{order.delhiveryDetails?.courierStatus || order.status}</span>
                                                </div>
                                                <div className="data-row">
                                                    <span className="data-label" style={{ fontSize: '11px', color: '#0369a1', fontWeight: '700', textTransform: 'uppercase' }}>{isHindi ? 'वर्तमान स्थान' : 'Location'}</span>
                                                    <span className="data-value" style={{ display: 'block', fontSize: '14px', fontWeight: '600', color: '#0c4a6e' }}>{order.delhiveryDetails?.courierStatusLocation || order.shippingAddress?.city || (isHindi ? 'रास्ते में' : 'In Transit')}</span>
                                                </div>
                                            </div>
                                            {order.delhiveryDetails?.waybill && (
                                                <a
                                                    href={`https://www.delhivery.com/track/package/${order.delhiveryDetails.waybill}`}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    style={{ display: 'inline-block', background: '#0f172a', color: '#fff', padding: '8px 14px', borderRadius: '8px', textDecoration: 'none', fontWeight: '700', fontSize: '12px' }}
                                                >
                                                    {isHindi ? 'Delhivery वेबसाइट पर ट्रैक करें' : 'Track on Delhivery Website'}
                                                </a>
                                            )}
                                        </div>
                                    ) : (
                                    <>
                                    <div className="pill-info" style={{ background: '#f8fafc', padding: '15px', borderRadius: '12px' }}>
                                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px' }}>
                                            <div className="data-row">
                                                <span className="data-label" style={{ fontSize: '11px', color: '#94a3b8', fontWeight: '700', textTransform: 'uppercase' }}>{isHindi ? 'वाहन का नाम' : 'Vehicle Name'}</span>
                                                <span className="data-value" style={{ display: 'block', fontSize: '14px', fontWeight: '700', color: '#1e293b' }}>{order.dispatchDetails?.vehicleName || order.dispatchDetails?.busName || (isHindi ? 'अपडेट प्रतीक्षारत' : 'Pending')}</span>
                                            </div>
                                            <div className="data-row">
                                                <span className="data-label" style={{ fontSize: '11px', color: '#94a3b8', fontWeight: '700', textTransform: 'uppercase' }}>{isHindi ? 'बस नंबर' : 'Bus Number'}</span>
                                                <span className="data-value" style={{ display: 'block', fontSize: '14px', fontWeight: '700', color: '#1e293b' }}>{order.dispatchDetails?.busNumber || (isHindi ? 'अपडेट प्रतीक्षारत' : 'Pending')}</span>
                                            </div>
                                        </div>
                                    </div>

                                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
                                        <div className="data-row">
                                            <span className="data-label" style={{ fontSize: '11px', color: '#94a3b8', fontWeight: '700', textTransform: 'uppercase' }}>{isHindi ? 'पिकअप स्थान' : 'Pickup Location'}</span>
                                            <span className="data-value" style={{ display: 'block', fontSize: '15px', fontWeight: '600', color: '#1e293b' }}>{order.dispatchDetails?.pickupLocation || order.dispatchDetails?.pickupStoppage || order.partnerShop?.location || (isHindi ? 'स्टेशन तय हो रहा है' : 'Finalizing Station')}</span>
                                        </div>
                                        <div className="data-row">
                                            <span className="data-label" style={{ fontSize: '11px', color: '#94a3b8', fontWeight: '700', textTransform: 'uppercase' }}>{isHindi ? 'ड्राइवर नाम व मोबाइल' : 'Driver Name & Mobile'}</span>
                                            <span className="data-value" style={{ display: 'block', fontSize: '15px', fontWeight: '600', color: '#1e293b' }}>
                                                {order.dispatchDetails?.driverName ? `${order.dispatchDetails.driverName} • ` : ''}
                                                {order.dispatchDetails?.conductorNumber || (isHindi ? 'हैंडओवर पर दिखेगा' : 'Shared on handover')}
                                            </span>
                                        </div>
                                    </div>

                                    <div className="data-row" style={{ marginTop: '5px' }}>
                                        <span className="data-label" style={{ fontSize: '11px', color: '#94a3b8', fontWeight: '700', textTransform: 'uppercase' }}>{isHindi ? 'अनुमानित आगमन' : 'Estimated Arrival'}</span>
                                        <span className="data-value" style={{ display: 'block', fontSize: '20px', fontWeight: '800', color: '#2563eb' }}>{order.dispatchDetails?.estimatedArrivalTime || (isHindi ? 'शेड्यूल प्रतीक्षारत' : 'Awaiting Schedule')}</span>
                                    </div>

                                    {(order.dispatchDetails?.busId?.image || order.dispatchDetails?.busImage) && (
                                    <div style={{ borderRadius: '12px', overflow: 'hidden', border: '1px solid #e2e8f0', background: '#f8fafc', cursor: 'pointer', height: '140px', marginTop: 'auto' }} onClick={() => {
                                        const img = order.dispatchDetails?.busId?.image || order.dispatchDetails?.busImage;
                                        if (img) setImageModalSrc(img);
                                    }}>
                                        {(() => {
                                            const finalImage = order.dispatchDetails?.busId?.image || order.dispatchDetails?.busImage;
                                            const resolvedUrl = finalImage.startsWith('http')
                                                ? finalImage
                                                : `${API_BASE_URL}${finalImage.startsWith('/') ? '' : '/'}${finalImage}`;
                                            return <img src={resolvedUrl} alt="Bus" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />;
                                        })()}
                                    </div>
                                    )}
                                    </>
                                    )}
                                </div>
                            </section>
                        )}

                        {/* Box 2: Order Summary */}
                        <section className="items-info-pane" style={{ display: 'flex', flexDirection: 'column', minHeight: '550px', background: 'white', borderRadius: '24px', border: '2px solid #e2e8f0', overflow: 'hidden', boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)' }}>
                            <div className="pane-header" style={{ background: '#f8fafc', padding: '16px 24px', borderBottom: '1px solid #f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                    <div className="icon-circle" style={{ width: '36px', height: '36px', background: '#38a169', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white' }}><ShoppingBag size={20} /></div>
                                    <h3 style={{ fontSize: '14px', fontWeight: '800', textTransform: 'uppercase', margin: 0, color: '#1e293b' }}>Order Summary</h3>
                                </div>
                                <div style={{ fontSize: '10px', background: '#dcfce7', color: '#166534', padding: '4px 10px', borderRadius: '20px', fontWeight: '800', textTransform: 'uppercase' }}>Verified Packet</div>
                            </div>

                            <div className="pane-content" style={{ padding: '24px', flex: 1, display: 'flex', flexDirection: 'column' }}>
                                <div className="medicine-items-scroll" style={{ flex: 1, marginBottom: '20px' }}>
                                    {order.items.map((item, idx) => (
                                        <div key={idx} style={{ display: 'flex', gap: '15px', padding: '12px 0', borderBottom: '1px solid #f1f5f9' }}>
                                            <div style={{ width: '40px', height: '40px', background: '#f8fafc', borderRadius: '10px', border: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                                <span style={{ fontSize: '16px' }}>💊</span>
                                            </div>
                                            <div style={{ flex: 1 }}>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                                                    <span style={{ fontWeight: '700', color: '#1e293b', fontSize: '14px', lineHeight: '1.2' }}>{item.name || item.medicineName}</span>
                                                    <span style={{ fontWeight: '800', color: '#1e293b', fontSize: '14px' }}>₹{item.price?.toFixed(2)}</span>
                                                </div>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '4px' }}>
                                                    <span style={{ fontSize: '12px', color: '#94a3b8' }}>{item.quantity} Unit{item.quantity > 1 ? 's' : ''}</span>
                                                    {item.frequency && (
                                                        <span style={{ width: '3px', height: '3px', background: '#cbd5e1', borderRadius: '50%' }}></span>
                                                    )}
                                                    <span style={{ fontSize: '11px', color: '#64748b', fontWeight: '600' }}>{item.frequency}</span>
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>

                                <div className="receipt-footer" style={{ background: '#f8fafc', padding: '20px', borderRadius: '20px', border: '1px solid #f1f5f9' }}>
                                    <div style={{ marginBottom: '15px' }}>
                                        <div style={{ fontSize: '10px', color: '#94a3b8', fontWeight: '800', textTransform: 'uppercase', marginBottom: '4px', letterSpacing: '0.5px' }}>Deliver To</div>
                                        <div style={{ fontSize: '13px', color: '#475569', fontWeight: '600', lineHeight: '1.4' }}>
                                            {formatShippingAddress(order.shippingAddress, { includeVillage: true, fallback: 'N/A' })}
                                        </div>
                                    </div>

                                    <div style={{ borderTop: '1px dashed #e2e8f0', margin: '15px 0', paddingTop: '15px' }}>
                                        {(() => {
                                            const itemsSum = Number((order.items || []).reduce((s, it) => s + (Number(it.price) || 0), 0).toFixed(2));
                                            const sub = itemsSum > 0 ? itemsSum : (Number(order.financials?.subtotal) || 0);
                                            const pFee = Number(order.financials?.platformFee) || 0;
                                            const dFee = Number(order.financials?.deliveryCharge) || 0;
                                            const knownSum = sub + pFee + dFee;
                                            const extraDiff = Number((Number(order.totalAmount || 0) - knownSum).toFixed(2));
                                            return (
                                                <>
                                                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                                                        <span style={{ fontSize: '13px', color: '#94a3b8', fontWeight: '600' }}>Medicines Subtotal</span>
                                                        <span style={{ fontSize: '13px', color: '#475569', fontWeight: '700' }}>₹{sub.toFixed(2)}</span>
                                                    </div>
                                                    {pFee > 0 && (
                                                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                                                            <span style={{ fontSize: '13px', color: '#94a3b8', fontWeight: '600' }}>Platform Fee</span>
                                                            <span style={{ fontSize: '13px', color: '#475569', fontWeight: '700' }}>₹{pFee.toFixed(2)}</span>
                                                        </div>
                                                    )}
                                                    {dFee > 0 && (
                                                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                                                            <span style={{ fontSize: '13px', color: '#94a3b8', fontWeight: '600' }}>Delivery Charge</span>
                                                            <span style={{ fontSize: '13px', color: '#475569', fontWeight: '700' }}>₹{dFee.toFixed(2)}</span>
                                                        </div>
                                                    )}
                                                    {extraDiff > 0.01 && (
                                                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                                                            <span style={{ fontSize: '13px', color: '#94a3b8', fontWeight: '600' }}>Delivery / Other Charges</span>
                                                            <span style={{ fontSize: '13px', color: '#475569', fontWeight: '700' }}>₹{extraDiff.toFixed(2)}</span>
                                                        </div>
                                                    )}
                                                </>
                                            );
                                        })()}
                                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px', paddingTop: '6px', borderTop: '1px solid #f1f5f9' }}>
                                            <span style={{ fontSize: '13px', color: '#475569', fontWeight: '700' }}>Order Total</span>
                                            <span style={{ fontSize: '13px', color: '#1e293b', fontWeight: '800' }}>₹{order.totalAmount.toFixed(2)}</span>
                                        </div>
                                        {order.advancePaymentDetails?.isAdvanceOrder && (order.advancePaymentDetails.balanceDue || 0) > 0 && (
                                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                                                <span style={{ fontSize: '13px', color: '#64748b', fontWeight: '600' }}>Advance Paid</span>
                                                <span style={{ fontSize: '13px', color: '#16a34a', fontWeight: '700' }}>₹{(order.advancePaymentDetails.advanceAmountPaid || 0).toFixed(2)}</span>
                                            </div>
                                        )}
                                        {order.advancePaymentDetails?.isAdvanceOrder && (order.advancePaymentDetails.balanceDue || 0) > 0 ? (
                                            order.advancePaymentDetails?.restockedNotifiedAt ? (
                                                <div style={{ marginTop: '12px', padding: '14px', borderRadius: '14px', background: '#fffbeb', border: '1px solid #fcd34d' }}>
                                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                                                        <span style={{ fontSize: '14px', color: '#92400e', fontWeight: '800' }}>Pending Balance Due</span>
                                                        <span style={{ fontSize: '20px', color: '#b45309', fontWeight: '900' }}>₹{order.advancePaymentDetails.balanceDue.toFixed(2)}</span>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={handlePayPendingBalance}
                                                        disabled={payingBalance}
                                                        style={{
                                                            width: '100%',
                                                            padding: '12px',
                                                            borderRadius: '10px',
                                                            border: 'none',
                                                            background: '#d97706',
                                                            color: '#fff',
                                                            fontWeight: '800',
                                                            fontSize: '14px',
                                                            cursor: payingBalance ? 'not-allowed' : 'pointer'
                                                        }}
                                                    >
                                                        {payingBalance ? 'Opening Payment...' : `Pay Pending ₹${order.advancePaymentDetails.balanceDue.toFixed(2)} Online`}
                                                    </button>
                                                    {isPartnerCodAvailableForOrder && order.paymentDetails?.method !== 'PARTNER_COD' && (
                                                        <button
                                                            type="button"
                                                            onClick={handleSelectBalancePartnerCod}
                                                            disabled={payingBalance}
                                                            style={{
                                                                width: '100%',
                                                                marginTop: '8px',
                                                                padding: '10px',
                                                                borderRadius: '10px',
                                                                border: '1.5px solid #0d9488',
                                                                background: '#f0fdfa',
                                                                color: '#0f766e',
                                                                fontWeight: '800',
                                                                fontSize: '13px',
                                                                cursor: payingBalance ? 'not-allowed' : 'pointer'
                                                            }}
                                                        >
                                                            Pay ₹{order.advancePaymentDetails.balanceDue.toFixed(2)} on Delivery (Partner COD)
                                                        </button>
                                                    )}
                                                    {order.paymentDetails?.method === 'PARTNER_COD' && (
                                                        <div style={{ marginTop: '8px', fontSize: '12px', fontWeight: '700', color: '#0f766e', textAlign: 'center' }}>
                                                            ✓ Selected: Pay ₹{order.advancePaymentDetails.balanceDue.toFixed(2)} in cash at Partner Shop on pickup
                                                        </div>
                                                    )}
                                                </div>
                                            ) : (
                                                <div style={{ marginTop: '12px', padding: '14px', borderRadius: '14px', background: '#eff6ff', border: '1px solid #bfdbfe' }}>
                                                    <div style={{ fontSize: '13px', color: '#1e40af', fontWeight: '800', marginBottom: '4px' }}>
                                                        Awaiting Stock & Final Price Confirmation
                                                    </div>
                                                    <div style={{ fontSize: '12px', color: '#1d4ed8', lineHeight: '1.4' }}>
                                                        Estimated remaining balance: <strong>₹{order.advancePaymentDetails.balanceDue.toFixed(2)}</strong>. Payment will be enabled once medicine stock arrives and the pharmacy confirms the final price.
                                                    </div>
                                                </div>
                                            )
                                        ) : (
                                            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '12px', paddingTop: '12px', borderTop: '1px solid #e2e8f0' }}>
                                                <span style={{ fontSize: '15px', color: '#1e293b', fontWeight: '800' }}>Amount Paid</span>
                                                <div style={{ textAlign: 'right' }}>
                                                    <div style={{ fontSize: '22px', color: '#16a34a', fontWeight: '900', lineHeight: '1' }}>₹{order.totalAmount.toFixed(2)}</div>
                                                    <div style={{ fontSize: '10px', color: '#16a34a', fontWeight: '700', textTransform: 'uppercase', marginTop: '4px' }}>✓ Transaction Success</div>
                                                </div>
                                            </div>
                                        )}

                                        <button
                                            onClick={() => window.open(`${API_BASE_URL}/api/orders/public/${order._id}/invoice`, '_blank')}
                                            style={{
                                                width: '100%',
                                                marginTop: '20px',
                                                padding: '12px',
                                                borderRadius: '12px',
                                                background: '#fff',
                                                border: '1px solid #e2e8f0',
                                                color: '#475569',
                                                fontWeight: '700',
                                                fontSize: '12px',
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                gap: '8px',
                                                cursor: 'pointer',
                                                transition: 'all 0.2s'
                                            }}
                                            onMouseOver={(e) => e.target.style.background = '#f1f5f9'}
                                            onMouseOut={(e) => e.target.style.background = '#fff'}
                                        >
                                            <FileText size={16} />
                                            Download Digital Invoice
                                        </button>

                                        {(order.doctorConsultation?.status === 'Approved' || order.prescription?.doctorConsultation?.status === 'Approved') && (
                                            <button
                                                onClick={() => window.open(`${API_BASE_URL}/api/orders/public/${order._id}/doctor-prescription`, '_blank')}
                                                style={{
                                                    width: '100%',
                                                    marginTop: '10px',
                                                    padding: '12px',
                                                    borderRadius: '12px',
                                                    background: '#4f46e5',
                                                    border: 'none',
                                                    color: '#fff',
                                                    fontWeight: '700',
                                                    fontSize: '12px',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                    gap: '8px',
                                                    cursor: 'pointer'
                                                }}
                                            >
                                                <FileText size={16} />
                                                Download Doctor Prescription PDF
                                            </button>
                                        )}

                                        {/* Post-Delivery Customer Feedback / Suggestion Box */}
                                        {order.status === 'Delivered' && (
                                            <div style={{ marginTop: '20px', padding: '16px', borderRadius: '12px', background: '#f0fdf4', border: '1px solid #bbf7d0', textAlign: 'center' }}>
                                                <h4 style={{ margin: '0 0 6px 0', color: '#166534', fontSize: '14px' }}>Delivery Feedback & Review</h4>
                                                <p style={{ margin: '0 0 10px 0', fontSize: '12px', color: '#15803d' }}>How was your medicine delivery experience?</p>
                                                <div style={{ display: 'flex', justifyContent: 'center', gap: '8px', marginBottom: '10px' }}>
                                                    {['⭐', '⭐⭐', '⭐⭐⭐', '⭐⭐⭐⭐', '⭐⭐⭐⭐⭐'].map((star, idx) => (
                                                        <button 
                                                            key={idx}
                                                            onClick={() => alert('Thank you for rating your delivery!')}
                                                            style={{ border: '1px solid #86efac', background: '#fff', padding: '6px 10px', borderRadius: '6px', cursor: 'pointer', fontSize: '11px' }}
                                                        >
                                                            {idx + 1} ★
                                                        </button>
                                                    ))}
                                                </div>
                                                <small style={{ color: '#15803d', fontSize: '11px' }}>Have a complaint or suggestion? Call helpline: 9:00 AM - 7:00 PM</small>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </section>
                            </div>
                        );
                    })()}
                </div>

                <div className="modal-actions-premium" style={{ padding: '20px', background: '#f8fafc', textAlign: 'center', fontSize: '12px', color: '#94a3b8' }}>
                    <p>© 2026 The Dharmarth Medical Foundation. Secure Health Logistics.</p>
                </div>
            </div>

            {/* Image Viewer Overlay */}
            {imageModalSrc && (
                <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.9)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }} onClick={() => setImageModalSrc(null)}>
                    <img
                        src={imageModalSrc.startsWith('http') ? imageModalSrc : `${API_BASE_URL}${imageModalSrc.startsWith('/') ? '' : '/'}${imageModalSrc}`}
                        alt="Zoom"
                        style={{ maxWidth: '100%', maxHeight: '100%', borderRadius: '12px', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.5)' }}
                    />
                </div>
            )}
        </div>
    );
};

export default SharedTracker;
