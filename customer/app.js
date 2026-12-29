const LIFF_ID = "YOUR_LIFF_ID";

const STORAGE = {
  issued: "rewards_issued_v1",
  accounts: "rewards_accounts_v1",
  ledger: "rewards_ledger_v1",
};

const $ = (id) => document.getElementById(id);

let memberId = "local-member";
let account = {
  points: 0,
  history: [],
};

let cameraStream = null;
let scanning = false;
let scanFrame = null;
let processing = false;

function isMobile() {
  const ua = navigator.userAgent;

  return (
    /Android|iPhone|iPad|iPod|Mobile/i.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

function read(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : JSON.parse(value);
  } catch {
    return fallback;
  }
}

function write(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function loadAccount() {
  const accounts = read(STORAGE.accounts, {});

  account = accounts[memberId] || {
    points: 0,
    history: [],
  };

  if (
    !Number.isSafeInteger(account.points) ||
    account.points < 0 ||
    !Array.isArray(account.history)
  ) {
    account = {
      points: 0,
      history: [],
    };
  }
}

function saveAccount() {
  const accounts = read(STORAGE.accounts, {});

  accounts[memberId] = account;

  write(STORAGE.accounts, accounts);
}

function render() {
  $("points").textContent = account.points.toLocaleString();

  $("memberId").textContent =
    memberId === "local-member" ? "MEMBER" : memberId.slice(0, 8).toUpperCase();

  const history = $("history");
  history.replaceChildren();

  if (!account.history.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "No activity yet.";
    history.appendChild(empty);
    return;
  }

  account.history.slice(0, 15).forEach((item) => {
    const row = document.createElement("div");
    row.className = "history-item";

    const details = document.createElement("div");

    const name = document.createElement("div");
    name.className = "history-name";
    name.textContent = item.label;

    const date = document.createElement("div");
    date.className = "history-date";
    date.textContent = new Date(item.date).toLocaleString();

    details.append(name, date);

    const amount = document.createElement("strong");
    amount.className =
      "history-amount " + (item.amount > 0 ? "positive" : "negative");

    amount.textContent = `${item.amount > 0 ? "+" : ""}${item.amount} PTS`;

    row.append(details, amount);
    history.appendChild(row);
  });
}

function showResult(title, amount, description) {
  $("resultTitle").textContent = title;

  $("resultAmount").textContent =
    `${amount > 0 ? "+" : ""}${amount.toLocaleString()} PTS`;

  $("resultAmount").className =
    "result-amount " + (amount > 0 ? "positive" : "negative");

  $("resultDescription").textContent = description;

  $("result").classList.remove("hidden");

  $("result").scrollIntoView({
    behavior: "smooth",
    block: "center",
  });
}

function processTransaction(token) {
  if (processing) return;

  processing = true;

  try {
    const issued = read(STORAGE.issued, []);

    const transaction = issued.find((item) => item.token === token);

    if (!transaction) {
      throw new Error("This transaction could not be found.");
    }

    if (transaction.used) {
      throw new Error("This QR code has already been used.");
    }

    if (Date.now() > transaction.expiresAt) {
      throw new Error("This QR code has expired.");
    }

    if (
      !Number.isSafeInteger(transaction.amount) ||
      transaction.amount <= 0 ||
      !["add", "deduct"].includes(transaction.type)
    ) {
      throw new Error("Invalid transaction.");
    }

    const change =
      transaction.type === "add" ? transaction.amount : -transaction.amount;

    if (account.points + change < 0) {
      throw new Error("You do not have enough points.");
    }

    // Update the customer account.
    account.points += change;

    const label =
      transaction.type === "add" ? "Points collected" : "Points deducted";

    account.history.unshift({
      label,
      amount: change,
      date: new Date().toISOString(),
      token,
    });

    // Mark the transaction as used.
    transaction.used = true;
    transaction.usedAt = Date.now();
    transaction.usedBy = memberId;

    // Save all changes.
    write(STORAGE.issued, issued);

    saveAccount();

    const ledger = read(STORAGE.ledger, []);

    ledger.push({
      token,
      memberId,
      type: transaction.type,
      amount: transaction.amount,
      date: new Date().toISOString(),
    });

    write(STORAGE.ledger, ledger);

    render();

    showResult(
      transaction.type === "add" ? "Points collected" : "Points deducted",
      change,
      transaction.type === "add"
        ? "Your points have been added to your balance."
        : "Your points have been deducted from your balance.",
    );
  } catch (error) {
    showResult("Transaction unsuccessful", 0, error.message);
    $("resultAmount").textContent = "NOT COMPLETED";
    $("resultAmount").className = "result-amount";
  } finally {
    processing = false;
  }
}

// Camera scanner
async function startScanner() {
  if (!navigator.mediaDevices?.getUserMedia) {
    alert("Camera access requires HTTPS.");
    return;
  }

  if (typeof jsQR === "undefined") {
    alert("QR scanner could not load.");
    return;
  }

  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: "environment" },
      },
    });

    const video = $("video");

    video.srcObject = cameraStream;
    await video.play();

    $("scanner").classList.remove("hidden");
    $("scannerStatus").textContent = "Point your camera at a QR code.";

    scanning = true;
    processing = false;

    scanLoop();
  } catch (error) {
    console.error("[warn] Camera error:", error);

    alert(
      error.name === "NotAllowedError"
        ? "Please allow camera access."
        : "Could not open the camera.",
    );
  }
}

