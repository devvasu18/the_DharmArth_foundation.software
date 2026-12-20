const BusRoute = require('../models/BusRoute');
const Bus = require('../models/Bus');
const DeliveryAssignment = require('../models/DeliveryAssignment');
const Order = require('../models/Order');

// --- Bus Route Management (Admin) ---

const normalizeStops = (stops = []) => {
    if (!Array.isArray(stops)) return [];
    return stops
        .map(s => {
            if (typeof s === 'string') {
                const name = s.trim();
                return name ? { stopName: name, travelMinutes: 0 } : null;
            }
            if (s && typeof s === 'object') {
                const name = String(s.stopName || s.name || '').trim();
                const mins = Math.max(0, Number(s.travelMinutes ?? s.minutes ?? 0) || 0);
                return name ? { stopName: name, travelMinutes: mins } : null;
            }
            return null;
        })
        .filter(Boolean);
};

exports.createRoute = async (req, res) => {
    try {
        const payload = {
            ...req.body,
            stops: normalizeStops(req.body.stops)
        };
        const route = await BusRoute.create(payload);
        res.status(201).json(route);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

exports.getRoutes = async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page) || 1);
        const limit = Math.max(1, parseInt(req.query.limit) || 100);
        const skip = (page - 1) * limit;

        const total = await BusRoute.countDocuments();
        const rawRoutes = await BusRoute.find().sort({ createdAt: -1 }).skip(skip).limit(limit).lean();
        const routes = rawRoutes.map(r => ({
            ...r,
            stops: normalizeStops(r.stops)
        }));

        res.json({
            routes,
            page,
            totalPages: Math.ceil(total / limit),
            total
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

exports.updateRoute = async (req, res) => {
    try {
        const payload = {
            ...req.body,
            ...(req.body.stops ? { stops: normalizeStops(req.body.stops) } : {})
        };
        const route = await BusRoute.findByIdAndUpdate(req.params.id, payload, { new: true });
        if (!route) return res.status(404).json({ message: 'Route not found' });
        res.json(route);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

exports.deleteRoute = async (req, res) => {
    try {
        const route = await BusRoute.findById(req.params.id);
        if (!route) return res.status(404).json({ message: 'Route not found' });

        // Check if any buses are assigned to this route
        const busesCount = await Bus.countDocuments({ routeId: req.params.id });
        if (busesCount > 0) {
            return res.status(400).json({ message: 'Cannot delete route with assigned buses. Delete buses first.' });
        }

        await BusRoute.findByIdAndDelete(req.params.id);
        res.json({ message: 'Route deleted successfully' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

exports.createBus = async (req, res) => {
    try {
        const bus = await Bus.create(req.body);
        res.status(201).json(bus);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

exports.getBusesByRoute = async (req, res) => {
    try {
        const buses = await Bus.find({ routeId: req.params.routeId });
        res.json(buses);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

exports.updateBus = async (req, res) => {
    try {
        const bus = await Bus.findByIdAndUpdate(req.params.id, req.body, { new: true });
        if (!bus) return res.status(404).json({ message: 'Vehicle not found' });
        res.json(bus);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

exports.deleteBus = async (req, res) => {
    try {
        const bus = await Bus.findById(req.params.id);
        if (!bus) return res.status(404).json({ message: 'Vehicle not found' });

        const activeCount = await DeliveryAssignment.countDocuments({ 
            busId: req.params.id, 
            status: { $in: ['Assigned', 'In Transit'] } 
        });
        if (activeCount > 0) {
            return res.status(400).json({ message: 'Cannot delete vehicle with active assignments' });
        }

        await Bus.findByIdAndDelete(req.params.id);
        res.json({ message: 'Vehicle purged from fleet successfully' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// --- Delivery Assignment (Admin) ---

exports.assignDelivery = async (req, res) => {
    const { orderId, deliveryBoyId, busId, routeId, notes, pickupStoppage, pickupLocation, estimatedArrivalTime, vehicleName, autoStatusDelayMinutes } = req.body;
    try {
        const result = await processAssignment({
            orderId, deliveryBoyId, busId, routeId, notes, pickupStoppage, pickupLocation, estimatedArrivalTime, vehicleName, autoStatusDelayMinutes
        }, true, req.app.get('io'), req.user);
        res.status(201).json(result);
    } catch (error) {
        res.status(400).json({ message: error.message });
    }
};

exports.bulkAssignDelivery = async (req, res) => {
    const { orderIds, deliveryBoyId, busId, routeId, notes, pickupStoppage, pickupLocation, estimatedArrivalTime, vehicleName, autoStatusDelayMinutes } = req.body;
    
    if (!Array.isArray(orderIds) || orderIds.length === 0) {
        return res.status(400).json({ message: 'No orders selected for bulk assignment' });
    }

    try {
        const results = [];
        const errors = [];
        const io = req.app.get('io');

        for (const orderId of orderIds) {
            try {
                const result = await processAssignment({
                    orderId, deliveryBoyId, busId, routeId, notes, pickupStoppage, pickupLocation, estimatedArrivalTime, vehicleName, autoStatusDelayMinutes
                }, false, io, req.user); // Pass false to skip individual delivery-boy WhatsApp notifications
                results.push(result);
            } catch (err) {
                errors.push({ orderId, message: err.message });
            }
        }

        // Send a single WhatsApp notification for the batch to Delivery Boy
        const User = require('../models/User');
        const deliveryBoy = await User.findById(deliveryBoyId);
        if (deliveryBoy && deliveryBoy.mobile && results.length > 0) {
            const bus = await Bus.findById(busId);
            const whatsappService = require('../services/whatsappService');
            await whatsappService.sendDeliveryAssignmentNotification(
                deliveryBoy.mobile,
                deliveryBoy.name,
                vehicleName || bus?.busName || 'Vehicle',
                pickupStoppage,
                {
                    busNumber: bus?.busNumber,
                    dispatchedAt: new Date(),
                    estimatedArrivalTime,
                    busImage: bus?.image,
                    orderCount: results.length
                }
            );
        }

        res.status(200).json({ 
            success: true, 
            assignedCount: results.length,
            errors: errors.length > 0 ? errors : undefined
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// Internal helper for assignment logic
const processAssignment = async (data, sendDeliveryBoyNotification = true, io = null, actor = null) => {
    const { orderId, deliveryBoyId, busId, routeId, notes, pickupStoppage, pickupLocation, estimatedArrivalTime, vehicleName, autoStatusDelayMinutes } = data;
    const { findPartnerForVillage } = require('../utils/busDeliveryHelper');
    const User = require('../models/User');
    const notificationService = require('../services/notificationService');
    
    // 1. Check if Order exists and is paid (or COD)
    const orderQuery = Order.findById(orderId);
    const order = orderQuery && typeof orderQuery.populate === 'function'
        ? await orderQuery.populate('user', 'name mobile email')
        : await orderQuery;
    if (!order) throw new Error(`Order ${orderId} not found`);

    if (order.deliveryMode === 'Home Delivery') {
        throw new Error(`Order ${orderId} is a Door-to-Door (Home Delivery) order and must be dispatched via Delhivery.`);
    }

    const isPaid = order.paymentDetails && ['Completed', 'Partially Paid'].includes(order.paymentDetails.status);
    const isCOD = order.paymentDetails && ['COD', 'PARTNER_COD'].includes(order.paymentDetails.method);

    if (!isPaid && !isCOD) {
        throw new Error(`Order ${orderId} is unpaid`);
    }
    const advBalanceDue = Number(order.advancePaymentDetails?.balanceDue || 0);
    if (order.advancePaymentDetails?.isAdvanceOrder && advBalanceDue > 0 && order.paymentDetails?.method !== 'PARTNER_COD') {
        throw new Error(`Order ${orderId} has pending advance balance (₹${advBalanceDue.toFixed(2)}) and cannot be dispatched until full payment.`);
    }

    // 2. Check if already assigned to an active delivery
    const existingAssignment = await DeliveryAssignment.findOne({ 
        orderId, 
        status: { $in: ['Assigned', 'In Transit'] } 
    });
    if (existingAssignment) {
        throw new Error(`Order ${orderId} is already assigned`);
    }

    const mongoose = require('mongoose');
    const validBusId = busId && mongoose.Types.ObjectId.isValid(String(busId)) ? busId : null;
    const validRouteId = routeId && mongoose.Types.ObjectId.isValid(String(routeId)) ? routeId : null;
    const bus = validBusId ? await Bus.findById(validBusId) : null;
    const route = validRouteId ? await BusRoute.findById(validRouteId) : null;

    const normalizedRouteStops = normalizeStops(route?.stops || []);
    const matchedRouteStop = normalizedRouteStops.find(
        st => st.stopName.toLowerCase() === String(pickupStoppage || '').trim().toLowerCase()
    );
    const stopTravelMins = Number(matchedRouteStop?.travelMinutes) || 0;

    const matchedTiming = bus?.stopTimings?.find(
        st => String(st.stopName || '').trim().toLowerCase() === String(pickupStoppage || '').trim().toLowerCase()
    );
    const resolvedEta = estimatedArrivalTime || matchedTiming?.arrivalTime || (stopTravelMins > 0 ? `${stopTravelMins} mins from bus start` : 'When bus departs');
    const resolvedDeparture = bus?.timing || bus?.stopTimings?.[0]?.departureTime || '';
    const resolvedPickupLoc = pickupLocation || pickupStoppage || order.shippingAddress?.stoppageName || order.shippingAddress?.villageName || '';

    const assignment = await DeliveryAssignment.create({
        orderId,
        deliveryBoyId,
        ...(validBusId ? { busId: validBusId } : {}),
        ...(validRouteId ? { routeId: validRouteId } : {}),
        pickupStoppage,
        stoppageTravelMinutes: stopTravelMins,
        estimatedArrivalTime: resolvedEta,
        busNumber: bus?.busNumber || '',
        vehicleName: vehicleName || bus?.busName || 'Guest Bus',
        driverNumber: bus?.mobileNumber || '',
        notes
    });

    // Backfill partnerShop.partnerId if missing and Scenario A
    let partnerUser = null;
    if (order.busPickupType !== 'Direct Bus' && order.deliveryMode !== 'Home Delivery') {
        if (order.partnerShop?.partnerId) {
            const pQuery = User.findById(order.partnerShop.partnerId);
            const foundPartner = pQuery && typeof pQuery.select === 'function'
                ? await pQuery.select('_id name mobile assignedShopName assignedVillage isDeleted isSuspended')
                : await pQuery;
            if (foundPartner && !foundPartner.isDeleted && !foundPartner.isSuspended) {
                partnerUser = foundPartner;
            }
        }
        if (!partnerUser) {
            const village = order.shippingAddress?.villageName || order.shippingAddress?.city;
            partnerUser = await findPartnerForVillage(village);
            if (partnerUser) {
                order.partnerShop = {
                    ...(order.partnerShop || {}),
                    partnerId: partnerUser._id,
                    shopName: partnerUser.assignedShopName || partnerUser.name || village,
                    location: resolvedPickupLoc || village,
                    partnerMobile: partnerUser.mobile || ''
                };
            } else if (order.busPickupType === 'Partner Shop') {
                order.busPickupType = 'Direct Bus';
            }
        }
    }

    const delayMins = stopTravelMins > 0
        ? stopTravelMins
        : (Number(autoStatusDelayMinutes) >= 5 ? Number(autoStatusDelayMinutes) : 15);

    await Order.findByIdAndUpdate(
        orderId,
        {
            status: 'Assigned to Bus',
            $push: {
                statusHistory: {
                    status: 'Assigned to Bus',
                    note: bus
                        ? `Assigned to ${bus.busName || vehicleName || 'Bus'} (${bus.busNumber || 'N/A'}) - Driver: ${bus.driverName || 'N/A'} (${bus.mobileNumber || 'N/A'})`
                        : `Assigned to Delivery Boy for Guest Bus dispatch (${route?.routeName || 'Route'} → ${resolvedPickupLoc || pickupStoppage || 'Stop'})`
                }
            },
            $set: {
                ...(order.partnerShop ? { partnerShop: order.partnerShop } : {}),
                ...(actor?._id ? {
                    'packingDetails.dispatchedBy': actor._id,
                    'packingDetails.dispatchedByName': actor.name || '',
                    'packingDetails.dispatchedAt': new Date()
                } : {}),
                dispatchDetails: {
                    ...(bus?._id ? { busId: bus._id } : {}),
                    busNumber: bus?.busNumber || 'Pending (Guest Bus)',
                    busName: bus?.busName || vehicleName || 'Guest Bus',
                    vehicleName: vehicleName || bus?.busName || 'Guest Bus',
                    driverName: bus?.driverName || '',
                    conductorNumber: bus?.mobileNumber || '',
                    routeName: route?.routeName || '',
                    busImage: bus?.image || '',
                    pickupStoppage,
                    pickupLocation: resolvedPickupLoc,
                    scheduledDepartureTime: resolvedDeparture,
                    estimatedArrivalTime: resolvedEta,
                    dispatchedAt: new Date(),
                    delayMinutes: 0,
                    autoStatusDelayMinutes: delayMins
                }
            }
        }
    );

    const updatedOrderQuery = Order.findById(orderId);
    const updatedOrder = updatedOrderQuery && typeof updatedOrderQuery.populate === 'function'
        ? await updatedOrderQuery.populate('user', 'name mobile email')
        : order;

    // Notify Delivery Boy & Partner WhatsApp (for single assignment)
    if (sendDeliveryBoyNotification) {
        const whatsappService = require('../services/whatsappService');
        const dispatchMeta = {
            busNumber: bus?.busNumber,
            dispatchedAt: new Date(),
            estimatedArrivalTime: resolvedEta,
            busImage: bus?.image
        };
        const deliveryBoy = await User.findById(deliveryBoyId);
        if (deliveryBoy && deliveryBoy.mobile) {
            await whatsappService.sendDeliveryAssignmentNotification(
                deliveryBoy.mobile,
                deliveryBoy.name,
                vehicleName || bus?.busName || 'Vehicle',
                pickupStoppage,
                dispatchMeta
            );
        }

        if (partnerUser && partnerUser.mobile) {
            await whatsappService.sendDeliveryAssignmentNotification(
                partnerUser.mobile,
                partnerUser.name,
                vehicleName || bus?.busName || 'Vehicle',
                pickupStoppage,
                dispatchMeta
            );
        }
    }

    // Notify Customer (In-App + Push + WhatsApp) & Village Partner (In-App + Push)
    try {
        await notificationService.notifyOrderAssignedToBus(updatedOrder, updatedOrder.user, partnerUser, io, { skipPartnerWhatsapp: sendDeliveryBoyNotification });
    } catch (notifErr) {
        console.error('Failed to notify customer/partner of bus assignment:', notifErr?.message || notifErr);
    }

    return assignment;
};

// --- Delivery Dashboard Data (Admin) ---

exports.getDeliveryBoys = async (req, res) => {
    try {
        const User = require('../models/User');
        const staff = await User.find({
            isDeleted: { $ne: true },
            isSuspended: { $ne: true }
        })
            .populate('roles', 'name')
            .select('name mobile email roles');

        const deliveryBoys = (staff || []).filter(u =>
            Array.isArray(u.roles) && u.roles.some(r => {
                const name = String(r?.name || '').toLowerCase();
                return name.includes('delivery') || name.includes('dispatch');
            })
        );

        res.json(deliveryBoys);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

exports.getUnassignedOrders = async (req, res) => {
    try {
        // Fetch orders that are not delivered/cancelled, and are in 'Ready for Dispatch' status, and are either PAID or COD
        // Exclude Home Delivery (Delhivery) orders from bus/runner assignment queue
        const orders = await Order.find({
            status: 'Ready for Dispatch',
            deliveryMode: { $ne: 'Home Delivery' },
            $or: [
                { 'paymentDetails.status': { $in: ['Completed', 'Partially Paid'] } },
                { 'paymentDetails.method': { $in: ['COD', 'PARTNER_COD'] } }
            ]
        })
        .populate('user', 'name mobile email')
        .sort({ createdAt: -1 });

        // Filter out those already assigned to active deliveries (Not Delivered/Failed)
        const activeAssignments = await DeliveryAssignment.find({
            status: { $in: ['Assigned', 'In Transit'] }
        });
        const assignedOrderIds = activeAssignments.map(a => a.orderId.toString());

        const unassignedOrders = orders.filter(o => !assignedOrderIds.includes(o._id.toString()));

        res.json(unassignedOrders);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// --- Delivery Boy Dashboard ---

exports.getAssignedOrders = async (req, res) => {
    try {
        const assignments = await DeliveryAssignment.find({ 
            deliveryBoyId: req.user._id
        })
        .populate({
            path: 'orderId',
            populate: { path: 'user', select: 'name mobile' }
        })
        .populate('busId')
        .populate('routeId')
        .sort({ updatedAt: -1 });

        res.json(assignments);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// Parse "HH:MM" (24h) or ISO timestamp into a Date
const resolveDepartureDate = (rawStartTime, rawActualDepartureTime) => {
    if (rawActualDepartureTime) {
        const d = new Date(rawActualDepartureTime);
        if (!isNaN(d.getTime())) return d;
    }
    if (rawStartTime && /^\d{1,2}:\d{2}$/.test(String(rawStartTime).trim())) {
        const [hh, mm] = String(rawStartTime).trim().split(':').map(Number);
        const now = new Date();
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0, 0);
        if (!isNaN(d.getTime())) return d;
    }
    return new Date();
};

// Shared helper for completing a runner's handover (either to bus or direct home delivery)
const completeAssignmentHandover = async (assignment, reqUser, payload, io) => {
    const User = require('../models/User');
    const notificationService = require('../services/notificationService');

    const existingOrder = await Order.findById(assignment.orderId);
    const isBusHandover = Boolean(
        assignment.busId ||
        assignment.routeId ||
        (existingOrder && existingOrder.deliveryMode !== 'Home Delivery')
    );

    const departureDate = resolveDepartureDate(payload.startTime, payload.actualDepartureTime);
    let travelMins = Number(assignment.stoppageTravelMinutes) || 0;
    if (!travelMins && assignment.routeId) {
        const routeDoc = await BusRoute.findById(assignment.routeId).lean();
        const matched = normalizeStops(routeDoc?.stops || []).find(
            s => s.stopName.toLowerCase() === String(assignment.pickupStoppage || '').trim().toLowerCase()
        );
        travelMins = Number(matched?.travelMinutes) || 0;
    }
    if (!travelMins) {
        travelMins = Number(existingOrder?.dispatchDetails?.autoStatusDelayMinutes) || 15;
    }

    const etaDate = new Date(departureDate.getTime() + travelMins * 60 * 1000);
    const computedEta = etaDate.toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
        timeZone: 'Asia/Kolkata'
    });
    const computedDepartureLabel = departureDate.toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
        timeZone: 'Asia/Kolkata'
    });

    const cleanBusNumber = String(payload.busNumber || assignment.busNumber || '').trim();
    const cleanBusName = String(payload.busName || payload.vehicleName || assignment.vehicleName || '').trim();
    const cleanDriverName = String(payload.driverName || '').trim();
    const cleanDriverNum = String(payload.driverNumber || assignment.driverNumber || '').trim();

    assignment.deliveredAt = Date.now();
    assignment.handoverImage = payload.handoverImage;
    if (cleanDriverNum) assignment.driverNumber = cleanDriverNum;
    if (cleanBusNumber) assignment.busNumber = cleanBusNumber;
    if (cleanBusName) assignment.vehicleName = cleanBusName;
    assignment.actualDepartureTime = departureDate;
    assignment.estimatedArrivalTime = computedEta;

    const nextOrderStatus = isBusHandover ? 'In Transit' : 'Delivered';
    const busDisplay = cleanBusName ? `${cleanBusName}${cleanBusNumber ? ` (${cleanBusNumber})` : ''}` : (cleanBusNumber || 'Guest Bus');
    const statusNote = isBusHandover
        ? `Handed over to Bus Conductor (${busDisplay}) • Driver: ${cleanDriverNum || 'N/A'} by ${reqUser.name}. Start: ${computedDepartureLabel}, ETA: ${computedEta}`
        : `Delivered by: ${reqUser.name}`;

    const setPayload = {
        'dispatchDetails.actualDepartureTime': departureDate,
        'dispatchDetails.scheduledDepartureTime': computedDepartureLabel,
        'dispatchDetails.estimatedArrivalTime': computedEta,
        'dispatchDetails.autoStatusDelayMinutes': travelMins,
        ...(cleanBusNumber ? { 'dispatchDetails.busNumber': cleanBusNumber } : {}),
        ...(cleanBusName ? { 'dispatchDetails.busName': cleanBusName, 'dispatchDetails.vehicleName': cleanBusName } : {}),
        ...(cleanDriverName ? { 'dispatchDetails.driverName': cleanDriverName } : {}),
        ...(cleanDriverNum ? { 'dispatchDetails.conductorNumber': cleanDriverNum } : {}),
        ...(payload.handoverImage ? { 'dispatchDetails.busImage': payload.handoverImage } : {})
    };

    await Order.findByIdAndUpdate(
        assignment.orderId,
        {
            status: nextOrderStatus,
            $push: { statusHistory: { status: nextOrderStatus, note: statusNote } },
            $set: setPayload
        }
    );

    const updatedOrderQuery = Order.findById(assignment.orderId);
    const updatedOrder = updatedOrderQuery && typeof updatedOrderQuery.populate === 'function'
        ? await updatedOrderQuery.populate('user', 'name mobile email')
        : existingOrder;

    try {
        if (updatedOrder && isBusHandover) {
            let partnerUser = null;
            if (updatedOrder.busPickupType === 'Partner Shop' && updatedOrder.partnerShop?.partnerId) {
                partnerUser = await User.findById(updatedOrder.partnerShop.partnerId).select('_id name mobile');
            } else if (updatedOrder.busPickupType === 'Partner Shop') {
                const { findPartnerForVillage } = require('../utils/busDeliveryHelper');
                const village = updatedOrder.shippingAddress?.villageName || updatedOrder.shippingAddress?.city;
                partnerUser = await findPartnerForVillage(village);
            }
            if (typeof notificationService.notifyOrderInTransitBus === 'function') {
                await notificationService.notifyOrderInTransitBus(updatedOrder, updatedOrder.user, partnerUser, io);
            } else if (updatedOrder.user?.mobile) {
                const whatsappService = require('../services/whatsappService');
                const bus = await Bus.findById(assignment.busId);
                await whatsappService.sendOrderShippedToBusNotification(
                    updatedOrder.user.mobile,
                    updatedOrder.user.name,
                    updatedOrder._id,
                    bus?.busName || 'Express Vehicle',
                    bus?.busNumber || 'N/A'
                );
            }
        } else if (updatedOrder && !isBusHandover && typeof notificationService.notifyOrderDelivered === 'function') {
            await notificationService.notifyOrderDelivered(updatedOrder, updatedOrder.user, io);
        }
    } catch (notifyErr) {
        console.error('Handover Notification Error:', notifyErr);
    }
};

exports.bulkUpdateAssignmentStatus = async (req, res) => {
    const { assignmentIds, status, notes, driverNumber, busNumber, busName, driverName, startTime, actualDepartureTime, handoverImage } = req.body;
    
    if (!Array.isArray(assignmentIds) || assignmentIds.length === 0) {
        return res.status(400).json({ message: 'No assignments selected' });
    }

    try {
        const results = [];
        const errors = [];
        const io = req.app.get('io');

        for (const id of assignmentIds) {
            try {
                const assignment = await DeliveryAssignment.findById(id);
                if (!assignment) throw new Error(`Assignment ${id} not found`);

                // SECURITY: Verify ownership
                if (assignment.deliveryBoyId.toString() !== req.user._id.toString()) {
                    throw new Error(`Not authorized for assignment ${id}`);
                }

                assignment.status = status;
                if (notes) assignment.notes = notes;

                if (status === 'Delivered') {
                    await completeAssignmentHandover(assignment, req.user, { driverNumber, busNumber, busName, driverName, startTime, actualDepartureTime, handoverImage }, io);
                } else if (status === 'In Transit') {
                    await Order.findByIdAndUpdate(assignment.orderId, { 
                        status: 'Out for Delivery',
                        $push: { statusHistory: { status: 'Out for Delivery', note: 'Marked as in transit (Bulk)' } }
                    });
                }

                await assignment.save();
                results.push(assignment);
            } catch (err) {
                errors.push({ id, message: err.message });
            }
        }

        res.json({ 
            success: true, 
            updatedCount: results.length,
            errors: errors.length > 0 ? errors : undefined
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

exports.updateAssignmentStatus = async (req, res) => {
    const { status, notes } = req.body;
    try {
        const assignment = await DeliveryAssignment.findById(req.params.id);
        if (!assignment) return res.status(404).json({ message: 'Assignment not found' });

        // SECURITY: Verify ownership
        if (assignment.deliveryBoyId.toString() !== req.user._id.toString()) {
            return res.status(403).json({ message: 'Not authorized to update this assignment' });
        }

        assignment.status = status;
        if (notes) assignment.notes = notes;
        
        if (status === 'Delivered') {
            await completeAssignmentHandover(assignment, req.user, req.body, req.app.get('io'));
        } else if (status === 'In Transit') {
            await Order.findByIdAndUpdate(assignment.orderId, { 
                status: 'Out for Delivery',
                $push: { statusHistory: { status: 'Out for Delivery', note: 'Marked as in transit' } }
            });
        }

        await assignment.save();
        res.json(assignment);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// --- Bus Schedule Delay / Updates, Reached Destination, and Direct Bus Handover OTP ---

exports.updateBusSchedule = async (req, res) => {
    try {
        const {
            delayMinutes,
            estimatedArrivalTime,
            scheduleNote,
            pickupLocation,
            driverName,
            conductorNumber,
            autoStatusDelayMinutes
        } = req.body;

        const order = await Order.findById(req.params.id).populate('user', 'name mobile email');
        if (!order) return res.status(404).json({ message: 'Order not found' });

        if (!order.dispatchDetails) order.dispatchDetails = {};
        if (delayMinutes !== undefined) order.dispatchDetails.delayMinutes = Number(delayMinutes) || 0;
        if (estimatedArrivalTime !== undefined) order.dispatchDetails.estimatedArrivalTime = estimatedArrivalTime;
        if (scheduleNote !== undefined) order.dispatchDetails.scheduleNote = scheduleNote;
        if (pickupLocation !== undefined) order.dispatchDetails.pickupLocation = pickupLocation;
        if (driverName !== undefined) order.dispatchDetails.driverName = driverName;
        if (conductorNumber !== undefined) order.dispatchDetails.conductorNumber = conductorNumber;
        if (autoStatusDelayMinutes !== undefined && Number(autoStatusDelayMinutes) >= 5) {
            order.dispatchDetails.autoStatusDelayMinutes = Number(autoStatusDelayMinutes);
        }
        order.dispatchDetails.scheduleUpdatedAt = new Date();

        const delayLabel = order.dispatchDetails.delayMinutes > 0 ? `Delay ${order.dispatchDetails.delayMinutes}m. ` : '';
        order.statusHistory.push({
            status: order.status,
            note: `Bus schedule updated: ${delayLabel}ETA ${order.dispatchDetails.estimatedArrivalTime || 'N/A'}. ${scheduleNote || ''}`.trim()
        });

        await order.save();

        const User = require('../models/User');
        const notificationService = require('../services/notificationService');
        const partnerUser = order.partnerShop?.partnerId
            ? await User.findById(order.partnerShop.partnerId).select('_id name mobile')
            : null;
        await notificationService.notifyBusScheduleChanged(order, order.user, partnerUser, req.app.get('io'));

        res.json({ message: 'Bus schedule updated & notifications sent', order });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

exports.markOrderReachedDestination = async (req, res) => {
    try {
        const order = await Order.findById(req.params.id).populate('user', 'name mobile email');
        if (!order) return res.status(404).json({ message: 'Order not found' });

        if (!order.dispatchDetails) order.dispatchDetails = {};

        const isDirect = order.busPickupType === 'Direct Bus';
        const nextStatus = isDirect ? 'Ready for Direct Bus Pickup' : 'Reached Destination';
        order.status = nextStatus;
        order.dispatchDetails.reachedNotifiedAt = new Date();
        order.statusHistory.push({
            status: nextStatus,
            note: isDirect
                ? `Bus arrived at ${order.dispatchDetails.pickupLocation || order.dispatchDetails.pickupStoppage || 'stop'}. Ready for direct customer pickup.`
                : `Bus arrived at ${order.dispatchDetails.pickupLocation || order.dispatchDetails.pickupStoppage || 'destination'}. Awaiting Village Partner collection.`
        });

        await order.save();

        const User = require('../models/User');
        const notificationService = require('../services/notificationService');
        const partnerUser = order.partnerShop?.partnerId
            ? await User.findById(order.partnerShop.partnerId).select('_id name mobile')
            : null;
        await notificationService.notifyOrderReachedOrReady(order, order.user, partnerUser, req.app.get('io'));

        res.json({ message: `Order marked as ${nextStatus}`, order });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

exports.verifyDirectBusHandoverOtp = async (req, res) => {
    try {
        const { cashCollected } = req.body;
        const order = await Order.findById(req.params.id).populate('user', 'name mobile email');
        if (!order) return res.status(404).json({ message: 'Order not found' });

        const balanceDue = Number(order.advancePaymentDetails?.balanceDue) || 0;
        const expectedCod = Number(order.partnerShop?.amountToCollectFromCustomer)
            || (balanceDue > 0 ? balanceDue : (['COD', 'PARTNER_COD'].includes(order.paymentDetails?.method) ? Number(order.totalAmount || 0) : 0));

        order.status = 'Delivered';
        if (cashCollected && expectedCod > 0) {
            if (order.advancePaymentDetails) {
                order.advancePaymentDetails.advanceAmountPaid = Number(((order.advancePaymentDetails.advanceAmountPaid || 0) + expectedCod).toFixed(2));
                order.advancePaymentDetails.balanceDue = 0;
            }
            if (order.paymentDetails) {
                order.paymentDetails.status = 'Completed';
            }
            if (order.partnerShop) {
                order.partnerShop.codCollected = true;
                order.partnerShop.codAmount = expectedCod;
                order.partnerShop.amountToCollectFromCustomer = 0;
            }
        } else if (expectedCod === 0 && order.paymentDetails) {
            order.paymentDetails.status = 'Completed';
        }

        order.statusHistory.push({
            status: 'Delivered',
            note: `Direct bus pickup completed (no OTP required) by ${req.user?.name || 'Admin/Staff'}.${expectedCod > 0 ? ` Cash collected: ₹${cashCollected ? expectedCod : 0}` : ''}`
        });

        await order.save();

        const notificationService = require('../services/notificationService');
        await notificationService.notifyOrderDelivered(order, order.user, req.app.get('io')).catch(() => {});

        res.json({ message: 'Direct bus pickup verified & order marked Delivered!', order });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// --- Smart Route Suggestion Engine ---

exports.suggestRoutes = async (req, res) => {
    const { address, city, state, zip } = req.query;
    try {
        const queryTerms = [address, city, state, zip]
            .filter(term => term && term.trim() !== '')
            .map(term => {
                // Escape regex characters and break into words for max matching
                return term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').split(' ');
            })
            .flat()
            .filter(word => word.length > 2); // Ignore tiny words like "St", "Rd"

        if (queryTerms.length === 0) {
            return res.json([]);
        }

        // Create case-insensitive regex for each significant word
        const regexTerms = queryTerms.map(term => new RegExp(term, 'i'));

        // Match ANY stop in the stops array that contains any of the geographical keywords
        const routes = await BusRoute.find({
            $or: [
                { 'stops.stopName': { $in: regexTerms } },
                { stops: { $in: regexTerms } }
            ]
        });

        // Add scoring logic: How many stops match the user's search query terms?
        const scoredRoutes = routes.map(route => {
            let score = 0;
            const normStops = normalizeStops(route.stops);
            normStops.forEach(stop => {
                regexTerms.forEach(regex => {
                    if (regex.test(stop.stopName)) score++;
                });
            });
            // Convert to regular object to append score
            return { ...route.toObject(), stops: normStops, relevanceScore: score };
        });

        // Sort by highest relevance score
        scoredRoutes.sort((a, b) => b.relevanceScore - a.relevanceScore);

        res.json(scoredRoutes);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// --- Delhivery Door-to-Door Courier Integration ---

exports.checkDelhiveryServiceability = async (req, res) => {
    try {
        const delhiveryService = require('../services/delhiveryService');
        const { pincode, paymentMode, weightGrams } = req.query;
        const serviceability = await delhiveryService.checkServiceability(pincode);

        let estimatedCharge = null;
        let fallbackUsed = false;
        let rateError = null;

        if (serviceability.serviceable) {
            try {
                const rate = await delhiveryService.calculateShippingRate({
                    destinationPin: serviceability.pincode,
                    weightGrams,
                    paymentMode: paymentMode || 'Pre-paid'
                });
                estimatedCharge = rate.charge;
                fallbackUsed = Boolean(rate.fallbackUsed);
            } catch (rErr) {
                rateError = rErr.message;
            }
        }

        res.json({
            ...serviceability,
            estimatedCharge,
            fallbackUsed,
            rateError
        });
    } catch (error) {
        res.status(error.statusCode || 500).json({ message: error.message });
    }
};

exports.createDelhiveryShipment = async (req, res) => {
    try {
        const delhiveryService = require('../services/delhiveryService');
        const notificationService = require('../services/notificationService');
        const order = await Order.findById(req.params.id).populate('user', 'name mobile email');
        if (!order) return res.status(404).json({ message: 'Order not found' });

        if (order.deliveryMode !== 'Home Delivery') {
            return res.status(400).json({ message: 'Delhivery shipment is only for Home Delivery (Door-to-Door) orders.' });
        }

        if (order.delhiveryDetails?.waybill) {
            return res.status(400).json({ message: `Delhivery shipment already created (AWB: ${order.delhiveryDetails.waybill})` });
        }

        const isPaid = order.paymentDetails && ['Completed', 'Partially Paid'].includes(order.paymentDetails.status);
        const isCOD = order.paymentDetails && ['COD', 'PARTNER_COD'].includes(order.paymentDetails.method);
        if (!isPaid && !isCOD) {
            return res.status(400).json({ message: 'Order is unpaid and cannot be manifested.' });
        }
        const balanceDue = Number(order.advancePaymentDetails?.balanceDue || 0);
        if (balanceDue > 0 && order.paymentDetails?.method !== 'PARTNER_COD') {
            return res.status(400).json({
                message: `Full payment required before Delhivery dispatch. Remaining balance due: ₹${balanceDue.toFixed(2)}`
            });
        }

        const shipment = await delhiveryService.createShipment(order, req.body || {});

        order.delhiveryDetails = {
            ...(order.delhiveryDetails || {}),
            waybill: shipment.waybill,
            uploadWbn: shipment.uploadWbn,
            pickupLocation: shipment.pickupLocation,
            environment: shipment.environment,
            shippingCharge: Number(order.financials?.deliveryCharge || 0),
            courierStatus: shipment.courierStatus || 'Manifested',
            courierStatusUpdatedAt: new Date(),
            manifestedAt: new Date()
        };
        order.status = 'In Transit';
        if (!order.packingDetails) order.packingDetails = {};
        order.packingDetails.dispatchedBy = req.user?._id;
        order.packingDetails.dispatchedByName = req.user?.name || 'Staff';
        order.packingDetails.dispatchedAt = new Date();
        order.statusHistory.push({
            status: 'In Transit',
            note: `Dispatched via Delhivery (AWB: ${shipment.waybill}) by ${req.user?.name || 'Staff'}`,
            updatedBy: req.user?._id,
            updatedByName: req.user?.name || 'Staff'
        });

        await order.save();

        if (order.user?._id) {
            const shortId = order._id.toString().slice(-6).toUpperCase();
            await notificationService.notify({
                userId: order.user._id,
                type: 'SYSTEM',
                message: `Your medicine order #${shortId} has been dispatched via Delhivery (AWB: ${shipment.waybill}).`,
                whatsappMessage: `नमस्ते ${order.user.name || ''}, आपका ऑर्डर #${shortId} Delhivery के माध्यम से डिस्पैच हो गया है। AWB: ${shipment.waybill}\nTrack: https://www.delhivery.com/track/package/${shipment.waybill}`,
                referenceId: order._id,
                onModel: 'Order',
                whatsapp: order.shippingAddress?.phone || order.user.mobile,
                io: req.app.get('io')
            }).catch(() => {});
        }

        res.status(201).json({
            message: 'Delhivery shipment created successfully',
            waybill: shipment.waybill,
            order
        });
    } catch (error) {
        res.status(error.statusCode || 500).json({ message: error.message });
    }
};

exports.syncDelhiveryTracking = async (req, res) => {
    try {
        const delhiveryService = require('../services/delhiveryService');
        const notificationService = require('../services/notificationService');
        const order = await Order.findById(req.params.id).populate('user', 'name mobile email');
        if (!order) return res.status(404).json({ message: 'Order not found' });

        // Allow order owner or staff with Delivery Management / Order Management
        const isOwner = order.user && order.user._id && order.user._id.toString() === req.user._id.toString();
        const isStaff = req.user.isAdmin || req.user.isSuperAdmin || (req.user.roles || []).some(r => {
            const rName = String(r?.name || r || '').toLowerCase();
            if (rName.includes('pack') || rName.includes('delivery') || rName.includes('dispatch')) return true;
            return (r.permissions || []).some(p => ['Delivery Management', 'Order Management', 'Packing Station'].includes(p.module));
        });
        if (!isOwner && !isStaff) {
            return res.status(403).json({ message: 'Not authorized to track this order.' });
        }

        const waybill = order.delhiveryDetails?.waybill;
        if (!waybill) {
            return res.status(400).json({ message: 'No Delhivery waybill (AWB) assigned to this order yet.' });
        }

        const result = await delhiveryService.syncOrderDelhiveryStatus(order, {
            io: req.app.get('io'),
            minIntervalMs: 0
        });

        res.json({
            waybill,
            tracking: result.tracking,
            order
        });
    } catch (error) {
        res.status(error.statusCode || 500).json({ message: error.message });
    }
};

exports.getDelhiveryPackingSlip = async (req, res) => {
    try {
        const delhiveryService = require('../services/delhiveryService');
        const order = await Order.findById(req.params.id);
        if (!order) return res.status(404).json({ message: 'Order not found' });

        const waybill = order.delhiveryDetails?.waybill;
        if (!waybill) {
            return res.status(400).json({ message: 'No Delhivery waybill (AWB) found for this order.' });
        }

        const slip = await delhiveryService.getPackingSlip(waybill);
        res.json(slip);
    } catch (error) {
        res.status(error.statusCode || 500).json({ message: error.message });
    }
};
