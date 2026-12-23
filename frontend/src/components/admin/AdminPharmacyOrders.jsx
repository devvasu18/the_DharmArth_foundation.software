import React, { useState, useEffect, useRef } from 'react';
import api, { API_BASE_URL } from '../../services/api';
import SwitchDeliveryModal from '../common/SwitchDeliveryModal';
import { formatShippingAddress } from '../../utils/addressHelper';
import { 
    ShoppingBag, 
    Search, 
    Filter, 
    Eye, 
    CheckCircle, 
    Clock, 
    XCircle, 
    Truck, 
    CreditCard, 
    MoreVertical,
    ChevronDown,
    Package,
    X,
    Share2
} from 'lucide-react';
import './AdminPharmacyOrders.css';
import { useConfirm } from '../../context/ConfirmContext';
import toast from 'react-hot-toast';

const getStatusIndex = (status) => {
    if (status === 'Awaiting Approval' || status === 'Payment Pending' || status === 'Doctor Consultation Pending') return 0;
    if (status === 'Advance Paid' || status === 'Processing') return 1;
    if (status === 'Ready for Packing') return 2;
    if (status === 'Ready for Dispatch' || status === 'Dispatched' || status === 'Assigned to Bus') return 3;
    if (['In Transit', 'Reached Destination', 'Arrived at Partner Shop', 'Ready for Direct Bus Pickup', 'Out for Delivery'].includes(status)) return 4;
    if (status === 'Delivered') return 5;
    return -1;
};

