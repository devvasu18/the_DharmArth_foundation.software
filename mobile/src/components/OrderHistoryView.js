import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  Modal,
  Linking,
  Share,
  Alert
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { API_BASE_URL } from '../services/api';

export const downloadAndSharePdf = async (url, fileName = 'document.pdf', needsAuth = false) => {
  try {
    const options = {};
    if (needsAuth) {
      const storedUser = await AsyncStorage.getItem('user');
      const token = storedUser ? JSON.parse(storedUser)?.token : null;
      if (token) {
        options.headers = { Authorization: `Bearer ${token}` };
      }
    }
    const localUri = `${FileSystem.cacheDirectory}${fileName}`;
    const downloadRes = await FileSystem.downloadAsync(url, localUri, options);
    if (downloadRes.status !== 200) {
      throw new Error(`Download failed (status ${downloadRes.status})`);
    }
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(downloadRes.uri, {
        mimeType: 'application/pdf',
        UTI: 'com.adobe.pdf'
      });
    } else {
      Alert.alert('Downloaded', 'PDF downloaded, but sharing is unavailable on this device.');
    }
  } catch (err) {
    Alert.alert('Download Failed', err.message || 'Could not download PDF');
  }
};

export const resolveImageUrl = (path) => {
  if (!path) return null;
  if (path.startsWith('http')) return path;
  return `${API_BASE_URL}${path.startsWith('/') ? '' : '/'}${path}`;
};

export const calcRxTotals = (rx, pharmacyConfig, delhiveryChargeOverride = null) => {
  const items = rx?.verifiedItems || [];
  const inStockSub = items
    .filter(i => i.fulfillmentStatus !== 'Shortlisted' && (i.isAvailable !== false || Number(i.price) > 0))
    .reduce((s, i) => s + (Number(i.price) || 0), 0);
  const shortlistedTotal = items
    .filter(i => i.fulfillmentStatus === 'Shortlisted' && Number(i.price) > 0)
    .reduce((s, i) => s + (Number(i.price) || 0), 0);
  const isRghsTid = Boolean(rx?.rghsTid?.isRghsTid);
  const rawSub = inStockSub + shortlistedTotal;
  const hasShortlisted = shortlistedTotal > 0 || items.some(i => i.fulfillmentStatus === 'Shortlisted');
  const shortlistedAdv = isRghsTid ? 0 : Number((shortlistedTotal * 0.5).toFixed(2));
  const sub = isRghsTid ? 0 : (inStockSub + shortlistedAdv);

  let pFee = 0;
  if (isRghsTid) {
    const feeVal = Number(pharmacyConfig?.rghsPlatformFeeValue) || 0;
    if (pharmacyConfig?.rghsPlatformFeeType === 'percent') {
      pFee = rawSub > 0 ? Number((rawSub * (feeVal / 100)).toFixed(2)) : 0;
    } else {
      pFee = Number(feeVal.toFixed(2));
    }
  }
  let dFee = 0;
  if (isRghsTid || sub > 0) {
    if (rx?.deliveryMode === 'Home Delivery') {
      dFee = delhiveryChargeOverride !== null && delhiveryChargeOverride !== undefined ? Number(delhiveryChargeOverride) : 0;
    } else if (pharmacyConfig) {
      const pvList = Array.isArray(pharmacyConfig.pincodeVillages) ? pharmacyConfig.pincodeVillages : [];
      const addr = rx?.pendingShippingAddress || {};
      const targetPin = String(addr?.zip || '').trim();
      const targetVillage = String(addr?.villageName || addr?.city || '').trim().toLowerCase();
      const rowHasVillage = (row, vilLower) =>
        Boolean(vilLower) && String(row?.villages || '').split(',').map(v => v.trim().toLowerCase()).filter(Boolean).includes(vilLower);
      const hasValidCharge = (row) =>
        row && row.deliveryCharge !== undefined && row.deliveryCharge !== null && row.deliveryCharge !== '' && !Number.isNaN(Number(row.deliveryCharge));
      let matched = targetPin && targetVillage
        ? pvList.find(r => String(r?.pincode || '').trim() === targetPin && rowHasVillage(r, targetVillage) && hasValidCharge(r))
        : null;
      if (!matched && targetVillage) matched = pvList.find(r => rowHasVillage(r, targetVillage) && hasValidCharge(r));
      if (!matched && targetPin) {
        const pinRows = pvList.filter(r => String(r?.pincode || '').trim() === targetPin && hasValidCharge(r));
        if (pinRows.length === 1) matched = pinRows[0];
      }
      if (matched) {
        dFee = Number(matched.deliveryCharge);
      } else if (pharmacyConfig.deliveryChargeType === 'flat') {
        dFee = Number(pharmacyConfig.flatDeliveryCharge) || 0;
      } else if ((isRghsTid ? rawSub : sub) < (pharmacyConfig.percentDeliveryThreshold || 0)) {
        dFee = (isRghsTid ? rawSub : sub) * ((pharmacyConfig.percentDeliveryBelowThreshold || 0) / 100);
      } else {
        dFee = (isRghsTid ? rawSub : sub) * ((pharmacyConfig.percentDeliveryAboveThreshold || 0) / 100);
      }
    }
  }

  if (!isRghsTid) {
    const totalBase = rawSub + dFee;
    pFee = totalBase > 0 ? Number((totalBase * ((pharmacyConfig?.platformFeePercent || 0) / 100)).toFixed(2)) : 0;
  }

  const firstPaymentDelivery = (!isRghsTid && hasShortlisted) ? 0 : dFee;
  const payableNow = Number((sub + pFee + firstPaymentDelivery).toFixed(2));
  const remainingOnArrival = isRghsTid ? 0 : Number(Math.max(0, (shortlistedTotal - shortlistedAdv) + (hasShortlisted ? dFee : 0)).toFixed(2));
  return { inStockSub, shortlistedTotal, shortlistedAdv, hasShortlisted, isRghsTid, sub, pFee, dFee, payableNow, remainingOnArrival };
};

