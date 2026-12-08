const request = require('supertest');
const express = require('express');
const mongoose = require('mongoose');

const Order = require('../src/models/Order');
const Bus = require('../src/models/Bus');
const BusRoute = require('../src/models/BusRoute');
const DeliveryAssignment = require('../src/models/DeliveryAssignment');
const Prescription = require('../src/models/Prescription');
const Payment = require('../src/models/Payment');
const User = require('../src/models/User');
const Role = require('../src/models/Role');
const NotificationQueue = require('../src/models/NotificationQueue');
const Notification = require('../src/models/Notification');
const Settings = require('../src/models/Settings');

let mockUser = {
    _id: new mongoose.Types.ObjectId(),
    name: 'Admin User',
    mobile: '9999999999',
    isSuperAdmin: true,
    roles: []
};

jest.mock('../src/middlewares/authMiddleware', () => ({
    protect: (req, res, next) => {
        req.user = mockUser;
        next();
    },
    requirePortalRole: () => (req, res, next) => next(),
    checkPermission: () => (req, res, next) => next()
}));

jest.mock('../src/services/oneSignalService', () => ({
    sendPush: jest.fn().mockResolvedValue(true)
}));

jest.mock('../src/services/margErpService', () => ({
    deductMongoStockAndPushToMarg: jest.fn().mockResolvedValue(true),
    deductStockForItems: jest.fn().mockResolvedValue(true),
    pushOrderToMarg: jest.fn().mockResolvedValue(true)
}));

const partnerShopRoutes = require('../src/routes/partnerShopRoutes');
const deliveryRoutes = require('../src/routes/deliveryRoutes');
const prescriptionService = require('../src/services/prescriptionService');
const whatsappService = require('../src/services/whatsappService');
const notificationService = require('../src/services/notificationService');
const { processBusTransitAutoUpdates } = require('../src/jobs/busDeliveryJob');
const { resolveOrderPartnerAndFinancials } = require('../src/utils/busDeliveryHelper');

const app = express();
app.use(express.json());
app.use('/api/partner-shop', partnerShopRoutes);
app.use('/api/delivery', deliveryRoutes);

