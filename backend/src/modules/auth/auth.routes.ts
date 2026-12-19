import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../../shared/prisma';
import { sha256Hex } from '../../shared/crypto';
import {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../../shared/jwt';
import {
  generateOtpCode,
  hashOtpCode,
  sendOtpEmail,
  sendTenantRecoveryEmail,
  verifyOtpHash,
} from '../../shared/mailer';
import {
  ConflictError,
  TooManyRequestsError,
  UnauthorizedError,
  ValidationError,
} from '../../shared/errors';
import { authenticate } from '../../middleware/auth';
import { createRateLimiter } from '../../middleware/rateLimit';
import { appendAuditLog } from '../audit/audit.service';

export const authRouter = Router();

const authRateLimit = createRateLimiter({
  windowMs: 60 * 1000,
  max: 15,
  keyPrefix: 'auth-general',
});

const otpRateLimit = createRateLimiter({
  windowMs: 60 * 1000,
  max: 10,
  keyPrefix: 'auth-otp',
});

const OTP_RESEND_COOLDOWN_MS = 60 * 1000;

const registerSchema = z.object({
  tenantName: z.string().min(2).max(100),
  tenantSlug: z.string().min(2).max(50).regex(/^[a-z0-9-]+$/),
  fullName: z.string().min(2).max(100),
  email: z.string().email(),
  password: z.string().min(8).max(128),
});

const loginSchema = z.object({
  tenantSlug: z.string().min(2).max(50),
  email: z.string().email(),
  password: z.string().min(1),
});

const verifyOtpSchema = z.object({
  tenantSlug: z.string().min(2).max(50),
  email: z.string().email(),
  code: z.string().regex(/^\d{6}$/, 'OTP must be a 6-digit code'),
  purpose: z.enum(['REGISTER', 'LOGIN']),
});

const resendOtpSchema = z.object({
  tenantSlug: z.string().min(2).max(50),
  email: z.string().email(),
  purpose: z.enum(['REGISTER', 'LOGIN', 'RESET_PASSWORD', 'FORGOT_TENANT']),
});

const forgotPasswordSchema = z.object({
  tenantSlug: z.string().min(2).max(50),
  email: z.string().email(),
});

const resetPasswordSchema = z.object({
  tenantSlug: z.string().min(2).max(50),
  email: z.string().email(),
  code: z.string().regex(/^\d{6}$/, 'OTP must be a 6-digit code'),
  newPassword: z.string().min(8).max(128),
});

const forgotTenantSchema = z.object({
  email: z.string().email(),
});

const verifyForgotTenantSchema = z.object({
  email: z.string().email(),
  code: z.string().regex(/^\d{6}$/, 'OTP must be a 6-digit code'),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1),
});

async function issueOtpForUser(params: {
  tenantId: string;
  userId: string;
  email: string;
  fullName?: string;
  purpose: 'REGISTER' | 'LOGIN' | 'RESET_PASSWORD' | 'FORGOT_TENANT';
  enforceCooldown?: boolean;
}) {
  if (params.enforceCooldown) {
    const latest = await prisma.emailOtp.findFirst({
      where: {
        tenantId: params.tenantId,
        userId: params.userId,
        purpose: params.purpose,
      },
      orderBy: { createdAt: 'desc' },
    });
    if (latest && Date.now() - latest.createdAt.getTime() < OTP_RESEND_COOLDOWN_MS) {
      const waitSec = Math.ceil(
        (OTP_RESEND_COOLDOWN_MS - (Date.now() - latest.createdAt.getTime())) / 1000
      );
      throw new TooManyRequestsError(`Please wait ${waitSec}s before requesting another OTP.`);
    }
  }

  const code = generateOtpCode();
  const codeHash = hashOtpCode(code, params.userId);
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

  // Invalidate any prior unconsumed OTPs for this user+purpose before issuing a fresh one
  await prisma.$transaction([
    prisma.emailOtp.updateMany({
      where: {
        tenantId: params.tenantId,
        userId: params.userId,
        purpose: params.purpose,
        consumedAt: null,
      },
      data: { consumedAt: new Date() },
    }),
    prisma.emailOtp.create({
      data: {
        tenantId: params.tenantId,
        userId: params.userId,
        email: params.email,
        purpose: params.purpose,
        codeHash,
        expiresAt,
      },
    }),
  ]);

  return sendOtpEmail({
    to: params.email,
    code,
    purpose: params.purpose,
    fullName: params.fullName,
  });
}

