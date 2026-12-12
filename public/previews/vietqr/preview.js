const durationMs = 15 * 60 * 1000;
const verificationMs = 2200;
const feedbackMs = 1800;

const stage = document.getElementById("stage");
const statusText = document.getElementById("status-text");
const minuteBox = document.getElementById("minutes");
const secondBox = document.getElementById("seconds");
const countdown = document.getElementById("timer");
const steps = document.getElementById("steps");
const notice = document.getElementById("notice-text");
const confirm = document.getElementById("confirm");
const confirmActions = document.getElementById("confirm-actions");
const sampleConfirm = document.getElementById("sample-confirm");
const receipt = document.getElementById("success");
const toast = document.getElementById("toast");
const toastText = document.getElementById("toast-text");
const dialog = document.getElementById("qr-dialog");
const bank = document.getElementById("bank");
const openBank = document.getElementById("open-bank");
const transferDetails = document.getElementById("transfer-details");
const viewButtons = [...document.querySelectorAll("[data-view]")];

const pendingNotice = notice.textContent;
let deadline = null;
let verificationTimeout;
let toastTimeout;
let copyTimeout;
let copiedButton;
let lastCompact;

const qr = document.getElementById("qr-template").content.querySelector("svg");
const qrUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(qr))}`;
for (const container of document.querySelectorAll("[data-qr-art]")) {
  container.append(qr.cloneNode(true));
}
for (const link of document.querySelectorAll("[data-qr-download]")) {
  link.href = qrUrl;
}

function showToast(message, error = false) {
  clearTimeout(toastTimeout);
  toastText.textContent = message;
  toast.dataset.visible = "true";
  toast.dataset.error = String(error);
  toast.querySelector("use").setAttribute("href", error ? "#i-info" : "#i-check");
  toastTimeout = setTimeout(hideToast, feedbackMs);
}

function hideToast() {
  toast.dataset.visible = "false";
  toastText.textContent = "";
}

function clearCopyFeedback() {
  if (!copiedButton) return;
  delete copiedButton.dataset.copied;
  copiedButton.querySelector("use").setAttribute("href", "#i-copy");
  copiedButton = undefined;
}

for (const button of document.querySelectorAll("[data-copy]")) {
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.copy);
      clearTimeout(copyTimeout);
      clearCopyFeedback();
      copiedButton = button;
      button.dataset.copied = "true";
      button.querySelector("use").setAttribute("href", "#i-check");
      showToast(`Đã sao chép ${button.dataset.label}`);
      copyTimeout = setTimeout(clearCopyFeedback, feedbackMs);
    } catch {
      showToast("Chưa sao chép được. Bạn có thể chọn và sao chép nội dung trực tiếp.", true);
    }
  });
}

function selectView(view) {
  stage.dataset.layout = view;
  for (const button of viewButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.view === view));
  }
}

for (const button of viewButtons) {
  button.addEventListener("click", () => selectView(button.dataset.view));
}
selectView(matchMedia("(max-width: 600px)").matches ? "mobile" : "desktop");

new ResizeObserver(([entry]) => {
  const compact = entry.contentRect.width <= 600;
  if (compact === lastCompact) return;
  lastCompact = compact;
  transferDetails.open = !compact;
}).observe(stage);

document.getElementById("zoom").addEventListener("click", () => dialog.showModal());
dialog.addEventListener("click", (event) => {
  if (event.target === dialog) dialog.close();
});

function updateBankButton() {
  openBank.disabled = bank.value === "" || stage.dataset.state !== "pending";
  openBank.textContent = bank.value ? `Mở ${bank.value}` : "Mở ứng dụng ngân hàng";
}

bank.addEventListener("change", updateBankButton);
openBank.addEventListener("click", () => showToast(`Đã mô phỏng mở ${bank.value}`));

function tick() {
  if (deadline === null) return;
  const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  const minutes = String(Math.floor(remaining / 60)).padStart(2, "0");
  const seconds = String(remaining % 60).padStart(2, "0");
  if (minuteBox.textContent !== minutes) minuteBox.textContent = minutes;
  if (secondBox.textContent !== seconds) secondBox.textContent = seconds;
  if (remaining === 0 && stage.dataset.state === "review") {
    stage.dataset.state = "delayed";
    statusText.textContent = "Chưa xác nhận thanh toán";
    notice.textContent = "Đã qua 15 phút. Nếu bạn đã chuyển khoản, hãy giữ biên lai và liên hệ hỗ trợ cùng mã đơn hàng.";
    deadline = null;
  }
}

function finishVerification() {
  stage.dataset.state = "success";
  statusText.textContent = "Đã xác nhận";
  deadline = null;
  countdown.hidden = true;
  sampleConfirm.hidden = true;
  steps.hidden = true;
  receipt.hidden = false;
  document.getElementById("success-title").focus();
}

confirm.addEventListener("click", () => {
  if (stage.dataset.state !== "pending") return;
  stage.dataset.state = "review";
  deadline = Date.now() + durationMs;
  statusText.textContent = "Đang chờ xác nhận";
  notice.textContent = "Đã gửi thông báo chuyển khoản. Hệ thống đang đối chiếu giao dịch mẫu.";
  countdown.hidden = false;
  confirmActions.hidden = true;
  sampleConfirm.hidden = false;
  updateBankButton();
  tick();
  document.getElementById("review-notice").focus();
});

sampleConfirm.addEventListener("click", () => {
  if (stage.dataset.state !== "review" && stage.dataset.state !== "delayed") return;
  stage.dataset.state = "verifying";
  statusText.textContent = "Đang xác minh giao dịch";
  notice.textContent = "Đang đối chiếu số tiền và nội dung chuyển khoản mẫu.";
  sampleConfirm.disabled = true;
  sampleConfirm.setAttribute("aria-busy", "true");
  sampleConfirm.textContent = "Đang xác minh…";
  verificationTimeout = setTimeout(finishVerification, verificationMs);
});

function reset() {
  clearTimeout(verificationTimeout);
  clearTimeout(toastTimeout);
  clearTimeout(copyTimeout);
  clearCopyFeedback();
  hideToast();
  if (dialog.open) dialog.close();
  stage.dataset.state = "pending";
  deadline = null;
  statusText.textContent = "Đang chờ chuyển khoản";
  notice.textContent = pendingNotice;
  countdown.hidden = true;
  confirmActions.hidden = false;
  sampleConfirm.hidden = true;
  sampleConfirm.disabled = false;
  sampleConfirm.removeAttribute("aria-busy");
  sampleConfirm.textContent = "Xác nhận mẫu";
  steps.hidden = false;
  receipt.hidden = true;
  bank.value = "";
  updateBankButton();
}

document.getElementById("reset").addEventListener("click", reset);
document.getElementById("replay").addEventListener("click", () => {
  reset();
  document.getElementById("reset").focus();
});
setInterval(tick, 250);
