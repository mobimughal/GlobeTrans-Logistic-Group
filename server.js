const express = require("express");
const cors = require("cors");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const os = require("os");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
require("dotenv").config();

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString("hex");

app.set("trust proxy", 1);

app.use(cors({
    origin: function (origin, callback) {
        if (!origin) return callback(null, true);
        callback(null, origin);
    },
    credentials: true
}));
app.use(express.json());

// MongoDB connection (fail fast if offline, fall back to persistent local store)
mongoose.set("bufferCommands", false);
if (process.env.MONGODB_URI) {
    mongoose.connect(process.env.MONGODB_URI)
        .then(() => {
            console.log("MongoDB connected successfully!");
        })
        .catch((error) => {
            console.warn("MongoDB not connected — using local file store fallback:", error.message);
        });
} else {
    console.warn("MONGODB_URI not configured — using local file store fallback.");
}

function isDbReady() {
    return mongoose.connection.readyState === 1;
}

// Persistent local store used only when MongoDB is unavailable
const FALLBACK_STORE_PATH = path.join(os.tmpdir(), "globetrans-store.json");

function readFallbackStore() {
    try {
        if (fs.existsSync(FALLBACK_STORE_PATH)) {
            const raw = fs.readFileSync(FALLBACK_STORE_PATH, "utf8");
            const parsed = JSON.parse(raw);
            return {
                quotes: Array.isArray(parsed.quotes) ? parsed.quotes : [],
                shipments: Array.isArray(parsed.shipments) ? parsed.shipments : [],
                clients: Array.isArray(parsed.clients) ? parsed.clients : []
            };
        }
    } catch (err) {
        console.warn("Could not read fallback store:", err.message);
    }
    return { quotes: [], shipments: [], clients: [] };
}

function writeFallbackStore(store) {
    try {
        fs.writeFileSync(FALLBACK_STORE_PATH, JSON.stringify(store, null, 2), "utf8");
    } catch (err) {
        console.warn("Could not write fallback store:", err.message);
    }
}

function escapeRegex(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function asNonEmptyString(value) {
    if (typeof value !== "string") return "";
    return value.trim();
}

const ALLOWED_STATUSES = ["Pending", "Processing", "In Transit", "Delivered"];
const ALLOWED_QUOTE_STATUSES = ["New", "Contacted", "Converted", "Archived"];

function normalizeStatus(rawStatus) {
    const cleaned = asNonEmptyString(String(rawStatus || "")).toLowerCase();
    return ALLOWED_STATUSES.find((s) => s.toLowerCase() === cleaned) || null;
}

function normalizeQuoteStatus(rawStatus) {
    const cleaned = asNonEmptyString(String(rawStatus || "")).toLowerCase();
    return ALLOWED_QUOTE_STATUSES.find((s) => s.toLowerCase() === cleaned) || null;
}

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
        enum: ALLOWED_QUOTE_STATUSES,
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
        enum: ALLOWED_STATUSES,
        default: "Pending"
    },
    estimatedDelivery: {
        type: Date,
        default: null
    },
    clientEmail: {
        type: String,
        default: ""
    },
    quoteId: {
        type: String,
        default: ""
    },
    createdAt: {
        type: Date,
        default: Date.now
    }
});

// Shipment Model
const Shipment = mongoose.model("Shipment", shipmentSchema);

// Client Portal Schema
const clientSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true
    },
    email: {
        type: String,
        required: true,
        unique: true,
        lowercase: true
    },
    company: {
        type: String,
        default: ""
    },
    passwordHash: {
        type: String,
        required: true
    },
    savedTrackingNumbers: {
        type: [String],
        default: []
    },
    createdAt: {
        type: Date,
        default: Date.now
    }
});

const Client = mongoose.model("Client", clientSchema);

// Admin password hash
const adminPasswordHash = bcrypt.hash(
    process.env.ADMIN_PASSWORD || "",
    10
);

