import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Upload, FileText, CheckCircle, Clock, AlertCircle, Camera, ShieldCheck, Zap, Truck, ArrowRight, X, Info, MapPin, Plus, Edit2, Phone, User, Share2, ShoppingBag } from 'lucide-react';
import api, { API_BASE_URL } from '../services/api';
import { formatShippingAddress, extractCleanStreet } from '../utils/addressHelper';
import Navbar from '../components/layout/Navbar';
import Footer from '../components/layout/Footer';
import SEO from '../components/common/SEO';
import SimplifyDosage from '../components/SimplifyDosage';
import { useConfirm } from '../context/ConfirmContext';
import { useAuth } from '../context/AuthContext';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import './OrderMedicine.css';

const getStatusIndex = (status) => {
    if (status === 'Awaiting Approval' || status === 'Payment Pending' || status === 'Doctor Consultation Pending') return 0;
    if (status === 'Advance Paid' || status === 'Processing') return 1;
    if (status === 'Ready for Packing') return 2;
    if (status === 'Ready for Dispatch') return 3;
    if (status === 'In Transit' || status === 'Arrived at Partner Shop' || status === 'Out for Delivery') return 4;
    if (status === 'Delivered') return 5;
    return -1;
};

const VerifiedItemRow = ({ item }) => {
    const { t } = useTranslation();
    const [showDosage, setShowDosage] = useState(false);
    const hasDosage = item.time || item.frequency || item.foodRelation || item.intakeMethod || item.dosage;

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
        ? [strips > 0 ? `${strips} Strip` : '', looseTabs > 0 ? `${looseTabs} Tab` : ''].filter(Boolean).join(' + ')
        : `${t('pharmacy.unit')}: ${item.quantity || 1}`;

    return (
        <div style={{ marginBottom: '15px', borderBottom: '2px solid #cbd5e0', paddingBottom: '10px' }}>
            <div className="item-row" style={{ borderBottom: 'none', padding: 0, marginBottom: '6px', alignItems: 'flex-start' }}>
                <div style={{ flex: 1, paddingRight: '10px' }}>
                    <div className="item-name" style={{ fontWeight: '600', color: '#2d3748', fontSize: '1.05rem' }}>
                        {item.medicineName}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '4px', fontSize: '12px', color: '#4a5568' }}>
                        {item.margPackName && (
                            <span style={{ background: '#edf2f7', padding: '2px 7px', borderRadius: '4px', fontWeight: '600' }}>
                                Pack: {item.margPackName}
                            </span>
                        )}
                        <span style={{ background: '#edf2f7', padding: '2px 7px', borderRadius: '4px', fontWeight: '600' }}>
                            {qtyText}
                        </span>
                        {disPct > 0 && (
                            <span style={{ background: '#dcfce7', color: '#15803d', padding: '2px 7px', borderRadius: '4px', fontWeight: '700' }}>
                                {disPct}% OFF{savings > 0 ? ` (Save ₹${savings.toFixed(2)})` : ''}
                            </span>
                        )}
                        {(sgst > 0 || cgst > 0) && (
                            <span style={{ color: '#64748b', padding: '2px 4px' }}>
                                Incl. SGST {sgst}% + CGST {cgst}%
                            </span>
                        )}
                        {item.fulfillmentStatus === 'Shortlisted' && (
                            <span style={{ background: '#fef3c7', color: '#b45309', padding: '2px 7px', borderRadius: '4px', fontWeight: '700' }}>
                                ⌛ Shortlisted (50% Advance)
                            </span>
                        )}
                    </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                    {mrpTotal > finalPrice && (
                        <div style={{ fontSize: '12px', color: '#94a3b8', textDecoration: 'line-through' }}>
                            ₹{mrpTotal.toFixed(2)}
                        </div>
                    )}
                    <div className="item-price" style={{ fontWeight: 'bold' }}>₹{finalPrice.toFixed(2)}</div>
                </div>
            </div>
            {hasDosage ? (
                <div style={{ marginTop: '0px' }}>
                    <button
                        type="button"
                        onClick={() => setShowDosage(!showDosage)}
                        style={{
                            background: 'none', border: 'none', color: '#3182ce', fontSize: '14px',
                            cursor: 'pointer', padding: 0, fontWeight: '500', display: 'flex', alignItems: 'center'
                        }}
                    >
                        {showDosage ? t('pharmacy.hideDosage') : t('pharmacy.viewDosage')}
                    </button>
                    {showDosage && (
                        <div style={{ marginTop: '12px', animation: 'fadeIn 0.3s ease-in-out' }}>
                            <SimplifyDosage
                                time={item.time}
                                frequency={item.frequency}
                                foodRelation={item.foodRelation}
                                intakeMethod={item.intakeMethod}
                                additionalNotes={item.dosage}
                            />
                        </div>
                    )}
                </div>
            ) : (
                <div style={{ fontSize: '13px', color: '#718096', marginTop: '4px' }}>
                    <Info size={12} style={{ display: 'inline', marginRight: '4px' }} /> {t('pharmacy.noDosage')}
                </div>
            )}
        </div>
    );
};

