const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const path = require('path');
const fs = require('fs');

class InvoiceService {
    /**
     * Generate MARG-format GST Invoice PDF for Medicine Order
     */
    async generateMedicineInvoice(order, res) {
        const frontendUrl = process.env.FRONTEND_URL || 'https://www.thedharmarth.com';
        const trackUrl = `${frontendUrl.replace(/\/$/, '')}/track/${order._id}`;
        let qrBuffer = null;
        try {
            qrBuffer = await QRCode.toBuffer(trackUrl, { width: 90, margin: 1 });
        } catch (err) {
            console.warn('[InvoiceService] QR generation failed:', err.message);
        }

        return new Promise((resolve, reject) => {
            try {
                const doc = new PDFDocument({ margin: 24, size: 'A4' });
                doc.pipe(res);

                const nirmalaRegularPath = path.join(__dirname, '../assets/fonts/Nirmala.ttf');
                const nirmalaBoldPath = path.join(__dirname, '../assets/fonts/NirmalaB.ttf');
                const unicodeFont = fs.existsSync(nirmalaRegularPath) ? 'Nirmala' : 'Helvetica';
                const unicodeFontBold = fs.existsSync(nirmalaBoldPath) ? 'Nirmala-Bold' : unicodeFont;
                if (unicodeFont === 'Nirmala') doc.registerFont('Nirmala', nirmalaRegularPath);
                if (unicodeFontBold === 'Nirmala-Bold') doc.registerFont('Nirmala-Bold', nirmalaBoldPath);

                const left = 24;
                const right = 571;
                const width = right - left; // 547

                // Outer frame
                doc.lineWidth(0.8).strokeColor('#1e293b');

                // --- 1. TOP HEADER (Left: Clinic Info, Center: QR, Right: Party Details) ---
                const headerTop = 24;
                const headerHeight = 96;
                doc.rect(left, headerTop, width, headerHeight).stroke();

                // Left: Organization details
                doc.fillColor('#1e3a8a').font('Helvetica-Bold').fontSize(9.5)
                    .text('THE DHARMARTH MEDICAL FOUNDATION', left + 6, headerTop + 6, { width: 202 });
                doc.fillColor('#1e3a8a').font('Helvetica').fontSize(8)
                    .text('BAGADIYA MANDIR ROAD, NAYABAZAR', left + 6, headerTop + 26, { width: 202 })
                    .text('SUJANGARH, CHURU', left + 6, headerTop + 38, { width: 202 })
                    .text('Phone : 8306305569', left + 6, headerTop + 50, { width: 202 })
                    .text('Website : WWW.THEDHARMARTH.COM', left + 6, headerTop + 62, { width: 202 });

                // Center: QR Code
                if (qrBuffer) {
                    doc.image(qrBuffer, left + 212, headerTop + 6, { width: 72, height: 72 });
                }

                // Right: Party / Patient details
                const partyX = left + 295;
                const partyName = order.recipientDetails?.patientName || order.user?.name || 'Customer';
                const partyMobile = order.shippingAddress?.phone || order.user?.mobile || '';
                const addrParts = [
                    order.shippingAddress?.street,
                    order.shippingAddress?.city,
                    order.shippingAddress?.state,
                    order.shippingAddress?.zip
                ].filter(Boolean).join(', ');

                doc.fillColor('#0f172a').font(unicodeFontBold).fontSize(10)
                    .text(`PARTY Name : ${partyMobile ? partyMobile + ' ' : ''}${String(partyName).toUpperCase()}`, partyX, headerTop + 6, { width: 242 });
                doc.font(unicodeFont).fontSize(10.5)
                    .text(`Patient Address : ${addrParts || 'N/A'}`, partyX, headerTop + 28, { width: 242 });

                // --- 2. SUB-HEADER BAR (GSTIN/DL | GST INVOICE | Invoice No & Date) ---
                const subTop = headerTop + headerHeight;
                const subHeight = 32;
                doc.rect(left, subTop, width, subHeight).stroke();
                doc.moveTo(left + 175, subTop).lineTo(left + 175, subTop + subHeight).stroke();
                doc.moveTo(left + 355, subTop).lineTo(left + 355, subTop + subHeight).stroke();

                doc.fillColor('#1e3a8a').font('Helvetica').fontSize(8)
                    .text('GSTIN : 08AAMCT5135C1ZD', left + 6, subTop + 5)
                    .text('DL NO 150478/479', left + 6, subTop + 17);

                doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(14)
                    .text('GST INVOICE', left + 175, subTop + 8, { width: 180, align: 'center' });

                const invNo = order.margOrderDetails?.billNo || order.margOrderDetails?.margOrderNo || order._id.toString().slice(-8).toUpperCase();
                const invDate = this.formatDateDDMMYYYY(order.margOrderDetails?.billDate || order.createdAt);
                doc.font('Helvetica').fontSize(8.5)
                    .text(`Invoice No. : ${invNo}`, left + 362, subTop + 6)
                    .text(`Date : ${invDate}`, left + 362, subTop + 18);

                // --- 3. ITEMS TABLE ---
                const tableTop = subTop + subHeight;
                const tableHeaderH = 18;
                const cols = [
                    { key: 'sn', label: 'SN.', w: 22, align: 'left' },
                    { key: 'name', label: 'PRODUCT NAME', w: 145, align: 'left' },
                    { key: 'pack', label: 'PACK', w: 46, align: 'left' },
                    { key: 'batch', label: 'BATCH', w: 56, align: 'left' },
                    { key: 'exp', label: 'EXP.', w: 32, align: 'center' },
                    { key: 'qty', label: 'QTY', w: 32, align: 'right' },
                    { key: 'mrp', label: 'MRP', w: 42, align: 'right' },
                    { key: 'mrpTotal', label: 'Mrp.Total', w: 46, align: 'right' },
                    { key: 'dis', label: 'DIS%', w: 32, align: 'right' },
                    { key: 'sgst', label: 'SGST', w: 28, align: 'right' },
                    { key: 'cgst', label: 'CGST', w: 28, align: 'right' },
                    { key: 'amt', label: 'AMOUNT', w: 38, align: 'right' }
                ];

                // Draw cyan table header
                doc.save();
                doc.rect(left, tableTop, width, tableHeaderH).fill('#cffafe');
                doc.restore();
                doc.rect(left, tableTop, width, tableHeaderH).stroke();

                let cx = left;
                doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(7.5);
                for (const c of cols) {
                    doc.text(c.label, cx + 2, tableTop + 5, { width: c.w - 4, align: c.align });
                    cx += c.w;
                    if (cx < right) {
                        doc.moveTo(cx, tableTop).lineTo(cx, tableTop + tableHeaderH).stroke();
                    }
                }

                // Table body area (fixed height box with vertical dividers like MARG bill)
                const bodyTop = tableTop + tableHeaderH;
                const items = Array.isArray(order.items) ? order.items : [];
                const minBodyHeight = 250;
                const rowHeight = 16;
                const bodyHeight = Math.max(minBodyHeight, items.length * rowHeight + 16);

                doc.rect(left, bodyTop, width, bodyHeight).stroke();
                cx = left;
                for (let i = 0; i < cols.length - 1; i++) {
                    cx += cols[i].w;
                    doc.moveTo(cx, bodyTop).lineTo(cx, bodyTop + bodyHeight).stroke();
                }

                let totalMrpGross = 0;
                let totalDiscountAmt = 0;
                let totalTaxable = 0;
                let totalSgstAmt = 0;
                let totalCgstAmt = 0;

                doc.font('Helvetica').fontSize(7.5).fillColor('#0f172a');
                let ry = bodyTop + 6;

                items.forEach((item, idx) => {
                    const netAmt = Number(item.price) || 0;
                    const disPct = Number(item.discountPercent) || 0;
                    const sgstPct = Number(item.sgstPercent) || 0;
                    const cgstPct = Number(item.cgstPercent) || 0;
                    const packSize = Number(item.margPack) || 1;
                    const strips = Number(item.strips) || 0;
                    const looseTabs = Number(item.looseTabs) || 0;

                    let mrpPerStrip = Number(item.mrpPerStrip) || 0;
                    let grossMrp = 0;
                    if (disPct > 0 && disPct < 100) {
                        grossMrp = netAmt / (1 - disPct / 100);
                    } else if (mrpPerStrip > 0) {
                        const eq = packSize > 1 ? (strips + looseTabs / packSize) : (strips || item.quantity || 1);
                        grossMrp = eq * mrpPerStrip;
                    } else {
                        grossMrp = netAmt;
                    }

                    if (!mrpPerStrip) {
                        const eq = packSize > 1 && (strips > 0 || looseTabs > 0)
                            ? (strips + looseTabs / packSize)
                            : (Number(item.quantity) || 1);
                        mrpPerStrip = eq > 0 ? grossMrp / eq : grossMrp;
                    }

                    const discAmt = Math.max(0, grossMrp - netAmt);
                    totalMrpGross += grossMrp;
                    totalDiscountAmt += discAmt;

                    const totalGstPct = sgstPct + cgstPct;
                    if (totalGstPct > 0 && netAmt > 0) {
                        const taxable = netAmt / (1 + totalGstPct / 100);
                        totalTaxable += taxable;
                        totalSgstAmt += taxable * (sgstPct / 100);
                        totalCgstAmt += taxable * (cgstPct / 100);
                    }

                    const qtyStr = packSize > 1 && (strips > 0 || looseTabs > 0)
                        ? (looseTabs > 0 ? `${strips}:${looseTabs}` : `${strips}`)
                        : String(item.quantity || 1);

                    const expStr = this.formatExpiryShort(item.margExpiry);
                    const packStr = item.margPackName || (packSize > 1 ? `1*${packSize}` : '1');

                    const rowValues = {
                        sn: `${idx + 1}.`,
                        name: String(item.name || '').slice(0, 28),
                        pack: packStr,
                        batch: String(item.margBatch || 'MAIN').slice(0, 11),
                        exp: expStr,
                        qty: qtyStr,
                        mrp: mrpPerStrip.toFixed(2),
                        mrpTotal: grossMrp.toFixed(2),
                        dis: disPct.toFixed(2),
                        sgst: sgstPct.toFixed(2),
                        cgst: cgstPct.toFixed(2),
                        amt: netAmt.toFixed(2)
                    };

                    cx = left;
                    for (const c of cols) {
                        doc.text(rowValues[c.key], cx + 2, ry, { width: c.w - 4, align: c.align, lineBreak: false });
                        cx += c.w;
                    }
                    ry += rowHeight;
                });

                // --- 4. GST SUMMARY BAR ---
                const gstBarTop = bodyTop + bodyHeight;
                const gstBarH = 18;
                doc.rect(left, gstBarTop, width, gstBarH).stroke();

                const gstSummaryText = totalTaxable > 0
                    ? `GST ${totalTaxable.toFixed(2)} = ${totalSgstAmt.toFixed(2)} SGST + ${totalCgstAmt.toFixed(2)} CGST,  ** GET WELL SOON **`
                    : `** GET WELL SOON **`;
                doc.font('Helvetica').fontSize(8).fillColor('#0f172a')
                    .text(gstSummaryText, left + 6, gstBarTop + 5, { width: width - 12 });

                // --- 5. BOTTOM TOTALS & TERMS ---
                const bottomTop = gstBarTop + gstBarH;
                const bottomH = 135;
                doc.rect(left, bottomTop, width, bottomH).stroke();

                // Left: Terms & Conditions + Amount in Words
                doc.font('Helvetica-Bold').fontSize(8.5)
                    .text('Terms & Conditions', left + 6, bottomTop + 6, { underline: true });
                doc.font('Helvetica').fontSize(7.5)
                    .text("Goods once sold will not be taken back or exchanged after 10 day's.", left + 6, bottomTop + 20)
                    .text('Bills not paid due date will attract 24% interest.', left + 6, bottomTop + 31)
                    .text('All disputes subject to SUJANGARH Jurisdiction only.', left + 6, bottomTop + 42)
                    .text('Prescribed Sales Tax declaration will be given.', left + 6, bottomTop + 53);

                doc.font('Helvetica').fontSize(8)
                    .text(`Remark : ${order.paymentDetails?.transactionId ? 'Txn ' + order.paymentDetails.transactionId : ''}`, left + 6, bottomTop + 75);

                const grandTotal = Number(order.totalAmount) || 0;
                const words = this.numberToWordsIndian(Math.round(grandTotal));
                doc.font('Helvetica-Bold').fontSize(8.5)
                    .text(`Rs. ${words} only`, left + 6, bottomTop + 114, { width: 320 });

                // Center-right signature
                doc.font('Helvetica').fontSize(8)
                    .text('For THE DHARMARTH MEDICAL FOUNDATION', left + 200, bottomTop + 55)
                    .text('Authorised Signatory', left + 290, bottomTop + 108);

                // Right: Financial Totals
                const totLabelX = left + 385;
                const totValW = 78;
                const totValX = right - totValW - 6;
                const deliveryCharge = Number(order.financials?.deliveryCharge) || 0;
                const platformFee = Number(order.financials?.platformFee) || 0;

                doc.font('Helvetica-Bold').fontSize(8.5)
                    .text('MRP TOTAL', totLabelX, bottomTop + 6)
                    .text(totalMrpGross.toFixed(2), totValX, bottomTop + 6, { width: totValW, align: 'right' });

                doc.font('Helvetica').fontSize(8.5)
                    .text('Discount', totLabelX, bottomTop + 20)
                    .text(totalDiscountAmt.toFixed(2), totValX, bottomTop + 20, { width: totValW, align: 'right' });

                let nextTotY = bottomTop + 34;
                if (platformFee > 0) {
                    doc.text('Platform Fee', totLabelX, nextTotY)
                        .text(platformFee.toFixed(2), totValX, nextTotY, { width: totValW, align: 'right' });
                    nextTotY += 14;
                }

                doc.text('HOME DELIVERY', totLabelX, nextTotY)
                    .text(deliveryCharge.toFixed(2), totValX, nextTotY, { width: totValW, align: 'right' });

                // Grand Total Box
                doc.moveTo(totLabelX, bottomTop + 98).lineTo(right, bottomTop + 98).stroke();
                doc.font('Helvetica-Bold').fontSize(10.5)
                    .text('GRAND TOTAL', totLabelX, bottomTop + 106)
                    .text(grandTotal.toFixed(2), totValX, bottomTop + 106, { width: totValW, align: 'right' });

                // Footer tagline
                doc.font('Helvetica-Oblique').fontSize(7.5).fillColor('#475569')
                    .text('Your Health. Your Benefits. One QR Scan for healthcare services, insurance options, and government benefits.',
                        left, bottomTop + bottomH + 6, { width, align: 'center' });

                doc.end();
                resolve();
            } catch (error) {
                reject(error);
            }
        });
    }

