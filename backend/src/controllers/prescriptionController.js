const Prescription = require('../models/Prescription');
const Order = require('../models/Order');
const Medicine = require('../models/Medicine');
const User = require('../models/User');
const MargErpService = require('../services/margErpService');
const notificationService = require('../services/notificationService');
const { upsertUserSavedAddress, deduplicateAddresses } = require('../utils/addressHelper');

// @desc    Upload Prescription
// @route   POST /api/prescriptions
// @access  Private
exports.uploadPrescription = async (req, res) => {
    try {
        const uploadedFiles = Array.isArray(req.files) && req.files.length > 0
            ? req.files
            : (req.file ? [req.file] : []);
        let imagePaths = uploadedFiles.slice(0, 3).map(f => f.path).filter(Boolean);
        let verifiedItemsToCarry = [];

        if (imagePaths.length === 0 && req.body.reusedPrescriptionId) {
            const pastRx = await Prescription.findById(req.body.reusedPrescriptionId);
            if (pastRx) {
                imagePaths = Array.isArray(pastRx.images) && pastRx.images.length > 0
                    ? pastRx.images.slice(0, 3)
                    : (pastRx.image ? [pastRx.image] : []);
                if (pastRx.verifiedItems && pastRx.verifiedItems.length > 0) {
                    verifiedItemsToCarry = pastRx.verifiedItems;
                }
            }
        }

        if (imagePaths.length === 0) {
            return res.status(400).json({ message: 'Please upload a prescription image' });
        }
        const imagePath = imagePaths[0];

        let userId = req.user ? req.user._id : null;
        let guestInfo = {};

        // If guest upload, handle user creation/lookup
        if (!userId && req.body.guestMobile) {
            let user = await User.findOne({ mobile: req.body.guestMobile });
            if (!user) {
                user = await User.create({
                    name: req.body.guestName || 'Guest User',
                    mobile: req.body.guestMobile,
                    roles: [] // Default guest roles if any
                });
            }
            userId = user._id;
            guestInfo = {
                name: req.body.guestName,
                mobile: req.body.guestMobile
            };
        }

        if (!userId) {
            return res.status(400).json({ message: 'User identification required' });
        }

        let parsedFaqAnswers = [];
        if (req.body.faqAnswers) {
            try {
                parsedFaqAnswers = JSON.parse(req.body.faqAnswers);
            } catch (e) {
                console.error("Failed to parse faqAnswers:", e);
            }
        }

        let parsedShippingAddress = {};
        if (req.body.shippingAddress) {
            try {
                parsedShippingAddress = JSON.parse(req.body.shippingAddress);
            } catch (e) {
                console.error("Failed to parse shippingAddress:", e);
            }
        }

        // Validate Pincode if configured
        if (parsedShippingAddress && parsedShippingAddress.zip) {
            const { getPharmacyConfig, resolveStoppageDeliveryCharge } = require('./settingsController');
            const config = await getPharmacyConfig();
            const fromAccepted = String(config.acceptedPincodes || '').split(',').map(pin => pin.trim()).filter(Boolean);
            const fromMappings = (config.pincodeVillages || []).map(pv => String(pv?.pincode || '').trim()).filter(Boolean);
            const allowedPincodes = fromAccepted.length > 0 ? fromAccepted : fromMappings;
            if (allowedPincodes.length > 0) {
                const userPincode = parsedShippingAddress.zip.trim();
                if (!allowedPincodes.includes(userPincode)) {
                    return res.status(400).json({ 
                        message: `Sorry, we do not deliver to this pin code. Accepted pin codes are: ${allowedPincodes.join(', ')}` 
                    });
                }
            }
        }

        const isRghsTidFlag = req.body.isRghsTid === 'true' || req.body.isRghsTid === true;
        const cleanRghsTidId = String(req.body.rghsTidId || '').replace(/\D/g, '').slice(0, 15);
        if (isRghsTidFlag && !/^\d{15}$/.test(cleanRghsTidId)) {
            return res.status(400).json({ message: 'Please enter a valid 15-digit numeric RGHS TID ID.' });
        }

        const prescription = await Prescription.create({
            user: userId,
            image: imagePath,
            images: imagePaths,
            status: 'Pending',
            notes: req.body.notes,
            courseDays: (req.body.courseDays && Number(req.body.courseDays) > 0) ? Number(req.body.courseDays) : 15,
            needAllMedicines: req.body.needAllMedicines || 'ALL',
            deliveryMode: req.body.deliveryMode || 'Bus / Partner Shop Pickup',
            pickupPreference: req.body.pickupPreference || 'Partner Shop',
            rghsTid: {
                isRghsTid: req.body.isRghsTid === 'true' || req.body.isRghsTid === true,
                tidNumber: String(req.body.rghsTidId || '').trim()
            },
            faqAnswers: parsedFaqAnswers,
            guestName: guestInfo.name,
            guestMobile: guestInfo.mobile,
            pendingShippingAddress: parsedShippingAddress,
            ...(verifiedItemsToCarry.length > 0 ? { verifiedItems: verifiedItemsToCarry } : {})
        });

        // Notify admin
        const io = req.app.get('io');
        const userData = req.user || await User.findById(userId);
        await notificationService.notifyPrescriptionUploadedAdmin(prescription, userData, io);

        res.status(201).json(prescription);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get user's prescriptions
// @route   GET /api/prescriptions/my
// @access  Private
exports.getMyPrescriptions = async (req, res) => {
    try {
        const query = { user: req.user._id };
        
        // If recent=true, filter by last 90 days
        if (req.query.recent === 'true') {
            const ninetyDaysAgo = new Date();
            ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);
            query.createdAt = { $gte: ninetyDaysAgo };
        }

        const prescriptions = await Prescription.find(query)
            .select('-verificationLog')
            .sort({ createdAt: -1 })
            .lean();
        res.json(prescriptions);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get all prescriptions (Admin)
// @route   GET /api/prescriptions
// @access  Private/Admin
exports.getAllPrescriptions = async (req, res) => {
    try {
        const { page = 1, limit = 20, status, search } = req.query;
        const skip = (parseInt(page) - 1) * parseInt(limit);

        const query = {};
        if (status && status !== 'All') {
            query.status = status;
        }

        if (search && String(search).trim()) {
            const rawSearch = String(search).trim();
            const cleanHex = rawSearch.replace(/^#/, '');
            const User = require('../models/User');
            const matchedUsers = await User.find({
                $or: [
                    { name: { $regex: rawSearch, $options: 'i' } },
                    { mobile: { $regex: rawSearch, $options: 'i' } }
                ]
            }).select('_id');
            const userIds = matchedUsers.map(u => u._id);

            const orClauses = [
                { user: { $in: userIds } },
                { guestName: { $regex: rawSearch, $options: 'i' } },
                { guestMobile: { $regex: rawSearch, $options: 'i' } },
                { 'recipientDetails.patientName': { $regex: rawSearch, $options: 'i' } },
                { 'recipientDetails.patientPhone': { $regex: rawSearch, $options: 'i' } }
            ];

            if (/^[0-9a-fA-F]{4,24}$/.test(cleanHex)) {
                if (cleanHex.length === 24) {
                    orClauses.push({ _id: cleanHex });
                } else {
                    orClauses.push({
                        $expr: {
                            $regexMatch: {
                                input: { $toString: '$_id' },
                                regex: cleanHex,
                                options: 'i'
                            }
                        }
                    });
                }
            }

            query.$or = orClauses;
        }

        const total = await Prescription.countDocuments(query);
        const prescriptions = await Prescription.find(query)
            .populate('user', 'name mobile email')
            .populate('doctorConsultation.doctorId', 'name mobile email')
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(parseInt(limit));

        res.json({
            prescriptions,
            page: parseInt(page),
            totalPages: Math.ceil(total / parseInt(limit)),
            total
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Verify Prescription (Admin)
// @route   PATCH /api/prescriptions/:id/verify
// @access  Private/Admin
exports.verifyPrescription = async (req, res) => {
    const { verifiedItems, adminNote, status } = req.body;
    try {
        const prescription = await Prescription.findById(req.params.id);
        if (!prescription) {
            return res.status(404).json({ message: 'Prescription not found' });
        }

        // If status is rejected
        if (status === 'Rejected') {
            prescription.status = 'Rejected';
            prescription.adminNote = adminNote;
            prescription.verificationLog.push({
                status: 'Rejected',
                updatedBy: req.user._id,
                note: adminNote
            });
            await prescription.save();
            return res.json(prescription);
        }

        // If status is Doctor Approval Pending
        const isDocReq = status === 'Doctor Approval Pending' || Boolean(req.body.requiresDoctorConsultation);
        if (isDocReq) {
            const nonEmptyItems = Array.isArray(verifiedItems)
                ? verifiedItems.filter(item => item.medicineName && item.medicineName.trim() !== '')
                : [];
            let itemsToSave = [];
            if (nonEmptyItems.length > 0) {
                const itemsWithStock = await MargErpService.checkStockAndPrice(nonEmptyItems);
                itemsToSave = nonEmptyItems.map(item => {
                    const stockInfo = itemsWithStock.find(si => si.medicineName === item.medicineName);
                    const isAvailable = item.fulfillmentStatus === 'Shortlisted'
                        ? false
                        : (item.isAvailable !== undefined ? Boolean(item.isAvailable) : (stockInfo ? stockInfo.isAvailable : true));
                    return {
                        ...item,
                        isAvailable: item.fulfillmentStatus === 'Shortlisted' ? false : (isAvailable !== false),
                        fulfillmentStatus: item.fulfillmentStatus || 'In Stock'
                    };
                });
            }

            prescription.status = 'Doctor Approval Pending';
            prescription.verifiedItems = itemsToSave;
            prescription.doctorConsultation = {
                required: true,
                status: 'Pending',
                ...(req.body.doctorId ? { doctorId: req.body.doctorId } : {})
            };
            prescription.adminNote = adminNote || 'Doctor permission requested by Pharmacist';
            prescription.verificationLog.push({
                status: 'Doctor Approval Pending',
                updatedBy: req.user._id,
                note: adminNote || 'Sent to Doctor Dashboard for clinical consultation and approval'
            });

            await prescription.save();

            const io = req.app.get('io');
            if (io) {
                io.to('admin_notifications').emit('doctor_consultation_requested', {
                    prescriptionId: prescription._id,
                    patientName: prescription.guestName || (prescription.user && prescription.user.name)
                });
            }

            return res.json(prescription);
        }

        // Check stock via MARG ERP Simulation for each item
        const itemsWithStock = await MargErpService.checkStockAndPrice(verifiedItems);

        // Provisioning Logic: If any item is shortlisted, require user approval
        const hasShortlisted = verifiedItems.some(item => item.fulfillmentStatus === 'Shortlisted');
        
        prescription.verifiedItems = verifiedItems.map(item => {
            const stockInfo = itemsWithStock.find(si => si.medicineName === item.medicineName);
            const isAvailable = item.fulfillmentStatus === 'Shortlisted'
                ? false
                : (item.isAvailable !== undefined ? Boolean(item.isAvailable) : (stockInfo ? stockInfo.isAvailable : true));

            return {
                ...item,
                isAvailable: item.fulfillmentStatus === 'Shortlisted' ? false : (isAvailable !== false),
                fulfillmentStatus: item.fulfillmentStatus || 'In Stock'
            };
        });

        prescription.status = 'Verified';
        prescription.approvalRequired = hasShortlisted;
        prescription.userApproved = !hasShortlisted; // Auto-approved if everything is in stock
        prescription.adminNote = adminNote;
        prescription.verificationLog.push({
            status: 'Verified',
            updatedBy: req.user._id,
            note: hasShortlisted ? 'Provision bill generated with shortlisted items. Waiting for user approval.' : 'Verified items and checked stock. All items in stock.'
        });

        await prescription.save();

        // Notify User
        const populatedPrescription = await Prescription.findById(prescription._id).populate('user');
        if (populatedPrescription && populatedPrescription.user) {
            const io = req.app.get('io');
            if (hasShortlisted) {
                await notificationService.notify({
                    userId: populatedPrescription.user._id,
                    type: 'APPROVAL_REQUIRED',
                    message: 'Your medicine order has some items currently out of stock. Please approve the provision bill to proceed with packing in-stock items.',
                    referenceId: prescription._id,
                    onModel: 'Prescription',
                    io
                });
            } else {
                await notificationService.notifyPrescriptionVerifiedUser(populatedPrescription, populatedPrescription.user, io);
            }
        }

        res.json(prescription);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Approve and Create Order (User)
// @route   POST /api/prescriptions/:id/approve
// @access  Private
exports.approveAndCreateOrder = async (req, res) => {
    const { shippingAddress, paymentMethod } = req.body;
    try {
        const prescription = await Prescription.findById(req.params.id);
        if (!prescription || prescription.status !== 'Verified') {
            return res.status(400).json({ message: 'Invalid or unverified prescription' });
        }

        // For shareable links, we allow skip of ownership check if the prescription is verified.
        // If req.user is missing, it's a guest payment for someone else.

        // Include In Stock + Shortlisted items (matching completeOrder & paymentController)
        const orderItemsList = prescription.verifiedItems.filter(item => 
            item.fulfillmentStatus === 'Shortlisted' || item.isAvailable !== false || Number(item.price) > 0
        );
        if (orderItemsList.length === 0) {
            return res.status(400).json({ message: 'No items are currently available' });
        }

        const orderItems = orderItemsList.map(item => ({
            name: item.medicineName,
            quantity: item.quantity || 1,
            price: item.price,
            dosage: item.dosage,
            frequency: item.frequency,
            time: item.time,
            foodRelation: item.foodRelation,
            intakeMethod: item.intakeMethod,
            margPID: item.margPID ? String(item.margPID) : undefined,
            margPack: item.margPack,
            margPackName: item.margPackName,
            strips: item.strips,
            looseTabs: item.looseTabs,
            mrpPerStrip: item.mrpPerStrip,
            discountPercent: item.discountPercent,
            sgstPercent: item.sgstPercent,
            cgstPercent: item.cgstPercent,
            margBatch: item.margBatch,
            margExpiry: item.margExpiry,
            margBillNo: item.margBillNo,
            fulfillmentStatus: item.fulfillmentStatus === 'Shortlisted' ? 'Shortlisted' : 'Packed'
        }));

        const inStockSubtotal = orderItemsList
            .filter(i => i.fulfillmentStatus !== 'Shortlisted')
            .reduce((acc, item) => acc + (Number(item.price) || 0), 0);
        const shortlistedTotal = orderItemsList
            .filter(i => i.fulfillmentStatus === 'Shortlisted')
            .reduce((acc, item) => acc + (Number(item.price) || 0), 0);
        const hasShortlistedItems = shortlistedTotal > 0 || orderItems.some(i => i.fulfillmentStatus === 'Shortlisted');
        const isRghsTid = Boolean(prescription.rghsTid?.isRghsTid);
        const rawFullSubtotal = inStockSubtotal + shortlistedTotal;
        const shortlistedAdvance = isRghsTid ? 0 : Number((shortlistedTotal * 0.5).toFixed(2));
        const payableSubtotal = isRghsTid ? 0 : (inStockSubtotal + shortlistedAdvance);
        const fullSubtotal = isRghsTid ? 0 : rawFullSubtotal;

        // Financial Calculations
        const { getPharmacyConfig, calculatePlatformFeeAmount, resolveStoppageDeliveryCharge } = require('./settingsController');
        const config = await getPharmacyConfig();

        const gst = 0; // GST is already inclusive in medicine MRP
        
        const effectiveDeliveryMode = req.body.deliveryMode || prescription.deliveryMode || 'Bus / Partner Shop Pickup';
        const effectivePickupPref = req.body.pickupPreference || prescription.pickupPreference || 'Partner Shop';

        let deliveryCharge = 0;
        if (effectiveDeliveryMode === 'Home Delivery') {
            const delhiveryService = require('../services/delhiveryService');
            const destPin = String(shippingAddress?.zip || '').replace(/\D/g, '').slice(0, 6);
            if (destPin.length !== 6) {
                return res.status(400).json({ message: 'A valid 6-digit pincode is required for Door-to-Door (Delhivery) delivery.' });
            }
            try {
                const rate = await delhiveryService.calculateShippingRate({
                    destinationPin: destPin,
                    paymentMode: paymentMethod === 'COD' || paymentMethod === 'PARTNER_COD' ? 'COD' : 'Pre-paid'
                });
                deliveryCharge = Number(rate.charge) || 0;
            } catch (rateErr) {
                return res.status(rateErr.statusCode || 400).json({
                    message: rateErr.message || 'Unable to calculate Delhivery shipping charge for this pincode.'
                });
            }
        } else if (isRghsTid || payableSubtotal > 0) {
            deliveryCharge = resolveStoppageDeliveryCharge(config, shippingAddress, rawFullSubtotal, isRghsTid);
        }

        const platformFee = calculatePlatformFeeAmount(config, payableSubtotal, rawFullSubtotal, isRghsTid, deliveryCharge);

        // For advance orders (non-RGHS), delivery charge is deferred to the 2nd (pending) payment after restock
        const firstPaymentDelivery = (!isRghsTid && hasShortlistedItems) ? 0 : deliveryCharge;
        const totalAmount = Number((fullSubtotal + gst + platformFee + deliveryCharge).toFixed(2));
        const payableTotal = Number((payableSubtotal + gst + platformFee + firstPaymentDelivery).toFixed(2));
        const shortlistedRemaining = isRghsTid ? 0 : Number(Math.max(0, (shortlistedTotal - shortlistedAdvance) + (hasShortlistedItems ? deliveryCharge : 0)).toFixed(2));

        const isPartnerCod = paymentMethod === 'PARTNER_COD';
        const isWallet = paymentMethod === 'Wallet';

        if (isPartnerCod && effectiveDeliveryMode === 'Home Delivery') {
            return res.status(400).json({ message: 'Partner Cash-on-Delivery is only available for Village Partner Shop Pickup, not Door-to-Door (Delhivery) delivery.' });
        }

        if (isPartnerCod) {
            if (config.allowPartnerCod !== true) {
                return res.status(400).json({ message: 'Partner Cash-on-Delivery is currently disabled by admin' });
            }
            const allowedLocs = String(config.partnerCodLocations || '')
                .split(',')
                .map(s => s.trim().toLowerCase())
                .filter(Boolean);
            const shipPin = String(shippingAddress?.zip || '').trim().toLowerCase();
            const shipVillage = String(shippingAddress?.villageName || '').trim().toLowerCase();
            const shipCity = String(shippingAddress?.city || '').trim().toLowerCase();
            const isLocAllowed = allowedLocs.length > 0 && (
                (shipPin && allowedLocs.includes(shipPin)) ||
                (shipVillage && allowedLocs.includes(shipVillage)) ||
                (shipCity && allowedLocs.includes(shipCity))
            );
            if (!isLocAllowed) {
                return res.status(400).json({ message: 'Partner Cash-on-Delivery is not available for your delivery location' });
            }
        }

        let initialOrderStatus = 'Payment Pending';
        let initialPaymentStatus = 'Pending';
        let advanceAmountPaid = 0;
        let balanceDue = totalAmount;

        if (isPartnerCod) {
            initialOrderStatus = 'Ready for Packing';
            initialPaymentStatus = 'Pending';
            advanceAmountPaid = 0;
            balanceDue = totalAmount;
        } else if (isWallet) {
            if (req.user && req.user.walletBalance >= payableTotal) {
                req.user.walletBalance -= payableTotal;
                await req.user.save();
                initialOrderStatus = hasShortlistedItems ? 'Advance Paid' : 'Ready for Packing';
                initialPaymentStatus = hasShortlistedItems && shortlistedRemaining > 0 ? 'Partially Paid' : 'Completed';
                advanceAmountPaid = payableTotal;
                balanceDue = hasShortlistedItems ? shortlistedRemaining : 0;
            } else {
                return res.status(400).json({ message: 'Insufficient wallet balance' });
            }
        }

        if (req.body.pickupPreference && req.body.pickupPreference !== prescription.pickupPreference) {
            prescription.pickupPreference = req.body.pickupPreference;
        }

        const { resolveOrderPartnerAndFinancials } = require('../utils/busDeliveryHelper');
        const { busPickupType, partnerShop } = await resolveOrderPartnerAndFinancials({
            deliveryMode: effectiveDeliveryMode,
            pickupPreference: effectivePickupPref,
            shippingAddress,
            totalAmount,
            paymentMethod: paymentMethod || 'Online',
            balanceDue: isPartnerCod ? totalAmount : (isWallet ? (hasShortlistedItems ? shortlistedRemaining : 0) : totalAmount)
        });

        // The order should always be associated with the prescription owner
        const order = await Order.create({
            user: prescription.user, 
            prescription: prescription._id,
            items: orderItems,
            totalAmount,
            financials: {
                subtotal: fullSubtotal,
                gst,
                platformFee,
                deliveryCharge
            },
            recipientDetails: prescription.recipientDetails || { type: 'Self' },
            courseDays: prescription.courseDays || 15,
            rghsTid: prescription.rghsTid || { isRghsTid: false, tidNumber: '' },
            advancePaymentDetails: {
                isAdvanceOrder: hasShortlistedItems,
                tokenPercentage: 50,
                advanceAmountPaid,
                originalEstimatedTotal: totalAmount,
                balanceDue
            },
            shippingAddress,
            partnerShop,
            paymentDetails: {
                method: paymentMethod || 'Online',
                status: initialPaymentStatus
            },
            status: initialOrderStatus,
            statusHistory: [{
                status: initialOrderStatus,
                note: isPartnerCod
                    ? `Order placed with Partner COD (₹${totalAmount} due on pickup).`
                    : isWallet
                        ? `Paid via Wallet (₹${payableTotal}).`
                        : 'Order created (awaiting online payment).'
            }],
            orderType: 'Medicine',
            orderSource: prescription.orderSource || 'Website',
            deliveryMode: effectiveDeliveryMode,
            busPickupType,
            ...(prescription.doctorConsultation?.required ? {
                doctorConsultation: {
                    required: true,
                    doctorId: prescription.doctorConsultation.doctorId,
                    status: prescription.doctorConsultation.status,
                    decisionNotes: prescription.doctorConsultation.notes || '',
                    consultedAt: prescription.doctorConsultation.decidedAt || undefined
                }
            } : {})
        });

        if (isPartnerCod || isWallet) {
            try {
                const io = req.app.get('io');
                const uQuery = User.findById(prescription.user);
                const orderUser = uQuery && typeof uQuery.select === 'function'
                    ? await uQuery.select('name mobile email')
                    : await uQuery;
                await notificationService.notifyOrderPaymentConfirmed(order, orderUser, io);
                await notificationService.notifyOrderPaidAdmin(order, orderUser, io);
            } catch (notifyErr) {
                console.error('Order confirmation notification failed:', notifyErr?.message || notifyErr);
            }
        }

        // Mutate prescription state to prevent overlapping checkout duplication
        prescription.status = 'Ordered';
        prescription.verificationLog.push({
            status: 'Ordered',
            updatedBy: req.user?._id || prescription.user,
            note: 'Converted to formal Order'
        });
        await prescription.save();

        // -------------------------------------------------------------
        // NEW: Address Management Logic
        // -------------------------------------------------------------
        if (req.user && req.user._id && shippingAddress) {
            const user = await User.findById(req.user._id);
            if (user) {
                // Check if this specific address (by ID or fields) already exists
                const existingAddrIndex = user.savedAddresses.findIndex(addr => 
                    (shippingAddress._id && addr._id.toString() === shippingAddress._id) ||
                    (addr.street === shippingAddress.street && addr.zip === shippingAddress.zip)
                );

                if (existingAddrIndex > -1) {
                    // Update existing if fields changed
                    user.savedAddresses[existingAddrIndex].street = shippingAddress.street;
                    user.savedAddresses[existingAddrIndex].city = shippingAddress.city;
                    user.savedAddresses[existingAddrIndex].state = shippingAddress.state;
                    user.savedAddresses[existingAddrIndex].zip = shippingAddress.zip;
                    user.savedAddresses[existingAddrIndex].phone = shippingAddress.phone;
                    user.savedAddresses[existingAddrIndex].altPhone = shippingAddress.altPhone;
                    user.savedAddresses[existingAddrIndex].updatedAt = Date.now();
                } else {
                    // Save as new address
                    user.savedAddresses.push({
                        street: shippingAddress.street,
                        city: shippingAddress.city,
                        state: shippingAddress.state,
                        zip: shippingAddress.zip,
                        phone: shippingAddress.phone,
                        altPhone: shippingAddress.altPhone
                    });
                }
                await user.save();
            }
        }
        // -------------------------------------------------------------

        // Deduct MongoDB stock and push order to MARG ERP when payment is completed or Partner COD is confirmed for packing
        if (initialPaymentStatus === 'Completed' || isPartnerCod) {
            MargErpService.deductMongoStockAndPushToMarg(order).catch(err => {
                console.error(`[MARG ERP] Order stock/push failed for order ${order._id}:`, err?.message || err);
            });
        }

        // Notify user and admin
        try {
            const io = req.app.get('io');
            const orderUser = await User.findById(prescription.user);
            if (orderUser) {
                const lang = await notificationService.resolveUserLanguage(orderUser, orderUser.mobile);
                const shortId = order._id.toString().slice(-6).toUpperCase();
                await notificationService.notify({
                    userId: orderUser._id,
                    type: 'SYSTEM',
                    message: notificationService.pickLang(
                        lang,
                        `आपका दवाई ऑर्डर #${shortId} सफलतापूर्वक दर्ज हो गया है (${paymentMethod || 'Online'})।`,
                        `Your medicine order #${shortId} has been placed (${paymentMethod || 'Online'}).`
                    ),
                    referenceId: prescription._id,
                    onModel: 'Prescription',
                    io
                });
                await notificationService.notify({
                    userId: null,
                    type: 'ORDER_PAID',
                    message: `New ${paymentMethod || 'Online'} medicine order #${order._id.toString().slice(-6).toUpperCase()} placed by ${orderUser.name || 'Customer'}.`,
                    referenceId: order._id,
                    onModel: 'Order',
                    io
                });
            }
        } catch (notifErr) {
            console.error('Order notification error:', notifErr);
        }

        res.status(201).json(order);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};
// @desc    User Approves Provision Bill
// @route   POST /api/prescriptions/:id/approve-provision
// @access  Private
exports.approveProvisionBill = async (req, res) => {
    try {
        const prescription = await Prescription.findById(req.params.id);
        if (!prescription) return res.status(404).json({ message: 'Prescription not found' });
        
        prescription.userApproved = true;
        prescription.verificationLog.push({
            status: 'Verified',
            updatedBy: req.user?._id || prescription.user,
            note: 'User approved the provision bill (including shortlisted items).'
        });
        
        await prescription.save();
        res.json({ success: true, message: 'Provision bill approved successfully' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get public prescription for checkout
// @route   GET /api/prescriptions/:id/public
// @access  Public
exports.getPublicPrescription = async (req, res) => {
    try {
        const prescription = await Prescription.findById(req.params.id)
            .populate('user', 'name mobile savedAddresses');
        
        if (!prescription) {
            return res.status(404).json({ message: 'Prescription not found' });
        }

        // Only allow viewing if it is Verified or Ordered
        if (prescription.status !== 'Verified' && prescription.status !== 'Ordered') {
            return res.status(403).json({ message: 'This prescription is not available for public viewing' });
        }

        const response = prescription.toObject();

        if (prescription.status === 'Ordered') {
            const order = await Order.findOne({ prescription: prescription._id }).sort({ createdAt: -1 });
            if (order) {
                response.orderId = order._id;
                response.totalPaid = order.totalAmount;
            }
        }

        res.json(response);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};
// @desc    Re-submit an existing prescription as a new request
// @route   POST /api/prescriptions/:id/re-submit
// @access  Private
exports.reSubmitPrescription = async (req, res) => {
    try {
        const oldPrescription = await Prescription.findById(req.params.id);
        if (!oldPrescription) {
            return res.status(404).json({ message: 'Original prescription not found' });
        }

        const ownerUserId = req.user?._id || oldPrescription.user;
        if (!ownerUserId) {
            return res.status(400).json({ message: 'User identification required for re-order' });
        }

        // Create a new record using the same image and user
        const newPrescription = await Prescription.create({
            user: ownerUserId,
            guestName: oldPrescription.guestName,
            guestMobile: oldPrescription.guestMobile,
            pendingShippingAddress: oldPrescription.pendingShippingAddress,
            courseDays: oldPrescription.courseDays || 15,
            needAllMedicines: oldPrescription.needAllMedicines || 'ALL',
            deliveryMode: oldPrescription.deliveryMode || 'Bus / Partner Shop Pickup',
            image: oldPrescription.image,
            status: 'Pending',
            notes: `Re-order request from previous prescription #${oldPrescription._id.toString().slice(-6)}.`,
            // Carry over verified items to help the pharmacist, but they will need to re-verify stock
            verifiedItems: oldPrescription.verifiedItems
        });

        // Notify admin
        const io = req.app.get('io');
        const user = await User.findById(ownerUserId);
        await notificationService.notifyPrescriptionUploadedAdmin(newPrescription, user, io);

        res.status(201).json(newPrescription);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};
// @desc    Get guest prescriptions history
// @route   GET /api/prescriptions/guest-history/:mobile
// @access  Public
exports.getGuestHistory = async (req, res) => {
    try {
        const { mobile } = req.params;
        const user = await User.findOne({ mobile });

        if (!user) {
            return res.json([]);
        }


        const prescriptions = await Prescription.find({ user: user._id })
            .sort({ createdAt: -1 });
        
        res.json(prescriptions);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Create medicine order manually (Admin)
// @route   POST /api/prescriptions/admin-create
// @access  Private/Admin
exports.createAdminOrder = async (req, res) => {
    try {
        const { userMobile, userName, shippingAddress, verifiedItems, adminNote, requiresDoctorConsultation, doctorId, recipientDetails, courseDays } = req.body;

        if (!userMobile) {
            return res.status(400).json({ message: 'User mobile number is required' });
        }

        if (!shippingAddress || !shippingAddress.street || !shippingAddress.city || !shippingAddress.state || !shippingAddress.zip) {
            return res.status(400).json({ message: 'Complete shipping address is required' });
        }

        if (!verifiedItems || !Array.isArray(verifiedItems) || verifiedItems.length === 0) {
            return res.status(400).json({ message: 'At least one medicine item is required' });
        }

        // Validate Pincode
        if (shippingAddress && shippingAddress.zip) {
            const { getPharmacyConfig, resolveStoppageDeliveryCharge } = require('./settingsController');
            const config = await getPharmacyConfig();
            if (config.acceptedPincodes && config.acceptedPincodes.trim() !== '') {
                const allowedPincodes = config.acceptedPincodes.split(',').map(pin => pin.trim());
                const userPincode = shippingAddress.zip.trim();
                if (!allowedPincodes.includes(userPincode)) {
                    const villages = config.serviceableVillages || "छापर, सांडवा, बीदासर";
                    const defaultNotice = `इस शहर/गाँव में अभी सेवा उपलब्ध नहीं है, शीघ्र ही सेवा शुरू होगी, अभी यह सेवा ${villages} के लिए उपलब्ध है`;
                    return res.status(400).json({ 
                        message: config.unserviceableNotice || defaultNotice 
                    });
                }
            }
        }

        // Look up or create guest user
        let user = await User.findOne({ mobile: userMobile });
        if (!user) {
            user = await User.create({
                name: userName || 'Guest User',
                mobile: userMobile,
                roles: []
            });
        }

        // Save/update this delivery address in user's savedAddresses in DB
        upsertUserSavedAddress(user, shippingAddress, userMobile);
        await user.save();

        const isDocReq = Boolean(requiresDoctorConsultation);
        const isRghsTidFlag = req.body.isRghsTid === 'true' || req.body.isRghsTid === true;
        const cleanRghsTidId = String(req.body.rghsTidId || '').replace(/\D/g, '').slice(0, 15);
        if (isRghsTidFlag && !/^\d{15}$/.test(cleanRghsTidId)) {
            return res.status(400).json({ message: 'Please enter a valid 15-digit numeric RGHS TID ID.' });
        }

        const prescription = await Prescription.create({
            user: user._id,
            guestName: userName || user.name,
            guestMobile: userMobile,
            status: isDocReq ? 'Doctor Approval Pending' : 'Verified',
            userApproved: true,
            approvalRequired: false,
            recipientDetails: recipientDetails || { type: 'Self' },
            courseDays: Number(courseDays) || 15,
            orderSource: 'Phone Call Intake',
            doctorConsultation: {
                required: isDocReq,
                status: isDocReq ? 'Pending' : 'Not Required',
                ...(isDocReq && doctorId ? { doctorId } : {})
            },
            verifiedItems: verifiedItems.map(item => ({
                ...item,
                isAvailable: true,
                fulfillmentStatus: item.fulfillmentStatus || 'In Stock'
            })),
            pendingShippingAddress: {
                ...shippingAddress,
                phone: shippingAddress.phone || userMobile
            },
            adminNote: adminNote || (isDocReq ? 'Doctor permission requested by Pharmacist' : 'Order manually created by Medical/Admin')
        });

        // Add verification log
        prescription.verificationLog.push({
            status: isDocReq ? 'Doctor Approval Pending' : 'Verified',
            updatedBy: req.user._id,
            note: isDocReq
                ? 'Sent to Doctor Dashboard for clinical consultation and approval'
                : 'Order manually generated by Medical/Admin'
        });
        await prescription.save();

        // Notify customer with checkout link ONLY when already Verified; otherwise alert Doctor Dashboard
        try {
            const io = req.app.get('io');
            if (isDocReq) {
                if (io) {
                    io.to('admin_notifications').emit('doctor_consultation_requested', {
                        prescriptionId: prescription._id,
                        patientName: userName || user.name
                    });
                }
            } else {
                const populatedPrescription = await Prescription.findById(prescription._id).populate('user');
                if (populatedPrescription && populatedPrescription.user) {
                    await notificationService.notifyPrescriptionVerifiedUser(populatedPrescription, populatedPrescription.user, io);
                }
            }
        } catch (notifErr) {
            console.error('Failed to send notification:', notifErr);
        }

        res.status(201).json(prescription);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Admin lookup user by mobile
// @route   GET /api/prescriptions/user-lookup/:mobile
// @access  Private/Admin
exports.adminLookupUser = async (req, res) => {
    try {
        const { mobile } = req.params;
        const user = await User.findOne({ mobile }).select('name password savedAddresses');

        // Collect addresses from User.savedAddresses, plus any from Prescriptions & Orders for this mobile
        const userSaved = user && Array.isArray(user.savedAddresses)
            ? [...user.savedAddresses].sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0))
            : [];

        const rxQuery = user
            ? { $or: [{ user: user._id }, { guestMobile: mobile }] }
            : { guestMobile: mobile };
        const recentRx = await Prescription.find({
            ...rxQuery,
            'pendingShippingAddress.street': { $exists: true, $ne: '' }
        })
            .select('pendingShippingAddress guestName createdAt')
            .sort({ createdAt: -1 })
            .limit(10)
            .lean();

        const orderQuery = user
            ? { $or: [{ user: user._id }, { 'shippingAddress.phone': mobile }] }
            : { 'shippingAddress.phone': mobile };
        const recentOrders = await Order.find({
            ...orderQuery,
            'shippingAddress.street': { $exists: true, $ne: '' }
        })
            .select('shippingAddress createdAt')
            .sort({ createdAt: -1 })
            .limit(10)
            .lean();

        const rxAddresses = recentRx.map((r) => ({
            ...r.pendingShippingAddress,
            updatedAt: r.createdAt
        }));
        const orderAddresses = recentOrders.map((o) => ({
            ...o.shippingAddress,
            updatedAt: o.createdAt
        }));

        const savedAddresses = deduplicateAddresses([
            ...userSaved,
            ...rxAddresses,
            ...orderAddresses
        ]);

        if (!user && savedAddresses.length === 0) {
            return res.status(404).json({ message: 'User not found' });
        }

        const fallbackName = recentRx.find((r) => r.guestName)?.guestName || '';
        res.json({
            name: user ? user.name : fallbackName,
            isRegistered: !!(user && user.password),
            savedAddresses
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};


