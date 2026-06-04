const GOOGLE_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbyDrZtMwo6KobO0gMOwMttXrWuBy4p19cEQeWxqAW0rPG_JONz2mqtyCxMpeaWLYkb0fw/exec";

const elements = {
  reader: document.getElementById("reader"),
  form: document.getElementById("cccdForm"),
  messageBox: document.getElementById("messageBox"),
  badge: document.getElementById("connectionBadge"),
  startScanBtn: document.getElementById("startScanBtn"),
  stopScanBtn: document.getElementById("stopScanBtn"),
  photoScanBtn: document.getElementById("photoScanBtn"),
  qrImageInput: document.getElementById("qrImageInput"),
  shiftSummary: document.getElementById("shiftSummary"),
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
  "ca_truc",
  "can_bo_truc",
  "noi_dung_lien_he",
  "nhap_tay",
  "raw_qr",
  "ghi_chu",
];

const shiftsByGate = {
  "Cổng chính": [
    { label: "08 giờ - 11 giờ", start: "08:00", end: "11:00" },
    { label: "11 giờ - 14 giờ", start: "11:00", end: "14:00" },
    { label: "14 giờ - 17 giờ", start: "14:00", end: "17:00" },
    { label: "17 giờ - 20 giờ", start: "17:00", end: "20:00" },
    { label: "20 giờ - 23 giờ", start: "20:00", end: "23:00" },
    { label: "23 giờ - 01 giờ", start: "23:00", end: "01:00" },
    { label: "01 giờ - 03 giờ", start: "01:00", end: "03:00" },
    { label: "03 giờ - 05 giờ", start: "03:00", end: "05:00" },
    { label: "05 giờ - 08 giờ", start: "05:00", end: "08:00" },
  ],
  "Cổng phụ": [
    { label: "08 giờ - 23 giờ", start: "08:00", end: "23:00" },
    { label: "23 giờ - 01 giờ", start: "23:00", end: "01:00" },
    { label: "01 giờ - 03 giờ", start: "01:00", end: "03:00" },
    { label: "03 giờ - 05 giờ", start: "03:00", end: "05:00" },
    { label: "05 giờ - 08 giờ", start: "05:00", end: "08:00" },
  ],
};

let isScanning = false;
let lastRawText = "";
let lastScanHintAt = 0;
let qrStream = null;
let qrScanTimer = 0;
let qrCanvas = null;
let qrVideo = null;
let qrDetector = null;

document.addEventListener("DOMContentLoaded", () => {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("service-worker.js").then((registration) => {
      registration.update().catch(() => {});
    }).catch(() => {});
  }

  bindEvents();
  populateOfficerSelect();
  updateShiftOptions();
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
  document.getElementById("cong_vao").addEventListener("change", updateShiftOptions);
  document.getElementById("ca_truc").addEventListener("change", () => updateShiftSummaryText());
  document.getElementById("can_bo_truc").addEventListener("change", () => updateShiftSummaryText());

  document.getElementById("so_cccd").addEventListener("input", onlyDigits);
  document.getElementById("so_cmnd_cu").addEventListener("input", onlyDigits);
}

function populateOfficerSelect() {
  const select = document.getElementById("can_bo_truc");
  if (!select) return;

  const officers = Array.isArray(window.OFFICERS) ? window.OFFICERS : [];
  select.innerHTML = '<option value="">Chọn cán bộ trực</option>';

  for (const officer of officers) {
    const label = officer.role ? `${officer.name} - ${officer.role}` : officer.name;
    const option = document.createElement("option");
    option.value = label;
    option.textContent = label;
    select.appendChild(option);
  }
}

function updateShiftOptions() {
  const gate = getFieldValue("cong_vao") || "Cổng chính";
  const select = document.getElementById("ca_truc");
  if (!select) return;

  const currentValue = select.value;
  const shifts = shiftsByGate[gate] || shiftsByGate["Cổng chính"];
  select.innerHTML = "";

  for (const shift of shifts) {
    const option = document.createElement("option");
    option.value = shift.label;
    option.textContent = shift.label;
    option.dataset.start = shift.start;
    option.dataset.end = shift.end;
    select.appendChild(option);
  }

  const stillValid = shifts.some((shift) => shift.label === currentValue);
  select.value = stillValid ? currentValue : getCurrentShift(gate).label;
  updateShiftSummaryText();
}

