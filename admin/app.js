const STORAGE = {
  issued: "rewards_issued_v1",
  credential: "rewards_admin_credential_v1",
};

const $ = (id) => document.getElementById(id);

let transactionType = "add";
let currentToken = null;
let authenticated = false;

const encoder = new TextEncoder();

function randomBytes(length = 32) {
  return crypto.getRandomValues(new Uint8Array(length));
}

function toBase64Url(buffer) {
  const bytes = new Uint8Array(buffer);

  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });

  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function fromBase64Url(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");

  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));

  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function getCredential() {
  return localStorage.getItem(STORAGE.credential);
}

function setStatus(message) {
  $("authStatus").textContent = message;
}

// Device support
function checkSupport() {
  if (!window.isSecureContext) {
    setStatus("Open this application through HTTPS or localhost.");
    $("authenticate").disabled = true;
    return false;
  }

  if (!window.PublicKeyCredential || !navigator.credentials) {
    setStatus("Your browser does not support device authentication.");
    $("authenticate").disabled = true;
    return false;
  }

  return true;
}

// Update authentication screen
async function prepareAuth() {
  const existing = getCredential();

  $("authTitle").innerHTML = existing
    ? "Welcome<br>back."
    : "Secure your<br>access.";

  $("authDescription").textContent = existing
    ? "Authenticate with your registered device to continue."
    : "Register your device's secure authenticator to protect administration.";

  $("authenticate").textContent = existing
    ? "Unlock with biometrics"
    : "Register device biometrics";

  checkSupport();
}

// Register device authenticator
async function registerDevice() {
  if (!checkSupport()) return;

  $("authenticate").disabled = true;
  setStatus("Requesting device authentication...");

  try {
    const userId = randomBytes(16);
    const challenge = randomBytes();

    const credential = await navigator.credentials.create({
      publicKey: {
        challenge,

        rp: {
          name: "Rewards Administration",
          id: "itsprompt.github.io",
        },

        user: {
          id: userId,
          name: "Rewards Administrator",
          displayName: "Rewards Administrator",
        },

        pubKeyCredParams: [
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -257 },
        ],

        authenticatorSelection: {
          authenticatorAttachment: "platform",
          residentKey: "preferred",
          userVerification: "required",
        },

        timeout: 60000,
        attestation: "none",
      },
    });

    if (!credential) {
      throw new Error("Device registration was not completed.");
    }

    // Store the credential ID for future device authentication.
    localStorage.setItem(STORAGE.credential, toBase64Url(credential.rawId));

    setStatus("Device registration completed.");

    openDashboard();
  } catch (error) {
    console.error("[warn] Registration failed:", error);

    if (error.name === "NotAllowedError") {
      setStatus("Authentication was cancelled or timed out.");
    } else {
      setStatus(error.message || "Device registration failed.");
    }
  } finally {
    $("authenticate").disabled = false;
  }
}

// Authenticate using registered device
async function authenticateDevice() {
  if (!checkSupport()) return;

  const savedCredential = getCredential();

  if (!savedCredential) {
    await registerDevice();
    return;
  }

  $("authenticate").disabled = true;
  setStatus("Waiting for device authentication...");

  try {
    const credential = await navigator.credentials.get({
      publicKey: {
        challenge: randomBytes(),

        allowCredentials: [
          {
            type: "public-key",
            id: fromBase64Url(savedCredential),
            transports: ["internal"],
          },
        ],

        userVerification: "required",
        timeout: 60000,
      },
    });

    if (!credential) {
      throw new Error("Authentication failed.");
    }

    // Check the user-verification flag in authenticator data.
    // The authenticator data begins with a 32-byte RP ID hash.
    const authenticatorData = new Uint8Array(
      credential.response.authenticatorData,
    );

    const flags = authenticatorData[32];

    const userVerified = (flags & 0x04) !== 0;

    if (!userVerified) {
      throw new Error("Device verification was not completed.");
    }

    setStatus("Authentication completed.");

    openDashboard();
  } catch (error) {
    console.error("[warn] Authentication failed:", error);

    if (error.name === "NotAllowedError") {
      setStatus("Authentication was cancelled or timed out.");
    } else {
      setStatus(error.message || "Unable to authenticate.");
    }
  } finally {
    $("authenticate").disabled = false;
  }
}

// Dashboard access
function openDashboard() {
  authenticated = true;

  $("authScreen").classList.add("hidden");
  $("dashboard").classList.remove("hidden");

  renderIssued();
}