// Admin Login API
app.post("/api/admin/login", async (req, res) => {
    try {
        const email = asNonEmptyString(req.body?.email);
        const password = typeof req.body?.password === "string" ? req.body.password : "";

        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: "Email and password are required."
            });
        }

        const adminEmail = process.env.ADMIN_EMAIL;
        const adminPassword = process.env.ADMIN_PASSWORD;

        if (!adminEmail || !adminPassword) {
            return res.status(503).json({
                success: false,
                message: "Admin credentials are not configured on the server."
            });
        }

        if (email.toLowerCase() !== adminEmail.trim().toLowerCase()) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password."
            });
        }

        const passwordHash = await adminPasswordHash;
        const passwordMatch = await bcrypt.compare(password, passwordHash);

        if (!passwordMatch) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password."
            });
        }

        const token = jwt.sign(
            { role: "admin" },
            JWT_SECRET,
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
        const name = asNonEmptyString(req.body?.name);
        const email = asNonEmptyString(req.body?.email).toLowerCase();
        const service = asNonEmptyString(req.body?.service);
        const details = asNonEmptyString(req.body?.details);

        if (!name || !email || !service || !details) {
            return res.status(400).json({
                success: false,
                message: "Name, email, service, and shipment details are all required."
            });
        }

        if (!isDbReady()) {
            const store = readFallbackStore();
            const newQuote = {
                _id: "quote-" + Date.now(),
                name,
                email,
                service,
                details,
                status: "New",
                createdAt: new Date().toISOString()
            };
            store.quotes.unshift(newQuote);
            writeFallbackStore(store);

            return res.json({
                success: true,
                message: "Quote request saved successfully!"
            });
        }

        const newQuote = new Quote({
            name,
            email,
            service,
            details,
            status: "New"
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
        const decoded = jwt.verify(token, JWT_SECRET);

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

function parseCookies(req) {
    const header = req.headers.cookie;
    const cookies = {};
    if (!header || typeof header !== "string") return cookies;
    header.split(";").forEach((part) => {
        const eqIdx = part.indexOf("=");
        if (eqIdx === -1) return;
        const key = part.slice(0, eqIdx).trim();
        const val = part.slice(eqIdx + 1).trim();
        if (key) {
            try {
                cookies[key] = decodeURIComponent(val);
            } catch {
                cookies[key] = val;
            }
        }
    });
    return cookies;
}

function isHttpsRequest(req) {
    const proto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase();
    return Boolean(req.secure || proto === "https");
}

function setClientSessionCookie(req, res, token) {
    const encoded = encodeURIComponent(token);
    const maxAge = 7 * 24 * 60 * 60;
    if (isHttpsRequest(req)) {
        res.setHeader(
            "Set-Cookie",
            `gt_client_session=${encoded}; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=${maxAge}`
        );
    } else {
        res.setHeader(
            "Set-Cookie",
            `gt_client_session=${encoded}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}`
        );
    }
}

function clearClientSessionCookie(req, res) {
    if (isHttpsRequest(req)) {
        res.setHeader(
            "Set-Cookie",
            "gt_client_session=; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=0"
        );
    } else {
        res.setHeader(
            "Set-Cookie",
            "gt_client_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0"
        );
    }
}

function verifySameOriginOrCsrfHeader(req) {
    const origin = req.headers.origin;
    const forwardedHost = String(req.headers["x-forwarded-host"] || req.headers.host || "")
        .split(",")[0]
        .trim()
        .toLowerCase();

    if (origin) {
        try {
            const originHost = new URL(origin).host.toLowerCase();
            if (!forwardedHost || originHost !== forwardedHost) {
                return false;
            }
        } catch {
            return false;
        }
    }

    const hasCustomHeader = String(req.headers["x-requested-with"] || "").toLowerCase() === "xmlhttprequest";
    return Boolean(origin || hasCustomHeader);
}

// Client authentication middleware (supports Bearer header or HttpOnly session cookie)
function verifyClientToken(req, res, next) {
    const authHeader = req.headers.authorization;
    const bearerToken = authHeader && authHeader.split(" ")[1];
    const cookies = parseCookies(req);
    const cookieToken = cookies.gt_client_session;
    const token = bearerToken || cookieToken;

    if (!token) {
        return res.status(401).json({
            success: false,
            message: "Please sign in to access the Client Portal."
        });
    }

    // CSRF protection for cookie-authenticated state-changing routes
    if (!bearerToken && cookieToken && ["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
        if (!verifySameOriginOrCsrfHeader(req)) {
            return res.status(403).json({
                success: false,
                message: "Forbidden cross-origin request."
            });
        }
    }

    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        if (decoded.role !== "client" || !decoded.email) {
            return res.status(403).json({
                success: false,
                message: "Client access required."
            });
        }
        req.client = decoded;
        next();
    } catch (error) {
        clearClientSessionCookie(req, res);
        return res.status(401).json({
            success: false,
            message: "Session expired. Please sign in again."
        });
    }
}

// ================================
// CLIENT PORTAL ROUTES
// ================================

app.post("/api/client/register", async (req, res) => {
    try {
        const name = asNonEmptyString(req.body?.name);
        const email = asNonEmptyString(req.body?.email).toLowerCase();
        const company = asNonEmptyString(req.body?.company);
        const password = typeof req.body?.password === "string" ? req.body.password : "";

        if (!name || !email || password.length < 6) {
            return res.status(400).json({
                success: false,
                message: "Name, valid email, and a password of at least 6 characters are required."
            });
        }

        const passwordHash = await bcrypt.hash(password, 10);

        if (!isDbReady()) {
            const store = readFallbackStore();
            const exists = store.clients.some((c) => c.email === email);
            if (exists) {
                return res.status(409).json({
                    success: false,
                    message: "An account with this email already exists. Please sign in."
                });
            }

            const client = {
                _id: "client-" + Date.now(),
                name,
                email,
                company,
                passwordHash,
                savedTrackingNumbers: [],
                createdAt: new Date().toISOString()
            };
            store.clients.push(client);
            writeFallbackStore(store);

            const token = jwt.sign(
                { role: "client", clientId: client._id, email: client.email, name: client.name },
                JWT_SECRET,
                { expiresIn: "7d" }
            );
            setClientSessionCookie(req, res, token);

            return res.status(201).json({
                success: true,
                client: { name: client.name, email: client.email, company: client.company }
            });
        }

        const existing = await Client.findOne({ email });
        if (existing) {
            return res.status(409).json({
                success: false,
                message: "An account with this email already exists. Please sign in."
            });
        }

        const created = await Client.create({
            name,
            email,
            company,
            passwordHash,
            savedTrackingNumbers: []
        });

        const token = jwt.sign(
            { role: "client", clientId: String(created._id), email: created.email, name: created.name },
            JWT_SECRET,
            { expiresIn: "7d" }
        );
        setClientSessionCookie(req, res, token);

        res.status(201).json({
            success: true,
            client: { name: created.name, email: created.email, company: created.company }
        });
    } catch (error) {
        console.error("Client register error:", error.message);
        res.status(500).json({
            success: false,
            message: "Unable to create client account."
        });
    }
});

app.post("/api/client/login", async (req, res) => {
    try {
        const email = asNonEmptyString(req.body?.email).toLowerCase();
        const password = typeof req.body?.password === "string" ? req.body.password : "";

        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: "Email and password are required."
            });
        }

        if (!isDbReady()) {
            const store = readFallbackStore();
            const client = store.clients.find((c) => c.email === email);
            if (!client) {
                return res.status(401).json({
                    success: false,
                    message: "Invalid email or password."
                });
            }

            const valid = await bcrypt.compare(password, client.passwordHash);
            if (!valid) {
                return res.status(401).json({
                    success: false,
                    message: "Invalid email or password."
                });
            }

            const token = jwt.sign(
                { role: "client", clientId: client._id, email: client.email, name: client.name },
                JWT_SECRET,
                { expiresIn: "7d" }
            );
            setClientSessionCookie(req, res, token);

            return res.json({
                success: true,
                client: { name: client.name, email: client.email, company: client.company }
            });
        }

        const client = await Client.findOne({ email });
        if (!client) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password."
            });
        }

        const valid = await bcrypt.compare(password, client.passwordHash);
        if (!valid) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password."
            });
        }

        const token = jwt.sign(
            { role: "client", clientId: String(client._id), email: client.email, name: client.name },
            JWT_SECRET,
            { expiresIn: "7d" }
        );
        setClientSessionCookie(req, res, token);

        res.json({
            success: true,
            client: { name: client.name, email: client.email, company: client.company }
        });
    } catch (error) {
        console.error("Client login error:", error.message);
        res.status(500).json({
            success: false,
            message: "Unable to sign in."
        });
    }
});