    formatDateDDMMYYYY(d) {
        const dt = d ? new Date(d) : new Date();
        if (isNaN(dt.getTime())) return '';
        const dd = String(dt.getDate()).padStart(2, '0');
        const mm = String(dt.getMonth() + 1).padStart(2, '0');
        const yyyy = dt.getFullYear();
        return `${dd}-${mm}-${yyyy}`;
    }

    formatExpiryShort(exp) {
        if (!exp) return '-';
        const s = String(exp).trim();
        // YYYY-MM or YYYY-MM-DD
        const iso = s.match(/^(\d{4})-(\d{2})/);
        if (iso) return `${Number(iso[2])}/${iso[1].slice(2)}`;
        // YYYYMMDD
        const compact = s.match(/^(\d{4})(\d{2})(\d{2})$/);
        if (compact) return `${Number(compact[2])}/${compact[1].slice(2)}`;
        return s.slice(0, 7);
    }

    numberToWordsIndian(num) {
        if (!num || num <= 0) return 'Zero';
        const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
            'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
        const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

        const twoDigits = (n) => {
            if (n < 20) return ones[n];
            return tens[Math.floor(n / 10)] + (n % 10 ? ' ' + ones[n % 10] : '');
        };
        const threeDigits = (n) => {
            if (n < 100) return twoDigits(n);
            return ones[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' and ' + twoDigits(n % 100) : '');
        };

        let result = '';
        const crore = Math.floor(num / 10000000);
        num %= 10000000;
        const lakh = Math.floor(num / 100000);
        num %= 100000;
        const thousand = Math.floor(num / 1000);
        num %= 1000;

        if (crore) result += twoDigits(crore) + ' Crore ';
        if (lakh) result += twoDigits(lakh) + ' Lakh ';
        if (thousand) result += twoDigits(thousand) + ' Thousand ';
        if (num) result += threeDigits(num);

        return result.trim();
    }
}

module.exports = new InvoiceService();
