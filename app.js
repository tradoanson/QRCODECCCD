const GOOGLE_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbzny0oty_xvil-giEvnC6tLWYLwxIp6Tf3bRYmUykgRUm9iCHSpvS97uFdjSQsfxH4krQ/exec";

const elements = {
  reader: document.getElementById("reader"),
  form: document.getElementById("cccdForm"),
  messageBox: document.getElementById("messageBox"),
  badge: document.getElementById("connectionBadge"),
  startScanBtn: document.getElementById("startScanBtn"),
  stopScanBtn: document.getElementById("stopScanBtn"),
  photoScanBtn: document.getElementById("photoScanBtn"),
  qrImageInput: document.getElementById("qrImageInput"),
  manualBtn: document.getElementById("manualBtn"),
  pasteQrBtn: document.getElementById("pasteQrBtn"),
  resetBtn: document.getElementById("resetBtn"),
  saveBtn: document.getElementById("saveBtn"),
  scanNextBtn: document.getElementById("scanNextBtn"),
};

const fieldNames = [
  "so_cccd",
  "so_cmnd_cu",
  "ho_ten",
  "ngay_sinh",
  "gioi_tinh",
  "dia_chi_thuong_tru",
  "ngay_cap_cccd",
  "so_dien_thoai",
  "cong_vao",
  "noi_dung_lien_he",
  "nhap_tay",
  "raw_qr",
  "ghi_chu",
];

let qrScanner = null;
let isScanning = false;
let lastRawText = "";
let lastScanHintAt = 0;

document.addEventListener("DOMContentLoaded", () => {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("service-worker.js").then((registration) => {
      registration.update().catch(() => {});
    }).catch(() => {});
  }

  bindEvents();
  updateEnvironmentMessage();
});

function bindEvents() {
  elements.startScanBtn.addEventListener("click", startScan);
  elements.stopScanBtn.addEventListener("click", stopScan);
  elements.photoScanBtn.addEventListener("click", openPhotoScanner);
  elements.qrImageInput.addEventListener("change", scanQrImage);
  elements.manualBtn.addEventListener("click", enableManualEntry);
  elements.pasteQrBtn.addEventListener("click", pasteQrText);
  elements.resetBtn.addEventListener("click", resetForm);
  elements.scanNextBtn.addEventListener("click", scanNext);
  elements.form.addEventListener("submit", saveToGoogleSheet);

  document.getElementById("so_cccd").addEventListener("input", onlyDigits);
  document.getElementById("so_cmnd_cu").addEventListener("input", onlyDigits);
}

function updateEnvironmentMessage() {
  if (!window.isSecureContext) {
    setMessage("Website chưa chạy HTTPS. Camera thường chỉ hoạt động trên HTTPS hoặc localhost.", "error");
    elements.badge.textContent = "Cần HTTPS";
    return;
  }

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    setMessage("Trình duyệt hiện tại không hỗ trợ camera. Hãy thử Safari hoặc Chrome.", "error");
    elements.badge.textContent = "Không hỗ trợ";
    return;
  }

  setMessage("Sẵn sàng quét. Hãy bấm bắt đầu quét và cấp quyền camera khi được hỏi.", "info");
}

async function startScan() {
  if (isScanning) return;

  if (!window.Html5Qrcode) {
    setMessage("Thư viện quét QR chưa tải xong. Hãy kiểm tra kết nối mạng rồi thử lại.", "error");
    return;
  }

  if (!window.isSecureContext) {
    setMessage("Không thể mở camera vì website chưa chạy HTTPS.", "error");
    return;
  }

  try {
    elements.reader.innerHTML = "";
    qrScanner = new Html5Qrcode("reader", getScannerOptions());
    const cameraConfig = await getPreferredCameraConfig();

    await qrScanner.start(
      cameraConfig,
      {
        fps: 15,
        disableFlip: false,
        experimentalFeatures: {
          useBarCodeDetectorIfSupported: true,
        },
      },
      handleQrSuccess,
      handleQrFailure
    );

    isScanning = true;
    setScannerButtons(true);
    elements.badge.textContent = "Đang quét";
    setMessage("Đưa QR CCCD vào khung camera, giữ cách khoảng 15-25 cm. Nếu chưa đọc được, bấm Chụp ảnh QR.", "info");
  } catch (error) {
    setScannerButtons(false);
    restoreReaderPlaceholder();
    setMessage(`Không mở được camera: ${getCameraErrorMessage(error)}`, "error");
  }
}

function getScannerOptions() {
  if (!window.Html5QrcodeSupportedFormats) return {};

  return {
    formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
  };
}

async function getPreferredCameraConfig() {
  try {
    const cameras = await Html5Qrcode.getCameras();
    if (!cameras || cameras.length === 0) {
      return { facingMode: { ideal: "environment" } };
    }

    const backCamera = cameras.find((camera) =>
      /back|rear|environment|sau|camera 0/i.test(camera.label || "")
    );

    if (backCamera) return backCamera.id;
    return { facingMode: { ideal: "environment" } };
  } catch (error) {
    return { facingMode: { ideal: "environment" } };
  }
}

