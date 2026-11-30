// GlobeTrans interactions: mobile nav, client portal demo, language switch,
// service/industry details, policy pages, quote and shipment tracking modals.

// ================================
// MOBILE NAVIGATION
// ================================

const menuButton = document.querySelector('.menu-toggle');
const nav = document.querySelector('.nav');

menuButton?.addEventListener('click', () => {
    nav.classList.toggle('open');

    menuButton.setAttribute(
        'aria-expanded',
        String(nav.classList.contains('open'))
    );
});

nav?.querySelectorAll('a').forEach(link => {
    link.addEventListener('click', () => nav.classList.remove('open'));
});


// ================================
// MODALS
// ================================

const quoteModal = document.querySelector('#quote-modal');
const trackingModal = document.querySelector('#tracking-modal');
const portalModal = document.querySelector('#portal-modal');
const infoModal = document.querySelector('#info-modal');

function showModal(modal) {
    if (!modal) return;

    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');

    document.body.style.overflow = 'hidden';
}

function hideModal(modal) {
    if (!modal) return;

    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');

    if (!document.querySelector('.modal.open')) {
        document.body.style.overflow = '';
    }
}

function showInfo(title, html) {
    document.querySelector('#info-title').textContent = title;
    document.querySelector('#info-content').innerHTML = html;

    showModal(infoModal);
}


// ================================
// QUOTE MODAL
// ================================

document.querySelectorAll('a[href="#contact"]').forEach(link => {
    if (
        link.classList.contains('btn') ||
        link.classList.contains('text-link')
    ) {
        link.addEventListener('click', event => {
            event.preventDefault();
            showModal(quoteModal);
        });
    }
});


// ================================
// TRACKING MODAL
// ================================

document.querySelectorAll('a[href="#tracking"]').forEach(link => {
    link.addEventListener('click', event => {
        event.preventDefault();
        showModal(trackingModal);
    });
});


// ================================
// CLIENT PORTAL
// ================================

let isClientAuthenticated = false;
let clientSessionPromise = null;

function setPortalView(isAuthenticated) {
    const authView = document.getElementById('portal-auth-view');
    const dashView = document.getElementById('portal-dashboard-view');
    const card = document.getElementById('portal-modal-card');

    if (isAuthenticated) {
        if (authView) authView.style.display = 'none';
        if (dashView) dashView.style.display = 'block';
        card?.classList.add('modal-card-wide');
    } else {
        if (authView) authView.style.display = 'block';
        if (dashView) dashView.style.display = 'none';
        card?.classList.remove('modal-card-wide');
    }
}

async function restoreClientPortalSession() {
    try {
        const res = await fetch('/api/client/session', {
            credentials: 'include',
            cache: 'no-store'
        });
        if (!res.ok) {
            isClientAuthenticated = false;
            return false;
        }
        const data = await res.json();
        isClientAuthenticated = Boolean(data.success && data.authenticated);
        return isClientAuthenticated;
    } catch {
        isClientAuthenticated = false;
        return false;
    }
}

clientSessionPromise = restoreClientPortalSession();

let lastTrackedNumber = null;

function formatPortalEta(estimatedDelivery) {
    if (estimatedDelivery && !isNaN(Date.parse(estimatedDelivery))) {
        return new Date(new Date(estimatedDelivery).toISOString().slice(0, 10) + 'T00:00:00')
            .toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    }
    return 'Pending schedule';
}

