const crypto = require('crypto');
const request = require('supertest');
const express = require('express');
const mongoose = require('mongoose');

process.env.RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || 'test_rzp_secret';

const Prescription = require('../src/models/Prescription');
const Order = require('../src/models/Order');
const User = require('../src/models/User');
const Settings = require('../src/models/Settings');
const Payment = require('../src/models/Payment');
const Notification = require('../src/models/Notification');

// Shared mock state for auth & external services
let mockUser = {
    _id: new mongoose.Types.ObjectId(),
    name: 'Sita Sharma',
    mobile: '9876543210',
    email: 'sita@example.com',
    role: 'Admin',
    walletBalance: 500,
    savedAddresses: [],
    save: jest.fn().mockResolvedValue(true)
};
let mockAttachUser = true;

jest.mock('../src/middlewares/authMiddleware', () => ({
    requirePortalRole: () => (req, res, next) => next(),
    protect: (req, res, next) => {
        if (!mockAttachUser) {
            return res.status(401).json({ message: 'Not authorized' });
        }
        req.user = mockUser;
        next();
    },
    optionalProtect: (req, res, next) => {
        if (mockAttachUser) {
            req.user = mockUser;
        }
        next();
    },
    checkPermission: () => (req, res, next) => next()
}));

let mockUploadedFile = { path: 'https://res.cloudinary.com/demo/rx.jpg' };
jest.mock('../src/config/cloudinary', () => ({
    upload: {
        single: () => (req, res, next) => {
            if (mockUploadedFile) req.file = mockUploadedFile;
            next();
        }
    }
}));

jest.mock('../src/config/razorpay', () => ({
    orders: {
        create: jest.fn().mockResolvedValue({ id: 'order_rzp_123', amount: 15000, currency: 'INR' })
    },
    payments: {
        refund: jest.fn().mockResolvedValue({ id: 'rfnd_123' })
    }
}));

jest.mock('../src/services/margErpService', () => ({
    checkStockAndPrice: jest.fn().mockImplementation(async (items) =>
        (items || []).map(i => ({ ...i, isAvailable: i.fulfillmentStatus !== 'Shortlisted' }))
    ),
    deductMongoStockAndPushToMarg: jest.fn().mockResolvedValue(true),
    deductStockForItems: jest.fn().mockResolvedValue(true),
    pushOrderToMarg: jest.fn().mockResolvedValue({ success: true })
}));

jest.mock('../src/services/whatsappService', () => ({
    sendMessage: jest.fn().mockResolvedValue(true)
}));

jest.mock('../src/services/oneSignalService', () => ({
    sendPush: jest.fn().mockResolvedValue(true)
}));

const settingsRoutes = require('../src/routes/settingsRoutes');
const prescriptionRoutes = require('../src/routes/prescriptionRoutes');
const doctorRoutes = require('../src/routes/doctorConsultationRoutes');
const paymentRoutes = require('../src/routes/paymentRoutes');
const orderRoutes = require('../src/routes/orderRoutes');
const partnerShopRoutes = require('../src/routes/partnerShopRoutes');
const notificationService = require('../src/services/notificationService');

const mockIoEmit = jest.fn();
const mockIo = { to: jest.fn(() => ({ emit: mockIoEmit })) };

