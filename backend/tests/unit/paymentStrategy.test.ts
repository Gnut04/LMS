/**
 * backend/tests/unit/paymentStrategy.test.ts
 * Unit tests for PaymentFactory, VietqrGateway, FreeGateway, and revenue/payout rules
 */
import { PaymentFactory } from '../../src/services/payment/payment.factory';
import { VietqrGateway } from '../../src/services/payment/gateways/vietqr.gateway';
import {
  PLATFORM_FEE_RATE,
  INSTRUCTOR_SHARE_RATE,
  calculateRevenueSplit,
} from '../../src/common/constants/revenue';

describe('Unit: Payment Strategy & Payout Rules', () => {
  it('should return correct gateway instances from PaymentFactory', () => {
    const gateways = PaymentFactory.getAvailableGateways();
    expect(gateways).toEqual(expect.arrayContaining(['free', 'vietqr', 'momo', 'vnpay']));

    expect(PaymentFactory.getGateway('free').name).toBe('free');
    expect(PaymentFactory.getGateway('vietqr').name).toBe('vietqr');
    expect(PaymentFactory.getGateway('momo').name).toBe('momo');
    expect(PaymentFactory.getGateway('vnpay').name).toBe('vnpay');
  });

  it('should throw badRequest error for unsupported payment gateway', () => {
    expect(() => PaymentFactory.getGateway('crypto_unknown')).toThrow(/không được hỗ trợ/i);
  });

  it('should generate valid VietQR payment URL and bank transfer info', async () => {
    const vietqr = PaymentFactory.getGateway('vietqr') as VietqrGateway;
    const orderId = '65f1a2b3c4d5e6f7a8b9c0d1';
    const result = await vietqr.createPayment({
      orderId,
      amount: 499000,
      orderInfo: 'LMS Test Course',
    });

    expect(result.success).toBe(true);
    expect(result.isDirectComplete).toBe(false);
    expect(result.payUrl).toBe(`/payment/vietqr/${orderId}`);
    expect(result.qrCodeUrl).toContain('https://img.vietqr.io/image/');
    expect(result.qrCodeUrl).toContain('499000');
  });

  it('should parse SePay IPN webhook payload and extract order suffix and incoming amount', async () => {
    const vietqr = new VietqrGateway();
    const ipn = await vietqr.verifyIpn({
      transferType: 'in',
      transferAmount: 500000,
      content: 'MBVCB.12345.LMS A8B9C0D1',
      referenceCode: 'FT2600012345',
    });

    expect(ipn.isValid).toBe(true);
    expect(ipn.isSuccess).toBe(true);
    expect(ipn.orderId).toBe('A8B9C0D1');
    expect(ipn.amount).toBe(500000);
    expect(ipn.transactionId).toBe('FT2600012345');

    // Outgoing transfer must not mark payment successful
    const outgoing = await vietqr.verifyIpn({
      transferType: 'out',
      transferAmount: 500000,
      content: 'LMS A8B9C0D1',
    });
    expect(outgoing.isSuccess).toBe(false);
  });

  it('should complete FreeGateway payment directly without external redirect', async () => {
    const freeGateway = PaymentFactory.getGateway('free');
    const result = await freeGateway.createPayment({
      orderId: '65f1a2b3c4d5e6f7a8b9c0d2',
      amount: 0,
      orderInfo: 'Free course',
    });

    expect(result.success).toBe(true);
    expect(result.isDirectComplete).toBe(true);
  });

  it('should compute 95% instructor / 5% platform fee split accurately without rounding drift', () => {
    expect(PLATFORM_FEE_RATE).toBe(0.05);
    expect(INSTRUCTOR_SHARE_RATE).toBe(0.95);

    expect(calculateRevenueSplit(1000000)).toEqual({
      grossAmount: 1000000,
      platformFee: 50000,
      instructorEarned: 950000,
    });
    expect(calculateRevenueSplit(500000)).toEqual({
      grossAmount: 500000,
      platformFee: 25000,
      instructorEarned: 475000,
    });
    const oddSplit = calculateRevenueSplit(199999);
    expect(oddSplit.instructorEarned + oddSplit.platformFee).toBe(199999);
    expect(calculateRevenueSplit(0)).toEqual({ grossAmount: 0, platformFee: 0, instructorEarned: 0 });
    expect(calculateRevenueSplit(-100)).toEqual({ grossAmount: 0, platformFee: 0, instructorEarned: 0 });
  });
});