function renderPortalTrackingResult(shipment) {
    const box = document.getElementById('portal-track-result');
    if (!box) return;

    if (!shipment) {
        box.innerHTML = '';
        box.style.display = 'none';
        lastTrackedNumber = null;
        return;
    }

    lastTrackedNumber = shipment.trackingNumber || null;
    box.innerHTML = '';
    box.style.display = 'block';

    const head = document.createElement('div');
    head.className = 'portal-track-result-head';

    const label = document.createElement('span');
    label.className = 'portal-track-result-label';
    label.textContent = 'Tracking Result';

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'portal-remove-btn';
    clearBtn.textContent = 'Clear';
    clearBtn.addEventListener('click', () => renderPortalTrackingResult(null));

    head.appendChild(label);
    head.appendChild(clearBtn);

    const top = document.createElement('div');
    top.className = 'portal-item-top';

    const title = document.createElement('span');
    title.className = 'portal-item-title';
    title.textContent = `${shipment.trackingNumber} (${shipment.origin} → ${shipment.destination})`;

    const status = document.createElement('span');
    status.className = 'portal-item-status';
    status.textContent = shipment.status || 'Pending';

    top.appendChild(title);
    top.appendChild(status);

    const sub = document.createElement('div');
    sub.className = 'portal-item-sub';
    sub.textContent = `Sender: ${shipment.senderName} · Receiver: ${shipment.receiverName} · ETA: ${formatPortalEta(shipment.estimatedDelivery)}`;

    box.appendChild(head);
    box.appendChild(top);
    box.appendChild(sub);
}

async function loadClientPortalDashboard() {
    const quotesList = document.getElementById('portal-quotes-list');
    if (quotesList) quotesList.innerHTML = '<p class="portal-empty">Loading quote requests...</p>';

    try {
        const res = await fetch('/api/client/dashboard', {
            credentials: 'include',
            cache: 'no-store'
        });

        if (res.status === 401 || res.status === 403) {
            isClientAuthenticated = false;
            setPortalView(false);
            return;
        }

        const data = await res.json();
        if (!res.ok || !data.success) {
            if (quotesList) quotesList.innerHTML = '<p class="portal-empty">Unable to load quote requests.</p>';
            return;
        }

        isClientAuthenticated = true;
        const client = data.client || {};
        const nameEl = document.getElementById('portal-client-name');
        const emailEl = document.getElementById('portal-client-email');
        if (nameEl) nameEl.textContent = client.name ? `Welcome, ${client.name}` : 'Client Portal';
        if (emailEl) {
            emailEl.textContent = client.company
                ? `${client.company} · ${client.email}`
                : (client.email || '');
        }

        // Render Quote Requests safely via textContent
        if (quotesList) {
            quotesList.innerHTML = '';
            const quotes = Array.isArray(data.quotes) ? data.quotes : [];
            if (quotes.length === 0) {
                const empty = document.createElement('p');
                empty.className = 'portal-empty';
                empty.textContent = 'No quote requests found for this email address yet.';
                quotesList.appendChild(empty);
            } else {
                quotes.forEach(q => {
                    const card = document.createElement('div');
                    card.className = 'portal-item';

                    const top = document.createElement('div');
                    top.className = 'portal-item-top';

                    const title = document.createElement('span');
                    title.className = 'portal-item-title';
                    title.textContent = q.service || 'Logistics Quote';

                    const status = document.createElement('span');
                    status.className = 'portal-item-status';
                    status.textContent = q.status || 'New';

                    top.appendChild(title);
                    top.appendChild(status);

                    const sub = document.createElement('div');
                    sub.className = 'portal-item-sub';
                    const created = q.createdAt && !isNaN(Date.parse(q.createdAt))
                        ? new Date(q.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                        : '';
                    sub.textContent = `${q.details || ''}${created ? ' · Submitted ' + created : ''}`;

                    card.appendChild(top);
                    card.appendChild(sub);
                    quotesList.appendChild(card);
                });
            }
        }
    } catch (error) {
        console.error('Portal dashboard error:', error);
    }
}

document.querySelector('.portal-link')?.addEventListener('click', async () => {
    if (clientSessionPromise) {
        await clientSessionPromise;
    }
    if (!isClientAuthenticated) {
        await restoreClientPortalSession();
    }
    setPortalView(isClientAuthenticated);
    showModal(portalModal);
    if (isClientAuthenticated) {
        await loadClientPortalDashboard();
    }
});

document.querySelectorAll('[data-portal-tab]').forEach(tab => {
    tab.addEventListener('click', () => {
        document.querySelectorAll('[data-portal-tab]').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        const mode = tab.dataset.portalTab;
        const loginForm = document.getElementById('portal-form');
        const registerForm = document.getElementById('portal-register-form');
        if (mode === 'register') {
            if (loginForm) loginForm.style.display = 'none';
            if (registerForm) registerForm.style.display = 'grid';
        } else {
            if (loginForm) loginForm.style.display = 'grid';
            if (registerForm) registerForm.style.display = 'none';
        }
    });
});

document.querySelector('#portal-form')?.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.target;
    const resultEl = document.querySelector('.portal-result');
    const data = Object.fromEntries(new FormData(form).entries());

    if (resultEl) {
        resultEl.style.color = '#0f2a58';
        resultEl.textContent = 'Signing in...';
    }

    try {
        const res = await fetch('/api/client/login', {
            method: 'POST',
            credentials: 'include',
            headers: {
                'Content-Type': 'application/json',
                'X-Requested-With': 'XMLHttpRequest'
            },
            body: JSON.stringify(data)
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
            if (resultEl) {
                resultEl.style.color = '#b91c1c';
                resultEl.textContent = json.message || 'Invalid email or password.';
            }
            return;
        }
        isClientAuthenticated = true;
        renderPortalTrackingResult(null);
        form.reset();
        if (resultEl) resultEl.textContent = '';
        setPortalView(true);
        await loadClientPortalDashboard();
    } catch (error) {
        if (resultEl) {
            resultEl.style.color = '#b91c1c';
            resultEl.textContent = 'Unable to connect to the server.';
        }
    }
});

