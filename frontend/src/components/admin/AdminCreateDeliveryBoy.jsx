import React, { useState, useEffect } from 'react';
import api from '../../services/api';
import toast from 'react-hot-toast';
import { ShieldCheck, Plus, Eye, EyeOff, KeyRound, Trash2, Edit2 } from 'lucide-react';
import './AdminLayout.css';

const PORTAL_ROLES = [
    {
        key: 'Doctor',
        label: 'Doctor Consultation Portal',
        permissions: [
            { module: 'Doctor Consultation', actions: ['view', 'edit'] },
            { module: 'Prescription Management', actions: ['view'] }
        ]
    },
    {
        key: 'Village Partner',
        label: 'Village Partner Shop Portal',
        permissions: [
            { module: 'Partner Shop', actions: ['view', 'edit'] },
            { module: 'Order Management', actions: ['view'] }
        ]
    },
    {
        key: 'Medicine Packer',
        label: 'Medicine Packing Station',
        permissions: [
            { module: 'Packing Station', actions: ['view', 'edit'] },
            { module: 'Order Management', actions: ['view', 'edit'] },
            { module: 'Delivery Management', actions: ['view', 'edit'] }
        ]
    },
    {
        key: 'Delivery Boy',
        label: 'Delivery Rider / Boy',
        permissions: [
            { module: 'Delivery Management', actions: ['view', 'edit'] },
            { module: 'Order Management', actions: ['view'] }
        ]
    }
];