app.get("/api/client/session", async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
        const authHeader = req.headers.authorization;
        const bearerToken = authHeader && authHeader.split(" ")[1];
        const cookieToken = parseCookies(req).gt_client_session;
        const token = bearerToken || cookieToken;

        if (!token) {
            return res.json({ success: true, authenticated: false });
        }

        const decoded = jwt.verify(token, JWT_SECRET);
        if (decoded.role !== "client" || !decoded.email) {
            return res.json({ success: true, authenticated: false });
        }

        const email = String(decoded.email).trim().toLowerCase();
        if (!isDbReady()) {
            const store = readFallbackStore();
            const client = store.clients.find((c) => c.email === email);
            if (!client) {
                clearClientSessionCookie(req, res);
                return res.json({ success: true, authenticated: false });
            }
            return res.json({
                success: true,
                authenticated: true,
                client: { name: client.name, email: client.email, company: client.company || "" }
            });
        }

        const client = await Client.findOne({ email }).select("name email company");
        if (!client) {
            clearClientSessionCookie(req, res);
            return res.json({ success: true, authenticated: false });
        }

        return res.json({
            success: true,
            authenticated: true,
            client: { name: client.name, email: client.email, company: client.company || "" }
        });
    } catch {
        clearClientSessionCookie(req, res);
        return res.json({ success: true, authenticated: false });
    }
});

