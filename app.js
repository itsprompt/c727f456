const CONFIG = {
  LIFF_ID: "YOUR_LIFF_ID",
  APP_NAME: "LINE_REWARDS",
};

const STORAGE = {
  accounts: "rewards_accounts_v1",
  ledger: "rewards_ledger_v1",
  issued: "rewards_issued_v1",
};

const $ = (id) => document.getElementById(id);

let memberId = "local-member";
let memberName = "Member";
let cameraStream = null;
let scanFrame = null;
let scanning = false;
let processing = false;
let currentSection = "home";

function readStorage(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function writeStorage(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function getAccounts() {
  return readStorage(STORAGE.accounts, {});
}

function getLedger() {
  return readStorage(STORAGE.ledger, []);
}

function getIssued() {
  return readStorage(STORAGE.issued, []);
}

function getBalance() {
  const account = getAccounts()[memberId];

  if (typeof account === "number") return account;
  return Number(account?.points || 0);
}

function setBalance(points) {
  const accounts = getAccounts();
  const previous = accounts[memberId];

  accounts[memberId] = {
    ...(typeof previous === "object" && previous ? previous : {}),
    points,
  };

  writeStorage(STORAGE.accounts, accounts);
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString();
}

function formatDate(value) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "Recently";

  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function getMemberTransactions() {
  return getLedger()
    .filter((item) => item.memberId === memberId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function createActivityItem(transaction) {
  const isAdd = transaction.type === "ADD";
  const amount = Number(transaction.amount || 0);

  const item = document.createElement("div");
  item.className = "activity-item";

  const symbol = document.createElement("div");
  symbol.className = "activity-symbol";
  symbol.textContent = isAdd ? "+" : "−";

  const info = document.createElement("div");
  info.className = "activity-info";

  const title = document.createElement("strong");
  title.textContent = isAdd ? "Points received" : "Points used";

  const date = document.createElement("small");
  date.textContent = formatDate(transaction.createdAt);

  info.append(title, date);

  const value = document.createElement("div");
  value.className = `activity-amount ${isAdd ? "positive" : "negative"}`;
  value.textContent = `${isAdd ? "+" : "−"}${formatNumber(amount)}`;

  item.append(symbol, info, value);
  return item;
}

function renderList(containerId, transactions, limit = Infinity) {
  const container = $(containerId);
  container.replaceChildren();

  if (!transactions.length) {
    const empty = document.createElement("div");
    empty.className = "empty-activity";
    empty.textContent = "Your transactions will appear here.";
    container.append(empty);
    return;
  }

  transactions.slice(0, limit).forEach((transaction) => {
    container.append(createActivityItem(transaction));
  });
}

function render() {
  const balance = formatNumber(getBalance());
  const transactions = getMemberTransactions();

  $("homeBalance").textContent = balance;
  $("pointsBalance").textContent = balance;
  $("activityBalance").textContent = balance;

  $("pointsMemberName").textContent = memberName;
  $("pointsMemberId").textContent =
    memberId === "local-member" ? "LOCAL ACCOUNT" : "LINE MEMBER";

  renderList("homeActivity", transactions, 3);
  renderList("pointsActivity", transactions, 5);
  renderList("allActivity", transactions);
}

function showSection(name) {
  const section = $(`${name}Section`);
  if (!section) return;

  currentSection = name;

  document.querySelectorAll(".app-section").forEach((element) => {
    element.classList.toggle("active", element === section);
  });

  document.querySelectorAll(".nav-item").forEach((button) => {
    button.classList.toggle("active", button.dataset.section === name);
  });

  window.scrollTo({ top: 0, behavior: "smooth" });
  render();
}

function showToast(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.remove("hidden");

  clearTimeout(showToast.timeout);
  showToast.timeout = setTimeout(() => {
    toast.classList.add("hidden");
  }, 2800);
}

function showResult(success, title, description) {
  $("resultSymbol").textContent = success ? "✓" : "×";
  $("resultEyebrow").textContent = success
    ? "TRANSACTION COMPLETE"
    : "TRANSACTION UNAVAILABLE";

  $("resultTitle").textContent = title;
  $("resultDescription").textContent = description;

  $("resultScreen").classList.remove("hidden");
}

function parseQRCode(value) {
  try {
    const data = JSON.parse(value);

    if (
      data.app !== CONFIG.APP_NAME ||
      data.version !== 1 ||
      typeof data.token !== "string"
    ) {
      return null;
    }

    return data;
  } catch {
    return null;
  }
}

function processTransaction(payload) {
  const issued = getIssued();
  const index = issued.findIndex((item) => item.token === payload.token);

  if (index === -1) {
    showResult(
      false,
      "QR code not recognized.",
      "This QR code could not be found. Please ask the administrator to generate a new one.",
    );
    return;
  }

  const transaction = issued[index];

  if (transaction.used) {
    showResult(
      false,
      "QR code already used.",
      "This transaction has already been redeemed.",
    );
    return;
  }

  if (Date.now() > Number(transaction.expiresAt)) {
    showResult(
      false,
      "QR code expired.",
      "This QR code has expired. Please ask the administrator for a new one.",
    );
    return;
  }

  const amount = Number(transaction.amount);

  if (
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    !["ADD", "DEDUCT"].includes(transaction.type)
  ) {
    showResult(
      false,
      "Invalid transaction.",
      "The transaction information is invalid.",
    );
    return;
  }

  const currentBalance = getBalance();

  if (transaction.type === "DEDUCT" && currentBalance < amount) {
    showResult(
      false,
      "Not enough points.",
      "Your current balance is not enough to complete this transaction.",
    );
    return;
  }

  const nextBalance =
    transaction.type === "ADD"
      ? currentBalance + amount
      : currentBalance - amount;

  if (!Number.isSafeInteger(nextBalance) || nextBalance < 0) {
    showResult(false, "Transaction unavailable.", "Please try again.");
    return;
  }

  transaction.used = true;
  transaction.usedAt = new Date().toISOString();
  transaction.memberId = memberId;

  issued[index] = transaction;
  writeStorage(STORAGE.issued, issued);

  setBalance(nextBalance);

  const ledger = getLedger();

  ledger.push({
    id: crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random()}`,
    memberId,
    token: transaction.token,
    type: transaction.type,
    amount,
    createdAt: new Date().toISOString(),
  });

  writeStorage(STORAGE.ledger, ledger);

  render();

  if (transaction.type === "ADD") {
    showResult(
      true,
      "Points received.",
      `${formatNumber(amount)} points have been added. Your new balance is ${formatNumber(nextBalance)} points.`,
    );
  } else {
    showResult(
      true,
      "Points used.",
      `${formatNumber(amount)} points have been deducted. Your new balance is ${formatNumber(nextBalance)} points.`,
    );
  }
}

async function startScanner() {
  stopScanner();

  if (!navigator.mediaDevices?.getUserMedia) {
    $("scannerStatus").textContent =
      "Camera access is unavailable in this browser.";
    return;
  }

  if (!window.jsQR) {
    $("scannerStatus").textContent =
      "The QR scanner library could not be loaded.";
    return;
  }

  try {
    $("scannerStatus").textContent = "Requesting camera access…";

    cameraStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1280 },
        height: { ideal: 1280 },
      },
    });

    const video = $("camera");
    video.srcObject = cameraStream;
    await video.play();

    scanning = true;
    processing = false;

    $("scannerStatus").textContent = "Position the QR code inside the frame.";

    scanFrame = requestAnimationFrame(scanLoop);
  } catch (error) {
    $("scannerStatus").textContent =
      error.name === "NotAllowedError"
        ? "Camera permission was denied. Allow camera access and try again."
        : "Could not start the camera. Please try again.";
  }
}

function scanLoop() {
  if (!scanning || processing) return;

  const video = $("camera");
  const canvas = $("scannerCanvas");
  const context = canvas.getContext("2d", {
    willReadFrequently: true,
  });

  if (video.readyState >= video.HAVE_ENOUGH_DATA) {
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    context.drawImage(video, 0, 0, canvas.width, canvas.height);

    const image = context.getImageData(0, 0, canvas.width, canvas.height);

    const result = jsQR(image.data, image.width, image.height, {
      inversionAttempts: "dontInvert",
    });

    if (result?.data) {
      processing = true;
      stopScanner();

      const payload = parseQRCode(result.data);

      if (!payload) {
        showResult(
          false,
          "Invalid QR code.",
          "This is not a valid Rewards transaction QR code.",
        );
        return;
      }

      processTransaction(payload);
      return;
    }
  }

  scanFrame = requestAnimationFrame(scanLoop);
}

function stopScanner() {
  scanning = false;

  if (scanFrame) {
    cancelAnimationFrame(scanFrame);
    scanFrame = null;
  }

  if (cameraStream) {
    cameraStream.getTracks().forEach((track) => track.stop());
    cameraStream = null;
  }

  $("camera").srcObject = null;
}

async function openScanner() {
  $("resultScreen").classList.add("hidden");
  $("scannerScreen").classList.remove("hidden");
  $("scannerStatus").textContent = "Starting camera…";

  await startScanner();
}

function closeScanner() {
  stopScanner();
  $("scannerScreen").classList.add("hidden");
}

async function initializeLIFF() {
  if (!CONFIG.LIFF_ID || CONFIG.LIFF_ID === "YOUR_LIFF_ID") {
    return;
  }

  if (!window.liff) {
    showToast("LINE could not be loaded.");
    return;
  }

  try {
    await liff.init({ liffId: CONFIG.LIFF_ID });

    if (!liff.isLoggedIn()) {
      liff.login();
      return;
    }

    const profile = await liff.getProfile();

    memberId = profile.userId;
    memberName = profile.displayName || "Member";

    $("greeting").textContent = `Welcome back, ${memberName}.`;
    $("profileInitial").textContent = memberName.charAt(0).toUpperCase();

    $("homeMemberLabel").textContent = "LINE MEMBER";

    render();
  } catch (error) {
    console.error("LIFF initialization failed:", error);
    showToast("Could not load your LINE profile.");
  }
}

function initialize() {
  document.querySelectorAll("[data-section]").forEach((button) => {
    button.addEventListener("click", () => {
      showSection(button.dataset.section);
    });
  });

  $("openScanner").addEventListener("click", openScanner);
  $("pointsScan").addEventListener("click", openScanner);
  $("closeScanner").addEventListener("click", closeScanner);
  $("retryCamera").addEventListener("click", startScanner);

  $("resultDone").addEventListener("click", () => {
    $("resultScreen").classList.add("hidden");
    showSection(currentSection);
  });

  render();
  initializeLIFF();
}

document.addEventListener("DOMContentLoaded", initialize);
window.addEventListener("pagehide", stopScanner);
