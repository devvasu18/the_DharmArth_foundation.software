import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import api, { API_BASE_URL } from '../services/api';
import Navbar from '../components/layout/Navbar';
import Footer from '../components/layout/Footer';
import {
    FileText,
    CheckCircle,
    Truck,
    CreditCard,
    MapPin,
    Package,
    ArrowLeft,
    Phone,
    Info,
    AlertCircle,
    Search,
    Clock,
    Zap
} from 'lucide-react';
import toast from 'react-hot-toast';
import './SharedCheckout.css';
import SimplifyDosage from '../components/SimplifyDosage';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from 'react-i18next';

const SharedCheckout = () => {
    const { t, i18n } = useTranslation();
    const isHindi = i18n.language === 'hi' || i18n.language?.startsWith('hi');
    const { id } = useParams();
    const navigate = useNavigate();
    const [prescription, setPrescription] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [checkoutLoading, setCheckoutLoading] = useState(false);
    const [success, setSuccess] = useState(false);
    const [linkedOrder, setLinkedOrder] = useState(null);
    const [payingBalance, setPayingBalance] = useState(false);
    const [imageModalSrc, setImageModalSrc] = useState(null);

    const [shippingDetails, setShippingDetails] = useState({
        street: '',
        city: '',
        state: '',
        zip: '',
        phone: '',
        altPhone: ''
    });

    const [paymentMethod, setPaymentMethod] = useState('Online');
    const [showDosageMap, setShowDosageMap] = useState({});
    const [pharmacyConfig, setPharmacyConfig] = useState(null);
    const [delhiveryQuote, setDelhiveryQuote] = useState({
        loading: false,
        checkedPin: '',
        serviceable: null,
        estimatedCharge: null,
        error: null
    });

    const { user: authUser } = useAuth();

    useEffect(() => {
        fetchPrescription();
        fetchPharmacyConfig();
        if (authUser) {
            fetchSavedAddresses();
        }
    }, [id, authUser]);

    useEffect(() => {
        if (prescription?.deliveryMode !== 'Home Delivery') {
            setDelhiveryQuote({ loading: false, checkedPin: '', serviceable: null, estimatedCharge: null, error: null });
            return;
        }
        const cleanPin = String(shippingDetails?.zip || '').replace(/\D/g, '').slice(0, 6);
        if (cleanPin.length !== 6) {
            setDelhiveryQuote({ loading: false, checkedPin: '', serviceable: null, estimatedCharge: null, error: null });
            return;
        }
        let cancelled = false;
        setDelhiveryQuote(prev => ({ ...prev, loading: true, checkedPin: cleanPin, error: null }));
        api.get(`/delivery/delhivery/serviceability?pincode=${cleanPin}`)
            .then(res => {
                if (cancelled) return;
                const d = res.data || {};
                setDelhiveryQuote({
                    loading: false,
                    checkedPin: cleanPin,
                    serviceable: Boolean(d.serviceable),
                    estimatedCharge: d.estimatedCharge !== null && d.estimatedCharge !== undefined ? Number(d.estimatedCharge) : null,
                    error: !d.serviceable
                        ? (d.remarks || 'Delhivery does not service this pincode.')
                        : (d.rateError || null)
                });
            })
            .catch(err => {
                if (cancelled) return;
                setDelhiveryQuote({
                    loading: false,
                    checkedPin: cleanPin,
                    serviceable: false,
                    estimatedCharge: null,
                    error: err.response?.data?.message || 'Unable to verify Delhivery serviceability.'
                });
            });
        return () => { cancelled = true; };
    }, [prescription?.deliveryMode, shippingDetails?.zip]);

    const fetchPharmacyConfig = async () => {
        try {
            const res = await api.get('/settings/pharmacy/public');
            setPharmacyConfig(res.data);
        } catch (err) {
            console.error("Failed to fetch pharmacy config", err);
        }
    };

    const fetchSavedAddresses = async () => {
        try {
            const res = await api.get('/users/profile');
            if (res.data.savedAddresses && res.data.savedAddresses.length > 0) {
                // Pre-fill with first address if prescription doesn't already provide one
                setShippingDetails(prev => (prev.street ? prev : res.data.savedAddresses[0]));
            }
        } catch (err) {
            console.error("Failed to fetch saved addresses", err);
        }
    };

    const fetchLinkedOrder = async (orderId) => {
        if (!orderId) return;
        try {
            const res = await api.get(`/orders/public/${orderId}`);
            setLinkedOrder(res.data);
        } catch (err) {
            console.error('Failed to fetch linked order for balance check', err);
        }
    };

    const fetchPrescription = async () => {
        try {
            const res = await api.get(`/prescriptions/${id}/public`);
            setPrescription(res.data);

            if (res.data.status === 'Ordered') {
                setSuccess(true);
                if (res.data.orderId) {
                    fetchLinkedOrder(res.data.orderId);
                }
            }

            // Prioritize the pre-filled pending shipping address from the prescription
            if (res.data.pendingShippingAddress && res.data.pendingShippingAddress.street) {
                setShippingDetails(res.data.pendingShippingAddress);
            } else if (res.data.user?.savedAddresses && res.data.user.savedAddresses.length > 0) {
                setShippingDetails(res.data.user.savedAddresses[0]);
            }

            setLoading(false);
        } catch (err) {
            setError(err.response?.data?.message || 'Prescription not found or inaccessible.');
            setLoading(false);
        }
    };

    const loadRazorpay = () => {
        return new Promise((resolve) => {
            const script = document.createElement('script');
            script.src = 'https://checkout.razorpay.com/v1/checkout.js';
            script.onload = () => resolve(true);
            script.onerror = () => resolve(false);
            document.body.appendChild(script);
        });
    };

    const handlePayPendingBalance = async () => {
        if (!linkedOrder || !linkedOrder.advancePaymentDetails?.balanceDue) return;
        setPayingBalance(true);
        try {
            const { data: rzpOrder } = await api.post('/payment/create-order', {
                amount: linkedOrder.advancePaymentDetails.balanceDue,
                orderId: linkedOrder._id,
                type: 'order_balance',
                userId: linkedOrder.user?._id || linkedOrder.user,
                email: linkedOrder.user?.email || 'guest@dharmarth.org',
                contact: linkedOrder.shippingAddress?.phone || linkedOrder.user?.mobile
            });

            const isLoaded = await loadRazorpay();
            if (!isLoaded) {
                toast.error('Razorpay SDK failed to load. Please check your internet connection.');
                setPayingBalance(false);
                return;
            }

            const options = {
                key: import.meta.env.VITE_RAZORPAY_KEY_ID,
                amount: rzpOrder.amount,
                currency: rzpOrder.currency,
                name: 'The Dharmarth Medical Foundation',
                description: `Pending Balance for Order #${linkedOrder._id.slice(-6).toUpperCase()}`,
                order_id: rzpOrder.order_id,
                handler: async (response) => {
                    try {
                        const { data: verifyData } = await api.post('/payment/verify-payment', {
                            razorpay_order_id: response.razorpay_order_id,
                            razorpay_payment_id: response.razorpay_payment_id,
                            razorpay_signature: response.razorpay_signature
                        });
                        if (verifyData.success) {
                            toast.success('Pending balance paid successfully!');
                            await fetchLinkedOrder(linkedOrder._id);
                        } else {
                            toast.error('Payment verification failed.');
                        }
                    } catch (err) {
                        toast.error('Error verifying payment.');
                    } finally {
                        setPayingBalance(false);
                    }
                },
                prefill: {
                    name: linkedOrder.user?.name || '',
                    contact: linkedOrder.shippingAddress?.phone || linkedOrder.user?.mobile || ''
                },
                theme: { color: '#00bfa5' },
                modal: {
                    ondismiss: () => setPayingBalance(false)
                }
            };

            const rzp = new window.Razorpay(options);
            rzp.open();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to initiate balance payment');
            setPayingBalance(false);
        }
    };

    const handleSelectBalancePartnerCod = async () => {
        if (!linkedOrder || !linkedOrder.advancePaymentDetails?.balanceDue) return;
        setPayingBalance(true);
        try {
            await api.post(`/orders/public/${linkedOrder._id}/balance-partner-cod`);
            toast.success('Selected Partner COD for pending balance!');
            await fetchLinkedOrder(linkedOrder._id);
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to switch balance to Partner COD');
        } finally {
            setPayingBalance(false);
        }
    };

    const handleApproveProvision = async () => {
        setCheckoutLoading(true);
        try {
            await api.post(`/prescriptions/${id}/approve-provision`);
            toast.success("Provision bill approved!");
            fetchPrescription(); // Refresh state
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to approve provision bill");
        } finally {
            setCheckoutLoading(false);
        }
    };

    const handleSubmitOrder = async (e) => {
        if (e) e.preventDefault();
        setCheckoutLoading(true);

        try {
            const total = calculateTotal();

            // Handle Partner COD directly without Razorpay
            if (paymentMethod === 'PARTNER_COD') {
                const { data: newOrder } = await api.post(`/prescriptions/${id}/approve`, {
                    shippingAddress: shippingDetails,
                    paymentMethod
                });

                toast.success("Order placed with Village Partner COD!");

                setPrescription(prev => ({
                    ...prev,
                    status: 'Ordered',
                    orderId: newOrder._id
                }));
                setSuccess(true);
                setCheckoutLoading(false);
                return;
            }

            // 1. Create Razorpay Order for Online Payment
            const { data: rzpOrder } = await api.post('/payment/create-order', {
                amount: total,
                prescriptionId: id,
                type: 'prescription',
                userId: prescription.user?._id,
                email: prescription.user?.email || 'guest@dharmarth.org',
                contact: shippingDetails.phone || prescription.user?.mobile,
                shippingAddress: shippingDetails
            });

            // 2. Load and Open Razorpay
            const isLoaded = await loadRazorpay();
            if (!isLoaded) {
                toast.error("Razorpay SDK failed to load. Are you online?");
                setCheckoutLoading(false);
                return;
            }

            const rzpKey = import.meta.env.VITE_RAZORPAY_KEY_ID;
            const options = {
                key: rzpKey,
                amount: rzpOrder.amount,
                currency: rzpOrder.currency,
                name: "The Dharmarth Medical Foundation",
                description: `Medicine Order for ${prescription.user?.name || 'Patient'}`,
                order_id: rzpOrder.order_id,
                handler: async (response) => {
                    try {
                        setCheckoutLoading(true);
                        const { data: verifyData } = await api.post('/payment/verify-payment', {
                            razorpay_order_id: response.razorpay_order_id,
                            razorpay_payment_id: response.razorpay_payment_id,
                            razorpay_signature: response.razorpay_signature
                        });

                        if (verifyData.success) {
                            let resolvedOrderId = verifyData.orderId || prescription?.orderId || null;
                            if (!resolvedOrderId) {
                                try {
                                    const { data: latestPresc } = await api.get(`/prescriptions/public/${id}`);
                                    resolvedOrderId = latestPresc?.orderId || null;
                                } catch (e) {
                                    // Non-fatal fallback
                                }
                            }
                            toast.success("Payment Successful!");
                            setPrescription(prev => ({
                                ...prev,
                                status: 'Ordered',
                                orderId: resolvedOrderId
                            }));
                            setSuccess(true);
                        } else {
                            toast.error("Payment verification failed.");
                        }
                    } catch (err) {
                        console.error("Verification error:", err);
                        toast.error("Error verifying payment.");
                    } finally {
                        setCheckoutLoading(false);
                    }
                },
                prefill: {
                    name: prescription.user?.name,
                    email: prescription.user?.email,
                    contact: shippingDetails.phone || prescription.user?.mobile
                },
                theme: {
                    color: "#00bfa5"
                },
                modal: {
                    ondismiss: () => {
                        setCheckoutLoading(false);
                    }
                }
            };

            const rzp = new window.Razorpay(options);
            rzp.open();
        } catch (err) {
            console.error("Payment initiation failed:", err);
            setError(err.response?.data?.message || 'Failed to start payment process.');
            setCheckoutLoading(false);
        }
    };

    const calculateInStockSubtotal = () => {
        if (!prescription || !prescription.verifiedItems) return 0;
        return prescription.verifiedItems
            .filter(i => i.fulfillmentStatus !== 'Shortlisted' && (i.isAvailable !== false || Number(i.price) > 0))
            .reduce((acc, item) => acc + (Number(item.price) || 0), 0);
    };

    const calculateShortlistedTotal = () => {
        if (!prescription || !prescription.verifiedItems) return 0;
        return prescription.verifiedItems
            .filter(i => i.fulfillmentStatus === 'Shortlisted' && Number(i.price) > 0)
            .reduce((acc, item) => acc + (Number(item.price) || 0), 0);
    };

    const calculateShortlistedAdvance = () => {
        return Number((calculateShortlistedTotal() * 0.5).toFixed(2));
    };

    const calculateSubtotal = () => {
        if (prescription?.rghsTid?.isRghsTid) return 0;
        return Number((calculateInStockSubtotal() + calculateShortlistedAdvance()).toFixed(2));
    };

    const calculateRawMedicineSubtotal = () => {
        return Number((calculateInStockSubtotal() + calculateShortlistedTotal()).toFixed(2));
    };

    const calculatePlatformFee = (subtotal) => {
        if (!pharmacyConfig) return 0;
        if (prescription?.rghsTid?.isRghsTid) {
            const feeVal = Number(pharmacyConfig.rghsPlatformFeeValue) || 0;
            if (pharmacyConfig.rghsPlatformFeeType === 'percent') {
                const rawSub = calculateRawMedicineSubtotal();
                return rawSub > 0 ? Number((rawSub * (feeVal / 100)).toFixed(2)) : 0;
            }
            return Number(feeVal.toFixed(2));
        }
        const rawSub = calculateRawMedicineSubtotal();
        const dFee = calculateDeliveryCharge(subtotal);
        const totalBase = rawSub + dFee;
        if (totalBase <= 0) return 0;
        return Number((totalBase * ((pharmacyConfig.platformFeePercent || 0) / 100)).toFixed(2));
    };

    const calculateDeliveryCharge = (subtotal) => {
        const isRghs = Boolean(prescription?.rghsTid?.isRghsTid);
        if (!isRghs && subtotal <= 0) return 0;
        if (prescription?.deliveryMode === 'Home Delivery') {
            return delhiveryQuote.estimatedCharge !== null ? Number(delhiveryQuote.estimatedCharge) : 0;
        }
        if (!pharmacyConfig) return 0;

        const pvList = Array.isArray(pharmacyConfig.pincodeVillages) ? pharmacyConfig.pincodeVillages : [];
        const addr = prescription?.pendingShippingAddress || shippingDetails || {};
        const targetPin = String(addr?.zip || '').trim();
        const targetVillage = String(addr?.villageName || addr?.city || '').trim().toLowerCase();
        const rowHasVillage = (row, vilLower) =>
            Boolean(vilLower) && String(row?.villages || '').split(',').map(v => v.trim().toLowerCase()).filter(Boolean).includes(vilLower);
        const hasValidCharge = (row) =>
            row && row.deliveryCharge !== undefined && row.deliveryCharge !== null && row.deliveryCharge !== '' && !Number.isNaN(Number(row.deliveryCharge));

        let matched = targetPin && targetVillage
            ? pvList.find(r => String(r?.pincode || '').trim() === targetPin && rowHasVillage(r, targetVillage) && hasValidCharge(r))
            : null;
        if (!matched && targetVillage) {
            matched = pvList.find(r => rowHasVillage(r, targetVillage) && hasValidCharge(r));
        }
        if (!matched && targetPin) {
            const pinRows = pvList.filter(r => String(r?.pincode || '').trim() === targetPin && hasValidCharge(r));
            if (pinRows.length === 1) matched = pinRows[0];
        }
        if (matched) return Number(matched.deliveryCharge);

        if (pharmacyConfig.deliveryChargeType === 'flat') {
            return Number(pharmacyConfig.flatDeliveryCharge) || 0;
        } else {
            if (subtotal < pharmacyConfig.percentDeliveryThreshold) {
                return subtotal * (pharmacyConfig.percentDeliveryBelowThreshold / 100);
            } else {
                return subtotal * (pharmacyConfig.percentDeliveryAboveThreshold / 100);
            }
        }
    };

    const isPartnerCodAvailable = (() => {
        if (prescription?.deliveryMode === 'Home Delivery') return false;
        if (pharmacyConfig?.allowPartnerCod !== true) return false;
        const allowedLocs = String(pharmacyConfig?.partnerCodLocations || '')
            .split(',')
            .map(s => s.trim().toLowerCase())
            .filter(Boolean);
        if (allowedLocs.length === 0) return false;
        const pin = String(shippingDetails?.zip || '').trim().toLowerCase();
        const village = String(shippingDetails?.villageName || '').trim().toLowerCase();
        const city = String(shippingDetails?.city || '').trim().toLowerCase();
        return Boolean(
            (pin && allowedLocs.includes(pin)) ||
            (village && allowedLocs.includes(village)) ||
            (city && allowedLocs.includes(city))
        );
    })();

    const calculateTotal = () => {
        const isRghs = Boolean(prescription?.rghsTid?.isRghsTid);
        const subtotal = calculateSubtotal();
        const platformFee = calculatePlatformFee(subtotal);
        const deliveryCharge = (!isRghs && calculateShortlistedTotal() > 0) ? 0 : calculateDeliveryCharge(subtotal);
        return subtotal + platformFee + deliveryCharge;
    };

    if (loading) return <div className="loading-state-shared"><div className="spinner"></div><p>{t('sharedCheckout.fetchingInvoice')}</p></div>;

    if (error && !success) return (
        <div className="shared-checkout-page">
            <Navbar />
            <div className="error-container-shared">
                <AlertCircle size={64} color="#ef4444" />
                <h2>{t('sharedCheckout.verificationError')}</h2>
                <p>{error}</p>
                <button className="btn-back" onClick={() => navigate('/order-medicine')}>{t('sharedCheckout.returnToPharmacy')}</button>
            </div>
            <Footer />
        </div>
    );

    if (success) return (
        <div className="shared-checkout-page">
            <Navbar />
            <div className="success-container-shared">
                <div className="success-header-wrap">
                    <div className="success-icon-wrap premium">
                        <CheckCircle size={80} color="#10b981" />
                    </div>
                </div>
                <h2>{t('sharedCheckout.paymentSuccessful')}</h2>
                <div className="order-summary-box-success">
                    <div className="success-row">
                        <span>{t('sharedCheckout.paidFor')}</span>
                        <strong>{prescription.user?.name}</strong>
                    </div>
                    <div className="success-row">
                        <span>{linkedOrder?.advancePaymentDetails?.isAdvanceOrder ? 'Advance Paid' : t('sharedCheckout.totalAmount')}</span>
                        <strong className="success-price">
                            ₹{(linkedOrder?.advancePaymentDetails?.isAdvanceOrder
                                ? (linkedOrder.advancePaymentDetails.advanceAmountPaid || 0)
                                : (prescription.totalPaid ?? calculateTotal())
                            ).toFixed(2)}
                        </strong>
                    </div>
                </div>

                {(linkedOrder?.advancePaymentDetails?.balanceDue || 0) > 0 && (
                    (!linkedOrder?.advancePaymentDetails?.isAdvanceOrder || linkedOrder.advancePaymentDetails?.restockedNotifiedAt) ? (
                        <div style={{ margin: '16px auto', maxWidth: '460px', padding: '16px', borderRadius: '14px', background: '#fffbeb', border: '1px solid #fcd34d', textAlign: 'left' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                                <span style={{ fontSize: '14px', color: '#92400e', fontWeight: '800' }}>{isHindi ? 'शेष राशि देय' : 'Pending Balance Due'}</span>
                                <span style={{ fontSize: '20px', color: '#b45309', fontWeight: '900' }}>₹{linkedOrder.advancePaymentDetails.balanceDue.toFixed(2)}</span>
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
                                {payingBalance
                                    ? (isHindi ? 'भुगतान खुल रहा है...' : 'Opening Payment...')
                                    : (isHindi ? `शेष ₹${linkedOrder.advancePaymentDetails.balanceDue.toFixed(2)} ऑनलाइन जमा करें` : `Pay Pending ₹${linkedOrder.advancePaymentDetails.balanceDue.toFixed(2)} Online`)}
                            </button>
                            {isPartnerCodAvailable && linkedOrder.paymentDetails?.method !== 'PARTNER_COD' && (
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
                                    Pay ₹{linkedOrder.advancePaymentDetails.balanceDue.toFixed(2)} on Delivery (Partner COD)
                                </button>
                            )}
                            {linkedOrder.paymentDetails?.method === 'PARTNER_COD' && (
                                <div style={{ marginTop: '8px', fontSize: '12px', fontWeight: '700', color: '#0f766e', textAlign: 'center' }}>
                                    ✓ Selected: Pay ₹{linkedOrder.advancePaymentDetails.balanceDue.toFixed(2)} in cash at Partner Shop on pickup
                                </div>
                            )}
                        </div>
                    ) : (
                        <div style={{ margin: '16px auto', maxWidth: '460px', padding: '14px', borderRadius: '14px', background: '#eff6ff', border: '1px solid #bfdbfe', textAlign: 'left' }}>
                            <div style={{ fontSize: '13px', color: '#1e40af', fontWeight: '800', marginBottom: '4px' }}>
                                Awaiting Stock & Final Price Confirmation
                            </div>
                            <div style={{ fontSize: '12px', color: '#1d4ed8', lineHeight: '1.4' }}>
                                Estimated remaining balance: <strong>₹{linkedOrder.advancePaymentDetails.balanceDue.toFixed(2)}</strong>. Payment will be enabled once medicine stock arrives and the pharmacy confirms the final price.
                            </div>
                        </div>
                    )
                )}

                <div style={{ margin: '14px auto', maxWidth: '460px', padding: '10px 15px', borderRadius: '10px', background: (new Date().getHours() >= 21 || new Date().getHours() < 8) ? '#fffbeb' : '#f0fdf4', border: `1px solid ${(new Date().getHours() >= 21 || new Date().getHours() < 8) ? '#fef3c7' : '#bbf7d0'}`, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}>
                    {(new Date().getHours() >= 21 || new Date().getHours() < 8) ? (
                        <>
                            <Clock size={16} color="#d97706" />
                            <span style={{ fontSize: '13px', fontWeight: '600', color: '#92400e' }}>
                                {i18n.language === 'hi'
                                    ? (pharmacyConfig?.nightTimeContactTextHi || pharmacyConfig?.nightTimeContactText || 'फाउंडेशन आपसे सुबह 8:30 बजे संपर्क करेगा')
                                    : (pharmacyConfig?.nightTimeContactText || 'Foundation will contact you at 8:30 AM')}
                            </span>
                        </>
                    ) : (
                        <>
                            <Zap size={16} color="#16a34a" />
                            <span style={{ fontSize: '13px', fontWeight: '600', color: '#15803d' }}>
                                {i18n.language === 'hi'
                                    ? (pharmacyConfig?.dayTimeContactTextHi || pharmacyConfig?.dayTimeContactText || 'फार्मासिस्ट आपसे 10-20 मिनट में संपर्क करेगा')
                                    : (pharmacyConfig?.dayTimeContactText || 'Pharmacist will contact you in 10-20 minutes')}
                            </span>
                        </>
                    )}
                </div>

                <p className="success-subtext">{t('sharedCheckout.orderFinalizedNote')}</p>

                <div className="success-actions">
                    {prescription.orderId && (
                        <a
                            href={`${API_BASE_URL}/api/orders/public/${prescription.orderId}/invoice`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn-track-p"
                            style={{ background: '#0f172a', textDecoration: 'none' }}
                        >
                            <FileText size={20} /> {t('sharedCheckout.downloadReceipt')}
                        </a>
                    )}
                    <button
                        className="btn-track-p"
                        onClick={() => navigate(prescription.orderId ? `/track/${prescription.orderId}` : '/order-history')}
                    >
                        <Truck size={20} /> {t('sharedCheckout.trackOrder')}
                    </button>
                    <button className="btn-secondary-p" onClick={() => navigate('/')}>{t('sharedCheckout.returnHome')}</button>
                </div>
            </div>
            <Footer />
        </div>
    );

    return (
        <div className="shared-checkout-page">
            <Navbar theme="light" />

            <div className="checkout-banner">
                <div className="container">
                    {/* <div className="banner-content">
                        <h1>Secure Prescription Checkout</h1>
                        <p>Verify your medicines and finalize delivery for Order Identity #{id.slice(-8).toUpperCase()}</p>
                    </div> */}
                </div>
            </div>

            <main className="checkout-main container">
                <form onSubmit={handleSubmitOrder}>
                    <div className="checkout-grid">
                        {/* Left Side: Delivery Details */}
                        <div className="checkout-form-pane">
                            {/* 1. Patient Verification */}
                            <section className="pane-card dosage-instructions">
                                <div className="card-header-p">
                                    <Info size={20} />
                                    <h3>{t('sharedCheckout.patientDetails')}</h3>
                                    {!prescription.image && (
                                        <span className="manual-order-pill">
                                            <Package size={13} /> {t('sharedCheckout.manualOrder')}
                                        </span>
                                    )}
                                </div>
                                <div className="patient-meta-shared">
                                    <div className="meta-info-shared">
                                        <div className="meta-p">
                                            <span className="label">{t('sharedCheckout.prescriptionHolder')}</span>
                                            <span className="val">{prescription.user?.name}</span>
                                        </div>
                                        <div className="meta-p">
                                            <span className="label">{t('sharedCheckout.contact')}</span>
                                            <span className="val">{prescription.user?.mobile}</span>
                                        </div>
                                    </div>
                                    {prescription.image && (
                                        <div className="presc-mini-shared" onClick={() => setImageModalSrc(prescription.image)}>
                                            <img
                                                src={prescription.image.startsWith('http') ? prescription.image : `${API_BASE_URL}${prescription.image.startsWith('/') ? '' : '/'}${prescription.image}`}
                                                alt="Prescription"
                                            />
                                            <div className="mini-overlay">
                                                <Search size={16} />
                                                <span>{t('sharedCheckout.view')}</span>
                                            </div>
                                        </div>
                                    )}
                                </div>
                                {prescription.adminNote && (
                                    <div className="admin-note-shared">
                                        <p><strong>{t('sharedCheckout.pharmacistNote')}</strong> {prescription.adminNote}</p>
                                    </div>
                                )}
                            </section>

                            {/* 2. Shipping Address */}
                            <section className="pane-card form-card">
                                <div className="card-header-p">
                                    <MapPin size={20} />
                                    <h3>{t('sharedCheckout.deliveryAddress')}</h3>
                                </div>

                                <div className="address-summary-box">
                                    <div className="address-street-block">
                                        <span className="addr-label">{t('sharedCheckout.streetAddress')}</span>
                                        <span className="addr-value-lg">
                                            {shippingDetails.street || 'N/A'}
                                        </span>
                                    </div>

                                    <div className="address-grid-compact">
                                        <div>
                                            <span className="addr-label">{t('sharedCheckout.city')}</span>
                                            <span className="addr-value">{shippingDetails.city || 'N/A'}</span>
                                        </div>
                                        <div>
                                            <span className="addr-label">{t('sharedCheckout.state')}</span>
                                            <span className="addr-value">{shippingDetails.state || 'N/A'}</span>
                                        </div>
                                        <div>
                                            <span className="addr-label">{t('sharedCheckout.pinCode')}</span>
                                            <span className="addr-value">{shippingDetails.zip || 'N/A'}</span>
                                        </div>
                                        {(shippingDetails.phone || prescription.user?.mobile) && (
                                            <div>
                                                <span className="addr-label">{t('sharedCheckout.contactPhone')}</span>
                                                <span className="addr-value">
                                                    {shippingDetails.phone || prescription.user?.mobile}
                                                </span>
                                            </div>
                                        )}
                                        {shippingDetails.altPhone && (
                                            <div>
                                                <span className="addr-label">{t('sharedCheckout.alternatePhone')}</span>
                                                <span className="addr-value">{shippingDetails.altPhone}</span>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </section>
                        </div>

                        {/* Right Side: Order Review & Payment Selection (Sticky) */}
                        <aside className="order-review-pane">
                            <div className="sticky-summary">
                                <section className="pane-card items-card">
                                    <div className="card-header-p">
                                        <Package size={20} />
                                        <h3>{t('sharedCheckout.medicineList')}</h3>
                                    </div>
                                    <div className="verified-items-list-shared">
                                        {prescription.verifiedItems.map((item, index) => {
                                            const finalPrice = Number(item.price) || 0;
                                            const disPct = Number(item.discountPercent) || 0;
                                            const mrpTotal = disPct > 0 && disPct < 100 ? Number((finalPrice / (1 - disPct / 100)).toFixed(2)) : 0;
                                            const savings = mrpTotal > finalPrice ? Number((mrpTotal - finalPrice).toFixed(2)) : 0;
                                            const sgst = Number(item.sgstPercent) || 0;
                                            const cgst = Number(item.cgstPercent) || 0;
                                            const packSize = Number(item.margPack) || 1;
                                            const strips = Number(item.strips) || 0;
                                            const looseTabs = Number(item.looseTabs) || 0;
                                            const qtyText = packSize > 1 && (strips > 0 || looseTabs > 0)
                                                ? [strips > 0 ? `${strips} ${t('sharedCheckout.strip')}` : '', looseTabs > 0 ? `${looseTabs} ${t('sharedCheckout.tab')}` : ''].filter(Boolean).join(' + ')
                                                : `${t('sharedCheckout.qty')}: ${item.quantity || 1}`;

                                            return (
                                                <div key={index} className={`v-item-card ${item.fulfillmentStatus === 'Shortlisted' ? 'shortlisted' : ''}`}>
                                                    <div className="v-item-top-row">
                                                        <span className="med-name">{item.medicineName}</span>
                                                        <div className="v-item-price-col">
                                                            {mrpTotal > finalPrice && (
                                                                <span className="med-mrp-strike">₹{mrpTotal.toFixed(2)}</span>
                                                            )}
                                                            <span className="med-price">₹{finalPrice.toFixed(2)}</span>
                                                        </div>
                                                    </div>
                                                    <div className="v-item-badges-row">
                                                        {item.margPackName && (
                                                            <span className="v-badge-neutral">{t('sharedCheckout.pack')}: {item.margPackName}</span>
                                                        )}
                                                        <span className="v-badge-neutral">{qtyText}</span>
                                                        {disPct > 0 && (
                                                            <span className="v-badge-discount">
                                                                {disPct}% {t('sharedCheckout.off')}{savings > 0 ? ` • ${t('sharedCheckout.save')} ₹${savings.toFixed(2)}` : ''}
                                                            </span>
                                                        )}
                                                        {(sgst > 0 || cgst > 0) && (
                                                            <span className="v-badge-gst">
                                                                {t('sharedCheckout.inclGst', { sgst, cgst })}
                                                            </span>
                                                        )}
                                                    </div>
                                                    {item.fulfillmentStatus === 'Shortlisted' && (
                                                        <span className="v-badge-shortlisted">
                                                            ⌛ {t('sharedCheckout.shortlistedArrival', { days: item.estimatedArrivalDays || 3 })}
                                                        </span>
                                                    )}
                                                <div className="med-details-shared">
                                                    {showDosageMap[index] && (
                                                        <div className="dosage-popover-shared">
                                                            <SimplifyDosage
                                                                frequency={item.frequency}
                                                                time={item.time}
                                                                foodRelation={item.foodRelation}
                                                                intakeMethod={item.intakeMethod}
                                                                dosage={item.dosage}
                                                            />
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                        })}
                                    </div>
                                    <div className="order-summary-footer">
                                        {prescription?.rghsTid?.isRghsTid && (
                                            <div style={{ background: '#f5f3ff', border: '1px solid #ddd6fe', borderRadius: '8px', padding: '8px 10px', fontSize: '12px', fontWeight: '700', color: '#5b21b6', marginBottom: '8px' }}>
                                                RGHS TID Applied (ID: {prescription.rghsTid.tidNumber || 'N/A'}) — Medicine ₹0.00
                                            </div>
                                        )}
                                        {!prescription?.rghsTid?.isRghsTid && calculateInStockSubtotal() > 0 && (
                                            <div className="summary-row">
                                                <span>{t('sharedCheckout.subtotal')}</span>
                                                <span>₹{calculateInStockSubtotal().toFixed(2)}</span>
                                            </div>
                                        )}
                                        {!prescription?.rghsTid?.isRghsTid && calculateShortlistedTotal() > 0 && (
                                            <>
                                                <div className="summary-row" style={{ color: '#d97706', fontWeight: '600' }}>
                                                    <span>{t('sharedCheckout.shortlistedAdvance')}</span>
                                                    <span>₹{calculateShortlistedAdvance().toFixed(2)}</span>
                                                </div>
                                                <div className="summary-row" style={{ fontSize: '0.82rem', color: '#64748b' }}>
                                                    <span>{t('sharedCheckout.remainingOnArrival')}</span>
                                                    <span>₹{((calculateShortlistedTotal() - calculateShortlistedAdvance()) + calculateDeliveryCharge(calculateSubtotal())).toFixed(2)}</span>
                                                </div>
                                            </>
                                        )}
                                        {prescription?.rghsTid?.isRghsTid && (
                                            <div className="summary-row" style={{ color: '#059669', fontWeight: '700' }}>
                                                <span>{isHindi ? 'दवाई राशि (RGHS TID)' : 'Medicine Amount (RGHS TID)'}</span>
                                                <span>₹0.00</span>
                                            </div>
                                        )}
                                        <div className="summary-row">
                                            <span>
                                                {prescription?.rghsTid?.isRghsTid
                                                    ? (pharmacyConfig?.rghsPlatformFeeType === 'percent'
                                                        ? `Platform Fee — RGHS TID (${pharmacyConfig?.rghsPlatformFeeValue || 0}%)`
                                                        : 'Platform Fee (RGHS TID)')
                                                    : t('sharedCheckout.platformFee', { percent: pharmacyConfig?.platformFeePercent || 0 })}
                                            </span>
                                            <span>₹{calculatePlatformFee(calculateSubtotal()).toFixed(2)}</span>
                                        </div>
                                        <div className="summary-row">
                                            <span>
                                                {t('sharedCheckout.deliveryFee')}
                                                {prescription?.deliveryMode === 'Home Delivery' ? (isHindi ? ' (Delhivery होम डिलीवरी)' : ' (Delhivery)') : ''}
                                                {(!prescription?.rghsTid?.isRghsTid && calculateShortlistedTotal() > 0) ? (isHindi ? ' (दूसरा भुगतान)' : ' (2nd Payment)') : ''}
                                            </span>
                                            {calculateDeliveryCharge(calculateSubtotal()) === 0 ? (
                                                <span className="free">{t('sharedCheckout.free')}</span>
                                            ) : (
                                                <span style={(!prescription?.rghsTid?.isRghsTid && calculateShortlistedTotal() > 0) ? { color: '#64748b' } : undefined}>
                                                    ₹{calculateDeliveryCharge(calculateSubtotal()).toFixed(2)}
                                                </span>
                                            )}
                                        </div>
                                        {prescription?.deliveryMode === 'Home Delivery' && delhiveryQuote.error && (
                                            <div style={{ fontSize: '12px', color: '#b91c1c', background: '#fef2f2', padding: '6px 10px', borderRadius: '6px', marginTop: '4px' }}>
                                                ⚠️ {delhiveryQuote.error}
                                            </div>
                                        )}
                                        <div className="total-row-shared">
                                            <span>{t('sharedCheckout.total')}</span>
                                            <span>₹{calculateTotal().toFixed(2)}</span>
                                        </div>
                                    </div>
                                </section>

                                {/* 3. Payment or Approval Selection */}
                                <section className="pane-card payment-card">
                                    <div className="card-header-p">
                                        {prescription.approvalRequired && !prescription.userApproved ? <AlertCircle size={20} color="#f59e0b" /> : <CreditCard size={20} />}
                                        <h3>{prescription.approvalRequired && !prescription.userApproved ? t('sharedCheckout.actionRequired') : t('sharedCheckout.paymentMethod')}</h3>
                                    </div>

                                    {prescription.approvalRequired && !prescription.userApproved ? (
                                        <div className="approval-warning-box">
                                            <p style={{ fontSize: '13px', color: '#92400e', marginBottom: '15px', lineHeight: '1.5' }}>
                                                {t('sharedCheckout.provisionNote')}
                                            </p>
                                            <button
                                                type="button"
                                                className="btn-finalize-order"
                                                style={{ background: '#f59e0b' }}
                                                onClick={handleApproveProvision}
                                                disabled={checkoutLoading}
                                            >
                                                {checkoutLoading ? t('sharedCheckout.processing') : t('sharedCheckout.approveProvision')}
                                            </button>
                                        </div>
                                    ) : (
                                        <>
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '14px' }}>
                                                <label
                                                    style={{
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        gap: '10px',
                                                        padding: '10px 12px',
                                                        borderRadius: '8px',
                                                        border: paymentMethod === 'Online' ? '2px solid #00bfa5' : '1px solid #e2e8f0',
                                                        background: paymentMethod === 'Online' ? '#f0fdfa' : '#ffffff',
                                                        cursor: 'pointer',
                                                        fontSize: '13px',
                                                        fontWeight: '600'
                                                    }}
                                                >
                                                    <input
                                                        type="radio"
                                                        name="sharedPaymentMethod"
                                                        value="Online"
                                                        checked={paymentMethod === 'Online'}
                                                        onChange={() => setPaymentMethod('Online')}
                                                    />
                                                    <span>{t('pharmacy.onlinePayment', { defaultValue: 'Online Payment (UPI / Cards / Netbanking)' })}</span>
                                                </label>

                                                {isPartnerCodAvailable && (
                                                    <label
                                                        style={{
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            gap: '10px',
                                                            padding: '10px 12px',
                                                            borderRadius: '8px',
                                                            border: paymentMethod === 'PARTNER_COD' ? '2px solid #00bfa5' : '1px solid #e2e8f0',
                                                            background: paymentMethod === 'PARTNER_COD' ? '#f0fdfa' : '#ffffff',
                                                            cursor: 'pointer',
                                                            fontSize: '13px',
                                                            fontWeight: '600'
                                                        }}
                                                    >
                                                        <input
                                                            type="radio"
                                                            name="sharedPaymentMethod"
                                                            value="PARTNER_COD"
                                                            checked={paymentMethod === 'PARTNER_COD'}
                                                            onChange={() => setPaymentMethod('PARTNER_COD')}
                                                        />
                                                        <span>Partner Cash-on-Delivery (PARTNER_COD)</span>
                                                    </label>
                                                )}
                                            </div>

                                            <button type="submit" className="btn-finalize-order" disabled={checkoutLoading}>
                                                {checkoutLoading ? t('sharedCheckout.processing') : (
                                                    isPartnerCodAvailable && paymentMethod === 'PARTNER_COD'
                                                        ? `Place Order (Partner COD • ₹${calculateTotal().toFixed(2)})`
                                                        : t('sharedCheckout.payAmount', { amount: calculateTotal().toFixed(2) })
                                                )}
                                            </button>
                                         {/*   <p className="secure-p"><CheckCircle size={12} /> {t('sharedCheckout.secureNote')}</p>  */}
                                        </>
                                    )}
                                </section>
                            </div>
                        </aside>
                    </div>
                </form>
            </main>

            {/* Image Zoom Modal */}
            {imageModalSrc && (
                <div className="image-modal-overlay-p" onClick={() => setImageModalSrc(null)}>
                    <div className="image-modal-content-p" onClick={e => e.stopPropagation()}>
                        <img
                            src={imageModalSrc.startsWith('http') ? imageModalSrc : `${API_BASE_URL}${imageModalSrc.startsWith('/') ? '' : '/'}${imageModalSrc}`}
                            alt="Full View"
                        />
                        <button className="btn-close-modal-p" onClick={() => setImageModalSrc(null)}>✕</button>
                    </div>
                </div>
            )}

            <Footer variant="small" />
        </div>
    );
};

export default SharedCheckout;