document.querySelector('#portal-register-form')?.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.target;
    const resultEl = document.querySelector('.portal-register-result');
    const data = Object.fromEntries(new FormData(form).entries());

    if (resultEl) {
        resultEl.style.color = '#0f2a58';
        resultEl.textContent = 'Creating account...';
    }

    try {
        const res = await fetch('/api/client/register', {
            method: 'POST',
            credentials: 'include',
            headers: {
                'Content-Type': 'application/json',
                'X-Requested-With': 'XMLHttpRequest'
            },
            body: JSON.stringify(data)
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
            if (resultEl) {
                resultEl.style.color = '#b91c1c';
                resultEl.textContent = json.message || 'Unable to create account.';
            }
            return;
        }
        isClientAuthenticated = true;
        renderPortalTrackingResult(null);
        form.reset();
        if (resultEl) resultEl.textContent = '';
        setPortalView(true);
        await loadClientPortalDashboard();
    } catch (error) {
        if (resultEl) {
            resultEl.style.color = '#b91c1c';
            resultEl.textContent = 'Unable to connect to the server.';
        }
    }
});

document.getElementById('portal-track-form')?.addEventListener('submit', async event => {
    event.preventDefault();
    const input = document.getElementById('portal-track-input');
    const msgEl = document.getElementById('portal-track-msg');
    const trackingNumber = (input?.value || '').trim();
    if (!trackingNumber || !isClientAuthenticated) return;

    if (msgEl) {
        msgEl.style.color = '#0f2a58';
        msgEl.textContent = 'Searching shipment...';
    }

    try {
        const res = await fetch(`/api/client/track/${encodeURIComponent(trackingNumber)}`, {
            credentials: 'include',
            cache: 'no-store'
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
            renderPortalTrackingResult(null);
            if (msgEl) {
                msgEl.style.color = '#b91c1c';
                msgEl.textContent = json.message || 'Shipment not found.';
            }
            return;
        }
        if (input) input.value = '';
        if (msgEl) {
            msgEl.style.color = '#08794c';
            msgEl.textContent = `Showing result for ${json.shipment.trackingNumber}.`;
        }
        renderPortalTrackingResult(json.shipment);
    } catch (error) {
        if (msgEl) {
            msgEl.style.color = '#b91c1c';
            msgEl.textContent = 'Unable to connect to the server.';
        }
    }
});

document.getElementById('portal-signout-btn')?.addEventListener('click', async () => {
    try {
        await fetch('/api/client/logout', {
            method: 'POST',
            credentials: 'include',
            headers: {
                'X-Requested-With': 'XMLHttpRequest'
            }
        });
    } catch {
        // clear client state regardless
    }
    isClientAuthenticated = false;
    renderPortalTrackingResult(null);
    setPortalView(false);
});


// ================================
// VIEW ALL SERVICES
// ================================

document.querySelector('.view-services')?.addEventListener('click', () => {
    showInfo('All Logistics Services', `
        <div class="directory-list">

            <article>
                <h3>Sea Freight</h3>
                <p>
                    Cost-effective ocean transport for full-container
                    and consolidated cargo, with port-to-port and
                    door-to-door options.
                </p>
            </article>

            <article>
                <h3>Air Freight</h3>
                <p>
                    Time-sensitive international cargo handling,
                    airport coordination, and priority shipping solutions.
                </p>
            </article>

            <article>
                <h3>Road Transport</h3>
                <p>
                    Domestic and cross-border trucking, scheduled
                    freight, and flexible delivery options.
                </p>
            </article>

            <article>
                <h3>Warehousing</h3>
                <p>
                    Secure storage, inventory handling, order
                    preparation, and distribution support.
                </p>
            </article>

            <article>
                <h3>Supply Chain</h3>
                <p>
                    Integrated planning, shipment coordination,
                    and visibility across your logistics workflow.
                </p>
            </article>

            <article>
                <h3>Customs Clearance</h3>
                <p>
                    Documentation guidance and customs coordination
                    to help cargo move through border processes.
                </p>
            </article>

        </div>
    `);
});


// ================================
// LEARN MORE SERVICES
// ================================

const serviceInfo = {
    'Sea Freight':
        'Flexible ocean freight for international cargo, including full-container and consolidated shipment options.',

    'Air Freight':
        'Fast air cargo solutions for urgent, high-value, or time-sensitive shipments with coordinated handling.',

    'Road Transport':
        'Reliable domestic and cross-border trucking for planned, full-load, and consolidated cargo.',

    'Warehousing':
        'Secure storage, inventory support, and distribution services to keep goods organized and ready to move.',

    'Supply Chain':
        'End-to-end coordination that connects planning, transport, storage, and delivery operations.'
};

document.querySelectorAll('.learn-more').forEach(link => {
    link.addEventListener('click', event => {
        event.preventDefault();

        const name = link.dataset.service || 'Logistics Service';

        showInfo(
            name,
            `
                <p>
                    ${serviceInfo[name] ||
                    'Contact our team to discuss this logistics service.'}
                </p>

                <p>
                    Share your origin, destination, cargo type, and
                    preferred timeline to receive a tailored plan.
                </p>
            `
        );
    });
});


// ================================
// VIEW ALL INDUSTRIES
// ================================

document.querySelector('.view-industries')?.addEventListener('click', () => {
    showInfo('Industries We Serve', `
        <div class="directory-list">

            <article>
                <h3>Retail & E-Commerce</h3>
                <p>Fulfillment, replenishment, and delivery support.</p>
            </article>

            <article>
                <h3>Manufacturing</h3>
                <p>Raw material and finished-goods transportation.</p>
            </article>

            <article>
                <h3>Pharmaceuticals & Healthcare</h3>
                <p>
                    Careful handling and coordinated time-sensitive logistics.
                </p>
            </article>

            <article>
                <h3>Food & Beverage</h3>
                <p>Supply movement for food and beverage businesses.</p>
            </article>

            <article>
                <h3>Technology</h3>
                <p>Secure movement of equipment and electronic goods.</p>
            </article>

            <article>
                <h3>Energy & Construction</h3>
                <p>Project cargo and equipment transportation planning.</p>
            </article>

        </div>
    `);
});


// ================================
// PRIVACY POLICY & TERMS
// ================================

document.querySelectorAll('.policy-link').forEach(link => {
    link.addEventListener('click', event => {
        event.preventDefault();

        if (link.dataset.policy === 'privacy') {
            showInfo('Privacy Policy', `
                <p>
                    GlobeTrans uses the information you submit through
                    inquiry and quote forms to respond to requests and
                    coordinate logistics services.
                </p>

                <p>
                    Do not submit payment card details, passwords,
                    or sensitive personal information through this
                    demo website.
                </p>

                <p>
                    A production site should publish its actual data
                    controller details, retention periods, lawful basis,
                    cookie practices, and contact method.
                </p>

                <p>
                    Quote requests currently go to a local demo backend
                    and are not saved permanently.
                </p>
            `);
        } else {
            showInfo('Terms of Service', `
                <p>
                    Website content is provided as a general
                    demonstration of logistics services.
                    Actual service scope, transit times, prices,
                    and availability must be confirmed in a written quote.
                </p>

                <p>
                    Shipments are subject to the applicable booking
                    confirmation, carrier conditions, customs requirements,
                    and relevant transport regulations.
                </p>

                <p>
                    This template is a front-end demo and does not
                    create a shipping contract or provide live
                    shipment status.
                </p>
            `);
        }
    });
});


// ================================
// MODAL CLOSE BUTTONS
// ================================

document.querySelectorAll('.modal-close').forEach(button => {
    button.addEventListener('click', () => {
        hideModal(button.closest('.modal'));
    });
});

document.querySelectorAll('.modal').forEach(modal => {
    modal.addEventListener('click', event => {
        if (event.target === modal) {
            hideModal(modal);
        }
    });
});

document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
        document.querySelectorAll('.modal.open').forEach(hideModal);
    }
});