export const isPartnerCodEligible = (addr, pharmacyConfig, deliveryMode) => {
  if (deliveryMode === 'Home Delivery') return false;
  if (pharmacyConfig?.allowPartnerCod !== true) return false;
  const locs = String(pharmacyConfig?.partnerCodLocations || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  if (!locs.length) return false;
  const pin = String(addr?.zip || '').trim().toLowerCase();
  const vil = String(addr?.villageName || '').trim().toLowerCase();
  const city = String(addr?.city || '').trim().toLowerCase();
  return Boolean((pin && locs.includes(pin)) || (vil && locs.includes(vil)) || (city && locs.includes(city)));
};

const getRxBadgeStyle = (status) => {
  switch (status) {
    case 'Verified':
    case 'Ordered':
      return { bg: '#dcfce7', color: '#15803d' };
    case 'Doctor Approval Pending':
      return { bg: '#f5f3ff', color: '#7c3aed' };
    case 'Rejected':
      return { bg: '#fee2e2', color: '#b91c1c' };
    default:
      return { bg: '#fef3c7', color: '#b45309' };
  }
};

const getOrderBadgeStyle = (status) => {
  switch (status) {
    case 'Payment Pending':
      return { bg: '#fffbeb', color: '#d97706' };
    case 'Processing':
      return { bg: '#eff6ff', color: '#2563eb' };
    case 'Ready for Packing':
      return { bg: '#fef3c7', color: '#d97706' };
    case 'Ready for Dispatch':
      return { bg: '#ecfdf5', color: '#059669' };
    case 'Out for Delivery':
      return { bg: '#fdf2f8', color: '#db2777' };
    case 'Delivered':
      return { bg: '#f0fdf4', color: '#16a34a' };
    case 'Cancelled':
      return { bg: '#fee2e2', color: '#b91c1c' };
    default:
      return { bg: '#e0f2fe', color: '#0369a1' };
  }
};

export default function OrderHistoryView({
  prescriptions = [],
  orders = [],
  pharmacyConfig = null,
  loading = false,
  isHindi = false,
  onCheckoutRx,
  onPayPendingBalance,
  onSelectBalanceCod,
  payingOrderId = null,
  onOrderMedicinePress,
  onReorder
}) {
  const router = useRouter();
  const [historyTab, setHistoryTab] = useState('prescriptions');
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [showTrackerModal, setShowTrackerModal] = useState(false);
  const [imageModalUrls, setImageModalUrls] = useState([]);
  const [downloadingRxId, setDownloadingRxId] = useState(null);

  const handleDownloadRx = async (id, url, needsAuth = false) => {
    setDownloadingRxId(id);
    try {
      await downloadAndSharePdf(url, `Doctor_Rx_${String(id).slice(-6).toUpperCase()}.pdf`, needsAuth);
    } finally {
      setDownloadingRxId(null);
    }
  };

  const handleShareLink = async (prescriptionId) => {
    try {
      const url = `https://thedharmarth.com/checkout/${prescriptionId}`;
      await Share.share({
        message: isHindi
          ? `दवा ऑर्डर चेकआउट लिंक: ${url}`
          : `Medicine order checkout link: ${url}`,
        url
      });
    } catch (e) {
      console.error('Share error:', e.message);
    }
  };

  const openImageModal = (item) => {
    const imgs = Array.isArray(item?.images) && item.images.length > 0
      ? item.images
      : item?.image
        ? [item.image]
        : [];
    const resolved = imgs.map(resolveImageUrl).filter(Boolean);
    if (resolved.length > 0) {
      setImageModalUrls(resolved);
    }
  };

  const getTrackingSteps = (order) => {
    const status = order?.status;
    return [
      {
        id: 'placed',
        label: isHindi ? 'ऑर्डर दर्ज' : 'Order Placed',
        icon: 'clipboard-outline',
        active: true,
        done: true
      },
      {
        id: 'processing',
        label: isHindi ? 'प्रोसेसिंग' : 'Processing',
        icon: 'cube-outline',
        active: status === 'Processing',
        done: ['Processing', 'Ready for Packing', 'Ready for Dispatch', 'In Transit', 'Out for Delivery', 'Delivered'].includes(status)
      },
      {
        id: 'packing',
        label: isHindi ? 'पैकिंग के लिए तैयार' : 'Ready for Packing',
        icon: 'archive-outline',
        active: status === 'Ready for Packing',
        done: ['Ready for Packing', 'Ready for Dispatch', 'In Transit', 'Out for Delivery', 'Delivered'].includes(status)
      },
      {
        id: 'dispatch',
        label: isHindi ? 'डिस्पैच के लिए तैयार' : 'Ready for Dispatch',
        icon: 'car-outline',
        active: status === 'Ready for Dispatch',
        done: ['Ready for Dispatch', 'In Transit', 'Out for Delivery', 'Delivered'].includes(status)
      },
      {
        id: 'out',
        label: isHindi ? 'डिलीवरी के लिए निकला' : 'Out for Delivery',
        icon: 'bicycle-outline',
        active: status === 'In Transit' || status === 'Out for Delivery',
        done: ['In Transit', 'Out for Delivery', 'Delivered'].includes(status)
      },
      {
        id: 'delivered',
        label: isHindi ? 'डिलीवर हो गया' : 'Delivered',
        icon: 'checkmark-circle-outline',
        active: status === 'Delivered',
        done: status === 'Delivered'
      }
    ];
  };

  return (
    <View>
      {/* Sub-tabs */}
      <View style={styles.subTabRow}>
        <TouchableOpacity
          style={[styles.subTabBtn, historyTab === 'prescriptions' && styles.subTabBtnActive]}
          onPress={() => setHistoryTab('prescriptions')}
        >
          <Text style={[styles.subTabText, historyTab === 'prescriptions' && styles.subTabTextActive]}>
            {isHindi ? `अपूर्ण ऑर्डर (${prescriptions.length})` : `Uncompleted Orders (${prescriptions.length})`}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.subTabBtn, historyTab === 'orders' && styles.subTabBtnActive]}
          onPress={() => setHistoryTab('orders')}
        >
          <Text style={[styles.subTabText, historyTab === 'orders' && styles.subTabTextActive]}>
            {isHindi ? `पूर्ण ऑर्डर (${orders.length})` : `Completed Orders (${orders.length})`}
          </Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color="#00bfa5" />
          <Text style={styles.emptySub}>{isHindi ? 'लोड हो रहा है...' : 'Loading history...'}</Text>
        </View>
      ) : historyTab === 'prescriptions' ? (
        prescriptions.length === 0 ? (
          <View style={styles.centerBox}>
            <Ionicons name="document-text-outline" size={64} color="#cbd5e1" />
            <Text style={styles.emptyTitle}>{isHindi ? 'कोई पर्ची नहीं मिली' : 'No prescriptions yet'}</Text>
            <Text style={styles.emptySub}>
              {isHindi ? 'दवा ऑर्डर करने के लिए पर्ची अपलोड करें।' : 'Upload a prescription to get started.'}
            </Text>
            {onOrderMedicinePress && (
              <TouchableOpacity
                style={[styles.primaryBtn, { marginTop: 16, paddingHorizontal: 24 }]}
                onPress={onOrderMedicinePress}
              >
                <Text style={styles.primaryBtnText}>{isHindi ? 'दवा ऑर्डर करें' : 'Order Medicine'}</Text>
              </TouchableOpacity>
            )}
          </View>
        ) : (
          <View style={{ gap: 12 }}>
            {prescriptions.map((p) => {
              const badge = getRxBadgeStyle(p.status);
              const thumbUrl = resolveImageUrl(p.image || (Array.isArray(p.images) ? p.images[0] : null));
              const totals = calcRxTotals(p, pharmacyConfig);
              return (
                <View key={p._id} style={styles.card}>
                  <View style={styles.cardTopRow}>
                    <TouchableOpacity
                      style={styles.thumbBox}
                      onPress={() => openImageModal(p)}
                      disabled={!thumbUrl}
                    >
                      {thumbUrl ? (
                        <Image source={{ uri: thumbUrl }} style={styles.thumbImg} />
                      ) : (
                        <Ionicons name="document-outline" size={28} color="#94a3b8" />
                      )}
                    </TouchableOpacity>

                    <View style={{ flex: 1 }}>
                      <View style={styles.cardRow}>
                        <Text style={styles.cardTitle}>ID: #{p._id.slice(-8).toUpperCase()}</Text>
                        <View style={[styles.badge, { backgroundColor: badge.bg }]}>
                          <Text style={[styles.badgeText, { color: badge.color }]}>{p.status}</Text>
                        </View>
                      </View>
                      <Text style={styles.cardSub}>
                        {new Date(p.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                      </Text>
                      {['Created by Medical/Admin', 'Phone Call Intake'].includes(p.orderSource) && (
                        <View style={styles.adminBadge}>
                          <Text style={styles.adminBadgeText}>
                            {isHindi ? 'मेडिकल/एडमिन द्वारा निर्मित' : 'Created by Medical/Admin'}
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>

                  {p.status === 'Verified' ? (
                    <View style={{ gap: 8 }}>
                      <View style={styles.actionRow}>
                        <TouchableOpacity
                          style={[styles.primaryBtn, { flex: 1, flexDirection: 'row', gap: 6 }]}
                          onPress={() => onCheckoutRx && onCheckoutRx(p)}
                        >
                          <Ionicons name="flash" size={16} color="#fff" />
                          <Text style={styles.primaryBtnText}>
                            {isHindi ? `चेकआउट (₹${totals.payableNow.toFixed(2)})` : `Checkout (₹${totals.payableNow.toFixed(2)})`}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.iconActionBtn}
                          onPress={() => handleShareLink(p._id)}
                        >
                          <Ionicons name="share-social-outline" size={18} color="#334155" />
                        </TouchableOpacity>
                      </View>
                      {p.doctorConsultation?.status === 'Approved' && (
                        <TouchableOpacity
                          style={[styles.primaryBtn, { backgroundColor: '#4f46e5', flexDirection: 'row', gap: 6 }]}
                          onPress={() => handleDownloadRx(p._id, `${API_BASE_URL}/api/doctor/consultations/${p._id}/pdf`, true)}
                          disabled={downloadingRxId === p._id}
                        >
                          {downloadingRxId === p._id ? (
                            <ActivityIndicator size="small" color="#fff" />
                          ) : (
                            <>
                              <Ionicons name="download-outline" size={16} color="#fff" />
                              <Text style={styles.primaryBtnText}>
                                {isHindi ? 'डॉक्टर प्रिस्क्रिप्शन PDF डाउनलोड करें' : 'Download Doctor Rx PDF'}
                              </Text>
                            </>
                          )}
                        </TouchableOpacity>
                      )}
                    </View>
                  ) : (
                    <View style={styles.statusMsgBox}>
                      <Text style={styles.statusMsgText}>
                        {p.status === 'Pending'
                          ? (isHindi ? 'फार्मासिस्ट द्वारा जांच लंबित है।' : 'Pending pharmacist verification.')
                          : p.status === 'Doctor Approval Pending'
                            ? (isHindi ? 'डॉक्टर की स्वीकृति लंबित है।' : 'Awaiting Doctor consultation & approval before checkout.')
                            : p.status === 'Rejected'
                              ? (isHindi ? `अस्वीकृत: ${p.adminNote || 'अमान्य छवि'}` : `Rejected: ${p.adminNote || 'Invalid image'}`)
                              : p.status === 'Ordered'
                                ? (isHindi ? 'इस पर्ची का ऑर्डर पहले ही दिया जा चुका है।' : 'Order has already been placed for this prescription.')
                                : (isHindi ? 'समीक्षाधीन है।' : 'Under review.')}
                      </Text>
                      {p.doctorConsultation?.status === 'Approved' && (
                        <TouchableOpacity
                          style={[styles.primaryBtn, { backgroundColor: '#4f46e5', marginTop: 8, flexDirection: 'row', gap: 6 }]}
                          onPress={() => handleDownloadRx(p._id, `${API_BASE_URL}/api/doctor/consultations/${p._id}/pdf`, true)}
                          disabled={downloadingRxId === p._id}
                        >
                          {downloadingRxId === p._id ? (
                            <ActivityIndicator size="small" color="#fff" />
                          ) : (
                            <>
                              <Ionicons name="download-outline" size={16} color="#fff" />
                              <Text style={styles.primaryBtnText}>
                                {isHindi ? 'डॉक्टर प्रिस्क्रिप्शन PDF डाउनलोड करें' : 'Download Doctor Rx PDF'}
                              </Text>
                            </>
                          )}
                        </TouchableOpacity>
                      )}
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        )
      ) : orders.length === 0 ? (
        <View style={styles.centerBox}>
          <Ionicons name="cube-outline" size={64} color="#cbd5e1" />
          <Text style={styles.emptyTitle}>{isHindi ? 'अभी कोई ऑर्डर नहीं है' : 'No orders yet'}</Text>
          <Text style={styles.emptySub}>
            {isHindi ? 'ट्रैक करने के लिए अपना पहला ऑर्डर दें।' : 'Place your first order to track it here.'}
          </Text>
        </View>
      ) : (
        <View style={{ gap: 12 }}>
          {orders.map((ord) => {
            const badge = getOrderBadgeStyle(ord.status);
            const thumbUrl = resolveImageUrl(ord.prescription?.image);
            const bal = Number(ord.advancePaymentDetails?.balanceDue) || 0;
            const isAdv = Boolean(ord.advancePaymentDetails?.isAdvanceOrder);
            const canPayPending = isAdv && bal > 0 && Boolean(ord.advancePaymentDetails?.restockedNotifiedAt);
            const codOk = isPartnerCodEligible(ord.shippingAddress, pharmacyConfig);

            return (
              <View key={ord._id} style={styles.card}>
                <View style={styles.cardTopRow}>
                  <TouchableOpacity
                    style={styles.thumbBox}
                    onPress={() => ord.prescription?.image && openImageModal(ord.prescription)}
                    disabled={!thumbUrl}
                  >
                    {thumbUrl ? (
                      <Image source={{ uri: thumbUrl }} style={styles.thumbImg} />
                    ) : (
                      <Ionicons name="cube-outline" size={28} color="#0284c7" />
                    )}
                  </TouchableOpacity>

                  <View style={{ flex: 1 }}>
                    <View style={styles.cardRow}>
                      <Text style={styles.cardTitle}>Order #{ord._id.slice(-8).toUpperCase()}</Text>
                      <View style={[styles.badge, { backgroundColor: badge.bg }]}>
                        <Text style={[styles.badgeText, { color: badge.color }]}>{ord.status}</Text>
                      </View>
                    </View>
                    <Text style={styles.cardSub}>
                      {new Date(ord.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} • ₹{Number(ord.totalAmount || 0).toFixed(2)}
                    </Text>
                    {['Created by Medical/Admin', 'Phone Call Intake'].includes(ord.orderSource) && (
                      <View style={styles.adminBadge}>
                        <Text style={styles.adminBadgeText}>
                          {isHindi ? 'मेडिकल/एडमिन द्वारा निर्मित' : 'Created by Medical/Admin'}
                        </Text>
                      </View>
                    )}
                  </View>
                </View>

                {canPayPending && (
                  <View style={styles.pendingBox}>
                    <Text style={styles.pendingTitle}>
                      {isHindi ? `शेष राशि देय: ₹${bal.toFixed(2)}` : `Pending Balance Due: ₹${bal.toFixed(2)}`}
                    </Text>
                    <TouchableOpacity
                      style={[styles.primaryBtn, { backgroundColor: '#d97706' }]}
                      onPress={() => onPayPendingBalance && onPayPendingBalance(ord)}
                      disabled={payingOrderId === ord._id}
                    >
                      <Text style={styles.primaryBtnText}>
                        {payingOrderId === ord._id ? 'Opening...' : `Pay Pending ₹${bal.toFixed(2)} Online`}
                      </Text>
                    </TouchableOpacity>
                    {codOk && ord.paymentDetails?.method !== 'PARTNER_COD' && (
                      <TouchableOpacity
                        style={[styles.secondaryBtn, { marginTop: 8, borderColor: '#0d9488' }]}
                        onPress={() => onSelectBalanceCod && onSelectBalanceCod(ord)}
                        disabled={payingOrderId === ord._id}
                      >
                        <Text style={[styles.secondaryBtnText, { color: '#0f766e' }]}>
                          Pay ₹{bal.toFixed(2)} on Delivery (Partner COD)
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}

                {isAdv && bal > 0 && !ord.advancePaymentDetails?.restockedNotifiedAt && (
                  <View style={styles.infoBox}>
                    <Text style={styles.infoBoxText}>
                      {isHindi
                        ? `अनुमानित शेष राशि: ₹${bal.toFixed(2)} — स्टॉक आने के बाद भुगतान सक्रिय होगा।`
                        : `Estimated remaining balance: ₹${bal.toFixed(2)} — Payment will enable once stock arrives.`}
                    </Text>
                  </View>
                )}

                <View style={styles.actionRow}>
                  <TouchableOpacity
                    style={[styles.primaryBtn, { flex: 1, backgroundColor: '#00bfa5', flexDirection: 'row', gap: 5 }]}
                    onPress={() => {
                      Alert.alert(
                        isHindi ? 'दोबारा ऑर्डर करें?' : 'Reorder Medicines?',
                        isHindi
                          ? 'क्या आप इस ऑर्डर की दवाइयाँ दोबारा ऑर्डर करना चाहते हैं?'
                          : 'Do you want to reorder medicines using this order?',
                        [
                          { text: isHindi ? 'रद्द करें' : 'Cancel', style: 'cancel' },
                          {
                            text: isHindi ? 'हाँ, आगे बढ़ें' : 'Yes, Reorder',
                            onPress: () => {
                              if (onReorder) {
                                onReorder(ord);
                              } else {
                                router.push({ pathname: '/order-medicine', params: { reorderOrderId: ord._id } });
                              }
                            }
                          }
                        ]
                      );
                    }}
                  >
                    <Ionicons name="refresh" size={16} color="#fff" />
                    <Text style={styles.primaryBtnText}>{isHindi ? 'दोबारा ऑर्डर' : 'Reorder'}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.secondaryBtn, { flex: 1, borderColor: '#0284c7' }]}
                    onPress={() => router.push(`/track/${ord._id}`)}
                  >
                    <Text style={[styles.secondaryBtnText, { color: '#0284c7' }]}>
                      {isHindi ? 'ट्रैक करें' : 'Track'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.iconActionBtn}
                    onPress={() => Linking.openURL(`${API_BASE_URL}/api/orders/public/${ord._id}/invoice`)}
                  >
                    <Ionicons name="document-text-outline" size={18} color="#334155" />
                  </TouchableOpacity>
                </View>

                {(ord.doctorConsultation?.status === 'Approved' || ord.prescription?.doctorConsultation?.status === 'Approved') && (
                  <TouchableOpacity
                    style={[styles.primaryBtn, { backgroundColor: '#4f46e5', marginTop: 8, flexDirection: 'row', gap: 6 }]}
                    onPress={() => handleDownloadRx(ord._id, `${API_BASE_URL}/api/orders/public/${ord._id}/doctor-prescription`, false)}
                    disabled={downloadingRxId === ord._id}
                  >
                    {downloadingRxId === ord._id ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <>
                        <Ionicons name="download-outline" size={16} color="#fff" />
                        <Text style={styles.primaryBtnText}>
                          {isHindi ? 'डॉक्टर प्रिस्क्रिप्शन PDF डाउनलोड करें' : 'Download Doctor Rx PDF'}
                        </Text>
                      </>
                    )}
                  </TouchableOpacity>
                )}
              </View>
            );
          })}
        </View>
      )}

      {/* Order Tracker Modal */}
      <Modal visible={showTrackerModal && Boolean(selectedOrder)} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { maxHeight: '85%' }]}>
            {selectedOrder && (
              <ScrollView>
                <View style={styles.cardRow}>
                  <View>
                    <Text style={styles.trackerTag}>{isHindi ? 'ऑर्डर ट्रैकर' : 'ORDER TRACKER'}</Text>
                    <Text style={styles.modalTitle}>Order #{selectedOrder._id.slice(-8).toUpperCase()}</Text>
                  </View>
                  <TouchableOpacity onPress={() => setShowTrackerModal(false)}>
                    <Ionicons name="close" size={24} color="#64748b" />
                  </TouchableOpacity>
                </View>

                <View style={{ marginTop: 14 }}>
                  {getTrackingSteps(selectedOrder).map((step, i, arr) => (
                    <View key={step.id} style={styles.timelineRow}>
                      <View style={styles.timelineLeft}>
                        <View
                          style={[
                            styles.timelineDot,
                            { backgroundColor: step.done ? '#10b981' : step.active ? '#3b82f6' : '#f1f5f9' }
                          ]}
                        >
                          <Ionicons
                            name={step.icon}
                            size={18}
                            color={step.done || step.active ? '#fff' : '#94a3b8'}
                          />
                        </View>
                        {i !== arr.length - 1 && (
                          <View style={[styles.timelineLine, { backgroundColor: step.done ? '#10b981' : '#e2e8f0' }]} />
                        )}
                      </View>
                      <View style={{ flex: 1, paddingTop: 6, paddingBottom: 18 }}>
                        <Text style={[styles.timelineLabel, { color: step.done || step.active ? '#1e293b' : '#94a3b8' }]}>
                          {step.label}
                        </Text>
                        {step.done && (
                          <Text style={styles.timelineDone}>{isHindi ? 'पूर्ण' : 'Completed'}</Text>
                        )}
                      </View>
                    </View>
                  ))}
                </View>

                {selectedOrder.deliveryMode === 'Home Delivery' && (
                  <View style={[styles.addressBox, { backgroundColor: '#f0f9ff', borderColor: '#bae6fd', borderWidth: 1, marginBottom: 12 }]}>
                    <Text style={{ fontWeight: '800', color: '#0369a1', fontSize: 13, marginBottom: 6 }}>
                      {isHindi ? 'Delhivery डोर-टू-डोर ट्रैकिंग' : 'Delhivery Door-to-Door Tracking'}
                    </Text>
                    <Text style={{ color: '#0c4a6e', fontSize: 13, fontWeight: '700' }}>
                      AWB: {selectedOrder.delhiveryDetails?.waybill || (isHindi ? 'प्रतीक्षारत' : 'Pending Manifest')}
                    </Text>
                    <Text style={{ color: '#0369a1', fontSize: 12, marginTop: 4 }}>
                      {isHindi ? 'स्थिति:' : 'Status:'} {selectedOrder.delhiveryDetails?.courierStatus || selectedOrder.status}
                      {selectedOrder.delhiveryDetails?.courierStatusLocation ? ` (${selectedOrder.delhiveryDetails.courierStatusLocation})` : ''}
                    </Text>
                    {selectedOrder.delhiveryDetails?.waybill && (
                      <TouchableOpacity
                        style={{ marginTop: 8, backgroundColor: '#0f172a', paddingVertical: 8, borderRadius: 8, alignItems: 'center' }}
                        onPress={() => Linking.openURL(`https://www.delhivery.com/track/package/${selectedOrder.delhiveryDetails.waybill}`)}
                      >
                        <Text style={{ color: '#fff', fontWeight: '700', fontSize: 12 }}>
                          {isHindi ? 'Delhivery पर ट्रैक करें' : 'Track on Delhivery'}
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}

                {selectedOrder.shippingAddress && (
                  <View style={styles.addressBox}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                      <Ionicons name="location-outline" size={16} color="#475569" />
                      <Text style={{ fontWeight: '700', color: '#475569', fontSize: 13 }}>
                        {isHindi ? 'डिलीवरी पता' : 'Delivery Address'}
                      </Text>
                    </View>
                    <Text style={{ color: '#64748b', fontSize: 13, lineHeight: 19 }}>
                      {selectedOrder.shippingAddress.street},{'\n'}
                      {selectedOrder.shippingAddress.city}, {selectedOrder.shippingAddress.state} - {selectedOrder.shippingAddress.zip}
                    </Text>
                  </View>
                )}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* Image Viewer Modal */}
      <Modal visible={imageModalUrls.length > 0} transparent animationType="fade">
        <View style={styles.imageModalOverlay}>
          <TouchableOpacity style={styles.closeImgBtn} onPress={() => setImageModalUrls([])}>
            <Ionicons name="close-circle" size={34} color="#fff" />
          </TouchableOpacity>
          <ScrollView contentContainerStyle={styles.imageModalScroll}>
            {imageModalUrls.map((uri, idx) => (
              <Image
                key={idx}
                source={{ uri }}
                style={styles.fullRxImage}
                resizeMode="contain"
              />
            ))}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  subTabRow: {
    flexDirection: 'row',
    backgroundColor: '#e2e8f0',
    borderRadius: 10,
    padding: 4,
    marginBottom: 14,
    gap: 6
  },
  subTabBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center'
  },
  subTabBtnActive: {
    backgroundColor: '#ffffff'
  },
  subTabText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569'
  },
  subTabTextActive: {
    color: '#0f766e'
  },
  centerBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 50 },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: '#334155', marginTop: 12 },
  emptySub: { fontSize: 13, color: '#64748b', marginTop: 6, textAlign: 'center' },
  card: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0'
  },
  cardTopRow: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  thumbBox: {
    width: 60,
    height: 60,
    borderRadius: 12,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#e2e8f0'
  },
  thumbImg: { width: '100%', height: '100%' },
  cardRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  cardTitle: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  cardSub: { fontSize: 12, color: '#64748b', marginTop: 4 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  badgeText: { fontSize: 11, fontWeight: '700' },
  adminBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#eff6ff',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    marginTop: 5
  },
  adminBadgeText: { fontSize: 10, fontWeight: '700', color: '#1d4ed8' },
  actionRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  primaryBtn: {
    backgroundColor: '#00bfa5',
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center'
  },
  primaryBtnText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  secondaryBtn: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#cbd5e1',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff'
  },
  secondaryBtnText: { color: '#334155', fontWeight: '700', fontSize: 13 },
  iconActionBtn: {
    width: 42,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#cbd5e1',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff'
  },
  statusMsgBox: {
    marginTop: 10,
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0'
  },
  statusMsgText: { fontSize: 12, color: '#475569', fontWeight: '600' },
  pendingBox: {
    marginTop: 10,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fcd34d'
  },
  pendingTitle: { fontSize: 13, fontWeight: '800', color: '#92400e', marginBottom: 8 },
  infoBox: {
    marginTop: 10,
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe'
  },
  infoBoxText: { fontSize: 12, fontWeight: '600', color: '#1e40af' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 20 },
  modalCard: { backgroundColor: '#fff', borderRadius: 18, padding: 20 },
  modalTitle: { fontSize: 18, fontWeight: '800', color: '#0f172a', marginBottom: 6 },
  trackerTag: { fontSize: 11, fontWeight: '800', color: '#00bfa5', letterSpacing: 0.8 },
  timelineRow: { flexDirection: 'row', gap: 14 },
  timelineLeft: { alignItems: 'center' },
  timelineDot: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  timelineLine: { width: 2, flex: 1, minHeight: 22 },
  timelineLabel: { fontSize: 14, fontWeight: '700' },
  timelineDone: { fontSize: 11, fontWeight: '600', color: '#10b981', marginTop: 2 },
  addressBox: {
    marginTop: 10,
    padding: 14,
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0'
  },
  imageModalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', justifyContent: 'center' },
  closeImgBtn: { position: 'absolute', top: 44, right: 20, zIndex: 10 },
  imageModalScroll: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 20, gap: 16 },
  fullRxImage: { width: '100%', height: 460 }
});
