import React, { useState, useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import api, { API_BASE_URL } from '../../services/api';
import { Check, X, Eye, Package, Truck, Search, User, Phone, Calendar, AlertCircle, Trash2, Plus, Edit2, Lock, Share2, Stethoscope, RefreshCw } from 'lucide-react';
import { useConfirm } from '../../context/ConfirmContext';
import toast from 'react-hot-toast';
import { calcStripMrp } from '../../utils/margPricing';
import MargBatchModal, { sortBatchesByExpiry } from './MargBatchModal';
import './AdminOrderMedicine.css';
import './AdminPrescriptions.css';

const AdminPrescriptions = () => {
    const { showAlert } = useConfirm();
    const [prescriptions, setPrescriptions] = useState([]);
    const [loading, setLoading] = useState(true);
    const [syncingMarg, setSyncingMarg] = useState(false);
    const [selected, setSelected] = useState(null);
    const [note, setNote] = useState('');
    const [isReadOnly, setIsReadOnly] = useState(false);
    const [imageModalSrc, setImageModalSrc] = useState(null);
    const [batchPicker, setBatchPicker] = useState(null);
    const defaultItem = {
        medicineName: '',
        dosage: '',
        frequency: '',
        time: '',
        foodRelation: '',
        intakeMethod: '',
        quantity: 1,
        price: '',
        isAvailable: true,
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
    const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(0);
    const suggestionItemRefs = useRef([]);
    const [statusFilter, setStatusFilter] = useState('Pending'); // 'Pending', 'Verified', 'All'
    const [customerSearch, setCustomerSearch] = useState('');
    const [page, setPage] = useState(1);
    const [hasMore, setHasMore] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [totalCount, setTotalCount] = useState(0);
    const [doctors, setDoctors] = useState([]);
    const [selectedDoctorId, setSelectedDoctorId] = useState('');
    const [showDoctorPicker, setShowDoctorPicker] = useState(false);
    const searchTimeoutRef = useRef(null);
    const productInputRefs = useRef([]);
    const shouldFocusLastProductRef = useRef(false);

    useEffect(() => {
        api.get('/doctor/list')
            .then(res => setDoctors(Array.isArray(res.data) ? res.data : []))
            .catch(() => {});
    }, []);

    const handleCopyLink = (prescriptionId) => {
        const url = `${window.location.origin}/checkout/${prescriptionId}`;
        navigator.clipboard.writeText(url);
        toast.success('Checkout Link Copied!');
    };

    useEffect(() => {
        const timer = setTimeout(() => {
            fetchPrescriptions();
        }, customerSearch.trim() ? 300 : 0);
        return () => clearTimeout(timer);
    }, [statusFilter, customerSearch]);

    useEffect(() => {
        const socket = io(API_BASE_URL, { withCredentials: true });
        socket.emit('join_admin_notifications');
        const refresh = () => fetchPrescriptions();
        socket.on('new_prescription_request', refresh);
        socket.on('doctor_consultation_requested', refresh);
        return () => socket.disconnect();
    }, [statusFilter]);

    useEffect(() => {
        if (selected) {
            const hasSavedItems = Array.isArray(selected.verifiedItems) && selected.verifiedItems.length > 0;
            const mappedItems = hasSavedItems
                ? selected.verifiedItems.map(i => ({
                    ...defaultItem,
                    ...i,
                    price: i.price ?? '',
                    isManualAllowed: !i.margPID
                }))
                : [{ ...defaultItem }];

            if (selected.status === 'Verified' || selected.status === 'Ordered' || selected.status === 'Rejected') {
                setIsReadOnly(true);
                setNote(selected.rejectionReason || selected.adminNote || '');
                setVerifiedItems(mappedItems);
            } else if (selected.status === 'Doctor Approval Pending') {
                setIsReadOnly(true);
                setNote(selected.adminNote || 'Doctor permission requested. Awaiting decision on Doctor Dashboard.');
                setVerifiedItems(mappedItems);
            } else {
                setIsReadOnly(false);
                setNote(selected.adminNote || '');
                setVerifiedItems(mappedItems);
            }

            // Hydrate live MARG batches for saved items so batch stock overflow checks work on reopened prescriptions
            let cancelled = false;
            const hydrateBatches = async () => {
                const itemsNeedingBatches = mappedItems
                    .map((it, idx) => ({ it, idx }))
                    .filter(({ it }) => (it.margPID || it.medicineName) && (!it.batches || it.batches.length === 0));
                if (itemsNeedingBatches.length === 0) return;

                const results = await Promise.all(
                    itemsNeedingBatches.map(async ({ it, idx }) => {
                        try {
                            const query = String(it.medicineName || '').trim();
                            if (query.length < 2) return null;
                            const res = await api.get(`/marg/search-products?search=${encodeURIComponent(query)}`);
                            const products = res.data?.products || [];
                            const match = products.find(p =>
                                (it.margPID && Number(p.PID) === Number(it.margPID)) ||
                                String(p.Name || '').trim().toLowerCase() === query.toLowerCase()
                            ) || products[0];
                            if (match && Array.isArray(match.stocks) && match.stocks.length > 0) {
                                return { idx, stocks: match.stocks };
                            }
                        } catch (_) {}
                        return null;
                    })
                );

                if (cancelled) return;
                const validUpdates = results.filter(Boolean);
                if (validUpdates.length > 0) {
                    setVerifiedItems(prev => prev.map((row, idx) => {
                        const found = validUpdates.find(u => u.idx === idx);
                        return found ? { ...row, batches: found.stocks } : row;
                    }));
                }
            };
            hydrateBatches();
            return () => { cancelled = true; };
        }
        setErrors([]);
        setShowDoctorPicker(false);
    }, [selected]);

    const handleMargIncrementalSync = async () => {
        setSyncingMarg(true);
        try {
            const res = await api.post('/marg/sync');
            toast.success(res.data?.message || 'MARG prices & stock synced!');
        } catch (error) {
            toast.error(error.response?.data?.message || 'Failed to sync MARG catalog');
        } finally {
            setSyncingMarg(false);
        }
    };

    const fetchPrescriptions = async (targetPage = 1, append = false) => {
        if (append) {
            setLoadingMore(true);
        } else {
            setLoading(true);
        }
        try {
            const searchParam = customerSearch.trim() ? `&search=${encodeURIComponent(customerSearch.trim())}` : '';
            const res = await api.get(`/prescriptions?page=${targetPage}&limit=30&status=${statusFilter}${searchParam}`);
            const allPrescriptions = res.data.prescriptions || res.data || [];
            const totalPages = Number(res.data.totalPages) || 1;
            const total = Number(res.data.total) || allPrescriptions.length;

            // Keep all statuses when viewing 'All' tab or searching; otherwise filter out 'Ordered'
            const activeQueue = (statusFilter === 'All' || customerSearch.trim())
                ? allPrescriptions
                : allPrescriptions.filter(p => p.status !== 'Ordered');

            // Check if new pending prescriptions arrived to trigger audible screen alarm
            if (!append && activeQueue.length > prescriptions.length && statusFilter === 'Pending') {
                try {
                    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
                    const osc = audioCtx.createOscillator();
                    const gain = audioCtx.createGain();
                    osc.type = 'sine';
                    osc.frequency.setValueAtTime(880, audioCtx.currentTime); // High A pitch
                    gain.gain.setValueAtTime(0.1, audioCtx.currentTime);
                    gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.8);
                    osc.connect(gain);
                    gain.connect(audioCtx.destination);
                    osc.start();
                    osc.stop(audioCtx.currentTime + 0.8);
                } catch (e) {
                    console.log('Audio alert blocked by browser policy until user interacts');
                }
            }

            setPage(targetPage);
            setTotalCount(total);
            setHasMore(targetPage < totalPages);

            if (append) {
                setPrescriptions(prev => {
                    const seen = new Set(prev.map(item => String(item._id)));
                    const next = activeQueue.filter(item => !seen.has(String(item._id)));
                    return [...prev, ...next];
                });
            } else {
                setPrescriptions(activeQueue);
            }
        } catch (err) {
            console.error(err);
        } finally {
            setLoading(false);
            setLoadingMore(false);
        }
    };

    const handleQueueScroll = (e) => {
        const el = e.currentTarget;
        if (!hasMore || loading || loadingMore) return;
        const nearBottom = el.scrollHeight > el.clientHeight && (el.scrollHeight - el.scrollTop - el.clientHeight < 80);
        const nearRight = el.scrollWidth > el.clientWidth && (el.scrollWidth - el.scrollLeft - el.clientWidth < 80);
        if (nearBottom || nearRight) {
            fetchPrescriptions(page + 1, true);
        }
    };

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
        if (!selected || isReadOnly || imageModalSrc || batchPicker) return;
        if (searchingIndex !== null && suggestions.length > 0) return;

        const handleKeyDown = (e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;

            const target = e.target;
            const tagName = target?.tagName?.toLowerCase();
            if (tagName === 'textarea' || tagName === 'button' || tagName === 'a') return;
            if (target?.closest?.('.queue-sidebar')) return;

            e.preventDefault();
            handleAddItem();
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [selected, isReadOnly, imageModalSrc, batchPicker, searchingIndex, suggestions.length]);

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
                    updatedItem.margPack = 0;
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

        // Clear error if they start typing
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
        toast.success(`Selected: ${product.Name}${activeBatch?.Batch ? ` (${activeBatch.Batch})` : ''}`);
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

    const handleVerify = async (status) => {
        if (status === 'Verified') {
            const newErrors = [];
            verifiedItems.forEach((item, index) => {
                if (!item.medicineName || !item.quantity || item.price === '' || item.price === null || item.price === undefined) {
                    newErrors.push(index);
                }
            });
            if (newErrors.length > 0) {
                setErrors(newErrors);
                toast.error("Please fill medicine name, quantity, and price for all items.");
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
        } else if (status === 'Doctor Approval Pending') {
            const validItems = verifiedItems.filter(i => i.medicineName && i.medicineName.trim() !== '');
            if (validItems.length === 0) {
                toast.error("Please select at least one medicine before requesting Doctor permission.");
                return;
            }
            const newErrors = [];
            let totalAmount = 0;
            verifiedItems.forEach((item, index) => {
                if (item.medicineName && item.medicineName.trim() !== '') {
                    const priceNum = Number(item.price);
                    const qtyNum = Number(item.quantity);
                    if (!qtyNum || qtyNum <= 0 || isNaN(priceNum) || priceNum <= 0) {
                        newErrors.push(index);
                    } else {
                        totalAmount += priceNum;
                    }
                }
            });
            if (newErrors.length > 0 || totalAmount <= 0) {
                setErrors(newErrors);
                toast.error("Please enter valid medicine quantity and price (total amount must be greater than ₹0) before requesting Doctor permission.");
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
        }
        setErrors([]);
        try {
            await api.patch(`/prescriptions/${selected._id}/verify`, {
                status,
                verifiedItems: (status === 'Verified' || status === 'Doctor Approval Pending') ? verifiedItems : [],
                adminNote: note,
                requiresDoctorConsultation: status === 'Doctor Approval Pending',
                doctorId: status === 'Doctor Approval Pending' && selectedDoctorId ? selectedDoctorId : undefined
            });
            toast.success(
                status === 'Doctor Approval Pending'
                    ? "Consultation ticket sent to Doctor Dashboard!"
                    : (status === 'Verified' ? "Prescription verified & User notified!" : "Prescription marked as Rejected")
            );
            setSelected(null);
            setShowDoctorPicker(false);
            setSelectedDoctorId('');
            setVerifiedItems([{ ...defaultItem }]);
            setNote('');
            fetchPrescriptions();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Verification failed');
        }
    };

    return (
        <div className="admin-prescriptions-premium">
            <header className="page-header-admin">
                <div className="title-area">
                    <h4>Prescription Verification</h4>
                    
                </div>
                <div className="stats-pills" style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <button
                        type="button"
                        onClick={handleMargIncrementalSync}
                        disabled={syncingMarg}
                        title="Fetches only updated products/prices since the last MARG sync"
                        style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            background: '#0f766e',
                            color: '#fff',
                            border: 'none',
                            borderRadius: '10px',
                            padding: '7px 12px',
                            fontSize: '12px',
                            fontWeight: '700',
                            cursor: syncingMarg ? 'not-allowed' : 'pointer',
                            opacity: syncingMarg ? 0.75 : 1,
                            boxShadow: '0 2px 6px rgba(15, 118, 110, 0.2)'
                        }}
                    >
                        <RefreshCw size={14} className={syncingMarg ? 'spin' : ''} />
                        {syncingMarg ? 'Syncing...' : 'Sync with marg'}
                    </button>
                    <div className="stat-pill">
                        <span className="count">{totalCount || prescriptions.length}</span>
                        <span className="lbl">{statusFilter} Queue</span>
                    </div>
                </div>
            </header>

            <div className="admin-flex-container">
                {/* List Column */}
                <aside className="queue-sidebar">
                    <div className="sidebar-header">
                        <Search size={16} />
                        <input
                            type="text"
                            placeholder="Search name, mobile or ID (#5F58CFBD)..."
                            value={customerSearch}
                            onChange={(e) => setCustomerSearch(e.target.value)}
                        />
                    </div>

                    {/* Status Tabs */}
                    <div className="status-tabs-container">
                        {[
                            { label: 'Pending', value: 'Pending' },
                            { label: 'Doctor Pending', value: 'Doctor Approval Pending' },
                            { label: 'Verified', value: 'Verified' },
                            { label: 'All', value: 'All' }
                        ].map(tab => (
                            <button
                                key={tab.value}
                                className={`status-tab ${statusFilter === tab.value ? 'active' : ''}`}
                                onClick={() => setStatusFilter(tab.value)}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>
                    
                    <div className="queue-list" onScroll={handleQueueScroll}>
                        {loading ? (
                            <div className="side-loading">
                                <div className="dot-spin"></div>
                            </div>
                        ) : prescriptions.length === 0 ? (
                            <div className="empty-sidebar">
                                <Check size={40} color="#cbd5e0" />
                                <p>All caught up!</p>
                            </div>
                        ) : (() => {
                            const filteredPrescriptions = prescriptions.filter(p => {
                                if (!customerSearch.trim()) return true;
                                const q = customerSearch.toLowerCase().trim();
                                const cleanQ = q.replace(/^#/, '');
                                const customerName = (p.user?.name || p.guestName || p.recipientDetails?.patientName || '').toLowerCase();
                                const customerMobile = (p.user?.mobile || p.guestMobile || p.recipientDetails?.patientPhone || '').toLowerCase();
                                const id = (p._id || '').toLowerCase();
                                return customerName.includes(q) || customerMobile.includes(q) || id.includes(cleanQ);
                            });

                            if (filteredPrescriptions.length === 0) {
                                return (
                                    <div className="empty-sidebar">
                                        <AlertCircle size={32} color="#94a3b8" />
                                        <p style={{ marginTop: '8px' }}>No matches found</p>
                                    </div>
                                );
                            }

                            return (
                                <>
                                    {filteredPrescriptions.map(p => (
                                <div key={p._id} className={`queue-card ${selected?._id === p._id ? 'active' : ''}`} onClick={() => setSelected(p)}>
                                    <div className="thumb">
                                        {p.image ? (
                                            <img src={p.image} alt="Presc" />
                                        ) : (
                                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', background: '#eff6ff' }}>
                                                <Package size={20} color="#2563eb" />
                                            </div>
                                        )}
                                    </div>
                                    <div className="meta">
                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', marginBottom: '2px' }}>
                                            <h4 style={{ margin: 0 }}>{p.user?.name || p.guestName || 'Guest User'}</h4>
                                            <span style={{ fontSize: '10px', fontWeight: '800', color: '#475569', background: '#f1f5f9', padding: '1px 6px', borderRadius: '6px', fontFamily: 'monospace' }}>
                                                #{String(p._id).slice(-8).toUpperCase()}
                                            </span>
                                        </div>
                                        {p.orderSource === 'Created by Medical/Admin' && (
                                            <div style={{
                                                fontSize: '10px',
                                                color: '#1d4ed8',
                                                backgroundColor: '#eff6ff',
                                                padding: '1px 6px',
                                                borderRadius: '8px',
                                                fontWeight: '600',
                                                width: 'fit-content',
                                                marginBottom: '3px'
                                            }}>
                                                Created by Medical/Admin
                                            </div>
                                        )}
                                        <span>{new Date(p.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span>
                                        <div style={{
                                            fontSize: '0.75rem', 
                                            marginTop: '4px', 
                                            fontWeight: '600',
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '4px',
                                            color: p.status === 'Pending' 
                                                ? '#eab308' 
                                                : (p.status === 'Doctor Approval Pending' ? '#7c3aed' : (p.status === 'Rejected' ? '#ef4444' : '#10b981'))
                                        }}>
                                            {p.status === 'Doctor Approval Pending' && <Stethoscope size={12} />}
                                            {p.status}
                                        </div>
                                    </div>
                                    <div className="action-buttons">
                                        <button
                                            className="btn-icon view"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setSelected(p);
                                                window.dispatchEvent(new CustomEvent('admin:collapse-sidebar', { detail: { collapsed: true } }));
                                            }}
                                        >
                                            <Eye size={18} />
                                        </button>
                                        {p.status === 'Verified' && (
                                            <button 
                                                className="btn-icon share" 
                                                onClick={(e) => { e.stopPropagation(); handleCopyLink(p._id); }}
                                                title="Copy Payment Link"
                                                style={{ color: '#10b981' }}
                                            >
                                                <Share2 size={18} />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ))}
                                    {loadingMore && (
                                        <div style={{ padding: '12px', textAlign: 'center', fontSize: '12px', color: '#64748b', fontWeight: '600' }}>
                                            Loading more...
                                        </div>
                                    )}
                                    {!loadingMore && hasMore && (
                                        <button
                                            type="button"
                                            onClick={() => fetchPrescriptions(page + 1, true)}
                                            style={{ width: '100%', padding: '10px', border: 'none', background: '#f8fafc', color: '#2563eb', fontSize: '12px', fontWeight: '700', cursor: 'pointer', borderRadius: '8px', marginTop: '6px' }}
                                        >
                                            Load more ({prescriptions.length} / {totalCount})
                                        </button>
                                    )}
                                    {!hasMore && filteredPrescriptions.length > 0 && (
                                        <div style={{ padding: '10px', textAlign: 'center', fontSize: '11px', color: '#94a3b8' }}>
                                            Showing all {filteredPrescriptions.length} items
                                        </div>
                                    )}
                                </>
                            );
                        })()}
                    </div>
                </aside>
                <div className="admin-v-divider"></div>
                {/* Verification Desktop */}
                <main className="verification-master">
                    {selected ? (
                        <div className="master-inner glass-card-admin">
                            <div className="master-header">
                                <div className="user-short">
                                    <div className="user-avatar">
                                        <User size={20} />
                                    </div>
                                    <div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                            <h3 style={{ margin: 0 }}>{selected.user?.name || selected.guestName || 'Guest User'}</h3>
                                            <span style={{ fontSize: '11px', fontWeight: '800', color: '#1d4ed8', background: '#eff6ff', border: '1px solid #bfdbfe', padding: '2px 8px', borderRadius: '8px', fontFamily: 'monospace' }}>
                                                ID: #{String(selected._id).slice(-8).toUpperCase()}
                                            </span>
                                        </div>
                                        <div className="user-sub">
                                            <span><Phone size={12} /> {selected.user?.mobile || selected.guestMobile}</span>
                                            <span className="sep">•</span>
                                            <span><Calendar size={12} /> {new Date(selected.createdAt).toLocaleString()}</span>
                                            {['Created by Medical/Admin', 'Phone Call Intake'].includes(selected.orderSource) && (
                                                <span style={{
                                                    fontSize: '11px',
                                                    color: '#1d4ed8',
                                                    backgroundColor: '#eff6ff',
                                                    padding: '2px 8px',
                                                    borderRadius: '12px',
                                                    fontWeight: '600',
                                                    marginLeft: '10px',
                                                    display: 'inline-block'
                                                }}>
                                                    {selected.orderSource}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                </div>
                                <button className="btn-close-p" onClick={() => setSelected(null)}>✕</button>
                            </div>

                            {selected.doctorConsultation?.required && (
                                <div style={{
                                    margin: '0 0 16px 0',
                                    padding: '12px 16px',
                                    borderRadius: '12px',
                                    border: `1px solid ${selected.doctorConsultation.status === 'Approved' ? '#86efac' : selected.doctorConsultation.status === 'Rejected' ? '#fca5a5' : '#ddd6fe'}`,
                                    background: selected.doctorConsultation.status === 'Approved' ? '#f0fdf4' : selected.doctorConsultation.status === 'Rejected' ? '#fef2f2' : '#f5f3ff',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '4px',
                                    fontSize: '13px'
                                }}>
                                    <div style={{ fontWeight: '800', color: '#1e293b', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                        <Stethoscope size={16} color="#7c3aed" />
                                        Doctor Consultation: {selected.doctorConsultation.status || 'Pending'}
                                    </div>
                                    <div>
                                        <strong>Doctor:</strong>{' '}
                                        {selected.doctorConsultation.doctorId?.name
                                            ? `Dr. ${selected.doctorConsultation.doctorId.name}`
                                            : 'All Available Doctors (Unassigned)'}
                                    </div>
                                    {selected.doctorConsultation.notes && (
                                        <div><strong>Doctor Notes:</strong> {selected.doctorConsultation.notes}</div>
                                    )}
                                    {selected.doctorConsultation.decidedAt && (
                                        <div style={{ fontSize: '12px', color: '#475569' }}>
                                            <strong>Decided At:</strong> {new Date(selected.doctorConsultation.decidedAt).toLocaleString()}
                                        </div>
                                    )}
                                    {selected.doctorConsultation.status === 'Approved' && (
                                        <div style={{ marginTop: '6px' }}>
                                            <button
                                                type="button"
                                                onClick={async () => {
                                                    try {
                                                        const res = await api.get(`/doctor/consultations/${selected._id}/pdf`, { responseType: 'blob' });
                                                        const blobUrl = window.URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
                                                        window.open(blobUrl, '_blank', 'noopener,noreferrer');
                                                    } catch (err) {
                                                        toast.error(err.response?.data?.message || 'Failed to download Doctor Prescription PDF');
                                                    }
                                                }}
                                                style={{ background: '#4f46e5', color: '#fff', border: 'none', padding: '7px 12px', borderRadius: '8px', cursor: 'pointer', fontWeight: 700, fontSize: '12px' }}
                                            >
                                                Download Doctor Prescription PDF
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}

                            <div className={`master-grid ${selected.image ? 'has-image' : 'no-image'}`}>
                                {/* Left: Sticky/Scrollable Prescription Image(s) */}
                                {(selected.images?.length > 0 || selected.image) && (
                                    <div className="image-view-pane" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
                                        {(selected.images?.length > 0 ? selected.images : [selected.image]).map((imgUrl, imgIdx) => (
                                            <div key={imgIdx} className="img-wrapper" onClick={() => setImageModalSrc(imgUrl)}>
                                                <img src={imgUrl} alt={`Prescription ${imgIdx + 1}`} />
                                                <div className="zoom-overlay">
                                                    <Search size={24} />
                                                    <span>Click to Zoom</span>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}

                                {/* Right: Verification Form */}
                                <div className="form-view-pane">
                                    {/* Doctor Approval Pending Banner */}
                                    {selected.status === 'Doctor Approval Pending' && (
                                        <div style={{
                                            background: '#f5f3ff',
                                            border: '1.5px solid #c4b5fd',
                                            borderRadius: '12px',
                                            padding: '14px 18px',
                                            marginBottom: '20px',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            gap: '12px'
                                        }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                <Stethoscope size={24} color="#7c3aed" />
                                                <div>
                                                    <strong style={{ color: '#5b21b6', fontSize: '14px', display: 'block' }}>
                                                        Doctor Permission Requested (चिकित्सक परामर्श लंबित)
                                                    </strong>
                                                    <span style={{ fontSize: '12px', color: '#6d28d9' }}>
                                                        {selected.adminNote || 'This prescription has been sent to the Doctor Dashboard for clinical review and approval.'}
                                                    </span>
                                                </div>
                                            </div>
                                            <span style={{
                                                background: '#7c3aed',
                                                color: '#fff',
                                                fontSize: '11px',
                                                fontWeight: '700',
                                                padding: '4px 10px',
                                                borderRadius: '20px',
                                                textTransform: 'uppercase',
                                                whiteSpace: 'nowrap'
                                            }}>
                                                Dr. Consultation Pending
                                            </span>
                                        </div>
                                    )}

                                    {!selected.image && (
                                        <div style={{ textAlign: 'center', padding: '14px 0', color: '#64748b', background: '#f8fafc', borderRadius: '10px', border: '1px dashed #cbd5e1' }}>
                                            <Package size={32} style={{ opacity: 0.4, margin: '0 auto 6px' }} />
                                            <p style={{ margin: 0, fontSize: '13px' }}>No prescription image uploaded. Manually generated order.</p>
                                        </div>
                                    )}

                                    {(selected.notes || (selected.faqAnswers && selected.faqAnswers.length > 0) || selected.needAllMedicines || selected.courseDays) && (
                                        <section className="form-section" style={{ background: '#f8fafc', padding: '15px', borderRadius: '12px', border: '1px solid #e2e8f0', marginBottom: '20px' }}>
                                            <div className="sec-title" style={{ marginBottom: '10px' }}>
                                                <AlertCircle size={18} color="#3b82f6" />
                                                <h4 style={{ color: '#1e293b', margin: 0 }}>Patient Information & Order Preferences</h4>
                                            </div>

                                            {/* Order Preferences (दवाई चयन & कोर्स अवधि) */}
                                            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '12px' }}>
                                                <div style={{ background: '#fff', padding: '10px 14px', borderRadius: '8px', border: '1px solid #e2e8f0', flex: 1, minWidth: '220px' }}>
                                                    <div style={{ fontSize: '11px', color: '#64748b', fontWeight: '700', textTransform: 'uppercase' }}>Preference:</div>
                                                    <div style={{ fontSize: '14px', fontWeight: '700', marginTop: '4px', color: selected.needAllMedicines === 'PARTIAL' ? '#d97706' : '#2563eb' }}>
                                                        {selected.needAllMedicines === 'PARTIAL'
                                                            ? '⚠️ कुछ दवाई चाहिए (Notes में लिखे अनुसार)'
                                                            : ' All Medicines'}
                                                    </div>
                                                </div>
                                                {selected.courseDays && (
                                                    <div style={{ background: '#fff', padding: '10px 14px', borderRadius: '8px', border: '1px solid #e2e8f0', flex: 1, minWidth: '160px' }}>
                                                        <div style={{ fontSize: '11px', color: '#64748b', fontWeight: '700', textTransform: 'uppercase' }}>Course Duration:</div>
                                                        <div style={{ fontSize: '14px', fontWeight: '700', marginTop: '4px', color: '#059669' }}>
                                                            {selected.courseDays} दिन का कोर्स
                                                        </div>
                                                    </div>
                                                )}
                                                {selected.deliveryMode && (
                                                    <div style={{ background: '#fff', padding: '10px 14px', borderRadius: '8px', border: '1px solid #e2e8f0', flex: 1, minWidth: '180px' }}>
                                                        <div style={{ fontSize: '11px', color: '#64748b', fontWeight: '700', textTransform: 'uppercase' }}>Delivery Mode:</div>
                                                        <div style={{ fontSize: '14px', fontWeight: '700', marginTop: '4px', color: '#2563eb' }}>
                                                            {selected.deliveryMode}
                                                        </div>
                                                    </div>
                                                )}
                                                {selected.rghsTid?.isRghsTid && (
                                                    <div style={{ background: '#f5f3ff', padding: '10px 14px', borderRadius: '8px', border: '1.5px solid #c4b5fd', flex: 1, minWidth: '210px' }}>
                                                        <div style={{ fontSize: '11px', color: '#6d28d9', fontWeight: '800', textTransform: 'uppercase' }}>RGHS TID Benefit (सरकारी कर्मचारी):</div>
                                                        <div style={{ fontSize: '14px', fontWeight: '800', marginTop: '4px', color: '#4c1d95' }}>
                                                            TID ID: {selected.rghsTid.tidNumber || 'N/A'} (Medicine ₹0)
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                            {selected.faqAnswers && selected.faqAnswers.length > 0 && (
                                                <div style={{ marginBottom: selected.notes ? '15px' : '0' }}>
                                                    {selected.faqAnswers.map((faq, idx) => (
                                                        <div key={idx} style={{ marginBottom: '8px', background: '#fff', padding: '10px', borderRadius: '8px', border: '1px solid #f1f5f9' }}>
                                                            <div style={{ fontSize: '12px', color: '#64748b', fontWeight: '600' }}>Q: {faq.question}</div>
                                                            <div style={{ fontSize: '14px', color: '#0f172a', marginTop: '2px' }}>A: {faq.answer}</div>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                            {selected.notes && (
                                                <div style={{ background: '#fff', padding: '10px', borderRadius: '8px', border: '1px solid #f1f5f9' }}>
                                                    <div style={{ fontSize: '12px', color: '#64748b', fontWeight: '600', marginBottom: '4px' }}>Additional Notes:</div>
                                                    <div style={{ fontSize: '14px', color: '#0f172a', whiteSpace: 'pre-wrap' }}>{selected.notes}</div>
                                                </div>
                                            )}
                                        </section>
                                    )}

                                    <section className="form-section">
                                        <div className="sec-title" style={{justifyContent: 'space-between'}}>
                                            <div style={{display:'flex', alignItems:'center', gap:'10px'}}>
                                                <Package size={18} />
                                                <h4>Identified Medicines {isReadOnly && <span style={{fontSize:'0.8rem', background:'#e2e8f0', padding:'2px 8px', borderRadius:'10px', marginLeft:'10px'}}><Lock size={12}/> Locked</span>}</h4>
                                            </div>
                                            {isReadOnly && (
                                                <button onClick={() => setIsReadOnly(false)} style={{background:'none', border:'1px solid #cbd5e0', padding:'4px 12px', borderRadius:'8px', cursor:'pointer', display:'flex', gap:'5px', alignItems:'center'}}>
                                                    <Edit2 size={14}/> Edit
                                                </button>
                                            )}
                                        </div>
                                        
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
                                                                disabled={isReadOnly}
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
                                                                    disabled={isReadOnly}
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
                                                                disabled={isReadOnly}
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
                                                                disabled={isReadOnly || item.margPack <= 1}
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
                                                                disabled={isReadOnly}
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
                                                            {!isReadOnly && verifiedItems.length > 1 && (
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
                                                                disabled={isReadOnly}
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
                                                                    disabled={isReadOnly}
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
                                                                disabled={isReadOnly || (!item.isManualAllowed)} 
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
                                            {!isReadOnly ? (
                                                <button type="button" className="btn-add-p" onClick={handleAddItem}>
                                                    <Plus size={16} /> Add another item
                                                </button>
                                            ) : <div />}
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
                                    </section>

                                    <section className="form-section">
                                        <div className="sec-title">
                                            <AlertCircle size={18} />
                                            <h4>Admin Comments</h4>
                                        </div>
                                        <textarea 
                                            className="admin-textarea"
                                            placeholder="Add instructions or reason for rejection..."
                                            value={note}
                                            onChange={(e) => setNote(e.target.value)}
                                            disabled={isReadOnly}
                                        ></textarea>
                                    </section>

                                    {!isReadOnly && (
                                        <div className="action-footer" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                            {showDoctorPicker && (
                                                <div style={{ padding: '14px', background: '#f5f3ff', border: '1.5px solid #c4b5fd', borderRadius: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                                    <label style={{ display: 'block', fontSize: '12.5px', fontWeight: '800', color: '#5b21b6' }}>
                                                        Select Doctor to Request Permission
                                                    </label>
                                                    <select
                                                        value={selectedDoctorId}
                                                        onChange={(e) => setSelectedDoctorId(e.target.value)}
                                                        style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid #c4b5fd', background: '#fff', fontSize: '13px', fontWeight: '600', color: '#1e293b' }}
                                                    >
                                                        <option value="">All Available Doctors (Shared Queue)</option>
                                                        {doctors.map(doc => (
                                                            <option key={doc._id} value={doc._id}>
                                                                Dr. {doc.name} ({doc.mobile})
                                                            </option>
                                                        ))}
                                                    </select>
                                                    <div style={{ background: '#fff', border: '1px solid #ddd6fe', borderRadius: '8px', padding: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                                        <div style={{ fontSize: '12px', fontWeight: '800', color: '#4c1d95' }}>
                                                            Set Dose for Prescription PDF (Optional):
                                                        </div>
                                                        {verifiedItems.map((it, mIdx) => it.medicineName?.trim() ? (
                                                            <div key={mIdx} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', borderBottom: '1px dashed #e2e8f0', paddingBottom: '6px' }}>
                                                                <span style={{ fontSize: '12px', fontWeight: '700', color: '#1e293b', flex: 1, minWidth: '140px' }}>
                                                                    {it.medicineName}
                                                                </span>
                                                                <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                                                                    {['OD', 'BD', 'HS', 'TDS'].map(doseOpt => {
                                                                        const active = (it.dosage || '').toUpperCase() === doseOpt;
                                                                        return (
                                                                            <button
                                                                                key={doseOpt}
                                                                                type="button"
                                                                                onClick={() => handleItemChange(mIdx, 'dosage', active ? '' : doseOpt)}
                                                                                style={{
                                                                                    padding: '4px 9px',
                                                                                    borderRadius: '6px',
                                                                                    border: active ? '1.5px solid #0d9488' : '1px solid #cbd5e1',
                                                                                    background: active ? '#ccfbf1' : '#f8fafc',
                                                                                    color: active ? '#0f766e' : '#475569',
                                                                                    fontSize: '11px',
                                                                                    fontWeight: '800',
                                                                                    cursor: 'pointer'
                                                                                }}
                                                                            >
                                                                                {doseOpt}
                                                                            </button>
                                                                        );
                                                                    })}
                                                                </div>
                                                            </div>
                                                        ) : null)}
                                                    </div>
                                                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                                                        <button
                                                            type="button"
                                                            onClick={() => setShowDoctorPicker(false)}
                                                            style={{ padding: '8px 14px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff', color: '#334155', fontWeight: '600', fontSize: '13px', cursor: 'pointer' }}
                                                        >
                                                            Cancel
                                                        </button>
                                                        <button
                                                            type="button"
                                                            disabled={verifiedItems.some(item => Boolean(getBatchStockOverflow(item)))}
                                                            onClick={() => handleVerify('Doctor Approval Pending')}
                                                            style={{
                                                                padding: '8px 16px',
                                                                borderRadius: '8px',
                                                                border: 'none',
                                                                background: verifiedItems.some(item => Boolean(getBatchStockOverflow(item))) ? '#cbd5e1' : '#7c3aed',
                                                                color: '#fff',
                                                                fontWeight: '700',
                                                                fontSize: '13px',
                                                                cursor: verifiedItems.some(item => Boolean(getBatchStockOverflow(item))) ? 'not-allowed' : 'pointer',
                                                                display: 'flex',
                                                                alignItems: 'center',
                                                                gap: '6px'
                                                            }}
                                                        >
                                                            <Stethoscope size={15} /> Confirm &amp; Send to Doctor
                                                        </button>
                                                    </div>
                                                </div>
                                            )}
                                            <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                                            <button 
                                                type="button" 
                                                className="btn-reject-p" 
                                                onClick={() => handleVerify('Rejected')}
                                                style={{ flex: 1, minWidth: '110px' }}
                                            >
                                                <X size={18} /> Reject
                                            </button>
                                            <button 
                                                type="button" 
                                                className="btn-approve-p" 
                                                disabled={verifiedItems.some(item => Boolean(getBatchStockOverflow(item))) || verifiedItems.reduce((sum, item) => sum + (item.medicineName?.trim() ? (Number(item.price) || 0) : 0), 0) <= 0}
                                                onClick={() => setShowDoctorPicker(true)}
                                                style={{ 
                                                    flex: 1.5, 
                                                    minWidth: '220px', 
                                                    backgroundColor: (verifiedItems.some(item => Boolean(getBatchStockOverflow(item))) || verifiedItems.reduce((sum, item) => sum + (item.medicineName?.trim() ? (Number(item.price) || 0) : 0), 0) <= 0) ? '#cbd5e1' : '#7c3aed', 
                                                    borderColor: (verifiedItems.some(item => Boolean(getBatchStockOverflow(item))) || verifiedItems.reduce((sum, item) => sum + (item.medicineName?.trim() ? (Number(item.price) || 0) : 0), 0) <= 0) ? '#94a3b8' : '#6d28d9',
                                                    color: '#ffffff',
                                                    cursor: (verifiedItems.some(item => Boolean(getBatchStockOverflow(item))) || verifiedItems.reduce((sum, item) => sum + (item.medicineName?.trim() ? (Number(item.price) || 0) : 0), 0) <= 0) ? 'not-allowed' : 'pointer',
                                                    boxShadow: (verifiedItems.some(item => Boolean(getBatchStockOverflow(item))) || verifiedItems.reduce((sum, item) => sum + (item.medicineName?.trim() ? (Number(item.price) || 0) : 0), 0) <= 0) ? 'none' : '0 8px 16px rgba(124, 58, 237, 0.25)' 
                                                }}
                                            >
                                                <Stethoscope size={18} /> Request Doctor Permission
                                            </button>
                                            <button 
                                                type="button" 
                                                className="btn-approve-p" 
                                                disabled={verifiedItems.some(item => Boolean(getBatchStockOverflow(item)))}
                                                onClick={() => handleVerify('Verified')}
                                                style={{
                                                    flex: 1.5,
                                                    minWidth: '190px',
                                                    backgroundColor: verifiedItems.some(item => Boolean(getBatchStockOverflow(item))) ? '#cbd5e1' : undefined,
                                                    borderColor: verifiedItems.some(item => Boolean(getBatchStockOverflow(item))) ? '#94a3b8' : undefined,
                                                    cursor: verifiedItems.some(item => Boolean(getBatchStockOverflow(item))) ? 'not-allowed' : 'pointer',
                                                    boxShadow: verifiedItems.some(item => Boolean(getBatchStockOverflow(item))) ? 'none' : undefined
                                                }}
                                            >
                                                <Check size={18} /> Approve & notify User
                                            </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div className="no-selection-master">
                            <div className="empty-illust">
                                <Search size={64} strokeWidth={1} />
                            </div>
                            <h2>Please Select an Order</h2>
                            <p>Pick a prescription from the left sidebar to start verification.</p>
                        </div>
                    )}
                </main>
            </div>

            {/* Image Viewer Modal */}
            {imageModalSrc && (
                <div className="image-viewer-modal-overlay" onClick={() => setImageModalSrc(null)}>
                    <div className="image-viewer-modal-card" onClick={(e) => e.stopPropagation()}>
                        <button className="btn-close-viewer" onClick={() => setImageModalSrc(null)}>
                            <X size={24} color="white" />
                        </button>
                        <img src={imageModalSrc} alt="Full Prescription View" />
                    </div>
                </div>
            )}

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

export default AdminPrescriptions;