// ================================
// INFO MODAL QUOTE BUTTON
// ================================

document.querySelector('.info-quote')?.addEventListener('click', () => {
    hideModal(infoModal);
    showModal(quoteModal);
});


// ================================
// QUOTE FORM - BACKEND CONNECTION
// ================================

document.querySelector('#quote-form')?.addEventListener('submit', async event => {
    event.preventDefault();

    const form = event.target;
    const errorEl = document.getElementById('quote-error');
    if (errorEl) errorEl.textContent = '';

    const formData = new FormData(form);
    const data = Object.fromEntries(formData.entries());

    if (!String(data.details || '').trim()) {
        if (errorEl) {
            errorEl.textContent = 'Please enter your shipment details (origin, destination, cargo).';
        }
        form.querySelector('textarea[name="details"]')?.focus();
        return;
    }

    try {
        const response = await fetch('/api/quote', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(data)
        });

        const result = await response.json();

        if (response.ok && result.success) {
            showQuoteSuccess();
            form.reset();
            hideModal(quoteModal);
        } else {
            if (errorEl) {
                errorEl.textContent = result.message || 'Could not send your request. Please try again.';
            }
        }
    } catch (error) {
        console.error('Quote request error:', error);
        if (errorEl) {
            errorEl.textContent = 'Unable to send your request. Please check your connection.';
        }
    }
});


