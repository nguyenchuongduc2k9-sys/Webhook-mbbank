const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

// Thông tin tài khoản nhận tiền MB Bank
const BANK_INFO = {
  bankBin: "970422",
  bankName: "MB Bank",
  accountNumber: "0336406840",
  accountName: "NGUYEN CHUONG DUC",
  defaultAmount: 50000 // Số tiền mặc định (VNĐ)
};

// Mã bí mật bảo vệ Webhook (nên đổi trên Render bằng Environment Variable WEBHOOK_SECRET)
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET || "duc-mb-secret-2026";

// Lưu tạm danh sách đơn hàng trong bộ nhớ
const orders = new Map();

app.use(express.json());
app.use(express.static(__dirname));

// Tìm mã đơn dạng DH123456 trong nội dung chuyển khoản
function findOrderCode(text = "") {
  const match = String(text).toUpperCase().match(/\bDH[A-Z0-9]{4,16}\b/);
  return match ? match[0] : null;
}

// Tạo link ảnh mã QR VietQR
function createQrLink(orderCode, amount) {
  const amt = Number(amount) > 0 ? Number(amount) : "";
  const info = encodeURIComponent(orderCode);
  const name = encodeURIComponent(BANK_INFO.accountName);
  return `https://img.vietqr.io/image/${BANK_INFO.bankBin}-${BANK_INFO.accountNumber}-compact2.png?amount=${amt}&addInfo=${info}&accountName=${name}`;
}

// API 1: Tạo đơn hàng mới + lấy mã QR
app.post("/api/create-order", (req, res) => {
  const customCode = String(req.body?.orderCode || "").trim().toUpperCase();
  const orderCode =
    customCode || "DH" + Math.floor(100000 + Math.random() * 900000);
  const amount =
    req.body?.amount !== undefined && Number(req.body.amount) > 0
      ? Number(req.body.amount)
      : BANK_INFO.defaultAmount;

  if (!orders.has(orderCode)) {
    orders.set(orderCode, {
      orderCode,
      amount,
      paid: false,
      createdAt: new Date().toISOString(),
      paidAt: null
    });
  }

  const order = orders.get(orderCode);
  return res.json({
    ...order,
    payment: {
      bankName: BANK_INFO.bankName,
      accountNumber: BANK_INFO.accountNumber,
      accountName: BANK_INFO.accountName,
      transferContent: order.orderCode,
      qrUrl: createQrLink(order.orderCode, order.amount)
    }
  });
});

// API 2: Nhận Webhook báo thanh toán thành công
app.post("/api/webhook-payment", (req, res) => {
  const sentSecret = req.headers["x-webhook-secret"];
  if (sentSecret !== WEBHOOK_SECRET) {
    return res.status(401).json({ ok: false, error: "Sai mã bảo mật webhook" });
  }

  const rawText =
    req.body?.orderCode ||
    req.body?.orderId ||
    req.body?.content ||
    req.body?.description ||
    "";

  const orderCode = findOrderCode(rawText) || String(rawText).trim().toUpperCase();
  const amount = Number(req.body?.amount ?? req.body?.transferAmount ?? 0);
  const statusUpper = String(req.body?.status || "").toUpperCase();

  const isSuccess =
    req.body?.paid === true ||
    req.body?.transferType === "in" ||
    ["PAID", "SUCCESS", "SUCCEEDED", "COMPLETED"].includes(statusUpper);

  if (!orderCode) {
    return res.status(400).json({ ok: false, error: "Không tìm thấy mã đơn" });
  }

  const existing = orders.get(orderCode) || {
    orderCode,
    amount: amount || BANK_INFO.defaultAmount,
    paid: false,
    createdAt: new Date().toISOString(),
    paidAt: null
  };

  const amountOk =
    existing.amount <= 0 || amount <= 0 || amount >= existing.amount;

  if (isSuccess && amountOk) {
    existing.paid = true;
    existing.receivedAmount = amount || existing.amount;
    existing.paidAt = new Date().toISOString();
  }

  orders.set(orderCode, existing);
  return res.status(200).json({ ok: true, order: existing });
});

// API 3: Trang web gọi liên tục để kiểm tra đã thanh toán chưa
app.get("/api/check-payment", (req, res) => {
  const orderCode = String(req.query.order || "").trim().toUpperCase();
  if (!orderCode) {
    return res.status(400).json({ ok: false, error: "Thiếu mã đơn" });
  }

  const order = orders.get(orderCode);
  return res.json({
    ok: true,
    orderCode,
    paid: Boolean(order && order.paid),
    paidAt: order ? order.paidAt : null
  });
});

// Trả trang đích khi thanh toán xong
app.get("/thanh-cong.html", (req, res) => {
  res.sendFile(path.join(__dirname, "thanh-cong.html"));
});

app.listen(PORT, () => {
  console.log(`Server chạy ở cổng ${PORT}`);
});
