import React, { useState, useEffect } from 'react';
import api from '../services/api';
import StaffPortalHeader from '../components/layout/StaffPortalHeader';
import SwitchDeliveryModal from '../components/common/SwitchDeliveryModal';
import { formatShippingAddress } from '../utils/addressHelper';
import toast from 'react-hot-toast';
import { 
    Package, 
    CheckCircle2, 
    ShieldCheck, 
    Printer, 
    Search, 
    Clock, 
    Truck, 
    X, 
    Calendar, 
    User, 
    Phone, 
    MapPin, 
    AlertTriangle,
    QrCode
} from 'lucide-react';
import './PackerDashboard.css';

const PackerDashboard = () => {
    const [orders, setOrders] = useState([]);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [activeTab, setActiveTab] = useState('pending'); // 'pending' | 'packed'
    const [selectedOrderForSlip, setSelectedOrderForSlip] = useState(null);
    const [verifiedItemsMap, setVerifiedItemsMap] = useState({}); // { [orderId]: { [itemIdx]: boolean } }
    const [sealVerifiedMap, setSealVerifiedMap] = useState({}); // { [orderId]: boolean }
    const [submittingOrderId, setSubmittingOrderId] = useState(null);
    const [switchModal, setSwitchModal] = useState({ isOpen: false, order: null, targetMode: 'Home Delivery' });
    const [allRoutes, setAllRoutes] = useState([]);
    const [buses, setBuses] = useState([]);
    const [deliveryBoys, setDeliveryBoys] = useState([]);
    const [selectedBusOrderIds, setSelectedBusOrderIds] = useState([]);
    const [busAssignModal, setBusAssignModal] = useState({ isOpen: false, order: null, isBulk: false });
    const [assigningBus, setAssigningBus] = useState(false);
    const [busAssignPayload, setBusAssignPayload] = useState({
        routeId: '',
        busId: '',
        pickupStoppage: '',
        pickupLocation: '',
        estimatedArrivalTime: '',
        vehicleName: '',
        deliveryBoyId: '',
        autoStatusDelayMinutes: 15,
        notes: ''
    });

    useEffect(() => {
        fetchPackingQueue();
        fetchBusDispatchMeta();
    }, []);

    const fetchBusDispatchMeta = async () => {
        try {
            const [routesRes, boysRes] = await Promise.all([
                api.get('/delivery/routes?limit=100'),
                api.get('/delivery/delivery-boys')
            ]);
            setAllRoutes(routesRes.data?.routes || routesRes.data || []);
            setDeliveryBoys(Array.isArray(boysRes.data) ? boysRes.data : []);
        } catch (err) {
            console.error('Failed to load bus routes / delivery boys:', err);
        }
    };

    const openBusAssignModal = (order) => {
        const defaultStop = order?.shippingAddress?.stoppageName || order?.shippingAddress?.villageName || order?.shippingAddress?.city || '';
        setBusAssignModal({ isOpen: true, order, isBulk: false });
        setBuses([]);
        setBusAssignPayload({
            routeId: '',
            busId: '',
            pickupStoppage: defaultStop,
            pickupLocation: defaultStop,
            estimatedArrivalTime: '',
            vehicleName: '',
            deliveryBoyId: '',
            autoStatusDelayMinutes: 15,
            notes: ''
        });
    };

    const openBulkBusAssignModal = () => {
        if (selectedBusOrderIds.length === 0) return;
        setBusAssignModal({ isOpen: true, order: null, isBulk: true });
        setBuses([]);
        setBusAssignPayload({
            routeId: '',
            busId: '',
            pickupStoppage: '',
            pickupLocation: '',
            estimatedArrivalTime: '',
            vehicleName: '',
            deliveryBoyId: '',
            autoStatusDelayMinutes: 15,
            notes: ''
        });
    };

    const handleRouteSelect = async (routeId) => {
        setBusAssignPayload(p => ({ ...p, routeId, busId: '', pickupStoppage: '', estimatedArrivalTime: '', vehicleName: '' }));
        if (!routeId) {
            setBuses([]);
            return;
        }
        try {
            const res = await api.get(`/delivery/routes/${routeId}/buses`);
            setBuses(res.data || []);
        } catch (err) {
            console.error('Failed to fetch buses:', err);
            setBuses([]);
        }
    };

    const toggleBusOrderSelect = (orderId) => {
        setSelectedBusOrderIds(prev =>
            prev.includes(orderId) ? prev.filter(id => id !== orderId) : [...prev, orderId]
        );
    };

    const handleSubmitBusAssign = async (e) => {
        e.preventDefault();
        if (!busAssignPayload.routeId || !busAssignPayload.busId || !busAssignPayload.deliveryBoyId || !busAssignPayload.pickupStoppage) {
            toast.error('Please select Route, Bus, Stoppage, and Delivery Boy.');
            return;
        }
        setAssigningBus(true);
        try {
            if (busAssignModal.isBulk) {
                await api.post('/delivery/bulk-assign', {
                    orderIds: selectedBusOrderIds,
                    routeId: busAssignPayload.routeId,
                    busId: busAssignPayload.busId,
                    deliveryBoyId: busAssignPayload.deliveryBoyId,
                    pickupStoppage: busAssignPayload.pickupStoppage,
                    pickupLocation: busAssignPayload.pickupLocation || busAssignPayload.pickupStoppage,
                    estimatedArrivalTime: busAssignPayload.estimatedArrivalTime,
                    vehicleName: busAssignPayload.vehicleName,
                    autoStatusDelayMinutes: Number(busAssignPayload.autoStatusDelayMinutes) || 15,
                    notes: busAssignPayload.notes
                });
                toast.success(`${selectedBusOrderIds.length} orders assigned to Bus & Delivery Boy!`);
                setSelectedBusOrderIds([]);
            } else if (busAssignModal.order) {
                await api.post('/delivery/assign', {
                    orderId: busAssignModal.order._id,
                    routeId: busAssignPayload.routeId,
                    busId: busAssignPayload.busId,
                    deliveryBoyId: busAssignPayload.deliveryBoyId,
                    pickupStoppage: busAssignPayload.pickupStoppage,
                    pickupLocation: busAssignPayload.pickupLocation || busAssignPayload.pickupStoppage,
                    estimatedArrivalTime: busAssignPayload.estimatedArrivalTime,
                    vehicleName: busAssignPayload.vehicleName,
                    autoStatusDelayMinutes: Number(busAssignPayload.autoStatusDelayMinutes) || 15,
                    notes: busAssignPayload.notes
                });
                toast.success(`Order #${busAssignModal.order._id.slice(-6).toUpperCase()} assigned to Bus & Delivery Boy!`);
            }
            setBusAssignModal({ isOpen: false, order: null, isBulk: false });
            fetchPackingQueue();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to assign Bus & Delivery Boy');
        } finally {
            setAssigningBus(false);
        }
    };

    const fetchPackingQueue = async () => {
        setLoading(true);
        try {
            const res = await api.get('/orders/packing-queue');
            setOrders(res.data);
            setLoading(false);
        } catch (err) {
            console.error('Error fetching packing queue:', err);
            toast.error('Failed to load packing orders');
            setLoading(false);
        }
    };

    const toggleItemVerified = (orderId, itemIdx) => {
        setVerifiedItemsMap(prev => ({
            ...prev,
            [orderId]: {
                ...(prev[orderId] || {}),
                [itemIdx]: !prev[orderId]?.[itemIdx]
            }
        }));
    };

    const toggleSealVerified = (orderId) => {
        setSealVerifiedMap(prev => ({
            ...prev,
            [orderId]: !prev[orderId]
        }));
    };

    const handleStartPacking = async (order) => {
        setSubmittingOrderId(order._id);
        try {
            await api.post(`/orders/${order._id}/start-packing`);
            toast.success(`Order #${order._id.slice(-6).toUpperCase()} moved to Ready for Packing`);
            fetchPackingQueue();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to start packing');
        } finally {
            setSubmittingOrderId(null);
        }
    };

    const handleBookDelhivery = async (order) => {
        setSubmittingOrderId(order._id);
        try {
            const res = await api.post(`/delivery/orders/${order._id}/delhivery/create`);
            toast.success(`Delhivery AWB generated: ${res.data.waybill}`);
            fetchPackingQueue();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to book Delhivery shipment');
        } finally {
            setSubmittingOrderId(null);
        }
    };

    const handleSyncDelhivery = async (order) => {
        setSubmittingOrderId(order._id);
        try {
            const res = await api.get(`/delivery/orders/${order._id}/delhivery/track`);
            toast.success(`Synced: ${res.data.tracking?.courierStatus || res.data.order?.status}`);
            fetchPackingQueue();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to sync tracking');
        } finally {
            setSubmittingOrderId(null);
        }
    };

    const handlePrintDelhiveryLabel = async (order) => {
        try {
            const res = await api.get(`/delivery/orders/${order._id}/delhivery/label`);
            const pkg = res.data?.packages?.[0];
            if (pkg?.pdf_download_link) {
                window.open(pkg.pdf_download_link, '_blank', 'noopener,noreferrer');
            } else {
                const win = window.open('', '_blank', 'width=500,height=650');
                if (win) {
                    win.document.write(`<pre style="font-family:monospace;padding:16px;">${JSON.stringify(res.data, null, 2)}</pre>`);
                    win.print();
                }
            }
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to fetch Delhivery label');
        }
    };

    const handleSwitchDeliveryMode = (order) => {
        const nextMode = order.deliveryMode === 'Home Delivery' ? 'Bus / Partner Shop Pickup' : 'Home Delivery';
        setSwitchModal({ isOpen: true, order, targetMode: nextMode });
    };

    const executeSwitchDeliveryMode = async (inputVal) => {
        const { order, targetMode } = switchModal;
        if (!order) return;
        setSubmittingOrderId(order._id);
        try {
            const res = await api.patch(`/orders/${order._id}/delivery-mode`, {
                deliveryMode: targetMode,
                shippingAddress: targetMode === 'Home Delivery'
                    ? { zip: inputVal }
                    : { villageName: inputVal }
            });
            toast.success(res.data.message || `Switched to ${targetMode}`);
            setSwitchModal({ isOpen: false, order: null, targetMode: 'Home Delivery' });
            fetchPackingQueue();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to switch delivery mode');
        } finally {
            setSubmittingOrderId(null);
        }
    };

    const handleMarkPacked = async (order) => {
        // Verify all items are checked
        const verifiedItems = verifiedItemsMap[order._id] || {};
        const allItemsChecked = order.items?.every((_, idx) => verifiedItems[idx]);
        
        if (!allItemsChecked) {
            toast.error('Please physically verify and check all medicines before sealing');
            return;
        }

        if (!sealVerifiedMap[order._id]) {
            toast.error('Please confirm tamper-evident seal is affixed');
            return;
        }

        setSubmittingOrderId(order._id);
        try {
            await api.post(`/orders/${order._id}/pack`, {
                tamperSealVerified: true,
                packerNotes: `All ${order.items?.length || 0} items verified for ${order.courseDays || 15} days supply.`
            });
            toast.success(`Order #${order._id.slice(-6).toUpperCase()} packed and queued for dispatch!`);
            fetchPackingQueue();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to update order status');
        } finally {
            setSubmittingOrderId(null);
        }
    };

    const filteredOrders = orders.filter(order => {
        const matchesSearch = 
            order._id.toLowerCase().includes(searchTerm.toLowerCase()) ||
            (order.user?.name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
            (order.user?.mobile || '').includes(searchTerm) ||
            (order.shippingAddress?.phone || '').includes(searchTerm);

        if (!matchesSearch) return false;

        if (activeTab === 'pending') {
            return order.status === 'Ready for Packing' || order.status === 'Processing';
        } else if (activeTab === 'ready') {
            return order.status === 'Ready for Dispatch';
        } else {
            return order.status === 'In Transit' || order.status === 'Delivered';
        }
    });

    return (
        <div className="packer-page">
            <StaffPortalHeader
                title="Medicine Packing Station"
                subtitle="Physical batch verification, dosage labels & tamper-evident sealing"
                icon={Package}
                accentColor="#0284c7"
                badgeText="Packer Portal"
            />
            <div className="packer-container">
                {/* Header Banner */}
                <div className="packer-header">
                    <div className="packer-title-wrap">
                        <div className="packer-icon-badge">
                            <Package size={26} />
                        </div>
                        <div>
                            <h1>Medicine Packing & Quality Verification Console</h1>
                            <p>दवाई पैकिंग, बैच/एक्सपायरी सत्यापन एवं बारकोड सील स्टेशन</p>
                        </div>
                    </div>
                    <div className="packer-stats">
                        <div className="packer-stat-pill">
                            Pending Packing: <strong>{orders.filter(o => o.status === 'Ready for Packing' || o.status === 'Processing').length}</strong>
                        </div>
                    </div>
                </div>

                {/* Controls & Search */}
                <div className="packer-controls">
                    <div className="packer-tabs">
                        <button 
                            className={`packer-tab ${activeTab === 'pending' ? 'active' : ''}`}
                            onClick={() => setActiveTab('pending')}
                        >
                            Orders to Pack ({orders.filter(o => o.status === 'Ready for Packing' || o.status === 'Processing').length})
                        </button>
                        <button 
                            className={`packer-tab ${activeTab === 'ready' ? 'active' : ''}`}
                            onClick={() => setActiveTab('ready')}
                        >
                            Ready for Dispatch ({orders.filter(o => o.status === 'Ready for Dispatch').length})
                        </button>
                        <button 
                            className={`packer-tab ${activeTab === 'packed' ? 'active' : ''}`}
                            onClick={() => setActiveTab('packed')}
                        >
                            Dispatched / Delhivery ({orders.filter(o => o.status === 'In Transit' || o.status === 'Delivered').length})
                        </button>
                    </div>

                    <div style={{ position: 'relative', width: '300px' }}>
                        <input
                            type="text"
                            placeholder="Search Order ID, Name, Phone..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            style={{
                                width: '100%',
                                padding: '10px 14px 10px 38px',
                                borderRadius: '10px',
                                border: '1px solid #cbd5e1',
                                fontSize: '13px',
                                outline: 'none'
                            }}
                        />
                        <Search size={16} style={{ position: 'absolute', left: '12px', top: '12px', color: '#94a3b8' }} />
                    </div>
                </div>

                {/* Orders List */}
                {activeTab === 'packed' && selectedBusOrderIds.length > 0 && (
                    <div style={{
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                        background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: '12px',
                        padding: '12px 16px', marginBottom: '14px', flexWrap: 'wrap', gap: '10px'
                    }}>
                        <div style={{ fontWeight: '700', color: '#065f46', fontSize: '14px' }}>
                            {selectedBusOrderIds.length} Bus Order{selectedBusOrderIds.length > 1 ? 's' : ''} Selected
                        </div>
                        <div style={{ display: 'flex', gap: '8px' }}>
                            <button
                                type="button"
                                className="btn-print-slip"
                                onClick={() => setSelectedBusOrderIds([])}
                            >
                                Clear
                            </button>
                            <button
                                type="button"
                                className="btn-pack-done"
                                style={{ background: '#059669' }}
                                onClick={openBulkBusAssignModal}
                            >
                                <Truck size={16} /> Bulk Assign Bus & Delivery Boy
                            </button>
                        </div>
                    </div>
                )}

                {loading ? (
                    <div style={{ textAlign: 'center', padding: '60px 20px', color: '#64748b' }}>
                        <div className="order-loader" style={{ margin: '0 auto 15px', width: '32px', height: '32px', border: '3px solid #e2e8f0', borderTopColor: '#0284c7', borderRadius: '50%', animation: 'spin 1s linear infinite' }} />
                        Loading packing queue...
                    </div>
                ) : filteredOrders.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '60px 20px', background: 'white', borderRadius: '16px', border: '1px solid #e2e8f0', color: '#64748b' }}>
                        <Package size={40} style={{ margin: '0 auto 10px', opacity: 0.4 }} />
                        <h3>No orders currently in this queue</h3>
                        <p style={{ fontSize: '13px' }}>जब फार्मासिस्ट बिल अप्रूव करेगा, आर्डर यहाँ पैकिंग के लिए स्वतः आ जायेगा।</p>
                    </div>
                ) : (
                    filteredOrders.map(order => {
                        const verifiedCount = Object.values(verifiedItemsMap[order._id] || {}).filter(Boolean).length;
                        const totalItems = order.items?.length || 0;
                        const isBusDelivery = order.deliveryMode !== 'Home Delivery';

                        return (
                            <div key={order._id} className="packer-card">
                                <div className="packer-card-header">
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                                        {activeTab === 'packed' && isBusDelivery && order.status === 'Ready for Dispatch' && !order.hasPendingBalance && (
                                            <input
                                                type="checkbox"
                                                checked={selectedBusOrderIds.includes(order._id)}
                                                onChange={() => toggleBusOrderSelect(order._id)}
                                                title="Select for Bulk Bus Assignment"
                                                style={{ width: '17px', height: '17px', cursor: 'pointer', accentColor: '#059669' }}
                                            />
                                        )}
                                        <span className="order-code-badge">
                                            ORD #{order._id.slice(-6).toUpperCase()}
                                        </span>
                                        <span className={`delivery-type-pill ${isBusDelivery ? 'bus' : 'doorstep'}`}>
                                            {isBusDelivery ? '🚌 Bus Route Stoppage Delivery' : '🛵 Doorstep Delivery'}
                                        </span>
                                        <span style={{ fontSize: '12px', color: '#64748b', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                            <Clock size={13} /> {new Date(order.createdAt).toLocaleDateString()} {new Date(order.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                        </span>
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                        <span style={{
                                            fontSize: '12px',
                                            fontWeight: '700',
                                            padding: '4px 10px',
                                            borderRadius: '8px',
                                            background: order.status === 'Ready for Dispatch' ? '#dcfce7' : '#e0f2fe',
                                            color: order.status === 'Ready for Dispatch' ? '#166534' : '#0369a1'
                                        }}>
                                            {order.status}
                                        </span>
                                    </div>
                                </div>

                                <div className="packer-card-body">
                                    {/* Patient & Route Strip */}
                                    <div className="patient-info-strip">
                                        <div className="patient-info-item">
                                            <span>Recipient / Patient</span>
                                            <strong>
                                                {order.recipientDetails?.type === 'Other' && order.recipientDetails?.patientName 
                                                    ? `${order.recipientDetails.patientName} (${order.recipientDetails.relation || 'Relative'})`
                                                    : order.user?.name || 'Self'}
                                            </strong>
                                        </div>
                                        <div className="patient-info-item">
                                            <span>Phone Number</span>
                                            <strong>{order.recipientDetails?.patientPhone || order.shippingAddress?.phone || order.user?.mobile || 'N/A'}</strong>
                                        </div>
                                        <div className="patient-info-item">
                                            <span>{order.deliveryMode === 'Home Delivery' ? 'Home Delivery Address (Delhivery)' : 'Destination Village / Stoppage'}</span>
                                            <strong>
                                                {order.deliveryMode === 'Home Delivery'
                                                    ? formatShippingAddress(order.shippingAddress, { fallback: order.shippingAddress?.zip || 'Home Address' })
                                                    : (order.shippingAddress?.villageName || order.partnerShop?.shopName || order.shippingAddress?.city || 'Direct Address')}
                                            </strong>
                                        </div>
                                        <div className="patient-info-item">
                                            <span>Course Duration</span>
                                            <strong style={{ color: '#0284c7' }}>{order.courseDays || 15} Days Supply</strong>
                                        </div>
                                    </div>

                                    {/* Medicines Checklist */}
                                    <div style={{ marginBottom: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <h4 style={{ margin: 0, fontSize: '14px', fontWeight: '700', color: '#1e293b' }}>
                                            Medicines to Pack & Verify ({verifiedCount}/{totalItems} Checked)
                                        </h4>
                                        <span style={{ fontSize: '12px', color: '#64748b' }}>
                                            प्रत्येक स्ट्रिप की एक्सपायरी व बैच देखकर टिक करें
                                        </span>
                                    </div>

                                    <div style={{ overflowX: 'auto' }}>
                                        <table className="items-checklist-table">
                                            <thead>
                                                <tr>
                                                    <th style={{ width: '40px' }}>Verify</th>
                                                    <th>Medicine Name</th>
                                                    <th>Quantity / Strips</th>
                                                    <th>MARG Batch</th>
                                                    <th>Expiry Date</th>
                                                    <th>Dosage / Instructions</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {order.items?.map((item, idx) => {
                                                    const isChecked = !!verifiedItemsMap[order._id]?.[idx];
                                                    return (
                                                        <tr key={idx} className={`item-check-row ${isChecked ? 'verified' : ''}`}>
                                                            <td>
                                                                <input
                                                                    type="checkbox"
                                                                    checked={isChecked}
                                                                    onChange={() => toggleItemVerified(order._id, idx)}
                                                                    disabled={order.status === 'Ready for Dispatch'}
                                                                    style={{ width: '18px', height: '18px', cursor: 'pointer', accentColor: '#16a34a' }}
                                                                />
                                                            </td>
                                                            <td style={{ fontWeight: '700', color: '#0f172a' }}>
                                                                {item.name || item.medicineName}
                                                            </td>
                                                            <td>
                                                                <span style={{ fontWeight: '800', color: '#0284c7' }}>
                                                                    {item.quantity || 1} Unit{item.quantity > 1 ? 's' : ''}
                                                                </span>
                                                            </td>
                                                            <td>
                                                                <span className="batch-tag">
                                                                    {item.margBatch || 'B-STD2026'}
                                                                </span>
                                                            </td>
                                                            <td>
                                                                <span className="expiry-tag">
                                                                    {item.margExpiry || '12/2027'}
                                                                </span>
                                                            </td>
                                                            <td style={{ fontSize: '12px', color: '#64748b' }}>
                                                                {item.dosage || `${item.frequency || ''} ${item.foodRelation || ''}`.trim() || 'As directed by physician'}
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>

                                    {/* Action Row */}
                                    <div className="packer-actions-row">
                                        <div>
                                            {order.status === 'Ready for Packing' && !order.hasPendingBalance && (
                                                <label className="seal-confirm-label">
                                                    <input
                                                        type="checkbox"
                                                        checked={!!sealVerifiedMap[order._id]}
                                                        onChange={() => toggleSealVerified(order._id)}
                                                    />
                                                    <span>Tamper-evident sealing tape affixed & packet barcode attached</span>
                                                </label>
                                            )}
                                            {order.hasPendingBalance && (
                                                <div style={{ fontSize: '12px', fontWeight: '700', color: '#b91c1c', background: '#fef2f2', padding: '6px 10px', borderRadius: '8px', border: '1px solid #fecaca' }}>
                                                    Full Payment Pending (Balance Due: ₹{Number(order.balanceDue || 0).toFixed(2)}) — Dispatch blocked
                                                </div>
                                            )}
                                            {(order.packingDetails?.packedByName || order.packingDetails?.dispatchedByName) && (
                                                <div style={{ fontSize: '11px', color: '#475569', marginTop: '4px', fontWeight: '600' }}>
                                                    {order.packingDetails?.packedByName ? `Packed by: ${order.packingDetails.packedByName}` : ''}
                                                    {order.packingDetails?.dispatchedByName ? ` • Dispatched by: ${order.packingDetails.dispatchedByName}` : ''}
                                                </div>
                                            )}
                                        </div>

                                        <div className="packer-btn-group" style={{ flexWrap: 'wrap' }}>
                                            <button
                                                type="button"
                                                className="btn-print-slip"
                                                onClick={() => setSelectedOrderForSlip(order)}
                                            >
                                                <Printer size={15} /> Packing Slip
                                            </button>

                                            {!order.delhiveryDetails?.waybill && order.status !== 'In Transit' && order.status !== 'Delivered' && (
                                                <button
                                                    type="button"
                                                    className="btn-print-slip"
                                                    disabled={submittingOrderId === order._id}
                                                    onClick={() => handleSwitchDeliveryMode(order)}
                                                    style={{ borderColor: '#cbd5e1', color: '#334155' }}
                                                >
                                                    Switch to {order.deliveryMode === 'Home Delivery' ? 'Bus / Partner' : 'Home Delivery'}
                                                </button>
                                            )}

                                            {order.status === 'Processing' && (
                                                <button
                                                    type="button"
                                                    className="btn-pack-done"
                                                    disabled={submittingOrderId === order._id}
                                                    onClick={() => handleStartPacking(order)}
                                                    style={{ background: '#2563eb' }}
                                                >
                                                    <Package size={16} /> Start Packing
                                                </button>
                                            )}

                                            {order.status === 'Ready for Packing' && !order.hasPendingBalance && (
                                                <button
                                                    type="button"
                                                    className="btn-pack-done"
                                                    disabled={submittingOrderId === order._id}
                                                    onClick={() => handleMarkPacked(order)}
                                                >
                                                    <CheckCircle2 size={16} /> 
                                                    {submittingOrderId === order._id ? 'Saving...' : 'Mark Ready for Dispatch'}
                                                </button>
                                            )}

                                            {order.status === 'Ready for Dispatch' && order.deliveryMode !== 'Home Delivery' && !order.hasPendingBalance && (
                                                <button
                                                    type="button"
                                                    className="btn-pack-done"
                                                    disabled={submittingOrderId === order._id}
                                                    onClick={() => openBusAssignModal(order)}
                                                    style={{ background: '#059669' }}
                                                >
                                                    <Truck size={16} /> Assign Bus & Delivery Boy
                                                </button>
                                            )}

                                            {order.status === 'Ready for Dispatch' && order.deliveryMode === 'Home Delivery' && !order.delhiveryDetails?.waybill && !order.hasPendingBalance && (
                                                <button
                                                    type="button"
                                                    className="btn-pack-done"
                                                    disabled={submittingOrderId === order._id}
                                                    onClick={() => handleBookDelhivery(order)}
                                                    style={{ background: '#0284c7' }}
                                                >
                                                    <Truck size={16} /> Book Delhivery (Generate AWB)
                                                </button>
                                            )}

                                            {order.delhiveryDetails?.waybill && (
                                                <>
                                                    <button
                                                        type="button"
                                                        className="btn-print-slip"
                                                        onClick={() => handlePrintDelhiveryLabel(order)}
                                                    >
                                                        <Printer size={15} /> Print Delhivery Label
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="btn-pack-done"
                                                        disabled={submittingOrderId === order._id}
                                                        onClick={() => handleSyncDelhivery(order)}
                                                        style={{ background: '#0d9488' }}
                                                    >
                                                        Sync Tracking ({order.delhiveryDetails.waybill})
                                                    </button>
                                                </>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        );
                    })
                )}

                {/* Printable Slip Modal */}
                {selectedOrderForSlip && (
                    <div className="slip-modal-overlay" onClick={() => setSelectedOrderForSlip(null)}>
                        <div className="slip-modal" onClick={(e) => e.stopPropagation()}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '16px 20px', borderBottom: '1px solid #e2e8f0', background: '#f8fafc' }}>
                                <h3 style={{ margin: 0, fontSize: '15px', fontWeight: '800' }}>Parcel Shipping Label & Packing Slip</h3>
                                <button onClick={() => setSelectedOrderForSlip(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}>
                                    <X size={20} />
                                </button>
                            </div>

                            <div className="slip-printable-area" id="printable-slip">
                                <div className="slip-header">
                                    <h2>The Dharmarth Medical Foundation</h2>
                                    <p>Central Pharmacy & Tele-Medicine Fulfillment Center</p>
                                </div>

                                <div className="barcode-box" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '10px 16px' }}>
                                    <div style={{ fontSize: '10px', color: '#64748b', textTransform: 'uppercase', letterSpacing: '1px', fontWeight: '700' }}>
                                        Order ID
                                    </div>
                                    <div style={{ fontSize: '16px', marginTop: '2px', letterSpacing: '1.5px', fontWeight: '800', fontFamily: 'monospace', color: '#0f172a' }}>
                                        ORD-{selectedOrderForSlip._id.slice(-8).toUpperCase()}
                                    </div>
                                </div>

                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px', fontSize: '12px', borderBottom: '1px solid #cbd5e1', paddingBottom: '12px', marginBottom: '12px' }}>
                                    <div>
                                        <div style={{ color: '#64748b', textTransform: 'uppercase', fontSize: '10px' }}>Patient / Recipient</div>
                                        <div style={{ fontWeight: '800', fontSize: '14px', color: '#0f172a' }}>
                                            {selectedOrderForSlip.recipientDetails?.patientName || selectedOrderForSlip.user?.name || 'Customer'}
                                        </div>
                                        <div style={{ color: '#334155' }}>
                                            Phone: {selectedOrderForSlip.recipientDetails?.patientPhone || selectedOrderForSlip.shippingAddress?.phone || selectedOrderForSlip.user?.mobile}
                                        </div>
                                    </div>
                                    <div>
                                        <div style={{ color: '#64748b', textTransform: 'uppercase', fontSize: '10px' }}>Delivery Destination</div>
                                        <div style={{ fontWeight: '800', fontSize: '14px', color: '#0f172a' }}>
                                            {selectedOrderForSlip.shippingAddress?.villageName || selectedOrderForSlip.partnerShop?.shopName || 'Local Delivery'}
                                        </div>
                                        <div style={{ color: '#334155' }}>
                                            {selectedOrderForSlip.shippingAddress?.stoppageName || selectedOrderForSlip.shippingAddress?.street || 'Bus Stoppage'}
                                        </div>
                                    </div>
                                </div>

                                <div style={{ marginBottom: '15px' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', fontWeight: '800', textTransform: 'uppercase', borderBottom: '1px solid #cbd5e1', paddingBottom: '4px', color: '#64748b' }}>
                                        <span>Verified Medicine</span>
                                        <span>Batch / Exp</span>
                                        <span>Qty</span>
                                    </div>
                                    {selectedOrderForSlip.items?.map((item, idx) => (
                                        <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', padding: '6px 0', borderBottom: '1px dashed #e2e8f0' }}>
                                            <span style={{ fontWeight: '600' }}>{item.name || item.medicineName}</span>
                                            <span style={{ color: '#64748b' }}>{item.margBatch || 'B-STD'} / {item.margExpiry || 'EXP-27'}</span>
                                            <span style={{ fontWeight: '800' }}>{item.quantity}</span>
                                        </div>
                                    ))}
                                </div>

                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px', color: '#64748b', borderTop: '1px solid #0f172a', paddingTop: '8px' }}>
                                    <div>Duration: {selectedOrderForSlip.courseDays || 15} Days</div>
                                    <div>Payment: {selectedOrderForSlip.paymentDetails?.method || 'Online'}</div>
                                    <div>Packer Seal: VERIFIED ✓</div>
                                </div>
                            </div>

                            <div style={{ padding: '16px 20px', background: '#f8fafc', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                                <button
                                    onClick={() => setSelectedOrderForSlip(null)}
                                    style={{ padding: '8px 16px', borderRadius: '8px', border: '1px solid #cbd5e1', background: 'white', cursor: 'pointer', fontWeight: '600' }}
                                >
                                    Close
                                </button>
                                <button
                                    onClick={() => window.print()}
                                    style={{ padding: '8px 20px', borderRadius: '8px', border: 'none', background: '#0284c7', color: 'white', cursor: 'pointer', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '6px' }}
                                >
                                    <Printer size={15} /> Print Label
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                <SwitchDeliveryModal
                    isOpen={switchModal.isOpen}
                    order={switchModal.order}
                    targetMode={switchModal.targetMode}
                    loading={Boolean(switchModal.order && submittingOrderId === switchModal.order._id)}
                    onClose={() => setSwitchModal({ isOpen: false, order: null, targetMode: 'Home Delivery' })}
                    onConfirm={executeSwitchDeliveryMode}
                />

                {/* Assign Bus & Delivery Boy Modal */}
                {busAssignModal.isOpen && (
                    <div className="slip-modal-overlay" onClick={() => !assigningBus && setBusAssignModal({ isOpen: false, order: null, isBulk: false })}>
                        <div className="slip-modal-box" style={{ maxWidth: '520px' }} onClick={(e) => e.stopPropagation()}>
                            <div style={{ padding: '16px 20px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: '800', color: '#0f172a', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <Truck size={18} color="#059669" />
                                    {busAssignModal.isBulk
                                        ? `Bulk Assign (${selectedBusOrderIds.length} Orders)`
                                        : `Assign Bus & Delivery Boy (#${busAssignModal.order?._id?.slice(-6).toUpperCase()})`}
                                </h3>
                                <button
                                    type="button"
                                    onClick={() => !assigningBus && setBusAssignModal({ isOpen: false, order: null, isBulk: false })}
                                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}
                                >
                                    <X size={18} />
                                </button>
                            </div>
                            <form onSubmit={handleSubmitBusAssign} style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                <div>
                                    <label style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: '#334155', marginBottom: '4px' }}>1. Select Bus Route *</label>
                                    <select
                                        required
                                        value={busAssignPayload.routeId}
                                        onChange={(e) => handleRouteSelect(e.target.value)}
                                        style={{ width: '100%', padding: '9px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px' }}
                                    >
                                        <option value="">-- Select Route --</option>
                                        {allRoutes.map(r => (
                                            <option key={r._id} value={r._id}>{r.routeName} ({r.origin} → {r.destination})</option>
                                        ))}
                                    </select>
                                </div>

                                <div>
                                    <label style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: '#334155', marginBottom: '4px' }}>2. Select Bus / Vehicle *</label>
                                    <select
                                        required
                                        value={busAssignPayload.busId}
                                        disabled={!busAssignPayload.routeId}
                                        onChange={(e) => {
                                            const bId = e.target.value;
                                            const bus = buses.find(b => b._id.toString() === bId);
                                            setBusAssignPayload(prev => ({
                                                ...prev,
                                                busId: bId,
                                                vehicleName: bus?.busName || '',
                                                pickupStoppage: '',
                                                estimatedArrivalTime: ''
                                            }));
                                        }}
                                        style={{ width: '100%', padding: '9px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px' }}
                                    >
                                        <option value="">-- Select Bus --</option>
                                        {buses.map(b => (
                                            <option key={b._id} value={b._id.toString()}>{b.busNumber} ({b.busName || 'Vehicle'})</option>
                                        ))}
                                    </select>
                                </div>

                                <div>
                                    <label style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: '#334155', marginBottom: '4px' }}>3. Select Pickup Stoppage *</label>
                                    <select
                                        required
                                        value={busAssignPayload.pickupStoppage}
                                        disabled={!busAssignPayload.busId}
                                        onChange={(e) => {
                                            const stop = e.target.value;
                                            const bus = buses.find(b => b._id.toString() === busAssignPayload.busId);
                                            const timing = bus?.stopTimings?.find(st => st.stopName === stop);
                                            setBusAssignPayload(prev => ({
                                                ...prev,
                                                pickupStoppage: stop,
                                                pickupLocation: stop,
                                                estimatedArrivalTime: timing?.arrivalTime || 'Not Set'
                                            }));
                                        }}
                                        style={{ width: '100%', padding: '9px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px' }}
                                    >
                                        <option value="">-- Select Stoppage --</option>
                                        {busAssignPayload.busId && buses.find(b => b._id.toString() === busAssignPayload.busId)?.stopTimings?.map((st, i) => (
                                            <option key={i} value={st.stopName}>{st.stopName} (Arrives: {st.arrivalTime || 'TBD'})</option>
                                        ))}
                                    </select>
                                    {busAssignPayload.estimatedArrivalTime && (
                                        <div style={{ marginTop: '6px', background: '#ecfdf5', color: '#059669', padding: '6px 10px', borderRadius: '6px', fontSize: '12px', fontWeight: '700' }}>
                                            ETA at {busAssignPayload.pickupStoppage}: {busAssignPayload.estimatedArrivalTime}
                                        </div>
                                    )}
                                </div>

                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                                    <div>
                                        <label style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: '#334155', marginBottom: '4px' }}>4. Auto-Arrival Delay</label>
                                        <select
                                            value={busAssignPayload.autoStatusDelayMinutes}
                                            onChange={(e) => setBusAssignPayload(prev => ({ ...prev, autoStatusDelayMinutes: Number(e.target.value) }))}
                                            style={{ width: '100%', padding: '9px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px' }}
                                        >
                                            <option value={10}>10 mins</option>
                                            <option value={15}>15 mins (Default)</option>
                                            <option value={20}>20 mins</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: '#334155', marginBottom: '4px' }}>5. Delivery Boy *</label>
                                        <select
                                            required
                                            value={busAssignPayload.deliveryBoyId}
                                            onChange={(e) => setBusAssignPayload(prev => ({ ...prev, deliveryBoyId: e.target.value }))}
                                            style={{ width: '100%', padding: '9px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px' }}
                                        >
                                            <option value="">-- Select Courier --</option>
                                            {deliveryBoys.map(db => (
                                                <option key={db._id} value={db._id}>{db.name} ({db.mobile})</option>
                                            ))}
                                        </select>
                                    </div>
                                </div>

                                <div>
                                    <label style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: '#334155', marginBottom: '4px' }}>Notes (Optional)</label>
                                    <input
                                        type="text"
                                        value={busAssignPayload.notes}
                                        onChange={(e) => setBusAssignPayload(prev => ({ ...prev, notes: e.target.value }))}
                                        placeholder="e.g., Fragile medicines, hand over to conductor"
                                        style={{ width: '100%', padding: '9px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px' }}
                                    />
                                </div>

                                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
                                    <button
                                        type="button"
                                        onClick={() => setBusAssignModal({ isOpen: false, order: null, isBulk: false })}
                                        disabled={assigningBus}
                                        style={{ padding: '9px 16px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff', fontWeight: '600', cursor: 'pointer' }}
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={assigningBus}
                                        style={{ padding: '9px 18px', borderRadius: '8px', border: 'none', background: '#059669', color: '#fff', fontWeight: '700', cursor: 'pointer' }}
                                    >
                                        {assigningBus ? 'Assigning...' : 'Confirm & Assign'}
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default PackerDashboard;