app.post("/api/client/logout", (req, res) => {
    if (!verifySameOriginOrCsrfHeader(req)) {
        return res.status(403).json({
            success: false,
            message: "Forbidden cross-origin request."
        });
    }
    clearClientSessionCookie(req, res);
    res.json({ success: true, message: "Signed out." });
});

app.get("/api/client/dashboard", verifyClientToken, async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
        const email = String(req.client.email || "").trim().toLowerCase();

        if (!isDbReady()) {
            const store = readFallbackStore();
            const client = store.clients.find((c) => c.email === email);
            if (!client) {
                return res.status(404).json({ success: false, message: "Client account not found." });
            }

            const savedSet = new Set((client.savedTrackingNumbers || []).map((t) => String(t).toUpperCase()));
            const quotes = store.quotes
                .filter((q) => String(q.email || "").trim().toLowerCase() === email)
                .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

            const shipments = store.shipments
                .filter((s) => savedSet.has(String(s.trackingNumber || "").toUpperCase()))
                .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

            return res.json({
                success: true,
                client: {
                    name: client.name,
                    email: client.email,
                    company: client.company || "",
                    savedTrackingNumbers: client.savedTrackingNumbers || []
                },
                quotes,
                shipments
            });
        }

        const client = await Client.findOne({ email }).select("name email company savedTrackingNumbers");
        if (!client) {
            return res.status(404).json({ success: false, message: "Client account not found." });
        }

        const quotes = await Quote.find({
            email: { $regex: new RegExp("^" + escapeRegex(email) + "$", "i") }
        }).sort({ createdAt: -1 });

        const trackingList = client.savedTrackingNumbers || [];
        const shipments = trackingList.length > 0
            ? await Shipment.find({ trackingNumber: { $in: trackingList } }).sort({ createdAt: -1 })
            : [];

        res.json({
            success: true,
            client: {
                name: client.name,
                email: client.email,
                company: client.company || "",
                savedTrackingNumbers: trackingList
            },
            quotes,
            shipments
        });
    } catch (error) {
        console.error("Client dashboard error:", error.message);
        res.status(500).json({
            success: false,
            message: "Unable to load client portal records."
        });
    }
});

app.get("/api/client/track/:trackingNumber", verifyClientToken, async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
        const trackingNumber = asNonEmptyString(req.params.trackingNumber);
        if (!trackingNumber) {
            return res.status(400).json({
                success: false,
                message: "Tracking number is required."
            });
        }

        if (!isDbReady()) {
            const store = readFallbackStore();
            const shipment = store.shipments.find(
                (s) => String(s.trackingNumber).trim().toLowerCase() === trackingNumber.toLowerCase()
            );
            if (!shipment) {
                return res.status(404).json({
                    success: false,
                    message: "Shipment not found. Please check your tracking number."
                });
            }
            return res.json({
                success: true,
                shipment: {
                    trackingNumber: shipment.trackingNumber,
                    senderName: shipment.senderName,
                    receiverName: shipment.receiverName,
                    origin: shipment.origin,
                    destination: shipment.destination,
                    status: shipment.status,
                    estimatedDelivery: shipment.estimatedDelivery,
                    createdAt: shipment.createdAt
                }
            });
        }

        const shipment = await Shipment.findOne({
            trackingNumber: { $regex: new RegExp("^" + escapeRegex(trackingNumber) + "$", "i") }
        }).select("trackingNumber senderName receiverName origin destination status estimatedDelivery createdAt");

        if (!shipment) {
            return res.status(404).json({
                success: false,
                message: "Shipment not found. Please check your tracking number."
            });
        }

        res.json({ success: true, shipment });
    } catch (error) {
        console.error("Client tracking lookup error:", error.message);
        res.status(500).json({
            success: false,
            message: "Unable to look up shipment."
        });
    }
});