function handleQrFailure() {
  if (!isScanning) return;

  const now = Date.now();
  if (now - lastScanHintAt < 6500) return;

  lastScanHintAt = now;
  setMessage("Đang tìm QR. Hãy đưa mã vào giữa camera, đủ sáng, không rung và tránh phản chiếu.", "info");
}

async function stopScan() {
  if (!qrScanner || !isScanning) return;

  try {
    await qrScanner.stop();
    await qrScanner.clear();
  } catch (error) {
    console.warn(error);
  } finally {
    qrScanner = null;
    isScanning = false;
    setScannerButtons(false);
    elements.badge.textContent = "Đã dừng";
    restoreReaderPlaceholder();
  }
}

async function handleQrSuccess(rawText) {
  if (!rawText || rawText === lastRawText) return;
  lastRawText = rawText;

  await stopScan();

  const parsed = parseCCCD(rawText);
  if (!parsed.isValid) {
    setFieldValue("raw_qr", rawText);
    setFieldValue("nhap_tay", "Không");
    setMessage(parsed.message || "QR không hợp lệ hoặc không đọc được dữ liệu CCCD.", "error");
    return;
  }

  fillForm({
    ...parsed.data,
    nhap_tay: "Không",
    raw_qr: rawText,
  });

  setMessage("Đã quét xong. Hãy kiểm tra thông tin, chọn cổng vào rồi bấm lưu.", "success");
  document.getElementById("cong_vao").focus();
}

async function openPhotoScanner() {
  await stopScan();
  elements.qrImageInput.value = "";
  elements.qrImageInput.click();
}

async function scanQrImage(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;

  if (!window.Html5Qrcode) {
    setMessage("Thư viện quét QR chưa tải xong. Hãy kiểm tra mạng rồi thử lại.", "error");
    return;
  }

  setMessage("Đang đọc QR từ ảnh vừa chọn.", "info");

  const scanner = new Html5Qrcode("reader", getScannerOptions());

  try {
    const rawText = await scanner.scanFile(file, true);
    await scanner.clear();
    lastRawText = "";
    await handleQrSuccess(rawText);
  } catch (error) {
    try {
      await scanner.clear();
    } catch (clearError) {
      console.warn(clearError);
    }
    restoreReaderPlaceholder();
    setMessage("Chưa đọc được QR từ ảnh. Hãy chụp rõ phần QR, đủ sáng, không bị lóa rồi thử lại.", "error");
  }
}

function parseCCCD(rawText) {
  const raw = String(rawText || "").trim();
  const parts = raw.split("|").map((item) => item.trim());

  if (parts.length < 6) {
    return {
      isValid: false,
      message: "QR không đúng định dạng CCCD. Dữ liệu CCCD thường được phân tách bằng ký tự |.",
    };
  }

  const data = {
    so_cccd: normalizeDigits(parts[0]),
    so_cmnd_cu: normalizeDigits(parts[1]),
    ho_ten: normalizeName(parts[2]),
    ngay_sinh: normalizeDate(parts[3]),
    gioi_tinh: parts[4] || "",
    dia_chi_thuong_tru: parts[5] || "",
    ngay_cap_cccd: normalizeDate(parts[6]),
  };

  if (!/^\d{12}$/.test(data.so_cccd)) {
    return {
      isValid: false,
      message: "Không tìm thấy số CCCD 12 số trong QR.",
    };
  }

  if (!data.ho_ten) {
    return {
      isValid: false,
      message: "Không tìm thấy họ tên trong QR CCCD.",
    };
  }

  return { isValid: true, data };
}

function normalizeDate(value) {
  const digits = normalizeDigits(value);
  if (!/^\d{8}$/.test(digits)) return value || "";

  const yyyy = digits.slice(0, 4);
  const mm = digits.slice(4, 6);
  const dd = digits.slice(6, 8);

  if (isLikelyYear(yyyy) && isValidDateParts(dd, mm, yyyy)) {
    return `${dd}/${mm}/${yyyy}`;
  }

  const dd2 = digits.slice(0, 2);
  const mm2 = digits.slice(2, 4);
  const yyyy2 = digits.slice(4, 8);

  if (isLikelyYear(yyyy2) && isValidDateParts(dd2, mm2, yyyy2)) {
    return `${dd2}/${mm2}/${yyyy2}`;
  }

  return value || "";
}

function isLikelyYear(year) {
  const number = Number(year);
  return number >= 1900 && number <= 2100;
}