// ================================
// TRACKING FORM
// ================================
function showQuoteSuccess() {
    const successBox = document.createElement('div');

    successBox.className = 'quote-success-overlay';

    successBox.innerHTML = `
        <div class="quote-success-card">
            <button class="success-close" aria-label="Close">&times;</button>

            <div class="success-icon">
                <span>✓</span>
            </div>

            <h2>Request Submitted!</h2>

            <p class="success-subtitle">
                Thank you for choosing GlobeTrans Logistics.
            </p>

            <p class="success-message">
                Your quote request has been received successfully.
                Our team will review your details and contact you shortly.
            </p>

            <div class="success-badge">
                <span>✓</span> Request received
            </div>

            <button class="success-done">Done</button>
        </div>
    `;

    document.body.appendChild(successBox);

    function closeSuccess() {
        successBox.remove();
    }

    successBox.querySelector('.success-close').addEventListener('click', closeSuccess);
    successBox.querySelector('.success-done').addEventListener('click', closeSuccess);
}

// ================================
// TRACKING FORM - BACKEND CONNECTION
// ================================

document.querySelector('#tracking-form')?.addEventListener('submit', async event => {
    event.preventDefault();

    const form = event.target;
    const trackingResult = document.querySelector('.tracking-result');

    // Get tracking number from form
    const formData = new FormData(form);

    const trackingNumber =
        formData.get('trackingNumber') ||
        formData.get('tracking_number') ||
        formData.get('tracking') ||
        form.querySelector('input')?.value;

    if (!trackingNumber || !trackingResult) {
        if (trackingResult) {
            trackingResult.textContent =
                'Please enter a valid tracking number.';
        }

        return;
    }

    const trackingCode = trackingNumber.trim();

    if (!trackingCode) {
        trackingResult.textContent =
            'Please enter a valid tracking number.';

        return;
    }

    // Show loading message
    trackingResult.textContent = 'Searching for your shipment...';

    try {
        const response = await fetch(
            `/api/track/${encodeURIComponent(trackingCode)}`,
            { cache: 'no-store' }
        );

        const result = await response.json();

        // Shipment not found or request failed
        if (!response.ok || !result.success) {
            trackingResult.textContent =
                result.message ||
                'Shipment not found. Please check your tracking number.';

            return;
        }

        // Get shipment data from backend response
        const shipment = result.shipment || result.data || result;

        // Clear previous result
        trackingResult.innerHTML = '';

        // Create tracking result container
        const resultBox = document.createElement('div');
        resultBox.className = 'tracking-result-card';

        // Tracking number
        const trackingTitle = document.createElement('h3');
        trackingTitle.textContent = 'Shipment Tracking';

        const trackingNumberText = document.createElement('p');
        trackingNumberText.textContent =
            `Tracking Number: ${shipment.trackingNumber || trackingCode}`;

        // Shipment status
        const statusText = document.createElement('p');
        statusText.textContent =
            `Status: ${shipment.status || 'Status unavailable'}`;

        // Origin
        const originText = document.createElement('p');
        originText.textContent =
            `Origin: ${shipment.origin || 'Not available'}`;

        // Destination
        const destinationText = document.createElement('p');
        destinationText.textContent =
            `Destination: ${shipment.destination || 'Not available'}`;

        // Estimated delivery
        const deliveryText = document.createElement('p');

        if (shipment.estimatedDelivery && !isNaN(Date.parse(shipment.estimatedDelivery))) {
            const dateOnly = new Date(shipment.estimatedDelivery).toISOString().substring(0, 10);

            const formattedDate = new Date(dateOnly + 'T00:00:00').toLocaleDateString('en-US', {
                year: 'numeric',
                month: 'long',
                day: 'numeric'
            });

            deliveryText.textContent = `Estimated Delivery: ${formattedDate}`;
        } else {
            deliveryText.textContent = 'Estimated Delivery: Not available';
        }
        // Add information to result box
        resultBox.appendChild(trackingTitle);
        resultBox.appendChild(trackingNumberText);
        resultBox.appendChild(statusText);
        resultBox.appendChild(originText);
        resultBox.appendChild(destinationText);
        resultBox.appendChild(deliveryText);

        trackingResult.appendChild(resultBox);

    } catch (error) {
        console.error('Tracking error:', error);

        trackingResult.textContent =
            'Unable to track shipment. Please try again later.';
    }
});


