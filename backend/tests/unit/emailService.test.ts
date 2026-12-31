/**
 * backend/tests/unit/emailService.test.ts
 * Unit tests for EmailService HTML escaping (anti-HTML injection) and production SMTP guard.
 */
import nodemailer from 'nodemailer';
import { EmailService } from '../../src/services/email.service';

describe('Unit: EmailService security hardening', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    (EmailService as any).transporter = null;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    (EmailService as any).transporter = null;
    jest.restoreAllMocks();
  });

  it('escapes HTML tags in fullName and reason to prevent HTML/phishing injection', async () => {
    process.env.SMTP_USER = 'sender@example.com';
    process.env.SMTP_PASS = 'app-password';

    const sendMailMock = jest.fn().mockResolvedValue({ messageId: 'msg-1' });
    jest.spyOn(nodemailer, 'createTransport').mockReturnValue({
      sendMail: sendMailMock,
    } as any);

    const maliciousName = '<script>alert(1)</script><a href="https://evil.example">Click</a>';
    const maliciousReason = '<img src=x onerror="alert(2)"> Bad docs';

    const ok1 = await EmailService.sendVerificationEmail('user@example.com', '123456', maliciousName);
    expect(ok1).toBe(true);
    const verifyHtml = sendMailMock.mock.calls[0][0].html as string;
    expect(verifyHtml).not.toContain('<script>');
    expect(verifyHtml).not.toContain('<a href="https://evil.example">');
    expect(verifyHtml).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');

    const ok2 = await EmailService.sendInstructorApprovalEmail(
      'inst@example.com',
      maliciousName,
      false,
      maliciousReason
    );
    expect(ok2).toBe(true);
    const approvalHtml = sendMailMock.mock.calls[1][0].html as string;
    expect(approvalHtml).not.toContain('<img src=x');
    expect(approvalHtml).toContain('&lt;img src=x onerror=&quot;alert(2)&quot;&gt;');
  });

  it('returns false in production when SMTP credentials are missing', async () => {
    process.env.NODE_ENV = 'production';
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;

    const result = await EmailService.sendVerificationEmail('user@example.com', '654321', 'Alice');
    expect(result).toBe(false);
  });
});
