import React, { useEffect, useState, useRef } from 'react';
import { NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom';
import { LayoutDashboard, Users, Image, Settings, LogOut, Search, Bell, Maximize, Menu, ChevronDown, CheckCheck, TrendingUp, Wallet, Calendar, FileText, Stethoscope, MessageSquare, CreditCard, Globe } from 'lucide-react';
import { io } from "socket.io-client";
import toast from 'react-hot-toast';
import api, { API_BASE_URL } from '../../services/api';
import { useConfirm } from '../../context/ConfirmContext';
import { useAuth } from '../../context/AuthContext';
import './AdminLayout.css';

// Simple notification sound
const NOTIFICATION_SOUND = 'https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3';

const ADMIN_PAGES = [
    { title: 'Dashboard', path: '/admin', group: 'Overview', keywords: 'home overview stats analytics' },
    { title: 'Users & Volunteers', path: '/admin/users', group: 'Users', keywords: 'members volunteers accounts' },
    { title: 'Inquiries / Leads', path: '/admin/leads', group: 'Users', keywords: 'contact messages enquiries' },
    { title: 'Hero Sliders', path: '/admin/sliders', group: 'Home Page', keywords: 'banner carousel home' },
    { title: 'Crowdfunding', path: '/admin/crowdfunding', group: 'Home Page', keywords: 'donation campaign fundraise' },
    { title: 'Home FAQs', path: '/admin/faqs', group: 'Home Page', keywords: 'questions help' },
    { title: 'Page Management', path: '/admin/cms', group: 'Content', keywords: 'cms pages dynamic' },
    { title: 'Create Event', path: '/admin/events', group: 'Events', keywords: 'events camp' },
    { title: 'Events Slider', path: '/admin/events-header', group: 'Events', keywords: 'event banner header' },
    { title: 'Manage Doctors', path: '/admin/doctors', group: 'Doctors', keywords: 'doctor list clinic' },
    { title: 'Doctor Availability', path: '/admin/availability', group: 'Doctors', keywords: 'schedule slots timing' },
    { title: 'Body Tests', path: '/admin/body-tests', group: 'Doctors', keywords: 'lab test diagnostic' },
    { title: 'Doctor FAQs', path: '/admin/doctor-faq', group: 'Doctors', keywords: 'consultation questions' },
    { title: 'Doctor Reports', path: '/admin/doctors/reports', group: 'Doctors', keywords: 'patient reports medical' },
    { title: 'Prescription Queue', path: '/admin/prescriptions', group: 'Pharmacy', keywords: 'rx verify medicine marg' },
    { title: 'Order Medicine', path: '/admin/order-medicine', group: 'Pharmacy', keywords: 'create manual order bill marg' },
    { title: 'Order Management', path: '/admin/pharmacy-orders', group: 'Pharmacy', keywords: 'pharmacy orders cod status' },
    { title: 'Restocked Advance Orders', path: '/admin/advance-orders/restocked', group: 'Pharmacy', keywords: 'shortlisted advance stock' },
    { title: 'Order Dispatch', path: '/admin/dispatch', group: 'Pharmacy', keywords: 'pack dispatch shipping' },
    { title: 'Route Management', path: '/admin/delivery', group: 'Pharmacy', keywords: 'delivery routes village pincode' },
    { title: 'Pharmacy Settings', path: '/admin/pharmacy-settings', group: 'Pharmacy', keywords: 'marg erp sync delivery fee platform' },
    { title: 'Create Staff', path: '/admin/create-delivery-boy', group: 'Pharmacy', keywords: 'delivery boy packer village partner balance' },
    { title: 'Commission Reports', path: '/admin/reports/commission', group: 'Reports', keywords: 'referral earnings' },
    { title: 'User Transactions', path: '/admin-user-explorer/transactions', group: 'Finance', keywords: 'explorer ledger history' },
    { title: 'Transaction Management', path: '/admin/transaction-management', group: 'Finance', keywords: 'payments donations receipts' },
    { title: 'Subscriptions', path: '/admin/subscriptions', group: 'Finance', keywords: 'recurring autopay plans' },
    { title: 'Payouts', path: '/admin/payouts', group: 'Finance', keywords: 'withdrawals bank settlement' },
    { title: 'WhatsApp Sessions', path: '/admin/whatsapp', group: 'Communication', keywords: 'otp bot qr connect' },
    { title: 'Site Settings', path: '/admin/settings', group: 'System', keywords: 'config logo general' }
];

const scoreAdminPageMatch = (page, rawQuery) => {
    const q = rawQuery.trim().toLowerCase();
    if (!q) return 0;
    const title = page.title.toLowerCase();
    const haystack = `${title} ${page.group.toLowerCase()} ${page.keywords} ${page.path.toLowerCase()}`;

    if (title === q) return 100;
    if (title.startsWith(q)) return 90;
    if (title.includes(q)) return 75;
    if (haystack.includes(q)) return 55;

    // Word-by-word partial match
    const words = q.split(/\s+/).filter(Boolean);
    if (words.length > 1 && words.every(w => haystack.includes(w))) return 50;

    // Subsequence fuzzy match (handles typos/abbreviations like "prsc", "whtsp")
    let qi = 0;
    for (let i = 0; i < title.length && qi < q.length; i++) {
        if (title[i] === q[qi]) qi++;
    }
    if (qi === q.length) return 35;

    return 0;
};

const AdminLayout = () => {
    const { showAlert } = useConfirm();
    const navigate = useNavigate();
    const location = useLocation();
    const { user, logout } = useAuth();
    const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
    const [isProfileDropdownOpen, setIsProfileDropdownOpen] = useState(false);
    const [isWhatsappDisconnected, setIsWhatsappDisconnected] = useState(false);
    const [globalSearch, setGlobalSearch] = useState('');
    const [isSearchOpen, setIsSearchOpen] = useState(false);
    const [activeSearchIdx, setActiveSearchIdx] = useState(0);
    const globalSearchRef = useRef(null);
    const globalSearchInputRef = useRef(null);

    const searchResults = React.useMemo(() => {
        if (!globalSearch.trim()) return [];
        return ADMIN_PAGES
            .map(page => ({ ...page, score: scoreAdminPageMatch(page, globalSearch) }))
            .filter(page => page.score > 0)
            .sort((a, b) => b.score - a.score)
            .slice(0, 8);
    }, [globalSearch]);

    useEffect(() => {
        setActiveSearchIdx(0);
    }, [globalSearch]);

    useEffect(() => {
        const handleGlobalShortcut = (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                globalSearchInputRef.current?.focus();
                setIsSearchOpen(true);
            }
        };
        const handleOutsideSearch = (e) => {
            if (globalSearchRef.current && !globalSearchRef.current.contains(e.target)) {
                setIsSearchOpen(false);
            }
        };
        window.addEventListener('keydown', handleGlobalShortcut);
        document.addEventListener('mousedown', handleOutsideSearch);
        return () => {
            window.removeEventListener('keydown', handleGlobalShortcut);
            document.removeEventListener('mousedown', handleOutsideSearch);
        };
    }, []);

    const handleSelectGlobalPage = (page) => {
        if (!page) return;
        navigate(page.path);
        setGlobalSearch('');
        setIsSearchOpen(false);
        globalSearchInputRef.current?.blur();
    };

    useEffect(() => {
        const handleCollapseSidebar = (e) => {
            const collapsed = typeof e?.detail?.collapsed === 'boolean' ? e.detail.collapsed : true;
            setIsSidebarCollapsed(collapsed);
        };
        window.addEventListener('admin:collapse-sidebar', handleCollapseSidebar);
        return () => window.removeEventListener('admin:collapse-sidebar', handleCollapseSidebar);
    }, []);

    useEffect(() => {
        if (location.pathname.startsWith('/admin/prescriptions')) {
            setIsSidebarCollapsed(window.innerWidth >= 992);
        } else {
            setIsSidebarCollapsed(false);
        }
    }, [location.pathname]);

    // Notification State
    const [notifications, setNotifications] = useState([]);
    const [unreadCount, setUnreadCount] = useState(0);
    const [restockedCount, setRestockedCount] = useState(0);
    const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
    const [isHomeDropdownOpen, setHomeDropdownOpen] = useState(false);
    const [isEventsDropdownOpen, setEventsDropdownOpen] = useState(false);
    const [isReportsDropdownOpen, setReportsDropdownOpen] = useState(false);
    const [isDoctorsDropdownOpen, setDoctorsDropdownOpen] = useState(false);
    const [isPharmacyDropdownOpen, setPharmacyDropdownOpen] = useState(false);
    const [isRinging, setIsRinging] = useState(false);
    const socketRef = useRef(null);
    const notificationRef = useRef(null);
    const audioRef = useRef(null);

    // Initialize audio on mount & unlock on first user gesture
    useEffect(() => {
        audioRef.current = new Audio(NOTIFICATION_SOUND);
        audioRef.current.loop = true;

        const unlockAudio = () => {
            if (!audioRef.current) return;
            audioRef.current.muted = true;
            audioRef.current.play().then(() => {
                audioRef.current.pause();
                audioRef.current.currentTime = 0;
                audioRef.current.muted = false;
            }).catch(() => {
                if (audioRef.current) audioRef.current.muted = false;
            });
            window.removeEventListener('pointerdown', unlockAudio);
            window.removeEventListener('keydown', unlockAudio);
        };
        window.addEventListener('pointerdown', unlockAudio, { once: true });
        window.addEventListener('keydown', unlockAudio, { once: true });
        return () => {
            window.removeEventListener('pointerdown', unlockAudio);
            window.removeEventListener('keydown', unlockAudio);
        };
    }, []);

    const fetchNotifications = async () => {
        try {
            const res = await api.get('/notifications');
            setNotifications(res.data.notifications || []);
            setUnreadCount(res.data.unreadCount || 0);
        } catch (err) {
            console.error("Failed to fetch notifications", err);
        }
    };

    const fetchRestockedCount = async () => {
        try {
            const res = await api.get('/orders/advance-orders/restocked');
            setRestockedCount(Array.isArray(res.data) ? res.data.length : 0);
        } catch {
            // Ignore for roles without Order Management view permission
        }
    };

    const fetchWhatsappStatus = async () => {
        try {
            const res = await api.get('/whatsapp/status/admin');
            setIsWhatsappDisconnected(res.data?.status !== 'connected');
        } catch {
            setIsWhatsappDisconnected(true);
        }
    };

    useEffect(() => {
        fetchWhatsappStatus();
        const interval = setInterval(fetchWhatsappStatus, 60000);
        const handleWaEvent = (e) => {
            if (e?.detail?.status) {
                setIsWhatsappDisconnected(e.detail.status !== 'connected');
            }
        };
        window.addEventListener('admin:whatsapp-status', handleWaEvent);
        return () => {
            clearInterval(interval);
            window.removeEventListener('admin:whatsapp-status', handleWaEvent);
        };
    }, [location.pathname]);

    const stopRingtone = () => {
        if (audioRef.current) {
            audioRef.current.pause();
            audioRef.current.currentTime = 0;
        }
        setIsRinging(false);
    };

    const playFallbackBeep = () => {
        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;
            const ctx = new AudioCtx();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(880, ctx.currentTime);
            gain.gain.setValueAtTime(0.15, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start();
            osc.stop(ctx.currentTime + 0.6);
        } catch {
            // ignore WebAudio errors
        }
    };

    useEffect(() => {
        // Initialize Socket
        socketRef.current = io(API_BASE_URL, {
            withCredentials: true,
            reconnection: true
        });

        const joinAndSync = () => {
            socketRef.current?.emit('join_admin_notifications');
            fetchNotifications();
        };

        socketRef.current.on('connect', joinAndSync);
        if (socketRef.current.connected) {
            joinAndSync();
        }

        const playAlert = () => {
            setIsRinging(true);
            if (audioRef.current) {
                audioRef.current.muted = false;
                audioRef.current.play().catch((e) => {
                    console.log('Audio play failed, using fallback chime', e);
                    playFallbackBeep();
                });
            } else {
                playFallbackBeep();
            }
        };

        socketRef.current.on('new_donation', (newNotification) => {
            playAlert();
            toast.success(
                <div onClick={() => { setIsNotificationsOpen(true); stopRingtone(); }} style={{ cursor: 'pointer' }}>
                    <b>New Donation!</b>
                    <p style={{ margin: 0, fontSize: '0.9rem' }}>{newNotification.message}</p>
                </div>,
                { duration: 5000 }
            );
            setNotifications(prev => [newNotification, ...prev]);
            setUnreadCount(prev => prev + 1);
        });

        socketRef.current.on('new_payout_request', (newNotification) => {
            playAlert();
            toast.success(
                <div onClick={() => { setIsNotificationsOpen(true); stopRingtone(); }} style={{ cursor: 'pointer' }}>
                    <b>Payout Requested</b>
                    <p style={{ margin: 0, fontSize: '0.9rem' }}>{newNotification.message}</p>
                </div>,
                { duration: 6000, icon: '💸' }
            );
            setNotifications(prev => [newNotification, ...prev]);
            setUnreadCount(prev => prev + 1);
        });

        socketRef.current.on('new_prescription_request', (newNotification) => {
            playAlert();
            const isPayment = newNotification.type === 'ORDER_PAID';

            toast.success(
                <div onClick={() => {
                    setIsNotificationsOpen(true);
                    stopRingtone();
                    if (isPayment) navigate('/admin/pharmacy-orders');
                    else navigate('/admin/prescriptions');
                }} style={{ cursor: 'pointer' }}>
                    <b>{isPayment ? '💰 Order Paid!' : '📄 New Prescription!'}</b>
                    <p style={{ margin: 0, fontSize: '0.9rem' }}>{newNotification.message}</p>
                </div>,
                { duration: 8000, icon: isPayment ? '💰' : '📄' }
            );

            setNotifications(prev => [newNotification, ...prev]);
            setUnreadCount(prev => prev + 1);
        });

        socketRef.current.on('subscription_cancelled', (newNotification) => {
            playAlert();
            toast.error(
                <div onClick={() => {
                    setIsNotificationsOpen(true);
                    stopRingtone();
                    navigate('/admin/subscriptions');
                }} style={{ cursor: 'pointer' }}>
                    <b>🛑 Subscription Cancelled!</b>
                    <p style={{ margin: 0, fontSize: '0.9rem' }}>{newNotification.message}</p>
                </div>,
                { duration: 8000 }
            );

            setNotifications(prev => [newNotification, ...prev]);
            setUnreadCount(prev => prev + 1);
        });

        socketRef.current.on('restock_alert', () => {
            fetchRestockedCount();
            fetchNotifications();
        });

        fetchNotifications();
        fetchRestockedCount();

        return () => {
            if (socketRef.current) socketRef.current.disconnect();
            if (audioRef.current) {
                audioRef.current.pause();
                audioRef.current.currentTime = 0;
            }
        };
    }, [navigate]); // Only run on mount (and if navigate changes, which is stable)

    useEffect(() => {
        fetchRestockedCount();
    }, [location.pathname]);

    // Handle Click Outside Notification Panel
    useEffect(() => {
        const handleClickOutside = (event) => {
            if (notificationRef.current && !notificationRef.current.contains(event.target)) {
                setIsNotificationsOpen(false);
            }
        };

        if (isNotificationsOpen) {
            document.addEventListener('mousedown', handleClickOutside);
        }

        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, [isNotificationsOpen]);

    // Auto-expand Events Dropdown if active
    useEffect(() => {
        if (location.pathname === '/admin/events' ||
            location.pathname.includes('/admin/events-header') ||
            location.pathname.includes('/admin/event-videos') ||
            location.pathname.includes('/admin/galleries')) {
            setEventsDropdownOpen(true);
        }

        if (location.pathname.includes('/admin/doctors') ||
            location.pathname.includes('/admin/availability') ||
            location.pathname.includes('/admin/body-tests') ||
            location.pathname.includes('/admin/doctor-faq')) {
            setDoctorsDropdownOpen(true);
        }

        if (location.pathname.includes('/admin/prescriptions') ||
            location.pathname.includes('/admin/order-medicine') ||
            location.pathname.includes('/admin/delivery') ||
            location.pathname.includes('/admin/create-delivery-boy') ||
            location.pathname.includes('/admin/dispatch') ||
            location.pathname.includes('/admin/pharmacy-orders')) {
            setPharmacyDropdownOpen(true);
        }
    }, [location.pathname]);

    const handleMarkAllRead = async () => {
        try {
            await api.put('/notifications/read-all');
            setNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
            setUnreadCount(0);
        } catch (err) {
            console.error(err);
        }
    };

    const handleLogout = () => {
        if (socketRef.current) socketRef.current.disconnect();
        logout();
    };

    const handleFullScreen = () => {
        if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen().catch((err) => {
                console.error(`Error attempting to enable full-screen mode: ${err.message} (${err.name})`);
            });
        } else {
            if (document.exitFullscreen) {
                document.exitFullscreen();
            }
        }
    };

    const handleNotificationClick = (notif) => {
        setIsNotificationsOpen(false);

        if (notif.onModel === 'PayoutRequest') {
            navigate('/admin/payouts');
            return;
        }

        if (notif.onModel === 'Order' || notif.type === 'ORDER_PAID') {
            navigate('/admin/pharmacy-orders');
            return;
        }

        if (notif.onModel === 'Prescription') {
            navigate('/admin/prescriptions');
            return;
        }

        if (notif.onModel === 'Subscription' || notif.type === 'SUBSCRIPTION_CANCELLED') {
            navigate('/admin/subscriptions');
            return;
        }

        if (notif.referenceId) {
            navigate('/admin/transaction-management', {
                state: { openTransactionId: notif.referenceId }
            });
        }
    };

    if (!user) return null;

    return (
        <div className="admin-container">
            <div className={`admin-sidebar ${isSidebarCollapsed ? 'collapsed' : ''}`}>
                <div
                    className="admin-brand"
                    onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
                    style={{ cursor: 'pointer' }}
                >
                    {isSidebarCollapsed ? <Menu size={24} /> : 'Dharmarth'}
                </div>
                <nav className="admin-nav">
                    <NavLink to="/admin" end className={({ isActive }) => `admin-link ${isActive ? 'active' : ''}`} onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}>
                        <LayoutDashboard size={20} title={isSidebarCollapsed ? "Dashboard" : ""} />
                        <span className="admin-link-text">Dashboard</span>
                    </NavLink>
                    <NavLink to="/admin/users" className={({ isActive }) => `admin-link ${isActive ? 'active' : ''}`} onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}>
                        <Users size={20} title={isSidebarCollapsed ? "User Management" : ""} />
                        <span className="admin-link-text">User Management</span>
                    </NavLink>
                    <NavLink to="/admin/leads" className={({ isActive }) => `admin-link ${isActive ? 'active' : ''}`} onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}>
                        <MessageSquare size={20} title={isSidebarCollapsed ? "Leads & Inquiries" : ""} />
                        <span className="admin-link-text">Leads & Inquiries</span>
                    </NavLink>
                    {/* Home Management Dropdown */}
                    <div className="admin-link-dropdown-container">
                        <div
                            className={`admin-link ${location.pathname === '/admin/sliders' ||
                                location.pathname === '/admin/crowdfunding'
                                ? 'active' : ''
                                }`}
                            onClick={() => {
                                setHomeDropdownOpen(!isHomeDropdownOpen);
                                setEventsDropdownOpen(false);
                                setDoctorsDropdownOpen(false);
                                setPharmacyDropdownOpen(false);
                                setReportsDropdownOpen(false);
                            }}
                            style={{ cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                        >
                            <div style={{ display: 'flex', alignItems: 'center' }}>
                                <Image size={20} title={isSidebarCollapsed ? "Home Management" : ""} />
                                <span className="admin-link-text">Home Management</span>
                            </div>
                            {!isSidebarCollapsed && <ChevronDown size={14} style={{ transform: isHomeDropdownOpen || location.pathname === '/admin/sliders' || location.pathname === '/admin/crowdfunding' ? 'rotate(180deg)' : 'rotate(0deg)', transition: '0.2s' }} />}
                        </div>

                        {isHomeDropdownOpen && (
                            <div className="admin-dropdown-links" style={{ paddingLeft: 35, display: 'flex', flexDirection: 'column', gap: 5, marginTop: 5 }}>
                                <NavLink to="/admin/sliders" className={({ isActive }) => `admin-sublink ${isActive ? 'active-sub' : ''}`} onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}>
                                    Hero Sliders
                                </NavLink>
                                <NavLink to="/admin/crowdfunding" className={({ isActive }) => `admin-sublink ${isActive ? 'active-sub' : ''}`} onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}>
                                    Home crowdfunding
                                </NavLink>
                                <NavLink to="/admin/faqs" className={({ isActive }) => `admin-sublink ${isActive ? 'active-sub' : ''}`} onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}>
                                    Manage FAQs
                                </NavLink>
                            </div>
                        )}
                    </div>
                    <NavLink to="/admin/cms" className={({ isActive }) => `admin-link ${isActive ? 'active' : ''}`} onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}>
                        <Globe size={20} title={isSidebarCollapsed ? "Page Management" : ""} />
                        <span className="admin-link-text">Page Management</span>
                    </NavLink>
                    {/* Events Dropdown */}
                    <div className="admin-link-dropdown-container">
                        <div
                            className={`admin-link ${location.pathname === '/admin/events' ||
                                location.pathname.includes('/admin/events-header') ||
                                location.pathname.includes('/admin/event-videos') ||
                                location.pathname.includes('/admin/galleries')
                                ? 'active' : ''
                                }`}
                            onClick={() => {
                                setEventsDropdownOpen(!isEventsDropdownOpen);
                                setDoctorsDropdownOpen(false);
                                setPharmacyDropdownOpen(false);
                                setReportsDropdownOpen(false);
                            }}
                            style={{ cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                        >
                            <div style={{ display: 'flex', alignItems: 'center' }}>
                                <Calendar size={20} title={isSidebarCollapsed ? "Event Management" : ""} />
                                <span className="admin-link-text">Events</span>
                            </div>
                            {!isSidebarCollapsed && <ChevronDown size={14} style={{ transform: isEventsDropdownOpen ? 'rotate(180deg)' : 'rotate(0deg)', transition: '0.2s' }} />}
                        </div>

                        {isEventsDropdownOpen && (
                            <div className="admin-dropdown-links" style={{ paddingLeft: 35, display: 'flex', flexDirection: 'column', gap: 5, marginTop: 5 }}>
                                <NavLink
                                    to="/admin/events" end
                                    className={({ isActive }) => `admin-sublink ${isActive ? 'active-sub' : ''}`}
                                    onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}
                                >
                                    create event
                                </NavLink>
                                <NavLink
                                    to="/admin/events-header"
                                    className={({ isActive }) => `admin-sublink ${isActive ? 'active-sub' : ''}`}
                                    onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}
                                >
                                    Events slider
                                </NavLink>
                               
                                {/* <NavLink
                                    to="/admin/galleries"
                                    className={({ isActive }) => `admin-sublink ${isActive ? 'active-sub' : ''}`}
                                    onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}
                                >
                                    Galleries
                                </NavLink> */}
                            </div>
                        )}
                    </div>


                    <div className="admin-link-dropdown-container">
                        <div
                            className={`admin-link ${location.pathname.includes('/admin/doctors') ||
                                location.pathname.includes('/admin/availability')
                                ? 'active' : ''
                                }`}
                            onClick={() => {
                                setDoctorsDropdownOpen(!isDoctorsDropdownOpen);
                                setEventsDropdownOpen(false);
                                setPharmacyDropdownOpen(false);
                                setReportsDropdownOpen(false);
                            }}
                            style={{ cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                        >
                            <div style={{ display: 'flex', alignItems: 'center' }}>
                                <Stethoscope size={20} title={isSidebarCollapsed ? "Doctors" : ""} />
                                <span className="admin-link-text">Doctors</span>
                            </div>
                            {!isSidebarCollapsed && <ChevronDown size={14} style={{ transform: isDoctorsDropdownOpen ? 'rotate(180deg)' : 'rotate(0deg)', transition: '0.2s' }} />}
                        </div>

                        {isDoctorsDropdownOpen && (
                            <div className="admin-dropdown-links" style={{ paddingLeft: 35, display: 'flex', flexDirection: 'column', gap: 5, marginTop: 5 }}>
                                <NavLink
                                    to="/admin/doctors"
                                    className={({ isActive }) => `admin-sublink ${isActive ? 'active-sub' : ''}`}
                                    style={{ color: '#64748b', textDecoration: 'none', fontSize: '0.9rem', padding: '5px 0' }}
                                    onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}
                                >
                                    Doctor Management
                                </NavLink>
                                <NavLink
                                    to="/admin/availability"
                                    className={({ isActive }) => `admin-sublink ${isActive ? 'active-sub' : ''}`}
                                    style={{ color: '#64748b', textDecoration: 'none', fontSize: '0.9rem', padding: '5px 0' }}
                                    onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}
                                >
                                    Availability Management
                                </NavLink>
                                <NavLink
                                    to="/admin/body-tests"
                                    className={({ isActive }) => `admin-sublink ${isActive ? 'active-sub' : ''}`}
                                    style={{ color: '#64748b', textDecoration: 'none', fontSize: '0.9rem', padding: '5px 0' }}
                                    onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}
                                >
                                    Body Tests
                                </NavLink>
                                <NavLink
                                    to="/admin/doctor-faq"
                                    className={({ isActive }) => `admin-sublink ${isActive ? 'active-sub' : ''}`}
                                    style={{ color: '#64748b', textDecoration: 'none', fontSize: '0.9rem', padding: '5px 0' }}
                                    onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}
                                >
                                    Doctor FAQs
                                </NavLink>
                                <NavLink
                                    to="/admin/doctors/reports"
                                    className={({ isActive }) => `admin-sublink ${isActive ? 'active-sub' : ''}`}
                                    style={{ color: '#64748b', textDecoration: 'none', fontSize: '0.9rem', padding: '5px 0' }}
                                    onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}
                                >
                                    Send Reports
                                </NavLink>
                            </div>
                        )}
                    </div>

                    {/* Medical & Delivery Dropdown commented for now */}
                    <div className="admin-link-dropdown-container">
                        <div
                            className={`admin-link ${location.pathname.includes('/admin/prescriptions') ||
                                location.pathname.includes('/admin/order-medicine') ||
                                location.pathname.includes('/admin/delivery') ||
                                location.pathname.includes('/admin/create-delivery-boy') ||
                                location.pathname.includes('/admin/dispatch') ||
                                location.pathname.includes('/admin/pharmacy-orders')
                                ? 'active' : ''
                                }`}
                            onClick={() => {
                                setPharmacyDropdownOpen(!isPharmacyDropdownOpen);
                                setEventsDropdownOpen(false);
                                setDoctorsDropdownOpen(false);
                                setReportsDropdownOpen(false);
                            }}
                            style={{ cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                        >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <FileText size={20} title={isSidebarCollapsed ? "Pharmacy" : ""} />
                                <span className="admin-link-text">Pharmacy & Delivery</span>
                                {restockedCount > 0 && (
                                    <span
                                        title={`${restockedCount} restocked advance order(s)`}
                                        style={{
                                            background: '#ef4444',
                                            color: '#fff',
                                            borderRadius: '999px',
                                            fontSize: '10px',
                                            fontWeight: '800',
                                            minWidth: '18px',
                                            height: '18px',
                                            padding: '0 5px',
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            justifyContent: 'center'
                                        }}
                                    >
                                        {restockedCount}
                                    </span>
                                )}
                            </div>
                            {!isSidebarCollapsed && <ChevronDown size={14} style={{ transform: isPharmacyDropdownOpen ? 'rotate(180deg)' : 'rotate(0deg)', transition: '0.2s' }} />}
                        </div>

                        {isPharmacyDropdownOpen && (
                            <div className="admin-dropdown-links" style={{ paddingLeft: 35, display: 'flex', flexDirection: 'column', gap: 5, marginTop: 5 }}>
                                <NavLink
                                    to="/admin/prescriptions"
                                    className={({ isActive }) => `admin-sublink ${isActive ? 'active-sub' : ''}`}
                                    onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}
                                >
                                    Prescription Queue
                                </NavLink>
                                <NavLink
                                    to="/admin/order-medicine"
                                    className={({ isActive }) => `admin-sublink ${isActive ? 'active-sub' : ''}`}
                                    onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}
                                >
                                    Order Medicine
                                </NavLink>
                                <NavLink
                                    to="/admin/pharmacy-orders"
                                    className={({ isActive }) => `admin-sublink ${isActive ? 'active-sub' : ''}`}
                                    onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}
                                >
                                    Order Management
                                </NavLink>
                                <NavLink
                                    to="/admin/advance-orders/restocked"
                                    className={({ isActive }) => `admin-sublink ${isActive ? 'active-sub' : ''}`}
                                    onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}
                                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}
                                >
                                    <span>Restocked Advance Orders</span>
                                    {restockedCount > 0 && (
                                        <span
                                            style={{
                                                background: '#ef4444',
                                                color: '#fff',
                                                borderRadius: '999px',
                                                fontSize: '10px',
                                                fontWeight: '800',
                                                minWidth: '18px',
                                                height: '18px',
                                                padding: '0 5px',
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                justifyContent: 'center'
                                            }}
                                        >
                                            {restockedCount}
                                        </span>
                                    )}
                                </NavLink>
                                <NavLink
                                    to="/admin/dispatch"
                                    className={({ isActive }) => `admin-sublink ${isActive ? 'active-sub' : ''}`}
                                    onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}
                                >
                                    Order Dispatch
                                </NavLink>
                                <NavLink
                                    to="/admin/delivery"
                                    className={({ isActive }) => `admin-sublink ${isActive ? 'active-sub' : ''}`}
                                    onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}
                                >
                                    Route Management
                                </NavLink>
                                <NavLink
                                    to="/admin/pharmacy-settings"
                                    className={({ isActive }) => `admin-sublink ${isActive ? 'active-sub' : ''}`}
                                    onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}
                                >
                                    Pharmacy Settings
                                </NavLink>
                                <NavLink
                                    to="/admin/create-delivery-boy"
                                    className={({ isActive }) => `admin-sublink ${isActive ? 'active-sub' : ''}`}
                                    onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}
                                >
                                    Create staff
                                </NavLink>
                            </div>
                        )}
                    </div>

                    {/* Reports Dropdown */}
                    <div className="admin-link-dropdown-container">
                        <div
                            className={`admin-link ${location.pathname.includes('/admin/reports') ? 'active' : ''}`}
                            onClick={() => {
                                setReportsDropdownOpen(!isReportsDropdownOpen);
                                setEventsDropdownOpen(false);
                                setDoctorsDropdownOpen(false);
                                setPharmacyDropdownOpen(false);
                            }}
                            style={{ cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                        >
                            <div style={{ display: 'flex', alignItems: 'center' }}>
                                <FileText size={20} title={isSidebarCollapsed ? "Reports" : ""} />
                                <span className="admin-link-text">Reports</span>
                            </div>
                            {!isSidebarCollapsed && <ChevronDown size={14} style={{ transform: isReportsDropdownOpen ? 'rotate(180deg)' : 'rotate(0deg)', transition: '0.2s' }} />}
                        </div>

                        {isReportsDropdownOpen && (
                            <div className="admin-dropdown-links" style={{ paddingLeft: 35, display: 'flex', flexDirection: 'column', gap: 5, marginTop: 5 }}>
                                <NavLink
                                    to="/admin/reports/commission"
                                    className={({ isActive }) => `admin-sublink ${isActive ? 'active-sub' : ''}`}
                                    onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}
                                >
                                    Donation Reports
                                </NavLink>
                            </div>
                        )}
                    </div>
                    <NavLink to="/admin-user-explorer/transactions" className={({ isActive }) => `admin-link ${isActive ? 'active' : ''}`} onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}>
                        <TrendingUp size={20} title={isSidebarCollapsed ? "User Explorer" : ""} />
                        <span className="admin-link-text">User Explorer</span>
                    </NavLink>
                    <NavLink to="/admin/transaction-management" className={({ isActive }) => `admin-link ${isActive ? 'active' : ''}`} onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}>
                        <Wallet size={20} title={isSidebarCollapsed ? "Transactions" : ""} />
                        <span className="admin-link-text">Donations</span>
                    </NavLink>
                    <NavLink to="/admin/subscriptions" className={({ isActive }) => `admin-link ${isActive ? 'active' : ''}`} onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}>
                        <CreditCard size={20} title={isSidebarCollapsed ? "Subscriptions" : ""} />
                        <span className="admin-link-text">Monthly Subscriptions</span>
                    </NavLink>
                    <NavLink to="/admin/payouts" className={({ isActive }) => `admin-link ${isActive ? 'active' : ''}`} onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}>
                        <Wallet size={20} title={isSidebarCollapsed ? "Payouts" : ""} />
                        <span className="admin-link-text">Payouts</span>
                    </NavLink>
                    <NavLink
                        to="/admin/whatsapp"
                        className={({ isActive }) => `admin-link ${isActive ? 'active' : ''}`}
                        onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}
                        style={{ position: 'relative' }}
                    >
                        <MessageSquare size={20} title={isSidebarCollapsed ? "WhatsApp Scanner" : ""} />
                        <span className="admin-link-text">WhatsApp Scanner</span>
                        {isWhatsappDisconnected && (
                            <span
                                title="WhatsApp Disconnected"
                                style={{
                                    width: '9px',
                                    height: '9px',
                                    borderRadius: '50%',
                                    backgroundColor: '#ef4444',
                                    boxShadow: '0 0 0 2px rgba(239, 68, 68, 0.25)',
                                    marginLeft: isSidebarCollapsed ? 0 : 'auto',
                                    position: isSidebarCollapsed ? 'absolute' : 'static',
                                    top: isSidebarCollapsed ? '8px' : undefined,
                                    right: isSidebarCollapsed ? '10px' : undefined,
                                    flexShrink: 0
                                }}
                            />
                        )}
                    </NavLink>
                    <NavLink to="/admin/settings" className={({ isActive }) => `admin-link ${isActive ? 'active' : ''}`} onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}>
                        <Settings size={20} title={isSidebarCollapsed ? "Site Settings" : ""} />
                        <span className="admin-link-text">Site Settings</span>
                    </NavLink>
                    {/* <NavLink to="/admin/roles" className={({ isActive }) => `admin-link ${isActive ? 'active' : ''}`} onClick={() => window.innerWidth < 992 && setIsSidebarCollapsed(false)}>
                        <Users size={20} title={isSidebarCollapsed ? "Staff & Roles" : ""} />
                        <span className="admin-link-text">Staff & Roles</span>
                    </NavLink> */}
                </nav>
            </div>

            {/* Mobile Overlay */}
            {isSidebarCollapsed && (
                <div
                    className="sidebar-overlay mobile-only"
                    onClick={() => setIsSidebarCollapsed(false)}
                ></div>
            )}

            <div className="admin-main-wrapper">
                <header className="admin-topbar">
                    <div className="topbar-left">
                        <span className="header-brand">Dharmarth</span>
                    </div>
 
                    <div className="topbar-right">
                        <div className="admin-global-search" ref={globalSearchRef}>
                            <Search size={15} className="admin-global-search-icon" />
                            <input
                                ref={globalSearchInputRef}
                                type="text"
                                className="admin-global-search-input"
                                placeholder="Search admin pages... (Ctrl+K)"
                                value={globalSearch}
                                onFocus={() => setIsSearchOpen(true)}
                                onChange={(e) => {
                                    setGlobalSearch(e.target.value);
                                    setIsSearchOpen(true);
                                }}
                                onKeyDown={(e) => {
                                    if (!isSearchOpen || searchResults.length === 0) {
                                        if (e.key === 'Escape') {
                                            setIsSearchOpen(false);
                                            globalSearchInputRef.current?.blur();
                                        }
                                        return;
                                    }
                                    if (e.key === 'ArrowDown') {
                                        e.preventDefault();
                                        setActiveSearchIdx(prev => Math.min(prev + 1, searchResults.length - 1));
                                    } else if (e.key === 'ArrowUp') {
                                        e.preventDefault();
                                        setActiveSearchIdx(prev => Math.max(prev - 1, 0));
                                    } else if (e.key === 'Enter') {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        handleSelectGlobalPage(searchResults[activeSearchIdx]);
                                    } else if (e.key === 'Escape') {
                                        e.preventDefault();
                                        setIsSearchOpen(false);
                                        globalSearchInputRef.current?.blur();
                                    }
                                }}
                            />
                            {globalSearch && (
                                <button
                                    type="button"
                                    className="admin-global-search-clear"
                                    onClick={() => {
                                        setGlobalSearch('');
                                        globalSearchInputRef.current?.focus();
                                    }}
                                    title="Clear"
                                >
                                    ×
                                </button>
                            )}
                            {isSearchOpen && globalSearch.trim() !== '' && (
                                <div className="admin-global-search-dropdown">
                                    {searchResults.length > 0 ? (
                                        searchResults.map((page, idx) => (
                                            <div
                                                key={page.path}
                                                className={`admin-global-search-item ${idx === activeSearchIdx ? 'active' : ''}`}
                                                onMouseEnter={() => setActiveSearchIdx(idx)}
                                                onClick={() => handleSelectGlobalPage(page)}
                                            >
                                                <span className="admin-global-search-title">{page.title}</span>
                                                <span className="admin-global-search-group">{page.group}</span>
                                            </div>
                                        ))
                                    ) : (
                                        <div className="admin-global-search-empty">
                                            No matching admin page found
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>

                        <div className="icon-btn" onClick={handleFullScreen} title="Toggle Fullscreen">
                            <Maximize size={20} />
                        </div>

                        {/* Looping Alert Stopper */}
                        {isRinging && (
                            <button
                                className="ring-stop-btn"
                                onClick={stopRingtone}
                                style={{
                                    background: '#ef4444',
                                    color: 'white',
                                    border: 'none',
                                    padding: '6px 12px',
                                    borderRadius: '8px',
                                    marginRight: '10px',
                                    fontSize: '12px',
                                    fontWeight: '700',
                                    cursor: 'pointer',
                                    animation: 'pulse 1s infinite'
                                }}
                            >
                                🔔 STOP ALERT
                            </button>
                        )}

                        {/* Notification Bell */}
                        <div className="icon-btn" ref={notificationRef} onClick={() => { setIsNotificationsOpen(!isNotificationsOpen); stopRingtone(); }}>
                            <Bell size={20} />
                            {unreadCount > 0 && <span className="badge-dot" title={`${unreadCount} unread`}></span>}

                            {isNotificationsOpen && (
                                <div className="notification-dropdown" onClick={(e) => e.stopPropagation()}>
                                    <div className="notification-header">
                                        <span>Notifications</span>
                                        {unreadCount > 0 && (
                                            <button className="text-btn-small" onClick={handleMarkAllRead}>
                                                Mark all read
                                            </button>
                                        )}
                                    </div>
                                    <div className="notification-list">
                                        {notifications.length === 0 ? (
                                            <div className="no-notif">No new notifications</div>
                                        ) : (
                                            notifications.map((notif, idx) => (
                                                <div
                                                    key={idx}
                                                    className={`notif-item ${!notif.isRead ? 'unread' : ''}`}
                                                    onClick={() => handleNotificationClick(notif)}
                                                >
                                                    <div className="notif-icon">
                                                        {notif.type === 'PRESCRIPTION_UPLOADED' ? '📄' :
                                                            notif.type === 'ORDER_PAID' ? '💰' :
                                                                notif.onModel === 'PayoutRequest' ? '💸' :
                                                                    notif.type === 'DONATION' ? '💰' :
                                                                        notif.type === 'SUBSCRIPTION_CANCELLED' ? '🛑' : '📢'}
                                                    </div>
                                                    <div className="notif-content">
                                                        <p className="notif-msg">{notif.message}</p>
                                                        <span className="notif-time">
                                                            {new Date(notif.createdAt).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                                                        </span>
                                                    </div>
                                                </div>
                                            ))
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>

                        <div
                            className="profile-dropdown"
                            onClick={() => setIsProfileDropdownOpen(!isProfileDropdownOpen)}
                        >
                            <div className="profile-info">
                                <span className="profile-name">{user.name || 'Admin User'}</span>
                                <span className="profile-role">{user.isSuperAdmin ? 'Super Admin' : 'Staff'}</span>
                            </div>
                            <div className="profile-avatar">
                                {user.name ? user.name.charAt(0).toUpperCase() : 'A'}
                            </div>
                            <ChevronDown size={14} style={{ opacity: 0.5 }} />

                            {isProfileDropdownOpen && (
                                <div className="dropdown-menu">
                                    <div className="dropdown-item" onClick={(e) => { e.stopPropagation(); handleLogout(); }}>
                                        <LogOut size={16} />
                                        <span>Logout</span>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                </header>

                <div className={`admin-content${location.pathname.startsWith('/admin/prescriptions') ? ' admin-content-flush' : ''}`}>
                    <Outlet />
                </div>
            </div>
        </div>
    );
};

export default AdminLayout;