function getCurrentShift(gate, date = new Date()) {
  const shifts = shiftsByGate[gate] || shiftsByGate["Cổng chính"];
  const minutes = date.getHours() * 60 + date.getMinutes();
  return shifts.find((shift) => isMinuteInShift(minutes, shift)) || shifts[0];
}

function isMinuteInShift(minutes, shift) {
  const start = timeToMinutes(shift.start);
  const end = timeToMinutes(shift.end);
  if (start < end) return minutes >= start && minutes < end;
  return minutes >= start || minutes < end;
}

function timeToMinutes(time) {
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

function updateShiftSummaryText(countText = "") {
  if (!elements.shiftSummary) return;

  const gate = getFieldValue("cong_vao") || "Cổng chính";
  const shift = getFieldValue("ca_truc") || getCurrentShift(gate).label;
  const officer = getFieldValue("can_bo_truc") || "chưa chọn cán bộ";
  elements.shiftSummary.textContent = countText || `${gate}, ca ${shift}. Cán bộ trực: ${officer}.`;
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

  if (!window.BarcodeDetector && !window.jsQR) {
    setMessage("Thư viện jsQR chưa tải xong. Hãy tải lại trang rồi thử lại.", "error");
    return;
  }

  if (!window.isSecureContext) {
    setMessage("Không thể mở camera vì website chưa chạy HTTPS.", "error");
    return;
  }

  try {
    await stopScan();
    createVideoReader();
    qrStream = await openCameraStream();
    qrVideo.srcObject = qrStream;
    await qrVideo.play();
    qrDetector = createBarcodeDetector();
    isScanning = true;
    setScannerButtons(true);
    elements.badge.textContent = "Đang quét";
    setMessage("Đưa QR CCCD vào khung camera, giữ cách khoảng 15-25 cm. Nếu chưa đọc được, bấm Chụp ảnh QR.", "info");
    scanVideoFrame();
  } catch (error) {
    await stopScan();
    setScannerButtons(false);
    restoreReaderPlaceholder();
    setMessage(`Không mở được camera: ${getCameraErrorMessage(error)}`, "error");
  }
}

function createVideoReader() {
  elements.reader.innerHTML = "";
  qrVideo = document.createElement("video");
  qrVideo.setAttribute("playsinline", "true");
  qrVideo.setAttribute("muted", "true");
  qrVideo.muted = true;
  qrVideo.autoplay = true;
  elements.reader.appendChild(qrVideo);
}

async function openCameraStream() {
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
        focusMode: { ideal: "continuous" },
      },
      audio: false,
    });
  } catch (firstError) {
    return navigator.mediaDevices.getUserMedia({ video: true, audio: false });
  }
}

function createBarcodeDetector() {
  if (!("BarcodeDetector" in window)) return null;
  try {
    return new BarcodeDetector({ formats: ["qr_code"] });
  } catch (error) {
    return null;
  }
}

async function scanVideoFrame() {
  if (!isScanning || !qrStream || !qrVideo) return;

  try {
    let rawText = "";
    if (qrDetector) {
      const codes = await qrDetector.detect(qrVideo);
      rawText = codes && codes.length && codes[0].rawValue ? codes[0].rawValue : "";
    }
    if (!rawText) rawText = scanVideoWithJsQr();
    if (rawText) {
      await handleQrSuccess(rawText);
      return;
    }
  } catch (error) {
    console.warn(error);
  }

  handleQrFailure();
  qrScanTimer = window.setTimeout(scanVideoFrame, 220);
}

