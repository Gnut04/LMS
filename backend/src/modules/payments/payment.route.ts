import { Router, Request, Response, NextFunction } from 'express';
import { OrderService } from '../orders/order.service';

const router: Router = Router();

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Chặn tuyệt đối các endpoint mock nếu đang chạy ở môi trường production
router.use((_req: Request, res: Response, next: NextFunction) => {
  if (process.env.NODE_ENV === 'production') {
    res.status(404).json({ success: false, error: 'Not found' });
    return;
  }
  next();
});

/**
 * Mock endpoint: Simulate the payment gateway redirect page.
 * In a real app, this would be hosted by VNPay/Stripe.
 */
router.get('/mock/pay', (req: Request, res: Response) => {
  const safeOrderId = escapeHtml(req.query.orderId);
  const safeAmount = escapeHtml(req.query.amount);
  const encodedOrderId = encodeURIComponent(String(req.query.orderId ?? ''));

  // A simple HTML page simulating the bank
  const html = `
    <html>
      <head>
        <title>MOCK PAYMENT GATEWAY</title>
        <style>
          body { font-family: Arial, sans-serif; text-align: center; padding: 50px; }
          .btn { padding: 10px 20px; background: #4CAF50; color: white; border: none; cursor: pointer; text-decoration: none; font-size: 16px; margin: 10px; }
          .btn-danger { background: #f44336; }
        </style>
      </head>
      <body>
        <h1>Mock Payment Gateway</h1>
        <p>Order ID: <strong>${safeOrderId}</strong></p>
        <p>Amount: <strong>${safeAmount} VND</strong></p>
        <br/>
        <a href="/api/v1/payments/mock/callback?orderId=${encodedOrderId}&status=success&transId=MOCK_${Date.now()}" class="btn">Thanh toán Thành công</a>
        <a href="/api/v1/payments/mock/callback?orderId=${encodedOrderId}&status=failed" class="btn btn-danger">Hủy / Thất bại</a>
      </body>
    </html>
  `;
  res.send(html);
});

/**
 * Mock endpoint: Simulate the webhook/callback from VNPay/Stripe.
 */
router.get('/mock/callback', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { orderId, status, transId } = req.query;

    if (status === 'success' && orderId) {
      await OrderService.completeOrder(orderId as string, (transId as string) || 'MOCK_TRANS');
      res.send('<h2>Thanh toán thành công! Ghi danh đã được tạo.</h2><a href="/">Quay lại trang chủ</a>');
    } else {
      res.send('<h2>Thanh toán thất bại hoặc bị hủy.</h2><a href="/">Quay lại trang chủ</a>');
    }
  } catch (error) {
    next(error);
  }
});

export default router;
