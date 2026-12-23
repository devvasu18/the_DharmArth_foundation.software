import React, { useState, useEffect } from 'react';
import { io } from 'socket.io-client';
import api, { API_BASE_URL } from '../services/api';
import StaffPortalHeader from '../components/layout/StaffPortalHeader';
import toast from 'react-hot-toast';
import {
    Stethoscope, Phone, CheckCircle, XCircle, Clock,
    User, Calendar, Pill, AlertCircle, FileText, ChevronRight, Search, X
} from 'lucide-react';
import './DoctorDashboard.css';

const DoctorDashboard = () => {
    const [consultations, setConsultations] = useState([]);
    const [loading, setLoading] = useState(true);
    const [filter, setFilter] = useState('Pending');
    const [selectedConsultation, setSelectedConsultation] = useState(null);
    const [actionNotes, setActionNotes] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [doctorProfile, setDoctorProfile] = useState(null);
    const [rxForm, setRxForm] = useState({
        patientName: '',
        patientAge: '',
        patientMobile: '',
        diagnosis: '',
        consultationDate: new Date().toISOString().split('T')[0]
    });

    useEffect(() => {
        api.get('/users/profile')
            .then(res => setDoctorProfile(res.data))
            .catch(() => { });
    }, []);

    useEffect(() => {
        fetchConsultations();
    }, [filter]);

    useEffect(() => {
        const socket = io(API_BASE_URL, { withCredentials: true });
        socket.emit('join_admin_notifications');
        const refresh = () => fetchConsultations();
        socket.on('doctor_consultation_requested', refresh);
        return () => socket.disconnect();
    }, [filter]);

    const fetchConsultations = async () => {
        setLoading(true);
        try {
            const res = await api.get(`/doctor/consultations?status=${filter}`);
            setConsultations(res.data);
        } catch (error) {
            console.error(error);
            toast.error('Failed to load consultation queue');
        } finally {
            setLoading(false);
        }
    };

    const handleDecision = async (decision) => {
        if (!selectedConsultation) return;
        if (decision === 'Rejected' && !actionNotes.trim()) {
            toast.error('Please enter a clinical reason for rejection');
            return;
        }

        setSubmitting(true);
        try {
            const res = await api.post(`/doctor/consultations/${selectedConsultation._id}/decision`, {
                decision,
                notes: actionNotes,
                patientName: rxForm.patientName,
                patientAge: rxForm.patientAge,
                patientMobile: rxForm.patientMobile,
                diagnosis: rxForm.diagnosis,
                consultationDate: rxForm.consultationDate
            });
            toast.success(`Consultation successfully marked as ${decision}!`);
            if (decision === 'Approved' && res.data?.prescription) {
                setSelectedConsultation(res.data.prescription);
            } else {
                setSelectedConsultation(null);
                setActionNotes('');
            }
            fetchConsultations();
        } catch (error) {
            console.error(error);
            toast.error('Failed to submit decision');
        } finally {
            setSubmitting(false);
        }
    };

    const handleDownloadRxPdf = async (prescriptionId) => {
        try {
            const res = await api.get(`/doctor/consultations/${prescriptionId}/pdf`, {
                responseType: 'blob'
            });
            const blobUrl = window.URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
            window.open(blobUrl, '_blank', 'noopener,noreferrer');
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to download Prescription PDF');
        }
    };

    return (
        <div className="doctor-dashboard-layout">
            <StaffPortalHeader
                title="Doctor  Console"
                subtitle=""
                icon={Stethoscope}
                accentColor="#0f766e"
                headerBg="#00bfa5"
            />
            <div className="doctor-dashboard-container">
                {/* Header */}
                <div className="doctor-dash-header">
                    <div>
                        <h1>

                        </h1>

                    </div>
                    <div className="doctor-filter-tabs">
                        {['Pending', 'Approved', 'Rejected', 'All'].map((tab) => (
                            <button
                                key={tab}
                                className={`filter-tab-btn ${filter === tab ? 'active' : ''}`}
                                onClick={() => setFilter(tab)}
                            >
                                {tab}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Main Content Area */}
                <div className="doctor-dash-content">
                    {/* List Section */}
                    <div className="consultations-list-card">
                        <div className="list-card-header">
                            <h2>Patient Queue ({consultations.length})</h2>
                        </div>
                        {loading ? (
                            <div className="loading-state">
                                <Clock className="spin-icon" />
                                <p>Loading patient consultation tickets...</p>
                            </div>
                        ) : consultations.length === 0 ? (
                            <div className="empty-state">
                                <CheckCircle className="empty-icon" />
                                <h3>No {filter} Consultations</h3>
                                <p>All requested patient permissions have been processed.</p>
                            </div>
                        ) : (
                            <div className="consultation-items-wrapper">
                                {consultations.map((item) => (
                                    <div
                                        key={item._id}
                                        className={`consultation-item ${selectedConsultation?._id === item._id ? 'selected' : ''}`}
                                        onClick={() => {
                                            setSelectedConsultation(item);
                                            setActionNotes(item.doctorConsultation?.notes || '');
                                            const autoName = item.doctorConsultation?.patientName || item.recipientDetails?.patientName || item.guestName || item.user?.name || '';
                                            const autoMobile = item.doctorConsultation?.patientMobile || item.recipientDetails?.patientPhone || item.guestMobile || item.user?.mobile || '';
                                            const autoDate = item.doctorConsultation?.consultationDate
                                                ? new Date(item.doctorConsultation.consultationDate).toISOString().split('T')[0]
                                                : new Date().toISOString().split('T')[0];
                                            setRxForm({
                                                patientName: autoName,
                                                patientAge: item.doctorConsultation?.patientAge || '',
                                                patientMobile: autoMobile,
                                                diagnosis: item.doctorConsultation?.diagnosis || '',
                                                consultationDate: autoDate
                                            });
                                        }}
                                    >
                                        <div className="item-main-info">
                                            <div className="patient-name-row">
                                                <User className="user-icon" />
                                                <strong>{item.recipientDetails?.patientName || item.guestName || item.user?.name || 'Walk-in Patient'}</strong>
                                                <span className={`status-pill ${item.doctorConsultation?.status?.toLowerCase() || 'pending'}`}>
                                                    {item.doctorConsultation?.status || 'Pending'}
                                                </span>
                                            </div>
                                            <div className="patient-meta-row">
                                                <span><Phone className="mini-icon" /> {item.recipientDetails?.patientPhone || item.guestMobile || item.user?.mobile || 'No Phone'}</span>
                                                <span><Clock className="mini-icon" /> {new Date(item.createdAt).toLocaleDateString()}</span>
                                                {item.courseDays && <span><Calendar className="mini-icon" /> {item.courseDays} Days Supply</span>}
                                            </div>
                                        </div>
                                        <ChevronRight className="arrow-icon" />
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Detail & Decision Workspace (Desktop inline / Mobile modal) */}
                    <div
                        className={`mobile-detail-modal-wrapper ${selectedConsultation ? 'open' : ''}`}
                        onClick={() => setSelectedConsultation(null)}
                    >
                        <div className="consultation-detail-card" onClick={(e) => e.stopPropagation()}>
                            {selectedConsultation ? (
                                <div className="detail-workspace">
                                    <div className="workspace-header">
                                        <h3>Patient Consultation Detail</h3>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                            <span className="badge-rx-id">Ref: #{selectedConsultation._id.slice(-6).toUpperCase()}</span>
                                            <button
                                                type="button"
                                                className="mobile-detail-close-btn"
                                                onClick={() => setSelectedConsultation(null)}
                                                aria-label="Close detail"
                                            >
                                                <X size={18} />
                                            </button>
                                        </div>
                                    </div>

                                    {/* Patient Profile Card */}
                                    <div className="patient-quick-card">
                                        <div className="quick-row">
                                            <span className="label">Patient Name:</span>
                                            <span className="val">{selectedConsultation.recipientDetails?.patientName || selectedConsultation.guestName || selectedConsultation.user?.name}</span>
                                        </div>
                                        <div className="quick-row">
                                            <span className="label">Contact Phone:</span>
                                            <a href={`tel:${selectedConsultation.recipientDetails?.patientPhone || selectedConsultation.guestMobile || selectedConsultation.user?.mobile}`} className="call-btn-link">
                                                <Phone size={14} /> Call {selectedConsultation.recipientDetails?.patientPhone || selectedConsultation.guestMobile || selectedConsultation.user?.mobile}
                                            </a>
                                        </div>
                                        <div className="quick-row">
                                            <span className="label">Course Duration:</span>
                                            <span className="val">{selectedConsultation.courseDays || 15} Days</span>
                                        </div>
                                        {selectedConsultation.notes && (
                                            <div className="notes-box">
                                                <strong>Patient Symptom / Request Notes:</strong>
                                                <p>{selectedConsultation.notes}</p>
                                            </div>
                                        )}
                                    </div>

                                    {/* Requested Medicines Table */}
                                    <div className="medicines-section">
                                        <h4><Pill size={16} /> Requested Medicines for Endorsement</h4>
                                        <div className="table-wrapper">
                                            <table>
                                                <thead>
                                                    <tr>
                                                        <th>Medicine Name</th>
                                                        <th>Dosage</th>
                                                        <th>Qty</th>
                                                        <th>Status</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {selectedConsultation.verifiedItems?.map((med, idx) => (
                                                        <tr key={idx}>
                                                            <td><strong>{med.medicineName}</strong></td>
                                                            <td>{med.dosage || med.frequency || 'As directed'}</td>
                                                            <td>{med.quantity || 1}</td>
                                                            <td>
                                                                {selectedConsultation.doctorConsultation?.status === 'Approved' ? (
                                                                    <span className="status-pill approved" style={{ padding: '4px 10px', borderRadius: '8px', fontSize: '12px', fontWeight: '700' }}>Approved</span>
                                                                ) : selectedConsultation.doctorConsultation?.status === 'Rejected' ? (
                                                                    <span className="status-pill rejected" style={{ padding: '4px 10px', borderRadius: '8px', fontSize: '12px', fontWeight: '700' }}>Rejected</span>
                                                                ) : (
                                                                    <span className="badge-warning">Req. Approval</span>
                                                                )}
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>

                                    {/* Doctor Prescription PDF Details (Call Patient & Fill) */}
                                    {(() => {
                                        const isDecided = ['Approved', 'Rejected'].includes(selectedConsultation.doctorConsultation?.status);
                                        return (
                                            <>
                                                <div className="decision-form-box" style={{ background: '#f5f3ff', border: '1px solid #ddd6fe', marginBottom: '16px' }}>
                                                    <h4 style={{ color: '#5b21b6', display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
                                                        <FileText size={16} /> Prescription PDF Details {isDecided ? '(Finalized)' : '(Call Patient & Fill)'}
                                                    </h4>
                                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px', marginBottom: '10px' }}>
                                                        <div>
                                                            <label style={{ display: 'block', fontSize: '11px', fontWeight: '700', color: '#475569', marginBottom: '4px' }}>Patient Name *</label>
                                                            <input
                                                                type="text"
                                                                value={rxForm.patientName}
                                                                readOnly={isDecided}
                                                                onChange={(e) => setRxForm(prev => ({ ...prev, patientName: e.target.value }))}
                                                                placeholder="Ask patient name"
                                                                style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px', background: isDecided ? '#f8fafc' : '#fff', color: '#0f172a' }}
                                                            />
                                                        </div>
                                                        <div>
                                                            <label style={{ display: 'block', fontSize: '11px', fontWeight: '700', color: '#475569', marginBottom: '4px' }}>Age</label>
                                                            <input
                                                                type="text"
                                                                value={rxForm.patientAge}
                                                                readOnly={isDecided}
                                                                onChange={(e) => setRxForm(prev => ({ ...prev, patientAge: e.target.value }))}
                                                                placeholder="e.g. 34 Yrs"
                                                                style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px', background: isDecided ? '#f8fafc' : '#fff', color: '#0f172a' }}
                                                            />
                                                        </div>
                                                        <div>
                                                            <label style={{ display: 'block', fontSize: '11px', fontWeight: '700', color: '#475569', marginBottom: '4px' }}>Mobile No. (Auto-filled)</label>
                                                            <input
                                                                type="text"
                                                                value={rxForm.patientMobile}
                                                                readOnly={isDecided}
                                                                onChange={(e) => setRxForm(prev => ({ ...prev, patientMobile: e.target.value }))}
                                                                style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px', background: '#f8fafc', fontWeight: '700', color: '#0f172a' }}
                                                            />
                                                        </div>
                                                        <div>
                                                            <label style={{ display: 'block', fontSize: '11px', fontWeight: '700', color: '#475569', marginBottom: '4px' }}>Date (Auto-filled)</label>
                                                            <input
                                                                type="date"
                                                                value={rxForm.consultationDate}
                                                                readOnly={isDecided}
                                                                onChange={(e) => setRxForm(prev => ({ ...prev, consultationDate: e.target.value }))}
                                                                style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px', background: '#f8fafc', color: '#0f172a' }}
                                                            />
                                                        </div>
                                                    </div>
                                                    <div style={{ marginBottom: '10px' }}>
                                                        <label style={{ display: 'block', fontSize: '11px', fontWeight: '700', color: '#475569', marginBottom: '4px' }}>Diagnosis (Optional)</label>
                                                        <input
                                                            type="text"
                                                            value={rxForm.diagnosis}
                                                            readOnly={isDecided}
                                                            onChange={(e) => setRxForm(prev => ({ ...prev, diagnosis: e.target.value }))}
                                                            placeholder="Optional clinical diagnosis / chief complaint"
                                                            style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px', background: isDecided ? '#f8fafc' : '#fff', color: '#0f172a' }}
                                                        />
                                                    </div>
                                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', paddingTop: '6px', borderTop: '1px dashed #ddd6fe' }}>
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                            <span style={{ fontSize: '12px', fontWeight: '700', color: '#475569' }}>Doctor Signature (Auto):</span>
                                                            {(selectedConsultation.doctorConsultation?.signatureUrl || doctorProfile?.doctorSignature) ? (
                                                                <img
                                                                    src={selectedConsultation.doctorConsultation?.signatureUrl || doctorProfile?.doctorSignature}
                                                                    alt="Doctor Signature"
                                                                    style={{ height: '32px', maxWidth: '120px', objectFit: 'contain', background: '#fff', padding: '2px 6px', borderRadius: '6px', border: '1px solid #cbd5e1' }}
                                                                />
                                                            ) : (
                                                                <span style={{ fontSize: '11px', color: '#b45309', fontWeight: '600' }}>Not uploaded yet (Admin can upload in Staff Accounts)</span>
                                                            )}
                                                        </div>
                                                        {selectedConsultation.doctorConsultation?.status === 'Approved' && (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleDownloadRxPdf(selectedConsultation._id)}
                                                                style={{ background: '#4f46e5', color: '#fff', border: 'none', padding: '7px 14px', borderRadius: '8px', fontSize: '12px', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}
                                                            >
                                                                <FileText size={14} /> Download Rx PDF
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>

                                                {/* Doctor Decision Form */}
                                                <div className="decision-form-box">
                                                    <h4>Doctor's Evaluation &amp; Recommendation</h4>
                                                    <textarea
                                                        rows={3}
                                                        readOnly={isDecided}
                                                        placeholder={isDecided ? 'No clinical notes recorded.' : 'Add clinical observation, dosage advice, or reason if rejecting...'}
                                                        value={actionNotes}
                                                        onChange={(e) => setActionNotes(e.target.value)}
                                                        style={isDecided ? { background: '#f8fafc', color: '#334155', cursor: 'default' } : undefined}
                                                    />
                                                    {isDecided ? (
                                                        <div style={{
                                                            marginTop: '10px',
                                                            padding: '10px 14px',
                                                            borderRadius: '10px',
                                                            fontWeight: '700',
                                                            fontSize: '13px',
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            gap: '8px',
                                                            background: selectedConsultation.doctorConsultation?.status === 'Approved' ? '#dcfce7' : '#fee2e2',
                                                            color: selectedConsultation.doctorConsultation?.status === 'Approved' ? '#166534' : '#991b1b'
                                                        }}>
                                                            {selectedConsultation.doctorConsultation?.status === 'Approved' ? <CheckCircle size={18} /> : <XCircle size={18} />}
                                                            <span>
                                                                Consultation {selectedConsultation.doctorConsultation?.status}
                                                                {selectedConsultation.doctorConsultation?.decidedAt
                                                                    ? ` on ${new Date(selectedConsultation.doctorConsultation.decidedAt).toLocaleString()}`
                                                                    : ''}
                                                            </span>
                                                        </div>
                                                    ) : (
                                                        <div className="decision-actions-row">
                                                            <button
                                                                className="btn-approve"
                                                                disabled={submitting}
                                                                onClick={() => handleDecision('Approved')}
                                                            >
                                                                <CheckCircle size={18} /> YES (Approve)
                                                            </button>
                                                            <button
                                                                className="btn-reject"
                                                                disabled={submitting}
                                                                onClick={() => handleDecision('Rejected')}
                                                            >
                                                                <XCircle size={18} /> NO (Decline / Reject)
                                                            </button>
                                                        </div>
                                                    )}
                                                </div>
                                            </>
                                        );
                                    })()}
                                </div>
                            ) : (
                                <div className="select-prompt">
                                    <Stethoscope size={48} className="prompt-icon" />
                                    <h3>Select a Patient Consultation</h3>
                                    <p>Choose a ticket from the left queue to review patient details and approve prescription dispensing.</p>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default DoctorDashboard;