app.post("/api/client/track-save", verifyClientToken, async (req, res) => {
    try {
        const trackingNumber = asNonEmptyString(req.body?.trackingNumber);
        const email = String(req.client.email || "").trim().toLowerCase();

        if (!trackingNumber) {
            return res.status(400).json({
                success: false,
                message: "Tracking number is required."
            });
        }

        if (!isDbReady()) {
            const store = readFallbackStore();
            const shipment = store.shipments.find(
                (s) => String(s.trackingNumber).trim().toLowerCase() === trackingNumber.toLowerCase()
            );
            if (!shipment) {
                return res.status(404).json({
                    success: false,
                    message: "Shipment not found. Please check your tracking number."
                });
            }

            const client = store.clients.find((c) => c.email === email);
            if (!client) {
                return res.status(404).json({ success: false, message: "Client account not found." });
            }

            client.savedTrackingNumbers = client.savedTrackingNumbers || [];
            if (!client.savedTrackingNumbers.includes(shipment.trackingNumber)) {
                client.savedTrackingNumbers.push(shipment.trackingNumber);
                writeFallbackStore(store);
            }

            return res.json({
                success: true,
                message: "Shipment tracked and saved to your Client Portal.",
                shipment
            });
        }

        const shipment = await Shipment.findOne({
            trackingNumber: { $regex: new RegExp("^" + escapeRegex(trackingNumber) + "$", "i") }
        });

        if (!shipment) {
            return res.status(404).json({
                success: false,
                message: "Shipment not found. Please check your tracking number."
            });
        }

        await Client.findOneAndUpdate(
            { email },
            { $addToSet: { savedTrackingNumbers: shipment.trackingNumber } },
            { returnDocument: "after" }
        );

        res.json({
            success: true,
            message: "Shipment tracked and saved to your Client Portal.",
            shipment
        });
    } catch (error) {
        console.error("Save client tracking error:", error.message);
        res.status(500).json({
            success: false,
            message: "Unable to track shipment."
        });
    }
});

app.delete("/api/client/track-save/:trackingNumber", verifyClientToken, async (req, res) => {
    try {
        const trackingNumber = asNonEmptyString(req.params.trackingNumber);
        const email = String(req.client.email || "").trim().toLowerCase();

        if (!trackingNumber) {
            return res.status(400).json({
                success: false,
                message: "Tracking number is required."
            });
        }

        if (!isDbReady()) {
            const store = readFallbackStore();
            const client = store.clients.find((c) => c.email === email);
            if (!client) {
                return res.status(404).json({ success: false, message: "Client account not found." });
            }

            const targetLower = trackingNumber.toLowerCase();
            client.savedTrackingNumbers = (client.savedTrackingNumbers || []).filter(
                (tn) => String(tn).trim().toLowerCase() !== targetLower
            );
            writeFallbackStore(store);

            return res.json({ success: true, message: "Shipment removed from your list." });
        }

        const client = await Client.findOne({ email });
        if (!client) {
            return res.status(404).json({ success: false, message: "Client account not found." });
        }

        const targetLower = trackingNumber.toLowerCase();
        const filtered = (client.savedTrackingNumbers || []).filter(
            (tn) => String(tn).trim().toLowerCase() !== targetLower
        );
        client.savedTrackingNumbers = filtered;
        await client.save();

        res.json({ success: true, message: "Shipment removed from your list." });
    } catch (error) {
        console.error("Remove client tracking error:", error.message);
        res.status(500).json({
            success: false,
            message: "Unable to remove shipment."
        });
    }
});

// ================================
// ADMIN ROUTES
// ================================