describe('End-to-End Bus Delivery Flow (Scenario A: Partner Shop & Scenario B: Direct Bus)', () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('1. Village Partner Lookup & Payment Success wiring (Scenario A vs Scenario B)', async () => {
        const partnerId = new mongoose.Types.ObjectId();
        const roleId = new mongoose.Types.ObjectId();

        jest.spyOn(Role, 'find').mockReturnValue({
            select: jest.fn().mockResolvedValue([{ _id: roleId }])
        });
        jest.spyOn(User, 'findOne').mockImplementation((q) => {
            const matchesSandwa = q?.assignedVillage?.test ? q.assignedVillage.test('Sandwa') : false;
            return {
                select: jest.fn().mockResolvedValue(matchesSandwa ? {
                    _id: partnerId,
                    name: 'Ramesh Partner',
                    mobile: '9829001100',
                    assignedVillage: 'Sandwa',
                    assignedShopName: 'Sandwa Medical Store',
                    address: 'Main Bus Stand, Sandwa'
                } : null)
            };
        });

        const lookupRes = await request(app).get('/api/partner-shop/lookup?village=Sandwa');
        expect(lookupRes.status).toBe(200);
        expect(lookupRes.body.hasPartner).toBe(true);
        expect(lookupRes.body.partner.shopName).toBe('Sandwa Medical Store');

        // Village WITH partner -> automatically Partner Shop
        const scenarioA = await resolveOrderPartnerAndFinancials({
            deliveryMode: 'Bus / Partner Shop Pickup',
            shippingAddress: { villageName: 'Sandwa', stoppageName: 'Sandwa Stand' },
            totalAmount: 500,
            paymentMethod: 'PARTNER_COD',
            balanceDue: 500
        });
        expect(scenarioA.busPickupType).toBe('Partner Shop');
        expect(String(scenarioA.partnerShop.partnerId)).toBe(String(partnerId));
        expect(scenarioA.partnerShop.amountToCollectFromCustomer).toBe(500);
        expect(scenarioA.partnerShop.amountAdminToCollectFromPartner).toBe(500);
        expect(scenarioA.partnerShop.adminSettlementStatus).toBe('Pending');

        // Village WITHOUT partner -> automatically Direct Bus
        const scenarioB = await resolveOrderPartnerAndFinancials({
            deliveryMode: 'Bus / Partner Shop Pickup',
            shippingAddress: { villageName: 'Bidasar', stoppageName: 'Bidasar Stand' },
            totalAmount: 500,
            paymentMethod: 'Online',
            balanceDue: 0
        });
        expect(scenarioB.busPickupType).toBe('Direct Bus');
        expect(scenarioB.partnerShop.amountToCollectFromCustomer).toBe(0);
        expect(scenarioB.partnerShop.amountAdminToCollectFromPartner).toBe(0);
        expect(scenarioB.partnerShop.adminSettlementStatus).toBe('Not Applicable');
    });

    it('2. Payment Success (completeOrder) creates Order with partnerShop & sends deduplicated confirmation', async () => {
        const rxId = new mongoose.Types.ObjectId();
        const userId = new mongoose.Types.ObjectId();
        const orderId = new mongoose.Types.ObjectId();
        const partnerId = new mongoose.Types.ObjectId();

        jest.spyOn(Payment, 'findOne').mockResolvedValue({
            order_id: 'rzp_order_1',
            type: 'prescription',
            prescriptionId: rxId,
            userId,
            amount: 120
        });

        const mockRx = {
            _id: rxId,
            user: { _id: userId, name: 'Sita Devi', mobile: '9829098290' },
            status: 'Verified',
            deliveryMode: 'Bus / Partner Shop Pickup',
            pickupPreference: 'Partner Shop',
            pendingShippingAddress: {
                street: 'Ward 4',
                city: 'Sandwa',
                villageName: 'Sandwa',
                stoppageName: 'Sandwa Bus Stand',
                zip: '331517',
                phone: '9829098290'
            },
            verifiedItems: [{ medicineName: 'Dolo 650', quantity: 2, price: 100, isAvailable: true, fulfillmentStatus: 'In Stock' }],
            verificationLog: [],
            save: jest.fn().mockResolvedValue(true)
        };
        jest.spyOn(Prescription, 'findById').mockReturnValue({
            populate: jest.fn().mockResolvedValue(mockRx)
        });
        jest.spyOn(Settings, 'findOne').mockResolvedValue({
            value: { platformFeePercent: 0, deliveryChargeType: 'flat', flatDeliveryCharge: 20 }
        });
        jest.spyOn(Role, 'find').mockReturnValue({
            select: jest.fn().mockResolvedValue([{ _id: new mongoose.Types.ObjectId() }])
        });
        jest.spyOn(User, 'findOne').mockReturnValue({
            select: jest.fn().mockResolvedValue({
                _id: partnerId,
                name: 'Sandwa Partner',
                mobile: '9829001100',
                assignedShopName: 'Sandwa Medical Store'
            })
        });

        let capturedOrderPayload = null;
        jest.spyOn(Order, 'create').mockImplementation(async (payload) => {
            capturedOrderPayload = payload;
            return { _id: orderId, ...payload };
        });

        const notifySpy = jest.spyOn(notificationService, 'notifyOrderPaymentConfirmed').mockResolvedValue(true);
        notificationService.notifyOrderPaidAdmin = jest.fn().mockResolvedValue(true);

        const created = await prescriptionService.completeOrder('rzp_order_1', 'pay_123', null);
        expect(created).toBeTruthy();
        expect(capturedOrderPayload.busPickupType).toBe('Partner Shop');
        expect(String(capturedOrderPayload.partnerShop.partnerId)).toBe(String(partnerId));
        expect(capturedOrderPayload.shippingAddress.villageName).toBe('Sandwa');
        expect(notifySpy).toHaveBeenCalledTimes(1);
    });

    it('3. Assign to Bus sets driverName, scheduledDepartureTime, autoStatusDelayMinutes & notifies customer/partner', async () => {
        const orderId = new mongoose.Types.ObjectId();
        const busId = new mongoose.Types.ObjectId();
        const routeId = new mongoose.Types.ObjectId();
        const deliveryBoyId = new mongoose.Types.ObjectId();
        const partnerId = new mongoose.Types.ObjectId();

        jest.spyOn(Order, 'findById').mockReturnValue({
            populate: jest.fn().mockResolvedValue({
                _id: orderId,
                user: { _id: new mongoose.Types.ObjectId(), name: 'Customer', mobile: '9988776655' },
                paymentDetails: { status: 'Completed', method: 'Online' },
                busPickupType: 'Partner Shop',
                deliveryMode: 'Bus / Partner Shop Pickup',
                partnerShop: { partnerId, shopName: 'Sandwa Store' },
                shippingAddress: { villageName: 'Sandwa', phone: '9988776655' }
            })
        });
        jest.spyOn(DeliveryAssignment, 'findOne').mockResolvedValue(null);
        jest.spyOn(DeliveryAssignment, 'create').mockResolvedValue({ _id: new mongoose.Types.ObjectId(), orderId });
        jest.spyOn(Bus, 'findById').mockResolvedValue({
            _id: busId,
            busNumber: 'RJ 10 PA 4050',
            busName: 'Bikaner Express',
            driverName: 'Mahendra Singh',
            mobileNumber: '9414001122',
            timing: '09:00',
            stopTimings: [{ stopName: 'Sandwa Stand', arrivalTime: '10:15', departureTime: '10:20' }]
        });
        jest.spyOn(BusRoute, 'findById').mockResolvedValue({ _id: routeId, routeName: 'Sujangarh - Sandwa' });

        jest.spyOn(User, 'findById').mockImplementation((id) => {
            const val = String(id) === String(partnerId)
                ? { _id: partnerId, name: 'Sandwa Partner', mobile: '9829001100' }
                : { _id: deliveryBoyId, name: 'Runner One', mobile: '9777777777' };
            return {
                select: jest.fn().mockResolvedValue(val),
                then: (resolve) => resolve(val)
            };
        });

        let updateArg = null;
        jest.spyOn(Order, 'findByIdAndUpdate').mockImplementation((id, update) => {
            updateArg = update;
            return {
                populate: jest.fn().mockResolvedValue({
                    _id: orderId,
                    user: { _id: new mongoose.Types.ObjectId(), name: 'Customer', mobile: '9988776655' },
                    busPickupType: 'Partner Shop',
                    dispatchDetails: update.$set.dispatchDetails
                })
            };
        });

        jest.spyOn(whatsappService, 'sendDeliveryAssignmentNotification').mockResolvedValue(true);
        const assignNotifSpy = jest.spyOn(notificationService, 'notifyOrderAssignedToBus').mockResolvedValue(true);

        const res = await request(app)
            .post('/api/delivery/assign')
            .send({
                orderId,
                deliveryBoyId,
                busId,
                routeId,
                pickupStoppage: 'Sandwa Stand',
                autoStatusDelayMinutes: 10
            });

        expect(res.status).toBe(201);
        expect(updateArg.status).toBe('Assigned to Bus');
        expect(updateArg.$set.dispatchDetails.driverName).toBe('Mahendra Singh');
        expect(updateArg.$set.dispatchDetails.conductorNumber).toBe('9414001122');
        expect(updateArg.$set.dispatchDetails.estimatedArrivalTime).toBe('10:15');
        expect(updateArg.$set.dispatchDetails.autoStatusDelayMinutes).toBe(10);
        expect(assignNotifSpy).toHaveBeenCalledTimes(1);
    });

    it('4. Auto-Status Scheduler updates In Transit orders 10-20 mins after departure for both Scenario A & B', async () => {
        const depTime = new Date('2026-12-07T09:00:00Z');
        const orderA = {
            _id: new mongoose.Types.ObjectId(),
            status: 'In Transit',
            busPickupType: 'Partner Shop',
            deliveryMode: 'Bus / Partner Shop Pickup',
            user: { _id: new mongoose.Types.ObjectId(), name: 'User A', mobile: '9111111111' },
            partnerShop: { partnerId: new mongoose.Types.ObjectId(), shopName: 'Sandwa Store' },
            dispatchDetails: {
                busNumber: 'RJ 10 PA 4050',
                actualDepartureTime: depTime,
                autoStatusDelayMinutes: 10,
                delayMinutes: 0,
                reachedNotifiedAt: null
            },
            statusHistory: [],
            save: jest.fn().mockResolvedValue(true)
        };
        const orderB = {
            _id: new mongoose.Types.ObjectId(),
            status: 'In Transit',
            busPickupType: 'Direct Bus',
            deliveryMode: 'Bus / Partner Shop Pickup',
            user: { _id: new mongoose.Types.ObjectId(), name: 'User B', mobile: '9222222222' },
            dispatchDetails: {
                busNumber: 'RJ 10 PA 4050',
                actualDepartureTime: depTime,
                autoStatusDelayMinutes: 20,
                delayMinutes: 0,
                reachedNotifiedAt: null
            },
            statusHistory: [],
            save: jest.fn().mockResolvedValue(true)
        };

        jest.spyOn(Order, 'find')
            .mockReturnValueOnce({ populate: jest.fn().mockResolvedValue([orderA, orderB]) })
            .mockReturnValueOnce({ populate: jest.fn().mockResolvedValue([orderB]) });
        jest.spyOn(User, 'findById').mockReturnValue({
            select: jest.fn().mockResolvedValue({ _id: orderA.partnerShop.partnerId, name: 'Partner', mobile: '9829001100' })
        });
        const reachedSpy = jest.spyOn(notificationService, 'notifyOrderReachedOrReady').mockResolvedValue(true);

        // At +12 minutes: orderA (10m) updates, orderB (20m) waits
        const at12Min = new Date(depTime.getTime() + 12 * 60 * 1000);
        const res12 = await processBusTransitAutoUpdates(null, at12Min);
        expect(res12.processed).toBe(1);
        expect(orderA.status).toBe('Reached Destination');
        expect(orderB.status).toBe('In Transit');

        // At +21 minutes: orderB (20m) updates to Ready for Direct Bus Pickup (no OTP needed)
        const at21Min = new Date(depTime.getTime() + 21 * 60 * 1000);
        const res21 = await processBusTransitAutoUpdates(null, at21Min);
        expect(res21.processed).toBe(1);
        expect(orderB.status).toBe('Ready for Direct Bus Pickup');
        expect(orderB.dispatchDetails.directPickupOtp).toBeUndefined();
        expect(reachedSpy).toHaveBeenCalledTimes(2);
    });

    it('5. Partner OTP Handover requires strict OTP, tracks COD/Admin settlement, and Direct Bus OTP Handover works', async () => {
        const orderId = new mongoose.Types.ObjectId();
        const partnerId = mockUser._id;

        const mockOrderA = {
            _id: orderId,
            status: 'Arrived at Partner Shop',
            paymentDetails: { method: 'PARTNER_COD', status: 'Pending' },
            advancePaymentDetails: { balanceDue: 0, advanceAmountPaid: 0 },
            totalAmount: 350,
            partnerShop: {
                partnerId,
                shopName: 'Sandwa Medical',
                pickupOtp: '4321',
                amountToCollectFromCustomer: 350
            },
            statusHistory: [],
            save: jest.fn().mockResolvedValue(true)
        };
        jest.spyOn(Order, 'findById').mockImplementation((id) => {
            if (String(id) === String(orderId)) {
                return {
                    populate: jest.fn().mockResolvedValue(mockOrderA),
                    then: (resolve) => resolve(mockOrderA)
                };
            }
            return null;
        });
        jest.spyOn(notificationService, 'notifyOrderDelivered').mockResolvedValue(true);

        // Missing OTP must fail 400
        const badRes = await request(app)
            .post(`/api/partner-shop/orders/${orderId}/handover-otp`)
            .send({ cashCollected: true });
        expect(badRes.status).toBe(400);

        // Valid OTP succeeds & marks Admin settlement Pending
        const okRes = await request(app)
            .post(`/api/partner-shop/orders/${orderId}/handover-otp`)
            .send({ otp: '4321', cashCollected: true });
        expect(okRes.status).toBe(200);
        expect(mockOrderA.status).toBe('Delivered');
        expect(mockOrderA.partnerShop.codCollected).toBe(true);
        expect(mockOrderA.partnerShop.codAmount).toBe(350);
        expect(mockOrderA.partnerShop.amountToCollectFromCustomer).toBe(0);
        expect(mockOrderA.partnerShop.amountAdminToCollectFromPartner).toBe(350);
        expect(mockOrderA.partnerShop.adminSettlementStatus).toBe('Pending');

        // Admin settles cash from Partner
        const settleRes = await request(app)
            .post(`/api/partner-shop/orders/${orderId}/settle-admin`)
            .send({ settlementNote: 'Cash received by Admin' });
        expect(settleRes.status).toBe(200);
        expect(mockOrderA.partnerShop.adminSettlementStatus).toBe('Settled');

        // Direct Bus Handover (Scenario B - no OTP required)
        const directOrderId = new mongoose.Types.ObjectId();
        const mockOrderB = {
            _id: directOrderId,
            status: 'Ready for Direct Bus Pickup',
            busPickupType: 'Direct Bus',
            paymentDetails: { method: 'Online', status: 'Completed' },
            advancePaymentDetails: { balanceDue: 0 },
            totalAmount: 200,
            dispatchDetails: {},
            partnerShop: { amountToCollectFromCustomer: 0 },
            statusHistory: [],
            save: jest.fn().mockResolvedValue(true)
        };
        jest.spyOn(Order, 'findById').mockReturnValue({
            populate: jest.fn().mockResolvedValue(mockOrderB)
        });

        const okDirect = await request(app)
            .post(`/api/delivery/orders/${directOrderId}/direct-handover-otp`)
            .send({ cashCollected: false });
        expect(okDirect.status).toBe(200);
        expect(mockOrderB.status).toBe('Delivered');
    });

    it('6. Notification Deduplication prevents duplicate WhatsApp messages & Retry re-queues failed items', async () => {
        jest.spyOn(NotificationQueue, 'findOne').mockReturnValue({
            select: jest.fn().mockResolvedValue({ _id: new mongoose.Types.ObjectId() })
        });
        const createSpy = jest.spyOn(NotificationQueue, 'create').mockResolvedValue({});

        const skipped = await whatsappService.sendMessage('9829098290', 'Hello', { dedupKey: 'order_1_in_transit' });
        expect(skipped).toBe(true);
        expect(createSpy).not.toHaveBeenCalled();

        jest.spyOn(NotificationQueue, 'updateMany').mockResolvedValue({ modifiedCount: 3 });
        jest.spyOn(whatsappService, 'processQueue').mockResolvedValue(undefined);
        const retried = await whatsappService.retryFailedNotifications();
        expect(retried).toBe(3);
    });
});
