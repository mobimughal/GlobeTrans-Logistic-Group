const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
require("dotenv").config();

const app = express();
const PORT = 3000;

app.use(cors());
app.use(express.json());

// MongoDB connection
mongoose.connect(process.env.MONGODB_URI)
    .then(() => {
        console.log("MongoDB connected successfully!");
    })
    .catch((error) => {
        console.error("MongoDB connection error:", error.message);
    });

// Quote Request Schema
const quoteSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true
    },
    email: {
        type: String,
        required: true
    },
    service: {
        type: String,
        required: true
    },
    details: {
        type: String,
        required: true
    },
    status: {
        type: String,
        enum: ["New", "Contacted", "Converted", "Archived"],
        default: "New"
    },
    createdAt: {
        type: Date,
        default: Date.now
    }
});

// Quote Request Model
const Quote = mongoose.model("Quote", quoteSchema);
// Shipment Schema
const shipmentSchema = new mongoose.Schema({
    trackingNumber: {
        type: String,
        required: true,
        unique: true
    },
    senderName: {
        type: String,
        required: true
    },
    receiverName: {
        type: String,
        required: true
    },
    origin: {
        type: String,
        required: true
    },
    destination: {
        type: String,
        required: true
    },
    status: {
        type: String,
        default: "Pending"
    },
    estimatedDelivery: {
    type: Date,
    default: null
},
    createdAt: {
        type: Date,
        default: Date.now
    }
});

// Shipment Model
const Shipment = mongoose.model("Shipment", shipmentSchema);
// Admin password hash
const adminPasswordHash = bcrypt.hash(
    process.env.ADMIN_PASSWORD || "",
    10
);

// Admin Login API
app.post("/api/admin/login", async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: "Email and password are required."
            });
        }

        const adminEmail = process.env.ADMIN_EMAIL;

        if (
            !adminEmail ||
            email.trim().toLowerCase() !==
            adminEmail.trim().toLowerCase()
        ) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password."
            });
        }

        const passwordHash = await adminPasswordHash;

        const passwordMatch = await bcrypt.compare(
            password,
            passwordHash
        );

        if (!passwordMatch) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password."
            });
        }

        const token = jwt.sign(
            { role: "admin" },
            process.env.JWT_SECRET,
            { expiresIn: "2h" }
        );

        res.json({
            success: true,
            message: "Admin login successful!",
            token: token
        });

    } catch (error) {
        console.error("Admin login error:", error.message);

        res.status(500).json({
            success: false,
            message: "Login failed. Please try again."
        });
    }
});

// Quote Form API
app.post("/api/quote", async (req, res) => {
    try {
        const { name, email, service, details } = req.body;

        if (
            typeof name !== "string" || !name.trim() ||
            typeof email !== "string" || !email.trim() ||
            typeof service !== "string" || !service.trim() ||
            typeof details !== "string" || !details.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Name, email, service, and shipment details are all required."
            });
        }

        const newQuote = new Quote({
            name: name.trim(),
            email: email.trim().toLowerCase(),
            service: service.trim(),
            details: details.trim()
        });

        await newQuote.save();

        res.json({
            success: true,
            message: "Quote request saved successfully!"
        });

    } catch (error) {
        console.error("Quote save error:", error.message);

        res.status(500).json({
            success: false,
            message: "Could not save quote request."
        });
    }
});

// Start server
// Admin authentication middleware
function verifyAdminToken(req, res, next) {
    const authHeader = req.headers.authorization;
    const token = authHeader && authHeader.split(" ")[1];

    if (!token) {
        return res.status(401).json({
            success: false,
            message: "Access denied. Please login."
        });
    }

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        if (decoded.role !== "admin") {
            return res.status(403).json({
                success: false,
                message: "Admin access required."
            });
        }

        next();

    } catch (error) {
        return res.status(401).json({
            success: false,
            message: "Invalid or expired token."
        });
    }
}