// Get all quote requests
app.get("/api/admin/quotes", verifyAdminToken, async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
        if (!isDbReady()) {
            const store = readFallbackStore();
            const quotes = [...store.quotes].sort(
                (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
            );
            return res.json({
                success: true,
                quotes
            });
        }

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

// Update quote status
app.patch("/api/admin/quotes/:id/status", verifyAdminToken, async (req, res) => {
    try {
        const quoteId = asNonEmptyString(req.params.id);
        const normalized = normalizeQuoteStatus(req.body?.status);

        if (!quoteId || !normalized) {
            return res.status(400).json({
                success: false,
                message: "Valid quote ID and status are required."
            });
        }

        if (!isDbReady()) {
            const store = readFallbackStore();
            const quote = store.quotes.find((q) => String(q._id) === quoteId);
            if (!quote) {
                return res.status(404).json({ success: false, message: "Quote request not found." });
            }
            quote.status = normalized;
            writeFallbackStore(store);
            return res.json({ success: true, quote });
        }

        const quote = await Quote.findByIdAndUpdate(
            quoteId,
            { $set: { status: normalized } },
            { returnDocument: "after", runValidators: true }
        );

        if (!quote) {
            return res.status(404).json({ success: false, message: "Quote request not found." });
        }

        res.json({ success: true, quote });
    } catch (error) {
        console.error("Update quote status error:", error.message);
        res.status(500).json({ success: false, message: "Unable to update quote status." });
    }
});

// Get registered portal clients (admin)
app.get("/api/admin/clients", verifyAdminToken, async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
        if (!isDbReady()) {
            const store = readFallbackStore();
            const clients = store.clients.map((c) => ({
                _id: c._id,
                name: c.name,
                email: c.email,
                company: c.company || "",
                savedTrackingNumbers: c.savedTrackingNumbers || [],
                createdAt: c.createdAt
            }));
            return res.json({ success: true, clients });
        }

        const clients = await Client.find()
            .select("name email company savedTrackingNumbers createdAt")
            .sort({ createdAt: -1 });

        res.json({ success: true, clients });
    } catch (error) {
        console.error("Get clients error:", error.message);
        res.status(500).json({ success: false, message: "Unable to load clients." });
    }
});

