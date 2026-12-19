/**
 * backend/tests/unit/emailService.test.ts
 * Unit tests for EmailService (mocking nodemailer transporter only)
 */
import nodemailer from 'nodemailer';
import { EmailService } from '../../src/services/email.service';

describe('Unit: EmailService', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    // Reset cached static transporter between tests
    (EmailService as any).transporter = null;
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it('should send verification, password reset, pending, and approval emails when SMTP is configured', async () => {
    process.env.SMTP_USER = 'noreply@lms.test';
    process.env.SMTP_PASS = 'abcd efgh ijkl mnop';
    process.env.SMTP_HOST = 'smtp.test.local';
    process.env.SMTP_PORT = '465';

    const sendMailMock = jest.fn().mockResolvedValue({ messageId: 'msg-123' });
    jest.spyOn(nodemailer, 'createTransport').mockReturnValue({
      sendMail: sendMailMock,
    } as any);

    await expect(
      EmailService.sendVerificationEmail('user@test.com', '123456', 'Nguyen Van A')
    ).resolves.toBe(true);

    await expect(
      EmailService.sendPasswordResetEmail('user@test.com', '654321', 'Nguyen Van A')
    ).resolves.toBe(true);

    await expect(
      EmailService.sendInstructorPendingEmail('inst@test.com', 'Giang Vien')
    ).resolves.toBe(true);

    await expect(
      EmailService.sendInstructorApprovalEmail('inst@test.com', 'Giang Vien', true)
    ).resolves.toBe(true);

    await expect(
      EmailService.sendInstructorApprovalEmail('inst@test.com', 'Giang Vien', false, 'Thieu ho so')
    ).resolves.toBe(true);

    expect(sendMailMock).toHaveBeenCalledTimes(5);

    // Subject lines must NEVER leak 6-digit OTPs (only HTML body carries the OTP)
    const verifyMailArgs = sendMailMock.mock.calls[0][0];
    expect(verifyMailArgs.subject).not.toContain('123456');
    expect(verifyMailArgs.html).toContain('123456');

    const resetMailArgs = sendMailMock.mock.calls[1][0];
    expect(resetMailArgs.subject).not.toContain('654321');
    expect(resetMailArgs.html).toContain('654321');
  });

  it('should never log plaintext OTP to console.log in production or test environments', async () => {
    const consoleLogSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;

    for (const envName of ['production', 'test']) {
      process.env.NODE_ENV = envName;
      (EmailService as any).transporter = null;

      await EmailService.sendVerificationEmail('sec@test.com', '839201', 'Sec User');
      await EmailService.sendPasswordResetEmail('sec@test.com', '472910', 'Sec User');
    }

    const loggedOutput = consoleLogSpy.mock.calls.flat().join(' ');
    expect(loggedOutput).not.toContain('839201');
    expect(loggedOutput).not.toContain('472910');
    expect(consoleLogSpy).not.toHaveBeenCalled();
  });

  it('should gracefully return true when SMTP credentials are not configured', async () => {
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;

    await expect(
      EmailService.sendVerificationEmail('user@test.com', '111222', 'No SMTP User')
    ).resolves.toBe(true);
  });

  it('should catch sendMail errors without crashing the application', async () => {
    process.env.SMTP_USER = 'noreply@lms.test';
    process.env.SMTP_PASS = 'secretpass';

    const sendMailMock = jest.fn().mockRejectedValue(new Error('SMTP connection timeout'));
    jest.spyOn(nodemailer, 'createTransport').mockReturnValue({
      sendMail: sendMailMock,
    } as any);

    await expect(
      EmailService.sendVerificationEmail('user@test.com', '123456', 'User')
    ).resolves.toBe(false);

    await expect(
      EmailService.sendPasswordResetEmail('user@test.com', '123456', 'User')
    ).resolves.toBe(false);

    await expect(
      EmailService.sendInstructorPendingEmail('inst@test.com', 'Inst')
    ).resolves.toBe(false);

    await expect(
      EmailService.sendInstructorApprovalEmail('inst@test.com', 'Inst', false)
    ).resolves.toBe(false);
  });
});