// Get all quote requests
app.get("/api/admin/quotes", verifyAdminToken, async (req, res) => {
    try {
        const quotes = await Quote.find().sort({ createdAt: -1 });

        res.json({
            success: true,
            quotes: quotes
        });

    } catch (error) {
        console.error("Get quotes error:", error.message);

        res.status(500).json({
            success: false,
            message: "Unable to fetch quote requests."
        });
    }
});
// Create a new shipment
app.post("/api/admin/shipments", verifyAdminToken, async (req, res) => {
    try {
       const {
    senderName,
    receiverName,
    origin,
    destination,
    status,
    estimatedDelivery
} = req.body;

        if (!senderName || !receiverName || !origin || !destination) {
            return res.status(400).json({
                success: false,
                message: "Please fill in all required shipment details."
            });
        }

        const trackingNumber =
            "GT" + Date.now().toString().slice(-8);

        const newShipment = new Shipment({
            trackingNumber,
            senderName,
            receiverName,
            origin,
            destination,
            status: status || "Pending",
            estimatedDelivery: estimatedDelivery || null
        });

        await newShipment.save();

        res.status(201).json({
            success: true,
            message: "Shipment created successfully!",
            shipment: newShipment
        });

    } catch (error) {
        console.error("Create shipment error:", error.message);

        res.status(500).json({
            success: false,
            message: "Unable to create shipment."
        });
    }
});
// Get all shipments
app.get("/api/admin/shipments", verifyAdminToken, async (req, res) => {
    try {
        const shipments = await Shipment.find().sort({ createdAt: -1 });

        res.json({
            success: true,
            shipments: shipments
        });

    } catch (error) {
        console.error("Get shipments error:", error.message);

        res.status(500).json({
            success: false,
            message: "Unable to fetch shipments."
        });
    }
});
// Update an existing shipment's status
app.patch("/api/admin/shipments/:trackingNumber/status", verifyAdminToken, async (req, res) => {
    try {
        const trackingNumber = String(req.params.trackingNumber || "").trim();
        const allowedStatuses = ["Pending", "Processing", "In Transit", "Delivered"];
        const rawStatus = String(req.body.status || "").trim();
        const status = allowedStatuses.find((s) => s.toLowerCase() === rawStatus.toLowerCase());

        if (!status) {
            return res.status(400).json({
                success: false,
                message: "Invalid shipment status."
            });
        }

        const escaped = trackingNumber.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const shipment = await Shipment.findOneAndUpdate(
            { trackingNumber: { $regex: new RegExp("^" + escaped + "$", "i") } },
            { $set: { status } },
            { returnDocument: "after", runValidators: true }
        );

        if (!shipment) {
            return res.status(404).json({
                success: false,
                message: "Shipment not found."
            });
        }

        res.json({
            success: true,
            message: "Shipment status updated successfully.",
            shipment
        });
    } catch (error) {
        console.error("Update shipment status error:", error.message);
        res.status(500).json({
            success: false,
            message: "Unable to update shipment status."
        });
    }
});

// ================================
// PUBLIC SHIPMENT TRACKING ROUTE
// ================================

app.get('/api/track/:trackingNumber', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
        const trackingNumber = String(
            req.params.trackingNumber || ''
        ).trim();

        if (!trackingNumber) {
            return res.status(400).json({
                success: false,
                message: 'Tracking number is required.'
            });
        }

        const escaped = trackingNumber.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const shipment = await Shipment.findOne({
            trackingNumber: { $regex: new RegExp('^' + escaped + '$', 'i') }
       }).select('trackingNumber status createdAt origin destination estimatedDelivery');

        if (!shipment) {
            return res.status(404).json({
                success: false,
                message: 'Shipment not found. Please check your tracking number.'
            });
        }

        return res.json({
            success: true,
            shipment: {
               trackingNumber: shipment.trackingNumber,
               status: shipment.status,
               createdAt: shipment.createdAt,
               origin: shipment.origin,
               destination: shipment.destination,
               estimatedDelivery: shipment.estimatedDelivery
            }
        });

    } catch (error) {
        console.error('Public tracking error:', error);

        return res.status(500).json({
            success: false,
            message: 'Tracking service is temporarily unavailable.'
        });
    }
});

// Update shipment estimated delivery date
app.patch("/api/admin/shipments/:trackingNumber/delivery", verifyAdminToken, async (req, res) => {
    try {
        const trackingNumber = String(req.params.trackingNumber || "").trim();
        const { estimatedDelivery } = req.body;

        if (!estimatedDelivery) {
            return res.status(400).json({
                success: false,
                message: "Estimated delivery date is required."
            });
        }

        const parsedDate = new Date(estimatedDelivery);
        if (isNaN(parsedDate.getTime())) {
            return res.status(400).json({
                success: false,
                message: "Invalid estimated delivery date."
            });
        }

        const escaped = trackingNumber.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const shipment = await Shipment.findOneAndUpdate(
            { trackingNumber: { $regex: new RegExp("^" + escaped + "$", "i") } },
            { $set: { estimatedDelivery: parsedDate } },
            { returnDocument: "after", runValidators: true }
        );

        if (!shipment) {
            return res.status(404).json({
                success: false,
                message: "Shipment not found."
            });
        }

        res.json({
            success: true,
            message: "Estimated delivery date updated successfully.",
            shipment
        });

    } catch (error) {
        console.error("Update delivery date error:", error.message);

        res.status(500).json({
            success: false,
            message: "Unable to update delivery date."
        });
    }
});

app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
});