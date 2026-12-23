import React from 'react';
import { useNavigate } from 'react-router-dom';
import { LogOut, Shield, LayoutDashboard } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

const StaffPortalHeader = ({ title, subtitle, icon: Icon, accentColor = '#0284c7', headerBg = '#0f172a', badgeText }) => {
    const { user, logout } = useAuth();
    const navigate = useNavigate();

    const handleLogout = async () => {
        await logout();
        navigate('/login');
    };

    return (
        <header style={{
            background: headerBg,
            color: '#fff',
            padding: '12px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
            boxShadow: '0 4px 12px rgba(15, 23, 42, 0.15)',
            position: 'sticky',
            top: 0,
            zIndex: 50
        }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                <div style={{
                    width: '38px',
                    height: '38px',
                    borderRadius: '10px',
                    background: accentColor,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0
                }}>
                    {Icon ? <Icon size={20} color="#fff" /> : <Shield size={20} color="#fff" />}
                </div>
                <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: '15px', letterSpacing: '-0.2px' }}>{title}</strong>
                        {badgeText && (
                            <span style={{
                                fontSize: '11px',
                                fontWeight: '700',
                                background: 'rgba(255,255,255,0.14)',
                                color: '#e2e8f0',
                                padding: '2px 8px',
                                borderRadius: '999px'
                            }}>
                                {badgeText}
                            </span>
                        )}
                    </div>
                    {subtitle && (
                        <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px' }}>
                            {subtitle}
                        </div>
                    )}
                </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '12px', color: '#cbd5e1', fontWeight: '600' }}>
                    {user?.name || 'Staff'}
                </span>
                {user?.isSuperAdmin && (
                    <button
                        type="button"
                        onClick={() => navigate('/admin')}
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '6px 12px',
                            borderRadius: '8px',
                            border: '1px solid rgba(255,255,255,0.2)',
                            background: 'rgba(255,255,255,0.08)',
                            color: '#fff',
                            fontSize: '12px',
                            fontWeight: '600',
                            cursor: 'pointer'
                        }}
                    >
                        <LayoutDashboard size={14} /> Admin
                    </button>
                )}
                <button
                    type="button"
                    onClick={handleLogout}
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '6px 12px',
                        borderRadius: '8px',
                        border: 'none',
                        background: '#ef4444',
                        color: '#fff',
                        fontSize: '12px',
                        fontWeight: '700',
                        cursor: 'pointer'
                    }}
                >
                    <LogOut size={14} /> Logout
                </button>
            </div>
        </header>
    );
};

export default StaffPortalHeader;