const OrderMedicine = () => {
    const { t, i18n } = useTranslation();
    const isHindi = i18n.language === 'hi' || i18n.language?.startsWith('hi');
    const navigate = useNavigate();
    const { user } = useAuth();
    const { showAlert } = useConfirm();
    const [files, setFiles] = useState([]);
    const [previews, setPreviews] = useState([]);
    const file = files[0] || null;
    const preview = previews[0] || null;
    const setFile = (f) => setFiles(f ? [f] : []);
    const setPreview = (p) => setPreviews(p ? [p] : []);
    const [loading, setLoading] = useState(false);
    const [success, setSuccess] = useState(false);
    const [error, setError] = useState(null);
    const [myPrescriptions, setMyPrescriptions] = useState([]);
    const [myOrders, setMyOrders] = useState([]);
    const [guestHistoryError, setGuestHistoryError] = useState(null);
    const [paymentMethod, setPaymentMethod] = useState('Online');
    const [isSyncing, setIsSyncing] = useState(false);
    const [showPostUploadModal, setShowPostUploadModal] = useState(false);
    const [showRecentModal, setShowRecentModal] = useState(false);

    // Checkout Modal State
    const [checkoutModalOpen, setCheckoutModalOpen] = useState(false);
    const [selectedPrescription, setSelectedPrescription] = useState(null);
    const [checkoutLoading, setCheckoutLoading] = useState(false);
    const [checkoutError, setCheckoutError] = useState(null);
    const [checkoutSuccess, setCheckoutSuccess] = useState(false);

    // Guest Info Modal State
    const [showGuestModal, setShowGuestModal] = useState(false);
    const [guestName, setGuestName] = useState('');
    const [guestMobile, setGuestMobile] = useState('');

    // Image Viewer Modal State
    const [imageModalSrc, setImageModalSrc] = useState(null);

    // Track Order Modal State
    const [trackModalOpen, setTrackModalOpen] = useState(false);
    const [selectedTrackOrder, setSelectedTrackOrder] = useState(null);
    const [isReorderFlow, setIsReorderFlow] = useState(false);
    const [pharmacyConfig, setPharmacyConfig] = useState(null);
    const [contactPhone, setContactPhone] = useState('8306305569');

    const [shippingDetails, setShippingDetails] = useState({
        _id: null,
        street: '',
        city: '',
        villageName: '',
        state: '',
        zip: '',
        phone: ''
    });
    const [savedAddresses, setSavedAddresses] = useState([]);
    const [isAddingNewAddress, setIsAddingNewAddress] = useState(false);
    const [activeStep, setActiveStep] = useState(1);

    const [notes, setNotes] = useState('');
    const [faqAnswers, setFaqAnswers] = useState({});
    const [pincodeError, setPincodeError] = useState('');
    const zipTimeoutRef = useRef(null);

    // Client Flowchart Page 1 Requirements
    const [courseDays, setCourseDays] = useState('');
    const [needAllMedicines, setNeedAllMedicines] = useState(true); // true: 'पर्ची की सभी दवाई चाहिए', false: 'पर्ची की कुछ दवाई चाहिए'
    const [isRghsTid, setIsRghsTid] = useState(false);
    const [rghsTidId, setRghsTidId] = useState('');
    const [deliveryMode, setDeliveryMode] = useState('Bus / Partner Shop Pickup');
    const [pickupPreference, setPickupPreference] = useState('Partner Shop');
    const [villagePartnerInfo, setVillagePartnerInfo] = useState({ hasPartner: false, partner: null });
    const [delhiveryQuote, setDelhiveryQuote] = useState({
        loading: false,
        checkedPin: '',
        serviceable: null,
        estimatedCharge: null,
        error: null
    });

    useEffect(() => {
        const vil = (shippingDetails.villageName || '').trim();
        const cty = (shippingDetails.city || '').trim();
        if (!vil && !cty) {
            setVillagePartnerInfo({ hasPartner: false, partner: null });
            return;
        }
        api.get(`/partner-shop/lookup?village=${encodeURIComponent(vil)}&city=${encodeURIComponent(cty)}`)
            .then(res => {
                const data = res.data || { hasPartner: false, partner: null };
                setVillagePartnerInfo(data);
                setPickupPreference(data.hasPartner ? 'Partner Shop' : 'Direct Bus');
            })
            .catch(() => setVillagePartnerInfo({ hasPartner: false, partner: null }));
    }, [shippingDetails.villageName, shippingDetails.city]);

    useEffect(() => {
        const activeMode = (checkoutModalOpen && selectedPrescription?.deliveryMode)
            ? selectedPrescription.deliveryMode
            : deliveryMode;
        const cleanPin = String(shippingDetails.zip || '').replace(/\D/g, '').slice(0, 6);
        if (activeMode !== 'Home Delivery' || cleanPin.length !== 6) {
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
    }, [deliveryMode, shippingDetails.zip, checkoutModalOpen, selectedPrescription]);
    const [showPastRxModal, setShowPastRxModal] = useState(false);
    const [selectedPastRx, setSelectedPastRx] = useState(null);
    const [showUploadPickerModal, setShowUploadPickerModal] = useState(false);

    // Auto-dismiss upload picker modal whenever a preview is present
    useEffect(() => {
        if (preview) {
            setShowUploadPickerModal(false);
        }
    }, [preview]);

    const openCameraPicker = (e) => {
        if (e && e.stopPropagation) {
            e.preventDefault();
            e.stopPropagation();
        }
        setShowUploadPickerModal(false);
        setTimeout(() => {
            const camInput = document.getElementById('presc-upload-camera');
            if (camInput) {
                camInput.value = '';
                camInput.click();
            }
        }, 50);
    };

    const openGalleryPicker = (e) => {
        if (e && e.stopPropagation) {
            e.preventDefault();
            e.stopPropagation();
        }
        setShowUploadPickerModal(false);
        setTimeout(() => {
            const galInput = document.getElementById('presc-upload-gallery');
            if (galInput) {
                galInput.value = '';
                galInput.click();
            }
        }, 50);
    };

    const getAllowedPincodes = (cfg = pharmacyConfig) => {
        const fromAccepted = String(cfg?.acceptedPincodes || '')
            .split(',')
            .map(p => p.trim())
            .filter(Boolean);
        if (fromAccepted.length > 0) return fromAccepted;
        return (cfg?.pincodeVillages || [])
            .map(pv => String(pv?.pincode || '').trim())
            .filter(Boolean);
    };

    const validatePincode = (pincodeValue, cfg = pharmacyConfig) => {
        const pin = (pincodeValue || '').trim();
        if (!pin || pin.length < 6 || !/^\d{6}$/.test(pin)) {
            setPincodeError('');
            return false;
        }
        const allowedPincodes = getAllowedPincodes(cfg);
        if (allowedPincodes.length > 0 && !allowedPincodes.includes(pin)) {
            const villages = cfg?.serviceableVillages || (isHindi ? "छापर, सांडवा, बीदासर" : "Chhapar, Sandwa, Bidasar");
            const defaultNotice = isHindi 
                ? `इस शहर/गाँव में अभी सेवा उपलब्ध नहीं है, शीघ्र ही सेवा शुरू होगी, अभी यह सेवा ${villages} के लिए उपलब्ध है`
                : `Service is not yet available in this town/village. It will start soon. Currently, this service is available for ${villages}`;
            const errMsg = (isHindi ? cfg?.unserviceableNoticeHi : cfg?.unserviceableNotice) || cfg?.unserviceableNotice || defaultNotice;
            setPincodeError(errMsg);
            return false;
        }
        setPincodeError('');
        return true;
    };

    const getVillagesForPincode = (pincodeValue) => {
        const pin = (pincodeValue || '').trim();
        if (!/^\d{6}$/.test(pin)) return [];
        const pvList = pharmacyConfig?.pincodeVillages || [];
        const matches = pvList.filter(pv => (pv.pincode || '').trim() === pin);
        if (matches.length > 0) {
            return [...new Set(matches.flatMap(m => String(m.villages || '').split(',').map(v => v.trim()).filter(Boolean)))];
        }
        if (pvList.length > 0) {
            return [];
        }
        if (pharmacyConfig?.serviceableVillages) {
            return pharmacyConfig.serviceableVillages.split(',').map(v => v.trim()).filter(Boolean);
        }
        return ['छापर', 'सांडवा', 'बीदासर'];
    };

    const handleManualZipChange = (newZip) => {
        const cleanZip = String(newZip || '').replace(/\D/g, '').slice(0, 6);
        if (zipTimeoutRef.current) {
            clearTimeout(zipTimeoutRef.current);
        }
        if (cleanZip.length < 6) {
            setPincodeError('');
            setShippingDetails(prev => ({ ...prev, zip: cleanZip, villageName: '', city: '' }));
            return;
        }
        const isValid = validatePincode(cleanZip);
        const villages = isValid ? getVillagesForPincode(cleanZip) : [];
        setShippingDetails(prev => ({
            ...prev,
            zip: cleanZip,
            city: villages.length > 0 ? villages[0] : '',
            villageName: villages.length > 0 ? villages[0] : ''
        }));
    };

    const [suggestions, setSuggestions] = useState([]);
    const [activeInputContext, setActiveInputContext] = useState(''); // 'main' or 'modal'
    const autocompleteServiceRef = useRef(null);
    const sessionTokenRef = useRef(null);

    // Dynamically load Google Maps Javascript API with places library
    useEffect(() => {
        if (window.google?.maps?.places) return;
        const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
        if (!apiKey) return;

        // Check if there is already a script with maps.googleapis.com
        const existingScript = document.querySelector('script[src*="maps.googleapis.com"]');
        if (existingScript) return;

        const script = document.createElement('script');
        script.src = `https://maps.googleapis.com/maps/api/js?key=${apiKey}&libraries=places`;
        script.async = true;
        script.defer = true;
        document.head.appendChild(script);
    }, []);

    // Global listener to close suggestions when clicking outside
    useEffect(() => {
        const handleClickOutside = () => {
            setSuggestions([]);
        };
        document.addEventListener('click', handleClickOutside);
        return () => {
            document.removeEventListener('click', handleClickOutside);
        };
    }, []);

    const fetchSuggestions = (query) => {
        if (!query.trim()) {
            setSuggestions([]);
            return;
        }
        if (!window.google?.maps?.places) return;

        if (!autocompleteServiceRef.current) {
            autocompleteServiceRef.current = new window.google.maps.places.AutocompleteService();
        }
        if (!sessionTokenRef.current) {
            sessionTokenRef.current = new window.google.maps.places.AutocompleteSessionToken();
        }

        autocompleteServiceRef.current.getPlacePredictions(
            {
                input: query,
                sessionToken: sessionTokenRef.current,
                componentRestrictions: { country: 'in' }
            },
            (predictions, status) => {
                if (status === window.google.maps.places.PlacesServiceStatus.OK && predictions) {
                    setSuggestions(predictions);
                } else {
                    setSuggestions([]);
                }
            }
        );
    };

    const handleSelectSuggestion = (placeId) => {
        if (!window.google?.maps?.places) return;

        const dummyDiv = document.createElement('div');
        const service = new window.google.maps.places.PlacesService(dummyDiv);

        service.getDetails(
            {
                placeId: placeId,
                fields: ['address_components', 'formatted_address'],
                sessionToken: sessionTokenRef.current
            },
            (place, status) => {
                if (status === window.google.maps.places.PlacesServiceStatus.OK && place) {
                    const components = place.address_components;
                    let street = place.formatted_address || '';
                    let city = '';
                    let state = '';
                    let zip = '';

                    components.forEach(c => {
                        if (c.types.includes('locality')) {
                            city = c.long_name;
                        } else if (c.types.includes('administrative_area_level_1')) {
                            state = c.long_name;
                        } else if (c.types.includes('postal_code')) {
                            zip = c.long_name;
                        }
                    });

                    setShippingDetails(prev => ({
                        ...prev,
                        street: street,
                        city: city || prev.city,
                        state: state || prev.state,
                        zip: zip || prev.zip
                    }));

                    if (zip) {
                        validatePincode(zip);
                    }

                    // Reset suggestions and session token
                    sessionTokenRef.current = new window.google.maps.places.AutocompleteSessionToken();
                    setSuggestions([]);
                }
            }
        );
    };

    const handleStreetChange = (val, context) => {
        setShippingDetails(prev => ({ ...prev, street: val }));
        setActiveInputContext(context);
        fetchSuggestions(val);
    };

    const getContactTiming = () => {
        const hour = new Date().getHours();
        if (hour >= 21 || hour < 8) {
            return {
                text: i18n.language === 'hi'
                    ? (pharmacyConfig?.nightTimeContactTextHi || pharmacyConfig?.nightTimeContactText || "फाउंडेशन आपसे सुबह 8:30 बजे संपर्क करेगा")
                    : (pharmacyConfig?.nightTimeContactText || "Foundation will contact you at 8:30 AM"),
                icon: <Clock size={14} />,
                type: 'night'
            };
        } else {
            return {
                text: i18n.language === 'hi'
                    ? (pharmacyConfig?.dayTimeContactTextHi || pharmacyConfig?.dayTimeContactText || "फार्मासिस्ट आपसे 10-20 मिनट में संपर्क करेगा")
                    : (pharmacyConfig?.dayTimeContactText || "Pharmacist will contact you in 10-20 minutes"),
                icon: <Zap size={14} />,
                type: 'day'
            };
        }
    };

    const fetchPharmacyConfig = async () => {
        try {
            const res = await api.get('/settings/pharmacy/public');
            setPharmacyConfig(res.data);
        } catch (err) {
            console.error("Failed to fetch pharmacy config", err);
        }
    };

    const fetchOrders = async () => {
        try {
            const isUserLoggedIn = !!localStorage.getItem('user');
            const gMobile = localStorage.getItem('guestMobile');

            let res;
            if (isUserLoggedIn) {
                res = await api.get('/orders/my');
            } else if (gMobile) {
                try {
                    res = await api.get(`/orders/guest-history/${gMobile}`);
                } catch (err) {
                    if (err.response?.status === 401) {
                        setGuestHistoryError(err.response.data?.message || t('pharmacy.loginRequired') || 'This mobile number is registered. Please login to view history.');
                        setMyOrders([]);
                        return;
                    }
                    throw err;
                }
            } else {
                return;
            }
            setGuestHistoryError(null);
            setMyOrders(res.data);
        } catch (err) {
            console.error('Failed to fetch orders', err);
        }
    };

    const fetchHistory = async () => {
        try {
            const isUserLoggedIn = !!localStorage.getItem('user');
            const gMobile = localStorage.getItem('guestMobile');

            let res;
            if (isUserLoggedIn) {
                res = await api.get('/prescriptions/my');
            } else if (gMobile) {
                try {
                    res = await api.get(`/prescriptions/guest-history/${gMobile}`);
                } catch (err) {
                    if (err.response?.status === 401) {
                        setGuestHistoryError(err.response.data?.message || t('pharmacy.loginRequired') || 'This mobile number is registered. Please login to view history.');
                        setMyPrescriptions([]);
                        return;
                    }
                    throw err;
                }
            } else {
                return;
            }
            setGuestHistoryError(null);
            setMyPrescriptions(res.data);
        } catch (err) {
            console.error(err);
        }
    };

    async function handleSync() {
        setIsSyncing(true);
        try {
            await Promise.all([fetchHistory(), fetchOrders()]);
            toast.success(t('pharmacy.logUpdated'));
        } catch (err) {
            toast.error(t('pharmacy.syncFailed'));
        } finally {
            setTimeout(() => setIsSyncing(false), 800);
        }
    }

    const [isDetecting, setIsDetecting] = useState(false);
    const [showLocationHelp, setShowLocationHelp] = useState(false);

    const handleDetectLocation = () => {
        if (!navigator.geolocation) {
            toast.error("Geolocation is not supported by your browser");
            return;
        }

        setIsDetecting(true);
        toast.loading(t('pharmacy.detectingLocation') || "Detecting location...", { id: 'detect-location' });
        navigator.geolocation.getCurrentPosition(
            async (position) => {
                try {
                    const { latitude, longitude } = position.coords;
                    const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
                    let street = '';
                    let city = '';
                    let state = '';
                    let zip = '';

                    if (apiKey) {
                        try {
                            const response = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?latlng=${latitude},${longitude}&key=${apiKey}`);
                            const data = await response.json();
                            if (data.status === 'OK' && data.results?.[0]) {
                                const components = data.results[0].address_components || [];
                                components.forEach(c => {
                                    if (c.types.includes('locality')) city = c.long_name;
                                    else if (c.types.includes('sublocality_level_1') && !city) city = c.long_name;
                                    else if (c.types.includes('postal_town') && !city) city = c.long_name;
                                    else if (c.types.includes('administrative_area_level_2') && !city) city = c.long_name;
                                    if (c.types.includes('administrative_area_level_1')) state = c.long_name;
                                    if (c.types.includes('postal_code')) zip = c.long_name;
                                });
                                street = extractCleanStreet(components, data.results[0].formatted_address || '', { city, state, zip });
                            }
                        } catch {
                            // fall through to Nominatim
                        }
                    }

                    if (!street && !zip) {
                        const nomRes = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}&addressdetails=1`);
                        const nomData = await nomRes.json();
                        if (nomData?.address) {
                            const a = nomData.address;
                            const cleanStreetParts = [a.house_number, a.road, a.neighbourhood, a.suburb].filter(Boolean).join(', ');
                            city = a.city || a.town || a.village || a.county || '';
                            state = a.state || 'Rajasthan';
                            zip = a.postcode || '';
                            street = cleanStreetParts || extractCleanStreet([], nomData.display_name || '', { city, state, zip });
                        }
                    }

                    zip = String(zip || '').replace(/\D/g, '').slice(0, 6);

                    if (street || zip) {
                        let matchedVillage = city;
                        if (/^\d{6}$/.test(zip)) {
                            const isPinValid = validatePincode(zip);
                            if (isPinValid) {
                                const pinVillages = getVillagesForPincode(zip);
                                if (pinVillages.length > 0) {
                                    const found = pinVillages.find(v => (city || '').toLowerCase().includes(v.toLowerCase()) || v.toLowerCase().includes((city || '').toLowerCase()));
                                    matchedVillage = found || pinVillages[0];
                                }
                            }
                        }

                        setShippingDetails(prev => ({
                            ...prev,
                            street: street || prev.street,
                            city: matchedVillage || city || prev.city,
                            villageName: matchedVillage || prev.villageName,
                            state: state || prev.state || 'Rajasthan',
                            zip: zip || prev.zip
                        }));
                        toast.success(t('pharmacy.locationDetected') || "Location detected!", { id: 'detect-location' });
                    } else {
                        toast.error("Failed to fetch address. Please enter manually.", { id: 'detect-location' });
                    }
                } catch (error) {
                    console.error("Location error:", error);
                    toast.error("Error detecting location", { id: 'detect-location' });
                } finally {
                    setIsDetecting(false);
                }
            },
            (error) => {
                setIsDetecting(false);
                toast.dismiss('detect-location');
                console.error("Location error:", error);
                setShowLocationHelp(true);
            },
            { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
        );
    };

    useEffect(() => {
        if (pharmacyConfig && /^\d{6}$/.test((shippingDetails.zip || '').trim())) {
            validatePincode(shippingDetails.zip, pharmacyConfig);
        }
    }, [pharmacyConfig]);

    useEffect(() => {
        const storedName = localStorage.getItem('guestName');
        const storedMobile = localStorage.getItem('guestMobile');
        if (storedName) setGuestName(storedName);
        if (storedMobile) setGuestMobile(storedMobile);
        fetchHistory();
        fetchOrders();
        fetchPharmacyConfig();
        if (localStorage.getItem('user')) {
            fetchSavedAddresses();
        } else {
            try {
                const localSaved = JSON.parse(localStorage.getItem('savedAddresses') || '[]');
                if (localSaved && localSaved.length > 0) {
                    setSavedAddresses(localSaved);
                    setShippingDetails(localSaved[0]);
                    setIsAddingNewAddress(false);
                    validatePincode(localSaved[0].zip);
                } else {
                    const singleLocal = JSON.parse(localStorage.getItem('savedShippingDetails') || 'null');
                    if (singleLocal && singleLocal.street) {
                        setSavedAddresses([singleLocal]);
                        setShippingDetails(singleLocal);
                        setIsAddingNewAddress(false);
                        validatePincode(singleLocal.zip);
                    } else {
                        setIsAddingNewAddress(true);
                    }
                }
            } catch (e) {
                setIsAddingNewAddress(true);
            }
        }

        const fetchSettings = async () => {
            try {
                const { data } = await api.get('/content/settings');
                setContactPhone((data && data.contact_phone) || '8306305569');
            } catch (err) {
                console.error("Failed to fetch settings in OrderMedicine", err);
            }
        };
        fetchSettings();
    }, []);

    useEffect(() => {
        const lookupGuestName = async () => {
            if (guestMobile.length === 10 && !guestName) {
                try {
                    const { data } = await api.get(`/users/guest-lookup/${guestMobile}`);
                    if (data.name) {
                        setGuestName(data.name);
                        localStorage.setItem('guestName', data.name);
                    }
                } catch (err) {
                    // Ignore lookup failures
                }
            }
        };
        lookupGuestName();
    }, [guestMobile]);

    const [isDragOver, setIsDragOver] = useState(false);

    const processFiles = (selectedList) => {
        setShowUploadPickerModal(false);
        const incoming = Array.from(selectedList || []);
        if (incoming.length === 0) return;

        const remainingSlots = 3 - files.length;
        if (remainingSlots <= 0) {
            toast.error(isHindi ? 'अधिकतम 3 फोटो ही अपलोड किए जा सकते हैं' : 'Maximum 3 photos allowed');
            return;
        }

        const validFiles = [];
        for (const f of incoming) {
            if (!f.type.startsWith('image/')) {
                toast.error(isHindi ? 'केवल छवि फ़ाइलें (JPG, PNG) स्वीकार्य हैं' : 'Only image files (JPG, PNG) are accepted');
                continue;
            }
            if (f.size > 4 * 1024 * 1024) {
                toast.error(t('pharmacy.maxSizeError'));
                continue;
            }
            validFiles.push(f);
        }

        if (validFiles.length === 0) return;
        if (validFiles.length > remainingSlots) {
            toast.error(isHindi ? 'अधिकतम 3 फोटो ही अपलोड किए जा सकते हैं' : 'Maximum 3 photos allowed');
        }
        const toAdd = validFiles.slice(0, remainingSlots);
        setSelectedPastRx(null);
        setFiles(prev => [...prev, ...toAdd]);
        setPreviews(prev => [...prev, ...toAdd.map(f => URL.createObjectURL(f))]);
        setError(null);
    };

    const handleFileChange = (e) => {
        setShowUploadPickerModal(false);
        if (e.target.files && e.target.files.length > 0) {
            processFiles(e.target.files);
        }
    };

    const handleDragOver = (e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragOver(true);
    };

    const handleDragLeave = (e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragOver(false);
    };

    const handleDrop = (e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragOver(false);
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            processFiles(e.dataTransfer.files);
        }
    };

    const handleSubmit = async (e, isGuest = false) => {
        if (e) e.preventDefault();

        const isUserLoggedIn = !!localStorage.getItem('user');

        if (!isUserLoggedIn && !isGuest) {
            if (guestName && guestMobile) {
                return handleSubmit(null, true);
            }
            setShowGuestModal(true);
            return;
        }

        // Validate Address details first
        if (!shippingDetails.street || !shippingDetails.city || !shippingDetails.state || !shippingDetails.zip) {
            const errStr = isHindi ? "कृपया डिलीवरी का पूरा पता भरें" : "Please fill in all delivery address fields.";
            toast.error(errStr);
            setError(errStr);
            return;
        }

        // Phone is required for delivery
        const deliveryPhone = shippingDetails.phone || guestMobile || (user ? user.mobile : '');
        if (!deliveryPhone) {
            const errStr = isHindi ? "डिलीवरी के लिए मोबाइल नंबर आवश्यक है" : "A contact number is required for delivery.";
            toast.error(errStr);
            setError(errStr);
            return;
        }

        // Validate Pincode serviceability
        const userPincode = shippingDetails.zip.trim();
        if (pharmacyConfig?.acceptedPincodes && pharmacyConfig.acceptedPincodes.trim() !== '') {
            const allowedPincodes = pharmacyConfig.acceptedPincodes.split(',').map(pin => pin.trim());
            if (!allowedPincodes.includes(userPincode)) {
                const errMsg = `${isHindi ? "क्षमा करें, हम इस पिन कोड पर डिलीवरी नहीं करते हैं। सेवा योग्य पिन कोड हैं" : "Sorry, we do not deliver to this pin code. Serviceable pin codes are"}: ${allowedPincodes.join(', ')}`;
                setPincodeError(errMsg);
                return;
            }
        }

        if (!file && !selectedPastRx) {
            setError(t('pharmacy.selectFile'));
            return;
        }

        if (pharmacyConfig?.faqs && pharmacyConfig.faqs.length > 0) {
            const missingAnswers = pharmacyConfig.faqs.filter(faq => !faqAnswers[faq.id] || faqAnswers[faq.id].trim() === '');
            if (missingAnswers.length > 0) {
                toast.error(`${t('pharmacy.yourAnswer')}: ${missingAnswers[0].question}`);
                setError(t('pharmacy.answerRequired'));
                return;
            }
        }

        const formData = new FormData();
        if (files.length > 0) {
            files.slice(0, 3).forEach(f => formData.append('prescription', f));
        }
        if (notes) formData.append('notes', notes);
        formData.append('courseDays', (courseDays && Number(courseDays) > 0) ? Number(courseDays) : 15);
        formData.append('needAllMedicines', needAllMedicines ? 'ALL' : 'PARTIAL');
        formData.append('isRghsTid', isRghsTid ? 'true' : 'false');
        if (isRghsTid && rghsTidId.trim()) {
            formData.append('rghsTidId', rghsTidId.trim());
        }
        formData.append('deliveryMode', deliveryMode);
        formData.append('pickupPreference', deliveryMode === 'Bus / Partner Shop Pickup' ? pickupPreference : 'Partner Shop');
        if (selectedPastRx) {
            formData.append('reusedPrescriptionId', selectedPastRx._id);
        }

        const answerArray = (pharmacyConfig?.faqs || [])
            .filter(faq => faqAnswers[faq.id])
            .map(faq => ({ question: faq.question, answer: faqAnswers[faq.id] }));

        if (answerArray.length > 0) {
            formData.append('faqAnswers', JSON.stringify(answerArray));
        }

        if (isGuest) {
            formData.append('guestName', guestName);
            formData.append('guestMobile', guestMobile);
        }

        formData.append('shippingAddress', JSON.stringify({
            ...shippingDetails,
            phone: deliveryPhone
        }));

        setLoading(true);
        try {
            await api.post('/prescriptions', formData, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });
            setShowPostUploadModal(true);
            setShowGuestModal(false);
            setFile(null);
            setPreview(null);
            setSelectedPastRx(null);
            const fileInput = document.getElementById('presc-upload');
            if (fileInput) fileInput.value = '';
            // Persist the confirmed address to localStorage for future orders
            try {
                const currentShipping = {
                    ...shippingDetails,
                    phone: deliveryPhone,
                    _id: shippingDetails._id || `addr_${Date.now()}`,
                    updatedAt: new Date().toISOString()
                };
                localStorage.setItem('savedShippingDetails', JSON.stringify(currentShipping));
                const existingSaved = JSON.parse(localStorage.getItem('savedAddresses') || '[]');
                const foundIdx = existingSaved.findIndex(a => 
                    (a._id && a._id === currentShipping._id) || 
                    (a.street === currentShipping.street && a.zip === currentShipping.zip)
                );
                if (foundIdx >= 0) {
                    existingSaved[foundIdx] = currentShipping;
                } else {
                    existingSaved.unshift(currentShipping);
                }
                localStorage.setItem('savedAddresses', JSON.stringify(existingSaved));
            } catch (e) {}

            if (isUserLoggedIn) {
                fetchHistory();
                fetchOrders();
            } else if (isGuest) {
                localStorage.setItem('guestMobile', guestMobile);
                localStorage.setItem('guestName', guestName);
                fetchHistory();
                fetchOrders();
            }
        } catch (err) {
            setError(err.response?.data?.message || 'Upload failed');
            toast.error(err.response?.data?.message || 'Upload failed');
        } finally {
            setLoading(false);
        }
    };

    const handleGuestSubmit = (e) => {
        e.preventDefault();
        if (!guestName || !guestMobile) {
            toast.error(t('pharmacy.fillGuest'));
            return;
        }
        if (guestMobile.length < 10) {
            toast.error(t('pharmacy.validMobile'));
            return;
        }
        handleSubmit(null, true);
    };

    const handleCopyLink = (prescriptionId) => {
        const url = `${window.location.origin}/checkout/${prescriptionId}`;
        navigator.clipboard.writeText(url);
        toast.success(t('pharmacy.linkCopied'));
    };

    const getStatusBadge = (status) => {
        switch (status) {
            case 'Pending': return <span className="status-badge pending"><Clock size={14} /> {t('pharmacy.badges.pending')}</span>;
            case 'Doctor Approval Pending': return <span className="status-badge review" style={{ background: '#f5f3ff', color: '#7c3aed' }}><Clock size={14} /> Doctor Approval Pending</span>;
            case 'Verified': return <span className="status-badge verified"><CheckCircle size={14} /> {t('pharmacy.badges.verified')}</span>;
            case 'Rejected': return <span className="status-badge rejected"><AlertCircle size={14} /> {t('pharmacy.badges.rejected')}</span>;
            case 'Under Review': return <span className="status-badge review"><FileText size={14} /> {t('pharmacy.badges.reviewing')}</span>;
            case 'Ordered': return <span className="status-badge verified" style={{ background: '#ebf8ff', color: '#2b6cb0' }}><Zap size={14} /> {t('pharmacy.badges.ordered')}</span>;
            default: return <span>{status}</span>;
        }
    };

    const handleProceedToStep2 = () => {
        // If user is choosing from saved addresses and not adding new:
        if (!isAddingNewAddress && savedAddresses.length > 0) {
            const selected = shippingDetails.street ? shippingDetails : savedAddresses[0];
            if (!selected || !selected.street || !selected.street.trim()) {
                toast.error(isHindi ? "कृपया डिलीवरी का पता चुनें" : "Please select a delivery address");
                return;
            }
            if (!selected.zip || !validatePincode(selected.zip)) {
                toast.error(pincodeError || (isHindi ? "पिन कोड सेवा क्षेत्र में नहीं है" : "Pincode is not serviceable"));
                return;
            }
            const selectedVillage = selected.villageName || selected.city;
            if (!selectedVillage || !selectedVillage.trim()) {
                toast.error(isHindi ? "कृपया गाँव / कस्बा चुनें" : "Please select village/city");
                return;
            }
            const phoneToUse = selected.phone || guestMobile || (user ? user.mobile : '');
            if (!phoneToUse || phoneToUse.trim().length < 10) {
                toast.error(isHindi ? "कृपया वैध 10-अंकों का मोबाइल नंबर भरें" : "Please enter a valid 10-digit phone number");
                return;
            }
            setShippingDetails(prev => ({ ...prev, ...selected, phone: phoneToUse }));
            setActiveStep(2);
            window.scrollTo({ top: 150, behavior: 'smooth' });
            return;
        }

        // Validate newly entered address:
        if (!shippingDetails.street || !shippingDetails.street.trim()) {
            toast.error(isHindi ? "कृपया मकान/सड़क का पता भरें" : "Please enter street address");
            return;
        }
        if (!/^\d{6}$/.test((shippingDetails.zip || '').trim())) {
            toast.error(isHindi ? "कृपया 6 अंकों का पिन कोड भरें" : "Please enter a valid 6-digit PIN code");
            return;
        }
        if (!validatePincode(shippingDetails.zip)) {
            toast.error(pincodeError || (isHindi ? "पिन कोड सेवा क्षेत्र में नहीं है" : "Pincode is not serviceable"));
            return;
        }
        const currentVillage = shippingDetails.villageName || shippingDetails.city;
        if (!currentVillage || !currentVillage.trim()) {
            toast.error(isHindi ? "कृपया गाँव / कस्बा चुनें" : "Please select village/city");
            return;
        }
        const resolvedState = (shippingDetails.state || '').trim() || 'Rajasthan';

        const phoneToUse = shippingDetails.phone || guestMobile || (user ? user.mobile : '');
        if (!phoneToUse || phoneToUse.trim().length < 10) {
            toast.error(isHindi ? "कृपया वैध 10-अंकों का मोबाइल नंबर भरें" : "Please enter a valid 10-digit phone number");
            return;
        }

        const updatedShipping = {
            ...shippingDetails,
            state: resolvedState,
            city: currentVillage,
            villageName: currentVillage,
            phone: phoneToUse,
            _id: shippingDetails._id || `addr_${Date.now()}`,
            updatedAt: new Date().toISOString()
        };
        setShippingDetails(updatedShipping);

        // Update savedAddresses list
        const updatedSaved = [...savedAddresses];
        const matchIdx = updatedSaved.findIndex(a => 
            (a._id && updatedShipping._id && a._id === updatedShipping._id) || 
            (a.street === updatedShipping.street && a.zip === updatedShipping.zip)
        );

        if (matchIdx >= 0) {
            updatedSaved[matchIdx] = updatedShipping;
        } else {
            updatedSaved.unshift(updatedShipping);
        }

        setSavedAddresses(updatedSaved);
        try {
            localStorage.setItem('savedAddresses', JSON.stringify(updatedSaved));
            localStorage.setItem('savedShippingDetails', JSON.stringify(updatedShipping));
        } catch (e) {
            console.error("Local storage address save error:", e);
        }

        if (localStorage.getItem('user')) {
            api.post('/users/profile/addresses', updatedShipping).catch(() => {});
        }

        setIsAddingNewAddress(false);
        setActiveStep(2);
        window.scrollTo({ top: 150, behavior: 'smooth' });
    };

    const handleProceedToStep3 = () => {
        if (!file && !selectedPastRx) {
            const msg = isHindi 
                ? "कृपया पर्चे की फोटो अपलोड करें या पुरानी पर्ची चुनें" 
                : (t('pharmacy.selectFile') || "Please upload a prescription image or select a past prescription");
            toast.error(msg);
            setError(msg);
            return;
        }
        setError(null);
        setActiveStep(3);
        window.scrollTo({ top: 150, behavior: 'smooth' });
    };

    const handleProceedToStep4 = () => {
        if (isRghsTid && !/^\d{15}$/.test(rghsTidId.trim())) {
            const msg = isHindi ? 'कृपया सही 15 अंकों की RGHS TID संख्या दर्ज करें।' : 'Please enter a valid 15-digit numeric RGHS TID ID.';
            setError(msg);
            toast.error(msg);
            return;
        }
        setError(null);
        setActiveStep(4);
        window.scrollTo({ top: 150, behavior: 'smooth' });
    };

    const fetchSavedAddresses = async () => {
        try {
            const res = await api.get('/users/profile');
            if (res.data.savedAddresses && res.data.savedAddresses.length > 0) {
                const sorted = [...res.data.savedAddresses].sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
                setSavedAddresses(sorted);
                localStorage.setItem('savedAddresses', JSON.stringify(sorted));
                // Auto-select latest if not currently editing
                setShippingDetails(sorted[0]);
                setIsAddingNewAddress(false);
                validatePincode(sorted[0].zip);
            } else {
                const localSaved = JSON.parse(localStorage.getItem('savedAddresses') || '[]');
                if (localSaved && localSaved.length > 0) {
                    setSavedAddresses(localSaved);
                    setShippingDetails(localSaved[0]);
                    setIsAddingNewAddress(false);
                    validatePincode(localSaved[0].zip);
                } else {
                    setIsAddingNewAddress(true);
                }
            }
        } catch (err) {
            console.error('Failed to fetch addresses', err);
            try {
                const localSaved = JSON.parse(localStorage.getItem('savedAddresses') || '[]');
                if (localSaved && localSaved.length > 0) {
                    setSavedAddresses(localSaved);
                    setShippingDetails(localSaved[0]);
                    setIsAddingNewAddress(false);
                    validatePincode(localSaved[0].zip);
                } else {
                    setIsAddingNewAddress(true);
                }
            } catch (e) {
                setIsAddingNewAddress(true);
            }
        }
    };

    const handleReorder = async (prescription) => {
        setShowRecentModal(false);
        try {
            // 1. Get PIDs from verified items
            const pids = prescription.verifiedItems
                ?.map(i => i.margPID)
                .filter(pid => pid !== undefined);

            if (!pids || pids.length === 0) {
                // If no MARG mapping exists yet (old data), just proceed to checkout for verification
                openCheckoutModal(prescription, true);
                return;
            }

            // 2. Check stock in bulk
            toast.loading(t('pharmacy.checkingStock'), { id: 'stock-check' });
            const res = await api.post('/marg/check-stock-bulk', { pids });
            const availability = res.data.availability || {};

            // 3. Determine if everything is in stock
            const allInStock = pids.every(pid => availability[pid] === true);

            if (allInStock) {
                toast.success(t('pharmacy.allInStock'), { id: 'stock-check' });
                setShowRecentModal(false);
                openCheckoutModal(prescription, true);
            } else {
                // 4. If any item is out of stock, re-submit as prescription request
                toast(t('pharmacy.outOfStockResubmit'), { id: 'stock-check', icon: '⏳' });

                await api.post(`/prescriptions/${prescription._id}/re-submit`);

                setShowRecentModal(false);
                showAlert({
                    title: t('pharmacy.stockUpdateTitle'),
                    message: t('pharmacy.stockUpdateMsg'),
                    confirmText: t('pharmacy.gotIt'),
                    showCancel: false
                });

                // Refresh data to show the new pending prescription
                fetchHistory();
                fetchOrders();
            }
        } catch (err) {
            console.error('Reorder failed', err);
            toast.error('Could not verify stock. Please try again.', { id: 'stock-check' });
        }
    };

    const openCheckoutModal = (prescription, isReorder = false) => {
        const availableItems = prescription.verifiedItems?.filter(
            i => i.fulfillmentStatus === 'Shortlisted' || i.isAvailable !== false || Number(i.price) > 0
        ) || [];
        if (availableItems.length === 0) {
            toast.error(t('pharmacy.noVerifiedItems'));
            return;
        }
        setIsReorderFlow(isReorder);
        setSelectedPrescription(prescription);
        setCheckoutSuccess(false);
        setCheckoutError(null);

        // Pre-fill shipping address from prescription's pendingShippingAddress if present
        if (prescription.pendingShippingAddress && prescription.pendingShippingAddress.street) {
            setShippingDetails(prescription.pendingShippingAddress);
            setIsAddingNewAddress(false);
            if (prescription.pendingShippingAddress.zip) {
                validatePincode(prescription.pendingShippingAddress.zip);
            }
        } else {
            fetchSavedAddresses();
        }

        setCheckoutModalOpen(true);
    };

    const handleApproveProvision = async () => {
        if (!selectedPrescription) return;
        if (activeCheckoutDeliveryMode === 'Home Delivery') {
            const cleanPin = userPincode.replace(/\D/g, '');
            if (cleanPin.length !== 6) {
                setCheckoutError(isHindi ? 'होम डिलीवरी के लिए कृपया 6 अंकों का सही पिनकोड दर्ज करें।' : 'Please enter a valid 6-digit pincode for Home Delivery.');
                return;
            }
            if (delhiveryQuote.serviceable === false || delhiveryQuote.error) {
                setCheckoutError(delhiveryQuote.error || (isHindi ? 'चयनित पिनकोड पर Delhivery सेवा उपलब्ध नहीं है।' : 'Selected pincode is not serviceable by Delhivery.'));
                return;
            }
        }

        setCheckoutLoading(true);
        setCheckoutError(null);
        try {
            await api.post(`/prescriptions/${selectedPrescription._id}/approve-provision`);
            toast.success('Provision bill approved!');
            setSelectedPrescription(prev => (prev ? { ...prev, userApproved: true } : prev));
            fetchHistory();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to approve provision bill');
        } finally {
            setCheckoutLoading(false);
        }
    };

    const calculateInStockSubtotal = (items) => {
        return (items || [])
            .filter(i => i.fulfillmentStatus !== 'Shortlisted' && (i.isAvailable !== false || Number(i.price) > 0))
            .reduce((acc, item) => acc + (Number(item.price) || 0), 0);
    };

    const calculateShortlistedTotal = (items) => {
        return (items || [])
            .filter(i => i.fulfillmentStatus === 'Shortlisted' && Number(i.price) > 0)
            .reduce((acc, item) => acc + (Number(item.price) || 0), 0);
    };

    const calculateShortlistedAdvance = (items) => {
        return Number((calculateShortlistedTotal(items) * 0.5).toFixed(2));
    };

    const calculateSubtotal = (items) => {
        if (selectedPrescription?.rghsTid?.isRghsTid) return 0;
        return Number((calculateInStockSubtotal(items) + calculateShortlistedAdvance(items)).toFixed(2));
    };

    const calculateRawMedicineSubtotal = (items) => {
        return Number((calculateInStockSubtotal(items) + calculateShortlistedTotal(items)).toFixed(2));
    };

    const calculatePlatformFee = (subtotal, items = selectedPrescription?.verifiedItems) => {
        if (!pharmacyConfig) return 0;
        if (selectedPrescription?.rghsTid?.isRghsTid) {
            const feeVal = Number(pharmacyConfig.rghsPlatformFeeValue) || 0;
            if (pharmacyConfig.rghsPlatformFeeType === 'percent') {
                const rawSub = calculateRawMedicineSubtotal(items);
                return rawSub > 0 ? Number((rawSub * (feeVal / 100)).toFixed(2)) : 0;
            }
            return Number(feeVal.toFixed(2));
        }
        const rawSub = calculateRawMedicineSubtotal(items);
        const dFee = calculateDeliveryCharge(subtotal, items);
        const totalBase = rawSub + dFee;
        if (totalBase <= 0) return 0;
        return Number((totalBase * ((pharmacyConfig.platformFeePercent || 0) / 100)).toFixed(2));
    };

    const activeCheckoutDeliveryMode = selectedPrescription?.deliveryMode || deliveryMode;

    const calculateDeliveryCharge = (subtotal, items = selectedPrescription?.verifiedItems) => {
        const isRghs = Boolean(selectedPrescription?.rghsTid?.isRghsTid);
        const rawSub = calculateRawMedicineSubtotal(items);
        if (!isRghs && subtotal <= 0) return 0;
        if (isRghs && rawSub <= 0 && (!items || items.length === 0)) return 0;
        if (activeCheckoutDeliveryMode === 'Home Delivery') {
            return delhiveryQuote.estimatedCharge !== null ? Number(delhiveryQuote.estimatedCharge) : 0;
        }
        if (!pharmacyConfig) return 0;

        const pvList = Array.isArray(pharmacyConfig.pincodeVillages) ? pharmacyConfig.pincodeVillages : [];
        const targetPin = String(shippingDetails?.zip || '').trim();
        const targetVillage = String(shippingDetails?.villageName || shippingDetails?.city || '').trim().toLowerCase();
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
        }
        if (subtotal < (pharmacyConfig.percentDeliveryThreshold || 0)) {
            return subtotal * ((pharmacyConfig.percentDeliveryBelowThreshold || 0) / 100);
        }
        return subtotal * ((pharmacyConfig.percentDeliveryAboveThreshold || 0) / 100);
    };

    const isPartnerCodAvailable = (() => {
        if (activeCheckoutDeliveryMode === 'Home Delivery') return false;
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

    const calculateTotal = (items) => {
        const isRghs = Boolean(selectedPrescription?.rghsTid?.isRghsTid);
        const subtotal = calculateSubtotal(items);
        const hasShortlisted = calculateShortlistedTotal(items) > 0;
        const delivery = (!isRghs && hasShortlisted) ? 0 : calculateDeliveryCharge(subtotal, items);
        return Number((subtotal + calculatePlatformFee(subtotal, items) + delivery).toFixed(2));
    };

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

    const handleCheckoutSubmit = async (e) => {
        e.preventDefault();

        // Validate Pincode serviceability
        const userPincode = shippingDetails.zip.trim();
        if (pharmacyConfig?.acceptedPincodes && pharmacyConfig.acceptedPincodes.trim() !== '') {
            const allowedPincodes = pharmacyConfig.acceptedPincodes.split(',').map(pin => pin.trim());
            if (!allowedPincodes.includes(userPincode)) {
                const errMsg = `${t('pharmacy.unserviceablePin') || "Sorry, we do not deliver to this pin code. Serviceable pin codes are"}: ${allowedPincodes.join(', ')}`;
                setPincodeError(errMsg);
                return;
            }
        }

        if (activeCheckoutDeliveryMode === 'Home Delivery') {
            const cleanPin = userPincode.replace(/\D/g, '');
            if (cleanPin.length !== 6) {
                setCheckoutError(isHindi ? 'होम डिलीवरी के लिए कृपया 6 अंकों का सही पिनकोड दर्ज करें।' : 'Please enter a valid 6-digit pincode for Home Delivery.');
                return;
            }
            if (delhiveryQuote.serviceable === false || delhiveryQuote.error) {
                setCheckoutError(delhiveryQuote.error || (isHindi ? 'चयनित पिनकोड पर Delhivery सेवा उपलब्ध नहीं है।' : 'Selected pincode is not serviceable by Delhivery.'));
                return;
            }
        }

        setCheckoutLoading(true);
        setCheckoutError(null);
        try {
            const total = calculateTotal(selectedPrescription.verifiedItems);
            const activePaymentMethod = isPartnerCodAvailable ? paymentMethod : 'Online';

            if (activePaymentMethod === 'Online') {
                const { data: rzpOrder } = await api.post('/payment/create-order', {
                    amount: total,
                    prescriptionId: selectedPrescription._id,
                    type: 'prescription',
                    userId: user?._id || selectedPrescription.user?._id || selectedPrescription.user,
                    email: user?.email || 'guest@dharmarth.org',
                    contact: shippingDetails.phone || user?.mobile,
                    shippingAddress: shippingDetails,
                    deliveryMode: activeCheckoutDeliveryMode
                });

                const isLoaded = await loadRazorpay();
                if (!isLoaded) {
                    setCheckoutError('Razorpay SDK failed to load. Please check your internet connection.');
                    setCheckoutLoading(false);
                    return;
                }

                const options = {
                    key: import.meta.env.VITE_RAZORPAY_KEY_ID,
                    amount: rzpOrder.amount,
                    currency: rzpOrder.currency,
                    name: 'The Dharmarth Medical Foundation',
                    description: `Medicine Order for ${user?.name || 'Patient'}`,
                    order_id: rzpOrder.order_id,
                    handler: async (response) => {
                        try {
                            if (activeCheckoutDeliveryMode === 'Home Delivery') {
            const cleanPin = userPincode.replace(/\D/g, '');
            if (cleanPin.length !== 6) {
                setCheckoutError(isHindi ? 'होम डिलीवरी के लिए कृपया 6 अंकों का सही पिनकोड दर्ज करें।' : 'Please enter a valid 6-digit pincode for Home Delivery.');
                return;
            }
            if (delhiveryQuote.serviceable === false || delhiveryQuote.error) {
                setCheckoutError(delhiveryQuote.error || (isHindi ? 'चयनित पिनकोड पर Delhivery सेवा उपलब्ध नहीं है।' : 'Selected pincode is not serviceable by Delhivery.'));
                return;
            }
        }

        setCheckoutLoading(true);
                            const { data: verifyData } = await api.post('/payment/verify-payment', {
                                razorpay_order_id: response.razorpay_order_id,
                                razorpay_payment_id: response.razorpay_payment_id,
                                razorpay_signature: response.razorpay_signature
                            });

                            if (verifyData.success) {
                                toast.success('Payment Successful!');
                                setCheckoutSuccess(true);
                                fetchOrders();
                                setTimeout(() => {
                                    setCheckoutModalOpen(false);
                                    fetchHistory();
                                }, 2000);
                            } else {
                                setCheckoutError('Payment verification failed.');
                            }
                        } catch (err) {
                            setCheckoutError(err.response?.data?.message || 'Error verifying payment.');
                        } finally {
                            setCheckoutLoading(false);
                        }
                    },
                    prefill: {
                        name: user?.name || '',
                        email: user?.email || '',
                        contact: shippingDetails.phone || user?.mobile || ''
                    },
                    theme: { color: '#00bfa5' },
                    modal: {
                        ondismiss: () => {
                            setCheckoutLoading(false);
                        }
                    }
                };

                const rzp = new window.Razorpay(options);
                rzp.open();
                return;
            }

            await api.post(`/prescriptions/${selectedPrescription._id}/approve`, {
                shippingAddress: shippingDetails,
                paymentMethod: activePaymentMethod,
                deliveryMode: activeCheckoutDeliveryMode
            });
            setCheckoutSuccess(true);
            fetchOrders(); // Refresh orders list
            setTimeout(() => {
                setCheckoutModalOpen(false);
                fetchHistory(); // Refresh prescriptions
            }, 2500);
        } catch (err) {
            setCheckoutError(err.response?.data?.message || t('pharmacy.checkoutFailed'));
        } finally {
            if ((isPartnerCodAvailable ? paymentMethod : 'Online') !== 'Online') {
                setCheckoutLoading(false);
            }
        }
    };

    const pharmacySchema = {
        "@context": "https://schema.org",
        "@type": "Pharmacy",
        "name": "The Dharmarth Medical Foundation Free Medicine Ordering & Express Delivery",
        "description": "Order medicines online for delivery in Rajasthan and across India. Benefit from our NGO's free medicine service and emergency medical support.",
        "url": "https://thedharmarth.com/order-medicine",
        "image": "https://res.cloudinary.com/dbe1ykvg8/image/upload/v1783602963/the_dharmarth_foundation/logo.jpg",
        "telephone": contactPhone,
        "address": {
            "@type": "PostalAddress",
            "streetAddress": "Jadaw Marg, Duliya Bass",
            "addressLocality": "Sujangarh",
            "addressRegion": "Rajasthan",
            "postalCode": "331507",
            "addressCountry": "IN"
        }
    };

    return (
        <div className="order-medicine-container">
            <SEO
                title="Free Medicine Service & Online Ordering | Rajasthan & India"
                description="Upload your doctor's prescription and order medicines online via The Dharmarth Medical Foundation's free medicine service. Fast medicine delivery across Sujangarh, Rajasthan, and India."
                keywords="Free Medicine Service, Medicine Delivery India, Medicine Ordering Rajasthan, Emergency Medical Support, Healthcare NGO, Online Pharmacy, Sujangarh NGO"
                jsonLd={pharmacySchema}
            />
            <Navbar />

            <main className="order-medicine-main">
                {/* Hero Header 
                <div className="hero-head">
                    <h1>{t('pharmacy.orderMedicine')}</h1>
                </div>*/}

                {/* Info Steps */}
                {/* <section className="steps-sec">
                    <div className="container">
                        <div className="steps-grid">
                            <div className="step-card">
                                <div className="step-icon"><Camera size={24} /></div>
                                <h4>{t('pharmacy.steps.uploadTitle')}</h4>
                                <p>{t('pharmacy.steps.uploadDesc')}</p>
                            </div>
                            <div className="step-arrow"><ArrowRight /></div>
                            <div className="step-card">
                                <div className="step-icon"><ShieldCheck size={24} /></div>
                                <h4>{t('pharmacy.steps.verifyTitle')}</h4>
                                <p>{t('pharmacy.steps.verifyDesc')}</p>
                            </div>
                            <div className="step-arrow"><ArrowRight /></div>
                            <div className="step-card">
                                <div className="step-icon"><Truck size={24} /></div>
                                <h4>{t('pharmacy.steps.deliveryTitle')}</h4>
                                <p>{t('pharmacy.steps.deliveryDesc')}</p>
                            </div>
                        </div>
                    </div>
                </section> */}

                <section className="main-features container" style={{ padding: 0 }}>
                    <div className="grid-layout single-column" style={{ display: 'flex', justifyContent: 'center' }}>
                        {/* Upload Form */}
                        <div className="form-column" style={{ width: '100%', maxWidth: '720px' }}>
                            {/* Top Tab Bar matching Mobile App: New Order | My Orders */}
                            <div style={{ display: 'flex', gap: '10px', marginBottom: '12px', padding: '0 4px' }}>
                                <button
                                    type="button"
                                    style={{
                                        flex: 1,
                                        padding: '11px 16px',
                                        borderRadius: '12px',
                                        border: 'none',
                                        background: '#00bfa5',
                                        color: '#ffffff',
                                        fontWeight: '700',
                                        fontSize: '14px',
                                        cursor: 'pointer',
                                        boxShadow: '0 2px 8px rgba(0, 191, 165, 0.25)'
                                    }}
                                >
                                    {isHindi ? 'नया ऑर्डर' : 'New Order'}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => navigate('/order-history')}
                                    style={{
                                        flex: 1,
                                        padding: '11px 16px',
                                        borderRadius: '12px',
                                        border: '1px solid #e2e8f0',
                                        background: '#f1f5f9',
                                        color: '#334155',
                                        fontWeight: '700',
                                        fontSize: '14px',
                                        cursor: 'pointer'
                                    }}
                                >
                                    {isHindi
                                        ? `मेरे ऑर्डर (${myOrders.length + myPrescriptions.length})`
                                        : `My Orders (${myOrders.length + myPrescriptions.length})`}
                                </button>
                            </div>
                            <div className="upload-box glass-card" style={{ borderRadius: 0 }}>
                               


                                <form id="medicine-order-form" onSubmit={(e) => {
                                    e.preventDefault();
                                    if (activeStep === 1) {
                                        handleProceedToStep2();
                                    } else if (activeStep === 2) {
                                        handleProceedToStep3();
                                    } else if (activeStep === 3) {
                                        handleProceedToStep4();
                                    } else {
                                        handleSubmit(e);
                                    }
                                }}>
                                    <div className="form-scroll-fields" style={{ paddingBottom: activeStep >= 2 ? '75px' : '0' }}>
                                        {/* ================= STEP 1: DELIVERY ADDRESS ================= */}
                                        {activeStep === 1 && (
                                            <div className="address-section-premium" style={{ marginBottom: '15px' }}>
                                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '15px' }}>
                                                    <h4 style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '15px', fontWeight: '700', color: '#1e293b', margin: 0 }}>
                                                        <MapPin size={18} color="#e53e3e" />
                                                        1. {isHindi ? 'डिलीवरी का पता' : (t('pharmacy.deliveryAddress') || 'Delivery Address')}
                                                    </h4>
                                                </div>

                                                {/* Saved Address Pills (Add 1, Add 2 / पता 1, पता 2) */}
                                                {savedAddresses.length > 0 && (
                                                    <div style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '4px', marginBottom: '14px' }}>
                                                        {savedAddresses.map((addr, idx) => {
                                                            const isSelected = shippingDetails.street === addr.street && shippingDetails.zip === addr.zip;
                                                            return (
                                                                <button
                                                                    key={idx}
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setShippingDetails(prev => ({ ...prev, ...addr }));
                                                                        validatePincode(addr.zip);
                                                                    }}
                                                                    style={{
                                                                        display: 'inline-flex',
                                                                        alignItems: 'center',
                                                                        gap: '5px',
                                                                        padding: '6px 12px',
                                                                        borderRadius: '20px',
                                                                        border: isSelected ? '1.5px solid #0284c7' : '1px solid #bae6fd',
                                                                        background: isSelected ? '#bae6fd' : '#e0f2fe',
                                                                        color: '#0369a1',
                                                                        fontWeight: '700',
                                                                        fontSize: '12px',
                                                                        cursor: 'pointer',
                                                                        whiteSpace: 'nowrap'
                                                                    }}
                                                                >
                                                                    <MapPin size={13} color="#0284c7" />
                                                                    <span>{isHindi ? `पता ${idx + 1}` : `Add ${idx + 1}`}</span>
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                )}

                                                <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '12px' }}>
                                                    {/* Street / House Address + Detect */}
                                                    <div style={{ position: 'relative' }}>
                                                        <label style={{ fontSize: '13px', fontWeight: '700', color: '#334155', display: 'block', marginBottom: '6px' }}>
                                                            {isHindi ? 'पूरा पता (गली / मोहल्ला / मकान नं.)' : 'Street / House Address'} <span style={{ color: '#ef4444' }}>*</span>
                                                        </label>
                                                        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                                            <input
                                                                type="text"
                                                                value={shippingDetails.street}
                                                                onChange={(e) => handleStreetChange(e.target.value, 'main')}
                                                                placeholder={isDetecting
                                                                    ? (isHindi ? 'लोकेशन खोजी जा रही है...' : 'Detecting location...')
                                                                    : (isHindi ? 'जैसे: नया बाजार, सुजानगढ़ रोड' : 'House/Plot No, Street, Landmark...')}
                                                                required
                                                                style={{ flex: 1, padding: '10px 12px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '14px', color: '#0f172a', background: '#fff' }}
                                                            />
                                                            <button
                                                                type="button"
                                                                onClick={handleDetectLocation}
                                                                disabled={isDetecting}
                                                                style={{
                                                                    padding: '10px 14px',
                                                                    borderRadius: '10px',
                                                                    background: '#2563eb',
                                                                    color: '#fff',
                                                                    border: 'none',
                                                                    fontSize: '12px',
                                                                    fontWeight: '700',
                                                                    cursor: 'pointer',
                                                                    display: 'inline-flex',
                                                                    alignItems: 'center',
                                                                    gap: '5px',
                                                                    whiteSpace: 'nowrap'
                                                                }}
                                                            >
                                                                <MapPin size={14} />
                                                                {isDetecting ? '...' : (isHindi ? 'पता लगाएं' : (t('pharmacy.detect') || 'Detect'))}
                                                            </button>
                                                        </div>
                                                        {activeInputContext === 'main' && suggestions.length > 0 && (
                                                            <ul style={{
                                                                position: 'absolute',
                                                                top: '100%',
                                                                left: 0,
                                                                right: 0,
                                                                zIndex: 99,
                                                                background: '#ffffff',
                                                                border: '1px solid #cbd5e1',
                                                                borderRadius: '10px',
                                                                boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)',
                                                                marginTop: '4px',
                                                                listStyle: 'none',
                                                                padding: '4px 0',
                                                                maxHeight: '200px',
                                                                overflowY: 'auto',
                                                                textAlign: 'left'
                                                            }}>
                                                                {suggestions.map((sug) => (
                                                                    <li
                                                                        key={sug.place_id}
                                                                        onClick={() => handleSelectSuggestion(sug.place_id)}
                                                                        style={{
                                                                            padding: '10px 12px',
                                                                            fontSize: '13px',
                                                                            color: '#334155',
                                                                            cursor: 'pointer',
                                                                            borderBottom: '1px solid #f1f5f9'
                                                                        }}
                                                                    >
                                                                        <div style={{ fontWeight: '600', color: '#1e293b' }}>{sug.structured_formatting?.main_text || sug.description}</div>
                                                                        <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>{sug.structured_formatting?.secondary_text}</div>
                                                                    </li>
                                                                ))}
                                                            </ul>
                                                        )}
                                                    </div>

                                                    {/* PIN Code (6-digit numeric) */}
                                                    <div>
                                                        <label style={{ fontSize: '13px', fontWeight: '700', color: '#334155', display: 'block', marginBottom: '6px' }}>
                                                            {isHindi ? 'पिन कोड (PIN Code)' : 'PIN Code'} <span style={{ color: '#ef4444' }}>*</span>
                                                        </label>
                                                        <input
                                                            type="tel"
                                                            inputMode="numeric"
                                                            maxLength={6}
                                                            value={shippingDetails.zip}
                                                            onChange={(e) => handleManualZipChange(e.target.value)}
                                                            placeholder={isHindi ? 'उदा. 331502' : 'e.g. 331502'}
                                                            required
                                                            style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '14px', fontWeight: '600', color: '#0f172a', background: '#fff' }}
                                                        />
                                                    </div>

                                                    {pincodeError && (
                                                        <div style={{ color: '#b91c1c', fontSize: '12px', fontWeight: '600', textAlign: 'left', background: '#fef2f2', padding: '10px 12px', borderRadius: '10px', border: '1px solid #fecaca' }}>
                                                            {pincodeError}
                                                        </div>
                                                    )}

                                                    {/* Village / City Chips (Level 2: Only for valid 6-digit PIN) */}
                                                    {/^\d{6}$/.test((shippingDetails.zip || '').trim()) && !pincodeError && getVillagesForPincode(shippingDetails.zip).length > 0 && (
                                                        <div style={{ background: '#f0fdf4', padding: '12px', borderRadius: '12px', border: '1px solid #bbf7d0' }}>
                                                            <label style={{ fontSize: '13px', fontWeight: '700', color: '#166534', display: 'block', marginBottom: '8px' }}>
                                                                {isHindi ? `गाँव / शहर चुनें (पिन ${shippingDetails.zip} के लिए)` : `Select Village / City (For PIN ${shippingDetails.zip})`} <span style={{ color: '#ef4444' }}>*</span>
                                                            </label>
                                                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                                                                {getVillagesForPincode(shippingDetails.zip).map((village) => {
                                                                    const active = shippingDetails.villageName === village || shippingDetails.city === village;
                                                                    return (
                                                                        <button
                                                                            key={village}
                                                                            type="button"
                                                                            onClick={() => setShippingDetails(prev => ({ ...prev, city: village, villageName: village }))}
                                                                            style={{
                                                                                padding: '8px 14px',
                                                                                borderRadius: '20px',
                                                                                border: active ? '1px solid #2563eb' : '1px solid #cbd5e1',
                                                                                background: active ? '#2563eb' : '#ffffff',
                                                                                color: active ? '#ffffff' : '#334155',
                                                                                fontSize: '13px',
                                                                                fontWeight: '700',
                                                                                cursor: 'pointer'
                                                                            }}
                                                                        >
                                                                            {village}
                                                                        </button>
                                                                    );
                                                                })}
                                                            </div>
                                                        </div>
                                                    )}

                                                    {/* Delivery Mobile Number */}
                                                    <div>
                                                        <label style={{ fontSize: '13px', fontWeight: '700', color: '#334155', display: 'block', marginBottom: '6px' }}>
                                                            {isHindi ? 'डिलीवरी मोबाइल नंबर' : 'Delivery Mobile Number'} <span style={{ color: '#ef4444' }}>*</span>
                                                        </label>
                                                        <input
                                                            type="tel"
                                                            inputMode="numeric"
                                                            maxLength={10}
                                                            value={shippingDetails.phone}
                                                            onChange={(e) => setShippingDetails(prev => ({ ...prev, phone: e.target.value.replace(/\D/g, '').slice(0, 10) }))}
                                                            placeholder={isHindi ? '10 अंकों का मोबाइल नंबर' : '10-digit mobile'}
                                                            required
                                                            style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '14px', color: '#0f172a', background: '#fff' }}
                                                        />
                                                    </div>
                                                </div>

                                                {/* Proceed to Step 2 Button */}
                                                <button
                                                    type="button"
                                                    onClick={handleProceedToStep2}
                                                    className="btn-submit-premium"
                                                    style={{
                                                        width: '100%',
                                                        padding: '12px 16px',
                                                        borderRadius: '10px',
                                                        fontSize: '14px',
                                                        fontWeight: '700',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                        gap: '8px',
                                                        marginTop: '12px',
                                                        cursor: 'pointer'
                                                    }}
                                                >
                                                    <span>{isHindi ? 'आगे बढ़ें (पर्ची अपलोड करें)' : 'Proceed to Step 2'}</span>
                                                    <ArrowRight size={18} />
                                                </button>
                                                <div style={{ display: 'flex', justifyContent: 'center', marginTop: '10px' }}>
                                                    <span style={{ fontSize: '11px', fontWeight: '700', color: '#2563eb', background: '#eff6ff', padding: '3px 10px', borderRadius: '10px' }}>
                                                        {isHindi ? 'चरण 1 का 4' : 'Step 1 of 4'}
                                                    </span>
                                                </div>
                                            </div>
                                        )}

                                        {/* ================= STEP 2: UPLOAD PRESCRIPTION & DETAILS ================= */}
                                        {activeStep === 2 && (
                                            <div className="prescription-step-content">
                                                {/* Compact Address Summary bar */}
                                                <div style={{
                                                    marginBottom: '10px',
                                                    padding: '9px 12px',
                                                    borderRadius: '10px',
                                                    background: '#f0fdf4',
                                                    border: '1px solid #bbf7d0',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'space-between',
                                                    gap: '10px'
                                                }}>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#166534', minWidth: 0 }}>
                                                        <MapPin size={18} color="#16a34a" style={{ flexShrink: 0 }} />
                                                        <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                            <strong style={{ color: '#15803d' }}>{isHindi ? 'डिलीवरी पता: ' : 'Delivery Address: '}</strong>
                                                            <span>{shippingDetails.villageName || shippingDetails.city || (isHindi ? 'पता' : 'Address')}, {shippingDetails.zip}</span>
                                                            <span style={{ color: '#475569', fontSize: '11px', marginLeft: '6px' }}>({shippingDetails.phone})</span>
                                                        </div>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => setActiveStep(1)}
                                                        style={{
                                                            background: '#ffffff',
                                                            border: '1px solid #86efac',
                                                            padding: '4px 10px',
                                                            borderRadius: '6px',
                                                            fontSize: '11px',
                                                            fontWeight: '700',
                                                            color: '#15803d',
                                                            cursor: 'pointer',
                                                            flexShrink: 0
                                                        }}
                                                    >
                                                        {t('pharmacy.change', { defaultValue: isHindi ? 'बदलें' : 'Change' })}
                                                    </button>
                                                </div>

                                                {/* Step 2 Heading */}
                                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                                                    <h4 style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '15px', fontWeight: '700', color: '#1e293b', margin: 0 }}>
                                                        <FileText size={18} color="#3b82f6" />
                                                        2. {isHindi ? 'पर्चा अपलोड करें या फोन पर ऑर्डर करें' : (t('pharmacy.uploadPrescriptionStep') || 'Upload Prescription or Order by Phone')}
                                                    </h4>
                                                </div>

                                                {/* Two Equal Size Ordering Cards (Phone Call vs Prescription Upload) */}
                                                {(() => {
                                                    const h = new Date().getHours();
                                                    const startH = Number(pharmacyConfig?.phoneOrderStartHour ?? 9);
                                                    const endH = Number(pharmacyConfig?.phoneOrderEndHour ?? 19);
                                                    const isServiceHours = startH <= endH ? (h >= startH && h < endH) : (h >= startH || h < endH);
                                                    const fmtHour = (hr) => (hr === 0 ? '12 AM' : hr < 12 ? `${hr} AM` : hr === 12 ? '12 PM' : `${hr - 12} PM`);

                                                    return (
                                                        <div style={{
                                                            display: 'flex',
                                                            flexDirection: 'column',
                                                            gap: '12px',
                                                            marginBottom: '16px'
                                                        }}>
                                                            {isServiceHours ? (
                                                                <>
                                                                    {/* Card 1: Order by Phone */}
                                                                    <div style={{
                                                                        borderRadius: '16px',
                                                                        background: 'linear-gradient(135deg, #f0fdf4 0%, #ecfdf5 100%)',
                                                                        border: '1.5px solid #86efac',
                                                                        padding: '20px 16px',
                                                                        display: 'flex',
                                                                        flexDirection: 'column',
                                                                        alignItems: 'center',
                                                                        justifyContent: 'space-between',
                                                                        textAlign: 'center',
                                                                        boxShadow: '0 2px 8px rgba(0,0,0,0.03)',
                                                                        minHeight: '160px'
                                                                    }}>
                                                                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%' }}>
                                                                            <div style={{
                                                                                width: '46px',
                                                                                height: '46px',
                                                                                borderRadius: '50%',
                                                                                background: '#dcfce7',
                                                                                color: '#16a34a',
                                                                                display: 'flex',
                                                                                alignItems: 'center',
                                                                                justifyContent: 'center',
                                                                                marginBottom: '10px',
                                                                                boxShadow: '0 2px 6px rgba(0,0,0,0.06)'
                                                                            }}>
                                                                                <Phone size={22} />
                                                                            </div>
                                                                            <div style={{ fontWeight: '700', fontSize: '15px', color: '#0f172a', marginBottom: '4px' }}>
                                                                                {isHindi ? 'फोन पर दवाई ऑर्डर करें' : 'Order Medicine by Phone'}
                                                                            </div>
                                                                            <div style={{ fontSize: '12px', color: '#475569', lineHeight: '1.4', marginBottom: '12px' }}>
                                                                                {isHindi
                                                                                    ? `फार्मासिस्ट उपलब्ध हैं (${fmtHour(startH)} - ${fmtHour(endH)})`
                                                                                    : `Pharmacists available now (${fmtHour(startH)} - ${fmtHour(endH)})`}
                                                                            </div>
                                                                        </div>

                                                                        <div style={{ width: '100%', display: 'flex', justifyContent: 'center' }}>
                                                                            <a
                                                                                href={`tel:${(contactPhone || '8306305569').replace(/\s+/g, '')}`}
                                                                                style={{
                                                                                    display: 'inline-flex',
                                                                                    alignItems: 'center',
                                                                                    justifyContent: 'center',
                                                                                    gap: '8px',
                                                                                    background: '#16a34a',
                                                                                    color: 'white',
                                                                                    padding: '9px 18px',
                                                                                    borderRadius: '10px',
                                                                                    fontWeight: '700',
                                                                                    fontSize: '13px',
                                                                                    textDecoration: 'none',
                                                                                    width: '100%',
                                                                                    maxWidth: '240px',
                                                                                    boxShadow: '0 3px 10px rgba(22, 163, 74, 0.25)',
                                                                                    transition: 'all 0.2s ease'
                                                                                }}
                                                                            >
                                                                                <Phone size={14} /> {isHindi ? 'कॉल करें: ' : 'Call: '}{contactPhone || '8306305569'}
                                                                            </a>
                                                                        </div>
                                                                    </div>

                                                                    {/* Divider: ----- OR ----- */}
                                                                    <div style={{
                                                                        display: 'flex',
                                                                        alignItems: 'center',
                                                                        width: '100%',
                                                                        margin: '2px 0',
                                                                        userSelect: 'none'
                                                                    }}>
                                                                        <div style={{ flex: 1, height: '1.5px', background: 'linear-gradient(to right, transparent, #cbd5e1)' }} />
                                                                        <span style={{
                                                                            padding: '4px 16px',
                                                                            fontSize: '12px',
                                                                            fontWeight: '800',
                                                                            color: '#64748b',
                                                                            background: '#f8fafc',
                                                                            border: '1px solid #e2e8f0',
                                                                            borderRadius: '20px',
                                                                            textTransform: 'uppercase',
                                                                            letterSpacing: '0.8px',
                                                                            boxShadow: '0 1px 3px rgba(0,0,0,0.03)'
                                                                        }}>
                                                                            {isHindi ? 'या / OR' : 'OR'}
                                                                        </span>
                                                                        <div style={{ flex: 1, height: '1.5px', background: 'linear-gradient(to left, transparent, #cbd5e1)' }} />
                                                                    </div>
                                                                </>
                                                            ) : (
                                                                <div style={{
                                                                    borderRadius: '14px',
                                                                    background: '#f8fafc',
                                                                    border: '1.5px dashed #cbd5e1',
                                                                    padding: '14px 16px',
                                                                    display: 'flex',
                                                                    alignItems: 'center',
                                                                    gap: '12px',
                                                                    textAlign: 'left'
                                                                }}>
                                                                    <div style={{
                                                                        width: '38px',
                                                                        height: '38px',
                                                                        borderRadius: '50%',
                                                                        background: '#fef3c7',
                                                                        color: '#b45309',
                                                                        display: 'flex',
                                                                        alignItems: 'center',
                                                                        justifyContent: 'center',
                                                                        flexShrink: 0
                                                                    }}>
                                                                        <Clock size={18} />
                                                                    </div>
                                                                    <div>
                                                                        <div style={{ fontWeight: '700', fontSize: '13.5px', color: '#1e293b', marginBottom: '2px' }}>
                                                                            {isHindi ? 'कॉल विकल्प अभी उपलब्ध नहीं है' : 'Call option is not available now'}
                                                                        </div>
                                                                        <div style={{ fontSize: '12px', color: '#64748b', fontWeight: '600' }}>
                                                                            {isHindi
                                                                                ? `उपलब्ध समय: ${fmtHour(startH)} - ${fmtHour(endH)}`
                                                                                : `Available time: ${fmtHour(startH)} - ${fmtHour(endH)}`}
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                            )}

                                                            {/* Card 2: Upload Prescription */}
                                                            <div
                                                                className={`drop-area ${preview ? 'preview-active' : ''} ${isDragOver ? 'drag-over' : ''}`}
                                                                onClick={() => {
                                                                    if (!preview) {
                                                                        setShowUploadPickerModal(true);
                                                                    }
                                                                }}
                                                                onDragOver={handleDragOver}
                                                                onDragLeave={handleDragLeave}
                                                                onDrop={handleDrop}
                                                                style={{
                                                                    border: '2px dashed #93c5fd',
                                                                    borderRadius: '16px',
                                                                    minHeight: '170px',
                                                                    padding: '20px 16px',
                                                                    display: 'flex',
                                                                    flexDirection: 'column',
                                                                    alignItems: 'center',
                                                                    justifyContent: 'center',
                                                                    cursor: 'pointer',
                                                                    background: isDragOver ? '#eff6ff' : '#f8fafc',
                                                                    borderColor: isDragOver ? '#2563eb' : '#93c5fd',
                                                                    transform: isDragOver ? 'scale(1.01)' : 'none',
                                                                    transition: 'all 0.2s ease',
                                                                    boxShadow: '0 2px 8px rgba(0,0,0,0.03)'
                                                                }}
                                                            >
                                                                {previews.length > 0 ? (
                                                                    <div style={{ width: '100%' }}>
                                                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', justifyContent: 'center', marginBottom: '10px' }}>
                                                                            {previews.map((src, idx) => (
                                                                                <div key={idx} style={{ position: 'relative', width: '110px', height: '120px', borderRadius: '10px', overflow: 'hidden', border: '1px solid #cbd5e1', background: '#fff' }}>
                                                                                    <img src={src} alt={`Prescription ${idx + 1}`} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={(e) => {
                                                                                            e.stopPropagation();
                                                                                            setFiles(prev => prev.filter((_, i) => i !== idx));
                                                                                            setPreviews(prev => prev.filter((_, i) => i !== idx));
                                                                                            if (selectedPastRx) setSelectedPastRx(null);
                                                                                        }}
                                                                                        title={isHindi ? 'हटाएं' : 'Remove'}
                                                                                        aria-label="Remove prescription"
                                                                                        style={{
                                                                                            position: 'absolute',
                                                                                            top: '4px',
                                                                                            right: '4px',
                                                                                            width: '24px',
                                                                                            height: '24px',
                                                                                            borderRadius: '50%',
                                                                                            background: 'rgba(239, 68, 68, 0.92)',
                                                                                            color: '#ffffff',
                                                                                            border: '1.5px solid #ffffff',
                                                                                            display: 'flex',
                                                                                            alignItems: 'center',
                                                                                            justifyContent: 'center',
                                                                                            cursor: 'pointer',
                                                                                            zIndex: 10
                                                                                        }}
                                                                                    >
                                                                                        <X size={14} strokeWidth={2.5} />
                                                                                    </button>
                                                                                </div>
                                                                            ))}
                                                                        </div>
                                                                        {previews.length < 3 && !selectedPastRx && (
                                                                            <div
                                                                                className="change-btn"
                                                                                onClick={(e) => {
                                                                                    e.stopPropagation();
                                                                                    setShowUploadPickerModal(true);
                                                                                }}
                                                                                style={{ cursor: 'pointer', display: 'inline-block' }}
                                                                            >
                                                                                {isHindi ? `+ और फोटो जोड़ें (${previews.length}/3)` : `+ Add Photo (${previews.length}/3)`}
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                ) : (
                                                                    <div className="placeholder" style={{ padding: 0, width: '100%', textAlign: 'center' }}>
                                                                        <div className="icon-circle" style={{ margin: '0 auto 10px', width: '46px', height: '46px' }}>
                                                                            <Upload size={22} />
                                                                        </div>
                                                                        <p style={{ fontWeight: '700', fontSize: '15px', color: '#0f172a', marginBottom: '4px' }}>
                                                                            {t('pharmacy.dropPrescription', { defaultValue: isHindi ? 'पर्चा यहाँ अपलोड करें' : 'Drop your prescription here' })}
                                                                        </p>
                                                                        <p style={{ fontSize: '12px', color: '#64748b', margin: '0 0 12px' }}>
                                                                            {isHindi ? 'कैमरा से फोटो खींचें या गैलरी से चुनें' : 'Take a photo with camera or choose from gallery'}
                                                                        </p>

                                                                        {/* Both Options: Camera & Gallery */}
                                                                        <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap', width: '100%' }}>
                                                                            <button
                                                                                type="button"
                                                                                onClick={(e) => {
                                                                                    e.stopPropagation();
                                                                                    openCameraPicker();
                                                                                }}
                                                                                style={{
                                                                                    display: 'inline-flex',
                                                                                    alignItems: 'center',
                                                                                    gap: '7px',
                                                                                    padding: '8px 16px',
                                                                                    borderRadius: '10px',
                                                                                    background: '#eff6ff',
                                                                                    border: '1.5px solid #93c5fd',
                                                                                    color: '#1d4ed8',
                                                                                    fontWeight: '700',
                                                                                    fontSize: '12.5px',
                                                                                    cursor: 'pointer',
                                                                                    transition: 'all 0.15s ease',
                                                                                    boxShadow: '0 1px 3px rgba(37,99,235,0.08)'
                                                                                }}
                                                                            >
                                                                                <Camera size={16} color="#2563eb" />
                                                                                <span>{isHindi ? 'कैमरा (Camera)' : 'Camera'}</span>
                                                                            </button>

                                                                            <button
                                                                                type="button"
                                                                                onClick={(e) => {
                                                                                    e.stopPropagation();
                                                                                    openGalleryPicker();
                                                                                }}
                                                                                style={{
                                                                                    display: 'inline-flex',
                                                                                    alignItems: 'center',
                                                                                    gap: '7px',
                                                                                    padding: '8px 16px',
                                                                                    borderRadius: '10px',
                                                                                    background: '#f8fafc',
                                                                                    border: '1.5px solid #cbd5e1',
                                                                                    color: '#334155',
                                                                                    fontWeight: '700',
                                                                                    fontSize: '12.5px',
                                                                                    cursor: 'pointer',
                                                                                    transition: 'all 0.15s ease',
                                                                                    boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
                                                                                }}
                                                                            >
                                                                                <Upload size={16} color="#475569" />
                                                                                <span>{isHindi ? 'गैलरी (Gallery)' : 'Gallery'}</span>
                                                                            </button>
                                                                        </div>

                                                                        <span style={{ display: 'block', fontSize: '11px', color: '#94a3b8', marginTop: '10px' }}>
                                                                            {isHindi ? 'JPG, PNG फॉर्मेट (अधिकतम 3 फोटो, 4MB प्रत्येक)' : 'Supports JPG, PNG (Max 3 photos, 4MB each)'}
                                                                        </span>
                                                                    </div>
                                                                )}
                                                            </div>

                                                            {/* Hidden inputs placed outside the clickable drop area to prevent event bubbling */}
                                                            <input
                                                                type="file"
                                                                id="presc-upload-camera"
                                                                hidden
                                                                accept="image/*"
                                                                capture="environment"
                                                                onClick={(e) => e.stopPropagation()}
                                                                onChange={(e) => {
                                                                    handleFileChange(e);
                                                                    e.target.value = '';
                                                                }}
                                                            />
                                                            <input
                                                                type="file"
                                                                id="presc-upload-gallery"
                                                                hidden
                                                                multiple
                                                                accept="image/*"
                                                                onClick={(e) => e.stopPropagation()}
                                                                onChange={(e) => {
                                                                    handleFileChange(e);
                                                                    e.target.value = '';
                                                                }}
                                                            />
                                                            <input
                                                                type="file"
                                                                id="presc-upload"
                                                                hidden
                                                                multiple
                                                                accept="image/*"
                                                                onClick={(e) => e.stopPropagation()}
                                                                onChange={(e) => {
                                                                    handleFileChange(e);
                                                                    e.target.value = '';
                                                                }}
                                                            />
                                                        </div>
                                                    );
                                                })()}

                                        {/* Subtle Select from Past Prescriptions option */}
                                        <div style={{ marginTop: '14px', textAlign: 'center' }}>
                                            <button
                                                type="button"
                                                onClick={() => setShowPastRxModal(true)}
                                                style={{
                                                    background: 'transparent',
                                                    border: 'none',
                                                    color: selectedPastRx ? '#059669' : '#2563eb',
                                                    fontSize: '12px',
                                                    fontWeight: '600',
                                                    cursor: 'pointer',
                                                    textDecoration: 'underline',
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: '5px'
                                                }}
                                            >
                                                <FileText size={14} />
                                                {selectedPastRx 
                                                    ? (isHindi ? `पिछली पर्ची चुनी गई (#${selectedPastRx._id.slice(-4)}) (बदलें)` : `Selected Past Rx (#${selectedPastRx._id.slice(-4)}) (Change)`) 
                                                    : (isHindi ? 'या पहले की पर्ची चुनें (पुराने ऑर्डर से)' : 'Or choose from past prescriptions')
                                                }
                                            </button>
                                        </div>

                                        {error && <div className="alert alert-error" style={{ marginTop: '14px' }}>{error}</div>}

                                        {/* Fixed/Sticky Bottom Actions for Step 2 */}
                                        <div className="fixed-bottom-actions">
                                            <div className="fixed-bottom-actions-inner">
                                                <button
                                                    type="button"
                                                    onClick={() => setActiveStep(1)}
                                                    style={{
                                                        minHeight: '48px',
                                                        padding: '0 20px',
                                                        borderRadius: '12px',
                                                        border: '1.5px solid #cbd5e1',
                                                        background: '#f8fafc',
                                                        color: '#334155',
                                                        fontWeight: '700',
                                                        fontSize: '13px',
                                                        cursor: 'pointer',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                        gap: '6px',
                                                        whiteSpace: 'nowrap',
                                                        flexShrink: 0,
                                                        boxShadow: '0 2px 4px rgba(0,0,0,0.04)',
                                                        transition: 'all 0.2s'
                                                    }}
                                                >
                                                    ← {t('pharmacy.back', { defaultValue: isHindi ? 'पता बदलें' : 'Change Address' })}
                                                </button>

                                                <button 
                                                    type="button"
                                                    onClick={handleProceedToStep3}
                                                    className="btn-submit-premium" 
                                                    style={{ 
                                                        flex: 1, 
                                                        margin: 0,
                                                        minHeight: '48px',
                                                        padding: '0 24px',
                                                        fontSize: '15px',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                        gap: '8px'
                                                    }}
                                                >
                                                    <span>{isHindi ? 'आगे बढ़ें' : 'Continue'}</span>
                                                    <ArrowRight size={18} />
                                                </button>
                                            </div>
                                            <div style={{ display: 'flex', justifyContent: 'center', marginTop: '8px' }}>
                                                <span style={{ fontSize: '11px', fontWeight: '700', color: '#2563eb', background: '#eff6ff', padding: '3px 10px', borderRadius: '10px' }}>
                                                    {isHindi ? 'चरण 2 का 4' : 'Step 2 of 4'}
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* ================= STEP 3: MEDICINE SELECTION / SCOPE ================= */}
                                {activeStep === 3 && (
                                    <div className="medicine-selection-step-content">
                                        {/* Step 3 Heading */}
                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                                            <h4 style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '15px', fontWeight: '700', color: '#1e293b', margin: 0 }}>
                                                <span style={{ fontSize: '18px' }}>💊</span>
                                                3. {isHindi ? 'पर्ची की दवाई का चयन' : 'Medicine Selection'}
                                            </h4>
                                        </div>

                                        {/* Selected Prescription Confirmation Card */}
                                        <div style={{
                                            marginBottom: '16px',
                                            padding: '12px 14px',
                                            borderRadius: '12px',
                                            background: '#f8fafc',
                                            border: '1px solid #e2e8f0',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            gap: '12px'
                                        }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                                                {preview ? (
                                                    <img 
                                                        src={preview} 
                                                        alt="Prescription Preview" 
                                                        style={{ width: '42px', height: '42px', objectFit: 'cover', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                                                    />
                                                ) : (
                                                    <div style={{ width: '42px', height: '42px', borderRadius: '8px', background: '#ecfdf5', border: '1px solid #a7f3d0', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                                        <FileText size={20} color="#059669" />
                                                    </div>
                                                )}
                                                <div style={{ overflow: 'hidden' }}>
                                                    <div style={{ fontSize: '13px', fontWeight: '700', color: '#0f172a', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
                                                        {selectedPastRx 
                                                            ? (isHindi ? `पिछली पर्ची #${selectedPastRx._id.slice(-6)}` : `Past Prescription #${selectedPastRx._id.slice(-6)}`) 
                                                            : (file?.name || (isHindi ? 'अपलोड किया गया पर्चा' : 'Uploaded Prescription'))
                                                        }
                                                    </div>
                                                    <div style={{ fontSize: '11px', color: '#16a34a', fontWeight: '600', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                        <CheckCircle size={12} color="#16a34a" /> {isHindi ? 'पर्चा संलग्न है' : 'Prescription attached'}
                                                    </div>
                                                </div>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => setActiveStep(2)}
                                                style={{
                                                    padding: '5px 12px',
                                                    borderRadius: '8px',
                                                    border: '1px solid #cbd5e1',
                                                    background: '#ffffff',
                                                    color: '#2563eb',
                                                    fontSize: '11px',
                                                    fontWeight: '700',
                                                    cursor: 'pointer',
                                                    flexShrink: 0
                                                }}
                                            >
                                                {isHindi ? 'पर्चा बदलें' : 'Change'}
                                            </button>
                                        </div>

                                        {/* Medicine Selection Scope: Simple Ha / Na */}
                                        <div style={{ marginBottom: '18px' }}>
                                            <label style={{ fontSize: '14px', fontWeight: '700', color: '#1e293b', display: 'block', marginBottom: '10px' }}>
                                                {isHindi ? 'पर्ची की सारी दवाई चाहिए ?' : 'Do you need all medicines from the prescription?'}
                                            </label>
                                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                                                <button
                                                    type="button"
                                                    onClick={() => setNeedAllMedicines(true)}
                                                    style={{
                                                        padding: '14px 16px',
                                                        borderRadius: '12px',
                                                        border: `2px solid ${needAllMedicines ? '#2563eb' : '#e2e8f0'}`,
                                                        background: needAllMedicines ? '#eff6ff' : '#ffffff',
                                                        color: needAllMedicines ? '#1d4ed8' : '#1e293b',
                                                        fontWeight: '700',
                                                        fontSize: '15px',
                                                        cursor: 'pointer',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                        gap: '8px',
                                                        transition: 'all 0.2s ease'
                                                    }}
                                                >
                                                    {needAllMedicines && <CheckCircle size={16} color="#2563eb" />}
                                                    <span>{isHindi ? 'हाँ' : 'Yes'}</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setNeedAllMedicines(false)}
                                                    style={{
                                                        padding: '14px 16px',
                                                        borderRadius: '12px',
                                                        border: `2px solid ${!needAllMedicines ? '#2563eb' : '#e2e8f0'}`,
                                                        background: !needAllMedicines ? '#eff6ff' : '#ffffff',
                                                        color: !needAllMedicines ? '#1d4ed8' : '#1e293b',
                                                        fontWeight: '700',
                                                        fontSize: '15px',
                                                        cursor: 'pointer',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                        gap: '8px',
                                                        transition: 'all 0.2s ease'
                                                    }}
                                                >
                                                    {!needAllMedicines && <CheckCircle size={16} color="#2563eb" />}
                                                    <span>{isHindi ? 'ना' : 'No'}</span>
                                                </button>
                                            </div>
                                        </div>

                                        {/* RGHS TID Benefit (Government Employee) */}
                                        <div style={{
                                            marginBottom: '18px',
                                            padding: '14px',
                                            borderRadius: '12px',
                                            border: `1.5px solid ${isRghsTid ? '#7c3aed' : '#e2e8f0'}`,
                                            background: isRghsTid ? '#f5f3ff' : '#f8fafc',
                                            transition: 'all 0.2s ease'
                                        }}>
                                            <label style={{
                                                display: 'flex',
                                                alignItems: 'flex-start',
                                                gap: '10px',
                                                cursor: 'pointer',
                                                fontSize: '13.5px',
                                                fontWeight: '700',
                                                color: isRghsTid ? '#4c1d95' : '#1e293b',
                                                margin: 0
                                            }}>
                                                <input
                                                    type="checkbox"
                                                    checked={isRghsTid}
                                                    onChange={(e) => {
                                                        setIsRghsTid(e.target.checked);
                                                        if (!e.target.checked) setRghsTidId('');
                                                        setError(null);
                                                    }}
                                                    style={{ width: '18px', height: '18px', marginTop: '2px', accentColor: '#7c3aed', cursor: 'pointer', flexShrink: 0 }}
                                                />
                                                <span>
                                                    {isHindi
                                                        ? 'क्या आप सरकारी कर्मचारी हैं और RGHS TID का लाभ लेना चाहते हैं?'
                                                        : 'Are you a government employee and need benefit from RGHS TID?'}
                                                </span>
                                            </label>

                                            {isRghsTid && (
                                                <div style={{ marginTop: '12px' }}>
                                                    <label style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: '#5b21b6', marginBottom: '6px' }}>
                                                        {isHindi ? `RGHS TID आईडी दर्ज करें (15 अंक) * (${rghsTidId.length}/15)` : `Enter 15-Digit RGHS TID ID * (${rghsTidId.length}/15)`}
                                                    </label>
                                                    <input
                                                        type="text"
                                                        inputMode="numeric"
                                                        maxLength={15}
                                                        value={rghsTidId}
                                                        onChange={(e) => {
                                                            setRghsTidId(e.target.value.replace(/\D/g, '').slice(0, 15));
                                                            if (error) setError(null);
                                                        }}
                                                        placeholder={isHindi ? '15 अंकों की संख्या दर्ज करें' : 'Enter 15-digit numeric ID'}
                                                        style={{
                                                            width: '100%',
                                                            padding: '10px 12px',
                                                            borderRadius: '10px',
                                                            border: '1.5px solid #c4b5fd',
                                                            background: '#ffffff',
                                                            fontSize: '14px',
                                                            fontWeight: '600',
                                                            color: '#0f172a',
                                                            outline: 'none'
                                                        }}
                                                    />
                                                    <div style={{ fontSize: '11.5px', color: '#6d28d9', marginTop: '6px', fontWeight: '600' }}>
                                                        {isHindi
                                                            ? 'RGHS TID पर दवाई की राशि नहीं ली जाएगी। केवल प्लेटफॉर्म व डिलीवरी शुल्क लागू होगा।'
                                                            : 'Medicine amount will not be charged under RGHS TID. Only platform & delivery charges apply.'}
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        {error && <div className="alert alert-error" style={{ marginBottom: '14px' }}>{error}</div>}

                                        {/* Fixed/Sticky Bottom Actions for Step 3 */}
                                        <div className="fixed-bottom-actions">
                                            <div className="fixed-bottom-actions-inner">
                                                <button
                                                    type="button"
                                                    onClick={() => setActiveStep(2)}
                                                    style={{
                                                        minHeight: '48px',
                                                        padding: '0 20px',
                                                        borderRadius: '12px',
                                                        border: '1.5px solid #cbd5e1',
                                                        background: '#f8fafc',
                                                        color: '#334155',
                                                        fontWeight: '700',
                                                        fontSize: '13px',
                                                        cursor: 'pointer',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                        gap: '6px',
                                                        whiteSpace: 'nowrap',
                                                        flexShrink: 0,
                                                        boxShadow: '0 2px 4px rgba(0,0,0,0.04)',
                                                        transition: 'all 0.2s'
                                                    }}
                                                >
                                                    ← {t('pharmacy.back', { defaultValue: isHindi ? 'पीछे जाएँ' : 'Back' })}
                                                </button>

                                                <button 
                                                    type="button"
                                                    onClick={handleProceedToStep4}
                                                    className="btn-submit-premium" 
                                                    style={{ 
                                                        flex: 1, 
                                                        margin: 0,
                                                        minHeight: '48px',
                                                        padding: '0 24px',
                                                        fontSize: '15px',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                        gap: '8px'
                                                    }}
                                                >
                                                    <span>{isHindi ? 'आगे बढ़ें' : 'Next'}</span>
                                                    <ArrowRight size={18} />
                                                </button>
                                            </div>
                                            <div style={{ display: 'flex', justifyContent: 'center', marginTop: '8px' }}>
                                                <span style={{ fontSize: '11px', fontWeight: '700', color: '#2563eb', background: '#eff6ff', padding: '3px 10px', borderRadius: '10px' }}>
                                                    {isHindi ? 'चरण 3 का 4' : 'Step 3 of 4'}
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* ================= STEP 4: COURSE DURATION & FINAL DETAILS ================= */}
                                {activeStep === 4 && (
                                    <div className="course-duration-step-content">
                                        {/* Step 4 Heading */}
                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                                            <h4 style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '15px', fontWeight: '700', color: '#1e293b', margin: 0 }}>
                                                <span style={{ fontSize: '18px' }}>📅</span>
                                                4. {isHindi ? 'कोर्स अवधि एवं अंतिम विवरण' : 'Course Duration & Final Details'}
                                            </h4>
                                        </div>

                                        {/* Course Duration Selector */}
                                        <div style={{ padding: '16px', background: '#f8fafc', borderRadius: '14px', border: '1.5px solid #e2e8f0', marginBottom: '16px' }}>
                                            <label style={{ fontSize: '13px', fontWeight: '700', color: '#1e293b', display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                                                <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                    <Clock size={16} color="#059669" />
                                                    {isHindi ? 'दवाई कितने दिन की चाहिए:' : 'Course Duration:'}
                                                </span>
                                                {courseDays && (
                                                    <span style={{ fontSize: '12px', fontWeight: '700', color: '#059669', background: '#ecfdf5', border: '1px solid #a7f3d0', padding: '3px 10px', borderRadius: '8px' }}>
                                                        {courseDays} {isHindi ? 'दिन का कोर्स' : 'Days Course'}
                                                    </span>
                                                )}
                                            </label>

                                            {/* Quick preset chips */}
                                            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '12px' }}>
                                                {[7, 15, 30, 45, 60, 90].map((d) => (
                                                    <button
                                                        key={d}
                                                        type="button"
                                                        onClick={() => setCourseDays(d)}
                                                        style={{
                                                            padding: '6px 14px',
                                                            borderRadius: '8px',
                                                            border: `1.5px solid ${Number(courseDays) === d ? '#10b981' : '#cbd5e1'}`,
                                                            background: Number(courseDays) === d ? '#ecfdf5' : '#ffffff',
                                                            color: Number(courseDays) === d ? '#047857' : '#475569',
                                                            fontWeight: '700',
                                                            fontSize: '12px',
                                                            cursor: 'pointer',
                                                            transition: 'all 0.15s ease'
                                                        }}
                                                    >
                                                        {d} {isHindi ? 'दिन' : 'Days'}
                                                    </button>
                                                ))}
                                            </div>

                                            {/* Custom days input */}
                                            <div style={{ position: 'relative', width: '100%', maxWidth: '240px' }}>
                                                <input 
                                                    type="number" 
                                                    min="1" 
                                                    max="365"
                                                    value={courseDays} 
                                                    onChange={(e) => {
                                                        const val = e.target.value;
                                                        setCourseDays(val === '' ? '' : Math.max(1, Math.min(365, parseInt(val) || 1)));
                                                    }}
                                                    onBlur={(e) => {
                                                        e.target.style.borderColor = '#cbd5e1';
                                                    }}
                                                    placeholder={isHindi ? "दिन संख्या लिखें" : "Enter days"}
                                                    style={{
                                                        width: '100%',
                                                        padding: '10px 48px 10px 14px',
                                                        borderRadius: '10px',
                                                        border: '2px solid #cbd5e1',
                                                        fontSize: '14px',
                                                        fontWeight: '700',
                                                        color: '#0f172a',
                                                        background: '#ffffff',
                                                        outline: 'none',
                                                        boxSizing: 'border-box'
                                                    }}
                                                    onFocus={(e) => e.target.style.borderColor = '#10b981'}
                                                />
                                                <span style={{ position: 'absolute', right: '14px', top: '50%', transform: 'translateY(-50%)', fontSize: '12px', fontWeight: '700', color: '#64748b', pointerEvents: 'none' }}>
                                                    {isHindi ? 'दिन' : 'Days'}
                                                </span>
                                            </div>
                                            <small style={{ color: '#64748b', fontSize: '11px', marginTop: '8px', display: 'block' }}>
                                                {isHindi ? 'मरीज अपनी आवश्यकता अनुसार जितने दिन की दवाई चाहिए यहाँ संख्या (दिन) भर सकते हैं।' : 'Enter the number of days for which medicines are required.'}
                                            </small>
                                        </div>

                                        {/* Mode of Delivery Selector */}
                                        <div style={{ marginBottom: '16px', background: '#f8fafc', padding: '14px', borderRadius: '12px', border: '1.5px solid #e2e8f0' }}>
                                            <label style={{ fontSize: '12px', fontWeight: '700', color: '#334155', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                <Truck size={15} color="#0284c7" />
                                                {isHindi ? 'डिलीवरी का माध्यम चुनें (Mode of Delivery):' : 'Mode of Delivery:'}
                                            </label>
                                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                                                {[
                                                    {
                                                        value: 'Bus / Partner Shop Pickup',
                                                        labelEn: villagePartnerInfo.hasPartner ? 'Village Partner Shop Pickup' : 'Bus Station Pickup (Direct Bus)',
                                                        labelHi: villagePartnerInfo.hasPartner ? 'पार्टनर दुकान पिकअप' : 'सीधे बस स्टेशन पिकअप'
                                                    },
                                                    {
                                                        value: 'Home Delivery',
                                                        labelEn: 'Home Delivery',
                                                        labelHi: 'होम डिलीवरी'
                                                    }
                                                ].map(opt => (
                                                    <button
                                                        key={opt.value}
                                                        type="button"
                                                        onClick={() => setDeliveryMode(opt.value)}
                                                        style={{
                                                            padding: '10px 12px',
                                                            borderRadius: '10px',
                                                            border: deliveryMode === opt.value ? '2px solid #0284c7' : '1.5px solid #cbd5e1',
                                                            background: deliveryMode === opt.value ? '#e0f2fe' : '#ffffff',
                                                            color: deliveryMode === opt.value ? '#0369a1' : '#475569',
                                                            fontWeight: '700',
                                                            fontSize: '12px',
                                                            cursor: 'pointer'
                                                        }}
                                                    >
                                                        {isHindi ? opt.labelHi : opt.labelEn}
                                                    </button>
                                                ))}
                                            </div>
                                            {deliveryMode === 'Bus / Partner Shop Pickup' && (shippingDetails.villageName || shippingDetails.city) && (
                                                <div style={{ marginTop: '10px', padding: '10px 12px', borderRadius: '8px', background: villagePartnerInfo.hasPartner ? '#ecfdf5' : '#eff6ff', border: villagePartnerInfo.hasPartner ? '1px solid #a7f3d0' : '1px solid #bfdbfe', fontSize: '12px', fontWeight: '700', color: villagePartnerInfo.hasPartner ? '#065f46' : '#1e40af' }}>
                                                    {villagePartnerInfo.hasPartner
                                                        ? (
                                                            <>
                                                                <div>{`🏪 ${isHindi ? 'पिकअप स्थान (पार्टनर दुकान):' : 'Partner Shop Pickup:'} ${villagePartnerInfo.partner?.shopName || ''} (${villagePartnerInfo.partner?.village || shippingDetails.villageName})`}</div>
                                                                {villagePartnerInfo.partner?.address && (
                                                                    <div style={{ fontWeight: '600', marginTop: '4px', color: '#047857' }}>
                                                                        {isHindi ? 'दुकान का पता: ' : 'Store Address: '}
                                                                        {villagePartnerInfo.partner.address}
                                                                    </div>
                                                                )}
                                                            </>
                                                        )
                                                        : `🚌 ${isHindi ? 'सीधे बस से पिकअप: कोई पार्टनर उपलब्ध नहीं है, बस नंबर व समय भेजा जाएगा' : 'Direct Bus Pickup (No Village Partner here): Bus number, driver mobile & arrival time will be shared'}`
                                                    }
                                                </div>
                                            )}
                                            {deliveryMode === 'Home Delivery' && (
                                                <div style={{ marginTop: '10px', padding: '10px 12px', borderRadius: '8px', background: delhiveryQuote.error ? '#fef2f2' : '#f0fdf4', border: delhiveryQuote.error ? '1px solid #fecaca' : '1px solid #bbf7d0', fontSize: '12px', fontWeight: '600', color: delhiveryQuote.error ? '#b91c1c' : '#166534' }}>
                                                    {delhiveryQuote.loading
                                                        ? (isHindi ? 'Delhivery सेवा और डिलीवरी शुल्क की जाँच हो रही है...' : 'Checking Delhivery serviceability & shipping charge...')
                                                        : delhiveryQuote.error
                                                            ? `⚠️ ${delhiveryQuote.error}`
                                                            : delhiveryQuote.serviceable
                                                                ? (isHindi
                                                                    ? `📦 ${delhiveryQuote.checkedPin} पर होम डिलीवरी (Delhivery) उपलब्ध है${delhiveryQuote.estimatedCharge !== null ? ` • डिलीवरी शुल्क: ₹${delhiveryQuote.estimatedCharge.toFixed(2)}` : ''}`
                                                                    : `📦 Home Delivery (Delhivery) available for ${delhiveryQuote.checkedPin}${delhiveryQuote.estimatedCharge !== null ? ` • Delivery Charge: ₹${delhiveryQuote.estimatedCharge.toFixed(2)}` : ''}`)
                                                                : (isHindi
                                                                    ? '📦 होम डिलीवरी शुल्क देखने के लिए पते में 6 अंकों का पिनकोड दर्ज करें।'
                                                                    : '📦 Enter your 6-digit pincode in Shipping Address to check Home Delivery charge.')
                                                    }
                                                </div>
                                            )}
                                        </div>

                                        {/* Patient Notes / Specific Medicines List */}
                                        <div style={{ 
                                            marginBottom: '16px', 
                                            padding: !needAllMedicines ? '14px' : '0', 
                                            background: !needAllMedicines ? '#fffbeb' : 'transparent',
                                            borderRadius: '12px',
                                            border: !needAllMedicines ? '1.5px solid #fde68a' : 'none'
                                        }}>
                                            <label style={{ fontSize: '12px', fontWeight: '700', color: !needAllMedicines ? '#92400e' : '#475569', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                <FileText size={15} color={!needAllMedicines ? '#d97706' : '#64748b'} />
                                                {!needAllMedicines 
                                                    ? (isHindi ? 'आवश्यक दवाइयों के नाम व निर्देश (यहाँ लिखें):' : 'Specify Medicine Names & Instructions:')
                                                    : (isHindi ? 'अतिरिक्त निर्देश / वैकल्पिक नोट्स (वैकल्पिक):' : (t('pharmacy.optionalNotes') || 'Additional Notes (Optional)'))
                                                }
                                            </label>
                                            <textarea
                                                value={notes}
                                                onChange={(e) => setNotes(e.target.value)}
                                                placeholder={!needAllMedicines 
                                                    ? (isHindi ? "उदा. मुझे केवल Paracetamol 650 और Cetirizine 10mg चाहिए..." : "e.g. I only need Paracetamol 650 and Cetirizine 10mg...")
                                                    : (t('pharmacy.placeholderNotes') || "Any specific instructions for the pharmacy or delivery person...")
                                                }
                                                style={{ 
                                                    width: '100%', 
                                                    padding: '12px', 
                                                    borderRadius: '10px', 
                                                    border: '1.5px solid #cbd5e1', 
                                                    background: '#ffffff', 
                                                    fontSize: '13px', 
                                                    minHeight: '80px', 
                                                    resize: 'none',
                                                    boxSizing: 'border-box'
                                                }}
                                            />
                                        </div>

                                        {/* Pharmacy FAQs */}
                                        {pharmacyConfig?.faqs?.length > 0 && (
                                            <div style={{ marginBottom: '16px' }}>
                                                <label style={{ fontSize: '12px', fontWeight: '700', color: '#475569', marginBottom: '8px', display: 'block' }}>{t('pharmacy.additionalInfo')}</label>
                                                {pharmacyConfig.faqs.map((faq, idx) => (
                                                    <div key={idx} style={{ marginBottom: '12px' }}>
                                                        <label style={{ fontSize: '12px', fontWeight: '600', color: '#64748b', marginBottom: '4px', display: 'block' }}>
                                                            {(isHindi && faq.question_hi) ? faq.question_hi : faq.question} <span style={{ color: '#ef4444' }}>*</span>
                                                        </label>
                                                        <input
                                                            type="text"
                                                            value={faqAnswers[faq.id] || ''}
                                                            onChange={(e) => setFaqAnswers(prev => ({ ...prev, [faq.id]: e.target.value }))}
                                                            placeholder={t('pharmacy.yourAnswer')}
                                                            required
                                                            style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff', fontSize: '13px', boxSizing: 'border-box' }}
                                                        />
                                                    </div>
                                                ))}
                                            </div>
                                        )}

                                        {error && <div className="alert alert-error" style={{ marginBottom: '12px' }}>{error}</div>}
                                        {success && <div className="alert alert-success" style={{ marginBottom: '12px' }}>{isHindi ? 'सफलतापूर्वक अपलोड किया गया! समीक्षा जारी है।' : 'Successfully uploaded! Review in progress.'}</div>}

                                        {/* Fixed/Sticky Bottom Actions for Step 4 */}
                                        <div className="fixed-bottom-actions">
                                            <div className="fixed-bottom-actions-inner">
                                                <button
                                                    type="button"
                                                    onClick={() => setActiveStep(3)}
                                                    style={{
                                                        minHeight: '48px',
                                                        padding: '0 20px',
                                                        borderRadius: '12px',
                                                        border: '1.5px solid #cbd5e1',
                                                        background: '#f8fafc',
                                                        color: '#334155',
                                                        fontWeight: '700',
                                                        fontSize: '13px',
                                                        cursor: 'pointer',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                        gap: '6px',
                                                        whiteSpace: 'nowrap',
                                                        flexShrink: 0,
                                                        boxShadow: '0 2px 4px rgba(0,0,0,0.04)',
                                                        transition: 'all 0.2s'
                                                    }}
                                                >
                                                    ← {t('pharmacy.back', { defaultValue: isHindi ? 'पीछे जाएँ' : 'Back' })}
                                                </button>

                                                <button 
                                                    type="submit" 
                                                    className="btn-submit-premium" 
                                                    disabled={loading} 
                                                    style={{ 
                                                        flex: 1, 
                                                        margin: 0,
                                                        minHeight: '48px',
                                                        padding: '0 24px',
                                                        fontSize: '15px',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                        gap: '8px'
                                                    }}
                                                >
                                                    {loading ? (
                                                        <div className="loader"></div>
                                                    ) : (
                                                        <>
                                                            <Zap size={18} fill="currentColor" />
                                                            {t('pharmacy.submitNow', { defaultValue: isHindi ? 'ऑर्डर सबमिट करें' : 'Submit Order' })}
                                                        </>
                                                    )}
                                                </button>
                                            </div>
                                            <div style={{ display: 'flex', justifyContent: 'center', marginTop: '8px' }}>
                                                <span style={{ fontSize: '11px', fontWeight: '700', color: '#2563eb', background: '#eff6ff', padding: '3px 10px', borderRadius: '10px' }}>
                                                    {isHindi ? 'चरण 4 का 4' : 'Step 4 of 4'}
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                )}
                                    </div>
                                </form>


                                
                            </div>
                        </div>
                    </div>
                </section>
            </main>

            <Footer />

            {/* Checkout Modal */}
            {checkoutModalOpen && selectedPrescription && (
                <div className="checkout-modal-overlay">
                    <div className="checkout-modal-card">
                        <div className="checkout-header">
                            <h2>{selectedPrescription.status === 'Ordered' ? t('pharmacy.orderDetailsDosage') : t('pharmacy.confirmReorder')}</h2>
                            <button className="btn-close" onClick={() => setCheckoutModalOpen(false)}>
                                <X size={24} />
                            </button>
                        </div>

                        <div className="verified-items-list">
                            <h4 style={{ marginBottom: '10px', color: '#4a5568' }}>{t('pharmacy.verifiedItemsAvailable')}</h4>
                            {selectedPrescription.verifiedItems
                                .filter(i => i.fulfillmentStatus === 'Shortlisted' || i.isAvailable !== false || Number(i.price) > 0)
                                .map((item, idx) => (
                                    <VerifiedItemRow key={idx} item={item} />
                                ))}
                            {(() => {
                                const isRghs = Boolean(selectedPrescription?.rghsTid?.isRghsTid);
                                const inStockSub = calculateInStockSubtotal(selectedPrescription.verifiedItems);
                                const shortlistedTotal = calculateShortlistedTotal(selectedPrescription.verifiedItems);
                                const shortlistedAdv = calculateShortlistedAdvance(selectedPrescription.verifiedItems);
                                const sub = calculateSubtotal(selectedPrescription.verifiedItems);
                                const pFee = calculatePlatformFee(sub, selectedPrescription.verifiedItems);
                                const dFee = calculateDeliveryCharge(sub, selectedPrescription.verifiedItems);
                                const firstPaymentDelivery = (!isRghs && shortlistedTotal > 0) ? 0 : dFee;
                                const grandTotal = sub + pFee + firstPaymentDelivery;
                                return (
                                    <div style={{ marginTop: '12px', borderTop: '1px dashed #cbd5e0', paddingTop: '10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                        {isRghs && (
                                            <div style={{ background: '#f5f3ff', border: '1px solid #ddd6fe', borderRadius: '8px', padding: '8px 10px', fontSize: '12px', fontWeight: '700', color: '#5b21b6', marginBottom: '4px' }}>
                                                RGHS TID Applied (ID: {selectedPrescription.rghsTid.tidNumber || 'N/A'}) — Medicine ₹0.00
                                            </div>
                                        )}
                                        {!isRghs && inStockSub > 0 && (
                                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem', color: '#4a5568' }}>
                                                <span>Subtotal (In-Stock)</span>
                                                <span>₹{inStockSub.toFixed(2)}</span>
                                            </div>
                                        )}
                                        {!isRghs && shortlistedTotal > 0 && (
                                            <>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem', color: '#d97706', fontWeight: '600' }}>
                                                    <span>Shortlisted 50% Advance</span>
                                                    <span>₹{shortlistedAdv.toFixed(2)}</span>
                                                </div>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', color: '#64748b' }}>
                                                    <span>Remaining on Arrival (incl. Delivery)</span>
                                                    <span>₹{((shortlistedTotal - shortlistedAdv) + dFee).toFixed(2)}</span>
                                                </div>
                                            </>
                                        )}
                                        {isRghs && (
                                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem', color: '#059669', fontWeight: '700' }}>
                                                <span>Medicine Amount (RGHS TID)</span>
                                                <span>₹0.00</span>
                                            </div>
                                        )}
                                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem', color: '#4a5568' }}>
                                            <span>
                                                {isRghs
                                                    ? (pharmacyConfig?.rghsPlatformFeeType === 'percent'
                                                        ? `Platform Fee — RGHS TID (${pharmacyConfig?.rghsPlatformFeeValue || 0}%)`
                                                        : 'Platform Fee (RGHS TID)')
                                                    : `Platform Fee (${pharmacyConfig?.platformFeePercent || 0}%)`}
                                            </span>
                                            <span>₹{pFee.toFixed(2)}</span>
                                        </div>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem', color: '#4a5568' }}>
                                            <span>Delivery Fee{(!isRghs && shortlistedTotal > 0) ? ' (2nd Payment)' : ''}</span>
                                            <span style={{ color: dFee === 0 ? '#16a34a' : ((!isRghs && shortlistedTotal > 0) ? '#64748b' : undefined), fontWeight: dFee === 0 ? '700' : undefined }}>
                                                {dFee === 0 ? 'FREE' : `₹${dFee.toFixed(2)}`}
                                            </span>
                                        </div>
                                        <div className="checkout-total" style={{ marginTop: '4px', paddingTop: '8px', borderTop: '1px solid #e2e8f0' }}>
                                            <span>{t('pharmacy.grandTotal')}</span>
                                            <span>₹{grandTotal.toFixed(2)}</span>
                                        </div>
                                    </div>
                                );
                            })()}
                        </div>
                        {checkoutSuccess ? (
                            <div>
                                <div className="checkout-alert alert-success">
                                    <CheckCircle size={20} style={{ verticalAlign: 'middle', marginRight: '8px' }} />
                                    {t('pharmacy.orderPlacedSuccess')}
                                </div>
                                <div style={{ marginTop: '12px', padding: '10px 15px', borderRadius: '10px', background: getContactTiming().type === 'day' ? '#f0fdf4' : '#fffbeb', border: `1px solid ${getContactTiming().type === 'day' ? '#bbf7d0' : '#fef3c7'}`, display: 'flex', alignItems: 'center', gap: '10px' }}>
                                    <div style={{ color: getContactTiming().type === 'day' ? '#16a34a' : '#d97706' }}>
                                        {getContactTiming().icon}
                                    </div>
                                    <span style={{ fontSize: '12px', fontWeight: '600', color: getContactTiming().type === 'day' ? '#15803d' : '#92400e' }}>
                                        {getContactTiming().text}
                                    </span>
                                </div>
                            </div>
                        ) : (selectedPrescription.status === 'Ordered' && !isReorderFlow) ? (
                            <div className="checkout-alert alert-success" style={{ marginTop: '20px' }}>
                                <CheckCircle size={20} style={{ verticalAlign: 'middle', marginRight: '8px' }} />
                                {t('pharmacy.orderAlreadyPlaced')}
                            </div>
                        ) : (selectedPrescription.approvalRequired && !selectedPrescription.userApproved) ? (
                            <div style={{ background: '#fffbeb', border: '1px solid #f59e0b', borderRadius: '10px', padding: '16px', marginTop: '16px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#b45309', fontWeight: '700', marginBottom: '8px' }}>
                                    <AlertCircle size={18} />
                                    <span>{t('sharedCheckout.actionRequired') || 'Provision Bill Approval Required'}</span>
                                </div>
                                <p style={{ fontSize: '13px', color: '#92400e', marginBottom: '14px', lineHeight: '1.5' }}>
                                    {t('sharedCheckout.provisionNote') || 'Some medicines are currently shortlisted (out of stock). Approve this provision bill to proceed with 100% payment for in-stock items and 50% advance for shortlisted items.'}
                                </p>
                                <button
                                    type="button"
                                    className="btn-pay-now"
                                    style={{ background: '#f59e0b' }}
                                    onClick={handleApproveProvision}
                                    disabled={checkoutLoading}
                                >
                                    {checkoutLoading ? (t('sharedCheckout.processing') || 'Processing...') : (t('sharedCheckout.approveProvision') || 'Approve Provision Bill')}
                                </button>
                            </div>
                        ) : (
                            <form onSubmit={handleCheckoutSubmit} className="checkout-form">
                                <div className="shipping-address-section" style={{ marginBottom: '20px' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                                        <h4 style={{ margin: 0, color: '#4a5568' }}>{t('pharmacy.shippingAddress')}</h4>
                                        <div style={{ display: 'flex', gap: '8px' }}>
                                            <button
                                                type="button"
                                                className="btn-add-new-addr"
                                                onClick={handleDetectLocation}
                                                style={{ fontSize: '12px', background: '#ebf8ff', border: '1px solid #90cdf4', padding: '4px 8px', borderRadius: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', color: '#2b6cb0' }}
                                            >
                                                <MapPin size={14} /> {t('pharmacy.detectLocation')}
                                            </button>
                                            {savedAddresses.length > 0 && (
                                                <button
                                                    type="button"
                                                    className="btn-add-new-addr"
                                                    onClick={() => {
                                                        setIsAddingNewAddress(true);
                                                        setShippingDetails({ _id: null, street: '', city: '', state: '', zip: '', phone: user?.mobile || guestMobile || '' });
                                                        setPincodeError('');
                                                    }}
                                                    style={{ fontSize: '12px', background: '#f7fafc', border: '1px solid #e2e8f0', padding: '4px 8px', borderRadius: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                                                >
                                                    <Plus size={14} /> {t('pharmacy.addNew')}
                                                </button>
                                            )}
                                        </div>
                                    </div>

                                    {!isAddingNewAddress && savedAddresses.length > 0 ? (
                                        <div className="saved-addresses-grid" style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '200px', overflowY: 'auto', padding: '2px' }}>
                                            {savedAddresses.map(addr => (
                                                <div
                                                    key={addr._id}
                                                    className={`saved-addr-card ${shippingDetails._id === addr._id ? 'active' : ''}`}
                                                    onClick={() => {
                                                        setShippingDetails(addr);
                                                        validatePincode(addr.zip);
                                                    }}
                                                    style={{
                                                        padding: '12px', borderRadius: '8px', border: shippingDetails._id === addr._id ? '2px solid #3182ce' : '1px solid #e2e8f0',
                                                        cursor: 'pointer', backgroundColor: shippingDetails._id === addr._id ? '#ebf8ff' : '#fff',
                                                        position: 'relative', transition: 'all 0.2s'
                                                    }}
                                                >
                                                    <div style={{ display: 'flex', gap: '10px' }}>
                                                        <MapPin size={18} color={shippingDetails._id === addr._id ? '#3182ce' : '#a0aec0'} style={{ marginTop: '2px' }} />
                                                        <div style={{ fontSize: '14px', flex: 1 }}>
                                                            <div style={{ fontWeight: '600', marginBottom: '2px' }}>{addr.label || t('pharmacy.home')}</div>
                                                            <div style={{ color: '#4a5568' }}>{addr.street}, {addr.city}, {addr.zip}</div>
                                                            <div style={{ color: '#718096', fontSize: '12px', marginTop: '4px' }}>
                                                                {isHindi ? 'मोबाइल: ' : 'Phone: '}{addr.phone}
                                                            </div>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            title="Edit"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                setIsAddingNewAddress(true);
                                                                setShippingDetails(addr);
                                                                validatePincode(addr.zip);
                                                            }}
                                                            style={{ background: 'none', border: 'none', color: '#a0aec0', cursor: 'pointer', padding: '4px' }}
                                                        >
                                                            <Edit2 size={14} />
                                                        </button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    ) : (
                                        <div className="new-address-form" style={{ background: '#f8fafc', padding: '15px', borderRadius: '8px', border: '3px solid #cbd5e1' }}>
                                            <div className="form-group" style={{ marginBottom: '15px', position: 'relative' }}>
                                                <label>{t('pharmacy.streetAddress')}</label>
                                                <input type="text" required value={shippingDetails.street} onChange={e => handleStreetChange(e.target.value, 'modal')} placeholder={t('pharmacy.placeholderStreet')} />
                                                {activeInputContext === 'modal' && suggestions.length > 0 && (
                                                    <ul style={{
                                                        position: 'absolute',
                                                        top: '100%',
                                                        left: 0,
                                                        right: 0,
                                                        zIndex: 99,
                                                        background: '#ffffff',
                                                        border: '1px solid #cbd5e1',
                                                        borderRadius: '8px',
                                                        boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05)',
                                                        marginTop: '4px',
                                                        listStyle: 'none',
                                                        padding: '4px 0',
                                                        maxHeight: '200px',
                                                        overflowY: 'auto',
                                                        textAlign: 'left'
                                                    }}>
                                                        {suggestions.map((sug) => (
                                                            <li
                                                                key={sug.place_id}
                                                                onClick={() => handleSelectSuggestion(sug.place_id)}
                                                                style={{
                                                                    padding: '10px 12px',
                                                                    fontSize: '13px',
                                                                    color: '#334155',
                                                                    cursor: 'pointer',
                                                                    transition: 'background-color 0.2s',
                                                                    borderBottom: '1px solid #f1f5f9'
                                                                }}
                                                                onMouseEnter={(e) => e.currentTarget.style.background = '#f8fafc'}
                                                                onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                                                            >
                                                                <div style={{ fontWeight: '600', color: '#1e293b' }}>{sug.structured_formatting?.main_text || sug.description}</div>
                                                                <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>{sug.structured_formatting?.secondary_text}</div>
                                                            </li>
                                                        ))}
                                                    </ul>
                                                )}
                                            </div>
                                            <div style={{ display: 'flex', gap: '15px', marginBottom: '15px' }}>
                                                <div className="form-group" style={{ flex: 1 }}>
                                                    <label>{t('pharmacy.pinCode')} <span style={{ fontSize: '11px', color: '#64748b', fontWeight: 'normal' }}>{isHindi ? '(पहला चरण)' : '(Step 1)'}</span></label>
                                                    <input type="tel" inputMode="numeric" maxLength={6} required value={shippingDetails.zip} onChange={e => handleManualZipChange(e.target.value)} placeholder={t('pharmacy.placeholderPin')} />
                                                </div>
                                                <div className="form-group" style={{ flex: 1 }}>
                                                    <label>{t('pharmacy.state')}</label>
                                                    <input type="text" required value={shippingDetails.state} onChange={e => setShippingDetails({ ...shippingDetails, state: e.target.value })} placeholder={t('pharmacy.state')} />
                                                </div>
                                            </div>

                                            {pincodeError && (
                                                <div style={{ color: '#e53e3e', fontSize: '12px', marginTop: '-5px', marginBottom: '15px', fontWeight: '600', width: '100%', textAlign: 'left', background: '#fff5f5', padding: '10px 12px', borderRadius: '8px', border: '1px solid #fed7d7' }}>
                                                    {pincodeError}
                                                </div>
                                            )}

                                            {/* Level 2: Dynamic Village/City Dropdown for this PIN Code */}
                                            {/^\d{6}$/.test((shippingDetails.zip || '').trim()) && !pincodeError && getVillagesForPincode(shippingDetails.zip).length > 0 && (
                                                <div className="form-group" style={{ marginBottom: '15px', background: '#f0fdf4', padding: '12px', borderRadius: '10px', border: '1px solid #bbf7d0' }}>
                                                    <label style={{ fontSize: '13px', fontWeight: '700', color: '#166534', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '6px' }}>
                                                        <CheckCircle size={16} color="#16a34a" />
                                                        {isHindi ? `गाँव / कस्बा चुनें (चरण 2: पिन ${shippingDetails.zip} के लिए)` : `Select Village / Town (Step 2: For PIN ${shippingDetails.zip})`} <span style={{ color: '#ef4444' }}>*</span>
                                                    </label>
                                                    <select
                                                        value={shippingDetails.villageName || shippingDetails.city || ''}
                                                        onChange={(e) => {
                                                            const selectedVal = e.target.value;
                                                            setShippingDetails(prev => ({ ...prev, city: selectedVal, villageName: selectedVal }));
                                                        }}
                                                        required
                                                        style={{
                                                            width: '100%',
                                                            padding: '10px 12px',
                                                            borderRadius: '8px',
                                                            border: '2px solid #16a34a',
                                                            background: '#ffffff',
                                                            fontWeight: '700',
                                                            color: '#0f172a',
                                                            fontSize: '13px',
                                                            cursor: 'pointer'
                                                        }}
                                                    >
                                                        <option value="">{isHindi ? '-- इस पिन कोड के तहत अपना गाँव / कस्बा चुनें --' : '-- Select your Village / Town for this PIN --'}</option>
                                                        {getVillagesForPincode(shippingDetails.zip).map((village, idx) => (
                                                            <option key={idx} value={village}>{village}</option>
                                                        ))}
                                                    </select>
                                                    <small style={{ color: '#15803d', fontSize: '11px', marginTop: '5px', display: 'block', fontWeight: '500' }}>
                                                        {isHindi ? '✓ पिन कोड स्वीकृत! कृपया डिलीवरी के लिए उपरोक्त सूची में से अपना गाँव/शहर चुनें।' : '✓ PIN code accepted! Please select your village/city from above list for delivery.'}
                                                    </small>
                                                </div>
                                            )}
                                            <div className="form-group" style={{ marginBottom: '15px' }}>
                                                <label>{isHindi ? 'डिलीवरी मोबाइल नंबर' : (t('pharmacy.phone') || 'Delivery Phone Number')}</label>
                                                <input
                                                    type="tel"
                                                    inputMode="numeric"
                                                    maxLength={10}
                                                    required
                                                    value={shippingDetails.phone}
                                                    onChange={e => setShippingDetails({ ...shippingDetails, phone: e.target.value.replace(/\D/g, '').slice(0, 10) })}
                                                    placeholder={t('pharmacy.placeholderMobile')}
                                                />
                                            </div>
                                            {savedAddresses.length > 0 && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setIsAddingNewAddress(false);
                                                        if (savedAddresses.length > 0) {
                                                            setShippingDetails(savedAddresses[0]);
                                                            validatePincode(savedAddresses[0].zip);
                                                        }
                                                    }}
                                                    style={{ width: '100%', padding: '8px', background: 'none', border: '1px solid #cbd5e0', borderRadius: '6px', color: '#4a5568', fontSize: '13px', cursor: 'pointer' }}
                                                >
                                                    {t('pharmacy.cancelSavedAddress')}
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </div>

                                <div className="form-group">
                                    <label>{t('pharmacy.paymentMethod')}</label>
                                    <select
                                        value={isPartnerCodAvailable ? paymentMethod : 'Online'}
                                        onChange={e => setPaymentMethod(e.target.value)}
                                    >
                                        <option value="Online">{t('pharmacy.onlinePayment')}</option>
                                        {isPartnerCodAvailable && (
                                            <option value="PARTNER_COD">Partner Cash-on-Delivery (PARTNER_COD)</option>
                                        )}
                                    </select>
                                </div>

                                {checkoutError && <div className="alert alert-error" style={{ padding: '10px', marginTop: 0 }}>{checkoutError}</div>}

                                <button type="submit" className="btn-pay-now" disabled={checkoutLoading} style={{ background: '#1e293b' }}>
                                    {checkoutLoading ? <div className="loader" style={{ margin: '0 auto' }}></div> : (
                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}>
                                            <Zap size={18} fill="currentColor" />
                                            <span>{t('pharmacy.confirmPlaceReorder', { total: (Number(calculateTotal(selectedPrescription.verifiedItems)) || 0).toFixed(2) })}</span>
                                        </div>
                                    )}
                                </button>
                            </form>
                        )}
                    </div>
                </div>
            )}

            {/* Recent Prescriptions Modal (90 Days) */}
            {showRecentModal && (
                <div className="checkout-modal-overlay">
                    <div className="checkout-modal-card" style={{ maxWidth: '600px' }}>
                        <div className="modal-header-gradient" style={{ background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)', padding: '20px 24px' }}>
                            <div>
                                <h2 style={{ margin: 0, fontSize: '1.4rem', color: 'white' }}>{t('pharmacy.recentVerifiedPrescriptions')}</h2>
                                <p style={{ margin: '4px 0 0 0', fontSize: '11px', opacity: 0.7, color: 'white' }}>{t('pharmacy.selectToReorder')}</p>
                            </div>
                            <button className="close-btn-light" onClick={() => setShowRecentModal(false)}>
                                <X size={20} />
                            </button>
                        </div>

                        <div className="modal-body-p" style={{ padding: '20px', maxHeight: '70vh', overflowY: 'auto' }}>
                            <p style={{ color: '#718096', fontSize: '14px', marginBottom: '20px' }}>
                                {t('pharmacy.reorderLimitInfo')}
                            </p>

                            {(() => {
                                const ninetyDaysAgo = new Date();
                                ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);

                                const recentOnes = myPrescriptions.filter(p =>
                                    new Date(p.createdAt) >= ninetyDaysAgo &&
                                    (p.status === 'Verified' || p.status === 'Ordered')
                                ).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

                                if (recentOnes.length === 0) {
                                    return (
                                        <div style={{ textAlign: 'center', padding: '40px 0' }}>
                                            <FileText size={48} color="#cbd5e0" style={{ margin: '0 auto 15px' }} />
                                            <p style={{ color: '#a0aec0' }}>{t('pharmacy.noVerifiedLast90')}</p>
                                        </div>
                                    );
                                }

                                return recentOnes.map(p => (
                                    <div
                                        key={p._id}
                                        className="order-card-premium"
                                        style={{ marginBottom: '15px', padding: '15px', border: '1px solid #e2e8f0' }}
                                    >
                                        <div style={{ display: 'flex', gap: '15px', alignItems: 'center' }}>
                                            <div style={{ width: '60px', height: '60px', borderRadius: '8px', overflow: 'hidden', flexShrink: 0 }}>
                                                <img
                                                    src={p.image.startsWith('http') ? p.image : `${API_BASE_URL}${p.image.startsWith('/') ? '' : '/'}${p.image}`}
                                                    alt="Verified Medicine Order Prescription Thumbnail - The Dharmarth Medical Foundation"
                                                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                                                />
                                            </div>
                                            <div style={{ flex: 1 }}>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '5px' }}>
                                                    <span style={{ fontWeight: '700', color: '#2d3748' }}>
                                                        {new Date(p.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                                                    </span>
                                                    {getStatusBadge(p.status)}
                                                </div>
                                                <div style={{ fontSize: '13px', color: '#718096' }}>
                                                    {t('pharmacy.verifiedMedicinesCount', { count: p.verifiedItems?.length || 0 })}
                                                </div>
                                            </div>
                                            <button
                                                className="btn-action-primary"
                                                style={{ padding: '8px 24px', fontSize: '13px', borderRadius: '10px' }}
                                                onClick={() => handleReorder(p)}
                                            >
                                                {t('pharmacy.reorderNow')}
                                            </button>
                                        </div>
                                    </div>
                                ));
                            })()}
                        </div>
                    </div>
                </div>
            )}

            {/* Track Order Detail Modal */}
            {trackModalOpen && selectedTrackOrder && (
                <div className="order-modal-overlay">
                    <div className="premium-modal">
                        <div className="modal-header-gradient">
                            <div className="header-text">
                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                    <div className="order-badge color-white">{t('pharmacy.orderIdPrefix', { id: selectedTrackOrder._id.substring(selectedTrackOrder._id.length - 8).toUpperCase() })}</div>
                                    <button
                                        onClick={() => {
                                            const url = `${window.location.origin}/track/${selectedTrackOrder._id}`;
                                            navigator.clipboard.writeText(url);
                                            toast.success(t('pharmacy.trackingLinkCopied'));
                                        }}
                                        style={{ background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.2)', padding: '4px 10px', borderRadius: '6px', color: '#cbd5e1', fontSize: '10px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '5px' }}
                                    >
                                        <Share2 size={12} /> {t('pharmacy.copyLink')}
                                    </button>
                                </div>
                                <h2 style={{ margin: 0, fontSize: '20px' }}>{t('pharmacy.orderTracker')}</h2>
                            </div>
                            <button className="close-btn-light" onClick={() => setTrackModalOpen(false)}>
                                <X size={20} />
                            </button>
                        </div>

                        <div className="modal-body-premium">
                            {/* Progress Bar */}
                            <div className="status-progress-bar" style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '40px', position: 'relative' }}>
                                {/* Progress Line Fill */}
                                <div className="progress-line-fill" style={{
                                    position: 'absolute',
                                    top: '8px',
                                    left: '10px',
                                    width: `${(() => {
                                        const idx = getStatusIndex(selectedTrackOrder.status);
                                        return idx >= 0 ? (idx / 5) * 100 : 0;
                                    })()}%`,
                                    height: '2px',
                                    background: '#38a169',
                                    zIndex: 1,
                                    transition: 'width 0.4s ease'
                                }}></div>

                                {(() => {
                                    const currentIdx = getStatusIndex(selectedTrackOrder.status);
                                    const steps = [
                                        { label: t('pharmacy.progress.pending'), idx: 0 },
                                        { label: t('pharmacy.progress.processing'), idx: 1 },
                                        { label: t('pharmacy.progress.readyForPacking'), idx: 2 },
                                        { label: t('pharmacy.progress.readyForDispatch'), idx: 3 },
                                        { label: t('pharmacy.progress.shipping'), idx: 4 },
                                        { label: t('pharmacy.progress.delivered'), idx: 5 }
                                    ];
                                    return steps.map(step => (
                                        <div key={step.idx} className={`progress-step ${currentIdx >= step.idx ? 'active' : ''}`}>
                                            <div className="step-point"></div>
                                            <span>{step.label}</span>
                                        </div>
                                    ));
                                })()}
                            </div>

                            <div className="premium-grid" style={{
                                display: 'grid',
                                gridTemplateColumns: (selectedTrackOrder.status === 'In Transit' || selectedTrackOrder.status === 'Out for Delivery' || selectedTrackOrder.status === 'Delivered') ? '1.1fr 0.9fr' : '1fr',
                                gap: '30px',
                                maxWidth: (selectedTrackOrder.status === 'In Transit' || selectedTrackOrder.status === 'Out for Delivery' || selectedTrackOrder.status === 'Delivered') ? '100%' : '600px',
                                margin: '0 auto'
                            }}>
                                {/* Box 1: Dispatch & Logistics (Conditionally Shown) */}
                                {(selectedTrackOrder.status === 'In Transit' || selectedTrackOrder.status === 'Out for Delivery' || selectedTrackOrder.status === 'Delivered') && (
                                    <section className="customer-info-pane" style={{ display: 'flex', flexDirection: 'column', minHeight: '550px', background: 'white', borderRadius: '20px', border: '2px solid #e2e8f0', overflow: 'hidden', boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05)' }}>
                                        <div className="pane-header" style={{ background: '#f8fafc', padding: '12px 20px', borderBottom: '2px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                <div className="icon-circle" style={{ width: '32px', height: '32px', background: 'white', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#3b82f6' }}><Truck size={18} /></div>
                                                <h3 style={{ fontSize: '13px', fontWeight: '700', textTransform: 'uppercase', margin: 0 }}>
                                                    {selectedTrackOrder.deliveryMode === 'Home Delivery'
                                                        ? (isHindi ? 'Delhivery होम डिलीवरी ट्रैकिंग' : 'Delhivery Courier Tracking')
                                                        : t('pharmacy.dispatchLogistics')}
                                                </h3>
                                            </div>
                                            {selectedTrackOrder.deliveryMode === 'Home Delivery' && selectedTrackOrder.delhiveryDetails?.waybill && (
                                                <button
                                                    type="button"
                                                    onClick={async () => {
                                                        try {
                                                            const res = await api.get(`/delivery/orders/${selectedTrackOrder._id}/delhivery/track`);
                                                            if (res.data?.order) {
                                                                setSelectedTrackOrder(res.data.order);
                                                                setMyOrders(prev => prev.map(o => o._id === res.data.order._id ? res.data.order : o));
                                                                toast.success(isHindi ? 'ट्रैकिंग अपडेट हो गई' : 'Tracking updated');
                                                            }
                                                        } catch (err) {
                                                            toast.error(err.response?.data?.message || (isHindi ? 'ट्रैकिंग अपडेट नहीं हो सकी' : 'Unable to refresh tracking'));
                                                        }
                                                    }}
                                                    style={{ background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe', borderRadius: '8px', padding: '5px 10px', fontSize: '11px', fontWeight: '700', cursor: 'pointer' }}
                                                >
                                                    {isHindi ? 'लाइव स्थिति देखें' : 'Refresh Live Status'}
                                                </button>
                                            )}
                                        </div>
                                        {selectedTrackOrder.deliveryMode === 'Home Delivery' ? (
                                            <div className="pane-content" style={{ padding: '24px', flex: 1, display: 'flex', flexDirection: 'column', gap: '16px' }}>
                                                <div className="pill-info" style={{ background: '#f8fafc', padding: '15px', borderRadius: '12px' }}>
                                                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px' }}>
                                                        <div className="data-row">
                                                            <span className="data-label" style={{ fontSize: '11px', color: '#94a3b8', fontWeight: '700', textTransform: 'uppercase' }}>{isHindi ? 'कूरियर पार्टनर' : 'Courier Partner'}</span>
                                                            <span className="data-value" style={{ display: 'block', fontSize: '14px', fontWeight: '700', color: '#1e293b' }}>{isHindi ? 'Delhivery होम डिलीवरी' : 'Delhivery Home Delivery'}</span>
                                                        </div>
                                                        <div className="data-row">
                                                            <span className="data-label" style={{ fontSize: '11px', color: '#94a3b8', fontWeight: '700', textTransform: 'uppercase' }}>{isHindi ? 'वेबिल (AWB)' : 'Waybill (AWB)'}</span>
                                                            <span className="data-value" style={{ display: 'block', fontSize: '14px', fontWeight: '700', color: '#1e293b' }}>{selectedTrackOrder.delhiveryDetails?.waybill || (isHindi ? 'बुकिंग प्रतीक्षारत' : 'Pending Manifest')}</span>
                                                        </div>
                                                    </div>
                                                </div>
                                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                                                    <div className="data-row">
                                                        <span className="data-label" style={{ fontSize: '11px', color: '#94a3b8', fontWeight: '700', textTransform: 'uppercase' }}>{isHindi ? 'कूरियर स्थिति' : 'Courier Status'}</span>
                                                        <span className="data-value" style={{ display: 'block', fontSize: '15px', fontWeight: '700', color: '#0369a1' }}>{selectedTrackOrder.delhiveryDetails?.courierStatus || selectedTrackOrder.status}</span>
                                                    </div>
                                                    <div className="data-row">
                                                        <span className="data-label" style={{ fontSize: '11px', color: '#94a3b8', fontWeight: '700', textTransform: 'uppercase' }}>{isHindi ? 'वर्तमान स्थान' : 'Current Location'}</span>
                                                        <span className="data-value" style={{ display: 'block', fontSize: '14px', fontWeight: '600', color: '#1e293b' }}>{selectedTrackOrder.delhiveryDetails?.courierStatusLocation || selectedTrackOrder.shippingAddress?.city || (isHindi ? 'रास्ते में' : 'In Transit')}</span>
                                                    </div>
                                                </div>
                                                {selectedTrackOrder.delhiveryDetails?.waybill && (
                                                    <a
                                                        href={`https://www.delhivery.com/track/package/${selectedTrackOrder.delhiveryDetails.waybill}`}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px', background: '#0f172a', color: '#fff', padding: '10px 14px', borderRadius: '10px', textDecoration: 'none', fontWeight: '700', fontSize: '13px' }}
                                                    >
                                                        {isHindi ? 'Delhivery वेबसाइट पर ट्रैक करें' : 'Track on Delhivery Website'}
                                                    </a>
                                                )}
                                            </div>
                                        ) : (
                                        <div className="pane-content" style={{ padding: '24px', flex: 1, display: 'flex', flexDirection: 'column', gap: '20px' }}>
                                            <div className="pill-info" style={{ background: '#f8fafc', padding: '15px', borderRadius: '12px' }}>
                                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px' }}>
                                                    <div className="data-row">
                                                        <span className="data-label" style={{ fontSize: '11px', color: '#94a3b8', fontWeight: '700', textTransform: 'uppercase' }}>{t('pharmacy.vehicleName')}</span>
                                                        <span className="data-value" style={{ display: 'block', fontSize: '14px', fontWeight: '700', color: '#1e293b' }}>{selectedTrackOrder.dispatchDetails?.vehicleName || 'N/A'}</span>
                                                    </div>
                                                    <div className="data-row">
                                                        <span className="data-label" style={{ fontSize: '11px', color: '#94a3b8', fontWeight: '700', textTransform: 'uppercase' }}>{t('pharmacy.busNumber')}</span>
                                                        <span className="data-value" style={{ display: 'block', fontSize: '14px', fontWeight: '700', color: '#1e293b' }}>{selectedTrackOrder.dispatchDetails?.busNumber || 'N/A'}</span>
                                                    </div>
                                                </div>
                                            </div>

                                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
                                                <div className="data-row">
                                                    <span className="data-label" style={{ fontSize: '11px', color: '#94a3b8', fontWeight: '700', textTransform: 'uppercase' }}>{t('pharmacy.meetBusAt')}</span>
                                                    <span className="data-value" style={{ display: 'block', fontSize: '15px', fontWeight: '600', color: '#1e293b' }}>{selectedTrackOrder.dispatchDetails?.pickupStoppage || t('pharmacy.finalizingStation')}</span>
                                                </div>
                                                <div className="data-row">
                                                    <span className="data-label" style={{ fontSize: '11px', color: '#94a3b8', fontWeight: '700', textTransform: 'uppercase' }}>{t('pharmacy.driverNumber')}</span>
                                                    <span className="data-value" style={{ display: 'block', fontSize: '15px', fontWeight: '600', color: '#1e293b' }}>{selectedTrackOrder.dispatchDetails?.conductorNumber || (isHindi ? 'हैंडओवर पर दिखेगा' : 'Shared on handover')}</span>
                                                </div>
                                            </div>

                                            <div className="data-row" style={{ marginTop: '5px' }}>
                                                <span className="data-label" style={{ fontSize: '11px', color: '#94a3b8', fontWeight: '700', textTransform: 'uppercase' }}>{t('pharmacy.estimatedArrival')}</span>
                                                <span className="data-value" style={{ display: 'block', fontSize: '24px', fontWeight: '900', color: '#3b82f6' }}>{selectedTrackOrder.dispatchDetails?.estimatedArrivalTime || t('pharmacy.awaitingSchedule')}</span>
                                            </div>

                                            <div style={{ borderRadius: '12px', overflow: 'hidden', border: '1px solid #e2e8f0', background: '#f8fafc', cursor: 'pointer', height: '140px', marginTop: 'auto' }} onClick={() => {
                                                const img = selectedTrackOrder.dispatchDetails?.busId?.image || selectedTrackOrder.dispatchDetails?.busImage;
                                                if (img) setImageModalSrc(img);
                                            }}>
                                                {(() => {
                                                    const finalImage = selectedTrackOrder.dispatchDetails?.busId?.image || selectedTrackOrder.dispatchDetails?.busImage;
                                                    if (!finalImage) return <div style={{ padding: '50px', textAlign: 'center', fontSize: '11px', color: '#94a3b8' }}>{t('pharmacy.identityPhotoPending')}</div>;
                                                    const resolvedUrl = finalImage.startsWith('http')
                                                        ? finalImage
                                                        : `${API_BASE_URL}${finalImage.startsWith('/') ? '' : '/'}${finalImage}`;
                                                    return <img src={resolvedUrl} alt="Express Medicine Delivery Vehicle - The Dharmarth Medical Foundation Logistics" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />;
                                                })()}
                                            </div>
                                        </div>
                                        )}
                                    </section>
                                )}

                                {/* Box 2: Order Summary */}
                                <section className="items-info-pane" style={{ display: 'flex', flexDirection: 'column', minHeight: '550px', background: 'white', borderRadius: '24px', border: '2px solid #e2e8f0', overflow: 'hidden', boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)' }}>
                                    <div className="pane-header" style={{ background: '#f8fafc', padding: '16px 24px', borderBottom: '1px solid #f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                            <div className="icon-circle" style={{ width: '36px', height: '36px', background: '#38a169', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white' }}><ShoppingBag size={20} /></div>
                                            <h3 style={{ fontSize: '14px', fontWeight: '800', textTransform: 'uppercase', margin: 0, color: '#1e293b' }}>{t('pharmacy.orderSummary')}</h3>
                                        </div>
                                        <div style={{ fontSize: '10px', background: '#dcfce7', color: '#166534', padding: '4px 10px', borderRadius: '20px', fontWeight: '800', textTransform: 'uppercase' }}>{t('pharmacy.verifiedPacket')}</div>
                                    </div>

                                    <div className="pane-content" style={{ padding: '24px', flex: 1, display: 'flex', flexDirection: 'column' }}>
                                        <div className="medicine-items-scroll" style={{ flex: 1, marginBottom: '20px' }}>
                                            {selectedTrackOrder.items.map((item, idx) => (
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
                                                            <span style={{ fontSize: '12px', color: '#94a3b8' }}>{t('pharmacy.unitCount', { count: item.quantity, plural: item.quantity > 1 ? 's' : '' })}</span>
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
                                                <div style={{ fontSize: '10px', color: '#94a3b8', fontWeight: '800', textTransform: 'uppercase', marginBottom: '4px', letterSpacing: '0.5px' }}>{t('pharmacy.deliverTo')}</div>
                                                <div style={{ fontSize: '13px', color: '#475569', fontWeight: '600', lineHeight: '1.4' }}>
                                                    {formatShippingAddress(selectedTrackOrder.shippingAddress, { includeVillage: true, fallback: 'N/A' })}
                                                </div>
                                            </div>

                                            <div style={{ borderTop: '1px dashed #e2e8f0', margin: '15px 0', paddingTop: '15px' }}>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                                                    <span style={{ fontSize: '13px', color: '#94a3b8', fontWeight: '600' }}>{t('pharmacy.itemsTotal')}</span>
                                                    <span style={{ fontSize: '13px', color: '#475569', fontWeight: '700' }}>₹{(Number(selectedTrackOrder.totalAmount) || 0).toFixed(2)}</span>
                                                </div>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '12px', paddingTop: '12px', borderTop: '1px solid #e2e8f0' }}>
                                                    <span style={{ fontSize: '15px', color: '#1e293b', fontWeight: '800' }}>{t('pharmacy.amountPaid')}</span>
                                                    <div style={{ textAlign: 'right' }}>
                                                        <div style={{ fontSize: '22px', color: '#16a34a', fontWeight: '900', lineHeight: '1' }}>₹{(Number(selectedTrackOrder.totalAmount) || 0).toFixed(2)}</div>
                                                        <div style={{ fontSize: '10px', color: '#16a34a', fontWeight: '700', textTransform: 'uppercase', marginTop: '4px' }}>{t('pharmacy.transactionSuccess')}</div>
                                                    </div>
                                                </div>

                                                <button
                                                    onClick={() => window.open(`${API_BASE_URL}/api/orders/public/${selectedTrackOrder._id}/invoice`, '_blank')}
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
                                                    {t('pharmacy.downloadInvoice')}
                                                </button>

                                                {(selectedTrackOrder.doctorConsultation?.status === 'Approved' || selectedTrackOrder.prescription?.doctorConsultation?.status === 'Approved') && (
                                                    <button
                                                        onClick={() => window.open(`${API_BASE_URL}/api/orders/public/${selectedTrackOrder._id}/doctor-prescription`, '_blank')}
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
                                                        {i18n.language === 'hi' ? 'डॉक्टर प्रिस्क्रिप्शन PDF डाउनलोड करें' : 'Download Doctor Prescription PDF'}
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                </section>
                            </div>
                        </div>


                    </div>
                </div>
            )}

            {/* Image Viewer Modal */}
            {imageModalSrc && (
                <div className="image-viewer-modal-overlay" onClick={() => setImageModalSrc(null)}>
                    <div className="image-viewer-modal-card" onClick={(e) => e.stopPropagation()}>
                        <button className="btn-close-viewer" onClick={() => setImageModalSrc(null)}>
                            <X size={24} color="white" />
                        </button>
                        <img
                            src={imageModalSrc.startsWith('http')
                                ? imageModalSrc
                                : `${API_BASE_URL}${imageModalSrc.startsWith('/') ? '' : '/'}${imageModalSrc}`
                            }
                            alt="Uploaded Doctor Prescription Receipt Full View - The Dharmarth Medical Foundation"
                        />
                    </div>
                </div>
            )}
            {/* Post-Upload Success Modal */}
            {showPostUploadModal && (
                <div className="checkout-modal-overlay" style={{ zIndex: 2000 }}>
                    <div className="checkout-modal-card" style={{ maxWidth: '450px', textAlign: 'center', padding: '40px' }}>
                        <div style={{ width: '80px', height: '80px', background: '#f0fff4', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px', color: '#38a169' }}>
                            <CheckCircle size={40} />
                        </div>
                        <h2 style={{ fontSize: '1.8rem', color: '#2d3748', marginBottom: '16px' }}>{t('pharmacy.prescriptionSubmitted')}</h2>
                        <div style={{ color: '#718096', lineHeight: '1.6', fontSize: '1.05rem', marginBottom: '30px' }}>
                            <p style={{ marginBottom: '15px' }}>{t('pharmacy.uploadedSuccess')}</p>
                            <p style={{ marginBottom: '15px', fontWeight: '600', color: '#4a5568' }}>{t('pharmacy.verifyHours')}</p>
                            <p>{localStorage.getItem('user') ? t('pharmacy.afterVerifyUser') : t('pharmacy.afterVerifyGuest')}</p>
                        </div>
                        <button
                            className="btn-submit-premium"
                            style={{ marginTop: '0' }}
                            onClick={() => {
                                setShowPostUploadModal(false);
                                if (!localStorage.getItem('user')) {
                                    toast.success(
                                        isHindi 
                                            ? "पर्चा सफलतापूर्वक जमा हो गया! सत्यापन के बाद आपको SMS/WhatsApp पर सूचना मिलेगी।"
                                            : "Prescription submitted! You will receive updates via SMS/WhatsApp."
                                    );
                                }
                                navigate('/order-history');
                            }}
                        >
                            {t('pharmacy.gotItThanks')}
                        </button>
                    </div>
                </div>
            )}

            {/* Guest Info Modal */}
            {showGuestModal && (
                <div className="checkout-modal-overlay" style={{ zIndex: 2000 }}>
                    <div className="checkout-modal-card" style={{ maxWidth: '450px', padding: '30px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                            <h2 style={{ margin: 0, fontSize: '1.5rem', color: '#2d3748' }}>{t('pharmacy.guestInfo')}</h2>
                            <button onClick={() => setShowGuestModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#718096' }}>
                                <X size={24} />
                            </button>
                        </div>
                        <p style={{ color: '#718096', marginBottom: '24px', fontSize: '0.95rem' }}>
                            {t('pharmacy.guestPrompt')}
                        </p>
                        <form onSubmit={handleGuestSubmit}>
                            <div className="form-group" style={{ marginBottom: '20px' }}>
                                <label style={{ display: 'block', marginBottom: '8px', fontWeight: '600', color: '#4a5568' }}>{t('pharmacy.fullName')}</label>
                                <input
                                    type="text"
                                    required
                                    value={guestName}
                                    onChange={e => setGuestName(e.target.value)}
                                    placeholder={t('pharmacy.fullNamePlaceholder')}
                                    style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '2px solid #e2e8f0', outline: 'none' }}
                                />
                            </div>
                            <div className="form-group" style={{ marginBottom: '24px' }}>
                                <label style={{ display: 'block', marginBottom: '8px', fontWeight: '600', color: '#4a5568' }}>{t('pharmacy.mobileNumber')}</label>
                                <input
                                    type="tel"
                                    required
                                    maxLength="10"
                                    value={guestMobile}
                                    onChange={e => setGuestMobile(e.target.value.replace(/\D/g, ''))}
                                    placeholder={t('pharmacy.mobilePlaceholder')}
                                    style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '2px solid #e2e8f0', outline: 'none' }}
                                />
                            </div>
                            <button
                                type="submit"
                                className="btn-submit-premium"
                                disabled={loading}
                                style={{ width: '100%', margin: 0 }}
                            >
                                {loading ? <div className="loader"></div> : t('pharmacy.confirmSubmit')}
                            </button>
                        </form>
                    </div>
                </div>
            )}

            {/* Prescription Source Chooser Modal (Camera vs Gallery) */}
            {showUploadPickerModal && (
                <div
                    className="checkout-modal-overlay"
                    style={{ zIndex: 2000 }}
                    onClick={() => setShowUploadPickerModal(false)}
                >
                    <div
                        className="checkout-modal-card"
                        style={{ maxWidth: '400px', padding: '24px', borderRadius: '20px', textAlign: 'center' }}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                            <h3 style={{ margin: 0, fontSize: '1.15rem', color: '#1e293b', fontWeight: '800' }}>
                                {isHindi ? 'पर्चा अपलोड करें' : 'Upload Prescription'}
                            </h3>
                            <button
                                type="button"
                                onClick={() => setShowUploadPickerModal(false)}
                                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}
                            >
                                <X size={20} />
                            </button>
                        </div>
                        <p style={{ color: '#64748b', fontSize: '13px', margin: '0 0 20px' }}>
                            {isHindi ? 'कृपया पर्चा जोड़ने के लिए विकल्प चुनें:' : 'Please choose an option to upload prescription:'}
                        </p>

                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '16px' }}>
                            {/* Camera Option */}
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    openCameraPicker(e);
                                }}
                                style={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '10px',
                                    padding: '18px 12px',
                                    borderRadius: '16px',
                                    background: '#eff6ff',
                                    border: '2px solid #bfdbfe',
                                    cursor: 'pointer',
                                    transition: 'all 0.2s ease'
                                }}
                            >
                                <div style={{
                                    width: '46px',
                                    height: '46px',
                                    borderRadius: '50%',
                                    background: '#2563eb',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    color: '#ffffff',
                                    boxShadow: '0 4px 10px rgba(37,99,235,0.25)'
                                }}>
                                    <Camera size={22} />
                                </div>
                                <div>
                                    <div style={{ fontWeight: '800', fontSize: '13.5px', color: '#1d4ed8' }}>
                                        {isHindi ? 'कैमरा' : 'Camera'}
                                    </div>
                                    <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                                        {isHindi ? 'फोटो खींचें' : 'Take photo'}
                                    </div>
                                </div>
                            </button>

                            {/* Gallery Option */}
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    openGalleryPicker(e);
                                }}
                                style={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '10px',
                                    padding: '18px 12px',
                                    borderRadius: '16px',
                                    background: '#f8fafc',
                                    border: '2px solid #cbd5e1',
                                    cursor: 'pointer',
                                    transition: 'all 0.2s ease'
                                }}
                            >
                                <div style={{
                                    width: '46px',
                                    height: '46px',
                                    borderRadius: '50%',
                                    background: '#0f172a',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    color: '#ffffff',
                                    boxShadow: '0 4px 10px rgba(15,23,42,0.2)'
                                }}>
                                    <Upload size={22} />
                                </div>
                                <div>
                                    <div style={{ fontWeight: '800', fontSize: '13.5px', color: '#1e293b' }}>
                                        {isHindi ? 'गैलरी' : 'Gallery'}
                                    </div>
                                    <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                                        {isHindi ? 'फाइल्स से चुनें' : 'From files'}
                                    </div>
                                </div>
                            </button>
                        </div>

                        <button
                            type="button"
                            onClick={() => setShowUploadPickerModal(false)}
                            style={{
                                width: '100%',
                                padding: '10px',
                                borderRadius: '10px',
                                background: '#f1f5f9',
                                border: 'none',
                                color: '#64748b',
                                fontWeight: '700',
                                fontSize: '13px',
                                cursor: 'pointer'
                            }}
                        >
                            {isHindi ? 'रद्द करें' : 'Cancel'}
                        </button>
                    </div>
                </div>
            )}

            {/* Past Prescription Archive Selector Modal ("पहले की पर्ची चुनें") */}
            {showPastRxModal && (
                <div className="order-modal-overlay" onClick={() => setShowPastRxModal(false)}>
                    <div
                        onClick={(e) => e.stopPropagation()}
                        style={{
                            background: '#ffffff',
                            borderRadius: '20px',
                            padding: '24px',
                            width: '92%',
                            maxWidth: '520px',
                            maxHeight: '80vh',
                            overflowY: 'auto',
                            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)'
                        }}
                    >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                            <h3 style={{ margin: 0, fontSize: '1.1rem', color: '#1e293b' }}>
                                {isHindi ? 'पहले की पर्ची चुनें' : 'Select from Past Prescriptions'}
                            </h3>
                            <button onClick={() => setShowPastRxModal(false)} style={{ border: 'none', background: 'transparent', fontSize: '18px', cursor: 'pointer' }}>✕</button>
                        </div>

                        {myPrescriptions.length === 0 ? (
                            <div style={{ padding: '30px 20px', textAlign: 'center', color: '#64748b' }}>
                                <FileText size={40} color="#cbd5e1" style={{ marginBottom: '10px' }} />
                                <p style={{ margin: 0 }}>
                                    {isHindi ? 'आपके खाते में कोई पिछला पर्चा नहीं मिला।' : 'No past uploaded prescriptions found in your account.'}
                                </p>
                            </div>
                        ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                {myPrescriptions.map((rx) => {
                                    const rxImg = rx.image ? (rx.image.startsWith('http') ? rx.image : `${API_BASE_URL}${rx.image.startsWith('/') ? '' : '/'}${rx.image}`) : null;
                                    return (
                                        <div
                                            key={rx._id}
                                            onClick={() => {
                                                setFile(null);
                                                const fileInput = document.getElementById('presc-upload');
                                                if (fileInput) fileInput.value = '';
                                                setSelectedPastRx(rx);
                                                setPreview(rxImg);
                                                setShowPastRxModal(false);
                                                toast.success(isHindi ? `पर्ची चुनी गई #${rx._id.slice(-4)}` : `Selected past prescription #${rx._id.slice(-4)}`);
                                            }}
                                            style={{
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '12px',
                                                padding: '12px',
                                                borderRadius: '10px',
                                                border: '1px solid #e2e8f0',
                                                cursor: 'pointer',
                                                background: '#f8fafc'
                                            }}
                                        >
                                            {rxImg && (
                                                <img
                                                    src={rxImg}
                                                    alt="Rx thumbnail"
                                                    style={{ width: '50px', height: '50px', objectFit: 'cover', borderRadius: '6px' }}
                                                />
                                            )}
                                            <div style={{ flex: 1 }}>
                                            <strong style={{ fontSize: '13px', color: '#1e293b', display: 'block' }}>
                                                {isHindi ? 'संदर्भ: #' : 'Ref: #'}{rx._id.slice(-6).toUpperCase()}
                                            </strong>
                                            <span style={{ fontSize: '11px', color: '#64748b' }}>
                                                {isHindi ? 'अपलोड तिथि: ' : 'Uploaded: '}{new Date(rx.createdAt).toLocaleDateString()}
                                            </span>
                                            <div style={{ fontSize: '11px', color: '#10b981', fontWeight: '600' }}>
                                                {isHindi ? 'स्थिति: ' : 'Status: '}{rx.status}
                                            </div>
                                        </div>
                                        <button
                                            type="button"
                                            style={{ padding: '6px 12px', background: '#0284c7', color: '#fff', border: 'none', borderRadius: '6px', fontSize: '11px', fontWeight: '600', cursor: 'pointer' }}
                                        >
                                            {isHindi ? 'चुनें' : 'Choose'}
                                        </button>
                                    </div>
                                );
                            })}
                        </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

export default OrderMedicine;