function scanVideoWithJsQr() {
  if (!qrVideo || qrVideo.readyState < 2 || !window.jsQR) return "";

  const width = qrVideo.videoWidth || 0;
  const height = qrVideo.videoHeight || 0;
  if (width < 1 || height < 1) return "";

  const canvas = getQrCanvas(width, height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return "";

  ctx.drawImage(qrVideo, 0, 0, width, height);
  return decodeCanvasWithJsQr(canvas);
}

function handleQrFailure() {
  if (!isScanning) return;

  const now = Date.now();
  if (now - lastScanHintAt < 6500) return;

  lastScanHintAt = now;
  setMessage("Đang tìm QR. Hãy đưa mã vào giữa camera, đủ sáng, không rung và tránh phản chiếu.", "info");
}

async function stopScan() {
  if (qrScanTimer) {
    window.clearTimeout(qrScanTimer);
    qrScanTimer = 0;
  }

  if (qrStream) {
    qrStream.getTracks().forEach((track) => track.stop());
    qrStream = null;
  }

  if (qrVideo) {
    qrVideo.pause();
    qrVideo.srcObject = null;
    qrVideo = null;
  }

  qrDetector = null;
  isScanning = false;
  setScannerButtons(false);
  elements.badge.textContent = "Đã dừng";
  restoreReaderPlaceholder();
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

  if (!window.BarcodeDetector && !window.jsQR) {
    setMessage("Thư viện jsQR chưa tải xong. Hãy tải lại trang rồi thử lại.", "error");
    return;
  }

  setMessage("Đang đọc QR từ ảnh vừa chọn.", "info");

  try {
    const rawText = await decodeQrFromImageFile(file);
    if (!rawText) {
      restoreReaderPlaceholder();
      setMessage("Chưa đọc được QR từ ảnh. Hãy chụp sát riêng vùng QR, đủ sáng, không bị lóa rồi thử lại.", "error");
      return;
    }
    lastRawText = "";
    await handleQrSuccess(rawText);
  } catch (error) {
    restoreReaderPlaceholder();
    setMessage(`Chưa đọc được QR từ ảnh: ${error.message || error}`, "error");
  }
}

async function decodeQrFromImageFile(file) {
  const image = await loadImageFromFile(file);

  if (qrDetector) {
    const detected = await detectImageWithBarcodeDetector(image);
    if (detected) return detected;
  } else {
    const detector = createBarcodeDetector();
    if (detector) {
      const detected = await detectImageWithBarcodeDetector(image, detector);
      if (detected) return detected;
    }
  }

  return decodeImageWithJsQrRegions(image);
}

function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Không mở được ảnh đã chọn."));
    };
    image.src = url;
  });
}

async function detectImageWithBarcodeDetector(image, detector = qrDetector) {
  if (!detector) return "";
  try {
    const codes = await detector.detect(image);
    return codes && codes.length && codes[0].rawValue ? codes[0].rawValue : "";
  } catch (error) {
    return "";
  }
}

function decodeImageWithJsQrRegions(image) {
  if (!window.jsQR) return "";

  const regions = getImageScanRegions(image.naturalWidth, image.naturalHeight);
  for (const region of regions) {
    const canvas = drawImageRegionToCanvas(image, region);
    const rawText = decodeCanvasWithJsQr(canvas);
    if (rawText) return rawText;
  }

  return "";
}

function getImageScanRegions(width, height) {
  const regions = [{ x: 0, y: 0, w: width, h: height }];
  const stepX = width / 4;
  const stepY = height / 4;
  const sizes = [
    { w: width * 0.7, h: height * 0.7 },
    { w: width * 0.55, h: height * 0.55 },
    { w: width * 0.4, h: height * 0.4 },
  ];

  for (const size of sizes) {
    for (let y = 0; y <= height - size.h + 1; y += stepY) {
      for (let x = 0; x <= width - size.w + 1; x += stepX) {
        regions.push({
          x: Math.max(0, Math.round(x)),
          y: Math.max(0, Math.round(y)),
          w: Math.min(width, Math.round(size.w)),
          h: Math.min(height, Math.round(size.h)),
        });
      }
    }
  }

  regions.push(
    { x: Math.round(width * 0.45), y: 0, w: Math.round(width * 0.55), h: height },
    { x: 0, y: 0, w: Math.round(width * 0.55), h: height },
    { x: 0, y: 0, w: width, h: Math.round(height * 0.55) },
    { x: 0, y: Math.round(height * 0.35), w: width, h: Math.round(height * 0.65) }
  );

  return regions.filter((r) => r.w > 80 && r.h > 80);
}

function drawImageRegionToCanvas(image, region) {
  const maxEdge = 1800;
  const scale = Math.min(1, maxEdge / Math.max(region.w, region.h));
  const targetWidth = Math.max(1, Math.round(region.w * scale));
  const targetHeight = Math.max(1, Math.round(region.h * scale));
  const canvas = getQrCanvas(targetWidth, targetHeight);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(image, region.x, region.y, region.w, region.h, 0, 0, targetWidth, targetHeight);
  return canvas;
}

