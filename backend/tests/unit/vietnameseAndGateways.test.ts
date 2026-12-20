/**
 * backend/tests/unit/vietnameseAndGateways.test.ts
 * Unit tests for Vietnamese search regex helpers and MoMo / VNPay signature & URL helpers
 */
import crypto from 'crypto';
import { buildVietnameseRegex } from '../../src/utils/vietnamese';
import { MomoGateway } from '../../src/services/payment/gateways/momo.gateway';
import { VnpayGateway } from '../../src/services/payment/gateways/vnpay.gateway';
import { FreeGateway } from '../../src/services/payment/gateways/free.gateway';
import { VietqrGateway } from '../../src/services/payment/gateways/vietqr.gateway';

describe('Unit: Vietnamese Search Helpers & MoMo/VNPay Gateways', () => {
  it('should build bidirectional accent-insensitive Vietnamese search regex and guard against ReDoS / special characters', () => {
    // 2-way Vietnamese accent matching
    const asciiToAccented = buildVietnameseRegex('lap trinh');
    expect(asciiToAccented.test('Lập trình Web')).toBe(true);
    expect(asciiToAccented.test('Khóa học Thiết kế')).toBe(false);

    const accentedToAscii = buildVietnameseRegex('Lập   Trình   Đồ Họa');
    expect(accentedToAscii.test('lap trinh do hoa')).toBe(true);
    expect(accentedToAscii.test('LẬP TRÌNH ĐỒ HỌA')).toBe(true);
    // Multiple spaces collapsed into single \s+ (no \s+\s+ ReDoS)
    expect(accentedToAscii.source).not.toContain('\\s+\\s+');

    // Special regex characters safely escaped
    expect(buildVietnameseRegex('c++').test('Lập trình C++ cơ bản')).toBe(true);
    expect(buildVietnameseRegex('node.js (v20)').test('Node.js (v20) Masterclass')).toBe(true);
    expect(buildVietnameseRegex('[test]').test('Unit [test] guide')).toBe(true);

    // Overly long keyword (> 100 chars) safely truncated without throwing or hanging
    const longInput = 'a'.repeat(500);
    const start = Date.now();
    const longRegex = buildVietnameseRegex(longInput);
    expect(longRegex.test('a'.repeat(120))).toBe(true);
    expect(Date.now() - start).toBeLessThan(200);
  });

  it('should build valid VNPay payment URL and verify VNPay return/IPN HMAC-SHA512 signature', async () => {
    process.env.VNPAY_TMN_CODE = 'TESTTMN1';
    process.env.VNPAY_HASH_SECRET = 'TESTSECRETKEY1234567890ABCDEF';
    process.env.VNPAY_URL = 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html';

    const vnpay = new VnpayGateway();
    const res = await vnpay.createPayment({
      orderId: '65f1a2b3c4d5e6f7a8b9c0d1',
      amount: 250000,
      orderInfo: 'Thanh toan khoa hoc',
    });

    expect(res.success).toBe(true);
    expect(res.payUrl).toContain('vnp_SecureHash=');
    expect(res.payUrl).toContain('vnp_Amount=25000000');

    // Verify valid signature on return/IPN
    const urlObj = new URL(res.payUrl!);
    const params: Record<string, string> = {};
    urlObj.searchParams.forEach((v, k) => {
      if (k !== 'vnp_SecureHash' && k !== 'vnp_SecureHashType') {
        params[k] = v;
      }
    });
    params['vnp_ResponseCode'] = '00';
    params['vnp_TransactionStatus'] = '00';
    params['vnp_TransactionNo'] = '14455667';

    const sortedKeys = Object.keys(params).sort();
    const signData = sortedKeys
      .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(params[k])}`)
      .join('&');
    const secureHash = crypto
      .createHmac('sha512', process.env.VNPAY_HASH_SECRET)
      .update(Buffer.from(signData, 'utf-8'))
      .digest('hex');

    const verifyOk = await vnpay.verifyIpn({ ...params, vnp_SecureHash: secureHash });
    expect(verifyOk.isValid).toBe(true);
    expect(verifyOk.isSuccess).toBe(true);

    const verifyTampered = await vnpay.verifyIpn({ ...params, vnp_SecureHash: 'bad_hash' });
    expect(verifyTampered.isValid).toBe(false);
  });

  it('should verify MoMo IPN signature accurately', async () => {
    process.env.MOMO_PARTNER_CODE = 'MOMO';
    process.env.MOMO_ACCESS_KEY = 'F8BBA842ECF85';
    process.env.MOMO_SECRET_KEY = 'K951B6PE1waDMi640xX08PD3vg6EkVlz';

    const momo = new MomoGateway();
    const payload: any = {
      partnerCode: 'MOMO',
      orderId: '65f1a2b3c4d5e6f7a8b9c0d1',
      requestId: 'req_123',
      amount: 500000,
      orderInfo: 'Test MoMo',
      orderType: 'momo_wallet',
      transId: 99887766,
      resultCode: 0,
      message: 'Successful.',
      payType: 'qr',
      responseTime: 1700000000000,
      extraData: '',
    };

    const rawSig =
      `accessKey=${process.env.MOMO_ACCESS_KEY}&amount=${payload.amount}&extraData=${payload.extraData}` +
      `&message=${payload.message}&orderId=${payload.orderId}&orderInfo=${payload.orderInfo}` +
      `&orderType=${payload.orderType}&partnerCode=${payload.partnerCode}&payType=${payload.payType}` +
      `&requestId=${payload.requestId}&responseTime=${payload.responseTime}&resultCode=${payload.resultCode}&transId=${payload.transId}`;

    payload.signature = crypto
      .createHmac('sha256', process.env.MOMO_SECRET_KEY)
      .update(rawSig)
      .digest('hex');

    const okRes = await momo.verifyIpn(payload);
    expect(okRes.isValid).toBe(true);
    expect(okRes.isSuccess).toBe(true);

    const badRes = await momo.verifyIpn({ ...payload, signature: 'invalid_sig' });
    expect(badRes.isValid).toBe(false);
  });

  it('should create MoMo payment via mocked fetch, handle network errors, and verify MoMo/VNPay/Free returns', async () => {
    const momo = new MomoGateway();
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      json: async () => ({
        resultCode: 0,
        message: 'Success',
        payUrl: 'https://test-payment.momo.vn/pay/123',
        qrCodeUrl: 'https://test-payment.momo.vn/qr/123',
      }),
    } as any);

    const momoCreateOk = await momo.createPayment({
      orderId: '65f1a2b3c4d5e6f7a8b9c0d1',
      amount: 300000,
      orderInfo: 'Test MoMo Create',
    });
    expect(momoCreateOk.success).toBe(true);
    expect(momoCreateOk.payUrl).toBe('https://test-payment.momo.vn/pay/123');

    fetchSpy.mockRejectedValueOnce(new Error('Network down'));
    await expect(
      momo.createPayment({ orderId: '65f1a2b3c4d5e6f7a8b9c0d1', amount: 300000, orderInfo: 'Fail' })
    ).rejects.toThrow(/Lỗi kết nối cổng MoMo/i);

    fetchSpy.mockRestore();

    // MoMo verifyReturn
    const momoRetOk = await momo.verifyReturn({ orderId: 'o1', resultCode: '0', transId: 't1', amount: '300000' });
    expect(momoRetOk.isSuccess).toBe(true);
    const momoRetFail = await momo.verifyReturn({ orderId: 'o1', resultCode: '1006', message: 'User cancelled' });
    expect(momoRetFail.isSuccess).toBe(false);

    // VNPay verifyReturn
    process.env.VNPAY_HASH_SECRET = 'TESTSECRETKEY1234567890ABCDEF';
    const vnpay = new VnpayGateway();
    const vnpParams: Record<string, string> = {
      vnp_TxnRef: 'o1',
      vnp_Amount: '25000000',
      vnp_ResponseCode: '00',
      vnp_TransactionStatus: '00',
      vnp_TransactionNo: '9988',
    };
    const vnpSignData = Object.keys(vnpParams)
      .sort()
      .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(vnpParams[k])}`)
      .join('&');
    const vnpHash = crypto
      .createHmac('sha512', process.env.VNPAY_HASH_SECRET)
      .update(Buffer.from(vnpSignData, 'utf-8'))
      .digest('hex');

    const vnpRetOk = await vnpay.verifyReturn({ ...vnpParams, vnp_SecureHash: vnpHash });
    expect(vnpRetOk.isSuccess).toBe(true);
    const vnpRetBad = await vnpay.verifyReturn({ ...vnpParams, vnp_SecureHash: 'wrong_hash' });
    expect(vnpRetBad.isSuccess).toBe(false);

    // FreeGateway verifyIpn & verifyReturn
    const freeGw = new FreeGateway();
    expect((await freeGw.verifyIpn({ orderId: 'o1' })).isSuccess).toBe(true);
    expect((await freeGw.verifyReturn({ orderId: 'o1' })).isSuccess).toBe(true);

    // VietqrGateway verifyIpn edge cases & verifyReturn
    const vqrGw = new VietqrGateway();
    const prevSepayKey = process.env.SEPAY_API_KEY;
    process.env.SEPAY_API_KEY = 'secret-sepay-key';
    const vqrBadAuth = await vqrGw.verifyIpn(
      { content: 'LMS 65f1a2b3c4d5e6f7a8b9c0d1', transferAmount: 100000 },
      { authorization: 'Apikey wrong-key' }
    );
    expect(vqrBadAuth.isValid).toBe(false);

    const vqrOut = await vqrGw.verifyIpn(
      { content: 'LMS 65f1a2b3c4d5e6f7a8b9c0d1', transferType: 'out', transferAmount: 100000 },
      { authorization: 'Apikey secret-sepay-key' }
    );
    expect(vqrOut.isSuccess).toBe(false);
    expect((await vqrGw.verifyReturn({ orderId: '65f1a2b3c4d5e6f7a8b9c0d1' })).isSuccess).toBe(true);
    process.env.SEPAY_API_KEY = prevSepayKey;

    // MomoGateway createPayment non-zero resultCode
    const fetchErrSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      json: async () => ({ resultCode: 1001, message: 'Insufficient funds' }),
    } as any);
    const momoFail = await momo.createPayment({
      orderId: '65f1a2b3c4d5e6f7a8b9c0d1',
      amount: 300000,
      orderInfo: 'Fail code',
    });
    expect(momoFail.success).toBe(false);
    fetchErrSpy.mockRestore();
  });
});
