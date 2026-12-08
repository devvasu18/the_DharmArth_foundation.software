const request = require('supertest');
const express = require('express');
const mongoose = require('mongoose');

const Order = require('../src/models/Order');
const User = require('../src/models/User');
const Bus = require('../src/models/Bus');
const BusRoute = require('../src/models/BusRoute');
const DeliveryAssignment = require('../src/models/DeliveryAssignment');
const MargProduct = require('../src/models/MargProduct');
const Notification = require('../src/models/Notification');

const mockAdminUser = {
    _id: new mongoose.Types.ObjectId(),
    name: 'Admin User',
    role: 'Admin',
    mobile: '9999999999'
};

jest.mock('../src/middlewares/authMiddleware', () => ({
    requirePortalRole: () => (req, res, next) => next(),
    protect: (req, res, next) => {
        req.user = mockAdminUser;
        next();
    },
    optionalProtect: (req, res, next) => {
        req.user = mockAdminUser;
        next();
    },
    checkPermission: () => (req, res, next) => next()
}));

jest.mock('../src/services/whatsappService', () => ({
    sendDeliveryAssignmentNotification: jest.fn().mockResolvedValue(true),
    sendMessage: jest.fn().mockResolvedValue(true)
}));

jest.mock('../src/services/oneSignalService', () => ({
    sendPush: jest.fn().mockResolvedValue(true)
}));

const whatsappService = require('../src/services/whatsappService');
const MargErpService = require('../src/services/margErpService');
const orderRoutes = require('../src/routes/orderRoutes');
const deliveryRoutes = require('../src/routes/deliveryRoutes');

const mockIoEmit = jest.fn();
const mockIo = { to: jest.fn(() => ({ emit: mockIoEmit })) };

const app = express();
app.use(express.json());
app.set('io', mockIo);
app.use('/api/orders', orderRoutes);
app.use('/api/delivery', deliveryRoutes);