function getQrCanvas(width, height) {
  if (!qrCanvas) qrCanvas = document.createElement("canvas");
  qrCanvas.width = width;
  qrCanvas.height = height;
  return qrCanvas;
}

function decodeCanvasWithJsQr(canvas) {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx || !window.jsQR) return "";

  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const code = window.jsQR(imageData.data, canvas.width, canvas.height, {
    inversionAttempts: "attemptBoth",
  });
  return code && code.data ? code.data : "";
}

function parseCCCD(rawText) {
  const raw = String(rawText || "").trim();
  const data = {
    so_cccd: "",
    so_cmnd_cu: "",
    ho_ten: "",
    ngay_sinh: "",
    gioi_tinh: "",
    dia_chi_thuong_tru: "",
    ngay_cap_cccd: "",
  };

  if (!raw) {
    return {
      isValid: false,
      message: "Không có dữ liệu QR để đọc.",
    };
  }

  if (raw.includes("|")) {
    const parts = raw.split("|").map((item) => item.trim());
    data.so_cccd = normalizeDigits(parts[0]).slice(0, 12);
    data.so_cmnd_cu = normalizeDigits(parts[1]).slice(0, 12);
    data.ho_ten = normalizeName(parts[2]);
    data.ngay_sinh = normalizeDate(parts[3]);
    data.gioi_tinh = normalizeGender(parts[4]);
    data.dia_chi_thuong_tru = parts[5] || "";
    data.ngay_cap_cccd = normalizeDate(parts[6]);
  } else {
    parseLabelQr(raw, data);
  }

  if (!data.so_cccd && !data.ho_ten) {
    return {
      isValid: false,
      message: "Đã decode được QR nhưng không nhận ra dữ liệu CCCD. Hãy thử chụp sát riêng vùng QR.",
    };
  }

  if (data.so_cccd && !/^\d{12}$/.test(data.so_cccd)) {
    return {
      isValid: false,
      message: "Đã đọc QR nhưng số CCCD không đủ 12 số.",
    };
  }

  return { isValid: true, data };
}

function parseLabelQr(raw, data) {
  const labelMap = {
    "so cccd": "so_cccd",
    "cccd": "so_cccd",
    "so can cuoc": "so_cccd",
    "can cuoc": "so_cccd",
    "so cmnd": "so_cmnd_cu",
    "cmnd": "so_cmnd_cu",
    "ho ten": "ho_ten",
    "hovaten": "ho_ten",
    "ngay sinh": "ngay_sinh",
    "gioi tinh": "gioi_tinh",
    "dia chi thuong tru": "dia_chi_thuong_tru",
    "thuong tru": "dia_chi_thuong_tru",
    "ngay cap": "ngay_cap_cccd",
    "ngay cap cccd": "ngay_cap_cccd",
  };

  const pattern = /([^:：;\n]+)\s*[:：]\s*([^;\n]+)/g;
  let match = pattern.exec(raw);

  while (match) {
    const key = labelMap[normalizeVietnameseKey(match[1])];
    const value = match[2].trim();
    if (key) {
      if (key === "so_cccd" || key === "so_cmnd_cu") data[key] = normalizeDigits(value).slice(0, 12);
      else if (key === "ngay_sinh" || key === "ngay_cap_cccd") data[key] = normalizeDate(value);
      else if (key === "gioi_tinh") data[key] = normalizeGender(value);
      else if (key === "ho_ten") data[key] = normalizeName(value);
      else data[key] = value;
    }
    match = pattern.exec(raw);
  }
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

function normalizeGender(value) {
  const text = normalizeVietnameseKey(value);
  if (text === "nam" || text === "male" || text === "m") return "Nam";
  if (text === "nu" || text === "female" || text === "f") return "Nữ";
  return String(value || "").trim();
}

function normalizeVietnameseKey(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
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
  updateShiftOptions();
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
    if (result.summary && result.summary.tong_luot_ca) {
      updateShiftSummaryText(`${payload.cong_vao}, ca ${payload.ca_truc}: tổng ${result.summary.tong_luot_ca} lượt hôm nay. Cán bộ trực: ${payload.can_bo_truc}.`);
    }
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

  if (!payload.ca_truc) {
    return { ok: false, message: "Vui lòng chọn ca trực." };
  }

  if (!payload.can_bo_truc) {
    return { ok: false, message: "Vui lòng chọn cán bộ trực cổng." };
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