// ================================
// LANGUAGE SWITCHER
// ================================

const languageWrap = document.querySelector('.language-wrap');
const languageButton = document.querySelector('.lang');

languageButton?.addEventListener('click', () => {
    languageWrap.classList.toggle('open');

    languageButton.setAttribute(
        'aria-expanded',
        String(languageWrap.classList.contains('open'))
    );
});

const urdu = {
    'Reliable Supply Chain. A Stronger World.':
        'قابلِ اعتماد سپلائی چین، مضبوط دنیا',

    'Track Shipment':
        'شپمنٹ ٹریک کریں',

    'Client Portal':
        'کلائنٹ پورٹل',

    'Home':
        'ہوم',

    'Services':
        'سروسز',

    'Industries':
        'انڈسٹریز',

    'About':
        'ہمارے بارے میں',

    'Contact':
        'رابطہ',

    'Get a Quote':
        'قیمت معلوم کریں',

    'INTERNATIONAL LOGISTICS SOLUTIONS':
        'بین الاقوامی لاجسٹکس حل',

    'Connecting':
        'رابطہ جوڑیں',

    'Markets':
        'منڈیوں کو',

    'Worldwide':
        'دنیا بھر میں',

    'Smart, reliable, and scalable logistics solutions for businesses of every size.':
        'ہر کاروبار کے لیے قابلِ اعتماد اور جدید لاجسٹکس حل۔',

    'OUR LOGISTICS SERVICES':
        'ہماری لاجسٹکس سروسز',

    'End-to-End Solutions for Global Trade':
        'عالمی تجارت کے مکمل حل',

    'View All Services':
        'تمام سروسز دیکھیں',

    'Sea Freight':
        'سمندری مال برداری',

    'Air Freight':
        'فضائی مال برداری',

    'Road Transport':
        'زمینی ٹرانسپورٹ',

    'Warehousing':
        'گودام',

    'Supply Chain':
        'سپلائی چین',

    'Learn More →':
        'مزید جانیں →',

    'YOUR GLOBAL PARTNER':
        'آپ کا عالمی پارٹنر',

    'A Logistics Partner':
        'لاجسٹکس پارٹنر',

    'You Can Rely On':
        'جس پر آپ بھروسا کر سکتے ہیں',

    'INDUSTRIES WE SERVE':
        'ہماری خدمات کے شعبے',

    'Powering Progress Across Industries':
        'مختلف شعبوں کی ترقی میں معاون',

    'View All Industries':
        'تمام شعبے دیکھیں',

    'Trusted by Businesses Worldwide':
        'دنیا بھر کے کاروباروں کا اعتماد',

    'Move Your Business Globally':
        'اپنے کاروبار کو عالمی بنائیں',

    'Privacy Policy':
        'پرائیویسی پالیسی',

    'Terms of Service':
        'سروس کی شرائط',

    'Request a Logistics Quote':
        'لاجسٹکس قیمت کی درخواست',

    'Send Request →':
        'درخواست بھیجیں →',

    'Sign In →':
        'سائن اِن کریں →',

    'All Logistics Services':
        'تمام لاجسٹکس سروسز',

    'Industries We Serve':
        'ہم جن شعبوں کو خدمات دیتے ہیں'
};

