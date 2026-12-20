import React, { useState, useEffect } from 'react';
import api from '../../services/api';
import { MapPin, Plus, Trash, Truck, Clock, Navigation, PlusCircle, LayoutGrid, ChevronRight, Settings, Edit2, Trash2, CheckCircle, AlertTriangle, X, Moon } from 'lucide-react';
import './AdminDelivery.css';

const AdminDelivery = () => {
    const [routes, setRoutes] = useState([]);
    const [routeName, setRouteName] = useState('');
    const [stops, setStops] = useState([{ stopName: '', travelMinutes: 0 }]);
    const [selectedRoute, setSelectedRoute] = useState(null);
    const [loading, setLoading] = useState(true);
    const [viewMode, setViewMode] = useState('empty');
    const [editRouteId, setEditRouteId] = useState(null);
    const [pincodeVillages, setPincodeVillages] = useState([]);
    const [selectedPin, setSelectedPin] = useState('');
    const [selectedVillage, setSelectedVillage] = useState('');

    // Custom Modal State
    const [modal, setModal] = useState({
        isOpen: false,
        type: 'success', 
        title: '',
        message: '',
        onConfirm: null
    });

    useEffect(() => {
        fetchRoutes();
        api.get('/settings/pharmacy/public')
            .then(res => {
                const pv = Array.isArray(res.data?.pincodeVillages) ? res.data.pincodeVillages : [];
                const parsed = pv
                    .map(item => ({
                        pincode: String(item.pincode || '').trim(),
                        villages: String(item.villages || '')
                            .split(',')
                            .map(v => v.trim())
                            .filter(Boolean)
                    }))
                    .filter(item => item.pincode || item.villages.length > 0);
                setPincodeVillages(parsed);
                if (parsed.length > 0) {
                    setSelectedPin(parsed[0].pincode);
                    setSelectedVillage(parsed[0].villages[0] || '');
                }
            })
            .catch(() => {});
    }, []);

    const fetchRoutes = async () => {
        try {
            const res = await api.get('/delivery/routes?limit=100');
            setRoutes(res.data.routes || res.data);
            setLoading(false);
        } catch (err) {
            console.error(err);
            setLoading(false);
        }
    };

    const triggerModal = (type, title, message, onConfirm = null) => {
        setModal({ isOpen: true, type, title, message, onConfirm });
    };

    const closeModal = () => setModal({ ...modal, isOpen: false });

    const handleAddStop = () => setStops([...stops, { stopName: '', travelMinutes: 0 }]);

    const availableVillagesForPin = (() => {
        if (!selectedPin) {
            return Array.from(new Set(pincodeVillages.flatMap(p => p.villages)));
        }
        const match = pincodeVillages.find(p => p.pincode === selectedPin);
        return match ? match.villages : [];
    })();

    const handleAddSelectedVillageStop = () => {
        const villageToAdd = (selectedVillage || '').trim();
        if (!villageToAdd) return;
        if (stops.length === 1 && !String(stops[0]?.stopName || '').trim()) {
            setStops([{ stopName: villageToAdd, travelMinutes: 0 }]);
            return;
        }
        if (stops.some(s => String(s?.stopName || '').trim().toLowerCase() === villageToAdd.toLowerCase())) {
            triggerModal('error', 'Duplicate Stop', `${villageToAdd} is already added to this route.`);
            return;
        }
        setStops([...stops, { stopName: villageToAdd, travelMinutes: 0 }]);
    };
    
    const handleStopChange = (index, field, value) => {
        const newStops = [...stops];
        newStops[index] = {
            ...newStops[index],
            [field]: field === 'travelMinutes' ? Math.max(0, Number(value) || 0) : value
        };
        setStops(newStops);
    };

    const handleRemoveStop = (index) => {
        if (stops.length > 1) {
            setStops(stops.filter((_, i) => i !== index));
        }
    };

    const handleSaveRoute = async (e) => {
        e.preventDefault();
        try {
            const cleanStops = stops
                .map(s => ({
                    stopName: String(s?.stopName || '').trim(),
                    travelMinutes: Math.max(0, Number(s?.travelMinutes) || 0)
                }))
                .filter(s => s.stopName !== '');
            const payload = { routeName, stops: cleanStops };
            if (editRouteId) {
                await api.put(`/delivery/routes/${editRouteId}`, payload);
                triggerModal('success', 'Route Updated', 'Route and stoppage travel times have been updated.');
            } else {
                await api.post('/delivery/routes', payload);
                triggerModal('success', 'Route Activated', 'A new route with stoppage travel times has been created.');
            }
            setRouteName('');
            setStops([{ stopName: '', travelMinutes: 0 }]);
            setEditRouteId(null);
            fetchRoutes();
            setViewMode('empty');
        } catch (err) {
            triggerModal('error', 'Action Failed', err.response?.data?.message || 'Failed to save the route identity.');
        }
    };

    const handleEditRoute = (e, route) => {
        e.stopPropagation();
        setEditRouteId(route._id);
        setRouteName(route.routeName);
        const mappedStops = (route.stops || []).map(s =>
            typeof s === 'string'
                ? { stopName: s, travelMinutes: 0 }
                : { stopName: s?.stopName || '', travelMinutes: Number(s?.travelMinutes) || 0 }
        );
        setStops(mappedStops.length > 0 ? mappedStops : [{ stopName: '', travelMinutes: 0 }]);
        setViewMode('create');
    };

    const handleDeleteRoute = (e, routeId) => {
        e.stopPropagation();
        triggerModal('confirm', 'Confirm Deletion', 'Are you sure you want to permanently remove this route identity? This action cannot be undone.', async () => {
            try {
                await api.delete(`/delivery/routes/${routeId}`);
                fetchRoutes();
                if (selectedRoute?._id === routeId) {
                    setSelectedRoute(null);
                    setViewMode('empty');
                }
                triggerModal('success', 'Route Deleted', 'The identity has been purged from the system.');
            } catch (err) {
                triggerModal('error', 'Deletion Blocked', err.response?.data?.message || 'Could not delete route.');
            }
        });
    };

    const selectRoute = async (route) => {
        setSelectedRoute(route);
        setViewMode('details');
    };

    return (
        <div className="admin-delivery-premium">
            {/* Custom Modal */}
            {modal.isOpen && (
                <div className="custom-modal-overlay">
                    <div className="custom-modal-card animate-pop-in">
                        <div className={`modal-icon-wrap ${modal.type}`}>
                            {modal.type === 'success' && <CheckCircle size={40} />}
                            {modal.type === 'error' && <AlertTriangle size={40} />}
                            {modal.type === 'confirm' && <Navigation size={40} />}
                        </div>
                        <h2>{modal.title}</h2>
                        <p>{modal.message}</p>
                        <div className="modal-actions-p">
                            {modal.type === 'confirm' ? (
                                <>
                                    <button className="btn-modal-cancel" onClick={closeModal}>Cancel</button>
                                    <button className="btn-modal-confirm" onClick={() => { modal.onConfirm(); closeModal(); }}>Confirm</button>
                                </>
                            ) : (
                                <button className="btn-modal-primary" onClick={closeModal}>Got it</button>
                            )}
                        </div>
                    </div>
                </div>
            )}

            <header className="page-header-admin">
                <div className="title-area">
                    <h1>Logistics Command Center</h1>
                    <p>Standardized management for routes and fleet scheduling</p>
                </div>
            </header>

            <div className="delivery-master-container">
                <aside className="route-navigator">
                    <div className="nav-header">
                        <div className="h-top">
                            <h3>Route Navigator</h3>
                            <span className="count-pill">{routes.length}</span>
                        </div>
                        <button className="btn-add-primary" onClick={() => {
                            setEditRouteId(null);
                            setRouteName('');
                            setStops([{ stopName: '', travelMinutes: 0 }]);
                            setViewMode('create');
                        }}>
                            <Plus size={18} /> New Route Identity
                        </button>
                    </div>

                    <div className="nav-list">
                        {routes.map(r => (
                            <div 
                                key={r._id} 
                                className={`route-nav-item ${selectedRoute?._id === r._id && viewMode === 'details' ? 'active' : ''}`}
                                onClick={() => selectRoute(r)}
                            >
                                <div className="nav-item-icon">
                                    <Navigation size={18} />
                                </div>
                                <div className="nav-item-info">
                                    <span className="nav-name">{r.routeName}</span>
                                    <span className="nav-meta">{r.stops.length} Stops configured</span>
                                </div>
                                <div className="nav-actions">
                                    <button className="nav-btn edit" onClick={(e) => handleEditRoute(e, r)}>
                                        <Edit2 size={14} />
                                    </button>
                                    <button className="nav-btn delete" onClick={(e) => handleDeleteRoute(e, r._id)}>
                                        <Trash2 size={14} />
                                    </button>
                                </div>
                                <ChevronRight size={16} className="arr-icon" />
                            </div>
                        ))}
                    </div>
                </aside>

                <main className="delivery-workspace">
                    {viewMode === 'empty' && (
                        <div className="workspace-placeholder">
                            <div className="p-icon"><LayoutGrid size={48} /></div>
                            <h2>Welcome to Mission Control</h2>
                            <p>Select a route from the sidebar to manage its fleet, or initialize a new route identity to get started.</p>
                        </div>
                    )}

                    {viewMode === 'create' && (
                        <div className="workspace-card animate-fade-in">
                            <div className="w-header">
                                <PlusCircle className="text-primary" />
                                <div>
                                    <h3>{editRouteId ? 'Update Route Identity' : 'Initialize Route Identity'}</h3>
                                    <p>{editRouteId ? 'Modify the parameters of this existing transport line' : 'Establish the foundation for a new logistics line'}</p>
                                </div>
                            </div>
                            <form onSubmit={handleSaveRoute} className="w-form">
                                <div className="w-group">
                                    <label>Route Identity Name</label>
                                    <input 
                                        type="text" 
                                        value={routeName} 
                                        onChange={(e) => setRouteName(e.target.value)}
                                        placeholder="e.g. North City Bypass (Line 104)"
                                        required
                                    />
                                </div>
                                <div className="w-group">
                                    <label>Defined Stops (Sequential Order)</label>
                                    {pincodeVillages.length > 0 && (
                                        <div style={{ display: 'flex', gap: '8px', marginBottom: '12px', flexWrap: 'wrap', background: '#f8fafc', padding: '10px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                                            <select
                                                value={selectedPin}
                                                onChange={(e) => {
                                                    const nextPin = e.target.value;
                                                    setSelectedPin(nextPin);
                                                    const match = pincodeVillages.find(p => p.pincode === nextPin);
                                                    setSelectedVillage(match?.villages?.[0] || '');
                                                }}
                                                style={{ minWidth: '140px', padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff' }}
                                            >
                                                <option value="">All PIN Codes</option>
                                                {pincodeVillages.map((p, idx) => (
                                                    <option key={idx} value={p.pincode}>{p.pincode}</option>
                                                ))}
                                            </select>
                                            <select
                                                value={selectedVillage}
                                                onChange={(e) => setSelectedVillage(e.target.value)}
                                                style={{ flex: 1, minWidth: '180px', padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff' }}
                                            >
                                                <option value="">-- Select Village / Stop --</option>
                                                {availableVillagesForPin.map((v, idx) => (
                                                    <option key={idx} value={v}>{v}</option>
                                                ))}
                                            </select>
                                            <button
                                                type="button"
                                                onClick={handleAddSelectedVillageStop}
                                                disabled={!selectedVillage}
                                                style={{ padding: '8px 14px', borderRadius: '8px', border: 'none', background: '#2563eb', color: '#fff', fontWeight: 700, cursor: selectedVillage ? 'pointer' : 'not-allowed', opacity: selectedVillage ? 1 : 0.6 }}
                                            >
                                                + Add Village Stop
                                            </button>
                                        </div>
                                    )}
                                    <div className="stops-sequence">
                                        {stops.map((stop, index) => (
                                            <div key={index} className="stop-input-row" style={{ gap: '8px', alignItems: 'center' }}>
                                                <div className="stop-idx">{index + 1}</div>
                                                <input 
                                                    type="text" 
                                                    value={stop.stopName} 
                                                    onChange={(e) => handleStopChange(index, 'stopName', e.target.value)}
                                                    placeholder="Select village above or enter stop name"
                                                    required
                                                    style={{ flex: 2 }}
                                                />
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', minWidth: '145px' }}>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        value={stop.travelMinutes}
                                                        onChange={(e) => handleStopChange(index, 'travelMinutes', e.target.value)}
                                                        placeholder="0"
                                                        title="Minutes from start point (e.g. 20)"
                                                        style={{ width: '72px', textAlign: 'center' }}
                                                    />
                                                    <span style={{ fontSize: '12px', color: '#64748b', fontWeight: '600', whiteSpace: 'nowrap' }}>mins</span>
                                                </div>
                                                {stops.length > 1 && (
                                                    <button type="button" className="btn-rem-stop" onClick={() => handleRemoveStop(index)}>
                                                        <Trash size={14} />
                                                    </button>
                                                )}
                                            </div>
                                        ))}
                                        <button type="button" className="btn-add-stop-w" onClick={handleAddStop}>
                                            <Plus size={16} /> Add Custom Station
                                        </button>
                                    </div>
                                </div>
                                <div className="w-actions">
                                    <button type="button" className="btn-sec" onClick={() => setViewMode('empty')}>Cancel</button>
                                    <button type="submit" className="btn-pri">{editRouteId ? 'Update Identity' : 'Activate Route Identity'}</button>
                                </div>
                            </form>
                        </div>
                    )}

                    {viewMode === 'details' && selectedRoute && (
                        <div className="workspace-details animate-fade-in">
                            <div className="details-header-card">
                                <div className="h-left-p">
                                    <Truck size={32} className="text-primary" />
                                    <div>
                                        <h2>{selectedRoute.routeName}</h2>
                                        <div className="h-stops-p">
                                            {(selectedRoute.stops || []).map((s, i) => {
                                                const name = typeof s === 'string' ? s : s?.stopName;
                                                const mins = typeof s === 'string' ? 0 : (Number(s?.travelMinutes) || 0);
                                                return (
                                                    <span key={i}>
                                                        {name}{mins > 0 ? ` (${mins}m)` : ''}
                                                        {i < selectedRoute.stops.length - 1 ? ' → ' : ''}
                                                    </span>
                                                );
                                            })}
                                        </div>
                                    </div>
                                </div>
                                <div className="h-right-p">
                                    <div className="stat-box">
                                        <span className="s-val">{(selectedRoute.stops || []).length}</span>
                                        <span className="s-lbl">Stoppages</span>
                                    </div>
                                </div>
                            </div>

                            <div className="fleet-management-sec">
                                <div className="fleet-header-row">
                                    <h3>Stoppages &amp; Arrival Travel Times</h3>
                                    <button className="btn-add-fleet-trigger" onClick={(e) => handleEditRoute(e, selectedRoute)}>
                                        <Edit2 size={15} /> Edit Route &amp; Times
                                    </button>
                                </div>
                                <div style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: '10px', padding: '12px 14px', marginBottom: '14px', fontSize: '13px', color: '#0369a1' }}>
                                    <strong>Guest Bus Mode:</strong> Delivery Boy enters the Bus Number, Driver Phone, Start Time, and Photo at handover. ETA is automatically calculated from the stoppage travel minutes below.
                                </div>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                    {(selectedRoute.stops || []).map((s, idx) => {
                                        const name = typeof s === 'string' ? s : s?.stopName;
                                        const mins = typeof s === 'string' ? 0 : (Number(s?.travelMinutes) || 0);
                                        return (
                                            <div key={idx} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', background: '#fff', border: '1px solid #e2e8f0', borderRadius: '10px' }}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                    <span className="stop-idx">{idx + 1}</span>
                                                    <strong style={{ fontSize: '14px', color: '#0f172a' }}>{name}</strong>
                                                </div>
                                                <span style={{ fontSize: '13px', fontWeight: '700', color: '#059669', background: '#ecfdf5', padding: '4px 10px', borderRadius: '999px' }}>
                                                    <Clock size={12} style={{ marginRight: '4px', verticalAlign: 'middle' }} />
                                                    {mins === 0 ? 'Start (0 min)' : `+${mins} mins from start`}
                                                </span>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>
                    )}

                </main>
            </div>
        </div>
    );
};

export default AdminDelivery;