function isValidDateParts(day, month, year) {
  const d = Number(day);
  const m = Number(month);
  const y = Number(year);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

function normalizeDigits(value) {
  return String(value || "").replace(/\D/g, "");
}

function normalizeName(value) {
  return String(value || "").trim().replace(/\s+/g, " ").toUpperCase();
}

function onlyDigits(event) {
  event.target.value = normalizeDigits(event.target.value);
}

function enableManualEntry() {
  stopScan();
  resetForm(false);
  setFieldValue("nhap_tay", "Có");
  setFieldValue("raw_qr", "");
  setMessage("Đã bật nhập tay. Hãy nhập tối thiểu họ tên, sau đó bấm lưu.", "warning");
  document.getElementById("ho_ten").focus();
}

async function pasteQrText() {
  await stopScan();

  const rawText = window.prompt("Dán nguyên chuỗi đọc được từ QR CCCD vào đây để kiểm tra parse:");
  if (!rawText || !rawText.trim()) {
    setMessage("Chưa có dữ liệu QR để kiểm tra.", "warning");
    return;
  }

  lastRawText = "";
  await handleQrSuccess(rawText.trim());
}

function resetForm(showMessage = true) {
  elements.form.reset();
  setFieldValue("nhap_tay", "Không");
  setFieldValue("raw_qr", "");
  lastRawText = "";
  elements.saveBtn.disabled = false;
  elements.saveBtn.textContent = "Lưu Google Sheet";
  if (showMessage) setMessage("Đã làm mới form.", "info");
}

function scanNext() {
  resetForm(false);
  startScan();
}

async function saveToGoogleSheet(event) {
  event.preventDefault();

  const payload = getFormData();
  const validation = validatePayload(payload);
  if (!validation.ok) {
    setMessage(validation.message, "error");
    return;
  }

  if (!GOOGLE_SCRIPT_URL || GOOGLE_SCRIPT_URL.includes("THAY_BANG_URL_APPS_SCRIPT")) {
    setMessage("Bạn chưa thay URL Google Apps Script trong file app.js.", "error");
    return;
  }

  elements.saveBtn.disabled = true;
  elements.saveBtn.textContent = "Đang lưu...";
  setMessage("Đang gửi dữ liệu lên Google Sheet.", "info");

  try {
    const response = await fetch(GOOGLE_SCRIPT_URL, {
      method: "POST",
      mode: "cors",
      headers: {
        "Content-Type": "text/plain;charset=utf-8",
      },
      body: JSON.stringify(payload),
    });

    const result = await response.json();

    if (!result.success) {
      const type = result.warning ? "warning" : "error";
      setMessage(result.message || "Không lưu được dữ liệu.", type);
      elements.saveBtn.disabled = false;
      elements.saveBtn.textContent = "Lưu Google Sheet";
      return;
    }

    const warningText = result.warning ? ` ${result.warning}` : "";
    setMessage(`${result.message || "Lưu thành công."}${warningText}`, result.warning ? "warning" : "success");
    elements.saveBtn.textContent = "Đã lưu";
  } catch (error) {
    setMessage(`Lỗi kết nối Google Apps Script: ${error.message}`, "error");
    elements.saveBtn.disabled = false;
    elements.saveBtn.textContent = "Lưu Google Sheet";
  }
}

function validatePayload(payload) {
  if (payload.so_cccd && !/^\d{12}$/.test(payload.so_cccd)) {
    return { ok: false, message: "Số CCCD phải gồm đúng 12 chữ số." };
  }

  if (!payload.so_cccd && !payload.ho_ten) {
    return { ok: false, message: "Nếu không có số CCCD thì cần nhập họ tên." };
  }

  if (!payload.noi_dung_lien_he) {
    return { ok: false, message: "Vui lòng nhập nội dung liên hệ." };
  }

  if (!payload.cong_vao) {
    return { ok: false, message: "Vui lòng chọn cổng vào." };
  }

  return { ok: true };
}

function getFormData() {
  const data = {};
  for (const name of fieldNames) {
    data[name] = getFieldValue(name);
  }
  data.so_cccd = normalizeDigits(data.so_cccd);
  data.so_cmnd_cu = normalizeDigits(data.so_cmnd_cu);
  data.so_dien_thoai = normalizeDigits(data.so_dien_thoai);
  data.ho_ten = normalizeName(data.ho_ten);
  return data;
}

function fillForm(data) {
  for (const [key, value] of Object.entries(data)) {
    setFieldValue(key, value);
  }
}

function getFieldValue(name) {
  const field = document.getElementById(name);
  return field ? field.value.trim() : "";
}

function setFieldValue(name, value) {
  const field = document.getElementById(name);
  if (field) field.value = value || "";
}

function setScannerButtons(scanning) {
  elements.startScanBtn.disabled = scanning;
  elements.stopScanBtn.disabled = !scanning;
}

function setMessage(message, type = "info") {
  elements.messageBox.textContent = message;
  elements.messageBox.className = `message message-${type}`;
}

function restoreReaderPlaceholder() {
  elements.reader.innerHTML = `
    <div class="reader-placeholder">
      <strong>Camera</strong>
      <span>Bấm bắt đầu quét để mở camera sau</span>
    </div>
  `;
}

function getCameraErrorMessage(error) {
  const message = String(error && (error.message || error.name || error));
  if (/NotAllowed|Permission|denied/i.test(message)) return "trình duyệt bị từ chối quyền camera.";
  if (/NotFound|DevicesNotFound/i.test(message)) return "không tìm thấy camera.";
  if (/NotReadable|TrackStart/i.test(message)) return "camera đang được ứng dụng khác sử dụng.";
  return message;
}