describe('MARG Restock Auto-Detection & Delivery Partner Dispatch (Jest E2E)', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        jest.spyOn(Notification, 'create').mockResolvedValue({ _id: new mongoose.Types.ObjectId() });
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    // =========================================================================
    // 1. MARG ERP RESTOCK AUTO-DETECTION
    // =========================================================================
    describe('1. MARG ERP Auto-Detection on Restock Arrival', () => {
        test('[Positive] detectRestockedAdvanceOrders flags order, creates RESTOCK_ALERT, and emits socket event', async () => {
            const ordId = new mongoose.Types.ObjectId();
            const mockOrder = {
                _id: ordId,
                status: 'Advance Paid',
                advancePaymentDetails: { isAdvanceOrder: true },
                items: [
                    { name: 'RareMed 500', margPID: '101', fulfillmentStatus: 'Shortlisted' }
                ],
                statusHistory: [],
                save: jest.fn().mockResolvedValue(true)
            };

            jest.spyOn(Order, 'find').mockResolvedValue([mockOrder]);
            jest.spyOn(MargProduct, 'find').mockReturnValue({
                lean: jest.fn().mockResolvedValue([{ Code: '101', PID: 101, Stock: 25 }])
            });

            const res = await request(app).post('/api/orders/advance-orders/check-restock');

            expect(res.statusCode).toBe(200);
            expect(res.body.checkedCount).toBe(1);
            expect(res.body.restockedOrderIds).toHaveLength(1);
            expect(mockOrder.advancePaymentDetails.restockedAt).toBeInstanceOf(Date);
            expect(mockOrder.save).toHaveBeenCalled();
            expect(Notification.create).toHaveBeenCalledWith(expect.objectContaining({
                type: 'RESTOCK_ALERT',
                onModel: 'Order'
            }));
            expect(mockIoEmit).toHaveBeenCalledWith('restock_alert', expect.objectContaining({
                orderId: ordId,
                items: ['RareMed 500']
            }));
        });

        test('[Negative] detectRestockedAdvanceOrders does NOT flag when MargProduct still has Stock = 0', async () => {
            const mockOrder = {
                _id: new mongoose.Types.ObjectId(),
                status: 'Advance Paid',
                advancePaymentDetails: { isAdvanceOrder: true },
                items: [{ name: 'RareMed 500', margPID: '101', fulfillmentStatus: 'Shortlisted' }],
                statusHistory: [],
                save: jest.fn().mockResolvedValue(true)
            };

            jest.spyOn(Order, 'find').mockResolvedValue([mockOrder]);
            jest.spyOn(MargProduct, 'find').mockReturnValue({
                lean: jest.fn().mockResolvedValue([])
            });

            const result = await MargErpService.detectRestockedAdvanceOrders(mockIo);

            expect(result.checkedCount).toBe(1);
            expect(result.restockedOrderIds).toEqual([]);
            expect(mockOrder.save).not.toHaveBeenCalled();
            expect(mockIoEmit).not.toHaveBeenCalled();
        });

        test('[Negative] detectRestockedAdvanceOrders returns 0 checked when no pending advance orders exist', async () => {
            jest.spyOn(Order, 'find').mockResolvedValue([]);
            const result = await MargErpService.detectRestockedAdvanceOrders(mockIo);
            expect(result).toEqual({ checkedCount: 0, restockedOrderIds: [] });
        });
    });

    // =========================================================================
    // 2. DELIVERY PARTNER DISPATCH NOTIFICATION (BUS PHOTO, NUMBER, TIME, ETA)
    // =========================================================================
    describe('2. Delivery Partner Dispatch Notification', () => {
        test('[Positive] Dispatches PARTNER_COD order and notifies both Delivery Boy and Partner Shop with bus details', async () => {
            const ordId = new mongoose.Types.ObjectId();
            const dBoyId = new mongoose.Types.ObjectId();
            const partnerId = new mongoose.Types.ObjectId();
            const busId = new mongoose.Types.ObjectId();
            const routeId = new mongoose.Types.ObjectId();

            jest.spyOn(Order, 'findById').mockResolvedValue({
                _id: ordId,
                paymentDetails: { method: 'PARTNER_COD', status: 'Pending' },
                partnerShop: { partnerId }
            });
            jest.spyOn(DeliveryAssignment, 'findOne').mockResolvedValue(null);
            jest.spyOn(DeliveryAssignment, 'create').mockResolvedValue({ _id: new mongoose.Types.ObjectId(), orderId: ordId });
            jest.spyOn(Bus, 'findById').mockResolvedValue({
                _id: busId,
                busName: 'Chhapar Express',
                busNumber: 'RJ-10-PA-4455',
                mobileNumber: '9829011223',
                image: 'https://res.cloudinary.com/demo/bus.jpg'
            });
            jest.spyOn(BusRoute, 'findById').mockResolvedValue({ _id: routeId, routeName: 'Sujangarh - Chhapar' });
            jest.spyOn(Order, 'findByIdAndUpdate').mockResolvedValue(true);
            jest.spyOn(User, 'findById').mockImplementation(async (id) => {
                if (String(id) === String(dBoyId)) return { _id: dBoyId, name: 'Raju Rider', mobile: '9111111111' };
                if (String(id) === String(partnerId)) return { _id: partnerId, name: 'Chhapar Medical Store', mobile: '9222222222' };
                return null;
            });

            const res = await request(app)
                .post('/api/delivery/assign')
                .send({
                    orderId: ordId,
                    deliveryBoyId: dBoyId,
                    busId,
                    routeId,
                    pickupStoppage: 'Chhapar Bus Stand',
                    estimatedArrivalTime: '05:30 PM',
                    vehicleName: 'Chhapar Express'
                });

            expect(res.statusCode).toBe(201);
            expect(whatsappService.sendDeliveryAssignmentNotification).toHaveBeenCalledTimes(2);
            expect(whatsappService.sendDeliveryAssignmentNotification).toHaveBeenCalledWith(
                '9111111111',
                'Raju Rider',
                'Chhapar Express',
                'Chhapar Bus Stand',
                expect.objectContaining({
                    busNumber: 'RJ-10-PA-4455',
                    estimatedArrivalTime: '05:30 PM',
                    busImage: 'https://res.cloudinary.com/demo/bus.jpg'
                })
            );
            expect(whatsappService.sendDeliveryAssignmentNotification).toHaveBeenCalledWith(
                '9222222222',
                'Chhapar Medical Store',
                'Chhapar Express',
                'Chhapar Bus Stand',
                expect.objectContaining({
                    busNumber: 'RJ-10-PA-4455',
                    estimatedArrivalTime: '05:30 PM',
                    busImage: 'https://res.cloudinary.com/demo/bus.jpg'
                })
            );
        });

        test('[Negative] Rejects dispatch when Online order is unpaid (400)', async () => {
            jest.spyOn(Order, 'findById').mockResolvedValue({
                _id: new mongoose.Types.ObjectId(),
                paymentDetails: { method: 'Online', status: 'Pending' }
            });

            const res = await request(app)
                .post('/api/delivery/assign')
                .send({ orderId: new mongoose.Types.ObjectId(), deliveryBoyId: new mongoose.Types.ObjectId() });

            expect(res.statusCode).toBe(400);
            expect(res.body.message).toMatch(/unpaid/i);
        });

        test('[Negative] Rejects dispatch when order is already assigned (400)', async () => {
            jest.spyOn(Order, 'findById').mockResolvedValue({
                _id: new mongoose.Types.ObjectId(),
                paymentDetails: { method: 'Online', status: 'Completed' }
            });
            jest.spyOn(DeliveryAssignment, 'findOne').mockResolvedValue({ _id: new mongoose.Types.ObjectId(), status: 'Assigned' });

            const res = await request(app)
                .post('/api/delivery/assign')
                .send({ orderId: new mongoose.Types.ObjectId(), deliveryBoyId: new mongoose.Types.ObjectId() });

            expect(res.statusCode).toBe(400);
            expect(res.body.message).toMatch(/already assigned/i);
        });
    });
});