const AdminPharmacyOrders = () => {
    const handleCopyTrackLink = (orderId) => {
        const url = `${window.location.origin}/track/${orderId}`;
        navigator.clipboard.writeText(url);
        toast.success('Tracking Link Copied!');
    };
    const [orders, setOrders] = useState([]);
    const [scheduleForm, setScheduleForm] = useState({ delayMinutes: '', estimatedArrivalTime: '', scheduleNote: '' });
    const [directOtpInput, setDirectOtpInput] = useState('');
    const [directCashCollected, setDirectCashCollected] = useState(true);
    const [loading, setLoading] = useState(true);
    const [page, setPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    const [isFetchingMore, setIsFetchingMore] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');
    const [statusFilter, setStatusFilter] = useState('All');
    const [selectedOrder, setSelectedOrder] = useState(null);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [switchModal, setSwitchModal] = useState({ isOpen: false, order: null, targetMode: 'Home Delivery', loading: false });
    const [imageModalSrc, setImageModalSrc] = useState(null);
    const { showAlert } = useConfirm();

    const loaderRef = useRef(null);

    useEffect(() => {
        const handler = setTimeout(() => {
            setDebouncedSearchTerm(searchTerm);
        }, 500);
        return () => clearTimeout(handler);
    }, [searchTerm]);

    useEffect(() => {
        setPage(1);
        fetchOrders(1, true);
    }, [statusFilter, debouncedSearchTerm]);

    const fetchOrders = async (pageNum = 1, isInitial = false) => {
        if (isInitial) setLoading(true);
        else setIsFetchingMore(true);

        try {
            const res = await api.get(`/orders?page=${pageNum}&limit=20&status=${statusFilter === 'All' ? '' : statusFilter}&search=${debouncedSearchTerm}`);
            const { orders: newOrders, totalPages: total } = res.data;
            
            if (isInitial) {
                setOrders(newOrders);
            } else {
                setOrders(prev => [...prev, ...newOrders]);
            }
            setTotalPages(total);
        } catch (error) {
            console.error('Fetch orders failed', error);
        } finally {
            setLoading(false);
            setIsFetchingMore(false);
        }
    };

    useEffect(() => {
        const observer = new IntersectionObserver((entries) => {
            const target = entries[0];
            if (target.isIntersecting && !loading && !isFetchingMore && page < totalPages) {
                const nextPage = page + 1;
                setPage(nextPage);
                fetchOrders(nextPage);
            }
        }, { threshold: 0.1 });

        if (loaderRef.current) observer.observe(loaderRef.current);
        return () => {
            if (loaderRef.current) observer.unobserve(loaderRef.current);
        };
    }, [page, totalPages, loading, isFetchingMore]);

    const handleUpdateStatus = async (orderId, newStatus, note) => {
        try {
            await api.patch(`/orders/${orderId}/status`, { status: newStatus, note });
            toast.success(`Order status changed to ${newStatus}`);
            setPage(1);
            fetchOrders(1, true);
        } catch (error) {
            toast.error('Could not update order status');
        }
    };

    // Server handles filtering now, but we keep this for small client-side refinements if needed
    const filteredOrders = orders;

    const getStatusStyle = (status) => {
        switch(status) {
            case 'Payment Pending': return { bg: '#fffaf0', text: '#d69e2e', icon: <CreditCard size={14}/> };
            case 'Processing': return { bg: '#ebf8ff', text: '#3182ce', icon: <Package size={14}/> };
            case 'Ready for Packing': return { bg: '#fef3c7', text: '#d97706', icon: <Package size={14}/> };
            case 'Ready for Dispatch': return { bg: '#ecfdf5', text: '#059669', icon: <Truck size={14}/> };
            case 'Dispatched':
            case 'Assigned to Bus': return { bg: '#eff6ff', text: '#1d4ed8', icon: <Truck size={14}/> };
            case 'In Transit': return { bg: '#e0f2fe', text: '#0369a1', icon: <Truck size={14}/> };
            case 'Reached Destination':
            case 'Ready for Direct Bus Pickup': return { bg: '#f0fdfa', text: '#0f766e', icon: <CheckCircle size={14}/> };
            case 'Arrived at Partner Shop': return { bg: '#ecfdf5', text: '#047857', icon: <Package size={14}/> };
            case 'Out for Delivery': return { bg: '#faf5ff', text: '#805ad5', icon: <Truck size={14}/> };
            case 'Delivered': return { bg: '#f0fff4', text: '#38a169', icon: <CheckCircle size={14}/> };
            case 'Cancelled': return { bg: '#fff5f5', text: '#e53e3e', icon: <XCircle size={14}/> };
            default: return { bg: '#f7fafc', text: '#4a5568', icon: <Clock size={14}/> };
        }
    };

    return (
        <div className="admin-orders-page">
            <header className="page-header">
                <div>
                    <h1>Pharmacy Order Management</h1>
                    <p>Track fulfillment, verify payments, and manage service delivery</p>
                </div>
                <div className="header-stats">
                    <div className="stat-pill">
                        <span className="label">Total Orders</span>
                        <span className="value">{orders.length}</span>
                    </div>
                </div>
            </header>

            <div className="orders-control-bar">
                <div className="search-box">
                    <Search size={18} />
                    <input 
                        type="text" 
                        placeholder="Search by Order ID or User Name..." 
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                    />
                </div>
                <div className="filter-group">
                    <Filter size={18} />
                    <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                        <option value="All">All Statuses</option>
                        <option value="Payment Pending">Payment Pending</option>
                        <option value="Processing">Processing</option>
                        <option value="Ready for Packing">Ready for Packing</option>
                        <option value="Ready for Dispatch">Ready for Dispatch</option>
                        <option value="Assigned to Bus">Assigned to Bus</option>
                        <option value="In Transit">In Transit</option>
                        <option value="Reached Destination">Reached Destination</option>
                        <option value="Arrived at Partner Shop">Arrived at Partner Shop</option>
                        <option value="Ready for Direct Bus Pickup">Ready for Direct Bus Pickup</option>
                        <option value="Out for Delivery">Out for Delivery</option>
                        <option value="Delivered">Delivered</option>
                        <option value="Cancelled">Cancelled</option>
                    </select>
                </div>
            </div>

            <div className="orders-table-wrapper">
                {loading ? (
                    <div className="loading-state">
                        <div className="order-loader"></div>
                        <p>Loading transactions...</p>
                    </div>
                ) : filteredOrders.length === 0 ? (
                    <div className="empty-state">
                        <ShoppingBag size={48} />
                        <p>No orders found matching your criteria.</p>
                    </div>
                ) : (
                    <>
                        <table className="orders-premium-table">
                        <thead>
                            <tr>
                                <th>Order Details</th>
                                <th>Customer</th>
                                <th>Items</th>
                                <th>Total</th>
                                <th>Status</th>
                                <th>Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filteredOrders.map(order => {
                                const style = getStatusStyle(order.status);
                                return (
                                    <tr key={order._id}>
                                        <td>
                                            <div className="order-id-cell">
                                                <span className="id-txt">#{order._id.substring(order._id.length-8).toUpperCase()}</span>
                                                <span className="date-txt">{new Date(order.createdAt).toLocaleDateString()}</span>
                                                {order.paymentDetails?.transactionId && (
                                                    <span className="payment-id-tag">RP: {order.paymentDetails.transactionId}</span>
                                                )}
                                            </div>
                                        </td>
                                        <td>
                                            <div className="customer-cell">
                                                <div className="avatar">{order.user?.name?.charAt(0) || 'G'}</div>
                                                <div className="info">
                                                    <span className="name">{order.user?.name || 'Guest User'}</span>
                                                    <span className="phone">{order.user?.mobile}</span>
                                                    {['Created by Medical/Admin', 'Phone Call Intake'].includes(order.orderSource) && (
                                                        <span style={{
                                                            fontSize: '9px',
                                                            backgroundColor: '#eff6ff',
                                                            color: '#1d4ed8',
                                                            padding: '1px 6px',
                                                            borderRadius: '8px',
                                                            fontWeight: '600',
                                                            display: 'inline-block',
                                                            marginTop: '2px',
                                                            width: 'fit-content'
                                                        }}>
                                                            {order.orderSource}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        </td>
                                        <td>
                                            <div className="items-cell">
                                                <span className="count">{order.items.length} Items</span>
                                                <span className="preview">{order.items[0]?.name || order.items[0]?.medicineName}{order.items.length > 1 ? '...' : ''}</span>
                                            </div>
                                        </td>
                                        <td>
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                                                <span className="total-cell">₹{order.totalAmount.toFixed(2)}</span>
                                                {order.advancePaymentDetails?.isAdvanceOrder && (Number(order.advancePaymentDetails?.balanceDue) || 0) > 0 && (
                                                    <div style={{ fontSize: '11px', lineHeight: '1.3' }}>
                                                        <div style={{ color: '#15803d', fontWeight: '700' }}>
                                                            Paid: ₹{(Number(order.advancePaymentDetails.advanceAmountPaid) || 0).toFixed(2)}
                                                        </div>
                                                        <div style={{ color: '#b45309', fontWeight: '800' }}>
                                                            Pending: ₹{Number(order.advancePaymentDetails.balanceDue).toFixed(2)}
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        </td>
                                        <td>
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
                                                <div className="status-cell" style={{ backgroundColor: style.bg, color: style.text }}>
                                                    {style.icon}
                                                    <span>{order.status}</span>
                                                </div>
                                                {order.advancePaymentDetails?.isAdvanceOrder && (Number(order.advancePaymentDetails?.balanceDue) || 0) > 0 && (
                                                    <span style={{
                                                        fontSize: '11px',
                                                        fontWeight: '700',
                                                        color: '#b45309',
                                                        backgroundColor: '#fef3c7',
                                                        border: '1px solid #fde68a',
                                                        padding: '2px 8px',
                                                        borderRadius: '999px'
                                                    }}>
                                                        Half Payment Pending (₹{Number(order.advancePaymentDetails.balanceDue).toFixed(2)})
                                                    </span>
                                                )}
                                                {order.packingDetails?.packedByName && (
                                                    <span style={{ fontSize: '11px', color: '#475569', fontWeight: 600 }}>
                                                        Packed by: {order.packingDetails.packedByName}
                                                    </span>
                                                )}
                                                {order.packingDetails?.dispatchedByName && (
                                                    <span style={{ fontSize: '11px', color: '#0369a1', fontWeight: 600 }}>
                                                        Dispatched by: {order.packingDetails.dispatchedByName}
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td>
                                            <div className="actions-cell" style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                                                {order.status === 'Payment Pending' && (
                                                    <span className="ready-tag" style={{ background: '#fef3c7', color: '#b45309', fontSize: '11px', padding: '4px 8px' }}>Awaiting Payment</span>
                                                )}
                                                {order.status === 'Processing' && (
                                                    <button 
                                                        className="btn-verify" 
                                                        title="Start Packing"
                                                        style={{ background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe', padding: '5px 10px', borderRadius: '6px', display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', fontWeight: 700, width: 'auto' }}
                                                        onClick={() => handleUpdateStatus(order._id, 'Ready for Packing', 'Marked as Ready for Packing')}
                                                    >
                                                        <Package size={14} /> Start Packing
                                                    </button>
                                                )}
                                                {order.status === 'Ready for Packing' && !(Number(order.advancePaymentDetails?.balanceDue || 0) > 0 && order.paymentDetails?.method !== 'PARTNER_COD') && (
                                                    <button 
                                                        className="btn-verify" 
                                                        title="Mark Ready for Dispatch"
                                                        style={{ background: '#ecfdf5', color: '#047857', border: '1px solid #a7f3d0', padding: '5px 10px', borderRadius: '6px', display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', fontWeight: 700, width: 'auto' }}
                                                        onClick={() => handleUpdateStatus(order._id, 'Ready for Dispatch', 'Marked as Ready for Dispatch')}
                                                    >
                                                        <Truck size={14} /> Ready for Dispatch
                                                    </button>
                                                )}
                                                {order.status === 'Ready for Packing' && Number(order.advancePaymentDetails?.balanceDue || 0) > 0 && order.paymentDetails?.method !== 'PARTNER_COD' && (
                                                    <span className="ready-tag" style={{ background: '#fef2f2', color: '#b91c1c', fontSize: '11px', padding: '4px 8px' }}>Balance Due</span>
                                                )}
                                                {order.status === 'Ready for Dispatch' && (
                                                    <span className="ready-tag" style={{ background: '#eff6ff', color: '#1d4ed8', fontSize: '11px', padding: '4px 8px' }}>Awaiting Dispatch</span>
                                                )}
                                                <button 
                                                    className="btn-view" 
                                                    title="Copy Tracking Link"
                                                    style={{ color: '#3b82f6', background: '#f8fafc', border: '1px solid #cbd5e1', padding: '5px 9px', borderRadius: '6px', display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12px', fontWeight: 600, width: 'auto' }}
                                                    onClick={() => handleCopyTrackLink(order._id)}
                                                >
                                                    <Share2 size={14} /> Link
                                                </button>
                                                <button 
                                                    className="btn-view" 
                                                    title="Manage Order"
                                                    style={{ color: '#0f172a', background: '#f1f5f9', border: '1px solid #cbd5e1', padding: '5px 10px', borderRadius: '6px', display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12px', fontWeight: 700, width: 'auto' }}
                                                    onClick={() => {
                                                        setSelectedOrder(order);
                                                        setIsModalOpen(true);
                                                    }}
                                                >
                                                    <Eye size={14} /> Manage
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                    
                    {/* Sentinel for Infinite Scroll */}
                    <div ref={loaderRef} style={{ padding: '16px 20px', textAlign: 'center', background: '#f8fafc', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px', flexWrap: 'wrap' }}>
                        {isFetchingMore && (
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', color: '#64748b', fontSize: '14px' }}>
                                <div className="order-loader" style={{ width: '20px', height: '20px', margin: 0 }}></div>
                                <span>Syncing more records...</span>
                            </div>
                        )}
                        {!isFetchingMore && page < totalPages && (
                            <button
                                type="button"
                                onClick={() => {
                                    const nextPage = page + 1;
                                    setPage(nextPage);
                                    fetchOrders(nextPage);
                                }}
                                style={{ padding: '8px 18px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#ffffff', color: '#0f766e', fontWeight: '700', fontSize: '13px', cursor: 'pointer' }}
                            >
                                Load More (Page {page} of {totalPages})
                            </button>
                        )}
                        {!isFetchingMore && page >= totalPages && orders.length > 0 && (
                            <span style={{ color: '#94a3b8', fontSize: '12px' }}>All records synchronized ✓ ({orders.length})</span>
                        )}
                    </div>
                </>
            )}
            </div>
            {/* Order Details Modal */}
            {isModalOpen && selectedOrder && (
                <div className="order-modal-overlay" onClick={() => setIsModalOpen(false)}>
                    <div className="order-modal-content premium-modal" onClick={e => e.stopPropagation()}>
                        <div className="modal-header-gradient">
                            <div className="header-text">
                                <div className="order-badge">Order ID: #{selectedOrder._id.substring(selectedOrder._id.length-8).toUpperCase()}</div>
                                <h2>Order Summary</h2>
                            </div>
                            <button className="close-btn-light" onClick={() => setIsModalOpen(false)}>
                                <X size={20} />
                            </button>
                        </div>
                        
                        <div className="modal-body-premium">
                            <div className="status-progress-bar">
                                {(() => {
                                    const currentIdx = getStatusIndex(selectedOrder.status);
                                    const steps = [
                                        { label: 'Pending', idx: 0 },
                                        { label: 'Processing', idx: 1 },
                                        { label: 'Packed', idx: 2 },
                                        { label: 'Ready to Ship', idx: 3 },
                                        { label: 'In Transit', idx: 4 },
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

                            <div className="premium-grid">
                                <div style={{display: 'flex', flexDirection: 'column', gap: '20px'}}>
                                    <section className="customer-info-pane">
                                        <div className="pane-header">
                                            <div className="icon-circle"><CreditCard size={18}/></div>
                                            <h3>Customer Details</h3>
                                        </div>
                                        <div className="pane-content">
                                            <div className="data-row">
                                                <span className="data-label">Full Name</span>
                                                <span className="data-value">{selectedOrder.user?.name || 'Guest User'}</span>
                                            </div>
                                            <div className="data-row">
                                                <span className="data-label">Phone Number</span>
                                                <span className="data-value">{selectedOrder.user?.mobile}</span>
                                            </div>
                                            {selectedOrder.orderSource === 'Created by Medical/Admin' && (
                                                <div className="data-row" style={{background: '#f0f9ff', padding: '8px', borderRadius: '8px', border: '1px dashed #bae6fd'}}>
                                                    <span className="data-label" style={{color: '#0369a1'}}>Order Source</span>
                                                    <span className="data-value" style={{color: '#0369a1', fontWeight: 'bold'}}>Created by Medical/Admin</span>
                                                </div>
                                            )}
                                            {selectedOrder.paymentDetails?.transactionId && (
                                                <div className="data-row" style={{background: '#f0f9ff', padding: '8px', borderRadius: '8px', border: '1px dashed #bae6fd'}}>
                                                    <span className="data-label" style={{color: '#0369a1'}}>Razorpay ID</span>
                                                    <span className="data-value" style={{fontFamily: 'monospace', color: '#0369a1', fontWeight: 'bold'}}>{selectedOrder.paymentDetails.transactionId}</span>
                                                </div>
                                            )}
                                            <div className="data-row">
                                                <span className="data-label">Shipping Address</span>
                                                <span className="data-value address">
                                                    {formatShippingAddress(selectedOrder.shippingAddress, { includeVillage: true, fallback: 'N/A' })}
                                                </span>
                                            </div>
                                        </div>
                                    </section>

                                    {selectedOrder.doctorConsultation?.required && (
                                        <section className="customer-info-pane" style={{
                                            borderColor: selectedOrder.doctorConsultation.status === 'Approved' ? '#86efac' : selectedOrder.doctorConsultation.status === 'Rejected' ? '#fca5a5' : '#ddd6fe',
                                            background: selectedOrder.doctorConsultation.status === 'Approved' ? '#f0fdf4' : selectedOrder.doctorConsultation.status === 'Rejected' ? '#fef2f2' : '#f5f3ff',
                                            marginBottom: '12px'
                                        }}>
                                            <div className="pane-header" style={{ background: 'rgba(255,255,255,0.65)', borderBottomColor: '#e2e8f0' }}>
                                                <div className="icon-circle" style={{ background: '#7c3aed', color: 'white' }}><CheckCircle size={18}/></div>
                                                <h3>Doctor Consultation Action</h3>
                                            </div>
                                            <div className="pane-content" style={{ fontSize: '12.5px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                                <div><strong>Doctor:</strong> {selectedOrder.doctorConsultation.doctorId?.name ? `Dr. ${selectedOrder.doctorConsultation.doctorId.name}` : 'All Available Doctors (Pending)'}</div>
                                                <div><strong>Action Taken:</strong> {selectedOrder.doctorConsultation.status || 'Pending'}</div>
                                                {selectedOrder.doctorConsultation.decisionNotes && (
                                                    <div><strong>Doctor Notes:</strong> {selectedOrder.doctorConsultation.decisionNotes}</div>
                                                )}
                                                {selectedOrder.doctorConsultation.consultedAt && (
                                                    <div><strong>Decided At:</strong> {new Date(selectedOrder.doctorConsultation.consultedAt).toLocaleString()}</div>
                                                )}
                                                {(selectedOrder.doctorConsultation?.status === 'Approved' || selectedOrder.prescription?.doctorConsultation?.status === 'Approved') && (
                                                    <div style={{ marginTop: '6px' }}>
                                                        <button
                                                            type="button"
                                                            onClick={() => window.open(`${API_BASE_URL}/api/orders/public/${selectedOrder._id}/doctor-prescription`, '_blank', 'noopener,noreferrer')}
                                                            style={{ background: '#4f46e5', color: '#fff', border: 'none', padding: '7px 12px', borderRadius: '8px', cursor: 'pointer', fontWeight: 700, fontSize: '12px' }}
                                                        >
                                                            Download Doctor Prescription PDF
                                                        </button>
                                                    </div>
                                                )}
                                            </div>
                                        </section>
                                    )}

                                    {(selectedOrder.packingDetails?.startedByName || selectedOrder.packingDetails?.packedByName || selectedOrder.packingDetails?.dispatchedByName) && (
                                        <section className="customer-info-pane" style={{borderColor: '#cbd5e1', background: '#f8fafc', marginBottom: '12px'}}>
                                            <div className="pane-header" style={{background: '#f1f5f9', borderBottomColor: '#e2e8f0'}}>
                                                <div className="icon-circle" style={{background: '#334155', color: 'white'}}><Package size={18}/></div>
                                                <h3>Staff Action Audit</h3>
                                            </div>
                                            <div className="pane-content" style={{fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '6px'}}>
                                                {selectedOrder.packingDetails?.startedByName && (
                                                    <div><strong>Packing Started By:</strong> {selectedOrder.packingDetails.startedByName} {selectedOrder.packingDetails.startedAt ? `(${new Date(selectedOrder.packingDetails.startedAt).toLocaleString()})` : ''}</div>
                                                )}
                                                {selectedOrder.packingDetails?.packedByName && (
                                                    <div><strong>Packed &amp; Sealed By:</strong> {selectedOrder.packingDetails.packedByName} {selectedOrder.packingDetails.packedAt ? `(${new Date(selectedOrder.packingDetails.packedAt).toLocaleString()})` : ''}</div>
                                                )}
                                                {selectedOrder.packingDetails?.dispatchedByName && (
                                                    <div><strong>Dispatched (Delhivery) By:</strong> {selectedOrder.packingDetails.dispatchedByName} {selectedOrder.packingDetails.dispatchedAt ? `(${new Date(selectedOrder.packingDetails.dispatchedAt).toLocaleString()})` : ''}</div>
                                                )}
                                            </div>
                                        </section>
                                    )}

                                    {!selectedOrder.delhiveryDetails?.waybill && !['In Transit', 'Reached Destination', 'Arrived at Partner Shop', 'Ready for Direct Bus Pickup', 'Out for Delivery', 'Delivered', 'Cancelled'].includes(selectedOrder.status) && (
                                        <section className="customer-info-pane" style={{borderColor: '#cbd5e1', background: '#f8fafc', marginBottom: '12px'}}>
                                            <div className="pane-header" style={{background: '#f1f5f9', borderBottomColor: '#e2e8f0'}}>
                                                <div className="icon-circle" style={{background: '#475569', color: 'white'}}><Truck size={18}/></div>
                                                <h3>Delivery Method (Pre-Dispatch Switch)</h3>
                                            </div>
                                            <div className="pane-content" style={{fontSize: '12px'}}>
                                                <div style={{marginBottom: '8px'}}>
                                                    <strong>Current Mode:</strong> {selectedOrder.deliveryMode === 'Home Delivery' ? 'Door-to-Door (Delhivery)' : `${selectedOrder.deliveryMode || 'Bus / Partner Shop Pickup'} (${selectedOrder.busPickupType || 'Partner Shop'})`}
                                                </div>
                                                <div style={{display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center'}}>
                                                    {selectedOrder.deliveryMode !== 'Home Delivery' ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => setSwitchModal({ isOpen: true, order: selectedOrder, targetMode: 'Home Delivery', loading: false })}
                                                            style={{ background: '#0284c7', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '8px', cursor: 'pointer', fontWeight: 700 }}
                                                        >
                                                            Switch to Home Delivery (Delhivery)
                                                        </button>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            onClick={() => setSwitchModal({ isOpen: true, order: selectedOrder, targetMode: 'Bus / Partner Shop Pickup', loading: false })}
                                                            style={{ background: '#0f766e', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '8px', cursor: 'pointer', fontWeight: 700 }}
                                                        >
                                                            Switch to Bus / Partner Shop Pickup
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                        </section>
                                    )}

                                    {selectedOrder.deliveryMode === 'Home Delivery' && (
                                        <section className="customer-info-pane" style={{borderColor: '#0ea5e9', background: '#f0f9ff', marginBottom: '12px'}}>
                                            <div className="pane-header" style={{background: '#e0f2fe', borderBottomColor: '#bae6fd'}}>
                                                <div className="icon-circle" style={{background: '#0284c7', color: 'white'}}><Truck size={18}/></div>
                                                <h3>Delhivery Door-to-Door Dispatch</h3>
                                            </div>
                                            <div className="pane-content">
                                                <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '10px'}}>
                                                    <div className="data-row">
                                                        <span className="data-label" style={{color: '#0369a1'}}>Waybill (AWB)</span>
                                                        <span className="data-value" style={{color: '#0c4a6e', fontWeight: '800'}}>{selectedOrder.delhiveryDetails?.waybill || 'Not Manifested Yet'}</span>
                                                    </div>
                                                    <div className="data-row">
                                                        <span className="data-label" style={{color: '#0369a1'}}>Courier Status</span>
                                                        <span className="data-value" style={{color: '#0c4a6e', fontWeight: '700'}}>{selectedOrder.delhiveryDetails?.courierStatus || selectedOrder.status}</span>
                                                    </div>
                                                </div>
                                                {selectedOrder.delhiveryDetails?.courierStatusLocation && (
                                                    <div className="data-row" style={{marginBottom: '10px'}}>
                                                        <span className="data-label" style={{color: '#0369a1'}}>Last Scan Location</span>
                                                        <span className="data-value" style={{color: '#0c4a6e'}}>{selectedOrder.delhiveryDetails.courierStatusLocation}</span>
                                                    </div>
                                                )}
                                                <div style={{display: 'flex', gap: '8px', flexWrap: 'wrap'}}>
                                                    {!selectedOrder.delhiveryDetails?.waybill && (
                                                        (Number(selectedOrder.advancePaymentDetails?.balanceDue || 0) > 0 && selectedOrder.paymentDetails?.method !== 'PARTNER_COD') ? (
                                                            <div style={{ background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', padding: '8px 12px', borderRadius: '8px', fontSize: '12px', fontWeight: 700 }}>
                                                                ⚠️ Full Payment Required before Delhivery dispatch (Balance Due: ₹{Number(selectedOrder.advancePaymentDetails.balanceDue).toFixed(2)})
                                                            </div>
                                                        ) : (
                                                            <button
                                                                type="button"
                                                                onClick={async () => {
                                                                    try {
                                                                        const res = await api.post(`/delivery/orders/${selectedOrder._id}/delhivery/create`);
                                                                        const updated = res.data.order;
                                                                        setSelectedOrder(updated);
                                                                        setOrders(prev => prev.map(o => o._id === updated._id ? { ...o, ...updated } : o));
                                                                        toast.success(`Delhivery AWB generated: ${res.data.waybill}`);
                                                                    } catch (e) {
                                                                        toast.error(e.response?.data?.message || 'Failed to create Delhivery shipment');
                                                                    }
                                                                }}
                                                                style={{ background: '#0284c7', color: '#fff', border: 'none', padding: '7px 12px', borderRadius: '8px', cursor: 'pointer', fontWeight: 700, fontSize: '12px' }}
                                                            >
                                                                Create Delhivery Shipment (Generate AWB)
                                                            </button>
                                                        )
                                                    )}
                                                    {selectedOrder.delhiveryDetails?.waybill && (
                                                        <>
                                                            <button
                                                                type="button"
                                                                onClick={async () => {
                                                                    try {
                                                                        const res = await api.get(`/delivery/orders/${selectedOrder._id}/delhivery/track`);
                                                                        const updated = res.data.order;
                                                                        setSelectedOrder(updated);
                                                                        setOrders(prev => prev.map(o => o._id === updated._id ? { ...o, ...updated } : o));
                                                                        toast.success(`Synced: ${res.data.tracking?.courierStatus || updated.status}`);
                                                                    } catch (e) {
                                                                        toast.error(e.response?.data?.message || 'Tracking sync failed');
                                                                    }
                                                                }}
                                                                style={{ background: '#0d9488', color: '#fff', border: 'none', padding: '7px 12px', borderRadius: '8px', cursor: 'pointer', fontWeight: 700, fontSize: '12px' }}
                                                            >
                                                                Sync Delhivery Tracking
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={async () => {
                                                                    try {
                                                                        const res = await api.get(`/delivery/orders/${selectedOrder._id}/delhivery/label`);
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
                                                                    } catch (e) {
                                                                        toast.error(e.response?.data?.message || 'Failed to fetch packing slip');
                                                                    }
                                                                }}
                                                                style={{ background: '#334155', color: '#fff', border: 'none', padding: '7px 12px', borderRadius: '8px', cursor: 'pointer', fontWeight: 700, fontSize: '12px' }}
                                                            >
                                                                Print Shipping Label
                                                            </button>
                                                        </>
                                                    )}
                                                </div>
                                            </div>
                                        </section>
                                    )}

                                    {selectedOrder.dispatchDetails && selectedOrder.deliveryMode !== 'Home Delivery' && (
                                        <section className="customer-info-pane" style={{borderColor: '#3b82f6', background: '#eff6ff'}}>
                                            <div className="pane-header" style={{background: '#dbeafe', borderBottomColor: '#bfdbfe'}}>
                                                <div className="icon-circle" style={{background: '#3b82f6', color: 'white'}}><Truck size={18}/></div>
                                                <h3>Logistics & Dispatch</h3>
                                            </div>
                                            <div className="pane-content">
                                                <div className="data-row" style={{marginBottom: '10px', background: '#dbeafe', padding: '8px', borderRadius: '8px'}}>
                                                    <span className="data-label" style={{color: '#3b82f6', fontWeight: 'bold'}}>Assigned Courier Partner</span>
                                                    <span className="data-value" style={{color: '#1d4ed8', fontSize: '1.1rem', fontWeight: '800'}}>
                                                        {selectedOrder.dispatchDetails.deliveryBoyName || 'Official Dispatcher'} 
                                                        {selectedOrder.dispatchDetails.deliveryBoyMobile && <span style={{fontSize: '0.85rem', fontWeight: 'normal', color: '#3b82f6', marginLeft: '5px'}}>({selectedOrder.dispatchDetails.deliveryBoyMobile})</span>}
                                                    </span>
                                                </div>
                                                <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px'}}>
                                                    <div className="data-row">
                                                        <span className="data-label" style={{color: '#3b82f6'}}>Vehicle Name</span>
                                                        <span className="data-value" style={{color: '#1d4ed8'}}>{selectedOrder.dispatchDetails.vehicleName || selectedOrder.dispatchDetails.busName || 'Express'}</span>
                                                    </div>
                                                    <div className="data-row">
                                                        <span className="data-label" style={{color: '#3b82f6'}}>Registration No.</span>
                                                        <span className="data-value" style={{color: '#1d4ed8'}}>{selectedOrder.dispatchDetails.busNumber}</span>
                                                    </div>
                                                </div>
                                                <div className="data-row">
                                                    <span className="data-label" style={{color: '#3b82f6'}}>Bus Conductor Contact</span>
                                                    <span className="data-value" style={{color: '#1d4ed8'}}>{selectedOrder.dispatchDetails.conductorNumber || 'Not Set'}</span>
                                                </div>
                                                <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px', marginBottom: '10px'}}>
                                                    <div className="data-row">
                                                        <span className="data-label" style={{color: '#3b82f6'}}>Pickup Scenario</span>
                                                        <span className="data-value" style={{color: '#1d4ed8'}}>{selectedOrder.busPickupType || selectedOrder.deliveryMode || 'Partner Shop'}</span>
                                                    </div>
                                                    <div className="data-row">
                                                        <span className="data-label" style={{color: '#3b82f6'}}>Driver Name & Mobile</span>
                                                        <span className="data-value" style={{color: '#1d4ed8'}}>{selectedOrder.dispatchDetails.driverName || 'N/A'} ({selectedOrder.dispatchDetails.conductorNumber || 'Not Set'})</span>
                                                    </div>
                                                </div>
                                                <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px', marginBottom: '10px'}}>
                                                    <div className="data-row">
                                                        <span className="data-label" style={{color: '#3b82f6'}}>Pickup Location / Stop</span>
                                                        <span className="data-value" style={{color: '#1d4ed8'}}>{selectedOrder.dispatchDetails.pickupLocation || selectedOrder.dispatchDetails.pickupStoppage || 'N/A'}</span>
                                                    </div>
                                                    <div className="data-row">
                                                        <span className="data-label" style={{color: '#3b82f6'}}>ETA & Delay</span>
                                                        <span className="data-value" style={{color: '#1d4ed8'}}>
                                                            {selectedOrder.dispatchDetails.estimatedArrivalTime || 'TBD'}
                                                            {selectedOrder.dispatchDetails.delayMinutes > 0 ? ` (+${selectedOrder.dispatchDetails.delayMinutes}m delay)` : ''}
                                                        </span>
                                                    </div>
                                                </div>
                                                {selectedOrder.partnerShop && (selectedOrder.partnerShop.shopName || selectedOrder.partnerShop.amountAdminToCollectFromPartner > 0) && (
                                                    <div style={{ background: '#fff', border: '1px solid #bfdbfe', borderRadius: '10px', padding: '10px', marginBottom: '10px', fontSize: '12px' }}>
                                                        <div><strong>Village Partner:</strong> {selectedOrder.partnerShop.shopName || 'N/A'} {selectedOrder.partnerShop.partnerMobile ? `(${selectedOrder.partnerShop.partnerMobile})` : ''}</div>
                                                        <div><strong>To Collect from Customer:</strong> ₹{selectedOrder.partnerShop.amountToCollectFromCustomer || 0}</div>
                                                        <div>
                                                            <strong>Admin Collects from Partner:</strong> ₹{selectedOrder.partnerShop.amountAdminToCollectFromPartner || 0}
                                                            {selectedOrder.partnerShop.adminSettlementStatus && ` (${selectedOrder.partnerShop.adminSettlementStatus})`}
                                                        </div>
                                                        {selectedOrder.partnerShop.codCollected && selectedOrder.partnerShop.adminSettlementStatus === 'Pending' && (
                                                            <button
                                                                type="button"
                                                                onClick={async () => {
                                                                    try {
                                                                        const res = await api.post(`/partner-shop/orders/${selectedOrder._id}/settle-admin`, { settlementNote: 'Settled from Admin Panel' });
                                                                        const updated = res.data.order;
                                                                        setSelectedOrder(updated);
                                                                        setOrders(prev => prev.map(o => o._id === updated._id ? { ...o, ...updated } : o));
                                                                        toast.success('Partner COD settled with Admin!');
                                                                    } catch (e) {
                                                                        toast.error(e.response?.data?.message || 'Settlement failed');
                                                                    }
                                                                }}
                                                                style={{ marginTop: '6px', background: '#059669', color: '#fff', border: 'none', padding: '5px 10px', borderRadius: '6px', cursor: 'pointer', fontWeight: 700 }}
                                                            >
                                                                Mark Cash Collected from Partner
                                                            </button>
                                                        )}
                                                    </div>
                                                )}
                                                <div style={{ background: '#fff', border: '1px solid #bfdbfe', borderRadius: '10px', padding: '10px', marginBottom: '10px', fontSize: '12px' }}>
                                                    <strong>Schedule / Delay Update & Actions</strong>
                                                    <div style={{ display: 'flex', gap: '6px', marginTop: '6px', flexWrap: 'wrap' }}>
                                                        <input type="number" placeholder="Delay (mins)" value={scheduleForm.delayMinutes} onChange={e => setScheduleForm(p => ({ ...p, delayMinutes: e.target.value }))} style={{ width: '95px', padding: '4px 6px', borderRadius: '6px', border: '1px solid #cbd5e1' }} />
                                                        <input type="text" placeholder="New ETA (e.g. 05:30 PM)" value={scheduleForm.estimatedArrivalTime} onChange={e => setScheduleForm(p => ({ ...p, estimatedArrivalTime: e.target.value }))} style={{ flex: 1, minWidth: '120px', padding: '4px 6px', borderRadius: '6px', border: '1px solid #cbd5e1' }} />
                                                        <input type="text" placeholder="Delay note" value={scheduleForm.scheduleNote} onChange={e => setScheduleForm(p => ({ ...p, scheduleNote: e.target.value }))} style={{ flex: 1, minWidth: '120px', padding: '4px 6px', borderRadius: '6px', border: '1px solid #cbd5e1' }} />
                                                        <button
                                                            type="button"
                                                            onClick={async () => {
                                                                try {
                                                                    const res = await api.patch(`/delivery/orders/${selectedOrder._id}/schedule`, scheduleForm);
                                                                    const updated = res.data.order;
                                                                    setSelectedOrder(updated);
                                                                    setOrders(prev => prev.map(o => o._id === updated._id ? { ...o, ...updated } : o));
                                                                    toast.success('Bus schedule updated & customer notified!');
                                                                } catch (e) {
                                                                    toast.error(e.response?.data?.message || 'Failed to update schedule');
                                                                }
                                                            }}
                                                            style={{ background: '#2563eb', color: '#fff', border: 'none', padding: '5px 10px', borderRadius: '6px', cursor: 'pointer', fontWeight: 700 }}
                                                        >
                                                            Update & Notify
                                                        </button>
                                                    </div>
                                                    <div style={{ display: 'flex', gap: '8px', marginTop: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                                                        {selectedOrder.status === 'In Transit' && (
                                                            <button
                                                                type="button"
                                                                onClick={async () => {
                                                                    try {
                                                                        const res = await api.post(`/delivery/orders/${selectedOrder._id}/reached-destination`);
                                                                        const updated = res.data.order;
                                                                        setSelectedOrder(updated);
                                                                        setOrders(prev => prev.map(o => o._id === updated._id ? { ...o, ...updated } : o));
                                                                        toast.success('Marked reached & notified!');
                                                                    } catch (e) {
                                                                        toast.error(e.response?.data?.message || 'Failed');
                                                                    }
                                                                }}
                                                                style={{ background: '#0d9488', color: '#fff', border: 'none', padding: '5px 10px', borderRadius: '6px', cursor: 'pointer', fontWeight: 700 }}
                                                            >
                                                                Mark Reached Destination
                                                            </button>
                                                        )}
                                                        {selectedOrder.busPickupType === 'Direct Bus' && selectedOrder.status !== 'Delivered' && (
                                                            <button
                                                                type="button"
                                                                onClick={async () => {
                                                                    try {
                                                                        const res = await api.post(`/delivery/orders/${selectedOrder._id}/direct-handover-otp`, { cashCollected: true });
                                                                        const updated = res.data.order;
                                                                        setSelectedOrder(updated);
                                                                        setOrders(prev => prev.map(o => o._id === updated._id ? { ...o, ...updated } : o));
                                                                        toast.success('Direct Bus Pickup marked Delivered!');
                                                                    } catch (e) {
                                                                        toast.error(e.response?.data?.message || 'Failed');
                                                                    }
                                                                }}
                                                                style={{ background: '#16a34a', color: '#fff', border: 'none', padding: '5px 10px', borderRadius: '6px', cursor: 'pointer', fontWeight: 700 }}
                                                            >
                                                                Mark Direct Bus Pickup Delivered
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                                <div className="data-row" style={{marginTop: '10px'}}>
                                                    <span className="data-label" style={{color: '#3b82f6'}}>Vehicle Photo Identity</span>
                                                    <div 
                                                        className="bus-image-preview" 
                                                        style={{
                                                            marginTop: '6px', 
                                                            borderRadius: '12px', 
                                                            overflow: 'hidden', 
                                                            border: '2px solid white',
                                                            boxShadow: '0 4px 12px rgba(59, 130, 246, 0.15)',
                                                            background: '#f1f5f9',
                                                            cursor: 'pointer',
                                                            height: '100px'
                                                        }}
                                                        onClick={() => {
                                                            const finalImg = selectedOrder.dispatchDetails.busId?.image || selectedOrder.dispatchDetails.busImage;
                                                            if (finalImg) setImageModalSrc(finalImg);
                                                        }}
                                                    >
                                                        {(() => {
                                                            const liveImage = selectedOrder.dispatchDetails.busId?.image;
                                                            const snapshotImage = selectedOrder.dispatchDetails.busImage;
                                                            const finalImage = liveImage || snapshotImage;
 
                                                            if (!finalImage) return <div style={{padding: '30px', textAlign: 'center', fontSize: '11px', color: '#94a3b8'}}>No Identity Photo Loaded</div>;
 
                                                            const resolvedUrl = finalImage.startsWith('http') 
                                                                ? finalImage 
                                                                : `${API_BASE_URL}${finalImage.startsWith('/') ? '' : '/'}${finalImage}`;
 
                                                            return (
                                                                <img 
                                                                    src={resolvedUrl} 
                                                                    alt="Bus" 
                                                                    style={{width: '100%', height: '100%', objectFit: 'cover'}} 
                                                                />
                                                            );
                                                        })()}
                                                        <div className="zoom-hint">CLICK TO ZOOM</div>
                                                    </div>
                                                </div>
                                            </div>
                                        </section>
                                    )}
                                </div>

                                <section className="items-info-pane">
                                    <div className="pane-header">
                                        <div className="icon-circle"><ShoppingBag size={18}/></div>
                                        <h3>Medicines Ordered</h3>
                                    </div>
                                    <div className="premium-medicine-list">
                                        {selectedOrder.items.map((item, idx) => {
                                            const qty = Number(item.quantity) || 1;
                                            const lineTotal = Number(item.price) || 0;
                                            const unitPrice = qty > 0 ? lineTotal / qty : lineTotal;
                                            return (
                                                <div key={idx} className="premium-med-card">
                                                    <div className="med-main">
                                                        <div className="med-info">
                                                            <span className="name">{item.name || item.medicineName}</span>
                                                            <span className="meta">Qty: {qty} • Unit Price: ₹{unitPrice.toFixed(2)}</span>
                                                        </div>
                                                        <div className="med-price-total">₹{lineTotal.toFixed(2)}</div>
                                                    </div>
                                                {(item.time || item.frequency || item.foodRelation) && (
                                                    <div className="dosage-strip">
                                                        <Clock size={12} />
                                                        <span>{item.frequency}</span>
                                                        <span className="dot">•</span>
                                                        <span>{item.time}</span>
                                                        <span className="dot">•</span>
                                                        <span>{item.foodRelation}</span>
                                                    </div>
                                                )}
                                                    </div>
                                                );
                                            })}
                                    </div>
                                </section>
                            </div>

                            <div className="modal-summary-footer">
                                <div className="summary-details">
                                    <div className="summary-row">
                                        <span>Subtotal</span>
                                        <span>₹{selectedOrder.totalAmount.toFixed(2)}</span>
                                    </div>
                                    <div className="summary-row">
                                        <span>Processing Fee</span>
                                        <span className="free">FREE</span>
                                    </div>
                                    <div className="summary-row grand-total">
                                        <span>Grand Total</span>
                                        <span>₹{selectedOrder.totalAmount.toFixed(2)}</span>
                                    </div>
                                    {selectedOrder.advancePaymentDetails?.isAdvanceOrder && (
                                        <>
                                            <div className="summary-row" style={{ color: '#15803d', fontWeight: '700' }}>
                                                <span>Advance Paid</span>
                                                <span>₹{(Number(selectedOrder.advancePaymentDetails.advanceAmountPaid) || 0).toFixed(2)}</span>
                                            </div>
                                            {(Number(selectedOrder.advancePaymentDetails.balanceDue) || 0) > 0 && (
                                                <div className="summary-row" style={{ color: '#b45309', fontWeight: '800' }}>
                                                    <span>Pending Half Payment</span>
                                                    <span>₹{Number(selectedOrder.advancePaymentDetails.balanceDue).toFixed(2)}</span>
                                                </div>
                                            )}
                                        </>
                                    )}
                                </div>
                            </div>
                        </div>

                        <div className="modal-actions-premium">
                            <button className="btn-glass-secondary" onClick={() => handleCopyTrackLink(selectedOrder._id)} style={{marginRight: 'auto', display: 'flex', gap: '8px', alignItems: 'center', background: '#f8fafc', border: '1px solid #e2e8f0', padding: '10px 15px', borderRadius: '12px', cursor: 'pointer', fontWeight: '600', color: '#475569'}}>
                                <Share2 size={18} /> Share Tracker
                            </button>
                            <button className="btn-glass-cancel" onClick={() => setIsModalOpen(false)}>Close View</button>
                            {selectedOrder.status === 'Payment Pending' && (
                                <button className="btn-glass-primary" onClick={() => {
                                    handleUpdateStatus(selectedOrder._id, 'Processing', 'Verified from details modal');
                                    setIsModalOpen(false);
                                }}>
                                    <CheckCircle size={18} /> Confirm Payment
                                </button>
                            )}
                            {selectedOrder.status === 'Processing' && (
                                <button className="btn-glass-primary" style={{ background: '#3b82f6', color: '#ffffff' }} onClick={() => {
                                    handleUpdateStatus(selectedOrder._id, 'Ready for Packing', 'Marked as Ready for Packing from details modal');
                                    setIsModalOpen(false);
                                }}>
                                    <Package size={18} /> Mark Packed
                                </button>
                            )}
                            {selectedOrder.status === 'Ready for Packing' && (
                                <button className="btn-glass-primary" style={{ background: '#10b981', color: '#ffffff' }} onClick={() => {
                                    handleUpdateStatus(selectedOrder._id, 'Ready for Dispatch', 'Marked as Ready for Dispatch from details modal');
                                    setIsModalOpen(false);
                                }}>
                                    <Truck size={18} /> Mark Ready for Dispatch
                                </button>
                            )}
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
                            alt="Full View" 
                        />
                    </div>
                </div>
            )}

            <SwitchDeliveryModal
                isOpen={switchModal.isOpen}
                order={switchModal.order}
                targetMode={switchModal.targetMode}
                loading={switchModal.loading}
                onClose={() => setSwitchModal({ isOpen: false, order: null, targetMode: 'Home Delivery', loading: false })}
                onConfirm={async (inputVal) => {
                    const { order, targetMode } = switchModal;
                    if (!order) return;
                    setSwitchModal(prev => ({ ...prev, loading: true }));
                    try {
                        const res = await api.patch(`/orders/${order._id}/delivery-mode`, {
                            deliveryMode: targetMode,
                            shippingAddress: targetMode === 'Home Delivery'
                                ? { zip: inputVal }
                                : { villageName: inputVal }
                        });
                        const updated = res.data.order;
                        setSelectedOrder(updated);
                        setOrders(prev => prev.map(o => o._id === updated._id ? { ...o, ...updated } : o));
                        toast.success(res.data.message || `Switched to ${targetMode}`);
                        setSwitchModal({ isOpen: false, order: null, targetMode: 'Home Delivery', loading: false });
                    } catch (e) {
                        toast.error(e.response?.data?.message || 'Failed to switch delivery mode');
                        setSwitchModal(prev => ({ ...prev, loading: false }));
                    }
                }}
            />
        </div>
    );
};

export default AdminPharmacyOrders;
