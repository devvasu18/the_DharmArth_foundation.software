import React, { useState, useEffect, useRef } from 'react';
import api from '../../services/api';
import { 
    Check, X, Eye, Package, Truck, Search, User, Phone, Calendar, 
    AlertCircle, Trash2, Plus, Edit2, Lock, Share2, MapPin, Copy, ShoppingBag
} from 'lucide-react';
import { useConfirm } from '../../context/ConfirmContext';
import toast from 'react-hot-toast';
import { calcStripMrp } from '../../utils/margPricing';
import MargBatchModal, { sortBatchesByExpiry } from './MargBatchModal';
import './AdminOrderMedicine.css';
import '../admin/AdminPrescriptions.css'; // Leverage existing premium styles for the editor list

const AdminOrderMedicine = () => {
    const { showAlert } = useConfirm();
    const searchTimeoutRef = useRef(null);
    const productInputRefs = useRef([]);
    const shouldFocusLastProductRef = useRef(false);
    
    // User info state
    const [userMobile, setUserMobile] = useState('');
    const [userName, setUserName] = useState('');
    const [userLookupLoading, setUserLookupLoading] = useState(false);
    const [userLookupError, setUserLookupError] = useState('');

    // Medicine items state
    const defaultItem = { 
        medicineName: '', 
        frequency: '', 
        time: '', 
        foodRelation: '', 
        intakeMethod: '', 
        quantity: 1, 
        price: '', 
        margPack: 1, 
        margPackName: '',
        strips: 1,
        looseTabs: 0,
        mrpPerStrip: '',
        discountPercent: 0,
        sgstPercent: 0,
        cgstPercent: 0,
        margBatch: '', 
        margExpiry: '', 
        margBillNo: '', 
        batches: [] 
    };
    const [verifiedItems, setVerifiedItems] = useState([{ ...defaultItem }]);
    const [errors, setErrors] = useState([]);
    const [searchingIndex, setSearchingIndex] = useState(null);
    const [suggestions, setSuggestions] = useState([]);
    const [isSearching, setIsSearching] = useState(false);
    const [batchPicker, setBatchPicker] = useState(null);
    const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(0);
    const suggestionItemRefs = useRef([]);

    // Address state
    const [savedAddresses, setSavedAddresses] = useState([]);
    const [selectedAddressKey, setSelectedAddressKey] = useState(null);
    const [shippingAddress, setShippingAddress] = useState({
        street: '',
        city: '',
        state: '',
        zip: '',
        phone: '',
        altPhone: ''
    });
    const [isDetecting, setIsDetecting] = useState(false);
    const [pharmacyConfig, setPharmacyConfig] = useState(null);

    // Comments & General states
    const [adminNote, setAdminNote] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [createdPrescription, setCreatedPrescription] = useState(null);
    const [doctors, setDoctors] = useState([]);
    const [selectedDoctorId, setSelectedDoctorId] = useState('');

    // Recipient & Duration States
    const [recipientType, setRecipientType] = useState('Self'); // 'Self' | 'Other'
    const [patientName, setPatientName] = useState('');
    const [patientPhone, setPatientPhone] = useState('');
    const [courseDays, setCourseDays] = useState(15);

    useEffect(() => {
        fetchPharmacyConfig();
        api.get('/doctor/list')
            .then(res => setDoctors(Array.isArray(res.data) ? res.data : []))
            .catch(() => {});
    }, []);

    const fetchPharmacyConfig = async () => {
        try {
            const res = await api.get('/settings/pharmacy/public');
            setPharmacyConfig(res.data);
        } catch (err) {
            console.error("Failed to fetch pharmacy config", err);
        }
    };

    const getVillagesForPincode = (pincodeValue) => {
        const pin = (pincodeValue || '').trim();
        if (!pin) return [];
        const match = (pharmacyConfig?.pincodeVillages || []).find(pv => (pv.pincode || '').trim() === pin);
        if (match && match.villages) {
            return match.villages.split(',').map(v => v.trim()).filter(Boolean);
        }
        if (pharmacyConfig?.serviceableVillages) {
            return pharmacyConfig.serviceableVillages.split(',').map(v => v.trim()).filter(Boolean);
        }
        return ['छापर', 'सांडवा', 'बीदासर'];
    };

    const [pincodeError, setPincodeError] = useState('');

    const validateAdminZip = (pin) => {
        if (!pin) {
            setPincodeError('');
            return true;
        }
        if (pharmacyConfig?.acceptedPincodes && pharmacyConfig.acceptedPincodes.trim() !== '') {
            const allowed = pharmacyConfig.acceptedPincodes.split(',').map(p => p.trim());
            if (!allowed.includes(pin.trim())) {
                const villages = pharmacyConfig?.serviceableVillages || "छापर, सांडवा, बीदासर";
                const defaultNotice = `इस शहर/गाँव में अभी सेवा उपलब्ध नहीं है, शीघ्र ही सेवा शुरू होगी, अभी यह सेवा ${villages} के लिए उपलब्ध है`;
                const msg = pharmacyConfig?.unserviceableNotice || defaultNotice;
                setPincodeError(msg);
                return false;
            }
        }
        setPincodeError('');
        const villages = getVillagesForPincode(pin);
        if (villages.length > 0) {
            setShippingAddress(prev => (prev.city ? prev : { ...prev, city: villages[0], villageName: villages[0] }));
        }
        return true;
    };

    const handleSelectSavedAddress = (addr, key) => {
        setSelectedAddressKey(key);
        const zip = (addr.zip || '').trim();
        setShippingAddress({
            street: addr.street || '',
            city: addr.city || '',
            villageName: addr.city || '',
            state: addr.state || '',
            zip,
            phone: addr.phone || userMobile.replace(/\D/g, ''),
            altPhone: addr.altPhone || ''
        });
        if (zip.length === 6) {
            validateAdminZip(zip);
        } else {
            setPincodeError('');
        }
    };

    const handleEnterNewAddress = () => {
        setSelectedAddressKey('new');
        setPincodeError('');
        setShippingAddress({
            street: '',
            city: '',
            villageName: '',
            state: '',
            zip: '',
            phone: userMobile.replace(/\D/g, ''),
            altPhone: ''
        });
    };


    // Auto lookup user by mobile (exactly when 10 digits are filled)
    useEffect(() => {
        const lookupUser = async () => {
            const cleanMobile = userMobile.replace(/\D/g, '');
            if (cleanMobile.length === 10) {
                setUserLookupLoading(true);
                setUserLookupError('');
                try {
                    const res = await api.get(`/prescriptions/user-lookup/${cleanMobile}`);
                    const addresses = Array.isArray(res.data.savedAddresses) ? res.data.savedAddresses : [];
                    setSavedAddresses(addresses);
                    setUserName(res.data.name || '');

                    if (addresses.length > 0) {
                        const firstAddr = addresses[0];
                        handleSelectSavedAddress(firstAddr, firstAddr._id || 0);
                        toast.success(
                            res.data.name
                                ? `Found ${res.data.name} (${addresses.length} saved address${addresses.length > 1 ? 'es' : ''})`
                                : `Found ${addresses.length} saved address${addresses.length > 1 ? 'es' : ''}`
                        );
                    } else {
                        setSelectedAddressKey(null);
                        setShippingAddress(prev => ({ ...prev, phone: cleanMobile }));
                        toast.success(`Registered User Found: ${res.data.name}`);
                    }
                } catch (err) {
                    setUserName('');
                    setSavedAddresses([]);
                    setSelectedAddressKey(null);
                    setUserLookupError('User not registered. A new guest profile will be automatically registered.');
                    setShippingAddress(prev => ({ ...prev, phone: cleanMobile }));
                } finally {
                    setUserLookupLoading(false);
                }
            } else {
                setUserName('');
                setUserLookupError('');
                setSavedAddresses([]);
                setSelectedAddressKey(null);
            }
        };
        lookupUser();
    }, [userMobile]);

    // Handle Google Maps Location Detection
    const handleDetectLocation = () => {
        if (!navigator.geolocation) {
            toast.error("Geolocation is not supported by your browser");
            return;
        }

        setIsDetecting(true);
        toast.loading("Detecting location...", { id: 'detect-location' });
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

                        setShippingAddress(prev => {
                            const newZip = zip || prev.zip;
                            let cityToUse = detectedCity || prev.city;
                            if (!cityToUse && newZip) {
                                const villages = getVillagesForPincode(newZip);
                                if (villages.length > 0) cityToUse = villages[0];
                            }
                            return {
                                ...prev,
                                street,
                                city: cityToUse,
                                state: state || prev.state,
                                zip: newZip
                            };
                        });
                        toast.success("Location auto-detected successfully!", { id: 'detect-location' });
                    } else {
                        toast.error("Failed to parse address. Enter manually.", { id: 'detect-location' });
                    }
                } catch (error) {
                    console.error("Location detection error:", error);
                    toast.error("Error reverse-geocoding coordinates.", { id: 'detect-location' });
                } finally {
                    setIsDetecting(false);
                }
            },
            (error) => {
                setIsDetecting(false);
                toast.dismiss('detect-location');
                toast.error("Geolocation access failed or denied.");
            }
        );
    };

    // MARG ERP Product Search & Auto-complete handlers
    const parsePackSize = (packName, fallbackPack) => {
        if (Number(fallbackPack) > 1) return Number(fallbackPack);
        const str = String(packName || '').trim().toUpperCase();
        if (!str || /(ML|GM|G|KG|L|VIAL|DROP)\b/.test(str)) return 1;
        const starMatch = str.match(/\*\s*(\d+)/);
        if (starMatch) return Number(starMatch[1]) || 1;
        const tabMatch = str.match(/^(\d+)\s*(T|TAB|CAP)/);
        if (tabMatch) return Number(tabMatch[1]) || 1;
        return 1;
    };

    const formatMargExpiry = (exp) => {
        if (!exp) return '';
        const str = String(exp).trim();
        if (/^\d{8}$/.test(str)) {
            return `${str.slice(0, 4)}-${str.slice(4, 6)}-${str.slice(6, 8)}`;
        }
        const d = new Date(str);
        return isNaN(d.getTime()) ? '' : d.toISOString().split('T')[0];
    };

    const recalculateItemBilling = (itemObj) => {
        const packSize = parsePackSize(itemObj.margPackName, itemObj.margPack);
        const strips = Math.max(0, Number(itemObj.strips) || 0);
        const looseTabs = Math.max(0, Number(itemObj.looseTabs) || 0);
        const mrp = Math.max(0, Number(itemObj.mrpPerStrip) || 0);
        const dis = Math.min(100, Math.max(0, Number(itemObj.discountPercent) || 0));

        const totalQty = packSize > 1 ? (strips * packSize + looseTabs) : (strips + looseTabs);
        const stripEq = packSize > 1 ? (strips + looseTabs / packSize) : (strips + looseTabs);
        const netAmount = Number((stripEq * mrp * (1 - dis / 100)).toFixed(2));

        return {
            ...itemObj,
            margPack: packSize,
            quantity: totalQty > 0 ? totalQty : 1,
            price: itemObj.mrpPerStrip === '' ? itemObj.price : netAmount
        };
    };

    const handleAddItem = () => {
        shouldFocusLastProductRef.current = true;
        setVerifiedItems(prev => [...prev, { ...defaultItem }]);
    };

    useEffect(() => {
        if (shouldFocusLastProductRef.current) {
            shouldFocusLastProductRef.current = false;
            const lastIdx = verifiedItems.length - 1;
            productInputRefs.current[lastIdx]?.focus();
        }
    }, [verifiedItems.length]);

    useEffect(() => {
        if (searchingIndex !== null && suggestions.length > 0) {
            suggestionItemRefs.current[activeSuggestionIdx]?.scrollIntoView({ block: 'nearest' });
        }
    }, [activeSuggestionIdx, searchingIndex, suggestions.length]);

    const handleProductKeyDown = (e, index) => {
        if (searchingIndex !== index || suggestions.length === 0) return;

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActiveSuggestionIdx(prev => Math.min(prev + 1, suggestions.length - 1));
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActiveSuggestionIdx(prev => Math.max(prev - 1, 0));
        } else if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            const chosen = suggestions[activeSuggestionIdx];
            if (chosen) {
                handleSelectProduct(index, chosen);
            }
        } else if (e.key === 'Escape') {
            e.preventDefault();
            setSearchingIndex(null);
            setSuggestions([]);
        }
    };

    useEffect(() => {
        if (createdPrescription || batchPicker) return;
        if (searchingIndex !== null && suggestions.length > 0) return;

        const handleKeyDown = (e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;

            const target = e.target;
            const tagName = target?.tagName?.toLowerCase();
            if (tagName === 'textarea' || tagName === 'button' || tagName === 'a') return;
            // Trigger when inside the billing table or when no other input/select is focused
            const inBillingTable = Boolean(target?.closest?.('.marg-billing-table-wrapper'));
            const isFormControl = tagName === 'input' || tagName === 'select';
            if (isFormControl && !inBillingTable) return;

            e.preventDefault();
            handleAddItem();
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [createdPrescription, batchPicker, searchingIndex, suggestions.length]);

    const handleRemoveItem = (index) => {
        const newItems = verifiedItems.filter((_, i) => i !== index);
        setVerifiedItems(newItems.length ? newItems : [{ ...defaultItem }]);
    };

    const handleItemChange = (index, field, value) => {
        if (field === 'medicineName') {
            if (value.trim().length >= 2) {
                searchMargProducts(index, value);
            } else {
                setSuggestions([]);
                setSearchingIndex(null);
            }
        }

        setVerifiedItems(prev => {
            const newItems = [...prev];
            if (!newItems[index]) return prev;
            let updatedItem = { ...newItems[index], [field]: value };

            if (['strips', 'looseTabs', 'mrpPerStrip', 'discountPercent', 'margPackName'].includes(field)) {
                if (field === 'margPackName') {
                    updatedItem.margPack = 0; // re-parse from packName
                }
                updatedItem = recalculateItemBilling(updatedItem);
            }

            if (field === 'medicineName') {
                updatedItem.margPID = undefined;
                updatedItem.batches = [];
                updatedItem.margBatch = '';
                updatedItem.margExpiry = '';
                updatedItem.isManualAllowed = false;
            }

            newItems[index] = updatedItem;
            return newItems;
        });

        // Clear error if typing
        if (errors.includes(index)) {
            setErrors(errors.filter(e => e !== index));
        }
    };

    const handleBatchSelect = (index, batchValue) => {
        setVerifiedItems(prev => {
            const newItems = [...prev];
            const current = newItems[index];
            if (!current) return prev;
            const b = (current.batches || []).find(x => x.Batch === batchValue);
            let updatedItem = {
                ...current,
                margBatch: batchValue,
                ...(b?.Code ? { margPID: b.Code } : {}),
                ...(b?.Expiry ? { margExpiry: formatMargExpiry(b.Expiry) } : {}),
                ...(b && (b.MRP || b.RateA)
                    ? { mrpPerStrip: calcStripMrp(Number(b.MRP || b.RateA), parsePackSize(current.margPackName, current.margPack)) }
                    : {}),
                ...(b?.Discount !== undefined ? { discountPercent: b.Discount } : {}),
                ...(b?.SGST !== undefined ? { sgstPercent: b.SGST } : {}),
                ...(b?.CGST !== undefined ? { cgstPercent: b.CGST } : {}),
                ...(b ? { fulfillmentStatus: Number(b.Stock) > 0 ? 'In Stock' : 'Shortlisted' } : {})
            };
            updatedItem = recalculateItemBilling(updatedItem);
            newItems[index] = updatedItem;
            return newItems;
        });
    };

    const searchMargProducts = (index, query) => {
        setSearchingIndex(index);
        setIsSearching(true);
        if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
        
        searchTimeoutRef.current = setTimeout(async () => {
            try {
                const res = await api.get(`/marg/search-products?search=${encodeURIComponent(query)}`);
                const products = res.data.products || [];
                setSuggestions(products);
                setActiveSuggestionIdx(0);
                
                if (products.length === 0) {
                    setVerifiedItems(prev => {
                        const updated = [...prev];
                        if (updated[index]) {
                            updated[index].isManualAllowed = true;
                        }
                        return updated;
                    });
                }
            } catch (err) {
                console.error("MARG Search failed", err);
                setVerifiedItems(prev => {
                    const updated = [...prev];
                    if (updated[index]) {
                        updated[index].isManualAllowed = true;
                    }
                    return updated;
                });
            } finally {
                setIsSearching(false);
            }
        }, 300);
    };

    const handleSelectProduct = (index, product, chosenBatch = null) => {
        const packNameStr = product.packName || (product.Pack > 1 ? `1*${product.Pack} T` : String(product.Pack || '1'));
        const packSize = parsePackSize(packNameStr, product.Pack);
        const sortedBatches = sortBatchesByExpiry(product.stocks || []);

        if (chosenBatch === null && sortedBatches.length > 0) {
            setSuggestions([]);
            setSearchingIndex(null);
            setBatchPicker({ index, product, batches: sortedBatches, packSize });
            return;
        }

        const newItems = [...verifiedItems];
        const activeBatch = chosenBatch || null;
        const rawUnitMrp = Number(activeBatch?.MRP || product.mrp || product.rateA || 0);
        const mrpVal = calcStripMrp(rawUnitMrp, packSize);
        const disVal = Number(activeBatch?.Discount ?? product.discount ?? 0);
        const sgstVal = Number(activeBatch?.SGST ?? product.sgst ?? 0);
        const cgstVal = Number(activeBatch?.CGST ?? product.cgst ?? 0);
        const batchStock = activeBatch ? Number(activeBatch.Stock || 0) : Number(product.totalStock || 0);

        let selectedItem = {
            ...newItems[index],
            medicineName: product.Name,
            fulfillmentStatus: batchStock > 0 ? 'In Stock' : 'Shortlisted',
            margPID: activeBatch?.Code || product.PID,
            margPack: packSize,
            margPackName: packNameStr,
            strips: 1,
            looseTabs: 0,
            mrpPerStrip: mrpVal,
            discountPercent: disVal,
            sgstPercent: sgstVal,
            cgstPercent: cgstVal,
            batches: sortedBatches,
            margBatch: activeBatch?.Batch || '',
            margExpiry: formatMargExpiry(activeBatch?.Expiry)
        };

        selectedItem = recalculateItemBilling(selectedItem);
        newItems[index] = selectedItem;

        setVerifiedItems(newItems);
        setSuggestions([]);
        setSearchingIndex(null);
        setBatchPicker(null);
        toast.success(`Selected product: ${product.Name}${activeBatch?.Batch ? ` (${activeBatch.Batch})` : ''}`);
    };

    // Copy checkout payment link
    const handleCopyLink = () => {
        if (!createdPrescription) return;
        const url = `${window.location.origin}/checkout/${createdPrescription._id}`;
        navigator.clipboard.writeText(url);
        toast.success('Checkout link copied successfully!');
    };

    const getBatchStockOverflow = (item) => {
        if ((item.fulfillmentStatus || 'In Stock') !== 'In Stock') return null;
        if (!Array.isArray(item.batches) || item.batches.length === 0 || !item.margBatch) return null;
        const targetBatch = String(item.margBatch || '').trim();
        const selectedBatch = item.batches.find(b => String(b.Batch || '').trim() === targetBatch);
        if (!selectedBatch) return null;
        const available = Number(selectedBatch.Stock) || 0;
        const requested = Number(item.quantity) || 0;
        if (requested > available) {
            return { batch: String(selectedBatch.Batch || '').trim(), available, requested };
        }
        return null;
    };

    // Manual creation submit handler
    const handleFormSubmit = async (isDoctorRequest = false) => {
        // 1. Mobile verification
        const cleanMobile = userMobile.replace(/\D/g, '');
        if (cleanMobile.length !== 10) {
            toast.error("Please enter a valid 10-digit mobile number.");
            return;
        }

        // 2. Validate complete address fields
        if (!shippingAddress.street || !shippingAddress.city || !shippingAddress.state || !shippingAddress.zip) {
            toast.error("Complete delivery address (Street, City, State, Pin Code) is required.");
            return;
        }

        // 3. Serviceable area checks
        const userPincode = shippingAddress.zip.trim();
        if (pharmacyConfig?.acceptedPincodes && pharmacyConfig.acceptedPincodes.trim() !== '') {
            const allowedPincodes = pharmacyConfig.acceptedPincodes.split(',').map(pin => pin.trim());
            if (!allowedPincodes.includes(userPincode)) {
                const villages = pharmacyConfig?.serviceableVillages || "छापर, सांडवा, बीदासर";
                const defaultNotice = `इस शहर/गाँव में अभी सेवा उपलब्ध नहीं है, शीघ्र ही सेवा शुरू होगी, अभी यह सेवा ${villages} के लिए उपलब्ध है`;
                toast.error(pharmacyConfig?.unserviceableNotice || defaultNotice);
                return;
            }
        }

        // 4. Validate medicine items list
        const newErrors = [];
        let totalAmount = 0;
        verifiedItems.forEach((item, index) => {
            if (!item.medicineName || !item.quantity || item.price === '' || item.price === null || item.price === undefined) {
                newErrors.push(index);
            } else {
                totalAmount += Number(item.price) || 0;
            }
        });
        if (newErrors.length > 0) {
            setErrors(newErrors);
            toast.error("Please fill all details for all medicines.");
            return;
        }
        const overflowErrors = [];
        let firstOverflowMsg = '';
        verifiedItems.forEach((item, index) => {
            const overflow = getBatchStockOverflow(item);
            if (overflow) {
                overflowErrors.push(index);
                if (!firstOverflowMsg) {
                    firstOverflowMsg = `${item.medicineName}: Qty (${overflow.requested}) exceeds batch ${overflow.batch} stock (${overflow.available}). Split into another batch or Shortlist extra qty.`;
                }
            }
        });
        if (overflowErrors.length > 0) {
            setErrors(overflowErrors);
            toast.error(firstOverflowMsg);
            return;
        }
        if (isDoctorRequest && totalAmount <= 0) {
            toast.error("Total medicine amount must be greater than ₹0 before requesting Doctor permission.");
            return;
        }

        setSubmitting(true);
        try {
            const res = await api.post('/prescriptions/admin-create', {
                userMobile: cleanMobile,
                userName: userName || 'Guest User',
                shippingAddress,
                verifiedItems,
                adminNote,
                requiresDoctorConsultation: Boolean(isDoctorRequest),
                doctorId: isDoctorRequest && selectedDoctorId ? selectedDoctorId : undefined,
                courseDays: Number(courseDays) || 15,
                recipientDetails: {
                    type: recipientType,
                    patientName: recipientType === 'Other' ? patientName : (userName || 'Patient'),
                    patientPhone: recipientType === 'Other' ? patientPhone : cleanMobile
                }
            });
            setCreatedPrescription(res.data);
            if (isDoctorRequest) {
                toast.success("Consultation ticket sent to Doctor Dashboard!");
            } else {
                toast.success("Direct Sale Order created successfully!");
            }
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to generate admin order');
        } finally {
            setSubmitting(false);
        }
    };

    const resetForm = () => {
        setCreatedPrescription(null);
        setUserMobile('');
        setUserName('');
        setSavedAddresses([]);
        setSelectedAddressKey(null);
        setShippingAddress({
            street: '',
            city: '',
            state: '',
            zip: '',
            phone: '',
            altPhone: ''
        });
        setVerifiedItems([{ ...defaultItem }]);
        setErrors([]);
        setAdminNote('');
    };

    if (createdPrescription) {
        const isDocPending = createdPrescription.status === 'Doctor Approval Pending';
        const checkoutUrl = `${window.location.origin}/checkout/${createdPrescription._id}`;
        return (
            <div className="admin-order-medicine-premium">
                <header className="page-header-admin">
                    <div className="title-area">
                        <h1>{isDocPending ? 'Consultation Sent to Doctor!' : 'Order Generated Successfully!'}</h1>
                        <p>
                            {isDocPending
                                ? 'Awaiting Doctor review and endorsement before customer checkout'
                                : 'Share checkout payment link directly with the customer'}
                        </p>
                    </div>
                </header>
                <div className="glass-card-admin order-success-card">
                    <div className="success-icon-circle" style={isDocPending ? { background: '#f5f3ff', color: '#7c3aed' } : undefined}>
                        <Check size={48} />
                    </div>
                    <h2>{isDocPending ? 'Doctor Approval Pending' : 'Medicine Order generated!'}</h2>
                    <p style={{ color: '#475569', maxWidth: '600px', fontSize: '1.05rem' }}>
                        {isDocPending ? (
                            <>
                                Manual order has been created under <b>{userName || 'Guest User'}</b> ({userMobile}) and routed to the <b>Doctor Dashboard</b>.
                                Once the doctor approves, the checkout link will be sent automatically to the customer.
                            </>
                        ) : (
                            <>
                                Manual order has been successfully created under <b>{userName || 'Guest User'}</b> ({userMobile}).
                                The order defaults to a <b>Verified</b> status and is awaiting payment completion from the user.
                            </>
                        )}
                    </p>

                    {!isDocPending && (
                        <div className="checkout-link-box">
                            <span className="checkout-link-text">{checkoutUrl}</span>
                            <button className="btn-copy" onClick={handleCopyLink}>
                                <Copy size={16} /> Copy
                            </button>
                        </div>
                    )}

                    <div style={{ display: 'flex', gap: '15px', marginTop: '20px' }}>
                        {!isDocPending && (
                            <a 
                                href={checkoutUrl} 
                                target="_blank" 
                                rel="noopener noreferrer" 
                                style={{ textDecoration: 'none' }}
                            >
                                <button className="btn-copy" style={{ background: '#2563eb', padding: '12px 24px', fontSize: '0.95rem' }}>
                                    <Share2 size={16} /> Open Checkout page
                                </button>
                            </a>
                        )}
                        <button className="btn-primary-action" onClick={resetForm}>
                            Create Another Order
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="admin-order-medicine-premium">
            <header className="page-header-admin">
                <div className="title-area">
                    <h1>Manual Order Generation</h1>
                    <p>Create a pharmacy order directly on behalf of a user</p>
                </div>
            </header>

            <form onSubmit={(e) => { e.preventDefault(); handleFormSubmit(false); }} className="glass-card-admin">
                
                {/* Section 1: Customer Profile */}
                <section>
                    <div className="form-section-header">
                        <User size={18} />
                        <span>Customer Profile Identification</span>
                    </div>
                    <div className="grid-2-col">
                        <div className="input-group-premium">
                            <label>Customer Mobile Number (10 digit)</label>
                            <input 
                                type="text" 
                                value={userMobile}
                                onChange={(e) => setUserMobile(e.target.value.replace(/\D/g, '').substring(0, 10))}
                                placeholder="Enter mobile number..."
                                required
                            />
                            {userLookupLoading && <span style={{ fontSize: '0.8rem', color: '#3b82f6' }}>Looking up database records...</span>}
                            {userLookupError && <span style={{ fontSize: '0.8rem', color: '#ea580c' }}>{userLookupError}</span>}
                        </div>
                        <div className="input-group-premium">
                            <label>Customer Full Name</label>
                            <input 
                                type="text" 
                                value={userName}
                                onChange={(e) => setUserName(e.target.value)}
                                placeholder="Enter customer name..."
                                required
                            />
                        </div>
                    </div>

                    {/* Recipient Details & Course Days Row */}
                    <div className="grid-2-col" style={{ marginTop: '16px', background: '#f8fafc', padding: '14px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                        <div>
                            <label style={{ fontSize: '0.85rem', fontWeight: '600', color: '#334155', display: 'block', marginBottom: '8px' }}>Ordering For:</label>
                            <div style={{ display: 'flex', gap: '16px' }}>
                                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.9rem', cursor: 'pointer' }}>
                                    <input 
                                        type="radio" 
                                        name="recipientType" 
                                        value="Self" 
                                        checked={recipientType === 'Self'}
                                        onChange={() => setRecipientType('Self')}
                                    />
                                    Self (Caller)
                                </label>
                                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.9rem', cursor: 'pointer' }}>
                                    <input 
                                        type="radio" 
                                        name="recipientType" 
                                        value="Other" 
                                        checked={recipientType === 'Other'}
                                        onChange={() => setRecipientType('Other')}
                                    />
                                    Someone Else
                                </label>
                            </div>
                            {recipientType === 'Other' && (
                                <div style={{ display: 'flex', gap: '10px', marginTop: '10px' }}>
                                    <input 
                                        type="text" 
                                        placeholder="Patient Name" 
                                        value={patientName} 
                                        onChange={(e) => setPatientName(e.target.value)}
                                        style={{ flex: 1, padding: '8px', borderRadius: '6px', border: '1px solid #cbd5e1' }}
                                    />
                                    <input 
                                        type="text" 
                                        placeholder="Patient Phone" 
                                        value={patientPhone} 
                                        onChange={(e) => setPatientPhone(e.target.value)}
                                        style={{ flex: 1, padding: '8px', borderRadius: '6px', border: '1px solid #cbd5e1' }}
                                    />
                                </div>
                            )}
                        </div>

                        <div>
                            <label style={{ fontSize: '0.85rem', fontWeight: '600', color: '#334155', display: 'block', marginBottom: '8px' }}>
                                दवाई कितने दिन की चाहिए (Course Duration):
                            </label>
                            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                                <div style={{ position: 'relative', width: '130px' }}>
                                    <input 
                                        type="number" 
                                        min="1" 
                                        max="365"
                                        value={courseDays} 
                                        onChange={(e) => setCourseDays(e.target.value === '' ? '' : Math.max(1, parseInt(e.target.value) || 1))}
                                        placeholder="15"
                                        style={{ width: '100%', padding: '10px 35px 10px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.9rem', fontWeight: '700' }}
                                    />
                                    <span style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', fontSize: '11px', color: '#64748b', fontWeight: '600', pointerEvents: 'none' }}>दिन</span>
                                </div>
                                <div style={{ display: 'flex', gap: '6px' }}>
                                    {[7, 15, 30, 60].map(days => (
                                        <button
                                            key={days}
                                            type="button"
                                            onClick={() => setCourseDays(days)}
                                            style={{
                                                padding: '8px 12px',
                                                borderRadius: '8px',
                                                border: `1px solid ${Number(courseDays) === days ? '#10b981' : '#cbd5e1'}`,
                                                background: Number(courseDays) === days ? '#ecfdf5' : '#f8fafc',
                                                color: Number(courseDays) === days ? '#065f46' : '#475569',
                                                fontSize: '12px',
                                                fontWeight: '700',
                                                cursor: 'pointer'
                                            }}
                                        >
                                            {days} दिन
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </div>
                </section>

                {/* Section 2: Delivery Address details (2-Level Serviceability Check) */}
                <section>
                    <div className="form-section-header" style={{ justifyContent: 'space-between', display: 'flex' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <MapPin size={18} />
                            <span>Delivery Shipping Address</span>
                        </div>
                        <button 
                            type="button" 
                            className="btn-detect" 
                            onClick={handleDetectLocation}
                            disabled={isDetecting}
                        >
                            <MapPin size={14} /> {isDetecting ? "Auto Fetching..." : "Detect via Google Maps"}
                        </button>
                    </div>

                    {savedAddresses.length > 0 && (
                        <div className="saved-address-suggestions">
                            <div className="saved-address-suggestions-header">
                                <span>
                                    Saved Addresses for {userName || userMobile} ({savedAddresses.length})
                                </span>
                                <button
                                    type="button"
                                    className={`btn-new-address ${selectedAddressKey === 'new' ? 'active' : ''}`}
                                    onClick={handleEnterNewAddress}
                                >
                                    <Plus size={14} /> Enter New Address
                                </button>
                            </div>
                            <div className="saved-address-cards">
                                {savedAddresses.map((addr, idx) => {
                                    const key = addr._id || idx;
                                    const isSelected = selectedAddressKey === key;
                                    return (
                                        <button
                                            key={key}
                                            type="button"
                                            className={`saved-address-card ${isSelected ? 'selected' : ''}`}
                                            onClick={() => handleSelectSavedAddress(addr, key)}
                                        >
                                            <div className="saved-address-card-top">
                                                <span className="saved-address-label">
                                                    <MapPin size={13} /> {addr.label || `Address ${idx + 1}`}
                                                </span>
                                                {isSelected && (
                                                    <span className="saved-address-badge">
                                                        <Check size={12} /> Selected
                                                    </span>
                                                )}
                                            </div>
                                            <div className="saved-address-street">{addr.street}</div>
                                            <div className="saved-address-meta">
                                                {[addr.city, addr.state, addr.zip].filter(Boolean).join(', ')}
                                                {addr.altPhone ? ` • Alt: ${addr.altPhone}` : ''}
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    <div className="input-group-premium" style={{ marginBottom: '20px' }}>
                        <label>Street Address</label>
                        <input 
                            type="text" 
                            value={shippingAddress.street}
                            onChange={(e) => {
                                setSelectedAddressKey('new');
                                setShippingAddress({ ...shippingAddress, street: e.target.value });
                            }}
                            placeholder="Apartment, block, street, landmark details..."
                            required
                        />
                    </div>
                    <div className="grid-2-col">
                        <div className="input-group-premium">
                            <label>Pin Code <span style={{ fontSize: '11px', color: '#64748b' }}>(Level 1 Check)</span> <span style={{ color: '#ef4444' }}>*</span></label>
                            <input 
                                type="text" 
                                value={shippingAddress.zip}
                                onChange={(e) => {
                                    const val = e.target.value.replace(/\D/g, '').substring(0, 6);
                                    setSelectedAddressKey('new');
                                    setShippingAddress(prev => ({ ...prev, zip: val }));
                                    if (val.length === 6) {
                                        validateAdminZip(val);
                                    } else {
                                        setPincodeError('');
                                    }
                                }}
                                placeholder="Enter 6-digit Pincode (e.g. 331502)"
                                required
                            />
                        </div>
                        <div className="input-group-premium">
                            <label>State <span style={{ color: '#ef4444' }}>*</span></label>
                            <input 
                                type="text" 
                                value={shippingAddress.state}
                                onChange={(e) => {
                                    setSelectedAddressKey('new');
                                    setShippingAddress({ ...shippingAddress, state: e.target.value });
                                }}
                                placeholder="Enter State..."
                                required
                            />
                        </div>
                    </div>

                    {pincodeError && (
                        <div style={{ color: '#e53e3e', fontSize: '12px', marginTop: '10px', marginBottom: '15px', fontWeight: '600', background: '#fff5f5', padding: '10px 14px', borderRadius: '8px', border: '1px solid #fed7d7' }}>
                            {pincodeError}
                        </div>
                    )}

                    {/* Level 2: Dynamic Village/City Dropdown for this PIN Code */}
                    {shippingAddress.zip && !pincodeError && (
                        <div style={{ marginTop: '15px', marginBottom: '15px', background: '#f0fdf4', padding: '14px', borderRadius: '10px', border: '1px solid #bbf7d0' }}>
                            <label style={{ fontSize: '13px', fontWeight: '700', color: '#166534', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '6px' }}>
                                <Check size={16} color="#16a34a" />
                                गाँव / कस्बा चुनें (Level 2: Select Village/City for PIN {shippingAddress.zip}) <span style={{ color: '#ef4444' }}>*</span>
                            </label>
                            <select
                                value={shippingAddress.city || ''}
                                onChange={(e) => {
                                    setSelectedAddressKey('new');
                                    setShippingAddress(prev => ({ ...prev, city: e.target.value, villageName: e.target.value }));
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
                                <option value="">-- इस पिन कोड के तहत गाँव / कस्बा चुनें --</option>
                                {getVillagesForPincode(shippingAddress.zip).map((village, idx) => (
                                    <option key={idx} value={village}>{village}</option>
                                ))}
                            </select>
                            <small style={{ color: '#15803d', fontSize: '11px', marginTop: '4px', display: 'block', fontWeight: '500' }}>
                                ✓ पिन कोड स्वीकृत! कृपया डिलीवरी के लिए उपरोक्त सूची में से गाँव/शहर चुनें।
                            </small>
                        </div>
                    )}

                    <div className="input-group-premium" style={{ marginTop: '15px' }}>
                        <label>Alternate Mobile Number (Optional)</label>
                        <input 
                            type="text" 
                            value={shippingAddress.altPhone}
                            onChange={(e) => setShippingAddress({ ...shippingAddress, altPhone: e.target.value.replace(/\D/g, '').substring(0, 10) })}
                            placeholder="Enter alternative contact..."
                        />
                    </div>
                </section>

                {/* Section 3: Medicine entry list */}
                <section>
                    <div className="form-section-header">
                        <ShoppingBag size={18} />
                        <span>Medicines & Prescription Specifications</span>
                    </div>

                    <div className="admin-prescriptions-premium" style={{ background: 'none', padding: 0, minHeight: 'auto' }}>
                        <div className="marg-billing-table-wrapper">
                            <div className="marg-billing-header">
                                <div className="col-product">PRODUCT</div>
                                <div className="col-pack">PACK</div>
                                <div className="col-batch">BATCH</div>
                                <div className="col-stri">STRI</div>
                                <div className="col-tab">TAB.</div>
                                <div className="col-mrp">M.R.P./S</div>
                                <div className="col-dis">DIS1%</div>
                                <div className="col-gst">SGST%</div>
                                <div className="col-gst">CGST%</div>
                                <div className="col-amount">AMOUNT</div>
                                <div className="col-action"></div>
                            </div>

                            {verifiedItems.map((item, index) => (
                                <div key={index} className={`marg-billing-row-group ${errors.includes(index) ? 'has-error' : ''}`}>
                                    <div className="marg-billing-row">
                                        <div className="col-product" style={{ position: 'relative' }}>
                                            <input 
                                                ref={(el) => { productInputRefs.current[index] = el; }}
                                                type="text" 
                                                value={item.medicineName}
                                                onChange={(e) => handleItemChange(index, 'medicineName', e.target.value)}
                                                onKeyDown={(e) => handleProductKeyDown(e, index)}
                                                placeholder="Search MARG ERP (e.g. dolo)..."
                                                autoComplete="off"
                                                className="marg-cell-input text-left"
                                                style={{ borderColor: errors.includes(index) && !item.medicineName ? '#ef4444' : undefined }}
                                            />
                                            {searchingIndex === index && (suggestions.length > 0 || isSearching) && (
                                                <div className="marg-suggestions-dropdown" style={{ minWidth: '380px' }}>
                                                    {isSearching && <div className="suggestion-loading">Searching MARG...</div>}
                                                    {suggestions.map((p, sIdx) => (
                                                        <div 
                                                            key={p.PID} 
                                                            ref={(el) => { suggestionItemRefs.current[sIdx] = el; }}
                                                            className="suggestion-item"
                                                            onMouseEnter={() => setActiveSuggestionIdx(sIdx)}
                                                            onClick={() => handleSelectProduct(index, p)}
                                                            style={sIdx === activeSuggestionIdx ? { backgroundColor: '#a7f3d0', borderLeft: '4px solid #047857' } : undefined}
                                                        >
                                                            <div className="s-info">
                                                                <span className="s-name">{p.Name}</span>
                                                                <span className="s-meta">
                                                                    {p.Unit} | {p.packName || `${p.Pack} Pack`}
                                                                    {p.discount > 0 && (
                                                                        <span style={{ marginLeft: '6px', color: '#059669', fontWeight: '700' }}>
                                                                            • {p.discount}% OFF
                                                                        </span>
                                                                    )}
                                                                </span>
                                                            </div>
                                                            <div className="s-pricing">
                                                                <span className="s-price">₹{p.mrp || p.rateA || 0}</span>
                                                                <span className={`s-stock ${p.totalStock > 0 ? 'in' : 'out'}`}>
                                                                    {p.totalStock > 0 ? `${p.totalStock} in stock` : 'Out of Stock'}
                                                                </span>
                                                            </div>
                                                        </div>
                                                    ))}
                                                    {!isSearching && suggestions.length === 0 && (
                                                        <div className="suggestion-item no-match" style={{ padding: '12px', textAlign: 'center', color: '#ea580c', fontWeight: '600', cursor: 'pointer' }} onClick={() => {
                                                            const newItems = [...verifiedItems];
                                                            newItems[index].isManualAllowed = true;
                                                            setVerifiedItems(newItems);
                                                            setSuggestions([]);
                                                            setSearchingIndex(null);
                                                            toast.success("Manual entry unlocked for this item!");
                                                        }}>
                                                            ⚠️ No MARG products found. Click here to allow manual entry.
                                                        </div>
                                                    )}
                                                    {!isSearching && suggestions.length > 0 && (
                                                        <div className="suggestion-item custom-fallback" style={{ borderTop: '1px dashed #cbd5e1', padding: '10px', textAlign: 'center', color: '#3b82f6', fontWeight: '600', cursor: 'pointer' }} onClick={() => {
                                                            const newItems = [...verifiedItems];
                                                            newItems[index].isManualAllowed = true;
                                                            setVerifiedItems(newItems);
                                                            setSuggestions([]);
                                                            setSearchingIndex(null);
                                                            toast.success("Manual entry unlocked for this item!");
                                                        }}>
                                                            ➕ Not in list? Force unlock manual entry
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>

                                        <div className="col-pack">
                                            <input 
                                                type="text"
                                                value={item.margPackName || ''}
                                                disabled
                                                tabIndex={-1}
                                                placeholder="1*10 T"
                                                className="marg-cell-input text-center marg-cell-locked"
                                            />
                                        </div>

                                        <div className="col-batch">
                                            {item.batches && item.batches.length > 0 ? (
                                                <select 
                                                    value={item.margBatch || ''} 
                                                    onChange={(e) => handleBatchSelect(index, e.target.value)} 
                                                    className="marg-cell-input"
                                                >
                                                    <option value="">Select...</option>
                                                    {item.batches.map(b => (
                                                        <option key={b.Batch} value={b.Batch}>{b.Batch} ({b.Stock})</option>
                                                    ))}
                                                </select>
                                            ) : (
                                                <input 
                                                    type="text" 
                                                    value={item.margBatch || ''} 
                                                    disabled
                                                    tabIndex={-1}
                                                    className="marg-cell-input text-center marg-cell-locked"
                                                    placeholder="Batch"
                                                />
                                            )}
                                        </div>

                                        <div className="col-stri">
                                            <input 
                                                type="number"
                                                value={item.strips ?? 1}
                                                onChange={(e) => handleItemChange(index, 'strips', e.target.value)}
                                                onWheel={(e) => e.target.blur()}
                                                min="0"
                                                className="marg-cell-input text-right"
                                            />
                                        </div>

                                        <div className="col-tab">
                                            <input 
                                                type="number"
                                                value={item.margPack > 1 ? (item.looseTabs ?? 0) : 0}
                                                onChange={(e) => handleItemChange(index, 'looseTabs', e.target.value)}
                                                onWheel={(e) => e.target.blur()}
                                                min="0"
                                                disabled={item.margPack <= 1}
                                                tabIndex={item.margPack <= 1 ? -1 : undefined}
                                                className={`marg-cell-input text-right ${item.margPack <= 1 ? 'marg-cell-locked' : ''}`}
                                            />
                                        </div>

                                        <div className="col-mrp">
                                            <input 
                                                type="number"
                                                step="0.01"
                                                min="0"
                                                value={item.mrpPerStrip ?? ''}
                                                onChange={(e) => handleItemChange(index, 'mrpPerStrip', e.target.value)}
                                                onWheel={(e) => e.target.blur()}
                                                disabled={item.fulfillmentStatus !== 'Shortlisted'}
                                                tabIndex={item.fulfillmentStatus !== 'Shortlisted' ? -1 : undefined}
                                                placeholder="0.00"
                                                className={`marg-cell-input text-right ${item.fulfillmentStatus !== 'Shortlisted' ? 'marg-cell-locked' : ''}`}
                                            />
                                        </div>

                                        <div className="col-dis">
                                            <input 
                                                type="number"
                                                step="0.01"
                                                value={item.discountPercent ?? 0}
                                                onChange={(e) => handleItemChange(index, 'discountPercent', e.target.value)}
                                                onWheel={(e) => e.target.blur()}
                                                placeholder="0.00"
                                                min="0"
                                                max="100"
                                                className="marg-cell-input text-right"
                                            />
                                        </div>

                                        <div className="col-gst">
                                            <input 
                                                type="number"
                                                step="0.01"
                                                value={item.sgstPercent ?? 0}
                                                disabled
                                                tabIndex={-1}
                                                className="marg-cell-input text-right marg-cell-locked"
                                            />
                                        </div>

                                        <div className="col-gst">
                                            <input 
                                                type="number"
                                                step="0.01"
                                                value={item.cgstPercent ?? 0}
                                                disabled
                                                tabIndex={-1}
                                                className="marg-cell-input text-right marg-cell-locked"
                                            />
                                        </div>

                                        <div className="col-amount">
                                            <input 
                                                type="number"
                                                step="0.01"
                                                value={item.price}
                                                disabled
                                                tabIndex={-1}
                                                placeholder="0.00"
                                                className="marg-cell-input text-right amount-bold marg-cell-locked"
                                                style={{ borderColor: errors.includes(index) && (item.price === '' || item.price === null || item.price === undefined) ? '#ef4444' : undefined }}
                                            />
                                        </div>

                                        <div className="col-action">
                                            {verifiedItems.length > 1 && (
                                                <button type="button" className="btn-remove" style={{ padding: '7px' }} onClick={() => handleRemoveItem(index)}>
                                                    <Trash2 size={15} />
                                                </button>
                                            )}
                                        </div>
                                    </div>

                                    <div className="marg-billing-subrow">
                                        <div className="subrow-field">
                                            <label>Fulfillment:</label>
                                            <select 
                                                value={item.fulfillmentStatus || 'In Stock'} 
                                                onChange={(e) => handleItemChange(index, 'fulfillmentStatus', e.target.value)}
                                            >
                                                <option value="In Stock">In Stock (Pack)</option>
                                                <option value="Shortlisted">Shortlist (Wait)</option>
                                            </select>
                                        </div>
                                        {item.fulfillmentStatus === 'Shortlisted' && (
                                            <div className="subrow-field">
                                                <label>ETA (Days):</label>
                                                <input 
                                                    type="number"
                                                    value={item.estimatedArrivalDays || ''}
                                                    onChange={(e) => handleItemChange(index, 'estimatedArrivalDays', e.target.value)}
                                                    onWheel={(e) => e.target.blur()}
                                                    placeholder="Days"
                                                    min="1"
                                                    style={{ width: '65px' }}
                                                />
                                            </div>
                                        )}
                                        <div className="subrow-field">
                                            <label>Expiry:</label>
                                            <input 
                                                type="month" 
                                                value={item.margExpiry ? item.margExpiry.substring(0, 7) : ''} 
                                                disabled
                                                tabIndex={-1}
                                                style={{ backgroundColor: '#f1f5f9', color: '#0f172a', cursor: 'default' }}
                                            />
                                        </div>
                                        <div className="subrow-field">
                                            <label>Bill No (VCN):</label>
                                            <input 
                                                type="text" 
                                                value={item.margBillNo || ''} 
                                                onChange={(e) => handleItemChange(index, 'margBillNo', e.target.value)} 
                                                disabled={!item.isManualAllowed} 
                                                placeholder={(!item.isManualAllowed && !item.margPID) ? "Auto" : "Bill No"}
                                                style={{ width: '95px' }}
                                            />
                                        </div>
                                        {(() => {
                                            const overflow = getBatchStockOverflow(item);
                                            return (
                                                <div className="subrow-field" style={{ marginLeft: 'auto', color: overflow ? '#dc2626' : '#475569', fontWeight: '600', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                    <span>Total Qty: {item.quantity || 0} {item.margPack > 1 ? 'Tabs' : 'Units'}</span>
                                                    {overflow && (
                                                        <span style={{ background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', padding: '2px 7px', borderRadius: '6px', fontSize: '11px', fontWeight: '700' }}>
                                                            ⚠️ Exceeds batch stock (Avail: {overflow.available})
                                                        </span>
                                                    )}
                                                </div>
                                            );
                                        })()}
                                    </div>
                                </div>
                            ))}
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '14px', flexWrap: 'wrap', gap: '12px' }}>
                            <button type="button" className="btn-add-p" onClick={handleAddItem}>
                                <Plus size={16} /> Add another item
                            </button>
                            {(() => {
                                const totals = verifiedItems.reduce((acc, it) => {
                                    const amt = Number(it.price) || 0;
                                    const sgstR = Number(it.sgstPercent) || 0;
                                    const cgstR = Number(it.cgstPercent) || 0;
                                    const totalGstR = sgstR + cgstR;
                                    acc.amount += amt;
                                    if (totalGstR > 0 && amt > 0) {
                                        const taxable = amt / (1 + totalGstR / 100);
                                        acc.sgst += taxable * (sgstR / 100);
                                        acc.cgst += taxable * (cgstR / 100);
                                    }
                                    return acc;
                                }, { amount: 0, sgst: 0, cgst: 0 });
                                return (
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                                        {(totals.sgst > 0 || totals.cgst > 0) && (
                                            <div className="marg-gst-summary-pill">
                                                Incl. SGST: ₹{totals.sgst.toFixed(2)} + CGST: ₹{totals.cgst.toFixed(2)}
                                            </div>
                                        )}
                                        <div className="marg-grand-total-pill">
                                            <span>Total Amount:</span>
                                            <strong>₹{totals.amount.toFixed(2)}</strong>
                                        </div>
                                    </div>
                                );
                            })()}
                        </div>
                    </div>
                </section>

                {/* Section 4: Admin Note comments */}
                <section>
                    <div className="form-section-header">
                        <AlertCircle size={18} />
                        <span>Admin Comments & Specifications</span>
                    </div>
                    <div className="input-group-premium">
                        <textarea 
                            value={adminNote}
                            onChange={(e) => setAdminNote(e.target.value)}
                            placeholder="Add additional order creation comments or special handling instructions..."
                            rows="4"
                        />
                    </div>
                </section>

                <div style={{ marginTop: '14px', padding: '14px 16px', background: '#f5f3ff', border: '1px solid #ddd6fe', borderRadius: '12px' }}>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: '#5b21b6', marginBottom: '6px' }}>
                        Assign Specific Doctor (Optional — used when clicking Request Doctor Permission)
                    </label>
                    <select
                        value={selectedDoctorId}
                        onChange={(e) => setSelectedDoctorId(e.target.value)}
                        style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #c4b5fd', background: '#fff', fontSize: '13px', fontWeight: '600', color: '#1e293b' }}
                    >
                        <option value="">All Available Doctors (Shared Queue)</option>
                        {doctors.map(doc => (
                            <option key={doc._id} value={doc._id}>
                                Dr. {doc.name} ({doc.mobile})
                            </option>
                        ))}
                    </select>
                </div>

                <div className="action-footer" style={{ border: 'none', margin: '20px 0 0 0', padding: 0, position: 'static', display: 'flex', gap: '14px', flexWrap: 'wrap' }}>
                    <button 
                        type="button" 
                        className="btn-approve-p" 
                        disabled={submitting || verifiedItems.some(item => Boolean(getBatchStockOverflow(item)))}
                        onClick={() => handleFormSubmit(false)}
                        style={{
                            flex: 1,
                            minWidth: '220px',
                            height: '52px',
                            fontSize: '1rem',
                            backgroundColor: verifiedItems.some(item => Boolean(getBatchStockOverflow(item))) ? '#cbd5e1' : '#0284c7',
                            cursor: verifiedItems.some(item => Boolean(getBatchStockOverflow(item))) ? 'not-allowed' : 'pointer'
                        }}
                    >
                        <Check size={18} /> {submitting ? "Processing..." : "Create Direct Sale Order"}
                    </button>
                    <button 
                        type="button" 
                        className="btn-approve-p" 
                        disabled={submitting || verifiedItems.some(item => Boolean(getBatchStockOverflow(item))) || verifiedItems.reduce((sum, item) => sum + (item.medicineName?.trim() ? (Number(item.price) || 0) : 0), 0) <= 0}
                        onClick={() => handleFormSubmit(true)}
                        style={{
                            flex: 1,
                            minWidth: '220px',
                            height: '52px',
                            fontSize: '1rem',
                            backgroundColor: (verifiedItems.some(item => Boolean(getBatchStockOverflow(item))) || verifiedItems.reduce((sum, item) => sum + (item.medicineName?.trim() ? (Number(item.price) || 0) : 0), 0) <= 0) ? '#cbd5e1' : '#7c3aed',
                            cursor: (verifiedItems.some(item => Boolean(getBatchStockOverflow(item))) || verifiedItems.reduce((sum, item) => sum + (item.medicineName?.trim() ? (Number(item.price) || 0) : 0), 0) <= 0) ? 'not-allowed' : 'pointer'
                        }}
                    >
                        <AlertCircle size={18} /> {submitting ? "Sending..." : "Request Doctor Permission"}
                    </button>
                </div>
            </form>

            <MargBatchModal
                isOpen={Boolean(batchPicker)}
                product={batchPicker?.product}
                batches={batchPicker?.batches || []}
                packSize={batchPicker?.packSize || 1}
                onSelect={(batch) => {
                    if (batchPicker) {
                        handleSelectProduct(batchPicker.index, batchPicker.product, batch);
                    }
                }}
                onClose={() => setBatchPicker(null)}
            />
        </div>
    );
};

export default AdminOrderMedicine;
