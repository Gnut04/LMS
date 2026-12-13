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
