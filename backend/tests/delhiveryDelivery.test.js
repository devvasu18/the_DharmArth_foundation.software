jest.mock('axios');

const axios = require('axios');
const delhiveryService = require('../src/services/delhiveryService');
const { resolveOrderPartnerAndFinancials } = require('../src/utils/busDeliveryHelper');
const Order = require('../src/models/Order');
const { assignDelivery } = require('../src/controllers/deliveryController');
const { updateOrderStatus, updateOrderDeliveryMode, startOrderPacking, markOrderPacked } = require('../src/controllers/orderController');

describe('Delhivery Door-to-Door & 3-Option Delivery', () => {
    const originalEnv = process.env;

    beforeEach(() => {
        jest.clearAllMocks();
        process.env = {
            ...originalEnv,
            DELHIVERY_ENV: 'staging',
            DELHIVERY_API_TOKEN: 'test-token-123',
            DELHIVERY_PICKUP_LOCATION: 'Dharmarth Pharmacy',
            DELHIVERY_ORIGIN_PINCODE: '302001',
            DELHIVERY_DEFAULT_WEIGHT_GRAMS: '500'
        };
    });

    afterAll(() => {
        process.env = originalEnv;
    });

    test('switches base URL between staging and production via DELHIVERY_ENV', () => {
        expect(delhiveryService.getDelhiveryConfig().baseUrl).toBe('https://staging-express.delhivery.com');
        process.env.DELHIVERY_ENV = 'production';
        expect(delhiveryService.getDelhiveryConfig().baseUrl).toBe('https://track.delhivery.com');
    });

    test('checkServiceability returns serviceable details for valid pincode', async () => {
        axios.get.mockResolvedValueOnce({
            data: {
                delivery_codes: [{
                    postal_code: {
                        pin: 110017,
                        cod: 'Y',
                        pre_paid: 'Y',
                        city: 'New Delhi',
                        district: 'South Delhi',
                        state_code: 'DL',
                        remarks: ''
                    }
                }]
            }
        });

        const res = await delhiveryService.checkServiceability('110017');
        expect(res.serviceable).toBe(true);
        expect(res.codAllowed).toBe(true);
        expect(res.prepaidAllowed).toBe(true);
        expect(res.city).toBe('New Delhi');
        expect(axios.get).toHaveBeenCalledWith(
            'https://staging-express.delhivery.com/c/api/pin-codes/json/',
            expect.objectContaining({
                params: { filter_codes: '110017' },
                headers: expect.objectContaining({ Authorization: 'Token test-token-123' })
            })
        );
    });

    test('calculateShippingRate passes through exact Delhivery total_amount', async () => {
        axios.get.mockResolvedValueOnce({
            data: [{ total_amount: 84.5 }]
        });

        const rate = await delhiveryService.calculateShippingRate({
            destinationPin: '110017',
            paymentMode: 'Pre-paid'
        });

        expect(rate.charge).toBe(84.5);
        expect(rate.fallbackUsed).toBe(false);
        expect(axios.get).toHaveBeenCalledWith(
            'https://staging-express.delhivery.com/api/kinko/v1/invoice/charges/.json',
            expect.objectContaining({
                params: expect.objectContaining({
                    d_pin: '110017',
                    o_pin: '302001',
                    pt: 'Pre-paid'
                })
            })
        );
    });

    test('createShipment manifests order via cmu/create.json and returns waybill', async () => {
        axios.post.mockResolvedValueOnce({
            data: {
                success: true,
                upload_wbn: 'UPL123',
                packages: [{ status: 'Success', waybill: '112233445566' }]
            }
        });

        const fakeOrder = {
            _id: '507f1f77bcf86cd799439011',
            totalAmount: 584.5,
            user: { name: 'Ramesh', mobile: '9876543210' },
            shippingAddress: {
                street: '12 Main Rd',
                city: 'Jaipur',
                state: 'RJ',
                zip: '302015',
                phone: '9876543210'
            },
            paymentDetails: { method: 'Online', status: 'Completed' },
            items: [{ medicineName: 'Paracetamol', quantity: 2 }]
        };

        const res = await delhiveryService.createShipment(fakeOrder);
        expect(res.waybill).toBe('112233445566');
        expect(res.pickupLocation).toBe('Dharmarth Pharmacy');
        expect(axios.post).toHaveBeenCalledWith(
            'https://staging-express.delhivery.com/api/cmu/create.json',
            expect.stringContaining('format=json'),
            expect.any(Object)
        );
    });

    test('trackShipment maps Delhivery statuses to Order statuses', async () => {
        axios.get.mockResolvedValueOnce({
            data: {
                ShipmentData: [{
                    Shipment: {
                        Status: {
                            Status: 'Dispatched',
                            StatusType: 'UD',
                            StatusLocation: 'Jaipur Hub',
                            Instructions: 'Out for delivery'
                        },
                        Scans: []
                    }
                }]
            }
        });

        const track = await delhiveryService.trackShipment('112233445566');
        expect(track.courierStatus).toBe('Dispatched');
        expect(track.mappedOrderStatus).toBe('Out for Delivery');
        expect(delhiveryService.mapDelhiveryStatusToOrderStatus('Delivered', 'DL')).toBe('Delivered');
    });

    test('assignDelivery rejects Home Delivery orders so runners only handle bus handovers', async () => {
        jest.spyOn(Order, 'findById').mockReturnValueOnce({
            populate: jest.fn().mockResolvedValue({
                _id: '507f1f77bcf86cd799439011',
                deliveryMode: 'Home Delivery',
                paymentDetails: { status: 'Completed', method: 'Online' }
            })
        });

        const req = {
            body: { orderId: '507f1f77bcf86cd799439011', deliveryBoyId: '507f1f77bcf86cd799439012' },
            app: { get: () => null }
        };
        const res = {
            status: jest.fn().mockReturnThis(),
            json: jest.fn()
        };

        await assignDelivery(req, res);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({ message: expect.stringContaining('Delhivery') })
        );
    });

    test('resolveOrderPartnerAndFinancials sets Home Delivery when selected', async () => {
        const result = await resolveOrderPartnerAndFinancials({
            deliveryMode: 'Home Delivery',
            shippingAddress: { city: 'Jaipur', zip: '302015' },
            totalAmount: 500,
            paymentMethod: 'Online'
        });
        expect(result.busPickupType).toBe('Home Delivery');
        expect(result.partnerShop.adminSettlementStatus).toBe('Not Applicable');
    });

    test('updateOrderStatus blocks unpaid order from advancing to Ready for Packing', async () => {
        jest.spyOn(Order, 'findById').mockReturnValueOnce({
            populate: jest.fn().mockResolvedValue({
                _id: '507f1f77bcf86cd799439011',
                status: 'Payment Pending',
                paymentDetails: { method: 'Online', status: 'Pending' },
                advancePaymentDetails: { isAdvanceOrder: false, balanceDue: 500 }
            })
        });

        const req = { params: { id: '507f1f77bcf86cd799439011' }, body: { status: 'Ready for Packing' }, app: { get: () => null } };
        const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

        await updateOrderStatus(req, res);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('Payment is not verified') }));
    });

    test('updateOrderStatus blocks half-paid advance order from moving to Ready for Dispatch', async () => {
        jest.spyOn(Order, 'findById').mockReturnValueOnce({
            populate: jest.fn().mockResolvedValue({
                _id: '507f1f77bcf86cd799439011',
                status: 'Ready for Packing',
                paymentDetails: { method: 'Online', status: 'Partially Paid' },
                advancePaymentDetails: { isAdvanceOrder: true, balanceDue: 250 }
            })
        });

        const req = { params: { id: '507f1f77bcf86cd799439011' }, body: { status: 'Ready for Dispatch' }, app: { get: () => null } };
        const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

        await updateOrderStatus(req, res);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('Full payment required before dispatch') }));
    });

    test('updateOrderDeliveryMode blocks switching after order is In Transit or manifested', async () => {
        jest.spyOn(Order, 'findById').mockReturnValueOnce({
            populate: jest.fn().mockResolvedValue({
                _id: '507f1f77bcf86cd799439011',
                status: 'In Transit',
                delhiveryDetails: { waybill: '112233445566' }
            })
        });

        const req = { params: { id: '507f1f77bcf86cd799439011' }, body: { deliveryMode: 'Home Delivery' } };
        const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

        await updateOrderDeliveryMode(req, res);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('Cannot change delivery method after dispatch') }));
    });

    test('mapDelhiveryStatusToOrderStatus does not map RTO/RT to In Transit', () => {
        expect(delhiveryService.mapDelhiveryStatusToOrderStatus('RTO', 'RT')).toBeNull();
        expect(delhiveryService.mapDelhiveryStatusToOrderStatus('Return to Origin', '')).toBeNull();
    });

    test('createShipment rejects orders without a valid 10-digit customer phone', async () => {
        await expect(delhiveryService.createShipment({
            _id: '507f1f77bcf86cd799439011',
            totalAmount: 200,
            user: { name: 'Ramesh', mobile: '123' },
            shippingAddress: { zip: '302015', phone: '123' }
        })).rejects.toThrow('10-digit customer mobile number');
    });

    test('startOrderPacking records packer attribution and moves Processing to Ready for Packing', async () => {
        const fakeOrder = {
            _id: '507f1f77bcf86cd799439011',
            status: 'Processing',
            statusHistory: [],
            save: jest.fn().mockResolvedValue(true)
        };
        jest.spyOn(Order, 'findById').mockReturnValueOnce({
            populate: jest.fn().mockResolvedValue(fakeOrder)
        });

        const req = {
            params: { id: '507f1f77bcf86cd799439011' },
            user: { _id: '507f1f77bcf86cd799439099', name: 'Suresh Packer' }
        };
        const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

        await startOrderPacking(req, res);
        expect(fakeOrder.status).toBe('Ready for Packing');
        expect(fakeOrder.packingDetails.startedByName).toBe('Suresh Packer');
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ message: 'Order moved to Ready for Packing' }));
    });
});