function lockDashboard() {
  authenticated = false;

  currentToken = null;

  $("qrPanel").classList.add("hidden");
  $("dashboard").classList.add("hidden");
  $("authScreen").classList.remove("hidden");

  prepareAuth();
}

$("authenticate").addEventListener("click", async () => {
  if (getCredential()) {
    await authenticateDevice();
  } else {
    await registerDevice();
  }
});

$("lockButton").addEventListener("click", lockDashboard);

// Transaction management
function readIssued() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE.issued) || "[]");
  } catch {
    return [];
  }
}

function writeIssued(items) {
  localStorage.setItem(STORAGE.issued, JSON.stringify(items));
}

function setType(type) {
  transactionType = type;

  $("addType").classList.toggle("active", type === "add");

  $("deductType").classList.toggle("active", type === "deduct");

  $("message").textContent = "";
}

$("addType").addEventListener("click", () => {
  setType("add");
});

$("deductType").addEventListener("click", () => {
  setType("deduct");
});

function renderIssued() {
  if (!authenticated) return;

  const list = $("issuedList");
  list.replaceChildren();

  const items = readIssued().slice().reverse().slice(0, 12);

  if (!items.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "No transactions issued yet.";
    list.appendChild(empty);
    return;
  }

  items.forEach((item) => {
    const row = document.createElement("div");
    row.className = "issued-item";

    const details = document.createElement("div");

    const name = document.createElement("div");
    name.className = "issued-name";
    name.textContent =
      item.type === "add" ? "Points issued" : "Points deducted";

    const date = document.createElement("div");
    date.className = "issued-date";
    date.textContent = new Date(item.createdAt).toLocaleString();

    const status = document.createElement("span");
    status.className = "issued-status";

    status.textContent = item.used
      ? "Completed"
      : Date.now() > item.expiresAt
        ? "Expired"
        : "Awaiting scan";

    details.append(name, date, status);

    const amount = document.createElement("strong");
    amount.className =
      "issued-amount " + (item.type === "add" ? "add-color" : "deduct-color");

    amount.textContent = `${item.type === "add" ? "+" : "−"}${item.amount} PTS`;

    row.append(details, amount);
    list.appendChild(row);
  });
}

function generateTransaction() {
  if (!authenticated) return;

  const amount = Number($("amount").value);

  if (!Number.isSafeInteger(amount) || amount < 1 || amount > 1000000) {
    $("message").textContent = "Enter a valid point amount.";
    return;
  }

  if (typeof QRCode === "undefined") {
    $("message").textContent = "QR generator could not load.";
    return;
  }

  const token = crypto.randomUUID();

  const transaction = {
    token,
    type: transactionType,
    amount,
    createdAt: Date.now(),
    expiresAt: Date.now() + 300000,
    used: false,
  };

  const issued = readIssued();

  issued.push(transaction);
  writeIssued(issued);

  currentToken = token;

  $("qrCode").replaceChildren();

  new QRCode($("qrCode"), {
    text: JSON.stringify({
      app: "LINE_REWARDS",
      version: 1,
      token,
    }),
    width: 200,
    height: 200,
    colorDark: "#292923",
    colorLight: "#ffffff",
    correctLevel: QRCode.CorrectLevel.H,
  });

  $("qrTitle").textContent =
    transactionType === "add" ? "Add points" : "Deduct points";

  $("qrAmount").textContent =
    `${transactionType === "add" ? "+" : "−"}${amount} PTS`;

  $("reference").textContent = `REFERENCE: ${token}`;

  $("qrPanel").classList.remove("hidden");
  $("message").textContent = "";

  renderIssued();

  $("qrPanel").scrollIntoView({
    behavior: "smooth",
    block: "start",
  });
}

$("generate").addEventListener("click", generateTransaction);

$("newQR").addEventListener("click", () => {
  currentToken = null;
  $("qrPanel").classList.add("hidden");
  $("amount").focus();
});

$("downloadQR").addEventListener("click", () => {
  const qr =
    $("qrCode").querySelector("canvas") || $("qrCode").querySelector("img");

  if (!qr || !currentToken) return;

  const url = qr.tagName === "CANVAS" ? qr.toDataURL("image/png") : qr.src;

  const link = document.createElement("a");

  link.href = url;
  link.download = `rewards-${transactionType}-${currentToken}.png`;

  link.click();
});

// Refresh activity when other tabs update transactions.
window.addEventListener("storage", (event) => {
  if (event.key === STORAGE.issued && authenticated) {
    renderIssued();
  }
});

// Every page load starts locked.
prepareAuth();