function scanLoop() {
  if (!scanning) return;

  const video = $("video");

  if (video.readyState === video.HAVE_ENOUGH_DATA && video.videoWidth > 0) {
    const canvas = document.createElement("canvas");

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    const context = canvas.getContext("2d", {
      willReadFrequently: true,
    });

    context.drawImage(video, 0, 0, canvas.width, canvas.height);

    const image = context.getImageData(0, 0, canvas.width, canvas.height);

    const code = jsQR(image.data, image.width, image.height, {
      inversionAttempts: "attemptBoth",
    });

    if (code) {
      handleQRCode(code.data);
      return;
    }
  }

  scanFrame = requestAnimationFrame(scanLoop);
}

function handleQRCode(raw) {
  let payload;

  try {
    payload = JSON.parse(raw);
  } catch {
    $("scannerStatus").textContent = "Invalid QR code. Please try again.";

    scanFrame = requestAnimationFrame(scanLoop);
    return;
  }

  if (
    payload.app !== "LINE_REWARDS" ||
    payload.version !== 1 ||
    typeof payload.token !== "string"
  ) {
    $("scannerStatus").textContent =
      "This QR code is not a rewards transaction.";

    scanFrame = requestAnimationFrame(scanLoop);
    return;
  }

  stopScanner();

  processTransaction(payload.token);
}

function stopScanner() {
  scanning = false;

  if (scanFrame !== null) {
    cancelAnimationFrame(scanFrame);
    scanFrame = null;
  }

  if (cameraStream) {
    cameraStream.getTracks().forEach((track) => track.stop());
    cameraStream = null;
  }

  $("video").srcObject = null;
  $("scanner").classList.add("hidden");
}

$("scanButton").addEventListener("click", startScanner);

$("closeScanner").addEventListener("click", stopScanner);

$("resultDone").addEventListener("click", () => {
  $("result").classList.add("hidden");
});

// Sync changes from other tabs using the same browser.
window.addEventListener("storage", (event) => {
  if (event.key === STORAGE.accounts || event.key === STORAGE.issued) {
    loadAccount();
    render();
  }
});

async function initialize() {
  if (!isMobile()) {
    $("unsupported").classList.remove("hidden");
    $("unsupported").style.display = "flex";
    return;
  }

  if (LIFF_ID !== "YOUR_LIFF_ID") {
    try {
      await liff.init({ liffId: LIFF_ID });

      if (!liff.isLoggedIn()) {
        liff.login();
        return;
      }

      const profile = await liff.getProfile();

      memberId = profile.userId;
    } catch (error) {
      console.error("[warn] LINE initialization failed:", error);
      alert("Unable to connect to LINE. Please try again.");
      return;
    }
  }

  loadAccount();
  render();

  $("app").classList.remove("hidden");
}

initialize();