const AdminCreateDeliveryBoy = () => {
    const [loading, setLoading] = useState(false);
    const [fetching, setFetching] = useState(true);
    const [showPassword, setShowPassword] = useState(false);
    const [isCreating, setIsCreating] = useState(false);
    const [staffList, setStaffList] = useState([]);
    const [partnerBalances, setPartnerBalances] = useState({ byPartnerId: {}, byMobile: {} });
    const [roleFilter, setRoleFilter] = useState('ALL');
    const [formData, setFormData] = useState({
        name: '',
        mobile: '',
        email: '',
        password: '',
        portalRole: 'Doctor',
        assignedVillage: '',
        assignedShopName: '',
        address: '',
        doctorSignature: '',
        doctorRegId: ''
    });
    const [uploadingSig, setUploadingSig] = useState(false);

    const [statusModal, setStatusModal] = useState({ show: false, staffId: null, isCurrentlySuspended: false });
    const [resetModal, setResetModal] = useState({ show: false, staffId: null, staffName: '', newPassword: '' });
    const [deleteModal, setDeleteModal] = useState({ show: false, staffId: null, staffName: '' });
    const [editModal, setEditModal] = useState({
        show: false,
        staffId: null,
        name: '',
        mobile: '',
        email: '',
        portalRole: 'Doctor',
        assignedVillage: '',
        assignedShopName: '',
        address: '',
        doctorSignature: '',
        doctorRegId: ''
    });
    const [villageOptions, setVillageOptions] = useState([]);

    useEffect(() => {
        fetchStaff();
        api.get('/settings/pharmacy/public')
            .then(res => {
                const pv = Array.isArray(res.data?.pincodeVillages) ? res.data.pincodeVillages : [];
                const opts = [];
                const seen = new Set();
                pv.forEach(item => {
                    const pin = String(item.pincode || '').trim();
                    String(item.villages || '')
                        .split(',')
                        .map(v => v.trim())
                        .filter(Boolean)
                        .forEach(v => {
                            const key = v.toLowerCase();
                            if (!seen.has(key)) {
                                seen.add(key);
                                opts.push({ village: v, pincode: pin });
                            }
                        });
                });
                setVillageOptions(opts);
            })
            .catch(() => {});
    }, []);

    const fetchStaff = async () => {
        setFetching(true);
        try {
            const [res, balRes] = await Promise.all([
                api.get('/users/staff'),
                api.get('/partner-shop/admin/pending-balances').catch(() => ({ data: { byPartnerId: {}, byMobile: {} } }))
            ]);
            const filtered = (res.data || []).filter(staff =>
                staff.roles && staff.roles.some(r => {
                    const n = String(r.name || '').toLowerCase();
                    return n.includes('doctor') || n.includes('partner') || n.includes('packer') || n.includes('packing') || n.includes('delivery') || n.includes('dispatch');
                })
            );
            setStaffList(filtered);
            setPartnerBalances(balRes?.data || { byPartnerId: {}, byMobile: {} });
        } catch (error) {
            console.error('Error fetching staff', error);
            toast.error('Failed to load staff accounts.');
        } finally {
            setFetching(false);
        }
    };

    const handleSignatureUpload = async (file, target = 'create') => {
        if (!file) return;
        setUploadingSig(true);
        try {
            const fd = new FormData();
            fd.append('image', file);
            const res = await api.post('/upload', fd, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });
            const url = res.data?.imageUrl;
            if (!url) throw new Error('No image URL returned');
            if (target === 'edit') {
                setEditModal(prev => ({ ...prev, doctorSignature: url }));
            } else {
                setFormData(prev => ({ ...prev, doctorSignature: url }));
            }
            toast.success('Doctor signature uploaded!');
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to upload signature');
        } finally {
            setUploadingSig(false);
        }
    };

    const handleChange = (e) => {
        if (e.target.name === 'mobile') {
            const val = e.target.value.replace(/\D/g, '');
            if (val.length <= 10) {
                setFormData({ ...formData, [e.target.name]: val });
            }
        } else {
            setFormData({ ...formData, [e.target.name]: e.target.value });
        }
    };

    const handleCreate = async (e) => {
        e.preventDefault();

        if (!formData.name || !formData.mobile || !formData.password) {
            return toast.error('Please fill all required fields (Name, Mobile, Password)');
        }
        if (formData.portalRole === 'Village Partner' && !formData.assignedVillage.trim()) {
            return toast.error('Assigned Village is required for Village Partner accounts');
        }
        if (formData.portalRole === 'Doctor' && !formData.doctorRegId.trim()) {
            return toast.error('Doctor Registration ID is required for Doctor accounts');
        }

        setLoading(true);
        try {
            const roleMeta = PORTAL_ROLES.find(r => r.key === formData.portalRole) || PORTAL_ROLES[0];
            const res = await api.get('/roles');
            let targetRole = (res.data || []).find(r =>
                String(r.name || '').toLowerCase() === roleMeta.key.toLowerCase()
            );

            if (!targetRole) {
                const newRoleRes = await api.post('/roles', {
                    name: roleMeta.key,
                    permissions: roleMeta.permissions
                });
                targetRole = newRoleRes.data;
            }

            await api.post('/users/staff', {
                name: formData.name,
                mobile: formData.mobile,
                email: formData.email,
                password: formData.password,
                roleId: targetRole._id,
                assignedVillage: formData.portalRole === 'Village Partner' ? formData.assignedVillage.trim() : undefined,
                assignedShopName: formData.portalRole === 'Village Partner' ? formData.assignedShopName.trim() : undefined,
                address: formData.portalRole === 'Village Partner' ? formData.address.trim() : undefined,
                doctorSignature: formData.portalRole === 'Doctor' ? formData.doctorSignature : undefined,
                doctorRegId: formData.portalRole === 'Doctor' ? formData.doctorRegId.trim() : undefined
            });

            toast.success(`${roleMeta.key} account created successfully!`);
            setFormData({
                name: '',
                mobile: '',
                email: '',
                password: '',
                portalRole: formData.portalRole,
                assignedVillage: '',
                assignedShopName: '',
                address: '',
                doctorSignature: '',
                doctorRegId: ''
            });
            setIsCreating(false);
            fetchStaff();
        } catch (error) {
            console.error('Creation Error:', error);
            toast.error(error.response?.data?.message || 'Failed to create staff account');
        } finally {
            setLoading(false);
        }
    };

    const executeToggleStatus = async () => {
        const { staffId } = statusModal;
        try {
            const res = await api.put(`/users/staff/${staffId}/status`);
            toast.success(res.data.message);
            fetchStaff();
        } catch (error) {
            toast.error(error.response?.data?.message || 'Failed to update status');
        } finally {
            setStatusModal({ show: false, staffId: null, isCurrentlySuspended: false });
        }
    };

    const executeResetPassword = async (e) => {
        e.preventDefault();
        if (!resetModal.newPassword || resetModal.newPassword.length < 6) {
            return toast.error('Password must be at least 6 characters');
        }
        try {
            await api.put(`/users/staff/${resetModal.staffId}/reset-password`, {
                newPassword: resetModal.newPassword
            });
            toast.success(`Password reset for ${resetModal.staffName}`);
            setResetModal({ show: false, staffId: null, staffName: '', newPassword: '' });
        } catch (error) {
            toast.error(error.response?.data?.message || 'Failed to reset password');
        }
    };

    const executeDeleteStaff = async () => {
        try {
            await api.delete(`/users/staff/${deleteModal.staffId}`);
            toast.success(`Deleted ${deleteModal.staffName}`);
            setDeleteModal({ show: false, staffId: null, staffName: '' });
            fetchStaff();
        } catch (error) {
            toast.error(error.response?.data?.message || 'Failed to delete account');
        }
    };

    const openEditModal = (staff) => {
        const matchedRole = PORTAL_ROLES.find(pr =>
            (staff.roles || []).some(r => {
                const n = String(r.name || '').toLowerCase();
                if (pr.key === 'Village Partner') return n.includes('partner');
                if (pr.key === 'Medicine Packer') return n.includes('pack');
                if (pr.key === 'Delivery Boy') return n.includes('delivery') || n.includes('dispatch');
                return n.includes(pr.key.toLowerCase().split(' ')[0]);
            })
        );
        setEditModal({
            show: true,
            staffId: staff._id,
            name: staff.name || '',
            mobile: staff.mobile || '',
            email: staff.email || '',
            portalRole: matchedRole ? matchedRole.key : 'Doctor',
            assignedVillage: staff.assignedVillage || '',
            assignedShopName: staff.assignedShopName || '',
            address: staff.address || '',
            doctorSignature: staff.doctorSignature || '',
            doctorRegId: staff.doctorRegId || ''
        });
    };

    const executeEditStaff = async (e) => {
        e.preventDefault();
        if (!editModal.name.trim() || !editModal.mobile.trim()) {
            return toast.error('Name and Mobile are required');
        }
        if (editModal.portalRole === 'Village Partner' && !editModal.assignedVillage.trim()) {
            return toast.error('Assigned Village is required for Village Partner accounts');
        }
        if (editModal.portalRole === 'Doctor' && !editModal.doctorRegId.trim()) {
            return toast.error('Doctor Registration ID is required for Doctor accounts');
        }
        setLoading(true);
        try {
            const roleMeta = PORTAL_ROLES.find(r => r.key === editModal.portalRole) || PORTAL_ROLES[0];
            const res = await api.get('/roles');
            let targetRole = (res.data || []).find(r =>
                String(r.name || '').toLowerCase() === roleMeta.key.toLowerCase()
            );
            if (!targetRole) {
                const newRoleRes = await api.post('/roles', {
                    name: roleMeta.key,
                    permissions: roleMeta.permissions
                });
                targetRole = newRoleRes.data;
            }

            await api.put(`/users/staff/${editModal.staffId}`, {
                name: editModal.name.trim(),
                mobile: editModal.mobile.trim(),
                email: editModal.email.trim(),
                roleId: targetRole._id,
                assignedVillage: editModal.portalRole === 'Village Partner' ? editModal.assignedVillage.trim() : '',
                assignedShopName: editModal.portalRole === 'Village Partner' ? editModal.assignedShopName.trim() : '',
                address: editModal.portalRole === 'Village Partner' ? editModal.address.trim() : '',
                doctorSignature: editModal.portalRole === 'Doctor' ? editModal.doctorSignature : '',
                doctorRegId: editModal.portalRole === 'Doctor' ? editModal.doctorRegId.trim() : ''
            });

            toast.success('Staff account updated successfully!');
            setEditModal(prev => ({ ...prev, show: false }));
            fetchStaff();
        } catch (error) {
            toast.error(error.response?.data?.message || 'Failed to update staff account');
        } finally {
            setLoading(false);
        }
    };

    const visibleStaff = staffList.filter(s => {
        if (roleFilter === 'ALL') return true;
        return (s.roles || []).some(r => String(r.name || '').toLowerCase().includes(roleFilter.toLowerCase()));
    });

    return (
        <div className="admin-delivery-premium">
            <header className="page-header-admin" style={{ marginBottom: '1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                <div className="title-area">
                    <h1 style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <ShieldCheck size={28} className="text-primary" />
                        Portal Staff & Partner Accounts
                    </h1>
                    <p>Create and manage restricted accounts for Doctor, Village Partner, Packing Station, and Delivery.</p>
                </div>
                <div>
                    <button className="btn bg-primary text-white" onClick={() => setIsCreating(!isCreating)}>
                        {isCreating ? 'Cancel' : '+ Create Staff / Partner'}
                    </button>
                </div>
            </header>

            {isCreating && (
                <div className="admin-card" style={{ maxWidth: '850px', marginBottom: '2rem' }}>
                    <form onSubmit={handleCreate} className="w-form">
                        <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1.25rem', marginBottom: '1.5rem' }}>
                            <div className="form-group">
                                <label className="form-label">Portal Role *</label>
                                <select
                                    className="form-input"
                                    name="portalRole"
                                    value={formData.portalRole}
                                    onChange={handleChange}
                                >
                                    {PORTAL_ROLES.map(r => (
                                        <option key={r.key} value={r.key}>{r.key} — {r.label}</option>
                                    ))}
                                </select>
                            </div>

                            <div className="form-group">
                                <label className="form-label">Full Name *</label>
                                <input
                                    className="form-input"
                                    name="name"
                                    value={formData.name}
                                    onChange={handleChange}
                                    placeholder="e.g. Dr. Ramesh / Chhapar Medical"
                                    required
                                />
                            </div>

                            <div className="form-group">
                                <label className="form-label">Mobile Number (Login ID) *</label>
                                <input
                                    className="form-input"
                                    type="tel"
                                    name="mobile"
                                    maxLength="10"
                                    pattern="[0-9]{10}"
                                    value={formData.mobile}
                                    onChange={handleChange}
                                    placeholder="10-digit unique mobile"
                                    required
                                />
                            </div>

                            <div className="form-group">
                                <label className="form-label">Email (Optional)</label>
                                <input
                                    className="form-input"
                                    type="email"
                                    name="email"
                                    value={formData.email}
                                    onChange={handleChange}
                                    placeholder="staff@example.com"
                                />
                            </div>

                            <div className="form-group">
                                <label className="form-label">Password *</label>
                                <div style={{ position: 'relative' }}>
                                    <input
                                        className="form-input"
                                        type={showPassword ? 'text' : 'password'}
                                        name="password"
                                        value={formData.password}
                                        onChange={handleChange}
                                        placeholder="Set a secure password"
                                        style={{ paddingRight: '40px' }}
                                        required
                                    />
                                    <div
                                        onClick={() => setShowPassword(!showPassword)}
                                        style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', cursor: 'pointer', color: '#64748b' }}
                                    >
                                        {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                                    </div>
                                </div>
                            </div>

                            {formData.portalRole === 'Village Partner' && (
                                <>
                                    <div className="form-group">
                                        <label className="form-label">Assigned Village / Town *</label>
                                        {villageOptions.length > 0 ? (
                                            <select
                                                className="form-input"
                                                name="assignedVillage"
                                                value={formData.assignedVillage}
                                                onChange={handleChange}
                                                required
                                            >
                                                <option value="">-- Select Village / Town --</option>
                                                {villageOptions.map((opt, idx) => (
                                                    <option key={idx} value={opt.village}>
                                                        {opt.village}{opt.pincode ? ` (PIN: ${opt.pincode})` : ''}
                                                    </option>
                                                ))}
                                            </select>
                                        ) : (
                                            <input
                                                className="form-input"
                                                name="assignedVillage"
                                                value={formData.assignedVillage}
                                                onChange={handleChange}
                                                placeholder="e.g. छापर or Chhapar"
                                                required
                                            />
                                        )}
                                    </div>
                                    <div className="form-group">
                                        <label className="form-label">Assigned Shop Name</label>
                                        <input
                                            className="form-input"
                                            name="assignedShopName"
                                            value={formData.assignedShopName}
                                            onChange={handleChange}
                                            placeholder="e.g. Chhapar Medical Store"
                                        />
                                    </div>
                                    <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                                        <label className="form-label">Shop Address (Shown to Customer)</label>
                                        <input
                                            className="form-input"
                                            name="address"
                                            value={formData.address}
                                            onChange={handleChange}
                                            placeholder="e.g. Main Bus Stand Road, Near Temple, Chhapar"
                                        />
                                    </div>
                                </>
                            )}

                            {formData.portalRole === 'Doctor' && (
                                <>
                                    <div className="form-group">
                                        <label className="form-label">Doctor Registration ID *</label>
                                        <input
                                            className="form-input"
                                            name="doctorRegId"
                                            value={formData.doctorRegId}
                                            onChange={handleChange}
                                            placeholder="e.g. RMC-12345"
                                            required
                                        />
                                    </div>
                                    <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                                    <label className="form-label">Doctor Signature Image (Auto-applied on Prescription PDF)</label>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
                                        <input
                                            type="file"
                                            accept="image/*"
                                            onChange={(e) => handleSignatureUpload(e.target.files?.[0], 'create')}
                                            disabled={uploadingSig}
                                            style={{ fontSize: '13px' }}
                                        />
                                        {uploadingSig && <span style={{ fontSize: '12px', color: '#64748b' }}>Uploading signature...</span>}
                                        {formData.doctorSignature && (
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#f8fafc', padding: '6px 10px', borderRadius: '8px', border: '1px solid #cbd5e1' }}>
                                                <img src={formData.doctorSignature} alt="Signature Preview" style={{ height: '38px', maxWidth: '140px', objectFit: 'contain' }} />
                                                <button
                                                    type="button"
                                                    onClick={() => setFormData(prev => ({ ...prev, doctorSignature: '' }))}
                                                    style={{ border: 'none', background: '#fee2e2', color: '#dc2626', borderRadius: '6px', padding: '4px 8px', fontSize: '11px', fontWeight: '700', cursor: 'pointer' }}
                                                >
                                                    Remove
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                </div>
                                </>
                            )}
                        </div>

                        <div className="form-actions" style={{ display: 'flex', justifyContent: 'flex-end', gap: '1rem', borderTop: '1px solid #e2e8f0', paddingTop: '1.25rem' }}>
                            <button type="button" onClick={() => setIsCreating(false)} style={{ padding: '0.5rem 1.25rem', borderRadius: '0.5rem', border: '1px solid #cbd5e1', background: 'white', cursor: 'pointer' }}>
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={loading}
                                style={{ background: '#2563eb', color: 'white', border: 'none', padding: '0.5rem 1.25rem', borderRadius: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: loading ? 'not-allowed' : 'pointer', fontWeight: '600' }}
                            >
                                <Plus size={18} /> {loading ? 'Creating...' : `Create ${formData.portalRole}`}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '1rem' }}>
                {['ALL', 'Doctor', 'Partner', 'Packer', 'Delivery'].map(tab => (
                    <button
                        key={tab}
                        type="button"
                        onClick={() => setRoleFilter(tab)}
                        style={{
                            padding: '6px 14px',
                            borderRadius: '20px',
                            border: roleFilter === tab ? 'none' : '1px solid #cbd5e1',
                            background: roleFilter === tab ? '#1e293b' : '#fff',
                            color: roleFilter === tab ? '#fff' : '#475569',
                            fontWeight: '600',
                            fontSize: '13px',
                            cursor: 'pointer'
                        }}
                    >
                        {tab === 'ALL' ? 'All Portal Staff' : tab}
                    </button>
                ))}
            </div>

            <div className="admin-card">
                {fetching ? (
                    <div style={{ padding: '2rem', textAlign: 'center' }}>Loading portal accounts...</div>
                ) : (
                    <table className="data-table">
                        <thead>
                            <tr>
                                <th>Name / Scope</th>
                                <th>Mobile</th>
                                <th>Role</th>
                                <th>Status</th>
                                <th>Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {visibleStaff.map(staff => (
                                <tr key={staff._id}>
                                    <td>
                                        <div style={{ fontWeight: 'bold' }}>{staff.name}</div>
                                        <div style={{ fontSize: '0.8rem', color: '#718096' }}>{staff.email || 'No email'}</div>
                                        {(staff.assignedVillage || staff.assignedShopName) && (
                                            <div style={{ fontSize: '0.78rem', color: '#0369a1', fontWeight: '600', marginTop: '2px' }}>
                                                Shop: {staff.assignedShopName || staff.name} ({staff.assignedVillage || 'N/A'})
                                            </div>
                                        )}
                                        {(staff.roles || []).some(r => String(r?.name || '').toLowerCase().includes('partner')) && (() => {
                                            const cleanMob = String(staff.mobile || '').replace(/\D/g, '').slice(-10);
                                            const balInfo = partnerBalances.byPartnerId?.[staff._id] || partnerBalances.byMobile?.[cleanMob];
                                            const pendingAmt = Number(balInfo?.pendingAmount || 0);
                                            const orderCnt = Number(balInfo?.orderCount || 0);
                                            return pendingAmt > 0 ? (
                                                <div style={{
                                                    display: 'inline-block',
                                                    marginTop: '5px',
                                                    padding: '2px 8px',
                                                    borderRadius: '6px',
                                                    background: '#fffbeb',
                                                    border: '1px solid #fcd34d',
                                                    color: '#b45309',
                                                    fontSize: '0.76rem',
                                                    fontWeight: '700'
                                                }}>
                                                    Cash Due to Admin: ₹{pendingAmt.toFixed(2)} ({orderCnt} {orderCnt === 1 ? 'order' : 'orders'})
                                                </div>
                                            ) : (
                                                <div style={{ fontSize: '0.75rem', color: '#047857', fontWeight: '600', marginTop: '4px' }}>
                                                    Cash Due to Admin: ₹0.00
                                                </div>
                                            );
                                        })()}
                                    </td>
                                    <td>{staff.mobile}</td>
                                    <td>
                                        {(staff.roles || []).length > 0 ? (staff.roles || []).map(r => {
                                            const roleName = String(r?.name || 'Staff');
                                            const lower = roleName.toLowerCase();
                                            const badgeStyle = lower.includes('doctor')
                                                ? { background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe' }
                                                : lower.includes('partner')
                                                    ? { background: '#ecfdf5', color: '#047857', border: '1px solid #a7f3d0' }
                                                    : lower.includes('pack')
                                                        ? { background: '#fef3c7', color: '#b45309', border: '1px solid #fde68a' }
                                                        : { background: '#f1f5f9', color: '#334155', border: '1px solid #cbd5e1' };
                                            return (
                                                <span
                                                    key={r?._id || roleName}
                                                    style={{
                                                        ...badgeStyle,
                                                        display: 'inline-block',
                                                        marginRight: '5px',
                                                        padding: '3px 10px',
                                                        borderRadius: '999px',
                                                        fontSize: '0.78rem',
                                                        fontWeight: '700'
                                                    }}
                                                >
                                                    {roleName}
                                                </span>
                                            );
                                        }) : (
                                            <span style={{ color: '#94a3b8', fontSize: '0.8rem' }}>No role</span>
                                        )}
                                    </td>
                                    <td>
                                        <button
                                            onClick={() => setStatusModal({ show: true, staffId: staff._id, isCurrentlySuspended: staff.isSuspended })}
                                            style={{
                                                background: staff.isSuspended ? '#fef2f2' : '#ecfdf5',
                                                color: staff.isSuspended ? '#ef4444' : '#10b981',
                                                border: `1px solid ${staff.isSuspended ? '#fca5a5' : '#6ee7b7'}`,
                                                padding: '4px 12px',
                                                borderRadius: '20px',
                                                fontSize: '0.82rem',
                                                fontWeight: '600',
                                                cursor: 'pointer'
                                            }}
                                        >
                                            {staff.isSuspended ? 'Inactive' : 'Active'}
                                        </button>
                                    </td>
                                    <td>
                                        <div style={{ display: 'flex', gap: '8px' }}>
                                            <button
                                                type="button"
                                                title="Edit Staff"
                                                onClick={() => openEditModal(staff)}
                                                style={{ padding: '6px 10px', borderRadius: '8px', border: '1px solid #bfdbfe', background: '#eff6ff', color: '#1d4ed8', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px', fontWeight: '600' }}
                                            >
                                                <Edit2 size={14} /> Edit
                                            </button>
                                            <button
                                                type="button"
                                                title="Reset Password"
                                                onClick={() => setResetModal({ show: true, staffId: staff._id, staffName: staff.name, newPassword: '' })}
                                                style={{ padding: '6px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px' }}
                                            >
                                                <KeyRound size={14} /> Reset PW
                                            </button>
                                            <button
                                                type="button"
                                                title="Delete Account"
                                                onClick={() => setDeleteModal({ show: true, staffId: staff._id, staffName: staff.name })}
                                                style={{ padding: '6px 10px', borderRadius: '8px', border: '1px solid #fecaca', background: '#fef2f2', color: '#dc2626', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px' }}
                                            >
                                                <Trash2 size={14} />
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                            {visibleStaff.length === 0 && (
                                <tr>
                                    <td colSpan="5" style={{ textAlign: 'center', padding: '2rem' }}>No portal accounts found.</td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                )}
            </div>

            {editModal.show && (
                <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(15,23,42,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '16px' }}>
                    <div style={{ background: '#fff', borderRadius: '14px', padding: '24px', width: '100%', maxWidth: '520px', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.2)' }}>
                        <h3 style={{ margin: '0 0 16px', fontSize: '1.15rem', fontWeight: '800', color: '#0f172a' }}>Edit Staff Account</h3>
                        <form onSubmit={executeEditStaff} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                            <div>
                                <label className="form-label">Portal Role *</label>
                                <select
                                    className="form-input"
                                    value={editModal.portalRole}
                                    onChange={(e) => setEditModal({ ...editModal, portalRole: e.target.value })}
                                >
                                    {PORTAL_ROLES.map(r => (
                                        <option key={r.key} value={r.key}>{r.label}</option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="form-label">Full Name *</label>
                                <input
                                    className="form-input"
                                    value={editModal.name}
                                    onChange={(e) => setEditModal({ ...editModal, name: e.target.value })}
                                    required
                                />
                            </div>
                            <div>
                                <label className="form-label">Mobile Number *</label>
                                <input
                                    className="form-input"
                                    value={editModal.mobile}
                                    onChange={(e) => setEditModal({ ...editModal, mobile: e.target.value.replace(/\D/g, '').slice(0, 10) })}
                                    required
                                />
                            </div>
                            <div>
                                <label className="form-label">Email Address (Optional)</label>
                                <input
                                    className="form-input"
                                    type="email"
                                    value={editModal.email}
                                    onChange={(e) => setEditModal({ ...editModal, email: e.target.value })}
                                />
                            </div>
                            {editModal.portalRole === 'Village Partner' && (
                                <>
                                    <div>
                                        <label className="form-label">Assigned Village / Town *</label>
                                        {villageOptions.length > 0 ? (
                                            <select
                                                className="form-input"
                                                value={editModal.assignedVillage}
                                                onChange={(e) => setEditModal({ ...editModal, assignedVillage: e.target.value })}
                                                required
                                            >
                                                <option value="">-- Select Village / Town --</option>
                                                {villageOptions.map((opt, idx) => (
                                                    <option key={idx} value={opt.village}>
                                                        {opt.village}{opt.pincode ? ` (PIN: ${opt.pincode})` : ''}
                                                    </option>
                                                ))}
                                            </select>
                                        ) : (
                                            <input
                                                className="form-input"
                                                value={editModal.assignedVillage}
                                                onChange={(e) => setEditModal({ ...editModal, assignedVillage: e.target.value })}
                                                required
                                            />
                                        )}
                                    </div>
                                    <div>
                                        <label className="form-label">Assigned Shop Name</label>
                                        <input
                                            className="form-input"
                                            value={editModal.assignedShopName}
                                            onChange={(e) => setEditModal({ ...editModal, assignedShopName: e.target.value })}
                                        />
                                    </div>
                                    <div>
                                        <label className="form-label">Shop Address (Shown to Customer)</label>
                                        <input
                                            className="form-input"
                                            value={editModal.address}
                                            onChange={(e) => setEditModal({ ...editModal, address: e.target.value })}
                                            placeholder="e.g. Main Bus Stand Road, Chhapar"
                                        />
                                    </div>
                                </>
                            )}
                            {editModal.portalRole === 'Doctor' && (
                                <>
                                <div>
                                    <label className="form-label">Doctor Registration ID *</label>
                                    <input
                                        className="form-input"
                                        value={editModal.doctorRegId}
                                        onChange={(e) => setEditModal({ ...editModal, doctorRegId: e.target.value })}
                                        placeholder="e.g. RMC-12345"
                                        required
                                    />
                                </div>
                                <div>
                                    <label className="form-label">Doctor Signature Image (Auto-applied on Prescription PDF)</label>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                                        <input
                                            type="file"
                                            accept="image/*"
                                            onChange={(e) => handleSignatureUpload(e.target.files?.[0], 'edit')}
                                            disabled={uploadingSig}
                                            style={{ fontSize: '13px' }}
                                        />
                                        {uploadingSig && <span style={{ fontSize: '12px', color: '#64748b' }}>Uploading...</span>}
                                        {editModal.doctorSignature && (
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#f8fafc', padding: '6px 10px', borderRadius: '8px', border: '1px solid #cbd5e1' }}>
                                                <img src={editModal.doctorSignature} alt="Signature Preview" style={{ height: '38px', maxWidth: '140px', objectFit: 'contain' }} />
                                                <button
                                                    type="button"
                                                    onClick={() => setEditModal(prev => ({ ...prev, doctorSignature: '' }))}
                                                    style={{ border: 'none', background: '#fee2e2', color: '#dc2626', borderRadius: '6px', padding: '4px 8px', fontSize: '11px', fontWeight: '700', cursor: 'pointer' }}
                                                >
                                                    Remove
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                </div>
                                </>
                            )}
                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
                                <button
                                    type="button"
                                    onClick={() => setEditModal(prev => ({ ...prev, show: false }))}
                                    style={{ padding: '8px 16px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer' }}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={loading}
                                    style={{ padding: '8px 18px', borderRadius: '8px', border: 'none', background: '#2563eb', color: '#fff', fontWeight: '700', cursor: 'pointer' }}
                                >
                                    {loading ? 'Saving...' : 'Save Changes'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {statusModal.show && (
                <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
                    <div style={{ background: 'white', padding: '2rem', borderRadius: '15px', width: '90%', maxWidth: '400px', textAlign: 'center' }}>
                        <h3 style={{ margin: '0 0 1rem 0', color: '#1e293b' }}>Confirm Action</h3>
                        <p style={{ color: '#64748b', marginBottom: '1.5rem' }}>
                            Are you sure you want to <strong>{statusModal.isCurrentlySuspended ? 'activate' : 'deactivate'}</strong> this account?
                        </p>
                        <div style={{ display: 'flex', justifyContent: 'center', gap: '1rem' }}>
                            <button onClick={() => setStatusModal({ show: false, staffId: null, isCurrentlySuspended: false })} style={{ padding: '10px 20px', borderRadius: '8px', border: '1px solid #e2e8f0', background: 'white', cursor: 'pointer' }}>Cancel</button>
                            <button onClick={executeToggleStatus} style={{ padding: '10px 20px', borderRadius: '8px', border: 'none', background: statusModal.isCurrentlySuspended ? '#10b981' : '#ef4444', color: 'white', cursor: 'pointer' }}>
                                Yes, {statusModal.isCurrentlySuspended ? 'Activate' : 'Deactivate'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {resetModal.show && (
                <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
                    <form onSubmit={executeResetPassword} style={{ background: 'white', padding: '2rem', borderRadius: '15px', width: '90%', maxWidth: '400px' }}>
                        <h3 style={{ margin: '0 0 0.5rem 0', color: '#1e293b' }}>Reset Password</h3>
                        <p style={{ color: '#64748b', fontSize: '0.9rem', marginBottom: '1rem' }}>Enter a new password for <strong>{resetModal.staffName}</strong>:</p>
                        <input
                            type="text"
                            className="form-input"
                            placeholder="Min 6 characters"
                            value={resetModal.newPassword}
                            onChange={(e) => setResetModal(prev => ({ ...prev, newPassword: e.target.value }))}
                            required
                            minLength={6}
                            style={{ width: '100%', marginBottom: '1.25rem' }}
                        />
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
                            <button type="button" onClick={() => setResetModal({ show: false, staffId: null, staffName: '', newPassword: '' })} style={{ padding: '8px 16px', borderRadius: '8px', border: '1px solid #e2e8f0', background: 'white', cursor: 'pointer' }}>Cancel</button>
                            <button type="submit" style={{ padding: '8px 16px', borderRadius: '8px', border: 'none', background: '#2563eb', color: 'white', cursor: 'pointer', fontWeight: '600' }}>Update Password</button>
                        </div>
                    </form>
                </div>
            )}

            {deleteModal.show && (
                <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
                    <div style={{ background: 'white', padding: '2rem', borderRadius: '15px', width: '90%', maxWidth: '400px', textAlign: 'center' }}>
                        <h3 style={{ margin: '0 0 0.75rem 0', color: '#dc2626' }}>Delete Staff Account</h3>
                        <p style={{ color: '#64748b', marginBottom: '1.5rem' }}>
                            Permanently delete <strong>{deleteModal.staffName}</strong>? This cannot be undone.
                        </p>
                        <div style={{ display: 'flex', justifyContent: 'center', gap: '1rem' }}>
                            <button onClick={() => setDeleteModal({ show: false, staffId: null, staffName: '' })} style={{ padding: '10px 20px', borderRadius: '8px', border: '1px solid #e2e8f0', background: 'white', cursor: 'pointer' }}>Cancel</button>
                            <button onClick={executeDeleteStaff} style={{ padding: '10px 20px', borderRadius: '8px', border: 'none', background: '#dc2626', color: 'white', cursor: 'pointer', fontWeight: '600' }}>Delete</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default AdminCreateDeliveryBoy;