async function issueTokensForUser(user: {
  id: string;
  tenantId: string;
  email: string;
  fullName: string;
  role: 'ADMIN' | 'SRE_ENGINEER' | 'APPROVER' | 'VIEWER';
}) {
  const accessToken = signAccessToken({
    sub: user.id,
    tenantId: user.tenantId,
    role: user.role,
    email: user.email,
  });

  const tokenRecord = await prisma.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash: 'pending',
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    },
  });
  const refreshToken = signRefreshToken({
    sub: user.id,
    tenantId: user.tenantId,
    tokenId: tokenRecord.id,
  });
  await prisma.refreshToken.update({
    where: { id: tokenRecord.id },
    data: { tokenHash: sha256Hex(refreshToken) },
  });

  return { accessToken, refreshToken };
}

authRouter.post('/register', authRateLimit, async (req, res, next) => {
  try {
    const body = registerSchema.parse(req.body);
    const existingTenant = await prisma.tenant.findUnique({
      where: { slug: body.tenantSlug },
    });
    if (existingTenant) {
      throw new ConflictError(`Tenant slug "${body.tenantSlug}" is already registered`);
    }

    const passwordHash = await bcrypt.hash(body.password, 12);

    const { tenant, user } = await prisma.$transaction(async (tx) => {
      const createdTenant = await tx.tenant.create({
        data: { name: body.tenantName, slug: body.tenantSlug },
      });
      const createdUser = await tx.user.create({
        data: {
          tenantId: createdTenant.id,
          email: body.email.toLowerCase(),
          fullName: body.fullName,
          passwordHash,
          role: 'ADMIN',
          isEmailVerified: false,
        },
      });
      return { tenant: createdTenant, user: createdUser };
    });

    let deliveryMode: 'smtp' | 'console_dev';
    try {
      deliveryMode = await issueOtpForUser({
        tenantId: tenant.id,
        userId: user.id,
        email: user.email,
        fullName: user.fullName,
        purpose: 'REGISTER',
      });
    } catch (otpErr) {
      // Clean up newly created unverified tenant so the user can retry cleanly
      await prisma.tenant.delete({ where: { id: tenant.id } }).catch(() => undefined);
      throw otpErr;
    }

    await appendAuditLog({
      tenantId: tenant.id,
      actorId: user.id,
      actorRole: user.role,
      action: 'TENANT_REGISTERED_OTP_SENT',
      resourceType: 'Tenant',
      resourceId: tenant.id,
      payloadJson: { tenantSlug: tenant.slug, adminEmail: user.email, deliveryMode },
    });

    res.status(201).json({
      requiresOtp: true,
      purpose: 'REGISTER',
      tenantSlug: tenant.slug,
      email: user.email,
      deliveryMode,
      message:
        deliveryMode === 'smtp'
          ? 'A 6-digit verification OTP has been sent to your email.'
          : 'A 6-digit verification OTP has been generated (check backend console logs in dev mode).',
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', authRateLimit, async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body);
    const tenant = await prisma.tenant.findUnique({
      where: { slug: body.tenantSlug },
    });
    if (!tenant) {
      throw new UnauthorizedError('Invalid credentials');
    }

    const user = await prisma.user.findUnique({
      where: {
        tenantId_email: { tenantId: tenant.id, email: body.email.toLowerCase() },
      },
    });
    if (!user || !user.isActive) {
      throw new UnauthorizedError('Invalid credentials');
    }

    const valid = await bcrypt.compare(body.password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedError('Invalid credentials');
    }

    const { accessToken, refreshToken } = await issueTokensForUser(user);

    await appendAuditLog({
      tenantId: tenant.id,
      actorId: user.id,
      actorRole: user.role,
      action: 'USER_LOGIN',
      resourceType: 'User',
      resourceId: user.id,
    });

    res.json({
      tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug },
      user: {
        id: user.id,
        tenantId: user.tenantId,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        isEmailVerified: user.isEmailVerified,
      },
      accessToken,
      refreshToken,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/verify-otp', otpRateLimit, async (req, res, next) => {
  try {
    const body = verifyOtpSchema.parse(req.body);
    const tenant = await prisma.tenant.findUnique({
      where: { slug: body.tenantSlug },
    });
    if (!tenant) throw new UnauthorizedError('Invalid verification request');

    const user = await prisma.user.findUnique({
      where: {
        tenantId_email: { tenantId: tenant.id, email: body.email.toLowerCase() },
      },
    });
    if (!user || !user.isActive) throw new UnauthorizedError('Invalid verification request');

    const otpRecord = await prisma.emailOtp.findFirst({
      where: {
        tenantId: tenant.id,
        userId: user.id,
        purpose: body.purpose,
        consumedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!otpRecord || otpRecord.expiresAt < new Date()) {
      throw new ValidationError('OTP expired or not found. Please request a new code.');
    }

    if (otpRecord.attempts >= 5) {
      throw new ValidationError('Maximum OTP attempts exceeded. Please request a new code.');
    }

    const matched = verifyOtpHash(body.code, user.id, otpRecord.codeHash);
    if (!matched) {
      await prisma.emailOtp.update({
        where: { id: otpRecord.id },
        data: { attempts: { increment: 1 } },
      });
      throw new UnauthorizedError('Invalid 6-digit OTP code');
    }

    await prisma.$transaction([
      prisma.emailOtp.update({
        where: { id: otpRecord.id },
        data: { consumedAt: new Date() },
      }),
      prisma.user.update({
        where: { id: user.id },
        data: { isEmailVerified: true },
      }),
    ]);

    const { accessToken, refreshToken } = await issueTokensForUser(user);

    await appendAuditLog({
      tenantId: tenant.id,
      actorId: user.id,
      actorRole: user.role,
      action: 'USER_OTP_VERIFIED',
      resourceType: 'User',
      resourceId: user.id,
      payloadJson: { purpose: body.purpose },
    });

    res.json({
      tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug },
      user: {
        id: user.id,
        tenantId: user.tenantId,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        isEmailVerified: true,
      },
      accessToken,
      refreshToken,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/resend-otp', otpRateLimit, async (req, res, next) => {
  try {
    const body = resendOtpSchema.parse(req.body);
    const tenant = await prisma.tenant.findUnique({ where: { slug: body.tenantSlug } });
    if (!tenant) throw new UnauthorizedError('Invalid request');

    const user = await prisma.user.findUnique({
      where: {
        tenantId_email: { tenantId: tenant.id, email: body.email.toLowerCase() },
      },
    });
    if (!user || !user.isActive) throw new UnauthorizedError('Invalid request');

    const deliveryMode = await issueOtpForUser({
      tenantId: tenant.id,
      userId: user.id,
      email: user.email,
      fullName: user.fullName,
      purpose: body.purpose,
      enforceCooldown: true,
    });

    res.json({
      resent: true,
      deliveryMode,
      message:
        deliveryMode === 'smtp'
          ? 'A new 6-digit OTP has been sent to your email.'
          : 'A new 6-digit OTP has been generated (check backend console logs in dev mode).',
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/forgot-password', otpRateLimit, async (req, res, next) => {
  try {
    const body = forgotPasswordSchema.parse(req.body);
    const tenant = await prisma.tenant.findUnique({ where: { slug: body.tenantSlug } });
    if (tenant) {
      const user = await prisma.user.findUnique({
        where: {
          tenantId_email: { tenantId: tenant.id, email: body.email.toLowerCase() },
        },
      });
      if (user && user.isActive) {
        await issueOtpForUser({
          tenantId: tenant.id,
          userId: user.id,
          email: user.email,
          fullName: user.fullName,
          purpose: 'RESET_PASSWORD',
          enforceCooldown: true,
        });
        await appendAuditLog({
          tenantId: tenant.id,
          actorId: user.id,
          actorRole: user.role,
          action: 'PASSWORD_RESET_OTP_SENT',
          resourceType: 'User',
          resourceId: user.id,
        });
      }
    }
    // Generic response prevents account enumeration
    res.json({
      sent: true,
      message: 'If an active account matches that email, a 6-digit password reset OTP has been sent.',
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/reset-password', otpRateLimit, async (req, res, next) => {
  try {
    const body = resetPasswordSchema.parse(req.body);
    const tenant = await prisma.tenant.findUnique({ where: { slug: body.tenantSlug } });
    if (!tenant) throw new UnauthorizedError('Invalid reset request');

    const user = await prisma.user.findUnique({
      where: {
        tenantId_email: { tenantId: tenant.id, email: body.email.toLowerCase() },
      },
    });
    if (!user || !user.isActive) throw new UnauthorizedError('Invalid reset request');

    const otpRecord = await prisma.emailOtp.findFirst({
      where: {
        tenantId: tenant.id,
        userId: user.id,
        purpose: 'RESET_PASSWORD',
        consumedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!otpRecord || otpRecord.expiresAt < new Date()) {
      throw new ValidationError('OTP expired or not found. Please request a new code.');
    }
    if (otpRecord.attempts >= 5) {
      throw new ValidationError('Maximum OTP attempts exceeded. Please request a new code.');
    }

    const matched = verifyOtpHash(body.code, user.id, otpRecord.codeHash);
    if (!matched) {
      await prisma.emailOtp.update({
        where: { id: otpRecord.id },
        data: { attempts: { increment: 1 } },
      });
      throw new UnauthorizedError('Invalid 6-digit OTP code');
    }

    const passwordHash = await bcrypt.hash(body.newPassword, 12);
    await prisma.$transaction([
      prisma.emailOtp.update({
        where: { id: otpRecord.id },
        data: { consumedAt: new Date() },
      }),
      prisma.user.update({
        where: { id: user.id },
        data: { passwordHash, isEmailVerified: true },
      }),
      prisma.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    await appendAuditLog({
      tenantId: tenant.id,
      actorId: user.id,
      actorRole: user.role,
      action: 'PASSWORD_RESET_COMPLETED',
      resourceType: 'User',
      resourceId: user.id,
    });

    res.json({ reset: true, message: 'Password updated successfully. Please sign in.' });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/forgot-tenant', otpRateLimit, async (req, res, next) => {
  try {
    const body = forgotTenantSchema.parse(req.body);
    const normalizedEmail = body.email.toLowerCase();
    const users = await prisma.user.findMany({
      where: { email: normalizedEmail, isActive: true },
      orderBy: { createdAt: 'asc' },
    });

    if (users.length > 0) {
      const primary = users[0];
      await issueOtpForUser({
        tenantId: primary.tenantId,
        userId: primary.id,
        email: primary.email,
        fullName: primary.fullName,
        purpose: 'FORGOT_TENANT',
        enforceCooldown: true,
      });
      await appendAuditLog({
        tenantId: primary.tenantId,
        actorId: primary.id,
        actorRole: primary.role,
        action: 'FORGOT_TENANT_OTP_SENT',
        resourceType: 'User',
        resourceId: primary.id,
      });
    }

    res.json({
      sent: true,
      message: 'If an active account matches that email, a 6-digit verification OTP has been sent.',
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/verify-forgot-tenant', otpRateLimit, async (req, res, next) => {
  try {
    const body = verifyForgotTenantSchema.parse(req.body);
    const normalizedEmail = body.email.toLowerCase();
    const users = await prisma.user.findMany({
      where: { email: normalizedEmail, isActive: true },
      include: { tenant: true },
      orderBy: { createdAt: 'asc' },
    });

    if (users.length === 0) {
      throw new UnauthorizedError('Invalid verification request');
    }

    const primary = users[0];
    const otpRecord = await prisma.emailOtp.findFirst({
      where: {
        tenantId: primary.tenantId,
        userId: primary.id,
        purpose: 'FORGOT_TENANT',
        consumedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!otpRecord || otpRecord.expiresAt < new Date()) {
      throw new ValidationError('OTP expired or not found. Please request a new code.');
    }
    if (otpRecord.attempts >= 5) {
      throw new ValidationError('Maximum OTP attempts exceeded. Please request a new code.');
    }

    const matched = verifyOtpHash(body.code, primary.id, otpRecord.codeHash);
    if (!matched) {
      await prisma.emailOtp.update({
        where: { id: otpRecord.id },
        data: { attempts: { increment: 1 } },
      });
      throw new UnauthorizedError('Invalid 6-digit OTP code');
    }

    await prisma.emailOtp.update({
      where: { id: otpRecord.id },
      data: { consumedAt: new Date() },
    });

    const tenants = users.map((u) => ({
      name: u.tenant.name,
      slug: u.tenant.slug,
      role: u.role,
    }));

    const deliveryMode = await sendTenantRecoveryEmail({
      to: normalizedEmail,
      fullName: primary.fullName,
      tenants,
    });

    await appendAuditLog({
      tenantId: primary.tenantId,
      actorId: primary.id,
      actorRole: primary.role,
      action: 'FORGOT_TENANT_VERIFIED_EMAIL_SENT',
      resourceType: 'User',
      resourceId: primary.id,
      payloadJson: { tenantCount: tenants.length, deliveryMode },
    });

    res.json({
      verified: true,
      deliveryMode,
      message:
        deliveryMode === 'smtp'
          ? 'Your tenant name and slug have been sent to your email address.'
          : 'Your tenant name and slug were logged to backend console (dev mode).',
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', authenticate, async (req, res, next) => {
  try {
    const refreshToken = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : null;
    if (refreshToken) {
      await prisma.refreshToken.updateMany({
        where: {
          userId: req.auth!.userId,
          tokenHash: sha256Hex(refreshToken),
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });
    } else {
      await prisma.refreshToken.updateMany({
        where: { userId: req.auth!.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    await appendAuditLog({
      tenantId: req.auth!.tenantId,
      actorId: req.auth!.userId,
      actorRole: req.auth!.role,
      action: 'USER_LOGOUT',
      resourceType: 'User',
      resourceId: req.auth!.userId,
    });

    res.json({ loggedOut: true });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/refresh', async (req, res, next) => {
  try {
    const { refreshToken } = refreshSchema.parse(req.body);
    const decoded = verifyRefreshToken(refreshToken);

    const record = await prisma.refreshToken.findUnique({
      where: { id: decoded.tokenId },
      include: { user: true },
    });
    if (
      !record ||
      record.revokedAt ||
      record.expiresAt < new Date() ||
      record.tokenHash !== sha256Hex(refreshToken) ||
      !record.user.isActive
    ) {
      throw new UnauthorizedError('Invalid or expired refresh token');
    }

    await prisma.refreshToken.update({
      where: { id: record.id },
      data: { revokedAt: new Date() },
    });

    const tokens = await issueTokensForUser(record.user);
    res.json(tokens);
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', authenticate, async (req, res, next) => {
  try {
    const user = await prisma.user.findFirst({
      where: { id: req.auth!.userId, tenantId: req.auth!.tenantId },
      select: {
        id: true,
        tenantId: true,
        email: true,
        fullName: true,
        role: true,
        isActive: true,
        isEmailVerified: true,
        createdAt: true,
      },
    });
    res.json({ user });
  } catch (err) {
    next(err);
  }
});
