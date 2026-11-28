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
    Search
} from 'lucide-react';
import toast from 'react-hot-toast';
import './SharedCheckout.css';
import SimplifyDosage from '../components/SimplifyDosage';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from 'react-i18next';

const SharedCheckout = () => {
    const { t } = useTranslation();
    const { id } = useParams();
    const navigate = useNavigate();
    const [prescription, setPrescription] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [checkoutLoading, setCheckoutLoading] = useState(false);
    const [success, setSuccess] = useState(false);
    const [imageModalSrc, setImageModalSrc] = useState(null);
    const [isDetecting, setIsDetecting] = useState(false);
    const [showLocationHelp, setShowLocationHelp] = useState(false);

    const [shippingDetails, setShippingDetails] = useState({
        street: '',
        city: '',
        state: '',
        zip: '',
        phone: '',
        altPhone: ''
    });

    const detectLocation = () => {
        if (!navigator.geolocation) {
            toast.error("Geolocation is not supported by your browser");
            return;
        }

        setIsDetecting(true);
        navigator.geolocation.getCurrentPosition(
            async (position) => {
                try {
                    const { latitude, longitude } = position.coords;
                    const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
                    const response = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?latlng=${latitude},${longitude}&key=${apiKey}`);
                    const data = await response.json();

                    if (data.status === 'OK' && data.results[0]) {
                        const components = data.results[0].address_components;
                        let street = data.results[0].formatted_address;
                        let locality = '';
                        let sublocality = '';
                        let district = '';
                        let state = '';
                        let zip = '';

                        components.forEach(c => {
                            if (c.types.includes('locality')) locality = c.long_name;
                            if (c.types.includes('sublocality_level_1') || c.types.includes('sublocality')) sublocality = c.long_name;
                            if (c.types.includes('administrative_area_level_2')) district = c.long_name;
                            if (c.types.includes('postal_town')) locality = locality || c.long_name;
                            if (c.types.includes('administrative_area_level_1')) state = c.long_name;
                            if (c.types.includes('postal_code')) zip = c.long_name;
                        });

                        const detectedCity = locality || sublocality || district || '';

                        setShippingDetails(prev => ({
                            ...prev,
                            street,
                            city: detectedCity || prev.city,
                            state: state || prev.state,
                            zip: zip || prev.zip
                        }));
                        toast.success("Location detected!");
                    } else {
                        toast.error("Failed to fetch address. Please enter manually.");
                    }
                } catch (error) {
                    console.error("Location error:", error);
                    toast.error("Error detecting location");
                } finally {
                    setIsDetecting(false);
                }
            },
            (error) => {
                setIsDetecting(false);
                console.error("Location error:", error);
                setShowLocationHelp(true);
            }
        );
    };
    const [paymentMethod, setPaymentMethod] = useState('Online');
    const [savedAddresses, setSavedAddresses] = useState([]);
    const [isLoggedIn, setIsLoggedIn] = useState(false);
    const [showDosageMap, setShowDosageMap] = useState({});
    const [isOrderingForOther, setIsOrderingForOther] = useState(false);
    const [pharmacyConfig, setPharmacyConfig] = useState(null);

    const { user: authUser } = useAuth();

    useEffect(() => {
        fetchPrescription();
        fetchPharmacyConfig();
        if (authUser) {
            setIsLoggedIn(true);
            fetchSavedAddresses();
        }
    }, [id, authUser]);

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
                setSavedAddresses(res.data.savedAddresses);
                // Pre-fill with first address
                setShippingDetails(res.data.savedAddresses[0]);
            }
        } catch (err) {
            console.error("Failed to fetch saved addresses", err);
        }
    };

    const fetchPrescription = async () => {
        try {
            const res = await api.get(`/prescriptions/${id}/public`);
            setPrescription(res.data);

            if (res.data.status === 'Ordered') {
                setSuccess(true);
            }

            // Prioritize the pre-filled pending shipping address from the prescription
            if (res.data.pendingShippingAddress && res.data.pendingShippingAddress.street) {
                setShippingDetails(res.data.pendingShippingAddress);
            } else if (res.data.user?.savedAddresses && res.data.user.savedAddresses.length > 0) {
                setSavedAddresses(res.data.user.savedAddresses);
                setShippingDetails(res.data.user.savedAddresses[0]);
            }

            setLoading(false);
        } catch (err) {
            setError(err.response?.data?.message || 'Prescription not found or inaccessible.');
            setLoading(false);
        }
    };

    const handleInputChange = (e) => {
        const { name, value } = e.target;
        setShippingDetails(prev => ({ ...prev, [name]: value }));
    };

    const handleAddressSelect = (addr) => {
        setShippingDetails(addr);
        // If the address has a phone number that is different from the prescription user's main mobile,
        // we automatically show the phone fields.
        if (addr.phone && addr.phone !== prescription.user?.mobile) {
            setIsOrderingForOther(true);
        } else {
            setIsOrderingForOther(false);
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
                            toast.success("Payment Successful!");
                            setPrescription(prev => ({
                                ...prev,
                                status: 'Ordered',
                                orderId: verifyData.orderId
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
        return Number((calculateInStockSubtotal() + calculateShortlistedAdvance()).toFixed(2));
    };

    const calculatePlatformFee = (subtotal) => {
        if (!pharmacyConfig || subtotal <= 0) return 0;
        return subtotal * (pharmacyConfig.platformFeePercent / 100);
    };

    const calculateDeliveryCharge = (subtotal) => {
        if (!pharmacyConfig || subtotal <= 0) return 0;
        if (pharmacyConfig.deliveryChargeType === 'flat') {
            return pharmacyConfig.flatDeliveryCharge;
        } else {
            if (subtotal < pharmacyConfig.percentDeliveryThreshold) {
                return subtotal * (pharmacyConfig.percentDeliveryBelowThreshold / 100);
            } else {
                return subtotal * (pharmacyConfig.percentDeliveryAboveThreshold / 100);
            }
        }
    };

    const calculateTotal = () => {
        const subtotal = calculateSubtotal();
        const platformFee = calculatePlatformFee(subtotal);
        const deliveryCharge = calculateDeliveryCharge(subtotal);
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
                        <span>{t('sharedCheckout.totalAmount')}</span>
                        <strong className="success-price">₹{prescription.totalPaid?.toFixed(2) || calculateTotal().toFixed(2)}</strong>
                    </div>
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
                    <button className="btn-track-p" onClick={() => navigate(`/track/${prescription.orderId}`)}>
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
                                        {calculateInStockSubtotal() > 0 && (
                                            <div className="summary-row">
                                                <span>{t('sharedCheckout.subtotal')}</span>
                                                <span>₹{calculateInStockSubtotal().toFixed(2)}</span>
                                            </div>
                                        )}
                                        {calculateShortlistedTotal() > 0 && (
                                            <>
                                                <div className="summary-row" style={{ color: '#d97706', fontWeight: '600' }}>
                                                    <span>{t('sharedCheckout.shortlistedAdvance')}</span>
                                                    <span>₹{calculateShortlistedAdvance().toFixed(2)}</span>
                                                </div>
                                                <div className="summary-row" style={{ fontSize: '0.82rem', color: '#64748b' }}>
                                                    <span>{t('sharedCheckout.remainingOnArrival')}</span>
                                                    <span>₹{(calculateShortlistedTotal() - calculateShortlistedAdvance()).toFixed(2)}</span>
                                                </div>
                                            </>
                                        )}
                                        <div className="summary-row">
                                            <span>{t('sharedCheckout.platformFee', { percent: pharmacyConfig?.platformFeePercent || 0 })}</span>
                                            <span>₹{calculatePlatformFee(calculateSubtotal()).toFixed(2)}</span>
                                        </div>
                                        <div className="summary-row">
                                            <span>{t('sharedCheckout.deliveryFee')}</span>
                                            {calculateDeliveryCharge(calculateSubtotal()) === 0 ? (
                                                <span className="free">{t('sharedCheckout.free')}</span>
                                            ) : (
                                                <span>₹{calculateDeliveryCharge(calculateSubtotal()).toFixed(2)}</span>
                                            )}
                                        </div>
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
                                            <button type="submit" className="btn-finalize-order" disabled={checkoutLoading}>
                                                {checkoutLoading ? t('sharedCheckout.processing') : (
                                                    t('sharedCheckout.payAmount', { amount: calculateTotal().toFixed(2) })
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

            {/* Location Help Modal */}
            {showLocationHelp && (
                <div className="location-help-overlay" onClick={() => setShowLocationHelp(false)}>
                    <div className="location-help-card" onClick={e => e.stopPropagation()}>
                        <div className="help-header">
                            <div className="help-icon-circle">
                                <MapPin size={28} color="#3182ce" />
                            </div>
                            <h3>How to Enable Location</h3>
                            <button className="close-help" onClick={() => setShowLocationHelp(false)}>✕</button>
                        </div>

                        <div className="help-body">
                            <p className="help-intro">For a faster checkout, please allow location access in your browser settings:</p>

                            <div className="instruction-image">
                                <img src="/assets/images/location_guide.png" alt="Location Guide" />
                            </div>

                            <div className="steps-list">
                                <div className="step-item">
                                    <span className="step-num">1</span>
                                    <p>Click the <strong>Lock</strong> or <strong>Info</strong> icon in the address bar.</p>
                                </div>
                                <div className="step-item">
                                    <span className="step-num">2</span>
                                    <p>Find <strong>Location</strong> and toggle it to <strong>Allow</strong>.</p>
                                </div>
                                <div className="step-item">
                                    <span className="step-num">3</span>
                                    <p>Refresh the page and try again.</p>
                                </div>
                            </div>

                            <div className="help-note">
                                <Info size={16} />
                                <span>Alternatively, you can enter your address manually in the form.</span>
                            </div>
                        </div>

                        <div className="help-footer">
                            <button className="btn-got-it" onClick={() => setShowLocationHelp(false)}>Got It</button>
                        </div>
                    </div>
                </div>
            )}

            <Footer variant="small" />
        </div>
    );
};

export default SharedCheckout;
