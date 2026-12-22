import React, { useState, useEffect } from 'react';
import api from '../../services/api';
import { toast } from 'react-hot-toast';
import { Settings as SettingsIcon, Save, Info, Percent, Truck, HelpCircle, Trash2, Plus, MapPin, RefreshCw, X, AlertTriangle, Edit2, Check } from 'lucide-react';
import './PharmacySettings.css';

const PharmacySettings = () => {
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [syncingMarg, setSyncingMarg] = useState(false);
    const [faqLang, setFaqLang] = useState('en');
    const [newVillageInput, setNewVillageInput] = useState('');
    const [newPincode, setNewPincode] = useState('');
    const [newPinVillages, setNewPinVillages] = useState('');
    const [newPinCharge, setNewPinCharge] = useState('');
    const [newPinCod, setNewPinCod] = useState(false);
    const [editingPinIdx, setEditingPinIdx] = useState(null);
    const [config, setConfig] = useState({
        platformFeePercent: 2,
        deliveryChargeType: 'flat',
        flatDeliveryCharge: 50,
        percentDeliveryThreshold: 500,
        percentDeliveryBelowThreshold: 10,
        percentDeliveryAboveThreshold: 5,
        gstPercent: 12,
        allowOnlinePayment: true,
        allowPartnerCod: false,
        partnerCodLocations: '',
        serviceableVillages: 'छापर, सांडवा, बीदासर',
        acceptedPincodes: '331502, 331517, 331501',
        pincodeVillages: [
            { pincode: '331502', villages: 'छापर' },
            { pincode: '331517', villages: 'सांडवा' },
            { pincode: '331501', villages: 'बीदासर' }
        ],
        unserviceableNotice: 'इस शहर/गाँव में अभी सेवा उपलब्ध नहीं है, शीघ्र ही सेवा शुरू होगी, अभी यह सेवा छापर, सांडवा, बीदासर के लिए उपलब्ध है',
        faqs: []
    });

    const getVillageList = () => {
        if (!config.serviceableVillages) return ['छापर', 'सांडवा', 'बीदासर'];
        return config.serviceableVillages.split(',').map(v => v.trim()).filter(Boolean);
    };

    const handleAddVillage = (villageName) => {
        const trimmed = (villageName || newVillageInput).trim();
        if (!trimmed) return;
        const currentList = getVillageList();
        if (!currentList.includes(trimmed)) {
            const updatedList = [...currentList, trimmed];
            const updatedStr = updatedList.join(', ');
            setConfig(prev => ({
                ...prev,
                serviceableVillages: updatedStr,
                unserviceableNotice: `इस शहर/गाँव में अभी सेवा उपलब्ध नहीं है, शीघ्र ही सेवा शुरू होगी, अभी यह सेवा ${updatedStr} के लिए उपलब्ध है`
            }));
            setNewVillageInput('');
            toast.success(`गाँव "${trimmed}" जोड़ा गया!`);
        }
    };

    const handleRemoveVillage = (villageToRemove) => {
        const currentList = getVillageList();
        const updatedList = currentList.filter(v => v !== villageToRemove);
        const updatedStr = updatedList.join(', ');
        setConfig(prev => ({
            ...prev,
            serviceableVillages: updatedStr,
            unserviceableNotice: `इस शहर/गाँव में अभी सेवा उपलब्ध नहीं है, शीघ्र ही सेवा शुरू होगी, अभी यह सेवा ${updatedStr} के लिए उपलब्ध है`
        }));
        toast.success(`गाँव "${villageToRemove}" हटाया गया`);
    };

    const handleSyncNoticeWithVillages = () => {
        const currentList = getVillageList();
        const updatedStr = currentList.join(', ');
        setConfig(prev => ({
            ...prev,
            unserviceableNotice: `इस शहर/गाँव में अभी सेवा उपलब्ध नहीं है, शीघ्र ही सेवा शुरू होगी, अभी यह सेवा ${updatedStr} के लिए उपलब्ध है`
        }));
        toast.success("चेतावनी सूचना अपडेट हो गई!");
    };

    const syncFromPincodeMappings = (mappings, prevConfig) => {
        const pins = [...new Set(mappings.map(m => (m.pincode || '').trim()).filter(Boolean))];
        const villages = [...new Set(
            mappings.flatMap(m => String(m.villages || '').split(',').map(v => v.trim()).filter(Boolean))
        )];
        const villagesStr = villages.join(', ');
        return {
            pincodeVillages: mappings,
            acceptedPincodes: pins.join(', '),
            serviceableVillages: villagesStr,
            ...(prevConfig?.unserviceableNotice?.includes('अभी यह सेवा')
                ? { unserviceableNotice: `इस शहर/गाँव में अभी सेवा उपलब्ध नहीं है, शीघ्र ही सेवा शुरू होगी, अभी यह सेवा ${villagesStr} के लिए उपलब्ध है` }
                : {})
        };
    };

    const handleUpdatePincode = (index, value) => {
        const updated = [...(config.pincodeVillages || [])];
        updated[index] = { ...updated[index], pincode: value.trim() };
        setConfig(prev => ({ ...prev, ...syncFromPincodeMappings(updated, prev) }));
    };

    const handleUpdateVillagesForPin = (index, value) => {
        const updated = [...(config.pincodeVillages || [])];
        updated[index] = { ...updated[index], villages: value };
        setConfig(prev => ({ ...prev, ...syncFromPincodeMappings(updated, prev) }));
    };

    const handleUpdateChargeForPin = (index, value) => {
        const updated = [...(config.pincodeVillages || [])];
        updated[index] = {
            ...updated[index],
            deliveryCharge: value === '' ? '' : Math.max(0, Number(value) || 0)
        };
        setConfig(prev => ({ ...prev, pincodeVillages: updated }));
    };

    const handleRemovePincodeMapping = (index) => {
        const updated = (config.pincodeVillages || []).filter((_, i) => i !== index);
        setConfig(prev => ({ ...prev, ...syncFromPincodeMappings(updated, prev) }));
        if (editingPinIdx === index) setEditingPinIdx(null);
        else if (editingPinIdx !== null && editingPinIdx > index) setEditingPinIdx(editingPinIdx - 1);
        toast.success("Mapping removed");
    };

    const handleAddPincodeMapping = () => {
        if (!newPincode.trim() || !newPinVillages.trim()) {
            toast.error("Please enter both PIN Code and Stoppage / Village name");
            return;
        }
        const chargeVal = newPinCharge === '' ? (Number(config.flatDeliveryCharge) || 0) : Math.max(0, Number(newPinCharge) || 0);
        const villageName = newPinVillages.trim();
        const updated = [
            { pincode: newPincode.trim(), villages: villageName, deliveryCharge: chargeVal },
            ...(config.pincodeVillages || [])
        ];
        setConfig(prev => {
            const nextCodList = [...String(prev.partnerCodLocations || '').split(',').map(s => s.trim()).filter(Boolean)];
            if (newPinCod && !nextCodList.some(c => c.toLowerCase() === villageName.toLowerCase())) {
                nextCodList.push(villageName);
            }
            return {
                ...prev,
                ...syncFromPincodeMappings(updated, prev),
                ...(newPinCod ? { partnerCodLocations: nextCodList.join(', '), allowPartnerCod: nextCodList.length > 0 } : {})
            };
        });
        if (editingPinIdx !== null) setEditingPinIdx(editingPinIdx + 1);
        setNewPincode('');
        setNewPinVillages('');
        setNewPinCharge('');
        setNewPinCod(false);
        toast.success(`Stoppage ${villageName} (${newPincode.trim()}) added with ₹${chargeVal} delivery charge`);
    };

    const getPartnerCodLocList = () =>
        String(config.partnerCodLocations || '')
            .split(',')
            .map(s => s.trim())
            .filter(Boolean);

    const togglePartnerCodLocation = (loc) => {
        const target = String(loc || '').trim();
        if (!target) return;
        const current = getPartnerCodLocList();
        const exists = current.some(c => c.toLowerCase() === target.toLowerCase());
        const next = exists
            ? current.filter(c => c.toLowerCase() !== target.toLowerCase())
            : [...current, target];
        setConfig(prev => ({
            ...prev,
            allowOnlinePayment: true,
            allowPartnerCod: next.length > 0,
            partnerCodLocations: next.join(', ')
        }));
    };

    useEffect(() => {
        fetchSettings();
    }, []);

    const fetchSettings = async () => {
        try {
            const res = await api.get('/settings');
            if (res.data.pharmacy_config) {
                setConfig({
                    pincodeVillages: [
                        { pincode: '331502', villages: 'छापर' },
                        { pincode: '331517', villages: 'सांडवा' },
                        { pincode: '331501', villages: 'बीदासर' }
                    ],
                    ...res.data.pharmacy_config
                });
            }
        } catch (error) {
            toast.error("Failed to load settings");
        } finally {
            setLoading(false);
        }
    };

    const handleSave = async () => {
        setSaving(true);
        try {
            await api.patch('/settings', { pharmacy_config: config });
            toast.success("Pharmacy settings updated!");
        } catch (error) {
            toast.error("Failed to save settings");
        } finally {
            setSaving(false);
        }
    };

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

    if (loading) return <div className="p-10 text-center">Loading settings...</div>;

    return (
        <div className="pharmacy-settings-container">
            <div className="settings-header">
                <div className="title-group">
                    <SettingsIcon className="title-icon" />
                    <div>
                        <h1>Pharmacy Calculations</h1>
                      Configure dynamic taxes, platform fees, and delivery charges.
                    </div>
                </div>
                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                    <button
                        type="button"
                        className="btn-save-settings"
                        style={{ background: '#0f766e' }}
                        onClick={handleMargIncrementalSync}
                        disabled={syncingMarg || saving}
                        title="Fetches only updated products/prices since the last MARG sync"
                    >
                        <RefreshCw size={18} className={syncingMarg ? 'spin' : ''} />
                        {syncingMarg ? 'Syncing MARG...' : 'Sync MARG Prices & Stock Now'}
                    </button>
                    <button className="btn-save-settings" onClick={handleSave} disabled={saving}>
                        {saving ? <div className="spinner-small"></div> : <><Save size={18} /> Save Changes</>}
                    </button>
                </div>
            </div>

            <div className="settings-grid">
                {/* Platform Fee */}
                <div className="settings-card glass-card full-width">
                    <div className="card-header">
                        <Percent size={20} color="#0f766e" />
                        <h3>Platform Fee</h3>
                    </div>
                    <div className="card-body">
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '20px' }}>
                            <div className="input-group" style={{ marginBottom: 0 }}>
                                <label>Platform Fee (%) — Normal Orders</label>
                                <input 
                                    type="number" 
                                    value={config.platformFeePercent} 
                                    onChange={(e) => setConfig({...config, platformFeePercent: Number(e.target.value)})}
                                />
                                <small>Charged on the total medicine subtotal for normal orders.</small>
                            </div>

                            <div className="input-group" style={{ marginBottom: 0, background: '#f5f3ff', padding: '14px', borderRadius: '12px', border: '1px solid #ddd6fe' }}>
                                <label style={{ color: '#5b21b6' }}>RGHS TID Platform Fee (Govt. Employee Benefit)</label>
                                <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                                    <select
                                        value={config.rghsPlatformFeeType || 'flat'}
                                        onChange={(e) => setConfig({ ...config, rghsPlatformFeeType: e.target.value })}
                                        style={{ width: '140px', flexShrink: 0 }}
                                    >
                                        <option value="flat">Flat (₹)</option>
                                        <option value="percent">Percent (%)</option>
                                    </select>
                                    <input
                                        type="number"
                                        min="0"
                                        value={config.rghsPlatformFeeValue ?? 0}
                                        onChange={(e) => setConfig({ ...config, rghsPlatformFeeValue: Number(e.target.value) })}
                                        placeholder="e.g. 50"
                                    />
                                </div>
                                <small style={{ color: '#6d28d9' }}>
                                    {(config.rghsPlatformFeeType || 'flat') === 'percent'
                                        ? 'Charged as % of verified medicine value while medicine amount to patient is ₹0.'
                                        : 'Fixed ₹ platform fee for RGHS TID orders (medicine amount to patient is ₹0).'}
                                </small>
                            </div>
                        </div>
                    </div>
                </div>

               

                {/* Contact Timing Messages */}
                <div className="settings-card glass-card full-width">
                    <div className="card-header">
                        <Info size={20} color="#3182ce" />
                        <h3>Contact Timing Messages &amp; Phone Order Hours</h3>
                    </div>
                    <div className="card-body">
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '18px' }}>
                            <div className="input-group">
                                <label>Day-time Message (8 AM - 9 PM)</label>
                                <input 
                                    type="text" 
                                    value={config.dayTimeContactText || ''} 
                                    onChange={(e) => setConfig({...config, dayTimeContactText: e.target.value})}
                                    placeholder="e.g. Pharmacist will contact you in 10-20 minutes"
                                />
                                <small>Shown during foundation working hours.</small>
                            </div>
                            <div className="input-group">
                                <label>Night-time Message (9 PM - 8 AM)</label>
                                <input 
                                    type="text" 
                                    value={config.nightTimeContactText || ''} 
                                    onChange={(e) => setConfig({...config, nightTimeContactText: e.target.value})}
                                    placeholder="e.g. Foundation will contact you at 8:30 AM"
                                />
                                <small>Shown after hours to set expectations.</small>
                            </div>
                            <div className="input-group">
                                <label>Day-time Message — Hindi (8 AM - 9 PM)</label>
                                <input 
                                    type="text" 
                                    value={config.dayTimeContactTextHi || ''} 
                                    onChange={(e) => setConfig({...config, dayTimeContactTextHi: e.target.value})}
                                    placeholder="उदा. फार्मासिस्ट आपसे 10-20 मिनट में संपर्क करेगा"
                                />
                                <small>Shown to Hindi users during working hours.</small>
                            </div>
                            <div className="input-group">
                                <label>Night-time Message — Hindi (9 PM - 8 AM)</label>
                                <input 
                                    type="text" 
                                    value={config.nightTimeContactTextHi || ''} 
                                    onChange={(e) => setConfig({...config, nightTimeContactTextHi: e.target.value})}
                                    placeholder="उदा. फाउंडेशन आपसे सुबह 8:30 बजे संपर्क करेगा"
                                />
                                <small>Shown to Hindi users after working hours.</small>
                            </div>
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px', marginTop: '18px', paddingTop: '16px', borderTop: '1px dashed #cbd5e1' }}>
                            <div className="input-group">
                                <label>Order by Phone — Start Time</label>
                                <select
                                    value={config.phoneOrderStartHour ?? 9}
                                    onChange={(e) => setConfig({ ...config, phoneOrderStartHour: Number(e.target.value) })}
                                >
                                    {Array.from({ length: 24 }, (_, h) => {
                                        const label = h === 0 ? '12:00 AM' : h < 12 ? `${h}:00 AM` : h === 12 ? '12:00 PM' : `${h - 12}:00 PM`;
                                        return <option key={h} value={h}>{label}</option>;
                                    })}
                                </select>
                                <small>Call option becomes visible from this hour.</small>
                            </div>
                            <div className="input-group">
                                <label>Order by Phone — End Time</label>
                                <select
                                    value={config.phoneOrderEndHour ?? 19}
                                    onChange={(e) => setConfig({ ...config, phoneOrderEndHour: Number(e.target.value) })}
                                >
                                    {Array.from({ length: 24 }, (_, h) => {
                                        const label = h === 0 ? '12:00 AM' : h < 12 ? `${h}:00 AM` : h === 12 ? '12:00 PM' : `${h - 12}:00 PM`;
                                        return <option key={h} value={h}>{label}</option>;
                                    })}
                                </select>
                                <small>Outside these hours, a message is shown that the call option is not available along with available timings.</small>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Dynamic Order FAQs */}
                <div className="settings-card glass-card full-width" style={{ marginTop: '20px' }}>
                    <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <HelpCircle size={20} color="#3182ce" />
                            <h3>Dynamic Order Questions (FAQs)</h3>
                        </div>
                        <div className="faq-lang-tabs" style={{ display: 'flex', background: '#f1f5f9', padding: '3px', borderRadius: '6px' }}>
                            <button
                                type="button"
                                onClick={() => setFaqLang('en')}
                                style={{
                                    border: 'none',
                                    padding: '6px 12px',
                                    borderRadius: '4px',
                                    cursor: 'pointer',
                                    fontSize: '12px',
                                    fontWeight: '600',
                                    background: faqLang === 'en' ? '#fff' : 'transparent',
                                    color: faqLang === 'en' ? '#0f172a' : '#64748b',
                                    boxShadow: faqLang === 'en' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                                    transition: 'all 0.2s',
                                    outline: 'none'
                                }}
                            >
                                English
                            </button>
                            <button
                                type="button"
                                onClick={() => setFaqLang('hi')}
                                style={{
                                    border: 'none',
                                    padding: '6px 12px',
                                    borderRadius: '4px',
                                    cursor: 'pointer',
                                    fontSize: '12px',
                                    fontWeight: '600',
                                    background: faqLang === 'hi' ? '#fff' : 'transparent',
                                    color: faqLang === 'hi' ? '#0f172a' : '#64748b',
                                    boxShadow: faqLang === 'hi' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                                    transition: 'all 0.2s',
                                    outline: 'none'
                                }}
                            >
                                Hindi (हिंदी)
                            </button>
                        </div>
                    </div>
                    <div className="card-body">
                        <p style={{ fontSize: '13px', color: '#64748b', marginBottom: '15px' }}>
                            These questions will be asked to the user when they upload a prescription. Answers will be visible on the verification screen.
                        </p>
                        
                        {(config.faqs || []).map((faq, index) => (
                            <div key={index} style={{ display: 'flex', gap: '10px', marginBottom: '10px' }}>
                                {faqLang === 'en' ? (
                                    <input 
                                        type="text" 
                                        value={faq.question || ''} 
                                        onChange={(e) => {
                                            const newFaqs = [...(config.faqs || [])];
                                            newFaqs[index].question = e.target.value;
                                            setConfig({...config, faqs: newFaqs});
                                        }}
                                        placeholder="Enter question in English..."
                                        style={{ flex: 1, padding: '10px', borderRadius: '8px', border: '1px solid #e2e8f0' }}
                                    />
                                ) : (
                                    <input 
                                        type="text" 
                                        value={faq.question_hi || ''} 
                                        onChange={(e) => {
                                            const newFaqs = [...(config.faqs || [])];
                                            newFaqs[index].question_hi = e.target.value;
                                            setConfig({...config, faqs: newFaqs});
                                        }}
                                        placeholder="हिंदी में प्रश्न दर्ज करें..."
                                        style={{ flex: 1, padding: '10px', borderRadius: '8px', border: '1px solid #e2e8f0' }}
                                    />
                                )}
                                <button 
                                    onClick={() => {
                                        const newFaqs = (config.faqs || []).filter((_, i) => i !== index);
                                        setConfig({...config, faqs: newFaqs});
                                    }}
                                    style={{ background: '#fee2e2', color: '#ef4444', border: 'none', borderRadius: '8px', padding: '0 15px', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
                                >
                                    <Trash2 size={18} />
                                </button>
                            </div>
                        ))}
                        
                        <button 
                            onClick={() => {
                                const newFaqs = [...(config.faqs || []), { id: Date.now().toString(), question: '', question_hi: '' }];
                                setConfig({...config, faqs: newFaqs});
                            }}
                            style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#f8fafc', border: '1px dashed #cbd5e1', padding: '10px 15px', borderRadius: '8px', cursor: 'pointer', color: '#3b82f6', fontWeight: '600', marginTop: '10px' }}
                        >
                            <Plus size={18} /> Add New Question
                        </button>
                    </div>
                </div>

                {/* Service Area, Villages & Unserviceable Notice (Admin Configurable) */}
                <div className="settings-card glass-card full-width" style={{ marginTop: '20px' }}>
                    <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <MapPin size={20} color="#3182ce" />
                            <div>
                                <h3 style={{ margin: 0 }}>Service Area & Village Customization (सेवा क्षेत्र व गाँव प्रबंधन)</h3>
                                <p style={{ margin: '2px 0 0 0', fontSize: '12px', color: '#64748b' }}>
                                    Manage delivery villages (छापर, सांडवा, बीदासर), accepted PIN codes, and automatic fallback warning notices.
                                </p>
                            </div>
                        </div>
                    </div>
                    <div className="card-body">
                        {/* Single Source of Truth: PIN Code -> Villages Mapping */}
                        <div style={{ marginBottom: '20px', padding: '16px', background: '#f0fdf4', borderRadius: '10px', border: '1px solid #bbf7d0' }}>
                            <div style={{ marginBottom: '12px' }}>
                                <label style={{ fontWeight: '700', fontSize: '13px', color: '#166534', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                    <MapPin size={16} color="#15803d" />
                                    2-Level Check: PIN Code ➔ Village/City Dropdown Mappings (पिन कोड अनुसार गाँव/शहर ड्रॉपडाउन)
                                </label>
                                <p style={{ margin: '3px 0 0 0', fontSize: '12px', color: '#15803d' }}>
                                    When patient enters a serviceable PIN code, the system will dynamically show a dropdown containing these specific villages/cities for that PIN.
                                </p>
                            </div>

                            {/* Add New Stoppage Mapping Row (on top) */}
                            <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-end', flexWrap: 'wrap', background: '#ffffff', padding: '12px', borderRadius: '8px', border: '1px dashed #86efac', marginBottom: '12px' }}>
                                <div style={{ width: '120px' }}>
                                    <label style={{ fontSize: '11px', fontWeight: '700', color: '#166534', display: 'block', marginBottom: '4px' }}>New PIN Code</label>
                                    <input 
                                        type="text" 
                                        value={newPincode} 
                                        onChange={(e) => setNewPincode(e.target.value)}
                                        placeholder="e.g. 331502"
                                        style={{ width: '100%', padding: '6px 8px', fontSize: '13px', borderRadius: '6px', border: '1px solid #cbd5e1' }}
                                    />
                                </div>
                                <div style={{ flex: 1, minWidth: '180px' }}>
                                    <label style={{ fontSize: '11px', fontWeight: '700', color: '#166534', display: 'block', marginBottom: '4px' }}>Stoppage / Village Name</label>
                                    <input 
                                        type="text" 
                                        value={newPinVillages} 
                                        onChange={(e) => setNewPinVillages(e.target.value)}
                                        placeholder="e.g. छापर"
                                        style={{ width: '100%', padding: '6px 8px', fontSize: '13px', borderRadius: '6px', border: '1px solid #cbd5e1' }}
                                    />
                                </div>
                                <div style={{ width: '140px' }}>
                                    <label style={{ fontSize: '11px', fontWeight: '700', color: '#166534', display: 'block', marginBottom: '4px' }}>Delivery Charge (₹)</label>
                                    <input 
                                        type="number" 
                                        min="0"
                                        value={newPinCharge} 
                                        onChange={(e) => setNewPinCharge(e.target.value)}
                                        placeholder="e.g. 20"
                                        style={{ width: '100%', padding: '6px 8px', fontSize: '13px', borderRadius: '6px', border: '1px solid #cbd5e1' }}
                                    />
                                </div>
                                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: '700', color: '#166534', cursor: 'pointer', height: '34px', padding: '0 8px', background: '#f0fdf4', borderRadius: '6px', border: '1px solid #bbf7d0' }}>
                                    <input
                                        type="checkbox"
                                        checked={newPinCod}
                                        onChange={(e) => setNewPinCod(e.target.checked)}
                                    />
                                    Partner COD
                                </label>
                                <button
                                    type="button"
                                    onClick={handleAddPincodeMapping}
                                    style={{ padding: '8px 14px', background: '#16a34a', color: '#fff', border: 'none', borderRadius: '6px', fontWeight: '700', fontSize: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', height: '34px' }}
                                >
                                    <Plus size={14} /> Add Stoppage
                                </button>
                            </div>

                            {/* Scrollable Table of PIN to Stoppage + Delivery Charge + Partner COD Mappings */}
                            <div style={{ maxHeight: '340px', overflowY: 'auto', border: '1px solid #cbd5e1', borderRadius: '8px', background: '#ffffff' }}>
                                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                                    <thead style={{ position: 'sticky', top: 0, background: '#f8fafc', zIndex: 1, borderBottom: '1px solid #cbd5e1' }}>
                                        <tr>
                                            <th style={{ textAlign: 'left', padding: '10px 12px', fontSize: '11px', color: '#475569', fontWeight: '800', width: '44px' }}>#</th>
                                            <th style={{ textAlign: 'left', padding: '10px 12px', fontSize: '11px', color: '#475569', fontWeight: '800', width: '120px' }}>PIN Code</th>
                                            <th style={{ textAlign: 'left', padding: '10px 12px', fontSize: '11px', color: '#475569', fontWeight: '800' }}>Stoppage / Village Name</th>
                                            <th style={{ textAlign: 'left', padding: '10px 12px', fontSize: '11px', color: '#475569', fontWeight: '800', width: '140px' }}>Delivery Charge (₹)</th>
                                            <th style={{ textAlign: 'center', padding: '10px 12px', fontSize: '11px', color: '#475569', fontWeight: '800', width: '105px' }}>Partner COD</th>
                                            <th style={{ textAlign: 'center', padding: '10px 12px', fontSize: '11px', color: '#475569', fontWeight: '800', width: '105px' }}>Action</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {(config.pincodeVillages || []).length === 0 ? (
                                            <tr>
                                                <td colSpan="6" style={{ padding: '18px', textAlign: 'center', color: '#94a3b8', fontSize: '12px' }}>
                                                    No stoppages added yet. Add a PIN Code and Stoppage above.
                                                </td>
                                            </tr>
                                        ) : (
                                            (config.pincodeVillages || []).map((mapping, idx) => {
                                                const isEditing = editingPinIdx === idx;
                                                const codListLower = getPartnerCodLocList().map(s => s.toLowerCase());
                                                const villageKey = String(mapping.villages || '').split(',')[0].trim();
                                                const pinKey = String(mapping.pincode || '').trim();
                                                const isCodEnabled = Boolean(
                                                    (villageKey && codListLower.includes(villageKey.toLowerCase())) ||
                                                    (pinKey && codListLower.includes(pinKey.toLowerCase()))
                                                );
                                                return (
                                                    <tr key={idx} style={{ borderBottom: '1px solid #f1f5f9', background: isEditing ? '#f8fafc' : '#ffffff' }}>
                                                        <td style={{ padding: '8px 12px', color: '#64748b', fontWeight: '700' }}>{idx + 1}</td>
                                                        <td style={{ padding: '8px 12px' }}>
                                                            {isEditing ? (
                                                                <input
                                                                    type="text"
                                                                    value={mapping.pincode}
                                                                    onChange={(e) => handleUpdatePincode(idx, e.target.value)}
                                                                    placeholder="331502"
                                                                    style={{ width: '100%', padding: '6px 8px', fontSize: '13px', fontWeight: '700', borderRadius: '6px', border: '1px solid #3b82f6' }}
                                                                />
                                                            ) : (
                                                                <span style={{ fontWeight: '700', color: '#1e293b' }}>{mapping.pincode || '—'}</span>
                                                            )}
                                                        </td>
                                                        <td style={{ padding: '8px 12px' }}>
                                                            {isEditing ? (
                                                                <input
                                                                    type="text"
                                                                    value={mapping.villages}
                                                                    onChange={(e) => handleUpdateVillagesForPin(idx, e.target.value)}
                                                                    placeholder="e.g. छापर"
                                                                    style={{ width: '100%', padding: '6px 8px', fontSize: '13px', borderRadius: '6px', border: '1px solid #3b82f6' }}
                                                                />
                                                            ) : (
                                                                <span style={{ fontWeight: '600', color: '#334155' }}>{mapping.villages || '—'}</span>
                                                            )}
                                                        </td>
                                                        <td style={{ padding: '8px 12px' }}>
                                                            {isEditing ? (
                                                                <input
                                                                    type="number"
                                                                    min="0"
                                                                    value={mapping.deliveryCharge ?? ''}
                                                                    onChange={(e) => handleUpdateChargeForPin(idx, e.target.value)}
                                                                    placeholder="e.g. 20"
                                                                    style={{ width: '100%', padding: '6px 8px', fontSize: '13px', fontWeight: '700', borderRadius: '6px', border: '1px solid #3b82f6' }}
                                                                />
                                                            ) : (
                                                                <span style={{ fontWeight: '700', color: '#0f766e' }}>
                                                                    ₹{mapping.deliveryCharge !== undefined && mapping.deliveryCharge !== '' ? mapping.deliveryCharge : (config.flatDeliveryCharge || 0)}
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td style={{ padding: '8px 12px', textAlign: 'center' }}>
                                                            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer', padding: '4px 10px', borderRadius: '14px', background: isCodEnabled ? '#dcfce7' : '#f1f5f9', color: isCodEnabled ? '#15803d' : '#64748b', fontSize: '11px', fontWeight: '700' }}>
                                                                <input
                                                                    type="checkbox"
                                                                    checked={isCodEnabled}
                                                                    onChange={() => togglePartnerCodLocation(villageKey || pinKey)}
                                                                    style={{ cursor: 'pointer' }}
                                                                />
                                                                {isCodEnabled ? 'Yes' : 'No'}
                                                            </label>
                                                        </td>
                                                        <td style={{ padding: '8px 12px', textAlign: 'center' }}>
                                                            <div style={{ display: 'inline-flex', gap: '6px', alignItems: 'center' }}>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setEditingPinIdx(isEditing ? null : idx)}
                                                                    style={{
                                                                        background: isEditing ? '#dcfce7' : '#eff6ff',
                                                                        border: 'none',
                                                                        color: isEditing ? '#15803d' : '#2563eb',
                                                                        padding: '7px',
                                                                        borderRadius: '6px',
                                                                        cursor: 'pointer'
                                                                    }}
                                                                    title={isEditing ? 'Done editing' : 'Edit this stoppage'}
                                                                >
                                                                    {isEditing ? <Check size={15} /> : <Edit2 size={15} />}
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleRemovePincodeMapping(idx)}
                                                                    style={{ background: '#fee2e2', border: 'none', color: '#dc2626', padding: '7px', borderRadius: '6px', cursor: 'pointer' }}
                                                                    title="Delete this stoppage"
                                                                >
                                                                    <Trash2 size={15} />
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                );
                                            })
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        {/* Dynamic Warning Notice */}
                        <div className="input-group" style={{ marginBottom: '16px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                                <label style={{ margin: 0 }}>Dynamic Unserviceable Warning Notice (Hindi / Local Text)</label>
                                <button
                                    type="button"
                                    onClick={handleSyncNoticeWithVillages}
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '6px',
                                        padding: '4px 10px',
                                        background: '#ecfdf5',
                                        color: '#059669',
                                        border: '1px solid #a7f3d0',
                                        borderRadius: '6px',
                                        fontSize: '11px',
                                        fontWeight: '600',
                                        cursor: 'pointer'
                                    }}
                                >
                                    <RefreshCw size={12} /> Sync with Villages
                                </button>
                            </div>
                            <textarea 
                                rows={2}
                                value={config.unserviceableNotice || ''} 
                                onChange={(e) => setConfig({...config, unserviceableNotice: e.target.value})}
                                placeholder="इस शहर/गाँव में अभी सेवा उपलब्ध नहीं है, शीघ्र ही सेवा शुरू होगी, अभी यह सेवा छापर, सांडवा, बीदासर के लिए उपलब्ध है"
                                style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px', resize: 'vertical' }}
                            />
                            <small>This exact warning text is rendered in real time if the customer's delivery area is outside coverage.</small>
                        </div>

                        
                    </div>
                </div>
            </div>
        </div>
    );
};

export default PharmacySettings;