function translatePage(lang) {
    if (lang === 'en') {
        location.reload();
        return;
    }

    const walker = document.createTreeWalker(
        document.body,
        NodeFilter.SHOW_TEXT
    );

    const nodes = [];

    while (walker.nextNode()) {
        nodes.push(walker.currentNode);
    }

    nodes.forEach(node => {
        const original = node.nodeValue.trim();

        if (!original) return;

        const translated = urdu[original];

        if (translated) {
            node.nodeValue = node.nodeValue.replace(
                original,
                translated
            );
        }
    });

    document.documentElement.lang = 'ur';
    document.documentElement.dir = 'rtl';

    if (languageButton) {
        languageButton.textContent = 'اردو⌄';
    }

    localStorage.setItem('globetrans-language', lang);

    languageWrap?.classList.remove('open');

    languageButton?.setAttribute('aria-expanded', 'false');

    document.body.classList.add('urdu-mode');
}

document.querySelectorAll('[data-language]').forEach(button => {
    button.addEventListener('click', () => {
        const lang = button.dataset.language;

        if (lang === 'ur') {
            translatePage('ur');
        } else {
            localStorage.setItem('globetrans-language', 'en');
            location.reload();
        }
    });
});

if (localStorage.getItem('globetrans-language') === 'ur') {
    translatePage('ur');
}


// ================================
// LOAD REVIEWS COMPONENT
// ================================

fetch('components/reviews.html')
    .then(function (response) {
        if (!response.ok) {
            throw new Error('Unable to load reviews.html');
        }

        return response.text();
    })
    .then(function (html) {
        const reviewsContainer =
            document.getElementById('reviews-container');

        if (!reviewsContainer) {
            return;
        }

        // Insert reviews HTML into the page
        reviewsContainer.innerHTML = html;

        // Load reviews JavaScript
        const reviewsScript = document.createElement('script');

        reviewsScript.src = 'js/reviews.js';

        document.body.appendChild(reviewsScript);
    })
    .catch(function (error) {
        console.error('Reviews loading error:', error);
    });