// Create a new shipment
app.post("/api/admin/shipments", verifyAdminToken, async (req, res) => {
    try {
        const senderName = asNonEmptyString(req.body?.senderName);
        const receiverName = asNonEmptyString(req.body?.receiverName);
        const origin = asNonEmptyString(req.body?.origin);
        const destination = asNonEmptyString(req.body?.destination);
        const status = req.body?.status;
        const estimatedDelivery = req.body?.estimatedDelivery;
        const clientEmail = asNonEmptyString(req.body?.clientEmail).toLowerCase();
        const quoteId = asNonEmptyString(req.body?.quoteId);

        if (!senderName || !receiverName || !origin || !destination) {
            return res.status(400).json({
                success: false,
                message: "Please fill in all required shipment details."
            });
        }

        const validStatus = status ? normalizeStatus(status) : "Pending";
        if (!validStatus) {
            return res.status(400).json({
                success: false,
                message: "Invalid shipment status."
            });
        }

        let parsedDelivery = null;
        if (estimatedDelivery) {
            const d = new Date(estimatedDelivery);
            if (isNaN(d.getTime())) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid estimated delivery date."
                });
            }
            parsedDelivery = d;
        }

        const trackingNumber = "GT" + Date.now().toString().slice(-8);

        if (!isDbReady()) {
            const store = readFallbackStore();
            const newShipment = {
                trackingNumber,
                senderName,
                receiverName,
                origin,
                destination,
                status: validStatus,
                estimatedDelivery: parsedDelivery ? parsedDelivery.toISOString() : null,
                clientEmail,
                quoteId,
                createdAt: new Date().toISOString()
            };
            store.shipments.unshift(newShipment);

            if (quoteId) {
                const quote = store.quotes.find((q) => String(q._id) === quoteId);
                if (quote) quote.status = "Converted";
            }

            writeFallbackStore(store);

            return res.status(201).json({
                success: true,
                message: "Shipment created successfully!",
                shipment: newShipment
            });
        }

        const newShipment = new Shipment({
            trackingNumber,
            senderName,
            receiverName,
            origin,
            destination,
            status: validStatus,
            estimatedDelivery: parsedDelivery,
            clientEmail,
            quoteId
        });

        await newShipment.save();

        if (quoteId && mongoose.isValidObjectId(quoteId)) {
            await Quote.findByIdAndUpdate(quoteId, { $set: { status: "Converted" } });
        }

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
    res.set("Cache-Control", "no-store");
    try {
        if (!isDbReady()) {
            const store = readFallbackStore();
            const shipments = [...store.shipments].sort(
                (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
            );
            return res.json({
                success: true,
                shipments
            });
        }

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
        const trackingNumber = asNonEmptyString(req.params.trackingNumber);
        const normalizedStatus = normalizeStatus(req.body?.status);

        if (!trackingNumber) {
            return res.status(400).json({
                success: false,
                message: "Tracking number is required."
            });
        }

        if (!normalizedStatus) {
            return res.status(400).json({
                success: false,
                message: "Invalid shipment status."
            });
        }

        if (!isDbReady()) {
            const store = readFallbackStore();
            const shipment = store.shipments.find(
                (s) => String(s.trackingNumber).trim().toLowerCase() === trackingNumber.toLowerCase()
            );
            if (!shipment) {
                return res.status(404).json({
                    success: false,
                    message: "Shipment not found."
                });
            }
            shipment.status = normalizedStatus;
            writeFallbackStore(store);

            return res.json({
                success: true,
                message: "Shipment status updated successfully.",
                shipment
            });
        }

        const shipment = await Shipment.findOneAndUpdate(
            { trackingNumber: { $regex: new RegExp("^" + escapeRegex(trackingNumber) + "$", "i") } },
            { $set: { status: normalizedStatus } },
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

app.get("/api/track/:trackingNumber", async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
        const trackingNumber = asNonEmptyString(req.params.trackingNumber);

        if (!trackingNumber) {
            return res.status(400).json({
                success: false,
                message: "Tracking number is required."
            });
        }

        if (!isDbReady()) {
            const store = readFallbackStore();
            const shipment = store.shipments.find(
                (s) => String(s.trackingNumber).trim().toLowerCase() === trackingNumber.toLowerCase()
            );
            if (!shipment) {
                return res.status(404).json({
                    success: false,
                    message: "Shipment not found. Please check your tracking number."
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
        }

        const shipment = await Shipment.findOne({
            trackingNumber: { $regex: new RegExp("^" + escapeRegex(trackingNumber) + "$", "i") }
        }).select("trackingNumber status createdAt origin destination estimatedDelivery");

        if (!shipment) {
            return res.status(404).json({
                success: false,
                message: "Shipment not found. Please check your tracking number."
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
        console.error("Public tracking error:", error);

        return res.status(500).json({
            success: false,
            message: "Tracking service is temporarily unavailable."
        });
    }
});

// Update shipment estimated delivery date
app.patch("/api/admin/shipments/:trackingNumber/delivery", verifyAdminToken, async (req, res) => {
    try {
        const trackingNumber = asNonEmptyString(req.params.trackingNumber);
        const estimatedDelivery = req.body?.estimatedDelivery;

        if (!trackingNumber) {
            return res.status(400).json({
                success: false,
                message: "Tracking number is required."
            });
        }

        if (!estimatedDelivery || typeof estimatedDelivery !== "string") {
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

        if (!isDbReady()) {
            const store = readFallbackStore();
            const shipment = store.shipments.find(
                (s) => String(s.trackingNumber).trim().toLowerCase() === trackingNumber.toLowerCase()
            );
            if (!shipment) {
                return res.status(404).json({
                    success: false,
                    message: "Shipment not found."
                });
            }
            shipment.estimatedDelivery = parsedDate.toISOString();
            writeFallbackStore(store);

            return res.json({
                success: true,
                message: "Estimated delivery date updated successfully.",
                shipment
            });
        }

        const shipment = await Shipment.findOneAndUpdate(
            { trackingNumber: { $regex: new RegExp("^" + escapeRegex(trackingNumber) + "$", "i") } },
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

// Express database offline fallback middleware
app.use((err, req, res, next) => {
    if (err.name === "MongooseError" || err.name === "MongoNetworkError" || (err.message && err.message.includes("buffering timed out"))) {
        console.warn("[AI Studio] Database offline — returning mock empty response");
        if (req.method === "GET") {
            return res.json(req.path.endsWith("s") || req.path.endsWith("s/") ? [] : {});
        }
        return res.status(503).json({ error: "Service temporarily unavailable (database offline)" });
    }
    next(err);
});

// Protect server source and config files from static access
app.use((req, res, next) => {
    const blocked = ["/server.js", "/package.json", "/package-lock.json"];
    if (
        blocked.includes(req.path) ||
        req.path.startsWith("/backend") ||
        req.path.startsWith("/node_modules") ||
        req.path.startsWith("/.")
    ) {
        return res.status(404).send("Not found");
    }
    next();
});

// Serve static frontend files
app.use(express.static(__dirname));

app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running at http://0.0.0.0:${PORT}`);
});