const app = express();
app.use(express.json());
app.set('io', mockIo);
app.use('/api/settings', settingsRoutes);
app.use('/api/prescriptions', prescriptionRoutes);
app.use('/api/doctor', doctorRoutes);
app.use('/api/payment', paymentRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/partner-shop', partnerShopRoutes);

describe('Order Medicine End-to-End (Roots to Leaves — Positive & Negative)', () => {
    const defaultPharmacyConfig = {
        platformFeePercent: 2,
        deliveryChargeType: 'flat',
        flatDeliveryCharge: 30,
        gstPercent: 0,
        acceptedPincodes: '331502, 331517, 331501',
        serviceableVillages: 'छापर, सांडवा, बीदासर',
        allowOnlinePayment: true,
        allowPartnerCod: true,
        partnerCodLocations: '331502, छापर'
    };

    beforeEach(() => {
        jest.clearAllMocks();
        mockAttachUser = true;
        mockUploadedFile = { path: 'https://res.cloudinary.com/demo/rx.jpg' };
        mockUser.walletBalance = 500;
        mockUser.savedAddresses = [];
        mockUser.save = jest.fn().mockResolvedValue(true);

        jest.spyOn(Settings, 'findOne').mockResolvedValue({
            key: 'pharmacy_config',
            value: { ...defaultPharmacyConfig }
        });
        jest.spyOn(Notification, 'create').mockResolvedValue({ _id: new mongoose.Types.ObjectId() });
        jest.spyOn(User, 'findById').mockResolvedValue(mockUser);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    // =========================================================================
    // 1. ROOT: PHARMACY SETTINGS & CONFIGURATION
    // =========================================================================
    describe('1. Root: Pharmacy Settings', () => {
        test('[Positive] GET /api/settings/pharmacy/public returns dynamic config & Partner COD locations', async () => {
            const res = await request(app).get('/api/settings/pharmacy/public');
            expect(res.statusCode).toBe(200);
            expect(res.body.allowPartnerCod).toBe(true);
            expect(res.body.partnerCodLocations).toBe('331502, छापर');
        });

        test('[Negative] GET /api/settings/pharmacy/public returns 500 on DB error', async () => {
            jest.spyOn(Settings, 'findOne').mockRejectedValue(new Error('DB error'));
            const res = await request(app).get('/api/settings/pharmacy/public');
            expect(res.statusCode).toBe(500);
        });
    });

    // =========================================================================
    // 2. INTAKE: CUSTOMER UPLOAD, GUEST UPLOAD & GUEST RE-ORDER
    // =========================================================================
    describe('2. Intake: Upload & Re-submit', () => {
        test('[Positive] Logged-in customer uploads prescription with serviceable pincode', async () => {
            jest.spyOn(Prescription, 'create').mockImplementation(async (data) => ({
                _id: new mongoose.Types.ObjectId(),
                ...data
            }));
            jest.spyOn(notificationService, 'notifyPrescriptionUploadedAdmin').mockResolvedValue(true);

            const res = await request(app)
                .post('/api/prescriptions')
                .send({
                    courseDays: '15',
                    needAllMedicines: 'ALL',
                    deliveryMode: 'Home Delivery',
                    shippingAddress: JSON.stringify({ street: 'Main Rd', city: 'छापर', state: 'RJ', zip: '331502', phone: '9876543210' })
                });

            expect(res.statusCode).toBe(201);
            expect(res.body.status).toBe('Pending');
            expect(res.body.deliveryMode).toBe('Home Delivery');
        });

        test('[Negative] Rejects upload for unserviceable pincode (400)', async () => {
            const res = await request(app)
                .post('/api/prescriptions')
                .send({
                    shippingAddress: JSON.stringify({ street: 'X', city: 'Jaipur', state: 'RJ', zip: '302001' })
                });

            expect(res.statusCode).toBe(400);
            expect(res.body.message).toMatch(/do not deliver/i);
        });

        test('[Negative] Rejects upload when neither file nor reusedPrescriptionId is provided (400)', async () => {
            mockUploadedFile = null;
            const res = await request(app).post('/api/prescriptions').send({});
            expect(res.statusCode).toBe(400);
            expect(res.body.message).toMatch(/upload a prescription image/i);
        });

        test('[Negative] Rejects guest upload when user identification is missing (400)', async () => {
            mockAttachUser = false;
            const res = await request(app).post('/api/prescriptions').send({});
            expect(res.statusCode).toBe(400);
            expect(res.body.message).toMatch(/User identification required/i);
        });

        test('[Positive] Guest can re-submit an existing prescription without login', async () => {
            mockAttachUser = false;
            const oldRxId = new mongoose.Types.ObjectId();
            const guestUserId = new mongoose.Types.ObjectId();
            jest.spyOn(Prescription, 'findById').mockResolvedValue({
                _id: oldRxId,
                user: guestUserId,
                guestName: 'Guest Mohan',
                guestMobile: '9988776655',
                image: 'https://res.cloudinary.com/demo/rx.jpg',
                verifiedItems: [{ medicineName: 'Dolo 650', price: 30 }]
            });
            jest.spyOn(Prescription, 'create').mockImplementation(async (d) => ({ _id: new mongoose.Types.ObjectId(), ...d }));
            jest.spyOn(notificationService, 'notifyPrescriptionUploadedAdmin').mockResolvedValue(true);

            const res = await request(app).post(`/api/prescriptions/${oldRxId}/re-submit`);
            expect(res.statusCode).toBe(201);
            expect(res.body.guestMobile).toBe('9988776655');
            expect(res.body.status).toBe('Pending');
        });

        test('[Negative] Re-submit returns 404 when original prescription does not exist', async () => {
            jest.spyOn(Prescription, 'findById').mockResolvedValue(null);
            const res = await request(app).post(`/api/prescriptions/${new mongoose.Types.ObjectId()}/re-submit`);
            expect(res.statusCode).toBe(404);
        });
    });

    // =========================================================================
    // 3. ADMIN MANUAL ORDER & USER LOOKUP
    // =========================================================================
    describe('3. Admin Manual Order & Lookup', () => {
        test('[Positive] Admin direct sale creates Verified prescription and notifies customer', async () => {
            const notifySpy = jest.spyOn(notificationService, 'notifyPrescriptionVerifiedUser').mockResolvedValue(true);
            jest.spyOn(User, 'findOne').mockResolvedValue(mockUser);
            const rxDoc = {
                _id: new mongoose.Types.ObjectId(),
                status: 'Verified',
                verificationLog: [],
                save: jest.fn().mockResolvedValue(true)
            };
            jest.spyOn(Prescription, 'create').mockResolvedValue(rxDoc);
            jest.spyOn(Prescription, 'findById').mockReturnValue({
                populate: jest.fn().mockResolvedValue({ ...rxDoc, user: mockUser })
            });

            const res = await request(app)
                .post('/api/prescriptions/admin-create')
                .send({
                    userMobile: '9876543210',
                    userName: 'Sita Sharma',
                    shippingAddress: { street: 'Ward 5', city: 'छापर', state: 'RJ', zip: '331502' },
                    verifiedItems: [{ medicineName: 'Dolo 650', quantity: 1, price: 30 }],
                    requiresDoctorConsultation: false
                });

            expect(res.statusCode).toBe(201);
            expect(notifySpy).toHaveBeenCalledTimes(1);
        });

        test('[Positive] Admin manual order with Doctor Consultation does NOT send checkout link prematurely', async () => {
            const notifySpy = jest.spyOn(notificationService, 'notifyPrescriptionVerifiedUser').mockResolvedValue(true);
            jest.spyOn(User, 'findOne').mockResolvedValue(mockUser);
            const rxDoc = {
                _id: new mongoose.Types.ObjectId(),
                status: 'Doctor Approval Pending',
                verificationLog: [],
                save: jest.fn().mockResolvedValue(true)
            };
            jest.spyOn(Prescription, 'create').mockResolvedValue(rxDoc);

            const res = await request(app)
                .post('/api/prescriptions/admin-create')
                .send({
                    userMobile: '9876543210',
                    userName: 'Sita Sharma',
                    shippingAddress: { street: 'Ward 5', city: 'छापर', state: 'RJ', zip: '331502' },
                    verifiedItems: [{ medicineName: 'Alprazolam', quantity: 1, price: 50 }],
                    requiresDoctorConsultation: true
                });

            expect(res.statusCode).toBe(201);
            expect(rxDoc.verificationLog[0].status).toBe('Doctor Approval Pending');
            expect(notifySpy).not.toHaveBeenCalled();
            expect(mockIoEmit).toHaveBeenCalledWith('doctor_consultation_requested', expect.any(Object));
        });

        test('[Negative] Admin manual order rejects missing mobile, incomplete address, or empty items (400)', async () => {
            const r1 = await request(app).post('/api/prescriptions/admin-create').send({});
            expect(r1.statusCode).toBe(400);

            const r2 = await request(app).post('/api/prescriptions/admin-create').send({ userMobile: '9876543210', shippingAddress: {} });
            expect(r2.statusCode).toBe(400);

            const r3 = await request(app).post('/api/prescriptions/admin-create').send({
                userMobile: '9876543210',
                shippingAddress: { street: 'A', city: 'B', state: 'C', zip: '331502' },
                verifiedItems: []
            });
            expect(r3.statusCode).toBe(400);
        });

        test('[Negative] Admin user lookup returns 404 when no user or addresses exist', async () => {
            jest.spyOn(User, 'findOne').mockReturnValue({ select: jest.fn().mockResolvedValue(null) });
            jest.spyOn(Prescription, 'find').mockReturnValue({
                select: jest.fn().mockReturnValue({ sort: jest.fn().mockReturnValue({ limit: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([]) }) }) })
            });
            jest.spyOn(Order, 'find').mockReturnValue({
                select: jest.fn().mockReturnValue({ sort: jest.fn().mockReturnValue({ limit: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([]) }) }) })
            });

            const res = await request(app).get('/api/prescriptions/user-lookup/9000000000');
            expect(res.statusCode).toBe(404);
        });
    });

    // =========================================================================
    // 4. PHARMACIST VERIFICATION & DOCTOR CONSULTATION
    // =========================================================================
    describe('4. Pharmacist Verification & Doctor Consultation', () => {
        test('[Positive] Pharmacist requests Doctor Permission even with empty verifiedItems', async () => {
            const rxDoc = {
                _id: new mongoose.Types.ObjectId(),
                status: 'Pending',
                verificationLog: [],
                save: jest.fn().mockResolvedValue(true)
            };
            jest.spyOn(Prescription, 'findById').mockResolvedValue(rxDoc);

            const res = await request(app)
                .patch(`/api/prescriptions/${rxDoc._id}/verify`)
                .send({ status: 'Doctor Approval Pending', verifiedItems: [], adminNote: 'Need doc consult' });

            expect(res.statusCode).toBe(200);
            expect(rxDoc.status).toBe('Doctor Approval Pending');
        });

        test('[Negative] Pharmacist Verify rejects empty verifiedItems when status is Verified (400)', async () => {
            const res = await request(app)
                .patch(`/api/prescriptions/${new mongoose.Types.ObjectId()}/verify`)
                .send({ status: 'Verified', verifiedItems: [] });
            expect(res.statusCode).toBe(400);
        });

        test('[Positive] Pharmacist Verify with Shortlisted item sets approvalRequired=true and userApproved=false', async () => {
            const rxDoc = {
                _id: new mongoose.Types.ObjectId(),
                user: mockUser._id,
                status: 'Pending',
                verificationLog: [],
                save: jest.fn().mockResolvedValue(true)
            };
            jest.spyOn(Prescription, 'findById')
                .mockResolvedValueOnce(rxDoc)
                .mockReturnValueOnce({ populate: jest.fn().mockResolvedValue({ ...rxDoc, user: mockUser }) });

            const res = await request(app)
                .patch(`/api/prescriptions/${rxDoc._id}/verify`)
                .send({
                    status: 'Verified',
                    verifiedItems: [
                        { medicineName: 'Dolo', price: 100, quantity: 1, fulfillmentStatus: 'In Stock' },
                        { medicineName: 'RareMed', price: 200, quantity: 1, fulfillmentStatus: 'Shortlisted' }
                    ]
                });

            expect(res.statusCode).toBe(200);
            expect(rxDoc.approvalRequired).toBe(true);
            expect(rxDoc.userApproved).toBe(false);
        });

        test('[Positive] Doctor approves consultation -> status becomes Verified', async () => {
            const rxDoc = {
                _id: new mongoose.Types.ObjectId(),
                doctorConsultation: { required: true, status: 'Pending' },
                verificationLog: [],
                save: jest.fn().mockResolvedValue(true)
            };
            jest.spyOn(Prescription, 'findById')
                .mockResolvedValueOnce(rxDoc)
                .mockReturnValueOnce({ populate: jest.fn().mockResolvedValue({ ...rxDoc, user: mockUser }) });
            jest.spyOn(Order, 'findOne').mockResolvedValue(null);
            jest.spyOn(notificationService, 'notifyPrescriptionVerifiedUser').mockResolvedValue(true);

            const res = await request(app)
                .post(`/api/doctor/consultations/${rxDoc._id}/decision`)
                .send({ decision: 'Approved', notes: 'Safe to dispense' });

            expect(res.statusCode).toBe(200);
            expect(rxDoc.status).toBe('Verified');
        });

        test('[Negative] Doctor rejects invalid decision value (400)', async () => {
            const res = await request(app)
                .post(`/api/doctor/consultations/${new mongoose.Types.ObjectId()}/decision`)
                .send({ decision: 'Maybe' });
            expect(res.statusCode).toBe(400);
        });
    });

    // =========================================================================
    // 5. PUBLIC CHECKOUT, PROVISION APPROVAL & PAYMENT METHODS
    // =========================================================================
    describe('5. Checkout, Provision Approval & Payments (Online / Partner COD / Wallet)', () => {
        test('[Negative] Public checkout returns 403 for Doctor Approval Pending prescription', async () => {
            jest.spyOn(Prescription, 'findById').mockReturnValue({
                populate: jest.fn().mockResolvedValue({ _id: 'rx1', status: 'Doctor Approval Pending' })
            });
            const res = await request(app).get('/api/prescriptions/rx1/public');
            expect(res.statusCode).toBe(403);
        });

        test('[Positive] Provision bill approval sets userApproved=true', async () => {
            const rxDoc = { _id: new mongoose.Types.ObjectId(), verificationLog: [], save: jest.fn().mockResolvedValue(true) };
            jest.spyOn(Prescription, 'findById').mockResolvedValue(rxDoc);

            const res = await request(app).post(`/api/prescriptions/${rxDoc._id}/approve-provision`);
            expect(res.statusCode).toBe(200);
            expect(rxDoc.userApproved).toBe(true);
        });

        test('[Positive] Razorpay create-order calculates 100% In-Stock + 50% Shortlisted Advance', async () => {
            const rxId = new mongoose.Types.ObjectId();
            jest.spyOn(Prescription, 'findById').mockResolvedValue({
                _id: rxId,
                verifiedItems: [
                    { medicineName: 'InStock', price: 100, fulfillmentStatus: 'In Stock', isAvailable: true },
                    { medicineName: 'Shortlisted', price: 200, fulfillmentStatus: 'Shortlisted', isAvailable: false }
                ],
                save: jest.fn().mockResolvedValue(true)
            });
            jest.spyOn(Payment.prototype, 'save').mockResolvedValue(true);

            const res = await request(app)
                .post('/api/payment/create-order')
                .send({ type: 'prescription', prescriptionId: rxId, userId: mockUser._id });

            // payableSubtotal = 100 + 100 = 200; platformFee = 4 (2%); delivery (30) deferred to 2nd payment => 204 => 20400 paise
            expect(res.statusCode).toBe(201);
            expect(res.body.amount).toBe(20400);
        });

        test('[Positive] Razorpay verify-payment succeeds with valid HMAC signature', async () => {
            const rzpOrderId = 'order_rzp_valid';
            const rzpPayId = 'pay_rzp_valid';
            const sig = crypto
                .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
                .update(`${rzpOrderId}|${rzpPayId}`)
                .digest('hex');

            jest.spyOn(Payment, 'findOneAndUpdate').mockResolvedValue({ _id: 'p1', type: 'prescription' });
            const prescriptionService = require('../src/services/prescriptionService');
            jest.spyOn(prescriptionService, 'completeOrder').mockResolvedValue({ _id: 'ord_valid_1' });

            const res = await request(app)
                .post('/api/payment/verify-payment')
                .send({ razorpay_order_id: rzpOrderId, razorpay_payment_id: rzpPayId, razorpay_signature: sig });

            expect(res.statusCode).toBe(200);
            expect(res.body.success).toBe(true);
            expect(res.body.orderId).toBe('ord_valid_1');
        });

        test('[Negative] Razorpay verify-payment rejects invalid HMAC signature (400)', async () => {
            jest.spyOn(Payment, 'findOneAndUpdate').mockResolvedValue({});
            const res = await request(app)
                .post('/api/payment/verify-payment')
                .send({ razorpay_order_id: 'ord_1', razorpay_payment_id: 'pay_1', razorpay_signature: 'bad_sig' });
            expect(res.statusCode).toBe(400);
        });

        test('[Positive] PARTNER_COD succeeds when enabled AND location matches partnerCodLocations', async () => {
            const rxDoc = {
                _id: new mongoose.Types.ObjectId(),
                user: mockUser._id,
                status: 'Verified',
                verifiedItems: [{ medicineName: 'Dolo', price: 100, quantity: 1, fulfillmentStatus: 'In Stock', isAvailable: true }],
                verificationLog: [],
                save: jest.fn().mockResolvedValue(true)
            };
            jest.spyOn(Prescription, 'findById').mockResolvedValue(rxDoc);
            jest.spyOn(Order, 'create').mockImplementation(async (d) => ({ _id: new mongoose.Types.ObjectId(), ...d }));

            const res = await request(app)
                .post(`/api/prescriptions/${rxDoc._id}/approve`)
                .send({
                    paymentMethod: 'PARTNER_COD',
                    shippingAddress: { street: 'Main', city: 'छापर', state: 'RJ', zip: '331502', phone: '9876543210' }
                });

            expect(res.statusCode).toBe(201);
            expect(res.body.status).toBe('Ready for Packing');
            expect(res.body.advancePaymentDetails.advanceAmountPaid).toBe(0);
            expect(res.body.advancePaymentDetails.balanceDue).toBe(res.body.totalAmount);
        });

        test('[Negative] PARTNER_COD rejected (400) for unselected location', async () => {
            const rxDoc = {
                _id: new mongoose.Types.ObjectId(),
                user: mockUser._id,
                status: 'Verified',
                verifiedItems: [{ medicineName: 'Dolo', price: 100, quantity: 1, fulfillmentStatus: 'In Stock', isAvailable: true }],
                verificationLog: [],
                save: jest.fn().mockResolvedValue(true)
            };
            jest.spyOn(Prescription, 'findById').mockResolvedValue(rxDoc);

            const res = await request(app)
                .post(`/api/prescriptions/${rxDoc._id}/approve`)
                .send({
                    paymentMethod: 'PARTNER_COD',
                    shippingAddress: { street: 'Main', city: 'Jaipur', state: 'RJ', zip: '302001' }
                });

            expect(res.statusCode).toBe(400);
            expect(res.body.message).toMatch(/not available for your delivery location/i);
        });

        test('[Negative] PARTNER_COD rejected (400) when disabled in Admin Settings', async () => {
            jest.spyOn(Settings, 'findOne').mockResolvedValue({
                key: 'pharmacy_config',
                value: { ...defaultPharmacyConfig, allowPartnerCod: false }
            });
            const rxDoc = {
                _id: new mongoose.Types.ObjectId(),
                user: mockUser._id,
                status: 'Verified',
                verifiedItems: [{ medicineName: 'Dolo', price: 100, quantity: 1, fulfillmentStatus: 'In Stock', isAvailable: true }],
                verificationLog: [],
                save: jest.fn().mockResolvedValue(true)
            };
            jest.spyOn(Prescription, 'findById').mockResolvedValue(rxDoc);

            const res = await request(app)
                .post(`/api/prescriptions/${rxDoc._id}/approve`)
                .send({
                    paymentMethod: 'PARTNER_COD',
                    shippingAddress: { street: 'Main', city: 'छापर', state: 'RJ', zip: '331502' }
                });

            expect(res.statusCode).toBe(400);
            expect(res.body.message).toMatch(/disabled by admin/i);
        });

        test('[Positive] Wallet payment deducts 100% In-Stock + 50% Shortlisted Advance', async () => {
            const rxDoc = {
                _id: new mongoose.Types.ObjectId(),
                user: mockUser._id,
                status: 'Verified',
                verifiedItems: [
                    { medicineName: 'InStock', price: 100, quantity: 1, fulfillmentStatus: 'In Stock', isAvailable: true },
                    { medicineName: 'Shortlisted', price: 200, quantity: 1, fulfillmentStatus: 'Shortlisted', isAvailable: false }
                ],
                verificationLog: [],
                save: jest.fn().mockResolvedValue(true)
            };
            jest.spyOn(Prescription, 'findById').mockResolvedValue(rxDoc);
            jest.spyOn(Order, 'create').mockImplementation(async (d) => ({ _id: new mongoose.Types.ObjectId(), ...d }));

            const res = await request(app)
                .post(`/api/prescriptions/${rxDoc._id}/approve`)
                .send({
                    paymentMethod: 'Wallet',
                    shippingAddress: { street: 'Main', city: 'छापर', state: 'RJ', zip: '331502' }
                });

            expect(res.statusCode).toBe(201);
            expect(res.body.status).toBe('Advance Paid');
            expect(res.body.advancePaymentDetails.advanceAmountPaid).toBe(204);
            expect(res.body.advancePaymentDetails.balanceDue).toBe(130);
            expect(mockUser.walletBalance).toBe(296);
        });

        test('[Negative] Wallet payment fails (400) when balance is insufficient', async () => {
            mockUser.walletBalance = 10;
            const rxDoc = {
                _id: new mongoose.Types.ObjectId(),
                user: mockUser._id,
                status: 'Verified',
                verifiedItems: [{ medicineName: 'InStock', price: 100, quantity: 1, fulfillmentStatus: 'In Stock', isAvailable: true }],
                verificationLog: [],
                save: jest.fn().mockResolvedValue(true)
            };
            jest.spyOn(Prescription, 'findById').mockResolvedValue(rxDoc);

            const res = await request(app)
                .post(`/api/prescriptions/${rxDoc._id}/approve`)
                .send({ paymentMethod: 'Wallet', shippingAddress: { zip: '331502' } });

            expect(res.statusCode).toBe(400);
            expect(res.body.message).toMatch(/Insufficient wallet balance/i);
        });
    });

    // =========================================================================
    // 6. LEAVES: SPLIT-BALANCE PARTNER COD, STATUS UPDATES & HANDOVER
    // =========================================================================
    describe('6. Leaves: Split-Balance Partner COD, Status Notifications & Handover', () => {
        test('[Positive] Customer switches remaining 50% balance to Partner COD on allowed location', async () => {
            const orderDoc = {
                _id: new mongoose.Types.ObjectId(),
                status: 'Advance Paid',
                shippingAddress: { zip: '331502', city: 'छापर' },
                advancePaymentDetails: { advanceAmountPaid: 234, balanceDue: 100 },
                paymentDetails: { method: 'Online', status: 'Partially Paid' },
                statusHistory: [],
                save: jest.fn().mockResolvedValue(true)
            };
            jest.spyOn(Order, 'findById').mockResolvedValue(orderDoc);

            const res = await request(app).post(`/api/orders/public/${orderDoc._id}/balance-partner-cod`);
            expect(res.statusCode).toBe(200);
            expect(orderDoc.paymentDetails.method).toBe('PARTNER_COD');
            expect(orderDoc.status).toBe('Ready for Packing');
            expect(orderDoc.advancePaymentDetails.balanceDue).toBe(100);
        });

        test('[Negative] Switch balance to Partner COD fails (400) if balanceDue is 0', async () => {
            jest.spyOn(Order, 'findById').mockResolvedValue({
                _id: new mongoose.Types.ObjectId(),
                advancePaymentDetails: { balanceDue: 0 }
            });
            const res = await request(app).post(`/api/orders/public/${new mongoose.Types.ObjectId()}/balance-partner-cod`);
            expect(res.statusCode).toBe(400);
        });

        test('[Positive] Admin status update notifies customer via Socket & WhatsApp', async () => {
            const orderDoc = {
                _id: new mongoose.Types.ObjectId(),
                user: { _id: mockUser._id, name: 'Sita', mobile: '9876543210' },
                shippingAddress: { phone: '9876543210' },
                status: 'Ready for Packing',
                statusHistory: [],
                save: jest.fn().mockResolvedValue(true)
            };
            jest.spyOn(Order, 'findById').mockReturnValue({
                populate: jest.fn().mockResolvedValue(orderDoc)
            });
            const notifySpy = jest.spyOn(notificationService, 'notify').mockResolvedValue(true);

            const res = await request(app)
                .patch(`/api/orders/${orderDoc._id}/status`)
                .send({ status: 'Out for Delivery', note: 'Bus RJ-10' });

            expect(res.statusCode).toBe(200);
            expect(notifySpy).toHaveBeenCalled();
            expect(mockIoEmit).toHaveBeenCalledWith('order_status_updated', expect.objectContaining({ status: 'Out for Delivery' }));
        });

        test('[Positive] Partner Shop OTP handover collects exact balanceDue (50% remaining) and marks Delivered', async () => {
            const orderDoc = {
                _id: new mongoose.Types.ObjectId(),
                status: 'Arrived at Partner Shop',
                totalAmount: 334,
                advancePaymentDetails: { advanceAmountPaid: 234, balanceDue: 100 },
                partnerShop: { pickupOtp: '4321', codCollected: false, codAmount: 0 },
                paymentDetails: { method: 'PARTNER_COD', status: 'Partially Paid' },
                statusHistory: [],
                save: jest.fn().mockResolvedValue(true)
            };
            jest.spyOn(Order, 'findById').mockResolvedValue(orderDoc);

            const res = await request(app)
                .post(`/api/partner-shop/orders/${orderDoc._id}/handover-otp`)
                .send({ otp: '4321', cashCollected: true });

            expect(res.statusCode).toBe(200);
            expect(orderDoc.status).toBe('Delivered');
            expect(orderDoc.partnerShop.codCollected).toBe(true);
            expect(orderDoc.partnerShop.codAmount).toBe(100);
            expect(orderDoc.advancePaymentDetails.balanceDue).toBe(0);
            expect(orderDoc.advancePaymentDetails.advanceAmountPaid).toBe(334);
            expect(orderDoc.paymentDetails.status).toBe('Completed');
        });

        test('[Negative] Partner Shop handover rejects invalid OTP (400)', async () => {
            jest.spyOn(Order, 'findById').mockResolvedValue({
                _id: new mongoose.Types.ObjectId(),
                partnerShop: { pickupOtp: '4321' }
            });

            const res = await request(app)
                .post(`/api/partner-shop/orders/${new mongoose.Types.ObjectId()}/handover-otp`)
                .send({ otp: '0000', cashCollected: true });

            expect(res.statusCode).toBe(400);
            expect(res.body.message).toMatch(/Invalid OTP/i);
        });
    });
});
